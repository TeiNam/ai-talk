# 아바타 음성 회화 앱 설계

날짜: 2026-11-30

## 의도

`marin.mavatar` 캐릭터와 음성으로 대화하는 macOS 데스크탑 앱. 영어·일본어·한국어 회화 연습용이다.
캐릭터는 항상 조금씩 움직이고(숨쉬기, 깜빡임), AI가 말할 때는 그 음성에 맞춰 입을 움직인다.
목표는 "사람과 대화하는 느낌"이다. 사용자 혼자 쓰는 개인용 앱이다.

## 목표

- 마이크로 말하면 AI가 음성으로 답하고, 손을 쓰지 않고 대화가 이어진다.
- 아바타가 idle 모션을 계속하고, AI 음성의 크기에 맞춰 립싱크한다.
- 연습 언어(영어/일본어/한국어)를 화면에서 고른다. AI는 그 언어로 말한다.
- 사용자가 말을 끝내고 AI 음성이 나오기까지 체감 지연이 짧다(목표 2초 이내).
- AI가 말하는 도중 사용자가 말하면 AI가 멈추고 듣는다(끼어들기).

## 하지 않는 것 (v1)

- 표정·감정 연출(`setEmotion`, `setExpression`)
- 대화 다시 보기 화면, 문법·표현 교정 리포트 생성, 학습 수준 설정 (대화 기록 저장은 한다. 아래 "추가 요구" 참고)
- 키를 입력하는 설정 화면, 음성 선택 화면
- 패키징·서명·배포, Windows/Linux
- 네이티브(Rust/wgpu) 아바타 렌더러
- LLM 도구 호출

## 이렇게 되면 실패

- 실제 Soniox 키나 AWS 자격 증명이 웹뷰(JS)에 들어간다.
- AI가 길게 혼자 말한다. 회화 연습이므로 답은 1~3문장이다.
- 입 움직임이 소리와 눈에 띄게 어긋난다.

## 제약

- Tauri 2 (Rust) + 웹뷰. 사용자가 정했다.
- 음성 인식·합성은 Soniox API. 사용자가 정했다.
- LLM은 Amazon Bedrock, 자격 증명은 IAM Roles Anywhere(`~/.aws/config`의 `credential_process` 프로필).
  모델은 Haiku 5.5부터 시작한다. 사용자가 정했다.
- 아바타 런타임은 npm `mesh-avatar` 0.9.0 (WebGL). `../mesh-avatar-studio`의 기준 구현이다.
- 개발 환경: macOS, cargo 1.100.1, Node 26.13.1. `cargo tauri`는 없으므로 `@tauri-apps/cli`(npm)를 쓴다.

## 접근 방식

| | 방식 | 장단점 |
|---|---|---|
| **A (선택)** | 웹뷰가 Soniox WebSocket에 직접 연결. Rust는 임시 키 발급과 Bedrock 호출만 한다. | 코드가 가장 적다. 음량 값이 아바타와 같은 곳에 있어 립싱크 지연이 없다. 웹뷰에는 임시 키만 간다. |
| B | 모든 통신을 Rust가 하고 웹뷰는 마이크·재생만 한다. | 웹뷰에 키가 전혀 없다. 음성이 웹뷰↔Rust를 계속 오가서 코드와 지연이 늘어난다. |
| C | 오디오 입출력까지 Rust 네이티브. | 코드가 가장 많고 음량을 웹뷰로 계속 보내야 한다. 지금은 이득이 없다. |

사용자가 A를 골랐다. 개인용 앱이라 임시 키로 충분하고 립싱크 품질이 가장 좋기 때문이다.

## 구조

```
마이크 → [웹뷰] ──wss──▶ Soniox STT (stt-rt-v6)
                 ◀─ 토큰 ─┘
[웹뷰] ─ invoke(chat_stream, 대화 기록) ─▶ [Rust] ─▶ Bedrock ConverseStream
[웹뷰] ◀─ Channel: 답변 텍스트 조각 ─────┘
[웹뷰] ──wss──▶ Soniox TTS (tts-rt-v2) ─▶ PCM ─▶ Web Audio ─▶ 스피커
                                                    └▶ 음량(0~1) ─▶ avatar.setVoiceLevel
```

### Rust (src-tauri)

두 개의 Tauri 명령만 있다.

1. `soniox_temp_key(usage)`: `usage`는 `transcribe_websocket` 또는 `tts_rt`.
   `POST https://api.soniox.com/v1/auth/temporary-api-key`에 `Authorization: Bearer <SONIOX_API_KEY>`로
   요청해 임시 키와 만료 시각을 돌려준다. STT용과 TTS용은 따로 발급해야 한다(요청당 `usage_type` 하나).
2. `chat_stream(language, messages, channel)`: Bedrock `ConverseStream`을 호출하고 텍스트 조각을
   Tauri `Channel`로 보낸다. 끝나면 완료 이벤트, 실패하면 오류 이벤트를 보낸다.
   Rust는 대화 상태를 갖지 않는다. 웹뷰가 매번 전체 기록을 보낸다.
   시스템 프롬프트는 Rust에 있고 `language`로 연습 언어를 채운다.
   끼어들기 때 진행 중인 스트림을 중단할 수 있어야 한다(방법은 구현자 재량).

AWS 자격 증명은 `aws-config`의 프로필 로딩에 맡긴다(`credential_process`를 SDK가 실행한다).

설정은 레포 루트의 `.env`에서 읽는다(커밋하지 않는다, `.env.example`을 둔다).

| 변수 | 뜻 | 기본값 |
|---|---|---|
| `SONIOX_API_KEY` | Soniox 프로젝트 키 | 없음(필수) |
| `AWS_PROFILE` | Roles Anywhere 프로필 이름. 사용자가 `coding-agents`로 정했다(`.env.example`에 적는다). 2026-11-30에 이 프로필로 `ap-northeast-2`에서 Haiku 5.5 Converse 호출이 되는 것을 확인했다. | 없음(필수) |
| `AWS_REGION` | Bedrock 리전 | `ap-northeast-2` |
| `BEDROCK_MODEL_ID` | 모델 | `global.anthropic.claude-haiku-5-5` |

필수 값이 없으면 시작할 때 화면에 무엇이 빠졌는지 보여준다. 키 값은 로그나 화면에 찍지 않는다.

제한: `.env`를 읽는 방식이라 `npm run tauri dev`로 실행하는 것을 전제한다. 패키징할 때 설정 저장 방식을 바꾼다.

### 웹뷰 (Vite + TypeScript, 프레임워크 없음)

화면이 하나라서 React를 쓰지 않는다. `mesh-avatar`를 직접 쓴다.

- **아바타**: `loadMeshAvatar(canvas, '/avatars/marin.mavatar')`. idle·깜빡임은 기본 동작이다.
  레포 루트의 `marin.mavatar`를 `public/avatars/`로 옮긴다.
- **듣기**: `getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })`로 마이크를 열고
  Soniox STT WebSocket으로 보낸다. 설정: `stt-rt-v6`, `language_hints: ["en","ja","ko"]`,
  언어 식별 켬, 끝점 감지(`enable_endpoint_detection`) 켬. 세 언어를 모두 힌트로 주는 이유는
  학습자가 막힐 때 모국어로 말해도 알아듣게 하기 위해서다.
  끝점이 감지되면 그때까지의 확정 텍스트를 사용자 발화 한 턴으로 본다.
- **생각하기**: 사용자 턴을 기록에 붙여 `chat_stream`을 호출한다.
- **말하기**: 답변 텍스트 조각이 오는 대로 Soniox TTS 스트림에 `text`로 보내고 마지막에 `text_end: true`를 보낸다.
  오디오는 `pcm_s16le` 24kHz로 받아(base64 JSON) Web Audio로 끊김 없이 이어 재생한다.
  재생 경로에 `AnalyserNode`를 두고 매 프레임 RMS를 0~1로 정규화해 `avatar.setVoiceLevel`에 넣는다.
  재생 시작에 `setSpeaking(true)`, 끝에 `setVoiceLevel(0)`과 `setSpeaking(false)`.
- **끼어들기**: 말하는 중에 사용자 발화 토큰이 들어오면 TTS 스트림을 `cancel`하고, 재생을 멈추고,
  Bedrock 스트림을 중단한 뒤 듣기로 돌아간다. 생각하는 중(음성이 나오기 전)에 말해도 똑같이 처리한다.
  끊긴 AI 턴은 실제로 소리로 나간 부분까지만 기록에 남긴다.
  스피커 소리가 마이크로 되들어가 스스로 끊는 현상이 실제 테스트에서 보이면,
  말하는 동안 마이크 입력을 무시하는 방식으로 물러난다(끼어들기 포기). 이 판단은 구현 중 실측으로 한다.
- **Soniox 연결 방법**: 공식 클라이언트 SDK(`@soniox/client` 2.6.0)가 임시 키로 STT와 TTS를 모두 다룰 수 있으면
  그것을 쓰고, 아니면 브라우저 `WebSocket`을 직접 쓴다(인증은 protocols 목록에 `soniox-api-key`와 키). 구현자 재량.
- **대화 기록**: 웹뷰 메모리에만 둔다. 최근 40개 메시지만 보낸다. 앱을 닫으면 사라진다.

### 상태

`idle`(마이크 꺼짐) → `listening` → `thinking` → `speaking` → `listening` …
어느 상태에서든 오류가 나면 화면에 한 줄로 알리고 `listening`(또는 연결이 끊겼으면 `idle`)으로 돌아간다.
WebSocket이 끊기면 임시 키를 새로 받아 다시 연결한다.

### 화면

```
┌──────────────────────────────────┐
│                                  │
│            (마린 아바타)          │
│                                  │
│                                  │
├──────────────────────────────────┤
│ 나:   I went to the park today.  │
│ 마린: Nice! What did you do there?│
├──────────────────────────────────┤
│ [EN ▾]   ● 듣는 중    [대화 시작/중지] │
└──────────────────────────────────┘
```

- 자막은 양쪽의 가장 최근 발화만 보여준다. 사용자 쪽은 인식 중인 글자가 실시간으로 바뀐다.
- 언어 선택(EN/JA/KO)을 바꾸면 다음 턴부터 TTS 언어·음성과 시스템 프롬프트가 바뀐다. 기록은 유지한다.
- 상태 표시: 듣는 중 / 생각 중 / 말하는 중 / 오류 문구.

### AI 성격 (시스템 프롬프트 요지)

- 이름은 마린, 친근한 회화 상대.
- 연습 언어로만 답한다. 1~3개의 짧은 문장, 말하듯이. 마크다운·이모지·목록 없음(TTS가 읽기 때문).
- 대화가 이어지도록 가끔 질문을 던진다.
- 사용자가 다른 언어로 말하면 뜻을 받아 연습 언어로 자연스럽게 이어 간다.

### TTS 음성

언어마다 Soniox 기본 제공 음성 중 여성 음성 하나를 코드 상수로 고정한다. 어떤 음성인지는 구현자가
음성 목록에서 고르고, 사용자가 들어 보고 바꿀 수 있게 상수 한 곳에 둔다.

## 보안

- 실제 Soniox 키와 AWS 자격 증명은 Rust 프로세스에만 있다. 웹뷰에는 임시 키(만료 5분 이하)만 간다.
- Tauri CSP의 `connect-src`는 `wss://stt-rt.soniox.com`, `wss://tts-rt.soniox.com`과 IPC만 허용한다.
- `.env`는 `.gitignore`에 넣는다.
- macOS 마이크 권한: `Info.plist`에 `NSMicrophoneUsageDescription`.
  서명되지 않은 `tauri dev` 바이너리에서 권한 창이 뜨는지는 구현 초반에 먼저 확인한다.
  안 되면 그 시점에 방식을 다시 정한다(가장 큰 기술 위험).

## 검증

- 단위 테스트: 음량 정규화(RMS→0~1) 함수, 상태 전이(끼어들기 포함), Rust 설정 검증(필수 값 누락 시 오류).
- 실제 확인(사람이 한다): 세 언어로 각각 몇 턴 대화하고 립싱크, 지연, 끼어들기를 본다.
  이 확인에는 실제 Soniox 키와 Bedrock 권한이 있는 프로필이 필요하다.

## 구현자에게 맡기는 것

- Soniox SDK를 쓸지 WebSocket을 직접 쓸지
- 오디오 재생 방식(`AudioWorklet` 또는 예약된 `AudioBufferSourceNode`)
- Bedrock 스트림 중단 방법
- 파일 나누기, 화면 스타일
- 언어별 TTS 음성 이름

## 추가 요구 (2026-11-30, 구현 중 사용자 요청)

사용자가 세 가지를 추가로 정했다. 위 본문과 다르면 이 절이 우선한다.

1. **데스크탑 위젯**: 일반 창이 아니라 테두리 없는 투명 창으로, 항상 위에 뜬다. 바탕화면 위에 마린만 보인다.
   - 구현자 판단: 아바타를 잡고 끌어 옮긴다. 닫기 버튼을 대화 상자에 둔다. 크기는 420×640 고정.
   - macOS 투명 창은 Tauri의 `macOSPrivateApi`가 필요하다.
2. **미연시식 대화 상자**: 마린 상반신 아래에 이름표가 달린 대화 상자를 둔다. 마린의 답변이 텍스트로 나온다.
   - 구현자 판단: 글자는 소리가 재생된 위치까지만 보인다(TTS 타임스탬프 사용). 사용자의 말은 대화 상자 위쪽에 작게 보인다.
     언어 선택, 시작/중지, 상태 표시는 대화 상자 안에 둔다.
3. **대화 기록**: 나중에 문법·표현 학습 자료로 쓸 수 있게 모든 턴을 파일로 남긴다.
   - 구현자 판단: 세션(앱 실행)마다 Markdown 파일 하나. 위치는 `~/Documents/TalkWithMarin/`,
     `.env`의 `TRANSCRIPT_DIR`로 바꿀 수 있다. 파일 이름은 `YYYY-MM-DD-HHMMSS.md`.
     한 줄 형식: `- HH:MM:SS [en] **나**: 문장` / `**마린**`. 끊긴 마린의 답변은 소리로 나간 부분만 적는다.
   - 기록 실패는 화면에 알리되 대화는 계속된다.
   - 문법·표현 분석과 리포트 생성은 이번 범위가 아니다. 이 파일을 재료로 하는 다음 기능이다.

## 추가 요구 2 (2026-12-01, 사용자 요청)

위 본문과 다르면 이 절이 우선한다.

1. **캐릭터 변경**: `.mavatar` 파일로 캐릭터를 바꾼다. 고른 파일은 웹뷰 IndexedDB에 저장해 다시 켜도 유지한다.
2. **캐릭터 이름**: 이름표에는 아바타 이름에서 괄호 설명을 뺀 이름만 보인다. 설정에서 이름을 바꿀 수 있고,
   바꾼 이름은 이름표, AI가 자기를 부르는 이름, 대화 기록의 화자에 쓰인다.
   이름은 AI 지시문과 기록 파일에 들어가므로 글자·숫자와 `. ' -`, 공백만 허용하고 30자로 제한한다.
3. **대화 상자 위치**: 창 높이를 700으로 늘려 대화 상자를 크기 그대로 아래로 내렸다.
4. **설정 창**: 대화 상자가 아니라 맥 상단 메뉴에서 연다. 앱 메뉴의 "설정…"(⌘,)과 메뉴 막대 아이콘 두 곳이다.
   탭은 캐릭터, 음성(Soniox 키), AI 모델이다.
5. **프로바이더**: Bedrock(AWS 프로필), Anthropic, OpenAI, Gemini, Grok, Ollama, LM Studio 중에서 고른다.
   - 구현자 판단: Bedrock 외에는 모두 OpenAI 호환 스트리밍(`/chat/completions`) 하나로 호출한다.
     Anthropic도 OpenAI 호환 주소(`https://api.anthropic.com/v1`)를 쓴다.
   - 구현자 판단: 최대 토큰 수는 프로바이더마다 필드가 달라 보내지 않는다. 길이는 지시문이 묶는다.
6. **키 보관**: API 키는 macOS 키체인에 둔다. 웹뷰에는 키가 있는지만 알리고 값은 보내지 않는다.
   비밀이 아닌 설정은 앱 설정 폴더의 `settings.json`에 둔다.
   `.env` 값은 저장된 설정이나 키가 없을 때의 기본값으로 계속 쓴다(본문의 "설정 화면 없음"을 대체한다).
