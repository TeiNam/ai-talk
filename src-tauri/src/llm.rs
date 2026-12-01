use serde_json::{Value, json};
use tauri::ipc::Channel;

use crate::chat::{ChatEvent, ChatMessage};

/// 서버가 보낸 오류 문구는 화면에 나가므로 이 길이로 자른다.
const MAX_ERROR_CHARS: usize = 200;

#[derive(Debug, PartialEq)]
pub enum SseLine {
    Delta(String),
    /// 200 응답 안에서 서버가 알린 오류.
    Error(String),
    Done,
    Skip,
}

/// OpenAI 호환 스트림의 한 줄을 해석한다. 텍스트가 없는 줄은 건너뛴다.
pub fn parse_sse_line(line: &str) -> SseLine {
    let Some(data) = line.trim().strip_prefix("data:").map(str::trim) else {
        return SseLine::Skip;
    };
    if data == "[DONE]" {
        return SseLine::Done;
    }
    let Ok(event) = serde_json::from_str::<Value>(data) else {
        return SseLine::Skip;
    };
    if let Some(error) = event.get("error") {
        let message = error["message"]
            .as_str()
            .or_else(|| error.as_str())
            .unwrap_or("알 수 없는 오류");
        return SseLine::Error(message.chars().take(MAX_ERROR_CHARS).collect());
    }
    match event["choices"][0]["delta"]["content"].as_str() {
        Some(text) if !text.is_empty() => SseLine::Delta(text.to_string()),
        _ => SseLine::Skip,
    }
}

pub fn chat_url(base_url: &str) -> String {
    format!("{}/chat/completions", base_url.trim_end_matches('/'))
}

/// 최대 토큰 수는 프로바이더마다 필드 이름이 달라 보내지 않는다. 길이는 지시문이 1~3문장으로 묶는다.
pub fn request_body(model: &str, system: &str, messages: &[ChatMessage]) -> Result<Value, String> {
    if messages.is_empty() {
        return Err("대화 기록이 비어 있습니다".to_string());
    }
    let history = messages
        .iter()
        .map(|message| match message.role.as_str() {
            "user" | "assistant" => Ok(json!({ "role": message.role, "content": message.text })),
            other => Err(format!("알 수 없는 역할: {other}")),
        })
        .collect::<Result<Vec<Value>, String>>()?;
    let system = json!({ "role": "system", "content": system });
    Ok(json!({
        "model": model,
        "stream": true,
        "messages": std::iter::once(system).chain(history).collect::<Vec<Value>>(),
    }))
}

/// OpenAI 호환 서버(Anthropic, OpenAI, Gemini, Grok, Ollama, LM Studio)에서 답변을 스트리밍으로 받는다.
pub async fn stream_reply(
    base_url: &str,
    api_key: Option<&str>,
    model: &str,
    system: &str,
    messages: &[ChatMessage],
    on_event: &Channel<ChatEvent>,
) -> Result<(), String> {
    let client = crate::net::client();
    let request = client
        .post(chat_url(base_url))
        .json(&request_body(model, system, messages)?);
    let request = match api_key {
        Some(key) => request.bearer_auth(key),
        None => request,
    };
    // 오류 문구에 키가 섞이지 않게 URL과 헤더는 넣지 않는다.
    let mut response = request
        .send()
        .await
        .map_err(|e| format!("답변 요청 실패: {}", e.without_url()))?;
    if !response.status().is_success() {
        return Err(format!(
            "답변 요청 실패: HTTP {}",
            response.status().as_u16()
        ));
    }
    // 조각이 글자 중간에서 잘릴 수 있어 줄 단위로 모은 뒤에 문자열로 바꾼다.
    let mut pending: Vec<u8> = Vec::new();
    // 서버가 답을 끝냈다고 알렸는지([DONE] 또는 finish_reason). 알리지 않고 끊기면 잘린 답이다.
    let mut is_finished = false;
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("답변을 받는 중 끊겼습니다: {}", e.without_url()))?
    {
        pending.extend_from_slice(&chunk);
        while let Some(end) = pending.iter().position(|byte| *byte == b'\n') {
            let line: Vec<u8> = pending.drain(..=end).collect();
            is_finished |= handle_line(&line, on_event)?;
        }
    }
    // 마지막 줄이 줄바꿈 없이 끝나는 서버도 있다.
    is_finished |= handle_line(&pending, on_event)?;
    if is_finished {
        Ok(())
    } else {
        Err("답변이 중간에 끊겼습니다".to_string())
    }
}

/// 한 줄을 처리한다. 이 줄이 답의 끝을 알리면 true.
fn handle_line(line: &[u8], on_event: &Channel<ChatEvent>) -> Result<bool, String> {
    let line = String::from_utf8_lossy(line);
    match parse_sse_line(&line) {
        SseLine::Delta(text) => {
            on_event
                .send(ChatEvent::Delta { text })
                .map_err(|e| e.to_string())?;
            Ok(has_finish_reason(&line))
        }
        SseLine::Error(message) => Err(format!("답변 생성 실패: {message}")),
        SseLine::Done => Ok(true),
        SseLine::Skip => Ok(has_finish_reason(&line)),
    }
}

/// 마지막 조각에는 finish_reason이 온다. [DONE]을 보내지 않는 서버를 위해 이것도 끝으로 본다.
fn has_finish_reason(line: &str) -> bool {
    line.trim()
        .strip_prefix("data:")
        .and_then(|data| serde_json::from_str::<Value>(data.trim()).ok())
        .is_some_and(|event| event["choices"][0]["finish_reason"].is_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn data_lines_carry_text_deltas() {
        let line = r#"data: {"choices":[{"delta":{"content":"Hel"}}]}"#;
        assert_eq!(parse_sse_line(line), SseLine::Delta("Hel".into()));
    }

    #[test]
    fn done_marker_ends_the_stream() {
        assert_eq!(parse_sse_line("data: [DONE]"), SseLine::Done);
    }

    #[test]
    fn other_lines_are_skipped() {
        assert_eq!(parse_sse_line(""), SseLine::Skip);
        assert_eq!(parse_sse_line(": keep-alive"), SseLine::Skip);
        assert_eq!(parse_sse_line("event: ping"), SseLine::Skip);
        assert_eq!(
            parse_sse_line(r#"data: {"choices":[{"delta":{"role":"assistant"}}]}"#),
            SseLine::Skip
        );
        assert_eq!(parse_sse_line(r#"data: {"choices":[]}"#), SseLine::Skip);
        assert_eq!(parse_sse_line("data: not json"), SseLine::Skip);
    }

    #[test]
    fn an_error_object_in_the_stream_is_an_error() {
        let line = r#"data: {"error":{"message":"model overloaded","type":"server_error"}}"#;
        assert_eq!(
            parse_sse_line(line),
            SseLine::Error("model overloaded".into())
        );
        assert_eq!(
            parse_sse_line(r#"data: {"error":"bad"}"#),
            SseLine::Error("bad".into())
        );
        let long = format!(r#"data: {{"error":{{"message":"{}"}}}}"#, "x".repeat(500));
        assert!(
            matches!(parse_sse_line(&long), SseLine::Error(message) if message.chars().count() <= 200)
        );
    }

    #[test]
    fn body_puts_the_system_prompt_first_and_streams() {
        let messages = vec![ChatMessage {
            role: "user".into(),
            text: "hi".into(),
        }];
        let body = request_body("m", "be nice", &messages).unwrap();
        assert_eq!(body["model"], "m");
        assert_eq!(body["stream"], true);
        assert_eq!(body["messages"][0]["role"], "system");
        assert_eq!(body["messages"][0]["content"], "be nice");
        assert_eq!(body["messages"][1]["role"], "user");
        assert_eq!(body["messages"][1]["content"], "hi");
    }

    #[test]
    fn body_rejects_unknown_roles_and_empty_history() {
        let bad = vec![ChatMessage {
            role: "system".into(),
            text: "x".into(),
        }];
        assert!(request_body("m", "s", &bad).is_err());
        assert!(request_body("m", "s", &[]).is_err());
    }

    #[test]
    fn chat_url_tolerates_a_trailing_slash() {
        assert_eq!(
            chat_url("https://api.anthropic.com/v1/"),
            "https://api.anthropic.com/v1/chat/completions"
        );
        assert_eq!(
            chat_url("http://localhost:1234/v1"),
            "http://localhost:1234/v1/chat/completions"
        );
    }

    /// 한 번의 요청에 미리 정한 조각들을 차례로 돌려주는 작은 서버.
    fn serve_once(chunks: Vec<Vec<u8>>) -> String {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0u8; 4096];
            let _ = stream.read(&mut request);
            stream
                .write_all(b"HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n")
                .unwrap();
            for chunk in chunks {
                stream.write_all(&chunk).unwrap();
                stream.flush().unwrap();
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
        });
        format!("http://{address}/v1")
    }

    fn collect_reply(base_url: &str) -> (Result<(), String>, Vec<String>) {
        let received = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let sink = received.clone();
        let channel: Channel<ChatEvent> = Channel::new(move |body| {
            if let tauri::ipc::InvokeResponseBody::Json(text) = body {
                sink.lock().unwrap().push(text);
            }
            Ok(())
        });
        let messages = vec![ChatMessage {
            role: "user".into(),
            text: "hi".into(),
        }];
        let result = tauri::async_runtime::block_on(stream_reply(
            base_url, None, "m", "s", &messages, &channel,
        ));
        let deltas = received.lock().unwrap().clone();
        (result, deltas)
    }

    #[test]
    fn streamed_reply_survives_chunks_split_inside_a_character() {
        // "안녕"의 첫 글자를 바이트 중간에서 자르고, 한 줄도 두 조각으로 나눈다.
        let line = "data: {\"choices\":[{\"delta\":{\"content\":\"안녕\"}}]}\n\n"
            .as_bytes()
            .to_vec();
        let cut = line.iter().position(|byte| *byte == 0xEC).unwrap() + 1;
        let chunks = vec![
            line[..cut].to_vec(),
            line[cut..].to_vec(),
            b"data: {\"choices\":[{\"delta\":{\"content\":\" hi\"}}]}\n\ndata: [DONE]\n\n".to_vec(),
        ];
        let (result, deltas) = collect_reply(&serve_once(chunks));
        assert_eq!(result, Ok(()));
        assert_eq!(
            deltas,
            vec![
                r#"{"type":"delta","text":"안녕"}"#,
                r#"{"type":"delta","text":" hi"}"#
            ]
        );
    }

    #[test]
    fn a_last_line_without_a_newline_is_still_delivered() {
        let chunks = vec![
            b"data: {\"choices\":[{\"delta\":{\"content\":\"tail\"}}]}\n\ndata: [DONE]".to_vec(),
        ];
        let (result, deltas) = collect_reply(&serve_once(chunks));
        assert_eq!(result, Ok(()));
        assert_eq!(deltas, vec![r#"{"type":"delta","text":"tail"}"#]);
    }

    #[test]
    fn a_finish_reason_ends_the_reply_even_without_the_done_marker() {
        let chunks = vec![
            b"data: {\"choices\":[{\"delta\":{\"content\":\"hi\"},\"finish_reason\":null}]}\n\n"
                .to_vec(),
            b"data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}]}\n\n".to_vec(),
        ];
        let (result, deltas) = collect_reply(&serve_once(chunks));
        assert_eq!(result, Ok(()));
        assert_eq!(deltas, vec![r#"{"type":"delta","text":"hi"}"#]);
    }

    #[test]
    fn a_stream_cut_off_mid_reply_is_an_error() {
        let chunks =
            vec![b"data: {\"choices\":[{\"delta\":{\"content\":\"half a sent\"}}]}\n\n".to_vec()];
        let (result, deltas) = collect_reply(&serve_once(chunks));
        assert_eq!(result, Err("답변이 중간에 끊겼습니다".to_string()));
        assert_eq!(deltas.len(), 1);
    }

    #[test]
    fn an_error_inside_a_200_stream_fails_the_reply() {
        let chunks = vec![b"data: {\"error\":{\"message\":\"quota exceeded\"}}\n\n".to_vec()];
        let (result, _) = collect_reply(&serve_once(chunks));
        assert_eq!(result, Err("답변 생성 실패: quota exceeded".to_string()));
    }

    #[test]
    fn unreachable_server_is_reported_without_hanging() {
        let (result, deltas) = collect_reply("http://127.0.0.1:9/v1");
        assert!(result.unwrap_err().starts_with("답변 요청 실패"));
        assert!(deltas.is_empty());
    }
}
