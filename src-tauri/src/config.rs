use std::path::PathBuf;

const DEFAULT_TRANSCRIPT_FOLDER: &str = "Documents/AI-Talk";
/// 예전 기본 폴더. 앱을 켤 때 새 폴더로 옮긴다.
const LEGACY_TRANSCRIPT_FOLDER: &str = "Documents/TalkWithMarin";

/// 예전 기본 대화 기록 폴더. `TRANSCRIPT_DIR`로 폴더를 정했으면 옮길 것이 없어 None.
pub fn legacy_transcript_dir(env: impl Fn(&str) -> Option<String>) -> Option<PathBuf> {
    let is_set = |name: &str| env(name).is_some_and(|v| !v.trim().is_empty());
    if is_set("TRANSCRIPT_DIR") || !is_set("HOME") {
        return None;
    }
    Some(PathBuf::from(env("HOME")?.trim()).join(LEGACY_TRANSCRIPT_FOLDER))
}

/// 대화 기록 폴더. `TRANSCRIPT_DIR`가 없으면 `~/Documents/AI-Talk`.
pub fn transcript_dir(env: impl Fn(&str) -> Option<String>) -> PathBuf {
    let value = |name: &str| {
        env(name)
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
    };
    value("TRANSCRIPT_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            PathBuf::from(value("HOME").unwrap_or_else(|| ".".to_string()))
                .join(DEFAULT_TRANSCRIPT_FOLDER)
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lookup<'a>(pairs: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
        move |k| {
            pairs
                .iter()
                .find(|(n, _)| *n == k)
                .map(|(_, v)| v.to_string())
        }
    }

    #[test]
    fn transcript_dir_defaults_under_home_and_can_be_overridden() {
        assert_eq!(
            transcript_dir(lookup(&[("HOME", "/Users/x")])),
            PathBuf::from("/Users/x/Documents/AI-Talk")
        );
        assert_eq!(
            legacy_transcript_dir(lookup(&[("HOME", "/Users/x")])),
            Some(PathBuf::from("/Users/x/Documents/TalkWithMarin"))
        );
        assert_eq!(
            legacy_transcript_dir(lookup(&[
                ("HOME", "/Users/x"),
                ("TRANSCRIPT_DIR", "/tmp/t")
            ])),
            None
        );
        assert_eq!(
            transcript_dir(lookup(&[
                ("HOME", "/Users/x"),
                ("TRANSCRIPT_DIR", "/tmp/t")
            ])),
            PathBuf::from("/tmp/t")
        );
    }
}
