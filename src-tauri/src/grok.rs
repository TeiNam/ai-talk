//! xAI Grok 음성(STT·TTS) WebSocket 중계.
//!
//! xAI의 스트리밍 STT·TTS는 브라우저용 임시 키를 받지 않고 `Authorization` 헤더만 받는다.
//! 웹뷰의 WebSocket은 헤더를 붙일 수 없으므로 Rust가 키를 붙여 대신 연결하고,
//! 서버가 보낸 JSON 문자열은 해석하지 않고 그대로 웹뷰로 넘긴다.

use std::collections::HashMap;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};

use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use tauri::ipc::{Channel, InvokeBody, Request};
use tauri::{AppHandle, Manager, State};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::{Error as WsError, Message};

use crate::settings::GROK_SECRET;
use crate::state::AppState;

const STT_URL: &str = "wss://api.x.ai/v1/stt";
const TTS_URL: &str = "wss://api.x.ai/v1/tts";
const SAMPLE_RATES: [u32; 6] = [8000, 16000, 22050, 24000, 44100, 48000];
const LANGUAGES: [&str; 3] = ["en", "ja", "ko"];
const MAX_VOICE_CHARS: usize = 64;
/// xAI STT의 keyterm 한도(개수, 글자 수).
const MAX_KEYTERMS: usize = 100;
const MAX_KEYTERM_CHARS: usize = 50;
/// 웹뷰(speed.ts)와 같은 말하기 속도 범위. Grok은 0.7~1.5를 받는다.
const SPEED_RANGE: std::ops::RangeInclusive<f32> = 0.7..=1.3;
const MAX_TEXT_BYTES: usize = 64 * 1024;
const MAX_AUDIO_BYTES: usize = 1024 * 1024;
/// 오디오는 바이트 그대로 보내므로 세션 번호를 헤더에 싣는다.
const SESSION_HEADER: &str = "x-session";
/// 연결이 끝나면 웹뷰에 보내는 가짜 이벤트. xAI 이벤트 이름과 겹치지 않는다.
const CLOSED_EVENT: &str = "proxy.closed";

/// 보내려고 쌓아 둘 수 있는 메시지 수. 마이크 조각(약 85ms)으로 20초쯤이다. 넘으면 새 조각을 버린다.
const MAX_QUEUED_MESSAGES: usize = 256;

/// 쓰기 작업으로 가는 통로와, 닫혔으니 쌓인 것을 버리라는 표시.
struct Outbox {
    sender: mpsc::Sender<Message>,
    is_closed: Arc<AtomicBool>,
}

/// 열려 있는 연결. 보낼 메시지를 쓰기 작업으로 넘기는 통로만 들고 있다.
#[derive(Default)]
pub struct GrokSessions {
    next_id: AtomicU32,
    senders: Mutex<HashMap<u32, Outbox>>,
}

impl GrokSessions {
    fn insert(&self, sender: Outbox) -> Result<u32, String> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        self.lock()?.insert(id, sender);
        Ok(id)
    }

    fn remove(&self, id: u32) {
        if let Ok(mut senders) = self.lock()
            && let Some(outbox) = senders.remove(&id)
        {
            // 멈춘 뒤에는 쌓여 있던 마이크 소리를 보내지 않는다.
            outbox.is_closed.store(true, Ordering::SeqCst);
        }
    }

    fn send(&self, id: u32, message: Message) -> Result<(), String> {
        let senders = self.lock()?;
        let outbox = senders.get(&id).ok_or("Grok 연결이 이미 닫혔습니다")?;
        outbox.sender.try_send(message).map_err(|e| match e {
            mpsc::error::TrySendError::Full(_) => {
                "Grok으로 보낼 것이 너무 밀려 있습니다".to_string()
            }
            mpsc::error::TrySendError::Closed(_) => "Grok 연결이 이미 닫혔습니다".to_string(),
        })
    }

    fn lock(&self) -> Result<std::sync::MutexGuard<'_, HashMap<u32, Outbox>>, String> {
        self.senders
            .lock()
            .map_err(|_| "Grok 연결 상태를 읽을 수 없습니다".to_string())
    }
}

#[derive(Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum StreamKind {
    Stt,
    Tts,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StreamOptions {
    kind: StreamKind,
    language: String,
    sample_rate: u32,
    /// TTS에서만 쓴다. 기본 목소리 이름이나 등록한 목소리 ID.
    voice: Option<String>,
    /// TTS 말하기 속도(배). 없으면 보통 속도.
    speed: Option<f32>,
    /// STT가 잘 알아들어야 할 낱말(캐릭터 이름 등).
    #[serde(default)]
    keyterms: Vec<String>,
}

fn is_voice_id(voice: &str) -> bool {
    !voice.is_empty()
        && voice.len() <= MAX_VOICE_CHARS
        && voice
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// 웹뷰가 고른 값으로 연결 주소를 만든다. 허용한 값만 넣는다.
fn stream_url(options: &StreamOptions) -> Result<reqwest::Url, String> {
    if !LANGUAGES.contains(&options.language.as_str()) {
        return Err("지원하지 않는 언어입니다".to_string());
    }
    if !SAMPLE_RATES.contains(&options.sample_rate) {
        return Err(format!(
            "Grok이 받지 않는 샘플레이트입니다: {}",
            options.sample_rate
        ));
    }
    let base = match options.kind {
        StreamKind::Stt => STT_URL,
        StreamKind::Tts => TTS_URL,
    };
    let mut url = reqwest::Url::parse(base).map_err(|_| "Grok 주소를 만들 수 없습니다")?;
    {
        let mut query = url.query_pairs_mut();
        query
            .append_pair("language", &options.language)
            .append_pair("sample_rate", &options.sample_rate.to_string());
        match options.kind {
            StreamKind::Stt => {
                query
                    .append_pair("encoding", "pcm")
                    .append_pair("interim_results", "true");
                if options.keyterms.len() > MAX_KEYTERMS {
                    return Err("인식 도움 낱말이 너무 많습니다".to_string());
                }
                for term in &options.keyterms {
                    let term = term.trim();
                    if term.is_empty()
                        || term.chars().count() > MAX_KEYTERM_CHARS
                        || term.chars().any(char::is_control)
                    {
                        return Err("인식 도움 낱말이 올바르지 않습니다".to_string());
                    }
                    query.append_pair("keyterm", term);
                }
            }
            StreamKind::Tts => {
                let voice = options.voice.as_deref().unwrap_or("");
                if !is_voice_id(voice) {
                    return Err("목소리 ID가 올바르지 않습니다".to_string());
                }
                let speed = options.speed.unwrap_or(1.0);
                if !SPEED_RANGE.contains(&speed) {
                    return Err("말하기 속도가 범위를 벗어났습니다".to_string());
                }
                query
                    .append_pair("speed", &format!("{speed:.2}"))
                    .append_pair("voice", voice)
                    .append_pair("codec", "pcm")
                    .append_pair("with_timestamps", "true")
                    .append_pair("optimize_streaming_latency", "1");
            }
        }
    }
    Ok(url)
}

/// 연결 실패 문구. HTTP 오류는 상태 코드만 담는다(주소·키 제외).
fn connect_error(error: WsError) -> String {
    match error {
        WsError::Http(response) => format!("Grok 연결 실패: HTTP {}", response.status().as_u16()),
        WsError::Io(e) => format!("Grok 연결 실패: {}", e.kind()),
        _ => "Grok 연결 실패".to_string(),
    }
}

fn closed_event(reason: Option<String>) -> String {
    serde_json::json!({ "type": CLOSED_EVENT, "message": reason }).to_string()
}

/// 연결을 열고 세션 번호를 돌려준다. 서버 메시지는 `on_message`로 그대로 온다.
#[tauri::command]
pub async fn grok_open(
    app: AppHandle,
    options: StreamOptions,
    on_message: Channel<String>,
    state: State<'_, AppState>,
    sessions: State<'_, GrokSessions>,
) -> Result<u32, String> {
    let url = stream_url(&options)?;
    let api_key = state
        .secret(GROK_SECRET)
        .ok_or("상단 메뉴의 설정에서 xAI Grok API 키를 입력하세요")?;
    let mut request = url
        .as_str()
        .into_client_request()
        .map_err(|_| "Grok 주소를 만들 수 없습니다")?;
    let auth = HeaderValue::from_str(&format!("Bearer {api_key}"))
        .map_err(|_| "xAI API 키 형식이 올바르지 않습니다")?;
    request.headers_mut().insert("Authorization", auth);

    let (socket, _) = tokio::time::timeout(
        crate::net::SOCKET_CONNECT_TIMEOUT,
        tokio_tungstenite::connect_async(request),
    )
    .await
    .map_err(|_| "Grok 연결 실패: 응답이 없습니다".to_string())?
    .map_err(connect_error)?;
    let (mut write, mut read) = socket.split();
    let (sender, mut outbox) = mpsc::channel::<Message>(MAX_QUEUED_MESSAGES);
    let is_closed = Arc::new(AtomicBool::new(false));
    let id = sessions.insert(Outbox {
        sender,
        is_closed: is_closed.clone(),
    })?;

    // 쓰기: 통로가 닫히면(grok_close) 소켓도 닫는다.
    tauri::async_runtime::spawn(async move {
        while let Some(message) = outbox.recv().await {
            if is_closed.load(Ordering::SeqCst) || write.send(message).await.is_err() {
                break;
            }
        }
        let _ = write.close().await;
    });

    // 읽기: 서버가 닫거나 웹뷰가 사라지면 끝내고 세션을 치운다.
    tauri::async_runtime::spawn(async move {
        let reason = loop {
            match read.next().await {
                Some(Ok(Message::Text(text))) => {
                    if on_message.send(text.to_string()).is_err() {
                        break None;
                    }
                }
                Some(Ok(Message::Close(frame))) => {
                    break frame
                        .map(|f| f.reason.to_string())
                        .filter(|r| !r.is_empty());
                }
                Some(Ok(_)) => {}
                Some(Err(e)) => break Some(format!("연결이 끊겼습니다: {e}")),
                None => break None,
            }
        };
        app.state::<GrokSessions>().remove(id);
        let _ = on_message.send(closed_event(reason));
    });

    Ok(id)
}

#[tauri::command]
pub fn grok_send_text(
    id: u32,
    text: String,
    sessions: State<'_, GrokSessions>,
) -> Result<(), String> {
    if text.len() > MAX_TEXT_BYTES {
        return Err("Grok에 보낼 메시지가 너무 깁니다".to_string());
    }
    sessions.send(id, Message::Text(text.into()))
}

/// 마이크 PCM 조각. 본문은 바이트 그대로, 세션 번호는 헤더로 온다.
#[tauri::command]
pub fn grok_send_audio(
    request: Request<'_>,
    sessions: State<'_, GrokSessions>,
) -> Result<(), String> {
    let id = request
        .headers()
        .get(SESSION_HEADER)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u32>().ok())
        .ok_or("Grok 세션 번호가 없습니다")?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("오디오는 바이트로 보내야 합니다".to_string());
    };
    if bytes.is_empty() || bytes.len() > MAX_AUDIO_BYTES {
        return Err("오디오 조각 크기가 올바르지 않습니다".to_string());
    }
    sessions.send(id, Message::Binary(bytes.clone().into()))
}

/// 연결을 닫는다. 이미 닫혔으면 아무것도 하지 않는다.
#[tauri::command]
pub fn grok_close(id: u32, sessions: State<'_, GrokSessions>) {
    sessions.remove(id);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn options(kind: StreamKind, voice: Option<&str>) -> StreamOptions {
        StreamOptions {
            kind,
            language: "ko".into(),
            sample_rate: 24000,
            voice: voice.map(str::to_string),
            speed: None,
            keyterms: vec![],
        }
    }

    #[test]
    fn stt_url_streams_pcm_with_interim_results() {
        let url = stream_url(&options(StreamKind::Stt, None)).unwrap();
        assert_eq!(url.host_str(), Some("api.x.ai"));
        assert_eq!(url.path(), "/v1/stt");
        let query = url.query().unwrap();
        assert!(query.contains("encoding=pcm"));
        assert!(query.contains("interim_results=true"));
        assert!(query.contains("language=ko"));
    }

    #[test]
    fn tts_url_needs_a_safe_voice() {
        let url = stream_url(&options(StreamKind::Tts, Some("eve"))).unwrap();
        assert_eq!(url.path(), "/v1/tts");
        assert!(url.query().unwrap().contains("voice=eve"));
        assert!(url.query().unwrap().contains("with_timestamps=true"));
        for bad in [None, Some(""), Some("a&b=c"), Some("../x"), Some("a b")] {
            assert!(
                stream_url(&options(StreamKind::Tts, bad)).is_err(),
                "{bad:?}"
            );
        }
    }

    #[test]
    fn stt_sends_the_character_name_as_a_keyterm() {
        let mut stt = options(StreamKind::Stt, None);
        stt.keyterms = vec!["마린".into()];
        let url = stream_url(&stt).unwrap();
        assert!(
            url.query_pairs()
                .any(|(k, v)| k == "keyterm" && v == "마린")
        );
        stt.keyterms = vec!["a\nb".into()];
        assert!(stream_url(&stt).is_err());
    }

    #[test]
    fn tts_speed_stays_in_range() {
        let mut fast = options(StreamKind::Tts, Some("eve"));
        fast.speed = Some(1.25);
        assert!(
            stream_url(&fast)
                .unwrap()
                .query()
                .unwrap()
                .contains("speed=1.25")
        );
        fast.speed = Some(2.0);
        assert!(stream_url(&fast).is_err());
        assert!(
            stream_url(&options(StreamKind::Tts, Some("eve")))
                .unwrap()
                .query()
                .unwrap()
                .contains("speed=1.00")
        );
    }

    #[test]
    fn unknown_language_and_sample_rate_are_rejected() {
        let mut bad_language = options(StreamKind::Stt, None);
        bad_language.language = "fr&x=1".into();
        assert!(stream_url(&bad_language).is_err());
        let mut bad_rate = options(StreamKind::Stt, None);
        bad_rate.sample_rate = 12345;
        assert!(stream_url(&bad_rate).is_err());
    }

    #[test]
    fn closed_event_is_json_with_the_reason() {
        let event: serde_json::Value =
            serde_json::from_str(&closed_event(Some("bye".into()))).unwrap();
        assert_eq!(event["type"], CLOSED_EVENT);
        assert_eq!(event["message"], "bye");
    }
}
