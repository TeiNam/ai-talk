use aws_config::{BehaviorVersion, Region};
use aws_sdk_bedrockruntime::Client;
use aws_sdk_bedrockruntime::error::DisplayErrorContext;
use aws_sdk_bedrockruntime::types::{
    ContentBlock, ContentBlockDelta, ConversationRole, ConverseStreamOutput,
    InferenceConfiguration, Message, SystemContentBlock,
};
use tauri::ipc::Channel;

use crate::chat::{ChatEvent, ChatMessage};

/// 회화 답변은 1~3문장이므로 이 정도면 충분하다. 대화 평가처럼 긴 글은 부르는 쪽이 더 크게 준다.
pub const CHAT_MAX_TOKENS: i32 = 300;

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

pub async fn stream_reply(
    client: Client,
    model_id: String,
    system: String,
    messages: Vec<Message>,
    max_tokens: i32,
    on_event: &Channel<ChatEvent>,
) -> Result<(), String> {
    let failed =
        |e: &dyn std::error::Error| format!("Bedrock 호출 실패: {}", DisplayErrorContext(e));
    let response = client
        .converse_stream()
        .model_id(model_id)
        .system(SystemContentBlock::Text(system))
        .set_messages(Some(messages))
        .inference_config(
            InferenceConfiguration::builder()
                .max_tokens(max_tokens)
                .build(),
        )
        .send()
        .await
        .map_err(|e| failed(&e))?;
    let mut stream = response.stream;
    while let Some(event) = stream.recv().await.map_err(|e| failed(&e))? {
        if let ConverseStreamOutput::ContentBlockDelta(block) = event
            && let Some(ContentBlockDelta::Text(text)) = block.delta()
        {
            on_event
                .send(ChatEvent::Delta { text: text.clone() })
                .map_err(|e| e.to_string())?;
        }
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
}
