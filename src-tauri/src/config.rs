use std::path::PathBuf;

const DEFAULT_AWS_REGION: &str = "ap-northeast-2";
const DEFAULT_BEDROCK_MODEL_ID: &str = "global.anthropic.claude-haiku-5-5";
const DEFAULT_TRANSCRIPT_FOLDER: &str = "Documents/TalkWithMarin";
const REQUIRED: [&str; 2] = ["SONIOX_API_KEY", "AWS_PROFILE"];

#[derive(Clone)]
pub struct Config {
    pub soniox_api_key: String,
    pub aws_profile: String,
    pub aws_region: String,
    pub bedrock_model_id: String,
    pub transcript_dir: PathBuf,
}

// 키가 로그에 찍히지 않도록 Debug를 직접 구현한다.
impl std::fmt::Debug for Config {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Config")
            .field("soniox_api_key", &"<redacted>")
            .field("aws_profile", &self.aws_profile)
            .field("aws_region", &self.aws_region)
            .field("bedrock_model_id", &self.bedrock_model_id)
            .field("transcript_dir", &self.transcript_dir)
            .finish()
    }
}

impl Config {
    /// 오류 문구에는 변수 이름만 넣는다. 값은 절대 넣지 않는다.
    pub fn from_lookup(get: impl Fn(&str) -> Option<String>) -> Result<Config, String> {
        let value = |name: &str| {
            get(name)
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
        };
        let missing: Vec<&str> = REQUIRED
            .into_iter()
            .filter(|name| value(name).is_none())
            .collect();
        if !missing.is_empty() {
            return Err(format!("Missing required settings: {}", missing.join(", ")));
        }
        Ok(Config {
            soniox_api_key: value("SONIOX_API_KEY").unwrap_or_default(),
            aws_profile: value("AWS_PROFILE").unwrap_or_default(),
            aws_region: value("AWS_REGION").unwrap_or_else(|| DEFAULT_AWS_REGION.to_string()),
            bedrock_model_id: value("BEDROCK_MODEL_ID")
                .unwrap_or_else(|| DEFAULT_BEDROCK_MODEL_ID.to_string()),
            transcript_dir: value("TRANSCRIPT_DIR")
                .map(PathBuf::from)
                .unwrap_or_else(|| {
                    PathBuf::from(value("HOME").unwrap_or_else(|| ".".to_string()))
                        .join(DEFAULT_TRANSCRIPT_FOLDER)
                }),
        })
    }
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
    fn missing_and_blank_values_are_named() {
        let err = Config::from_lookup(lookup(&[("SONIOX_API_KEY", "  ")])).unwrap_err();
        assert_eq!(
            err,
            "Missing required settings: SONIOX_API_KEY, AWS_PROFILE"
        );
    }

    #[test]
    fn defaults_apply() {
        let c =
            Config::from_lookup(lookup(&[("SONIOX_API_KEY", "k"), ("AWS_PROFILE", "p")])).unwrap();
        assert_eq!(c.aws_region, "ap-northeast-2");
        assert_eq!(c.bedrock_model_id, "global.anthropic.claude-haiku-5-5");
    }

    #[test]
    fn transcript_dir_defaults_under_home_and_can_be_overridden() {
        let base = [
            ("SONIOX_API_KEY", "k"),
            ("AWS_PROFILE", "p"),
            ("HOME", "/Users/x"),
        ];
        let c = Config::from_lookup(lookup(&base)).unwrap();
        assert_eq!(
            c.transcript_dir,
            PathBuf::from("/Users/x/Documents/TalkWithMarin")
        );
        let custom = [base[0], base[1], ("TRANSCRIPT_DIR", "/tmp/t")];
        assert_eq!(
            Config::from_lookup(lookup(&custom)).unwrap().transcript_dir,
            PathBuf::from("/tmp/t")
        );
    }

    #[test]
    fn error_never_contains_a_value() {
        let err = Config::from_lookup(lookup(&[("SONIOX_API_KEY", "secret-value")])).unwrap_err();
        assert!(!err.contains("secret-value"));
    }
}
