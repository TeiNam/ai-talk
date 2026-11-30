use serde::Deserialize;
use tauri::State;

use crate::settings::SONIOX_SECRET;
use crate::state::AppState;

const TEMP_KEY_URL: &str = "https://api.soniox.com/v1/auth/temporary-api-key";
const TEMP_KEY_TTL_SECONDS: u32 = 300;
const USAGES: [&str; 2] = ["transcribe_websocket", "tts_rt"];

#[derive(Deserialize)]
struct TempKeyResponse {
    api_key: String,
}

fn validate_usage(usage: &str) -> Result<(), String> {
    if USAGES.contains(&usage) {
        Ok(())
    } else {
        Err(format!("Unknown Soniox usage type: {usage}"))
    }
}

/// 웹뷰에는 이 임시 키만 넘긴다. 오류에는 상태 코드만 담는다(응답 본문·키 제외).
#[tauri::command]
pub async fn soniox_temp_key(usage: String, state: State<'_, AppState>) -> Result<String, String> {
    validate_usage(&usage)?;
    let api_key = state
        .secret(SONIOX_SECRET)
        .ok_or_else(|| "상단 메뉴의 설정에서 Soniox API 키를 입력하세요".to_string())?;
    let response = reqwest::Client::new()
        .post(TEMP_KEY_URL)
        .bearer_auth(&api_key)
        .json(
            &serde_json::json!({ "usage_type": usage, "expires_in_seconds": TEMP_KEY_TTL_SECONDS }),
        )
        .send()
        .await
        .map_err(|e| format!("Soniox 임시 키 요청 실패: {}", e.without_url()))?;
    if !response.status().is_success() {
        return Err(format!(
            "Soniox 임시 키 요청 실패: HTTP {}",
            response.status().as_u16()
        ));
    }
    let body: TempKeyResponse = response
        .json()
        .await
        .map_err(|_| "Soniox 임시 키 응답을 읽을 수 없습니다".to_string())?;
    Ok(body.api_key)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_usages_pass() {
        assert!(validate_usage("transcribe_websocket").is_ok());
        assert!(validate_usage("tts_rt").is_ok());
        assert!(validate_usage("other").is_err());
    }
}
