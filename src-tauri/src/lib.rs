mod bedrock;
mod config;
mod prompt;
mod soniox;
mod transcript;

use config::Config;
use tauri::State;

#[tauri::command]
fn check_config(config: State<'_, Result<Config, String>>) -> Result<(), String> {
    config.inner().as_ref().map(|_| ()).map_err(Clone::clone)
}

/// 웹뷰에서 난 오류를 개발 로그에 남긴다.
#[tauri::command]
fn report_error(message: String) {
    eprintln!("[webview] {message}");
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // .env가 없어도 된다(환경 변수로 줄 수 있다). 빠진 값은 Config 검증이 알려 준다.
    let _ = dotenvy::dotenv();
    let config = Config::from_lookup(|name| std::env::var(name).ok());
    tauri::Builder::default()
        .manage(config)
        .manage(bedrock::ChatState::default())
        .invoke_handler(tauri::generate_handler![
            check_config,
            report_error,
            soniox::soniox_temp_key,
            bedrock::chat_stream,
            bedrock::chat_cancel,
            transcript::append_transcript
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
