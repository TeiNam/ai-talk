mod app_icon;
mod bedrock;
mod chat;
mod config;
mod furigana;
mod grok;
mod history;
mod llm;
mod migrate;
mod models;
mod net;
mod prompt;
mod settings;
mod soniox;
mod state;
mod transcript;
mod update;
mod voice;
mod weather;

use serde::Serialize;
use settings::{Provider, SONIOX_SECRET, Settings};
use state::AppState;
use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{
    AppHandle, Emitter, Manager, RunEvent, State, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};

/// Dock·메뉴·메뉴 막대에 보이는 앱 이름. tauri.conf.json의 productName과 같다.
const APP_NAME: &str = "A.I Talk!";
/// 기본 "Quit …"은 개발 모드에서 실행 파일 이름(talk-with-ai)을 붙여서 직접 정한다.
const QUIT_TEXT: &str = "A.I Talk! 종료";
const SETTINGS_WINDOW: &str = "settings";
const SETTINGS_CHANGED: &str = "settings-changed";
const MAIN_WINDOW: &str = "main";
const MENU_SETTINGS: &str = "settings";
const MENU_UPDATE: &str = "check-update";
const MENU_ABOUT: &str = "about";
/// 설정 창의 정보 탭 이름(settings.ts의 TABS).
const ABOUT_TAB: &str = "about";
const TRAY_SETTINGS: &str = "tray-settings";
const TRAY_SHOW: &str = "tray-show";
/// 열려 있는 설정 창에 특정 탭을 보이라고 알리는 이벤트. 값은 탭 이름(settings.ts의 TABS).
const SETTINGS_OPEN_TAB: &str = "settings-open-tab";
/// 정보 탭을 열면서 바로 업데이트를 확인하라는 표시. 새 창은 주소의 #으로 받는다.
const UPDATE_TAB: &str = "update";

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
    let icon = settings.app_icon;
    state.save_settings(settings)?;
    if let Err(e) = app_icon::apply(&app, icon) {
        eprintln!("{e}");
    }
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

/// macOS 시스템 설정의 개인정보 보호 및 보안 › 마이크 화면.
const MICROPHONE_PRIVACY_URL: &str =
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone";

/// 시스템 설정의 마이크 권한 화면을 연다. 주소는 고정이고 웹뷰에서 받지 않는다.
#[tauri::command]
fn open_microphone_settings() -> Result<(), String> {
    std::process::Command::new("open")
        .arg(MICROPHONE_PRIVACY_URL)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("시스템 설정을 열지 못했습니다: {e}"))
}

/// 정보 탭의 링크. 웹뷰는 이름만 보내고 주소는 여기 정해 둔 것만 연다.
fn about_link(name: &str) -> Option<&'static str> {
    match name {
        "repository" => Some("https://github.com/TeiNam/ai-talk"),
        "homepage" => Some("https://rastalion.dev"),
        "license" => Some("https://polyformproject.org/licenses/noncommercial/1.0.0"),
        _ => None,
    }
}

/// 정보 탭의 링크를 기본 브라우저로 연다.
#[tauri::command]
fn open_about_link(name: String) -> Result<(), String> {
    let url = about_link(&name).ok_or("열 수 없는 링크입니다")?;
    std::process::Command::new("open")
        .arg(url)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("브라우저를 열지 못했습니다: {e}"))
}

/// 대화 창의 설정 버튼. 메뉴의 "설정…"과 같은 창을 연다.
#[tauri::command]
fn show_settings(app: AppHandle) {
    open_settings(&app);
}

fn open_settings(app: &AppHandle) {
    open_settings_at(app, None);
}

/// 설정 창을 연다. tab을 주면 그 탭을 보인다(이미 열린 창에는 이벤트로, 새 창에는 주소의 #으로).
fn open_settings_at(app: &AppHandle, tab: Option<&str>) {
    let opened = match app.get_webview_window(SETTINGS_WINDOW) {
        Some(window) => {
            if let Some(tab) = tab
                && let Err(e) = window.emit(SETTINGS_OPEN_TAB, tab)
            {
                eprintln!("설정 창에 탭을 알리지 못했습니다: {e}");
            }
            window.set_focus()
        }
        None => WebviewWindowBuilder::new(
            app,
            SETTINGS_WINDOW,
            WebviewUrl::App(
                tab.map_or("settings.html".into(), |tab| format!("settings.html#{tab}"))
                    .into(),
            ),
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
    let update = MenuItemBuilder::with_id(MENU_UPDATE, "업데이트 확인…").build(app)?;
    // macOS 기본 정보 창에는 링크와 라이선스를 둘 수 없어 설정 창의 정보 탭을 연다.
    let about = MenuItemBuilder::with_id(MENU_ABOUT, format!("{APP_NAME} 정보")).build(app)?;
    let app_menu = SubmenuBuilder::new(app, APP_NAME)
        .item(&about)
        .item(&update)
        .separator()
        .item(&settings)
        .separator()
        .quit_with_text(QUIT_TEXT)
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

    let tray_show = MenuItemBuilder::with_id(TRAY_SHOW, "대화 창 보이기").build(app)?;
    let tray_settings = MenuItemBuilder::with_id(TRAY_SETTINGS, "설정…").build(app)?;
    let tray_menu = MenuBuilder::new(app)
        .item(&tray_show)
        .item(&tray_settings)
        .separator()
        .quit_with_text(QUIT_TEXT)
        .build()?;
    let tray = TrayIconBuilder::with_id(app_icon::TRAY_ID)
        .menu(&tray_menu)
        .tooltip(APP_NAME);
    let tray = match app.default_window_icon() {
        Some(icon) => tray.icon(icon.clone()),
        None => tray,
    };
    tray.build(app)?;

    app.on_menu_event(|app, event| {
        let id = event.id().as_ref();
        if id == MENU_SETTINGS || id == TRAY_SETTINGS {
            open_settings(app);
        } else if id == MENU_ABOUT {
            open_settings_at(app, Some(ABOUT_TAB));
        } else if id == MENU_UPDATE {
            open_settings_at(app, Some(UPDATE_TAB));
        } else if id == TRAY_SHOW {
            show_main(app);
        }
    });
    Ok(())
}

/// 숨겨 둔 대화 창을 다시 보인다(Dock 아이콘 클릭, 메뉴 막대 메뉴).
fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW)
        && let Err(e) = window.show().and_then(|()| window.set_focus())
    {
        eprintln!("대화 창을 보이지 못했습니다: {e}");
    }
}

/// 개발 모드(tauri dev)는 .app 묶음 없이 실행 파일로 떠서 macOS가 실행 파일 이름을 앱 이름으로 쓴다.
/// 프로세스 이름을 앱 이름으로 바꿔 둔다. 빌드한 앱은 묶음 정보(productName)로 이미 이 이름이다.
#[cfg(target_os = "macos")]
fn set_process_name() {
    use objc2_foundation::{NSProcessInfo, NSString};
    NSProcessInfo::processInfo().setProcessName(&NSString::from_str(APP_NAME));
}

#[cfg(not(target_os = "macos"))]
fn set_process_name() {}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // .env가 없어도 된다. 저장된 설정이 없을 때의 기본값으로만 쓴다.
    let _ = dotenvy::dotenv();
    set_process_name();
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
            // 설정에서 고른 아이콘으로 Dock과 메뉴 막대 아이콘을 바꾼다(기본은 라이트).
            let icon = app.state::<AppState>().settings().app_icon;
            if let Err(e) = app_icon::apply(app.handle(), icon) {
                eprintln!("{e}");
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
            open_microphone_settings,
            soniox::soniox_temp_key,
            grok::grok_open,
            grok::grok_send_text,
            grok::grok_send_audio,
            grok::grok_close,
            voice::create_voice,
            voice::list_voices,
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
            history::toggle_history,
            update::check_update,
            update::open_release_page,
            open_about_link
        ])
        // 대화 창을 닫으면 끄지 않고 숨긴다. 끄는 것은 메뉴의 "종료"로 한다.
        .on_window_event(|window, event| {
            if window.label() == MAIN_WINDOW
                && let WindowEvent::CloseRequested { api, .. } = event
            {
                api.prevent_close();
                if let Err(e) = window.hide() {
                    eprintln!("대화 창을 숨기지 못했습니다: {e}");
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            // Dock 아이콘을 누르면 숨겨 둔 대화 창을 다시 보인다.
            if let RunEvent::Reopen { .. } = event {
                show_main(app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn about_links_open_only_known_names() {
        assert_eq!(about_link("homepage"), Some("https://rastalion.dev"));
        assert!(about_link("repository").is_some_and(|url| url.ends_with("TeiNam/ai-talk")));
        assert!(about_link("https://evil.example").is_none());
        assert!(open_about_link("file:///etc/passwd".into()).is_err());
    }
}
