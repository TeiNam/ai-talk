use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use aws_config::{BehaviorVersion, Region};
use aws_sdk_bedrockruntime::Client;
use aws_sdk_bedrockruntime::error::DisplayErrorContext;
use aws_sdk_bedrockruntime::types::{
    ContentBlock, ContentBlockDelta, ConversationRole, ConverseStreamOutput,
    InferenceConfiguration, Message, SystemContentBlock,
};
use aws_smithy_types::Document;
use tauri::ipc::Channel;

use crate::chat::{ChatEvent, ChatMessage};

/// 회화 답변은 1~3문장이지만, 모델이 답하기 전에 생각하면 그 생각도 이 한도를 같이 쓴다.
/// 생각이 한도를 다 써서 답이 비지 않도록 넉넉히 준다. 쓰지 않은 만큼은 비용이 들지 않는다.
pub const CHAT_MAX_TOKENS: i32 = 1200;

/// 답하기 전에 생각(추론)하게 둘지.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Thinking {
    /// 모델이 필요할 때 스스로 생각한다. 일상 대화에서는 건너뛰어 느려지지 않는다(실측).
    Auto,
    /// 생각하지 않는다. 번역·힌트처럼 형식이 정해진 보조 작업은 생각하면 매번 몇 초씩 늦어진다.
    Off,
}

/// 프로필의 credential_process(Roles Anywhere 등)는 AWS SDK가 실행한다.
pub async fn client(profile: &str, region: &str) -> Client {
    let sdk_config = aws_config::defaults(BehaviorVersion::latest())
        .profile_name(profile)
        .region(Region::new(region.to_string()))
        .load()
        .await;
    Client::new(&sdk_config)
}

pub fn to_bedrock_messages(messages: &[ChatMessage]) -> Result<Vec<Message>, String> {
    if messages.is_empty() {
        return Err("대화 기록이 비어 있습니다".to_string());
    }
    messages
        .iter()
        .map(|message| {
            let role = match message.role.as_str() {
                "user" => ConversationRole::User,
                "assistant" => ConversationRole::Assistant,
                other => return Err(format!("알 수 없는 역할: {other}")),
            };
            Message::builder()
                .role(role)
                .content(ContentBlock::Text(message.text.clone()))
                .build()
                .map_err(|e| format!("메시지를 만들 수 없습니다: {e}"))
        })
        .collect()
}

/// 생각을 끄는 방법. 모델마다 받는 값이 다르다.
#[derive(Clone, Copy, Debug, PartialEq)]
enum ThinkingMode {
    /// Haiku 5.5, Sonnet 4.x 등.
    Disabled,
    /// `disabled`를 받지 않는 모델(Sonnet 5.5 등)이 대신 요구하는 값.
    BetweenTools,
    /// 어느 값도 받지 않으면 필드를 보내지 않는다.
    Unset,
}

impl ThinkingMode {
    fn field_value(self) -> Option<&'static str> {
        match self {
            ThinkingMode::Disabled => Some("disabled"),
            ThinkingMode::BetweenTools => Some("between_tools"),
            ThinkingMode::Unset => None,
        }
    }

    /// 모델이 이 값을 거절했을 때 다음으로 시도할 값.
    fn next(self) -> Option<ThinkingMode> {
        match self {
            ThinkingMode::Disabled => Some(ThinkingMode::BetweenTools),
            ThinkingMode::BetweenTools => Some(ThinkingMode::Unset),
            ThinkingMode::Unset => None,
        }
    }

    fn request_fields(self) -> Option<Document> {
        let value = self.field_value()?;
        let thinking = HashMap::from([("type".to_string(), Document::String(value.to_string()))]);
        Some(Document::Object(HashMap::from([(
            "thinking".to_string(),
            Document::Object(thinking),
        )])))
    }
}

/// 요청이 thinking 필드 때문에 거절됐는지. 권한·한도 같은 다른 오류는 다시 시도하지 않는다.
fn is_thinking_rejection(error: &str) -> bool {
    error.contains("ValidationException") && error.contains("thinking")
}

/// 모델마다 통한 값을 기억해, 거절당하는 요청을 매번 되풀이하지 않는다.
fn remembered_modes() -> &'static Mutex<HashMap<String, ThinkingMode>> {
    static MODES: OnceLock<Mutex<HashMap<String, ThinkingMode>>> = OnceLock::new();
    MODES.get_or_init(Default::default)
}

pub async fn stream_reply(
    client: Client,
    model_id: String,
    system: String,
    messages: Vec<Message>,
    max_tokens: i32,
    thinking: Thinking,
    on_event: &Channel<ChatEvent>,
) -> Result<(), String> {
    let failed =
        |e: &dyn std::error::Error| format!("Bedrock 호출 실패: {}", DisplayErrorContext(e));
    let remembered = remembered_modes()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get(&model_id)
        .copied();
    // 생각하게 둘 때는 thinking 필드를 보내지 않는다(모델 기본 동작).
    let mut mode = match thinking {
        Thinking::Auto => ThinkingMode::Unset,
        Thinking::Off => remembered.unwrap_or(ThinkingMode::Disabled),
    };
    let response = loop {
        let sent = client
            .converse_stream()
            .model_id(&model_id)
            .system(SystemContentBlock::Text(system.clone()))
            .set_messages(Some(messages.clone()))
            .inference_config(
                InferenceConfiguration::builder()
                    .max_tokens(max_tokens)
                    .build(),
            )
            .set_additional_model_request_fields(mode.request_fields())
            .send()
            .await
            .map_err(|e| failed(&e));
        match sent {
            Ok(response) => break response,
            Err(error) => match mode.next().filter(|_| is_thinking_rejection(&error)) {
                Some(next) => mode = next,
                None => return Err(error),
            },
        }
    };
    if thinking == Thinking::Off {
        remembered_modes()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .insert(model_id.clone(), mode);
    }
    let mut stream = response.stream;
    while let Some(event) = stream.recv().await.map_err(|e| failed(&e))? {
        let message = match &event {
            ConverseStreamOutput::ContentBlockDelta(block) => match block.delta() {
                Some(ContentBlockDelta::Text(text)) => ChatEvent::Delta { text: text.clone() },
                _ => continue,
            },
            // 쓴 토큰은 답이 다 나온 뒤에 온다. 도중에 끊긴 답은 세지 못한다.
            ConverseStreamOutput::Metadata(metadata) => match metadata.usage() {
                Some(usage) => ChatEvent::Usage {
                    model: model_id.clone(),
                    input_tokens: usage.input_tokens(),
                    output_tokens: usage.output_tokens(),
                },
                None => continue,
            },
            _ => continue,
        };
        on_event.send(message).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unknown_role_is_rejected() {
        let bad = vec![ChatMessage {
            role: "system".into(),
            text: "x".into(),
        }];
        assert!(to_bedrock_messages(&bad).is_err());
    }

    #[test]
    fn empty_history_is_rejected() {
        assert!(to_bedrock_messages(&[]).is_err());
    }

    #[test]
    fn thinking_is_turned_off_in_the_way_each_model_accepts() {
        assert_eq!(
            ThinkingMode::Disabled.next(),
            Some(ThinkingMode::BetweenTools)
        );
        assert_eq!(ThinkingMode::BetweenTools.next(), Some(ThinkingMode::Unset));
        assert_eq!(ThinkingMode::Unset.next(), None);
        assert_eq!(ThinkingMode::Disabled.field_value(), Some("disabled"));
        assert_eq!(
            ThinkingMode::BetweenTools.field_value(),
            Some("between_tools")
        );
        assert_eq!(ThinkingMode::Unset.field_value(), None);
    }

    #[test]
    fn only_a_rejection_of_the_thinking_field_triggers_another_try() {
        let rejected = "ValidationException: The model returned the following errors: for this model, send \"thinking\": {\"type\": \"between_tools\"} instead of {\"type\": \"disabled\"}.";
        assert!(is_thinking_rejection(rejected));
        assert!(!is_thinking_rejection(
            "AccessDeniedException: not authorized"
        ));
        assert!(!is_thinking_rejection(
            "ThrottlingException: Too many requests"
        ));
    }
}
