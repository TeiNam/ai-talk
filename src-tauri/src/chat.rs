use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};

use aws_sdk_bedrockruntime::Client;
use serde::{Deserialize, Serialize};
use tauri::State;
use tauri::async_runtime::JoinHandle;
use tauri::ipc::Channel;

use crate::bedrock::Thinking;
use crate::prompt::{Clock, UserName, system_prompt, user_name_line, validate_name};
use crate::settings::Settings;
use crate::state::AppState;
use crate::{bedrock, llm};

#[derive(Deserialize)]
pub struct ChatMessage {
    pub role: String,
    pub text: String,
}

#[derive(Clone, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ChatEvent {
    Delta {
        text: String,
    },
    /// 이 답에 쓴 토큰. 웹뷰가 대화 비용을 셈한다. Bedrock만 보낸다.
    Usage {
        model: String,
        input_tokens: i32,
        output_tokens: i32,
    },
    Done,
    Error {
        message: String,
    },
}

#[derive(Default)]
pub struct ChatState {
    /// 만들 때 쓴 (프로필, 리전)과 함께 둔다. 설정이 바뀌면 다시 만든다.
    bedrock: tokio::sync::Mutex<Option<((String, String), Client)>>,
    task: Mutex<Option<JoinHandle<()>>>,
    /// 가장 최근 대화 요청의 번호. 준비(날씨, 자격 증명)에 오래 걸린 옛 요청이 새 답변을 끊지 못하게 한다.
    latest_request: AtomicU64,
    /// 번역과 힌트는 대화 스트림과 따로 돈다. 종류마다 하나만 두고 새 요청이 오면 앞의 것을 끊는다.
    translate_task: Mutex<Option<JoinHandle<()>>>,
    hints_task: Mutex<Option<JoinHandle<()>>>,
    review_task: Mutex<Option<JoinHandle<()>>>,
}

impl ChatState {
    /// 새 대화 요청의 번호를 받는다. 이 뒤로 온 요청이나 취소가 있으면 이 번호는 낡은 것이 된다.
    fn begin_request(&self) -> u64 {
        self.latest_request.fetch_add(1, Ordering::SeqCst) + 1
    }

    fn is_latest(&self, request: u64) -> bool {
        self.latest_request.load(Ordering::SeqCst) == request
    }

    /// 진행 중인 답변을 끊고, 아직 준비 중인 요청도 시작하지 못하게 한다.
    fn cancel(&self) {
        self.latest_request.fetch_add(1, Ordering::SeqCst);
        self.replace_task(None);
    }

    /// 이전 스트림을 중단하고 새 태스크(없으면 None)로 바꾼다.
    fn replace_task(&self, next: Option<JoinHandle<()>>) {
        Self::replace_in(&self.task, next);
    }

    fn replace_in(slot: &Mutex<Option<JoinHandle<()>>>, next: Option<JoinHandle<()>>) {
        let mut slot = slot.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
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
#[allow(clippy::too_many_arguments)] // Tauri 명령 인자는 웹뷰가 이름으로 넘긴다.
pub async fn chat_stream(
    language: String,
    name: String,
    user_name: Option<UserName>,
    hour: u8,
    minute: u8,
    weekday: u8,
    messages: Vec<ChatMessage>,
    on_event: Channel<ChatEvent>,
    state: State<'_, AppState>,
    chat: State<'_, ChatState>,
) -> Result<(), String> {
    if let Some(problem) = state.problem() {
        return Err(problem);
    }
    let request = chat.begin_request();
    let settings = state.settings();
    let clock = Clock::new(hour, minute, weekday)?;
    let system = system_prompt(
        &language,
        validate_name(&name)?,
        settings.speech_style,
        settings.speaker_gender,
        clock,
    )
    .ok_or_else(|| format!("지원하지 않는 언어: {language}"))?;
    let system = match &user_name {
        Some(user) => format!("{system}\n{}", user_name_line(user)?),
        None => system,
    };
    // 설정에서 켰으면 위치의 날씨를 한 줄 덧붙인다. 못 받으면 날씨 없이 답한다.
    let weather = match (&settings.place, settings.weather_enabled) {
        (Some(place), true) => crate::weather::current_weather(place).await,
        _ => None,
    };
    let system = match weather {
        Some(line) => format!("{system}\n- {line}"),
        None => system,
    };
    let task = spawn_reply(
        &settings,
        &state,
        &chat,
        system,
        messages,
        ReplyLimits {
            max_tokens: bedrock::CHAT_MAX_TOKENS,
            thinking: Thinking::Auto,
        },
        on_event,
    )
    .await?;
    // 준비하는 사이 취소됐거나 더 새 요청이 왔으면 이 답변은 버린다.
    if !chat.is_latest(request) {
        task.abort();
        return Ok(());
    }
    chat.replace_task(Some(task));
    Ok(())
}

/// 답의 길이 한도와 생각 여부. Bedrock에만 적용된다(OpenAI 호환 쪽은 프로바이더 기본값을 쓴다).
#[derive(Clone, Copy)]
struct ReplyLimits {
    max_tokens: i32,
    thinking: Thinking,
}

/// 고른 프로바이더로 답변 스트림을 연다. 조각은 on_event로 가고, 끝나면 Done이나 Error가 온다.
async fn spawn_reply(
    settings: &Settings,
    state: &AppState,
    chat: &ChatState,
    system: String,
    messages: Vec<ChatMessage>,
    limits: ReplyLimits,
    on_event: Channel<ChatEvent>,
) -> Result<JoinHandle<()>, String> {
    let model = settings.model().to_string();
    let task = match settings.base_url() {
        None => {
            let history = bedrock::to_bedrock_messages(&messages)?;
            let client = chat.bedrock_client(settings).await;
            tauri::async_runtime::spawn(async move {
                let result = bedrock::stream_reply(
                    client,
                    model,
                    system,
                    history,
                    limits.max_tokens,
                    limits.thinking,
                    &on_event,
                )
                .await;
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
    Ok(task)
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
    chat.cancel();
}

/// 대화와 따로 부르는 보조 작업.
#[derive(Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum AssistKind {
    /// 캐릭터 대사를 번역 언어로 옮긴다.
    Translate,
    /// 캐릭터의 질문에 사용자가 할 만한 대답(긍정·부정·중립)을 고른다.
    Hints,
    /// 지난 대화에서 사용자가 쓴 문법·단어를 짚고 고칠 점을 정리한다.
    Review,
}

impl AssistKind {
    /// 받을 글의 최대 길이. 평가는 대화 전체를 받는다.
    fn max_input_chars(self) -> usize {
        match self {
            AssistKind::Translate | AssistKind::Hints => 2000,
            AssistKind::Review => 30_000,
        }
    }

    /// 번역과 힌트는 빨리 나와야 하고 형식이 정해져 있어 생각을 끈다. 평가는 문법을 따져야 하므로 생각하게 둔다.
    fn thinking(self) -> Thinking {
        match self {
            AssistKind::Translate | AssistKind::Hints => Thinking::Off,
            AssistKind::Review => Thinking::Auto,
        }
    }

    /// Bedrock의 최대 출력 토큰. 평가는 목록과 설명이 길다.
    fn max_tokens(self) -> i32 {
        match self {
            // 힌트 세 줄에 뜻까지 붙으면 일본어·한국어는 200토큰 가까이 쓴다. 넉넉히 준다.
            AssistKind::Translate | AssistKind::Hints => 500,
            // 평가는 생각한 뒤에 쓰므로 생각 몫까지 넉넉히 준다.
            AssistKind::Review => 5000,
        }
    }
}

/// 번역이나 힌트를 스트리밍으로 받는다. 대화 스트림은 건드리지 않는다.
#[tauri::command]
pub async fn assist_stream(
    kind: AssistKind,
    language: String,
    target: String,
    text: String,
    on_event: Channel<ChatEvent>,
    state: State<'_, AppState>,
    chat: State<'_, ChatState>,
) -> Result<(), String> {
    if let Some(problem) = state.problem() {
        return Err(problem);
    }
    if text.trim().is_empty() || text.chars().count() > kind.max_input_chars() {
        return Err("번역하거나 힌트를 만들 글이 올바르지 않습니다".to_string());
    }
    let settings = state.settings();
    let system = crate::prompt::assist_prompt(kind, &language, &target, settings.speech_style)
        .ok_or_else(|| format!("지원하지 않는 언어: {language}, {target}"))?;
    let messages = vec![ChatMessage {
        role: "user".to_string(),
        text,
    }];
    let task = spawn_reply(
        &settings,
        &state,
        &chat,
        system,
        messages,
        ReplyLimits {
            max_tokens: kind.max_tokens(),
            thinking: kind.thinking(),
        },
        on_event,
    )
    .await?;
    let slot = match kind {
        AssistKind::Translate => &chat.translate_task,
        AssistKind::Hints => &chat.hints_task,
        AssistKind::Review => &chat.review_task,
    };
    ChatState::replace_in(slot, Some(task));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn usage_reaches_the_webview_in_camel_case() {
        let event = ChatEvent::Usage {
            model: "m".into(),
            input_tokens: 12,
            output_tokens: 3,
        };
        assert_eq!(
            serde_json::to_value(event).unwrap(),
            serde_json::json!({ "type": "usage", "model": "m", "inputTokens": 12, "outputTokens": 3 })
        );
    }

    #[test]
    fn only_the_newest_request_may_register_its_stream() {
        let chat = ChatState::default();
        let first = chat.begin_request();
        assert!(chat.is_latest(first));
        let second = chat.begin_request();
        assert!(!chat.is_latest(first));
        assert!(chat.is_latest(second));
    }

    #[test]
    fn only_quick_helpers_skip_thinking() {
        assert_eq!(AssistKind::Translate.thinking(), Thinking::Off);
        assert_eq!(AssistKind::Hints.thinking(), Thinking::Off);
        assert_eq!(AssistKind::Review.thinking(), Thinking::Auto);
    }

    #[test]
    fn replies_that_may_think_get_room_for_the_thinking() {
        // 생각이 출력 한도를 같이 쓰므로, 생각할 수 있는 요청은 넉넉해야 답이 잘리지 않는다.
        const { assert!(bedrock::CHAT_MAX_TOKENS >= 1000) };
        assert!(AssistKind::Review.max_tokens() >= 4000);
    }

    #[test]
    fn cancelling_drops_a_request_that_is_still_preparing() {
        let chat = ChatState::default();
        let pending = chat.begin_request();
        chat.cancel();
        assert!(!chat.is_latest(pending));
    }
}
