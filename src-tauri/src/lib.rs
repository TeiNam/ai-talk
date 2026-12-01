mod bedrock;
mod chat;
mod config;
mod furigana;
mod grok;
mod history;
mod llm;
mod models;
mod prompt;
mod settings;
mod soniox;
mod state;
mod transcript;
mod voice;
mod weather;

use serde::Serialize;
use settings::{Provider, SONIOX_SECRET, Settings};
use state::AppState;
use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

const SETTINGS_WINDOW: &str = "settings";
const SETTINGS_CHANGED: &str = "settings-changed";
const MENU_SETTINGS: &str = "settings";
const TRAY_SETTINGS: &str = "tray-settings";

#[tauri::command]
fn check_config(state: State<'_, AppState>) -> Result<(), String> {
    state.problem().map_or(Ok(()), Err)
}

/// 설정 창에 보낼 내용. 키는 저장 여부만 알려 주고 값은 보내지 않는다.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SettingsView {
    settings: Settings,
    saved_keys: Vec<&'static str>,
}

const KEY_PROVIDERS: [Provider; 4] = [
    Provider::Anthropic,
    Provider::Openai,
    Provider::Gemini,
    Provider::Grok,
];

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> SettingsView {
    let saved_keys = std::iter::once(SONIOX_SECRET)
        .chain(
            KEY_PROVIDERS
                .iter()
                .filter_map(|provider| provider.secret_name()),
        )
        .filter(|name| state.has_secret(name))
        .collect();
    SettingsView {
        settings: state.settings(),
        saved_keys,
    }
}

#[tauri::command]
fn save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: Settings,
) -> Result<(), String> {
    state.save_settings(settings)?;
    notify_changed(&app);
    Ok(())
}

#[tauri::command]
fn set_secret(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    value: String,
) -> Result<(), String> {
    state.set_secret(&name, &value)?;
    notify_changed(&app);
    Ok(())
}

/// 대화 창이 설정을 다시 확인하도록 알린다.
fn notify_changed(app: &AppHandle) {
    if let Err(e) = app.emit(SETTINGS_CHANGED, ()) {
        eprintln!("설정 변경을 알리지 못했습니다: {e}");
    }
}

/// 웹뷰에서 난 오류를 개발 로그에 남긴다.
#[tauri::command]
fn report_error(message: String) {
    eprintln!("[webview] {message}");
}

/// 대화 창의 설정 버튼. 메뉴의 "설정…"과 같은 창을 연다.
#[tauri::command]
fn show_settings(app: AppHandle) {
    open_settings(&app);
}

fn open_settings(app: &AppHandle) {
    let opened = match app.get_webview_window(SETTINGS_WINDOW) {
        Some(window) => window.set_focus(),
        None => WebviewWindowBuilder::new(
            app,
            SETTINGS_WINDOW,
            WebviewUrl::App("settings.html".into()),
        )
        .title("설정")
        .inner_size(520.0, 600.0)
        .resizable(false)
        .build()
        .map(|_| ()),
    };
    if let Err(e) = opened {
        eprintln!("설정 창을 열지 못했습니다: {e}");
    }
}

/// 상단 앱 메뉴와 메뉴 막대 아이콘 양쪽에 "설정…"을 둔다. 위젯에 포커스가 없어도 아이콘으로 열 수 있다.
fn build_menus(app: &tauri::App) -> tauri::Result<()> {
    let settings = MenuItemBuilder::with_id(MENU_SETTINGS, "설정…")
        .accelerator("CmdOrCtrl+,")
        .build(app)?;
    let app_menu = SubmenuBuilder::new(app, "Talk with Marin")
        .item(&settings)
        .separator()
        .quit()
        .build()?;
    // 편집 메뉴가 없으면 입력란에서 붙여넣기 단축키가 동작하지 않는다.
    let edit_menu = SubmenuBuilder::new(app, "편집")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;
    app.set_menu(
        MenuBuilder::new(app)
            .items(&[&app_menu, &edit_menu])
            .build()?,
    )?;

    let tray_settings = MenuItemBuilder::with_id(TRAY_SETTINGS, "설정…").build(app)?;
    let tray_menu = MenuBuilder::new(app)
        .item(&tray_settings)
        .separator()
        .quit()
        .build()?;
    let tray = TrayIconBuilder::new()
        .menu(&tray_menu)
        .tooltip("Talk with Marin");
    let tray = match app.default_window_icon() {
        Some(icon) => tray.icon(icon.clone()),
        None => tray,
    };
    tray.build(app)?;

    app.on_menu_event(|app, event| {
        if event.id() == MENU_SETTINGS || event.id() == TRAY_SETTINGS {
            open_settings(app);
        }
    });
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // .env가 없어도 된다. 저장된 설정이 없을 때의 기본값으로만 쓴다.
    let _ = dotenvy::dotenv();
    tauri::Builder::default()
        // 위젯을 끌어다 둔 위치를 기억했다가 다음에 켤 때 그 자리에 띄운다. 크기는 고정이라 위치만 저장한다.
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(tauri_plugin_window_state::StateFlags::POSITION)
                .with_denylist(&[SETTINGS_WINDOW])
                .build(),
        )
        .manage(chat::ChatState::default())
        .manage(grok::GrokSessions::default())
        .setup(|app| {
            let config_dir = app.path().app_config_dir()?;
            let state = AppState::load(config_dir, |name| std::env::var(name).ok());
            // 켤 때 보관 기간(14일)이 지난 대화를 지운다.
            history::remove_expired(&state.transcript_dir);
            app.manage(state);
            // 메뉴가 없어도 대화는 할 수 있으므로 실패해도 앱은 띄운다.
            if let Err(e) = build_menus(app) {
                eprintln!("메뉴를 만들지 못했습니다: {e}");
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            check_config,
            get_settings,
            save_settings,
            set_secret,
            report_error,
            show_settings,
            soniox::soniox_temp_key,
            grok::grok_open,
            grok::grok_send_text,
            grok::grok_send_audio,
            grok::grok_close,
            voice::create_voice,
            models::list_models,
            furigana::furigana,
            weather::search_places,
            chat::chat_stream,
            chat::chat_cancel,
            chat::assist_stream,
            transcript::append_transcript,
            history::list_conversations,
            history::read_conversation,
            history::read_review,
            history::save_review,
            history::delete_conversation,
            history::toggle_history
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
