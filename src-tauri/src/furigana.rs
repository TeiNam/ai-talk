//! 일본어 문장의 한자에 읽는 법(히라가나)을 붙인다. 화면 표시용이고 원문은 바꾸지 않는다.
//!
//! Lindera(IPADIC)로 단어를 나누고, 단어의 읽기에서 앞뒤 가나(오쿠리가나 등)를 떼어
//! 한자 부분에만 읽기를 붙인다. 예: 食べる(タベル) → 食[た] + べる.

use std::borrow::Cow;
use std::sync::OnceLock;

use lindera::dictionary::load_dictionary;
use lindera::mode::Mode;
use lindera::segmenter::Segmenter;
use serde::Serialize;

/// IPADIC 상세 항목 중 읽기(카타카나)의 위치.
const READING_INDEX: usize = 7;
/// 한 번에 다룰 글자 수. 대사는 짧지만 이상한 입력에 오래 붙잡히지 않게 막는다.
const MAX_CHARS: usize = 4000;

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Segment {
    pub text: String,
    /// 읽기가 필요한 부분(한자)이면 히라가나. 아니면 없음.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reading: Option<String>,
}

fn plain(text: &str) -> Segment {
    Segment {
        text: text.to_string(),
        reading: None,
    }
}

fn is_kanji(c: char) -> bool {
    matches!(c, '\u{4E00}'..='\u{9FFF}' | '\u{3400}'..='\u{4DBF}' | '\u{F900}'..='\u{FAFF}' | '々' | '〆' | 'ヶ')
}

/// 카타카나를 히라가나로. 장음(ー) 등 짝이 없는 글자는 그대로 둔다.
fn to_hiragana(text: &str) -> String {
    text.chars()
        .map(|c| match c {
            '\u{30A1}'..='\u{30F6}' => char::from_u32(c as u32 - 0x60).unwrap_or(c),
            _ => c,
        })
        .collect()
}

/// 단어 하나를 나눈다. 앞뒤로 표기와 읽기가 같은 가나는 떼어 내고 가운데 한자 덩어리에만 읽기를 붙인다.
pub fn word_segments(surface: &str, reading: Option<&str>) -> Vec<Segment> {
    let reading = reading
        .filter(|r| !r.is_empty() && *r != "*")
        .map(to_hiragana);
    let Some(reading) = reading.filter(|_| surface.chars().any(is_kanji)) else {
        return vec![plain(surface)];
    };
    let surface_chars: Vec<char> = surface.chars().collect();
    let surface_kana: Vec<char> = to_hiragana(surface).chars().collect();
    let reading_chars: Vec<char> = reading.chars().collect();

    let mut head = 0;
    while head < surface_chars.len()
        && head < reading_chars.len()
        && !is_kanji(surface_chars[head])
        && surface_kana[head] == reading_chars[head]
    {
        head += 1;
    }
    let mut tail = 0;
    while tail < surface_chars.len() - head
        && tail < reading_chars.len() - head
        && !is_kanji(surface_chars[surface_chars.len() - 1 - tail])
        && surface_kana[surface_chars.len() - 1 - tail]
            == reading_chars[reading_chars.len() - 1 - tail]
    {
        tail += 1;
    }
    let core: String = surface_chars[head..surface_chars.len() - tail]
        .iter()
        .collect();
    let core_reading: String = reading_chars[head..reading_chars.len() - tail]
        .iter()
        .collect();
    if core_reading.is_empty() {
        return vec![plain(surface)];
    }
    let prefix: String = surface_chars[..head].iter().collect();
    let suffix: String = surface_chars[surface_chars.len() - tail..].iter().collect();
    [
        (!prefix.is_empty()).then(|| plain(&prefix)),
        Some(Segment {
            text: core,
            reading: Some(core_reading),
        }),
        (!suffix.is_empty()).then(|| plain(&suffix)),
    ]
    .into_iter()
    .flatten()
    .collect()
}

/// 이웃한 읽기 없는 조각을 하나로 합친다.
fn merge_plain(segments: Vec<Segment>) -> Vec<Segment> {
    segments
        .into_iter()
        .fold(Vec::new(), |mut merged, segment| {
            match (merged.last_mut(), &segment.reading) {
                (Some(last), None) if last.reading.is_none() => last.text.push_str(&segment.text),
                _ => merged.push(segment),
            }
            merged
        })
}

fn segmenter() -> Result<&'static Segmenter, String> {
    static SEGMENTER: OnceLock<Result<Segmenter, String>> = OnceLock::new();
    SEGMENTER
        .get_or_init(|| {
            load_dictionary("embedded://ipadic")
                .map(|dictionary| Segmenter::new(Mode::Normal, dictionary, None))
                .map_err(|e| format!("일본어 사전을 읽지 못했습니다: {e}"))
        })
        .as_ref()
        .map_err(Clone::clone)
}

/// 문장을 읽기 붙은 조각들로 나눈다. 조각을 이으면 원문과 똑같다(띄어쓰기 포함).
pub fn segments(text: &str) -> Result<Vec<Segment>, String> {
    if text.chars().count() > MAX_CHARS {
        return Err("후리가나를 붙이기에는 글이 너무 깁니다".to_string());
    }
    if !text.chars().any(is_kanji) {
        return Ok(vec![plain(text)]);
    }
    let mut tokens = segmenter()?
        .segment(Cow::Borrowed(text))
        .map_err(|e| format!("일본어를 나누지 못했습니다: {e}"))?;
    let mut cursor = 0;
    let mut result = Vec::new();
    for token in tokens.iter_mut() {
        // 사전이 건너뛴 공백 등은 원문 그대로 넣는다.
        if token.byte_start > cursor {
            result.push(plain(&text[cursor..token.byte_start]));
        }
        let surface = token.surface.to_string();
        let reading = token.get_detail(READING_INDEX).map(str::to_string);
        result.extend(word_segments(&surface, reading.as_deref()));
        cursor = token.byte_end;
    }
    if cursor < text.len() {
        result.push(plain(&text[cursor..]));
    }
    Ok(merge_plain(result))
}

#[tauri::command]
pub async fn furigana(text: String) -> Result<Vec<Segment>, String> {
    // 사전을 처음 읽을 때 잠깐 걸리므로 화면 스레드를 막지 않게 따로 돌린다.
    tauri::async_runtime::spawn_blocking(move || segments(&text))
        .await
        .map_err(|_| "후리가나 작업이 중단됐습니다".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ruby(text: &str, reading: &str) -> Segment {
        Segment {
            text: text.into(),
            reading: Some(reading.into()),
        }
    }

    #[test]
    fn okurigana_stays_outside_the_reading() {
        assert_eq!(
            word_segments("食べる", Some("タベル")),
            [ruby("食", "た"), plain("べる")]
        );
        assert_eq!(
            word_segments("お茶", Some("オチャ")),
            [plain("お"), ruby("茶", "ちゃ")]
        );
        assert_eq!(
            word_segments("今日", Some("キョウ")),
            [ruby("今日", "きょう")]
        );
    }

    #[test]
    fn words_without_kanji_or_reading_are_plain() {
        assert_eq!(
            word_segments("ありがとう", Some("アリガトウ")),
            [plain("ありがとう")]
        );
        assert_eq!(word_segments("カフェ", Some("カフェ")), [plain("カフェ")]);
        assert_eq!(word_segments("麿", None), [plain("麿")]);
        assert_eq!(word_segments("麿", Some("*")), [plain("麿")]);
    }

    #[test]
    fn katakana_converts_to_hiragana() {
        assert_eq!(to_hiragana("キョウハ"), "きょうは");
        assert_eq!(to_hiragana("ラーメン"), "らーめん");
    }

    #[test]
    fn plain_neighbours_merge() {
        let merged = merge_plain(vec![
            plain("は"),
            plain("、"),
            ruby("駅", "えき"),
            plain("に"),
        ]);
        assert_eq!(merged, [plain("は、"), ruby("駅", "えき"), plain("に")]);
    }

    #[test]
    fn sentences_keep_their_original_text() {
        let text = "今日は駅の近くで美味しいケーキを食べました! 本当に";
        let result = segments(text).unwrap();
        let joined: String = result.iter().map(|s| s.text.as_str()).collect();
        assert_eq!(joined, text);
        assert!(result.contains(&ruby("駅", "えき")));
        assert!(result.contains(&ruby("食", "た")));
    }

    #[test]
    fn text_without_kanji_skips_the_dictionary() {
        assert_eq!(segments("Hello!").unwrap(), [plain("Hello!")]);
    }
}
