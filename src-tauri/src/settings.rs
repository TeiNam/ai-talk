use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

const DEFAULT_AWS_REGION: &str = "ap-northeast-2";
const DEFAULT_BEDROCK_MODEL_ID: &str = "global.anthropic.claude-haiku-5-5";
const DEFAULT_OLLAMA_URL: &str = "http://localhost:11434/v1";
const DEFAULT_LMSTUDIO_URL: &str = "http://localhost:1234/v1";
const MAX_FIELD_CHARS: usize = 200;

/// 키체인에 두는 비밀값 이름. Soniox와 키가 필요한 프로바이더들이다.
pub const SONIOX_SECRET: &str = "soniox";
/// xAI 키는 Grok 대화 모델과 Grok 음성이 함께 쓴다.
pub const GROK_SECRET: &str = "grok";
const SECRET_NAMES: [&str; 5] = [SONIOX_SECRET, "anthropic", "openai", "gemini", GROK_SECRET];

pub fn validate_secret_name(name: &str) -> Result<&str, String> {
    if SECRET_NAMES.contains(&name) {
        Ok(name)
    } else {
        Err("알 수 없는 키 이름입니다".to_string())
    }
}

/// 저장된 키가 없을 때 대신 읽는 환경 변수(.env 포함).
pub fn secret_env_name(name: &str) -> Option<&'static str> {
    match name {
        "soniox" => Some("SONIOX_API_KEY"),
        "anthropic" => Some("ANTHROPIC_API_KEY"),
        "openai" => Some("OPENAI_API_KEY"),
        "gemini" => Some("GEMINI_API_KEY"),
        "grok" => Some("XAI_API_KEY"),
        _ => None,
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Bedrock,
    Anthropic,
    Openai,
    Gemini,
    Grok,
    Ollama,
    Lmstudio,
}

impl Provider {
    pub fn label(self) -> &'static str {
        match self {
            Provider::Bedrock => "Amazon Bedrock",
            Provider::Anthropic => "Anthropic",
            Provider::Openai => "OpenAI",
            Provider::Gemini => "Gemini",
            Provider::Grok => "Grok",
            Provider::Ollama => "Ollama",
            Provider::Lmstudio => "LM Studio",
        }
    }

    /// 키체인에서 찾을 키 이름. Bedrock과 로컬 서버는 키가 없다.
    pub fn secret_name(self) -> Option<&'static str> {
        match self {
            Provider::Anthropic => Some("anthropic"),
            Provider::Openai => Some("openai"),
            Provider::Gemini => Some("gemini"),
            Provider::Grok => Some(GROK_SECRET),
            Provider::Bedrock | Provider::Ollama | Provider::Lmstudio => None,
        }
    }
}

/// 듣기(STT)와 말하기(TTS)를 맡는 음성 프로바이더.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum VoiceProvider {
    #[default]
    Soniox,
    Grok,
}

impl VoiceProvider {
    pub fn label(self) -> &'static str {
        match self {
            VoiceProvider::Soniox => "Soniox",
            VoiceProvider::Grok => "xAI Grok",
        }
    }

    pub fn secret_name(self) -> &'static str {
        match self {
            VoiceProvider::Soniox => SONIOX_SECRET,
            VoiceProvider::Grok => GROK_SECRET,
        }
    }
}

/// 캐릭터의 말투. 기본은 친구 사이의 반말·평어체.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SpeechStyle {
    #[default]
    Casual,
    /// 언어 시험 대비용 표준 정중체.
    Standard,
    Business,
    /// 일본어 전용.
    Gyaru,
    Yankee,
    /// 영어 전용. 아프리카계 미국인 영어(AAVE)와 인도 영어.
    Aave,
    Indian,
}

impl SpeechStyle {
    /// 한 언어에만 있는 말투를 다른 언어로 연습할 때는 캐주얼로 말한다. 웹뷰(providers.ts)의 language와 같다.
    pub fn for_language(self, language: &str) -> SpeechStyle {
        let only = match self {
            SpeechStyle::Gyaru | SpeechStyle::Yankee => "ja",
            SpeechStyle::Aave | SpeechStyle::Indian => "en",
            _ => return self,
        };
        if language == only {
            self
        } else {
            SpeechStyle::Casual
        }
    }
}

/// 캐릭터가 어느 성별이 흔히 쓰는 표현으로 말할지.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SpeakerGender {
    #[default]
    Female,
    Male,
}

/// 앱 아이콘(Dock·메뉴 막대). 기본은 라이트.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AppIcon {
    #[default]
    Light,
    Dark,
}

/// 날씨를 볼 곳. 도시를 검색해 고르거나 현재 위치로 정한다.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Place {
    /// 화면과 AI 지시문에 쓰는 이름. 예: "서울, 대한민국".
    pub name: String,
    pub latitude: f64,
    pub longitude: f64,
}

impl Place {
    fn validated(self) -> Result<Place, String> {
        let name = clean_field("위치 이름", &self.name)?;
        let is_on_earth =
            (-90.0..=90.0).contains(&self.latitude) && (-180.0..=180.0).contains(&self.longitude);
        if name.is_empty() || !is_on_earth {
            return Err("위치 값이 올바르지 않습니다".to_string());
        }
        Ok(Place { name, ..self })
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub provider: Provider,
    pub voice_provider: VoiceProvider,
    pub speech_style: SpeechStyle,
    pub speaker_gender: SpeakerGender,
    /// 켜면 위치의 날씨를 AI 지시문에 넣는다. 기본은 꺼짐.
    pub weather_enabled: bool,
    pub place: Option<Place>,
    pub app_icon: AppIcon,
    pub aws_profile: String,
    pub aws_region: String,
    /// 프로바이더별 모델 ID.
    pub models: BTreeMap<Provider, String>,
    pub ollama_url: String,
    pub lmstudio_url: String,
}

impl Default for Settings {
    fn default() -> Self {
        Settings::defaults(|_| None)
    }
}

fn clean_field(label: &str, value: &str) -> Result<String, String> {
    let value = value.trim();
    if value.chars().count() > MAX_FIELD_CHARS || value.chars().any(char::is_control) {
        return Err(format!("{label} 값이 올바르지 않습니다"));
    }
    Ok(value.to_string())
}

pub(crate) fn clean_url(label: &str, value: &str) -> Result<String, String> {
    let text = clean_field(label, value)?;
    let invalid = || format!("{label} 주소가 올바르지 않습니다. 예: http://localhost:1234/v1");
    let url = reqwest::Url::parse(&text).map_err(|_| invalid())?;
    let is_http = matches!(url.scheme(), "http" | "https");
    let is_plain = url.username().is_empty()
        && url.password().is_none()
        && url.query().is_none()
        && url.fragment().is_none();
    if !is_http || !is_plain || url.host_str().is_none_or(str::is_empty) {
        return Err(invalid());
    }
    Ok(text.trim_end_matches('/').to_string())
}

impl Settings {
    /// 저장된 설정이 없을 때의 값. 환경 변수(.env)가 있으면 그것을 쓴다.
    pub fn defaults(env: impl Fn(&str) -> Option<String>) -> Settings {
        let value = |name: &str| {
            env(name)
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
        };
        Settings {
            provider: Provider::Bedrock,
            voice_provider: VoiceProvider::Soniox,
            speech_style: SpeechStyle::Casual,
            speaker_gender: SpeakerGender::Female,
            weather_enabled: false,
            place: None,
            app_icon: AppIcon::Light,
            aws_profile: value("AWS_PROFILE").unwrap_or_default(),
            aws_region: value("AWS_REGION").unwrap_or_else(|| DEFAULT_AWS_REGION.to_string()),
            models: BTreeMap::from([
                (
                    Provider::Bedrock,
                    value("BEDROCK_MODEL_ID")
                        .unwrap_or_else(|| DEFAULT_BEDROCK_MODEL_ID.to_string()),
                ),
                (Provider::Anthropic, "claude-haiku-5-5".to_string()),
            ]),
            ollama_url: DEFAULT_OLLAMA_URL.to_string(),
            lmstudio_url: DEFAULT_LMSTUDIO_URL.to_string(),
        }
    }

    /// 설정 창에서 온 값을 다듬고 검사한다.
    pub fn validated(self) -> Result<Settings, String> {
        let models = self
            .models
            .iter()
            .map(|(provider, model)| Ok((*provider, clean_field("모델", model)?)))
            .collect::<Result<BTreeMap<_, _>, String>>()?;
        let aws_region = clean_field("AWS 리전", &self.aws_region)?;
        Ok(Settings {
            provider: self.provider,
            voice_provider: self.voice_provider,
            speech_style: self.speech_style,
            speaker_gender: self.speaker_gender,
            weather_enabled: self.weather_enabled,
            place: self.place.map(Place::validated).transpose()?,
            app_icon: self.app_icon,
            aws_profile: clean_field("AWS 프로필", &self.aws_profile)?,
            aws_region: if aws_region.is_empty() {
                DEFAULT_AWS_REGION.to_string()
            } else {
                aws_region
            },
            models,
            ollama_url: clean_url("Ollama", &self.ollama_url)?,
            lmstudio_url: clean_url("LM Studio", &self.lmstudio_url)?,
        })
    }

    /// OpenAI 호환 방식으로 부르는 프로바이더의 주소. Bedrock은 없다.
    pub fn base_url(&self) -> Option<&str> {
        match self.provider {
            Provider::Bedrock => None,
            Provider::Anthropic => Some("https://api.anthropic.com/v1"),
            Provider::Openai => Some("https://api.openai.com/v1"),
            Provider::Gemini => Some("https://generativelanguage.googleapis.com/v1beta/openai"),
            Provider::Grok => Some("https://api.x.ai/v1"),
            Provider::Ollama => Some(&self.ollama_url),
            Provider::Lmstudio => Some(&self.lmstudio_url),
        }
    }

    /// 지금 고른 프로바이더의 모델 ID.
    pub fn model(&self) -> &str {
        self.models
            .get(&self.provider)
            .map(String::as_str)
            .unwrap_or("")
    }

    /// 대화를 시작할 수 없는 이유. 빠진 항목의 이름만 말하고 값은 넣지 않는다.
    pub fn problem(&self, has_secret: impl Fn(&str) -> bool) -> Option<String> {
        let label = self.provider.label();
        let voice = self.voice_provider;
        let missing: Vec<String> = [
            (!has_secret(voice.secret_name())).then(|| format!("{} API 키", voice.label())),
            (self.provider == Provider::Bedrock && self.aws_profile.is_empty())
                .then(|| "AWS 프로필".to_string()),
            // 음성과 대화 모델이 같은 xAI 키를 쓰면 한 번만 말한다.
            self.provider
                .secret_name()
                .filter(|name| !has_secret(name) && *name != voice.secret_name())
                .map(|_| format!("{label} API 키")),
            self.model().is_empty().then(|| format!("{label} 모델")),
        ]
        .into_iter()
        .flatten()
        .collect();
        if missing.is_empty() {
            None
        } else {
            Some(format!(
                "상단 메뉴의 설정에서 입력하세요: {}",
                missing.join(", ")
            ))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn env<'a>(pairs: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
        move |k| {
            pairs
                .iter()
                .find(|(n, _)| *n == k)
                .map(|(_, v)| v.to_string())
        }
    }
    fn no_keys(_: &str) -> bool {
        false
    }
    fn all_keys(_: &str) -> bool {
        true
    }

    #[test]
    fn defaults_come_from_the_environment() {
        let s = Settings::defaults(env(&[("AWS_PROFILE", "p"), ("BEDROCK_MODEL_ID", "m")]));
        assert_eq!(s.provider, Provider::Bedrock);
        assert_eq!(s.aws_profile, "p");
        assert_eq!(s.aws_region, "ap-northeast-2");
        assert_eq!(s.model(), "m");
        assert_eq!(s.ollama_url, "http://localhost:11434/v1");
        assert_eq!(s.lmstudio_url, "http://localhost:1234/v1");
    }

    #[test]
    fn missing_soniox_key_is_named_without_values() {
        let s = Settings::defaults(env(&[("AWS_PROFILE", "secret-profile")]));
        let problem = s.problem(no_keys).unwrap();
        assert!(problem.contains("Soniox API 키"));
        assert!(!problem.contains("secret-profile"));
    }

    #[test]
    fn grok_voice_needs_the_xai_key_once() {
        let mut s = Settings::defaults(env(&[("AWS_PROFILE", "p")]));
        s.voice_provider = VoiceProvider::Grok;
        let has_only_soniox = |name: &str| name == SONIOX_SECRET;
        assert!(
            s.problem(has_only_soniox)
                .unwrap()
                .contains("xAI Grok API 키")
        );
        s.provider = Provider::Grok;
        s.models.insert(Provider::Grok, "grok-4.7".into());
        let problem = s.problem(has_only_soniox).unwrap();
        assert_eq!(problem.matches("API 키").count(), 1);
        assert_eq!(s.problem(|name| name == GROK_SECRET), None);
    }

    #[test]
    fn bedrock_needs_a_profile() {
        let s = Settings::defaults(env(&[]));
        assert!(s.problem(all_keys).unwrap().contains("AWS 프로필"));
        let ready = Settings::defaults(env(&[("AWS_PROFILE", "p")]));
        assert_eq!(ready.problem(all_keys), None);
    }

    #[test]
    fn key_providers_need_a_key_and_a_model() {
        let mut s = Settings::defaults(env(&[]));
        s.provider = Provider::Openai;
        let has_only_soniox = |name: &str| name == "soniox";
        assert!(
            s.problem(has_only_soniox)
                .unwrap()
                .contains("OpenAI API 키")
        );
        assert!(s.problem(all_keys).unwrap().contains("모델"));
        s.models.insert(Provider::Openai, "some-model".into());
        assert_eq!(s.problem(all_keys), None);
    }

    #[test]
    fn local_providers_need_only_a_model() {
        let mut s = Settings::defaults(env(&[]));
        s.provider = Provider::Ollama;
        s.models.insert(Provider::Ollama, "llama".into());
        let has_only_soniox = |name: &str| name == "soniox";
        assert_eq!(s.problem(has_only_soniox), None);
    }

    #[test]
    fn validation_trims_and_rejects_bad_urls() {
        let mut s = Settings::defaults(env(&[]));
        s.aws_profile = "  p  ".into();
        s.ollama_url = " http://192.168.0.5:11434/v1/ ".into();
        let ok = s.clone().validated().unwrap();
        assert_eq!(ok.aws_profile, "p");
        assert_eq!(ok.ollama_url, "http://192.168.0.5:11434/v1");
        s.lmstudio_url = "file:///etc/passwd".into();
        assert!(s.clone().validated().is_err());
        for bad in [
            "http://",
            "http://user:pw@host/v1",
            "http://h/v1?a=1",
            "http://h/v1#x",
            "localhost:1234",
        ] {
            s.lmstudio_url = bad.into();
            assert!(s.clone().validated().is_err(), "{bad}");
        }
        s.lmstudio_url = "http://localhost:1234/v1".into();
        s.aws_profile = "a\nb".into();
        assert!(s.validated().is_err());
    }

    #[test]
    fn saved_json_survives_missing_and_unknown_fields() {
        let s: Settings =
            serde_json::from_str(r#"{"provider":"gemini","models":{"gemini":"g"},"future":1}"#)
                .unwrap();
        assert_eq!(s.provider, Provider::Gemini);
        assert_eq!(s.voice_provider, VoiceProvider::Soniox);
        assert_eq!(s.speech_style, SpeechStyle::Casual);
        assert_eq!(s.speaker_gender, SpeakerGender::Female);
        assert!(!s.weather_enabled);
        assert_eq!(s.place, None);
        assert_eq!(s.app_icon, AppIcon::Light);
        assert_eq!(s.model(), "g");
        assert_eq!(s.aws_region, "ap-northeast-2");
        let json = serde_json::to_string(&s).unwrap();
        assert!(json.contains("\"awsProfile\""));
    }

    #[test]
    fn each_openai_compatible_provider_has_a_base_url() {
        let mut s = Settings::defaults(env(&[]));
        assert_eq!(s.base_url(), None);
        s.provider = Provider::Anthropic;
        assert_eq!(s.base_url(), Some("https://api.anthropic.com/v1"));
        s.provider = Provider::Gemini;
        assert_eq!(
            s.base_url(),
            Some("https://generativelanguage.googleapis.com/v1beta/openai")
        );
        s.provider = Provider::Lmstudio;
        assert_eq!(s.base_url(), Some("http://localhost:1234/v1"));
    }

    #[test]
    fn places_must_be_on_earth_with_a_name() {
        let mut s = Settings::defaults(env(&[]));
        s.place = Some(Place {
            name: " 서울 ".into(),
            latitude: 37.57,
            longitude: 126.98,
        });
        assert_eq!(s.clone().validated().unwrap().place.unwrap().name, "서울");
        s.place = Some(Place {
            name: "x".into(),
            latitude: 91.0,
            longitude: 0.0,
        });
        assert!(s.clone().validated().is_err());
        s.place = Some(Place {
            name: "a\nb".into(),
            latitude: 0.0,
            longitude: 0.0,
        });
        assert!(s.validated().is_err());
    }

    #[test]
    fn only_known_secret_names_are_accepted() {
        assert!(validate_secret_name("soniox").is_ok());
        assert!(validate_secret_name("openai").is_ok());
        assert!(validate_secret_name("bedrock").is_err());
        assert!(validate_secret_name("../x").is_err());
    }
}
