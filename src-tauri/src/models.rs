//! 프로바이더에서 모델 목록을 받아, 실시간 대화에 쓸 만한 빠른 모델의 최신판만 추린다.
//!
//! 계열(Haiku, Sonnet, Flash 등)마다 가장 높은 버전 하나만 남기고, 날짜가 붙은 스냅숏 대신
//! 늘 최신을 가리키는 별칭(alias)을 쓴다. 로컬 서버(Ollama, LM Studio)는 가진 모델을 모두 보인다.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::settings::Provider;
use crate::state::AppState;

const ANTHROPIC_MODELS_URL: &str = "https://api.anthropic.com/v1/models?limit=1000";
const ANTHROPIC_VERSION: &str = "2023-06-01";
const OPENAI_MODELS_URL: &str = "https://api.openai.com/v1/models";
const GROK_MODELS_URL: &str = "https://api.x.ai/v1/models";
const GEMINI_MODELS_URL: &str =
    "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000";
/// Bedrock은 리전을 넘나드는 추론 프로필 중 이 접두어를 먼저 고른다.
const PREFERRED_BEDROCK_SCOPE: &str = "global";

/// 계열 이름과 화면에 보일 이름. 순서가 목록 순서다(빠른 것부터).
const ANTHROPIC_FAMILIES: [(&str, &str); 2] = [("haiku", "Haiku"), ("sonnet", "Sonnet")];
const OPENAI_FAMILIES: [(&str, &str); 5] = [
    ("luna", "Luna"),
    ("nano", "nano"),
    ("terra", "Terra"),
    ("mini", "mini"),
    ("sol", "Sol"),
];
const GEMINI_FAMILIES: [(&str, &str); 3] = [
    ("flash-lite", "Flash-Lite"),
    ("flash", "Flash"),
    ("hydrogen", "Hydrogen"),
];
const GROK_FAMILIES: [(&str, &str); 3] = [("mini", "mini"), ("fast", "Fast"), ("", "")];

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct ModelOption {
    pub id: String,
    pub label: String,
}

/// 목록에 넣을 후보. 같은 계열이면 버전이 높은 쪽만 남긴다.
#[derive(Debug, Clone)]
struct Candidate {
    family_rank: usize,
    version: Vec<u32>,
    /// 같은 버전이 여러 개일 때(예: Bedrock 프로필 범위) 작을수록 먼저 고른다.
    preference: usize,
    option: ModelOption,
}

fn version_of(text: &str) -> Vec<u32> {
    text.split(['.', '-'])
        .filter_map(|part| part.parse().ok())
        .collect()
}

fn version_label(version: &[u32]) -> String {
    version
        .iter()
        .map(u32::to_string)
        .collect::<Vec<_>>()
        .join(".")
}

fn family_rank(families: &[(&str, &str)], family: &str) -> Option<usize> {
    families.iter().position(|(name, _)| *name == family)
}

/// 계열마다 가장 새 버전 하나만 남기고 계열 순서대로 늘어놓는다.
fn latest_per_family(candidates: Vec<Candidate>) -> Vec<ModelOption> {
    let mut best: BTreeMap<usize, Candidate> = BTreeMap::new();
    for candidate in candidates {
        let replace = best.get(&candidate.family_rank).is_none_or(|current| {
            (&candidate.version, std::cmp::Reverse(candidate.preference))
                > (&current.version, std::cmp::Reverse(current.preference))
        });
        if replace {
            best.insert(candidate.family_rank, candidate);
        }
    }
    best.into_values().map(|c| c.option).collect()
}

/// `claude-haiku-5-5`, `claude-haiku-5-5-20260301`, `claude-sonnet-5` → (계열, 버전, 별칭).
fn parse_claude(name: &str) -> Option<(String, Vec<u32>, String)> {
    let rest = name.strip_prefix("claude-")?;
    let (family, numbers) = rest.split_once('-')?;
    let version: Vec<u32> = numbers
        .split('-')
        .take_while(|part| part.len() <= 2)
        .map(str::parse)
        .collect::<Result<_, _>>()
        .ok()?;
    let tail: Vec<&str> = numbers.split('-').skip(version.len()).collect();
    let is_snapshot = matches!(tail.as_slice(), [] | [_]) && tail.iter().all(|t| t.len() == 8);
    if version.is_empty() || !is_snapshot {
        return None;
    }
    let alias_numbers = version
        .iter()
        .map(u32::to_string)
        .collect::<Vec<_>>()
        .join("-");
    Some((
        family.to_string(),
        version,
        format!("claude-{family}-{alias_numbers}"),
    ))
}

pub fn anthropic_options(ids: &[String]) -> Vec<ModelOption> {
    let candidates = ids
        .iter()
        .filter_map(|id| {
            let (family, version, alias) = parse_claude(id)?;
            let rank = family_rank(&ANTHROPIC_FAMILIES, &family)?;
            let label = format!("{} {}", ANTHROPIC_FAMILIES[rank].1, version_label(&version));
            Some(Candidate {
                family_rank: rank,
                version,
                preference: 0,
                option: ModelOption { id: alias, label },
            })
        })
        .collect();
    latest_per_family(candidates)
}

/// `global.anthropic.claude-haiku-5-5` 같은 추론 프로필. 별칭이 없으므로 프로필 ID를 그대로 쓴다.
pub fn bedrock_options(profile_ids: &[String]) -> Vec<ModelOption> {
    let candidates = profile_ids
        .iter()
        .filter_map(|id| {
            let (scope, model) = id.split_once(".anthropic.")?;
            let model = model.split_once("-v").map_or(model, |(name, _)| name);
            let (family, version, _) = parse_claude(model)?;
            let rank = family_rank(&ANTHROPIC_FAMILIES, &family)?;
            let label = format!(
                "{} {} ({scope})",
                ANTHROPIC_FAMILIES[rank].1,
                version_label(&version)
            );
            let preference = usize::from(scope != PREFERRED_BEDROCK_SCOPE);
            Some(Candidate {
                family_rank: rank,
                version,
                preference,
                option: ModelOption {
                    id: id.clone(),
                    label,
                },
            })
        })
        .collect();
    latest_per_family(candidates)
}

/// `gpt-6.2-sol`, `gpt-6-luna`, `gpt-5.4-mini`. 날짜가 붙은 스냅숏과 오디오·이미지 모델은 뺀다.
pub fn openai_options(ids: &[String]) -> Vec<ModelOption> {
    let candidates = ids
        .iter()
        .filter_map(|id| {
            let (number, family) = id.strip_prefix("gpt-")?.split_once('-')?;
            let rank = family_rank(&OPENAI_FAMILIES, family)?;
            let version = version_of(number);
            if version.is_empty() || !number.chars().all(|c| c.is_ascii_digit() || c == '.') {
                return None;
            }
            let label = format!("GPT-{number} {}", OPENAI_FAMILIES[rank].1);
            Some(Candidate {
                family_rank: rank,
                version,
                preference: 0,
                option: ModelOption {
                    id: id.clone(),
                    label,
                },
            })
        })
        .collect();
    latest_per_family(candidates)
}

/// `gemini-3.8-flash`, `gemini-3.5-flash-lite`, `gemini-4-hydrogen`. 미리보기·TTS·Live 모델은 뺀다.
pub fn gemini_options(ids: &[String]) -> Vec<ModelOption> {
    let candidates = ids
        .iter()
        .filter_map(|id| {
            let (number, family) = id.strip_prefix("gemini-")?.split_once('-')?;
            let rank = family_rank(&GEMINI_FAMILIES, family)?;
            let version = version_of(number);
            if version.is_empty() || !number.chars().all(|c| c.is_ascii_digit() || c == '.') {
                return None;
            }
            let label = format!("Gemini {number} {}", GEMINI_FAMILIES[rank].1);
            Some(Candidate {
                family_rank: rank,
                version,
                preference: 0,
                option: ModelOption {
                    id: id.clone(),
                    label,
                },
            })
        })
        .collect();
    latest_per_family(candidates)
}

/// `grok-4.7`, `grok-4.7-fast`, `grok-4-mini`. 이미지·영상·음성 모델은 뺀다.
/// Grok은 버전 번호가 크기순이 아니어서(4.20이 4.7보다 먼저 나왔다) 등록 시각(created)으로 최신을 고른다.
pub fn grok_options(models: &[(String, i64)]) -> Vec<ModelOption> {
    let candidates = models
        .iter()
        .filter_map(|(id, created)| {
            let rest = id.strip_prefix("grok-")?;
            let (number, family) = rest.split_once('-').unwrap_or((rest, ""));
            let rank = family_rank(&GROK_FAMILIES, family)?;
            if version_of(number).is_empty()
                || !number.chars().all(|c| c.is_ascii_digit() || c == '.')
            {
                return None;
            }
            let version = vec![u32::try_from(*created).unwrap_or(0)];
            let suffix = GROK_FAMILIES[rank].1;
            let label = format!("Grok {number} {suffix}").trim_end().to_string();
            Some(Candidate {
                family_rank: rank,
                version,
                preference: 0,
                option: ModelOption {
                    id: id.clone(),
                    label,
                },
            })
        })
        .collect();
    latest_per_family(candidates)
}

/// 로컬 서버는 사용자가 내려받은 모델이므로 거르지 않는다.
pub fn local_options(ids: &[String]) -> Vec<ModelOption> {
    let mut options: Vec<ModelOption> = ids
        .iter()
        .map(|id| ModelOption {
            id: id.clone(),
            label: id.clone(),
        })
        .collect();
    options.sort_by(|a, b| a.label.cmp(&b.label));
    options
}

// ── 목록 받기 ────────────────────────────────────────────

#[derive(Deserialize)]
struct IdList {
    data: Vec<IdEntry>,
}

#[derive(Deserialize)]
struct IdEntry {
    id: String,
    /// OpenAI 호환 목록의 등록 시각(유닉스 초). 없는 서버도 있다.
    #[serde(default)]
    created: i64,
}

#[derive(Deserialize)]
struct GeminiList {
    #[serde(default)]
    models: Vec<GeminiModel>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GeminiModel {
    name: String,
    #[serde(default)]
    supported_generation_methods: Vec<String>,
}

/// 설정 창에서 아직 저장하지 않은 값으로도 목록을 받을 수 있게 입력 중인 값을 같이 받는다.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelQuery {
    provider: Provider,
    #[serde(default)]
    aws_profile: String,
    #[serde(default)]
    aws_region: String,
    #[serde(default)]
    url: String,
}

fn failed(label: &str, error: reqwest::Error) -> String {
    match error.status() {
        Some(status) => format!(
            "{label} 모델 목록을 받지 못했습니다: HTTP {}",
            status.as_u16()
        ),
        None => format!(
            "{label} 모델 목록을 받지 못했습니다: {}",
            error.without_url()
        ),
    }
}

async fn get_json<T: serde::de::DeserializeOwned>(
    request: reqwest::RequestBuilder,
    label: &str,
) -> Result<T, String> {
    request
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|e| failed(label, e))?
        .json()
        .await
        .map_err(|_| format!("{label} 모델 목록 응답을 읽을 수 없습니다"))
}

async fn list_entries(
    request: reqwest::RequestBuilder,
    label: &str,
) -> Result<Vec<(String, i64)>, String> {
    let list: IdList = get_json(request, label).await?;
    Ok(list
        .data
        .into_iter()
        .map(|entry| (entry.id, entry.created))
        .collect())
}

async fn list_ids(request: reqwest::RequestBuilder, label: &str) -> Result<Vec<String>, String> {
    Ok(list_entries(request, label)
        .await?
        .into_iter()
        .map(|(id, _)| id)
        .collect())
}

async fn bedrock_profile_ids(profile: &str, region: &str) -> Result<Vec<String>, String> {
    use aws_sdk_bedrock::error::DisplayErrorContext;
    let sdk_config = aws_config::defaults(aws_config::BehaviorVersion::latest())
        .profile_name(profile)
        .region(aws_config::Region::new(region.to_string()))
        .load()
        .await;
    let client = aws_sdk_bedrock::Client::new(&sdk_config);
    let mut pages = client
        .list_inference_profiles()
        .type_equals(aws_sdk_bedrock::types::InferenceProfileType::SystemDefined)
        .into_paginator()
        .items()
        .send();
    let mut ids = Vec::new();
    while let Some(item) = pages.next().await {
        let profile = item.map_err(|e| {
            format!(
                "Bedrock 모델 목록을 받지 못했습니다: {}",
                DisplayErrorContext(&e)
            )
        })?;
        ids.push(profile.inference_profile_id().to_string());
    }
    Ok(ids)
}

/// 프로바이더의 모델 목록을 받아 고를 만한 것만 돌려준다.
#[tauri::command]
pub async fn list_models(
    query: ModelQuery,
    state: State<'_, AppState>,
) -> Result<Vec<ModelOption>, String> {
    let provider = query.provider;
    let label = provider.label();
    let key = || {
        provider
            .secret_name()
            .and_then(|name| state.secret(name))
            .ok_or_else(|| format!("먼저 {label} API 키를 저장하세요"))
    };
    let client = reqwest::Client::new();
    match provider {
        Provider::Bedrock => {
            if query.aws_profile.trim().is_empty() {
                return Err("먼저 AWS 프로필을 입력하세요".to_string());
            }
            let region = if query.aws_region.trim().is_empty() {
                state.settings().aws_region
            } else {
                query.aws_region.trim().to_string()
            };
            let ids = bedrock_profile_ids(query.aws_profile.trim(), &region).await?;
            Ok(bedrock_options(&ids))
        }
        Provider::Anthropic => {
            let request = client
                .get(ANTHROPIC_MODELS_URL)
                .header("x-api-key", key()?)
                .header("anthropic-version", ANTHROPIC_VERSION);
            Ok(anthropic_options(&list_ids(request, label).await?))
        }
        Provider::Openai => {
            let request = client.get(OPENAI_MODELS_URL).bearer_auth(key()?);
            Ok(openai_options(&list_ids(request, label).await?))
        }
        Provider::Grok => {
            let request = client.get(GROK_MODELS_URL).bearer_auth(key()?);
            Ok(grok_options(&list_entries(request, label).await?))
        }
        Provider::Gemini => {
            let request = client
                .get(GEMINI_MODELS_URL)
                .header("x-goog-api-key", key()?);
            let list: GeminiList = get_json(request, label).await?;
            let ids: Vec<String> = list
                .models
                .into_iter()
                .filter(|m| {
                    m.supported_generation_methods
                        .iter()
                        .any(|g| g == "generateContent")
                })
                .filter_map(|m| m.name.strip_prefix("models/").map(str::to_string))
                .collect();
            Ok(gemini_options(&ids))
        }
        Provider::Ollama | Provider::Lmstudio => {
            let base = crate::settings::clean_url(label, &query.url)?;
            let request = client.get(format!("{base}/models"));
            Ok(local_options(&list_ids(request, label).await?))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }
    fn labels(options: &[ModelOption]) -> Vec<(&str, &str)> {
        options
            .iter()
            .map(|o| (o.id.as_str(), o.label.as_str()))
            .collect()
    }

    #[test]
    fn anthropic_keeps_latest_haiku_and_sonnet_as_aliases() {
        let options = anthropic_options(&ids(&[
            "claude-haiku-4-5-20251001",
            "claude-haiku-5-5-20260301",
            "claude-sonnet-5-20260115",
            "claude-sonnet-5-5-20260601",
            "claude-opus-5-5-20260601",
        ]));
        assert_eq!(
            labels(&options),
            [
                ("claude-haiku-5-5", "Haiku 5.5"),
                ("claude-sonnet-5-5", "Sonnet 5.5")
            ]
        );
    }

    #[test]
    fn bedrock_prefers_the_global_profile() {
        let options = bedrock_options(&ids(&[
            "us.anthropic.claude-haiku-5-5-20260301-v1:0",
            "global.anthropic.claude-haiku-5-5-20260301-v1:0",
            "apac.anthropic.claude-sonnet-5-5-20260601-v1:0",
            "global.anthropic.claude-opus-5-5-20260601-v1:0",
            "us.amazon.nova-lite-v1:0",
        ]));
        assert_eq!(
            labels(&options),
            [
                (
                    "global.anthropic.claude-haiku-5-5-20260301-v1:0",
                    "Haiku 5.5 (global)"
                ),
                (
                    "apac.anthropic.claude-sonnet-5-5-20260601-v1:0",
                    "Sonnet 5.5 (apac)"
                ),
            ]
        );
    }

    #[test]
    fn openai_keeps_fast_chat_families_without_snapshots() {
        let options = openai_options(&ids(&[
            "gpt-6-luna",
            "gpt-6.1-terra",
            "gpt-6.2-sol",
            "gpt-6.1-sol",
            "gpt-6.2-astra",
            "gpt-6.2-sol-2026-11-01",
            "gpt-realtime-2.1-mini",
            "gpt-image-2.6-flare",
        ]));
        assert_eq!(
            labels(&options),
            [
                ("gpt-6-luna", "GPT-6 Luna"),
                ("gpt-6.1-terra", "GPT-6.1 Terra"),
                ("gpt-6.2-sol", "GPT-6.2 Sol"),
            ]
        );
    }

    #[test]
    fn gemini_keeps_flash_tiers_and_hydrogen() {
        let options = gemini_options(&ids(&[
            "gemini-3.5-flash-lite",
            "gemini-3.1-flash-lite",
            "gemini-3.8-flash",
            "gemini-3.6-flash",
            "gemini-4-hydrogen",
            "gemini-4-carbon",
            "gemini-3.8-flash-tts",
            "gemini-3-flash-preview",
        ]));
        assert_eq!(
            labels(&options),
            [
                ("gemini-3.5-flash-lite", "Gemini 3.5 Flash-Lite"),
                ("gemini-3.8-flash", "Gemini 3.8 Flash"),
                ("gemini-4-hydrogen", "Gemini 4 Hydrogen"),
            ]
        );
    }

    #[test]
    fn grok_keeps_newest_chat_models_by_creation_time() {
        let models: Vec<(String, i64)> = [
            ("grok-4.20", 100),
            ("grok-4.7", 200),
            ("grok-4.7-fast", 210),
            ("grok-imagine-image", 300),
            ("grok-voice-3.0", 300),
        ]
        .iter()
        .map(|(id, created)| (id.to_string(), *created))
        .collect();
        assert_eq!(
            labels(&grok_options(&models)),
            [("grok-4.7-fast", "Grok 4.7 Fast"), ("grok-4.7", "Grok 4.7")]
        );
    }

    #[test]
    fn local_servers_list_everything_sorted() {
        let options = local_options(&ids(&["qwen3:8b", "llama4:scout"]));
        assert_eq!(options[0].id, "llama4:scout");
        assert_eq!(options.len(), 2);
    }
}
