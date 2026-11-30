use std::sync::Mutex;

use aws_sdk_bedrockruntime::Client;
use serde::{Deserialize, Serialize};
use tauri::State;
use tauri::async_runtime::JoinHandle;
use tauri::ipc::Channel;

use crate::prompt::{system_prompt, validate_name};
use crate::settings::Settings;
use crate::state::AppState;
use crate::{bedrock, llm};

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
    /// 만들 때 쓴 (프로필, 리전)과 함께 둔다. 설정이 바뀌면 다시 만든다.
    bedrock: tokio::sync::Mutex<Option<((String, String), Client)>>,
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

    async fn bedrock_client(&self, settings: &Settings) -> Client {
        let wanted = (settings.aws_profile.clone(), settings.aws_region.clone());
        let mut slot = self.bedrock.lock().await;
        if let Some((made_for, client)) = slot.as_ref()
            && *made_for == wanted
        {
            return client.clone();
        }
        let client = bedrock::client(&wanted.0, &wanted.1).await;
        *slot = Some((wanted, client.clone()));
        client
    }
}

/// 고른 프로바이더로 답변을 스트리밍한다. 호출은 바로 돌아오고 조각은 채널로 간다.
#[tauri::command]
pub async fn chat_stream(
    language: String,
    name: String,
    messages: Vec<ChatMessage>,
    on_event: Channel<ChatEvent>,
    state: State<'_, AppState>,
    chat: State<'_, ChatState>,
) -> Result<(), String> {
    if let Some(problem) = state.problem() {
        return Err(problem);
    }
    let settings = state.settings();
    let system = system_prompt(&language, validate_name(&name)?)
        .ok_or_else(|| format!("지원하지 않는 언어: {language}"))?;
    let model = settings.model().to_string();
    let task = match settings.base_url() {
        None => {
            let history = bedrock::to_bedrock_messages(&messages)?;
            let client = chat.bedrock_client(&settings).await;
            tauri::async_runtime::spawn(async move {
                let result = bedrock::stream_reply(client, model, system, history, &on_event).await;
                finish(result, &on_event);
            })
        }
        Some(base_url) => {
            // 보내기 전에 기록을 검사해 잘못된 요청은 바로 알린다.
            llm::request_body(&model, &system, &messages)?;
            let base_url = base_url.to_string();
            let api_key = settings
                .provider
                .secret_name()
                .and_then(|secret| state.secret(secret));
            tauri::async_runtime::spawn(async move {
                let result = llm::stream_reply(
                    &base_url,
                    api_key.as_deref(),
                    &model,
                    &system,
                    &messages,
                    &on_event,
                )
                .await;
                finish(result, &on_event);
            })
        }
    };
    chat.replace_task(Some(task));
    Ok(())
}

fn finish(result: Result<(), String>, on_event: &Channel<ChatEvent>) {
    let last = match result {
        Ok(()) => ChatEvent::Done,
        Err(message) => {
            eprintln!("{message}");
            ChatEvent::Error { message }
        }
    };
    // 웹뷰가 이미 닫혔으면 보낼 곳이 없다. 할 수 있는 일이 없으므로 무시한다.
    let _ = on_event.send(last);
}

#[tauri::command]
pub fn chat_cancel(chat: State<'_, ChatState>) {
    chat.replace_task(None);
}
