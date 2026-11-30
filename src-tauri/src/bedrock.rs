use std::sync::Mutex;

use aws_config::{BehaviorVersion, Region};
use aws_sdk_bedrockruntime::Client;
use aws_sdk_bedrockruntime::error::DisplayErrorContext;
use aws_sdk_bedrockruntime::types::{
    ContentBlock, ContentBlockDelta, ConversationRole, ConverseStreamOutput,
    InferenceConfiguration, Message, SystemContentBlock,
};
use serde::{Deserialize, Serialize};
use tauri::State;
use tauri::async_runtime::JoinHandle;
use tauri::ipc::Channel;
use tokio::sync::OnceCell;

use crate::config::Config;
use crate::prompt::{system_prompt, validate_name};

/// 회화 답변은 1~3문장이므로 이 정도면 충분하다.
const MAX_TOKENS: i32 = 300;

#[derive(Deserialize)]
pub struct ChatMessage {
    pub role: String,
    pub text: String,
}

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ChatEvent {
    Delta { text: String },
    Done,
    Error { message: String },
}

#[derive(Default)]
pub struct ChatState {
    client: OnceCell<Client>,
    task: Mutex<Option<JoinHandle<()>>>,
}

impl ChatState {
    /// 이전 스트림을 중단하고 새 태스크(없으면 None)로 바꾼다.
    fn replace_task(&self, next: Option<JoinHandle<()>>) {
        let mut slot = self
            .task
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(previous) = std::mem::replace(&mut *slot, next) {
            previous.abort();
        }
    }
}

fn to_bedrock_messages(messages: &[ChatMessage]) -> Result<Vec<Message>, String> {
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

async fn stream_reply(
    client: Client,
    model_id: String,
    system: String,
    messages: Vec<Message>,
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
                .max_tokens(MAX_TOKENS)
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

#[tauri::command]
pub async fn chat_stream(
    language: String,
    name: String,
    messages: Vec<ChatMessage>,
    on_event: Channel<ChatEvent>,
    config: State<'_, Result<Config, String>>,
    chat: State<'_, ChatState>,
) -> Result<(), String> {
    let config = config.inner().as_ref().map_err(Clone::clone)?.clone();
    let system = system_prompt(&language, validate_name(&name)?)
        .ok_or_else(|| format!("지원하지 않는 언어: {language}"))?;
    let messages = to_bedrock_messages(&messages)?;
    let client = chat
        .client
        .get_or_init(|| async {
            let sdk_config = aws_config::defaults(BehaviorVersion::latest())
                .profile_name(&config.aws_profile)
                .region(Region::new(config.aws_region.clone()))
                .load()
                .await;
            Client::new(&sdk_config)
        })
        .await
        .clone();
    let task = tauri::async_runtime::spawn(async move {
        let last = match stream_reply(client, config.bedrock_model_id, system, messages, &on_event)
            .await
        {
            Ok(()) => ChatEvent::Done,
            Err(message) => {
                eprintln!("{message}");
                ChatEvent::Error { message }
            }
        };
        // 웹뷰가 이미 닫혔으면 보낼 곳이 없다. 할 수 있는 일이 없으므로 무시한다.
        let _ = on_event.send(last);
    });
    chat.replace_task(Some(task));
    Ok(())
}

#[tauri::command]
pub fn chat_cancel(chat: State<'_, ChatState>) {
    chat.replace_task(None);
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
