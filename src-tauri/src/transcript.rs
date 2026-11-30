use std::fs::{OpenOptions, create_dir_all};
use std::io::Write;

use tauri::State;

use crate::config::Config;
use crate::prompt::validate_name;

const LANGUAGES: [&str; 3] = ["en", "ja", "ko"];

fn matches_pattern(value: &str, pattern: &str) -> bool {
    // pattern의 'd'는 숫자 한 자리, 그 밖의 글자는 그대로 일치해야 한다.
    value.len() == pattern.len()
        && value
            .chars()
            .zip(pattern.chars())
            .all(|(c, p)| if p == 'd' { c.is_ascii_digit() } else { c == p })
}

/// 세션 이름은 웹뷰가 만든다. 형식을 강제해 폴더 밖 경로가 되지 못하게 한다.
fn session_file_name(session: &str) -> Result<String, String> {
    if matches_pattern(session, "dddd-dd-dd-dddddd") {
        Ok(format!("{session}.md"))
    } else {
        Err("세션 이름 형식이 올바르지 않습니다".to_string())
    }
}

pub fn format_line(
    time: &str,
    language: &str,
    role: &str,
    name: &str,
    text: &str,
) -> Result<String, String> {
    let name = validate_name(name)?;
    if !matches_pattern(time, "dd:dd:dd") {
        return Err("시각 형식이 올바르지 않습니다".to_string());
    }
    if !LANGUAGES.contains(&language) {
        return Err(format!("지원하지 않는 언어: {language}"));
    }
    let speaker = match role {
        "user" => "나",
        "assistant" => name,
        other => return Err(format!("알 수 없는 역할: {other}")),
    };
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.is_empty() {
        return Err("빈 문장은 기록하지 않습니다".to_string());
    }
    Ok(format!("- {time} [{language}] **{speaker}**: {text}\n"))
}

#[tauri::command]
pub fn append_transcript(
    session: String,
    time: String,
    language: String,
    role: String,
    name: String,
    text: String,
    config: State<'_, Result<Config, String>>,
) -> Result<(), String> {
    let config = config.inner().as_ref().map_err(Clone::clone)?;
    let file_name = session_file_name(&session)?;
    let line = format_line(&time, &language, &role, &name, &text)?;
    let failed = |e: std::io::Error| format!("대화 기록을 저장하지 못했습니다: {e}");
    create_dir_all(&config.transcript_dir).map_err(failed)?;
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(config.transcript_dir.join(file_name))
        .map_err(failed)?;
    file.write_all(line.as_bytes()).map_err(failed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn line_has_time_language_speaker_and_text() {
        assert_eq!(
            format_line("23:41:05", "en", "user", "미코", "I goed there.").unwrap(),
            "- 23:41:05 [en] **나**: I goed there.\n"
        );
        assert_eq!(
            format_line("23:41:09", "ja", "assistant", "미코", "そうですか。").unwrap(),
            "- 23:41:09 [ja] **미코**: そうですか。\n"
        );
    }

    #[test]
    fn newlines_cannot_break_the_list() {
        assert_eq!(
            format_line("00:00:00", "ko", "user", "미코", "a\nb").unwrap(),
            "- 00:00:00 [ko] **나**: a b\n"
        );
    }

    #[test]
    fn bad_input_is_rejected() {
        assert!(format_line("00:00:00", "en", "system", "미코", "x").is_err());
        assert!(format_line("00:00:00", "fr", "user", "미코", "x").is_err());
        assert!(format_line("00:00:00", "en", "user", "미코", "  ").is_err());
        assert!(format_line("00:00:00", "en", "assistant", "**x**", "hi").is_err());
        assert!(format_line("0:0:0\n# x", "en", "user", "미코", "x").is_err());
    }

    #[test]
    fn session_name_cannot_escape_the_folder() {
        assert_eq!(
            session_file_name("2026-11-30-234105").unwrap(),
            "2026-11-30-234105.md"
        );
        assert!(session_file_name("../../etc/passwd").is_err());
        assert!(session_file_name("2026-11-30-234105/x").is_err());
        assert!(session_file_name("").is_err());
    }
}
