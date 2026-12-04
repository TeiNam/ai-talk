use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Mutex, RwLock};

use crate::config::{legacy_transcript_dir, transcript_dir};
use crate::migrate::{LEGACY_IDENTIFIER, move_or_report};
use crate::settings::{Settings, secret_env_name, validate_secret_name};

const KEYCHAIN_SERVICE: &str = "com.teinam.ai-talk";
const SETTINGS_FILE: &str = "settings.json";
const MAX_SECRET_CHARS: usize = 500;

/// 설정 창에서 온 키를 다듬는다. 비어 있으면 None(삭제).
pub fn clean_secret(value: &str) -> Result<Option<String>, String> {
    let value = value.trim();
    if value.is_empty() {
        return Ok(None);
    }
    if value.chars().count() > MAX_SECRET_CHARS
        || value.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err("키 형식이 올바르지 않습니다".to_string());
    }
    Ok(Some(value.to_string()))
}

type EnvLookup = Box<dyn Fn(&str) -> Option<String> + Send + Sync>;

/// 예전 식별자로 저장한 키가 있으면 새 자리에 옮겨 적고 돌려준다. 옮겨 적은 뒤에만 예전 것을 지운다.
fn move_legacy_secret(name: &str) -> Option<String> {
    let old = keyring::Entry::new(LEGACY_IDENTIFIER, name).ok()?;
    let value = old.get_password().ok()?;
    match keyring::Entry::new(KEYCHAIN_SERVICE, name).and_then(|e| e.set_password(&value)) {
        Ok(()) => {
            let _ = old.delete_credential();
        }
        // 못 옮겼으면 예전 키를 남겨 두고 다음에 다시 옮긴다. 값은 찍지 않는다.
        Err(e) => eprintln!("예전 {name} 키를 새 키체인 항목으로 옮기지 못했습니다: {e}"),
    }
    Some(value)
}

/// 설정 파일(비밀 아님)과 키체인(API 키)을 한곳에서 다룬다.
pub struct AppState {
    settings: RwLock<Settings>,
    settings_path: PathBuf,
    /// 키체인을 매번 읽지 않도록 한 번 읽은 키를 기억한다. 값은 이 프로세스 밖으로 나가지 않는다.
    secrets: Mutex<HashMap<String, Option<String>>>,
    env: EnvLookup,
    pub transcript_dir: PathBuf,
}

impl AppState {
    pub fn load(
        config_dir: PathBuf,
        env: impl Fn(&str) -> Option<String> + Send + Sync + 'static,
    ) -> AppState {
        let settings_path = config_dir.join(SETTINGS_FILE);
        let transcript_dir = transcript_dir(&env);
        // 앱 이름을 바꾸기 전의 설정 파일과 대화 기록을 새 자리로 옮긴다.
        if let Some(old_dir) = config_dir.parent().map(|p| p.join(LEGACY_IDENTIFIER)) {
            move_or_report("설정 파일", &old_dir.join(SETTINGS_FILE), &settings_path);
        }
        if let Some(old_dir) = legacy_transcript_dir(&env) {
            move_or_report("대화 기록 폴더", &old_dir, &transcript_dir);
        }
        let saved = std::fs::read_to_string(&settings_path)
            .ok()
            .and_then(|text| {
                serde_json::from_str::<Settings>(&text)
                    .map_err(|e| eprintln!("설정 파일을 읽을 수 없어 기본값을 씁니다: {e}"))
                    .ok()
            });
        AppState {
            settings: RwLock::new(saved.unwrap_or_else(|| Settings::defaults(&env))),
            settings_path,
            secrets: Mutex::new(HashMap::new()),
            transcript_dir,
            env: Box::new(env),
        }
    }

    pub fn settings(&self) -> Settings {
        self.settings
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    pub fn save_settings(&self, settings: Settings) -> Result<(), String> {
        let settings = settings.validated()?;
        let failed = |e: std::io::Error| format!("설정을 저장하지 못했습니다: {e}");
        if let Some(dir) = self.settings_path.parent() {
            std::fs::create_dir_all(dir).map_err(failed)?;
        }
        let text = serde_json::to_string_pretty(&settings)
            .map_err(|e| format!("설정을 저장하지 못했습니다: {e}"))?;
        // 쓰다가 꺼져도 예전 파일이 남도록 옆에 쓴 뒤 한 번에 바꿔 넣는다.
        let temporary = self.settings_path.with_extension("json.tmp");
        std::fs::write(&temporary, text).map_err(failed)?;
        std::fs::rename(&temporary, &self.settings_path).map_err(failed)?;
        *self
            .settings
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = settings;
        Ok(())
    }

    /// 키체인에 저장된 키, 없으면 환경 변수(.env)의 키.
    pub fn secret(&self, name: &str) -> Option<String> {
        let name = validate_secret_name(name).ok()?;
        let mut cache = self
            .secrets
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(known) = cache.get(name) {
            return known.clone();
        }
        let from_env = || {
            secret_env_name(name)
                .and_then(|variable| (self.env)(variable))
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
        };
        let stored = match keyring::Entry::new(KEYCHAIN_SERVICE, name)
            .and_then(|entry| entry.get_password())
        {
            Ok(value) => Some(value),
            Err(keyring::Error::NoEntry) => move_legacy_secret(name),
            Err(e) => {
                // 접근 거부 같은 일시적 실패는 기억하지 않고 다음에 다시 읽는다. 값은 찍지 않는다.
                eprintln!("키체인에서 {name} 키를 읽지 못했습니다: {e}");
                return from_env();
            }
        };
        let value = stored.or_else(from_env);
        cache.insert(name.to_string(), value.clone());
        value
    }

    pub fn has_secret(&self, name: &str) -> bool {
        self.secret(name).is_some()
    }

    /// 키를 키체인에 저장한다. 빈 값이면 지운다.
    pub fn set_secret(&self, name: &str, value: &str) -> Result<(), String> {
        let name = validate_secret_name(name)?;
        let value = clean_secret(value)?;
        let failed = |e: keyring::Error| format!("키체인에 저장하지 못했습니다: {e}");
        let entry = keyring::Entry::new(KEYCHAIN_SERVICE, name).map_err(failed)?;
        match &value {
            Some(secret) => entry.set_password(secret).map_err(failed)?,
            None => match entry.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => {}
                Err(e) => return Err(failed(e)),
            },
        }
        // 다음에 읽을 때 키체인(없으면 .env)에서 다시 찾게 한다.
        self.secrets
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .remove(name);
        Ok(())
    }

    /// 대화를 시작할 수 없는 이유. 준비됐으면 None.
    pub fn problem(&self) -> Option<String> {
        self.settings().problem(|name| self.has_secret(name))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings::Provider;

    fn temp_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("talk-with-ai-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn saved_settings_are_read_back_on_the_next_start() {
        let dir = temp_dir("roundtrip");
        let state = AppState::load(dir.clone(), |_| None);
        let mut settings = state.settings();
        settings.provider = Provider::Ollama;
        settings.models.insert(Provider::Ollama, " llama ".into());
        state.save_settings(settings).unwrap();
        let reloaded = AppState::load(dir.clone(), |_| None).settings();
        assert_eq!(reloaded.provider, Provider::Ollama);
        assert_eq!(reloaded.model(), "llama");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn saving_replaces_the_file_whole_and_leaves_no_temporary_file() {
        let dir = temp_dir("atomic");
        let state = AppState::load(dir.clone(), |_| None);
        state.save_settings(state.settings()).unwrap();
        state.save_settings(state.settings()).unwrap();
        let names: Vec<String> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(names, vec![SETTINGS_FILE.to_string()]);
        let text = std::fs::read_to_string(dir.join(SETTINGS_FILE)).unwrap();
        assert!(serde_json::from_str::<Settings>(&text).is_ok());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_broken_settings_file_falls_back_to_defaults() {
        let dir = temp_dir("broken");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(SETTINGS_FILE), "{not json").unwrap();
        let state = AppState::load(dir.clone(), |name| {
            (name == "AWS_PROFILE").then(|| "p".to_string())
        });
        assert_eq!(state.settings().aws_profile, "p");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn invalid_settings_are_not_saved() {
        let dir = temp_dir("invalid");
        let state = AppState::load(dir.clone(), |_| None);
        let mut settings = state.settings();
        settings.ollama_url = "ftp://x".into();
        assert!(state.save_settings(settings).is_err());
        assert!(!dir.join(SETTINGS_FILE).exists());
    }

    #[test]
    fn secrets_are_trimmed_and_checked() {
        assert_eq!(
            clean_secret("  abc123  ").unwrap(),
            Some("abc123".to_string())
        );
        assert_eq!(clean_secret("   ").unwrap(), None);
        assert!(clean_secret("ab cd").is_err());
        assert!(clean_secret("ab\ncd").is_err());
        assert!(clean_secret(&"a".repeat(501)).is_err());
    }

    /// 실제 macOS 키체인을 건드리므로 평소에는 돌리지 않는다: `cargo test -- --ignored keychain`
    #[test]
    #[ignore]
    fn keychain_round_trip() {
        let entry = keyring::Entry::new("com.teinam.ai-talk.test", "round-trip").unwrap();
        entry.set_password("test-value").unwrap();
        assert_eq!(entry.get_password().unwrap(), "test-value");
        entry.delete_credential().unwrap();
        assert!(matches!(entry.get_password(), Err(keyring::Error::NoEntry)));
    }
}
