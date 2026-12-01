//! 앱 아이콘 바꾸기. 설정에서 고른 아이콘을 Dock과 메뉴 막대 아이콘에 바로 쓴다.
//!
//! Finder에 보이는 앱 묶음 아이콘(icon.icns)은 빌드할 때 정해지는 라이트 아이콘이다.
//! macOS는 실행 중인 앱의 Dock 아이콘만 바꿀 수 있어서, 켤 때마다 고른 아이콘을 다시 넣는다.

use tauri::AppHandle;
use tauri::image::Image;

use crate::settings::AppIcon;

/// 메뉴 막대(트레이) 아이콘의 id. lib.rs가 이 id로 만든다.
pub const TRAY_ID: &str = "main";

const LIGHT_PNG: &[u8] = include_bytes!("../icons/app-light.png");
const DARK_PNG: &[u8] = include_bytes!("../icons/app-dark.png");

/// 정보 창에 보이는 대표 아이콘. 고른 앱 아이콘과 상관없이 라이트다.
pub fn about_icon() -> Option<Image<'static>> {
    Image::from_bytes(LIGHT_PNG).ok()
}

fn png_of(icon: AppIcon) -> &'static [u8] {
    match icon {
        AppIcon::Light => LIGHT_PNG,
        AppIcon::Dark => DARK_PNG,
    }
}

#[cfg(target_os = "macos")]
fn set_dock_icon(app: &AppHandle, png: &'static [u8]) -> Result<(), String> {
    app.run_on_main_thread(move || {
        use objc2::{AllocAnyThread, MainThreadMarker};
        use objc2_app_kit::{NSApplication, NSImage};
        use objc2_foundation::NSData;

        // run_on_main_thread 안이므로 메인 스레드다.
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        let data = NSData::with_bytes(png);
        let Some(image) = NSImage::initWithData(NSImage::alloc(), &data) else {
            eprintln!("앱 아이콘 그림을 읽지 못했습니다");
            return;
        };
        // SAFETY: 메인 스레드에서 공유 NSApplication에 살아 있는 NSImage를 넘긴다(Tauri의 개발용 아이콘 설정과 같은 호출).
        unsafe { NSApplication::sharedApplication(mtm).setApplicationIconImage(Some(&image)) };
    })
    .map_err(|e| format!("앱 아이콘을 바꾸지 못했습니다: {e}"))
}

#[cfg(not(target_os = "macos"))]
fn set_dock_icon(_app: &AppHandle, _png: &'static [u8]) -> Result<(), String> {
    Ok(())
}

/// 고른 아이콘을 Dock과 메뉴 막대 아이콘에 넣는다.
pub fn apply(app: &AppHandle, icon: AppIcon) -> Result<(), String> {
    let png = png_of(icon);
    set_dock_icon(app, png)?;
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let image = Image::from_bytes(png)
            .map_err(|e| format!("메뉴 막대 아이콘을 읽지 못했습니다: {e}"))?;
        tray.set_icon(Some(image))
            .map_err(|e| format!("메뉴 막대 아이콘을 바꾸지 못했습니다: {e}"))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn both_icons_are_png() {
        const PNG_SIGNATURE: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
        assert!(png_of(AppIcon::Light).starts_with(&PNG_SIGNATURE));
        assert!(png_of(AppIcon::Dark).starts_with(&PNG_SIGNATURE));
        assert_ne!(png_of(AppIcon::Light), png_of(AppIcon::Dark));
    }
}
