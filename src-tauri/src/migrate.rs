//! 앱 이름을 바꾸기 전(com.teinam.talkwithai, TalkWithMarin)에 쓰던 자리의 데이터를 새 자리로 옮긴다.
use std::path::Path;

/// 예전 앱 식별자. 설정 폴더 이름과 키체인 서비스 이름이었다.
pub const LEGACY_IDENTIFIER: &str = "com.teinam.talkwithai";

/// 새 자리가 비어 있고 예전 자리에 있을 때만 옮긴다. 옮겼으면 true.
pub fn move_if_absent(old: &Path, new: &Path) -> std::io::Result<bool> {
    if new.exists() || !old.exists() {
        return Ok(false);
    }
    if let Some(parent) = new.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::rename(old, new)?;
    Ok(true)
}

/// 실패해도 앱은 켠다. 새 자리에서 빈 상태로 시작하고 예전 데이터는 그대로 남는다.
pub fn move_or_report(what: &str, old: &Path, new: &Path) {
    if let Err(e) = move_if_absent(old, new) {
        eprintln!("예전 {what}을(를) 옮기지 못했습니다: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moves_only_when_the_new_place_is_empty() {
        let dir = std::env::temp_dir().join(format!("ai-talk-migrate-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let (old, new) = (dir.join("old"), dir.join("nested/new"));
        assert!(!move_if_absent(&old, &new).unwrap()); // 옮길 것이 없다
        std::fs::create_dir_all(&old).unwrap();
        std::fs::write(old.join("a.txt"), "1").unwrap();
        assert!(move_if_absent(&old, &new).unwrap());
        assert_eq!(std::fs::read_to_string(new.join("a.txt")).unwrap(), "1");
        // 새 자리에 이미 있으면 예전 것을 덮어쓰지 않는다.
        std::fs::create_dir_all(&old).unwrap();
        assert!(!move_if_absent(&old, &new).unwrap());
        assert!(old.exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
