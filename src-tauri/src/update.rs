//! 업데이트 확인. GitHub Releases의 최신 릴리스와 지금 버전을 비교만 한다(자동 설치는 하지 않는다).

use std::time::Duration;

use semver::Version;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

const REPOSITORY: &str = "TeiNam/talk-with-ai";
const CHECK_TIMEOUT: Duration = Duration::from_secs(8);
/// GitHub API는 User-Agent를 요구한다. 사용자 정보는 넣지 않는다.
const USER_AGENT: &str = "talk-with-ai-update-check";

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    html_url: String,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current: String,
    pub latest: String,
    pub is_newer: bool,
    pub url: String,
}

fn releases_page() -> String {
    format!("https://github.com/{REPOSITORY}/releases")
}

/// `v1.2.3`, `1.2.3` 같은 태그를 버전으로 읽는다.
fn parse_tag(tag: &str) -> Option<Version> {
    Version::parse(tag.trim().trim_start_matches(['v', 'V'])).ok()
}

fn compare(current: &Version, release: &Release) -> Option<UpdateInfo> {
    let latest = parse_tag(&release.tag_name)?;
    Some(UpdateInfo {
        current: current.to_string(),
        latest: latest.to_string(),
        is_newer: latest > *current,
        url: release.html_url.clone(),
    })
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<UpdateInfo, String> {
    let current = app.package_info().version.clone();
    let url = format!("https://api.github.com/repos/{REPOSITORY}/releases/latest");
    let response = reqwest::Client::new()
        .get(url)
        .header("User-Agent", USER_AGENT)
        .header("Accept", "application/vnd.github+json")
        .timeout(CHECK_TIMEOUT)
        .send()
        .await
        .map_err(|e| format!("업데이트를 확인하지 못했습니다: {}", e.without_url()))?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Err(
            "릴리스를 찾지 못했습니다. 아직 릴리스가 없거나 저장소가 비공개입니다.".to_string(),
        );
    }
    if !response.status().is_success() {
        return Err(format!(
            "업데이트를 확인하지 못했습니다: HTTP {}",
            response.status().as_u16()
        ));
    }
    let release: Release = response
        .json()
        .await
        .map_err(|_| "릴리스 정보를 읽을 수 없습니다".to_string())?;
    compare(&current, &release).ok_or_else(|| {
        format!(
            "릴리스 태그를 버전으로 읽을 수 없습니다: {}",
            release.tag_name
        )
    })
}

/// 이 저장소의 릴리스 페이지만 기본 브라우저로 연다.
#[tauri::command]
pub fn open_release_page(url: String) -> Result<(), String> {
    let allowed = releases_page();
    if !(url == allowed || url.starts_with(&format!("{allowed}/"))) {
        return Err("열 수 없는 주소입니다".to_string());
    }
    std::process::Command::new("open")
        .arg(&url)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("브라우저를 열지 못했습니다: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(tag: &str) -> Release {
        Release {
            tag_name: tag.into(),
            html_url: format!("{}/tag/{tag}", releases_page()),
        }
    }

    #[test]
    fn tags_with_or_without_v_are_versions() {
        assert_eq!(parse_tag("v0.2.0"), Some(Version::new(0, 2, 0)));
        assert_eq!(parse_tag("1.10.3"), Some(Version::new(1, 10, 3)));
        assert_eq!(parse_tag("latest"), None);
    }

    #[test]
    fn newer_release_is_reported() {
        let current = Version::new(0, 1, 0);
        assert!(compare(&current, &release("v0.2.0")).unwrap().is_newer);
        assert!(!compare(&current, &release("v0.1.0")).unwrap().is_newer);
        // 숫자로 비교한다(0.10 > 0.9).
        assert!(
            compare(&Version::new(0, 9, 0), &release("v0.10.0"))
                .unwrap()
                .is_newer
        );
        assert_eq!(compare(&current, &release("nightly")), None);
    }

    #[test]
    fn only_this_repository_release_pages_open() {
        assert!(open_release_page("https://evil.example/releases".into()).is_err());
        assert!(open_release_page(format!("{}x", releases_page())).is_err());
        assert!(open_release_page("file:///etc/passwd".into()).is_err());
    }
}
