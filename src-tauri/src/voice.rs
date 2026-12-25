//! 참고 음성을 올려 캐릭터 목소리를 만든다(음성 복제).
//! 웹뷰에는 실제 API 키가 없으므로 업로드는 여기서 한다. 오류에는 상태 코드만 담는다.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::State;
use tauri::ipc::{InvokeBody, Request};

use crate::settings::VoiceProvider;
use crate::state::AppState;

const SONIOX_VOICES_URL: &str = "https://api.soniox.com/v1/voices";
const GROK_VOICES_URL: &str = "https://api.x.ai/v1/custom-voices";
/// 대화에 쓰는 Soniox TTS 모델. 목소리가 이 모델용으로 준비돼야 쓸 수 있다.
const SONIOX_TTS_MODEL: &str = "tts-rt-v2";
/// 두 프로바이더 한도 중 큰 쪽보다 넉넉하게 막는다. 길이 한도는 웹뷰가 먼저 본다.
const MAX_CLIP_BYTES: usize = 20 * 1024 * 1024;
const MAX_NAME_CHARS: usize = 128;
/// 한 번에 받을 목소리 수. 프로바이더의 보관 한도(Soniox 20개, xAI 30개)보다 넉넉해 한 쪽이면 다 온다.
const LIST_LIMIT: &str = "100";
const AUDIO_EXTENSIONS: [&str; 7] = ["wav", "mp3", "m4a", "flac", "ogg", "webm", "aac"];
const READY_POLL_INTERVAL: Duration = Duration::from_secs(2);
const READY_POLL_ATTEMPTS: u32 = 30;

#[derive(Deserialize)]
struct SonioxModelStatus {
    model: String,
    status: String,
}

#[derive(Deserialize)]
struct SonioxVoice {
    id: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    created_at: String,
    models: Vec<SonioxModelStatus>,
}

#[derive(Deserialize)]
struct GrokVoice {
    voice_id: String,
    name: Option<String>,
    created_at: Option<String>,
}

#[derive(Deserialize)]
struct VoicePage<T> {
    voices: Vec<T>,
}

/// 계정에 이미 올라가 있는 목소리. 다른 PC에서 올린 것도 온다.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UploadedVoice {
    id: String,
    name: String,
    created_at: String,
}

/// 헤더로 온 업로드 정보. 파일 이름은 웹뷰가 ASCII로 만들어 보낸다.
struct Upload<'a> {
    provider: VoiceProvider,
    name: String,
    file_name: &'a str,
    bytes: &'a [u8],
}

fn header<'a>(request: &'a Request<'_>, name: &str) -> Result<&'a str, String> {
    request
        .headers()
        .get(name)
        .and_then(|value| value.to_str().ok())
        .ok_or_else(|| format!("{name} 헤더가 없습니다"))
}

/// 목소리 이름. 한글이 들어가는데 헤더에는 ASCII만 실을 수 있어, 웹뷰가 \u로 바꾼 JSON 문자열로 보낸다.
fn parse_voice_name(header: &str) -> Option<String> {
    let name: String = serde_json::from_str(header).ok()?;
    let is_valid = !name.trim().is_empty()
        && name.chars().count() <= MAX_NAME_CHARS
        && !name.chars().any(char::is_control);
    is_valid.then_some(name)
}

fn is_safe_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= MAX_NAME_CHARS
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn is_audio_file_name(file_name: &str) -> bool {
    file_name
        .rsplit_once('.')
        .is_some_and(|(stem, ext)| is_safe_name(stem) && AUDIO_EXTENSIONS.contains(&ext))
}

fn parse_upload<'a>(request: &'a Request<'_>) -> Result<Upload<'a>, String> {
    let provider = match header(request, "x-provider")? {
        "soniox" => VoiceProvider::Soniox,
        "grok" => VoiceProvider::Grok,
        _ => return Err("알 수 없는 음성 프로바이더입니다".to_string()),
    };
    let name = parse_voice_name(header(request, "x-name")?);
    let file_name = header(request, "x-file-name")?;
    let Some(name) = name.filter(|_| is_audio_file_name(file_name)) else {
        return Err("목소리 이름이나 파일 형식이 올바르지 않습니다".to_string());
    };
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("음성 파일은 바이트로 보내야 합니다".to_string());
    };
    if bytes.is_empty() || bytes.len() > MAX_CLIP_BYTES {
        return Err("음성 파일 크기가 올바르지 않습니다(최대 20MB)".to_string());
    }
    Ok(Upload {
        provider,
        name,
        file_name,
        bytes,
    })
}

fn form(upload: &Upload<'_>) -> reqwest::multipart::Form {
    let file = reqwest::multipart::Part::bytes(upload.bytes.to_vec())
        .file_name(upload.file_name.to_string());
    reqwest::multipart::Form::new()
        .text("name", upload.name.clone())
        .part("file", file)
}

fn failed(label: &str, status: reqwest::StatusCode) -> String {
    format!("{label} 목소리 등록 실패: HTTP {}", status.as_u16())
}

/// Soniox 목소리가 대화 모델용으로 준비됐는지. 실패면 오류, 아직이면 false.
fn soniox_ready(voice: &SonioxVoice) -> Result<bool, String> {
    match voice
        .models
        .iter()
        .find(|entry| entry.model == SONIOX_TTS_MODEL)
        .map(|entry| entry.status.as_str())
    {
        Some("ready") => Ok(true),
        Some("failed") => Err("Soniox가 이 음성으로 목소리를 만들지 못했습니다".to_string()),
        _ => Ok(false),
    }
}

async fn create_soniox(
    client: &reqwest::Client,
    key: &str,
    upload: &Upload<'_>,
) -> Result<String, String> {
    let response = client
        .post(SONIOX_VOICES_URL)
        .bearer_auth(key)
        .multipart(form(upload))
        .send()
        .await
        .map_err(|e| format!("Soniox 목소리 등록 실패: {}", e.without_url()))?;
    if !response.status().is_success() {
        return Err(failed("Soniox", response.status()));
    }
    let created: SonioxVoice = response
        .json()
        .await
        .map_err(|_| "Soniox 응답을 읽을 수 없습니다".to_string())?;
    // 만든 직후에는 준비 중일 수 있다. 잠시 기다려 보고, 그래도 준비 중이면 ID만 돌려준다.
    let url = format!("{SONIOX_VOICES_URL}/{}", created.id);
    for _ in 0..READY_POLL_ATTEMPTS {
        let current: SonioxVoice = client
            .get(&url)
            .bearer_auth(key)
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(|e| format!("Soniox 목소리 상태 확인 실패: {}", e.without_url()))?
            .json()
            .await
            .map_err(|_| "Soniox 응답을 읽을 수 없습니다".to_string())?;
        if soniox_ready(&current)? {
            break;
        }
        tokio::time::sleep(READY_POLL_INTERVAL).await;
    }
    Ok(created.id)
}

async fn create_grok(
    client: &reqwest::Client,
    key: &str,
    upload: &Upload<'_>,
) -> Result<String, String> {
    let response = client
        .post(GROK_VOICES_URL)
        .bearer_auth(key)
        .multipart(form(upload))
        .send()
        .await
        .map_err(|e| format!("xAI 목소리 등록 실패: {}", e.without_url()))?;
    if !response.status().is_success() {
        return Err(failed("xAI", response.status()));
    }
    let created: GrokVoice = response
        .json()
        .await
        .map_err(|_| "xAI 응답을 읽을 수 없습니다".to_string())?;
    Ok(created.voice_id)
}

fn voice_key(state: &AppState, provider: VoiceProvider) -> Result<String, String> {
    state.secret(provider.secret_name()).ok_or_else(|| {
        format!(
            "상단 메뉴의 설정에서 {} API 키를 입력하세요",
            provider.label()
        )
    })
}

/// 대화에 바로 쓸 수 있는 목소리만 남긴다.
fn usable_soniox(page: VoicePage<SonioxVoice>) -> Vec<UploadedVoice> {
    page.voices
        .into_iter()
        .filter(|voice| soniox_ready(voice) == Ok(true))
        .map(|voice| UploadedVoice {
            id: voice.id,
            name: voice.name,
            created_at: voice.created_at,
        })
        .collect()
}

fn usable_grok(page: VoicePage<GrokVoice>) -> Vec<UploadedVoice> {
    page.voices
        .into_iter()
        .map(|voice| UploadedVoice {
            id: voice.voice_id,
            name: voice.name.unwrap_or_default(),
            created_at: voice.created_at.unwrap_or_default(),
        })
        .collect()
}

async fn fetch_voices<T: serde::de::DeserializeOwned>(
    url: &str,
    key: &str,
    label: &str,
) -> Result<VoicePage<T>, String> {
    let response = crate::net::client()
        .get(format!("{url}?limit={LIST_LIMIT}"))
        .bearer_auth(key)
        .send()
        .await
        .map_err(|e| format!("{label} 목소리 목록 요청 실패: {}", e.without_url()))?;
    if !response.status().is_success() {
        return Err(format!(
            "{label} 목소리 목록 요청 실패: HTTP {}",
            response.status().as_u16()
        ));
    }
    response
        .json()
        .await
        .map_err(|_| format!("{label} 응답을 읽을 수 없습니다"))
}

/// 이 API 키의 계정에 올라가 있는 목소리 목록.
#[tauri::command]
pub async fn list_voices(
    provider: VoiceProvider,
    state: State<'_, AppState>,
) -> Result<Vec<UploadedVoice>, String> {
    let key = voice_key(&state, provider)?;
    let label = provider.label();
    match provider {
        VoiceProvider::Soniox => fetch_voices(SONIOX_VOICES_URL, &key, label)
            .await
            .map(usable_soniox),
        VoiceProvider::Grok => fetch_voices(GROK_VOICES_URL, &key, label)
            .await
            .map(usable_grok),
    }
}

/// 참고 음성을 올려 목소리 ID를 돌려준다. 본문은 파일 바이트, 나머지는 헤더로 온다.
#[tauri::command]
pub async fn create_voice(
    request: Request<'_>,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let upload = parse_upload(&request)?;
    let provider = upload.provider;
    let key = voice_key(&state, provider)?;
    let client = crate::net::client();
    match provider {
        VoiceProvider::Soniox => create_soniox(&client, &key, &upload).await,
        VoiceProvider::Grok => create_grok(&client, &key, &upload).await,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn soniox(status: &str) -> SonioxVoice {
        SonioxVoice {
            id: "v".into(),
            name: "마린".into(),
            created_at: "2026-12-08T01:11:39Z".into(),
            models: vec![SonioxModelStatus {
                model: SONIOX_TTS_MODEL.into(),
                status: status.into(),
            }],
        }
    }

    #[test]
    fn only_plain_audio_file_names_pass() {
        assert!(is_audio_file_name("reference.wav"));
        assert!(is_audio_file_name("voice-1.mp3"));
        for bad in [
            "reference",
            "a.exe",
            "../a.wav",
            "a b.wav",
            ".wav",
            "a.wav.sh",
        ] {
            assert!(!is_audio_file_name(bad), "{bad}");
        }
    }

    #[test]
    fn voice_names_arrive_as_escaped_json() {
        assert_eq!(
            parse_voice_name(r#""\ub9c8\ub9b0 #1a2b""#).as_deref(),
            Some("마린 #1a2b")
        );
        for bad in ["마린", "\"\"", r#""a\nb""#, "{}"] {
            assert_eq!(parse_voice_name(bad), None, "{bad}");
        }
        let long = format!("\"{}\"", "a".repeat(MAX_NAME_CHARS + 1));
        assert_eq!(parse_voice_name(&long), None);
    }

    #[test]
    fn only_voices_ready_for_the_tts_model_are_listed() {
        let page = VoicePage {
            voices: vec![soniox("ready"), soniox("processing"), soniox("failed")],
        };
        let expected = UploadedVoice {
            id: "v".into(),
            name: "마린".into(),
            created_at: "2026-12-08T01:11:39Z".into(),
        };
        assert_eq!(usable_soniox(page), vec![expected]);
    }

    #[test]
    fn grok_voices_may_have_no_name() {
        let page = serde_json::from_str(r#"{"voices":[{"voice_id":"nlbqfwie","name":null}]}"#);
        let voices = usable_grok(page.unwrap());
        assert_eq!(voices[0].id, "nlbqfwie");
        assert_eq!(voices[0].name, "");
    }

    #[test]
    fn soniox_readiness_follows_the_tts_model_status() {
        assert_eq!(soniox_ready(&soniox("ready")), Ok(true));
        assert_eq!(soniox_ready(&soniox("processing")), Ok(false));
        assert!(soniox_ready(&soniox("failed")).is_err());
        let other_model = SonioxVoice {
            models: vec![],
            ..soniox("ready")
        };
        assert_eq!(soniox_ready(&other_model), Ok(false));
    }
}
