//! 지난 대화 목록. 대화 기록 파일(`<세션>.md`)을 읽고, AI 평가는 옆에 `<세션>.review.md`로 둔다.

use std::fs;
use std::path::Path;
use std::time::{Duration, SystemTime};

use serde::Serialize;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};

use crate::state::AppState;
use crate::transcript::session_file_name;

pub const HISTORY_WINDOW: &str = "history";
const PREVIEW_CHARS: usize = 40;
/// 평가 글은 AI가 쓴 마크다운이다. 이상하게 긴 글은 저장하지 않는다.
const MAX_REVIEW_CHARS: usize = 50_000;
const REVIEW_SUFFIX: &str = ".review.md";
/// 마지막으로 말한 뒤 이 기간이 지난 대화는 평가와 함께 지운다.
pub const RETENTION: Duration = Duration::from_secs(14 * 24 * 60 * 60);

/// 기록 한 줄: `- 23:41:05 [en] **나**: I goed there.`
#[derive(Serialize, Debug, PartialEq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Line {
    pub time: String,
    pub language: String,
    pub speaker: String,
    pub is_user: bool,
    pub text: String,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub session: String,
    /// 첫 사용자 말(없으면 첫 줄)의 앞부분.
    pub preview: String,
    pub line_count: usize,
    pub has_review: bool,
}

/// transcript.rs의 format_line이 쓴 줄을 되읽는다. 형식이 다른 줄은 None.
pub fn parse_line(line: &str) -> Option<Line> {
    let rest = line.strip_prefix("- ")?;
    let (time, rest) = rest.split_once(" [")?;
    let (language, rest) = rest.split_once("] **")?;
    let (speaker, text) = rest.split_once("**: ")?;
    Some(Line {
        time: time.to_string(),
        language: language.to_string(),
        is_user: speaker == "나",
        speaker: speaker.to_string(),
        text: text.trim_end().to_string(),
    })
}

fn read_lines(path: &Path) -> Result<Vec<Line>, String> {
    let content =
        fs::read_to_string(path).map_err(|e| format!("대화 기록을 읽지 못했습니다: {e}"))?;
    Ok(content.lines().filter_map(parse_line).collect())
}

fn preview_of(lines: &[Line]) -> String {
    let first = lines.iter().find(|line| line.is_user).or(lines.first());
    let text = first.map(|line| line.text.as_str()).unwrap_or("");
    let short: String = text.chars().take(PREVIEW_CHARS).collect();
    if text.chars().count() > PREVIEW_CHARS {
        format!("{short}…")
    } else {
        short
    }
}

/// 마지막 기록(파일 수정 시각)에서 보관 기간이 지났는지. 시계가 거꾸로 가 있으면 지우지 않는다.
pub fn is_expired(modified: SystemTime, now: SystemTime) -> bool {
    now.duration_since(modified)
        .is_ok_and(|age| age > RETENTION)
}

fn remove_session(dir: &Path, session: &str) -> Result<(), String> {
    for path in [
        dir.join(format!("{session}.md")),
        dir.join(format!("{session}{REVIEW_SUFFIX}")),
    ] {
        match fs::remove_file(&path) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("대화를 지우지 못했습니다: {e}")),
        }
    }
    Ok(())
}

/// 보관 기간이 지난 대화를 지운다. 대화 기록 폴더 안의 세션 파일만 건드린다.
pub fn remove_expired(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let now = SystemTime::now();
    for entry in entries.filter_map(Result::ok) {
        let Some(session) = entry
            .file_name()
            .to_str()
            .and_then(|n| n.strip_suffix(".md"))
            .map(str::to_string)
        else {
            continue;
        };
        if session_file_name(&session).is_err() {
            continue; // 평가 파일과 다른 파일은 세션 파일을 따라 지워진다.
        }
        let is_old = entry
            .metadata()
            .and_then(|m| m.modified())
            .is_ok_and(|modified| is_expired(modified, now));
        if is_old && let Err(e) = remove_session(dir, &session) {
            eprintln!("오래된 대화를 지우지 못했습니다({session}): {e}");
        }
    }
}

/// 대화와 그 평가를 지운다.
#[tauri::command]
pub fn delete_conversation(session: String, state: State<'_, AppState>) -> Result<(), String> {
    session_file_name(&session)?;
    remove_session(&state.transcript_dir, &session)
}

/// 대화 목록. 새 대화가 위로 온다. 보관 기간이 지난 대화는 먼저 지운다.
#[tauri::command]
pub fn list_conversations(state: State<'_, AppState>) -> Result<Vec<Summary>, String> {
    let dir = &state.transcript_dir;
    remove_expired(dir);
    let Ok(entries) = fs::read_dir(dir) else {
        return Ok(Vec::new()); // 아직 대화한 적이 없다.
    };
    let mut summaries: Vec<Summary> = entries
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let session = name.strip_suffix(".md")?.to_string();
            session_file_name(&session).ok()?; // 평가 파일 등 다른 파일은 건너뛴다.
            let lines = read_lines(&entry.path()).ok()?;
            Some(Summary {
                has_review: dir.join(format!("{session}{REVIEW_SUFFIX}")).exists(),
                preview: preview_of(&lines),
                line_count: lines.len(),
                session,
            })
        })
        .filter(|summary| summary.line_count > 0)
        .collect();
    summaries.sort_by(|a, b| b.session.cmp(&a.session));
    Ok(summaries)
}

#[tauri::command]
pub fn read_conversation(session: String, state: State<'_, AppState>) -> Result<Vec<Line>, String> {
    let file = session_file_name(&session)?;
    read_lines(&state.transcript_dir.join(file))
}

#[tauri::command]
pub fn read_review(session: String, state: State<'_, AppState>) -> Result<Option<String>, String> {
    session_file_name(&session)?;
    let path = state
        .transcript_dir
        .join(format!("{session}{REVIEW_SUFFIX}"));
    match fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("평가를 읽지 못했습니다: {e}")),
    }
}

/// 평가를 대화 옆에 쓴다. 대화가 이미 지워졌으면 평가만 남지 않게 거절한다.
fn write_review(dir: &Path, session: &str, review: &str) -> Result<(), String> {
    let conversation = dir.join(session_file_name(session)?);
    if review.trim().is_empty() || review.chars().count() > MAX_REVIEW_CHARS {
        return Err("저장할 평가가 올바르지 않습니다".to_string());
    }
    if !conversation.exists() {
        return Err("대화가 지워져 평가를 저장하지 않았습니다".to_string());
    }
    fs::write(dir.join(format!("{session}{REVIEW_SUFFIX}")), review)
        .map_err(|e| format!("평가를 저장하지 못했습니다: {e}"))
}

#[tauri::command]
pub fn save_review(
    session: String,
    review: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    write_review(&state.transcript_dir, &session, &review)
}

/// 대화 목록 창을 연다. 이미 열려 있으면 닫는다(대화 창의 목록 버튼이 켜고 끄는 데 쓴다).
#[tauri::command]
pub fn toggle_history(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(HISTORY_WINDOW) {
        return window
            .close()
            .map_err(|e| format!("대화 목록 창을 닫지 못했습니다: {e}"));
    }
    WebviewWindowBuilder::new(&app, HISTORY_WINDOW, WebviewUrl::App("history.html".into()))
        .title("대화 목록")
        .inner_size(720.0, 640.0)
        .min_inner_size(520.0, 420.0)
        .build()
        .map(|_| ())
        .map_err(|e| format!("대화 목록 창을 열지 못했습니다: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::transcript::format_line;

    #[test]
    fn lines_round_trip_through_the_transcript_format() {
        let written = format_line("23:41:05", "en", "user", "미코", "I goed there.").unwrap();
        assert_eq!(
            parse_line(written.trim_end()),
            Some(Line {
                time: "23:41:05".into(),
                language: "en".into(),
                speaker: "나".into(),
                is_user: true,
                text: "I goed there.".into(),
            })
        );
        let reply = format_line("23:41:09", "ja", "assistant", "미코", "そう: 本当?").unwrap();
        let parsed = parse_line(reply.trim_end()).unwrap();
        assert!(!parsed.is_user);
        assert_eq!(parsed.text, "そう: 本当?");
    }

    #[test]
    fn conversations_expire_after_fourteen_days_of_silence() {
        let now = SystemTime::now();
        let day = Duration::from_secs(24 * 60 * 60);
        assert!(!is_expired(now - 13 * day, now));
        assert!(is_expired(now - 15 * day, now));
        // 시계가 거꾸로 가 있어도 지우지 않는다.
        assert!(!is_expired(now + day, now));
    }

    #[test]
    fn removing_a_session_takes_its_review_and_leaves_others() {
        let dir = std::env::temp_dir().join(format!("talk-with-ai-history-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        for name in [
            "2026-12-01-090000.md",
            "2026-12-01-090000.review.md",
            "2026-12-02-090000.md",
        ] {
            fs::write(dir.join(name), "- 09:00:00 [en] **나**: hi\n").unwrap();
        }
        remove_session(&dir, "2026-12-01-090000").unwrap();
        assert!(!dir.join("2026-12-01-090000.md").exists());
        assert!(!dir.join("2026-12-01-090000.review.md").exists());
        assert!(dir.join("2026-12-02-090000.md").exists());
        // 없는 대화를 지워도 오류가 아니다.
        remove_session(&dir, "2026-12-01-090000").unwrap();
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn other_lines_are_ignored() {
        assert_eq!(parse_line("# 제목"), None);
        assert_eq!(parse_line(""), None);
    }

    #[test]
    fn preview_prefers_the_first_user_line_and_shortens_it() {
        let line = |is_user: bool, text: &str| Line {
            time: "00:00:00".into(),
            language: "en".into(),
            speaker: if is_user {
                "나".into()
            } else {
                "Marin".into()
            },
            is_user,
            text: text.into(),
        };
        assert_eq!(
            preview_of(&[line(false, "Hi!"), line(true, "Hello")]),
            "Hello"
        );
        let long = "a".repeat(PREVIEW_CHARS + 5);
        assert!(preview_of(&[line(true, &long)]).ends_with('…'));
    }

    #[test]
    fn a_review_is_saved_only_while_its_conversation_exists() {
        let dir = std::env::temp_dir().join(format!("talk-with-ai-review-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let session = "2026-12-01-091530";
        assert!(write_review(&dir, session, "## 평가").is_err());
        assert!(!dir.join(format!("{session}{REVIEW_SUFFIX}")).exists());
        fs::write(
            dir.join(format!("{session}.md")),
            "- 09:15:30 [en] **나**: hi\n",
        )
        .unwrap();
        write_review(&dir, session, "## 평가").unwrap();
        assert_eq!(
            fs::read_to_string(dir.join(format!("{session}{REVIEW_SUFFIX}"))).unwrap(),
            "## 평가"
        );
        assert!(write_review(&dir, session, "   ").is_err());
        assert!(write_review(&dir, "../x", "## 평가").is_err());
        fs::remove_dir_all(dir).unwrap();
    }
}
