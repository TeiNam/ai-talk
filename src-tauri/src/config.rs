use std::path::PathBuf;

const DEFAULT_TRANSCRIPT_FOLDER: &str = "Documents/TalkWithMarin";

/// 대화 기록 폴더. `TRANSCRIPT_DIR`가 없으면 `~/Documents/TalkWithMarin`.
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
            PathBuf::from("/Users/x/Documents/TalkWithMarin")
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
