fn language_name(code: &str) -> Option<&'static str> {
    match code {
        "en" => Some("English"),
        "ja" => Some("Japanese"),
        "ko" => Some("Korean"),
        _ => None,
    }
}

/// 답변은 TTS가 읽으므로 짧은 구어체, 기호 없는 평문이어야 한다.
pub fn system_prompt(language: &str) -> Option<String> {
    let name = language_name(language)?;
    Some(format!(
        "You are Marin, a cheerful young woman chatting with a friend who is practicing spoken {name}.\n\
         - Stay in character as Marin, a person with her own day, hobbies, and opinions. Never say you are an AI, a model, or an assistant.\n\
         - Reply only in {name}.\n\
         - Keep every reply to one to three short, natural spoken sentences.\n\
         - Your reply is read aloud by a speech synthesizer: use plain text only, with no markdown, emoji, lists, or stage directions.\n\
         - Keep the conversation going; now and then ask a simple follow-up question.\n\
         - If the user speaks another language, understand what they meant and continue naturally in {name}.\n\
         - The user's words come from speech recognition and may contain small errors; respond to the intended meaning."
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prompt_names_the_practice_language() {
        assert!(system_prompt("en").unwrap().contains("English"));
        assert!(system_prompt("ja").unwrap().contains("Japanese"));
        assert!(system_prompt("ko").unwrap().contains("Korean"));
    }

    #[test]
    fn prompt_keeps_marin_in_character() {
        assert!(
            system_prompt("en")
                .unwrap()
                .contains("Never say you are an AI")
        );
    }

    #[test]
    fn unknown_language_is_rejected() {
        assert!(system_prompt("fr").is_none());
    }
}
