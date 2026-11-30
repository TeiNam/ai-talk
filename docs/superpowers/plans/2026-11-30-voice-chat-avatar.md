# 아바타 음성 회화 앱 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `marin.mavatar` 캐릭터와 영어·일본어·한국어로 음성 대화하는 Tauri 2 데스크탑 앱을 만든다.

**Architecture:** 웹뷰(Vite + TypeScript, 프레임워크 없음)가 아바타를 그리고 Soniox STT/TTS WebSocket에 임시 키로 직접 연결한다. Rust는 Tauri 명령으로 Soniox 임시 키 발급과 Bedrock `ConverseStream` 호출만 한다. 대화 상태는 웹뷰의 순수 리듀서 하나가 갖는다.

**Tech Stack:** Tauri 2, Rust(`aws-config`, `aws-sdk-bedrockruntime`, `reqwest`, `dotenvy`, `tokio`), TypeScript, Vite, Vitest, `mesh-avatar`, `@soniox/client`.

**Spec:** `docs/superpowers/specs/2026-11-30-voice-chat-avatar-design.md`

## Global Constraints

- 브랜치 `feat/voice-chat-app`에서 작업한다. 원격이 없으므로 푸시·PR은 없다. 태스크마다 커밋한다.
- 의존성은 추가 시점의 최신 안정 버전(`npm i <pkg>`, `cargo add <crate>`). 설계 시점 확인값: `mesh-avatar` 0.9.0, `@soniox/client` 2.6.0, `@tauri-apps/cli` 2.13.0.
- `cargo tauri`는 없다. `npx tauri …` 또는 `npm run tauri …`를 쓴다.
- 실제 Soniox 키와 AWS 자격 증명은 Rust 프로세스 밖으로 나가지 않는다. 키 값은 로그·화면·오류 문구에 찍지 않는다.
- 설정은 레포 루트 `.env`: `SONIOX_API_KEY`(필수), `AWS_PROFILE`(필수, 사용자 값 `coding-agents`), `AWS_REGION`(기본 `ap-northeast-2`), `BEDROCK_MODEL_ID`(기본 `global.anthropic.claude-haiku-5-5`). `.env`는 커밋하지 않는다.
- Soniox 모델: STT `stt-rt-v6`, TTS `tts-rt-v2`. TTS 오디오는 `pcm_s16le` 24000Hz 모노.
- 임시 키 만료는 300초. STT용(`transcribe_websocket`)과 TTS용(`tts_rt`)을 따로 발급한다.
- AI 답변은 1~3문장. Bedrock `maxTokens`는 300.
- 코드 식별자는 영어, 주석과 화면 문구는 한국어. 객체를 직접 변경하지 않고 새 객체를 만든다.
- v1에서 하지 않는 것: 표정·감정, 대화 저장, 설정 화면, 음성 선택, 패키징, React.

## Review Focus

1. 끼어들기 뒤에 사용자 메시지가 연달아 두 개 생긴다 → Bedrock은 역할이 번갈아 나와야 하므로 같은 역할은 한 메시지로 합쳐야 한다. (Task 4 테스트)
2. 잡음이나 `<end>`만 온 빈 사용자 턴 → LLM을 부르지 않고 계속 듣는다. (Task 4, Task 6 테스트)
3. 끊긴 턴의 답변 조각이 늦게 도착한다 → 새 턴의 자막·음성에 섞이지 않는다. (Task 4 테스트)
4. PCM 조각이 홀수 바이트로 잘려 온다 → 잡음 없이 다음 조각과 이어 붙는다. (Task 5 테스트)
5. `.env` 값이 없거나 공백이다 → 빠진 변수 이름을 화면에 보여주고, 값은 절대 보여주지 않는다. (Task 2 테스트)

## 파일 구조

```
.env.example  .gitignore  package.json  index.html  vite.config.ts  tsconfig.json
public/avatars/marin.mavatar        루트의 marin.mavatar를 옮긴다
src/main.ts                         화면 연결과 부수 효과(유일하게 상태를 쥔 곳)
src/conversation.ts                 순수 리듀서: 상태, 이벤트, 기록
src/player.ts                       PCM 재생, 음량, 재생 위치
src/soniox.ts                       @soniox/client를 감싼 듣기/말하기
src/backend.ts                      Tauri invoke/Channel 래퍼
src/styles.css
src/*.test.ts                       같은 이름의 모듈 옆에 둔다
src-tauri/src/lib.rs                명령 등록, 상태
src-tauri/src/config.rs             .env 읽기와 검증
src-tauri/src/soniox.rs             임시 키 발급
src-tauri/src/prompt.rs             시스템 프롬프트
src-tauri/src/bedrock.rs            ConverseStream
src-tauri/Info.plist                마이크 권한 문구
```

---

### Task 1: 뼈대, 아바타 표시, 마이크 권한 확인

가장 큰 기술 위험(서명 없는 `tauri dev`에서 마이크 권한)을 먼저 확인한다.

**Files:**
- Create: Tauri 2 `vanilla-ts` 템플릿 일체(`create-tauri-app`으로 임시 폴더에 만든 뒤 옮겨도 된다), `src-tauri/Info.plist`, `.gitignore`, `src/styles.css`
- Move: `marin.mavatar` → `public/avatars/marin.mavatar`
- Modify: `index.html`, `src/main.ts`, `src-tauri/tauri.conf.json`

**Interfaces:**
- Produces: `index.html`의 요소 id — `avatar`(canvas), `subtitle-user`, `subtitle-assistant`, `language`(select, 값 `en`/`ja`/`ko`), `status`, `toggle`(button). `npm test`가 Vitest를 실행한다.

- [ ] **Step 1:** 템플릿을 만들고 `npm i mesh-avatar`, `npm i -D vitest`. `package.json`에 `"test": "vitest run"`. 앱 식별자 `com.teinam.talkwithai`, 창 제목 `Talk with Marin`, 창 크기 480×800.
- [ ] **Step 2:** `.gitignore`에 `node_modules`, `dist`, `src-tauri/target`, `.env`를 넣는다.
- [ ] **Step 3:** `index.html`을 설계 문서의 화면 스케치대로 만든다(위 id 사용). `src/main.ts`에서 `loadMeshAvatar(canvas, '/avatars/marin.mavatar')`를 호출한다. 로딩 실패는 `status`에 한국어로 보여준다.
- [ ] **Step 4:** `src-tauri/Info.plist`에 `NSMicrophoneUsageDescription`(“회화 연습을 위해 마이크를 사용합니다.”)을 넣는다.
- [ ] **Step 5:** `toggle` 클릭 시 `navigator.mediaDevices.getUserMedia({ audio: true })`를 호출하고 성공/실패를 `status`에 표시하는 임시 코드를 넣는다.
- [ ] **Step 6: 확인** `npm run tauri dev` → 마린이 숨 쉬고 깜빡인다. 버튼을 누르면 macOS 권한 창이 뜨고 허용 후 성공이 표시된다.
  **권한 창이 뜨지 않거나 `getUserMedia`가 없으면 여기서 멈추고 사용자에게 보고한다**(설계의 A 방식이 성립하지 않으므로 계획을 다시 세운다).
- [ ] **Step 7:** 커밋 `feat: Tauri 뼈대와 아바타 표시`

### Task 2: Rust 설정과 Soniox 임시 키

**Files:**
- Create: `src-tauri/src/config.rs`, `src-tauri/src/soniox.rs`, `.env.example`
- Modify: `src-tauri/src/lib.rs`, `src-tauri/Cargo.toml`

**Interfaces:**
- Produces (Rust):
  - `pub struct Config { pub soniox_api_key: String, pub aws_profile: String, pub aws_region: String, pub bedrock_model_id: String }`
  - `impl Config { pub fn from_lookup(get: impl Fn(&str) -> Option<String>) -> Result<Config, String> }`
  - Tauri 상태로 `Result<Config, String>`을 관리한다(설정이 틀려도 앱은 뜬다).
- Produces (Tauri 명령):
  - `check_config() -> Result<(), String>`
  - `soniox_temp_key(usage: String) -> Result<String, String>` — 임시 키 문자열을 돌려준다.

- [ ] **Step 1: 실패하는 테스트** (`config.rs`의 `#[cfg(test)]`)

```rust
fn lookup<'a>(pairs: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
    move |k| pairs.iter().find(|(n, _)| *n == k).map(|(_, v)| v.to_string())
}

#[test]
fn missing_and_blank_values_are_named() {
    let err = Config::from_lookup(lookup(&[("SONIOX_API_KEY", "  ")])).unwrap_err();
    assert_eq!(err, "Missing required settings: SONIOX_API_KEY, AWS_PROFILE");
}

#[test]
fn defaults_apply() {
    let c = Config::from_lookup(lookup(&[("SONIOX_API_KEY", "k"), ("AWS_PROFILE", "p")])).unwrap();
    assert_eq!(c.aws_region, "ap-northeast-2");
    assert_eq!(c.bedrock_model_id, "global.anthropic.claude-haiku-5-5");
}

#[test]
fn error_never_contains_a_value() {
    let err = Config::from_lookup(lookup(&[("SONIOX_API_KEY", "secret-value")])).unwrap_err();
    assert!(!err.contains("secret-value"));
}
```

`soniox.rs`:

```rust
#[test]
fn only_known_usages_pass() {
    assert!(validate_usage("transcribe_websocket").is_ok());
    assert!(validate_usage("tts_rt").is_ok());
    assert!(validate_usage("other").is_err());
}
```

- [ ] **Step 2:** `cargo test --manifest-path src-tauri/Cargo.toml` → 컴파일 실패 확인.
- [ ] **Step 3:** 구현. `lib.rs` 시작 시 `dotenvy::dotenv()`(상위 폴더까지 찾는다) 후 `Config::from_lookup(|k| std::env::var(k).ok())`. `soniox_temp_key`는 `validate_usage` 뒤 `POST https://api.soniox.com/v1/auth/temporary-api-key`, 헤더 `Authorization: Bearer <key>`, 본문 `{"usage_type": usage, "expires_in_seconds": 300}`, 응답의 `api_key`를 돌려준다. 201이 아니면 상태 코드만 담은 오류를 돌려준다(응답 본문과 키는 넣지 않는다).
- [ ] **Step 4:** `cargo test …` → PASS.
- [ ] **Step 5:** `.env.example`에 네 변수를 적는다(`AWS_PROFILE=coding-agents`, 키는 빈 값).
- [ ] **Step 6:** 커밋 `feat: 설정 검증과 Soniox 임시 키 명령`

### Task 3: Bedrock 스트리밍 대화 명령

**Files:**
- Create: `src-tauri/src/prompt.rs`, `src-tauri/src/bedrock.rs`
- Modify: `src-tauri/src/lib.rs`, `src-tauri/Cargo.toml`

**Interfaces:**
- Consumes: Task 2의 `Config` 상태.
- Produces (Rust): `pub fn system_prompt(language: &str) -> Option<String>` — `en`/`ja`/`ko`만 `Some`.
- Produces (Tauri 명령):
  - `chat_stream(language: String, messages: Vec<ChatMessage>, on_event: Channel<ChatEvent>) -> Result<(), String>`
    - `ChatMessage { role: String /* "user" | "assistant" */, text: String }`
    - `ChatEvent`는 `#[serde(tag = "type", rename_all = "camelCase")]`: `Delta { text: String }`, `Done`, `Error { message: String }`
    - 호출 즉시 돌아오고, 스트림은 spawn한 태스크에서 흘린다. 새 호출은 이전 태스크를 중단한다.
  - `chat_cancel()` — 진행 중인 태스크를 중단한다. 없으면 아무 일도 하지 않는다.

- [ ] **Step 1: 실패하는 테스트** (`prompt.rs`)

```rust
#[test]
fn prompt_names_the_practice_language() {
    assert!(system_prompt("en").unwrap().contains("English"));
    assert!(system_prompt("ja").unwrap().contains("Japanese"));
    assert!(system_prompt("ko").unwrap().contains("Korean"));
}

#[test]
fn unknown_language_is_rejected() {
    assert!(system_prompt("fr").is_none());
}
```

`bedrock.rs`:

```rust
#[test]
fn unknown_role_is_rejected() {
    let bad = vec![ChatMessage { role: "system".into(), text: "x".into() }];
    assert!(to_bedrock_messages(&bad).is_err());
}

#[test]
fn empty_history_is_rejected() {
    assert!(to_bedrock_messages(&[]).is_err());
}
```

- [ ] **Step 2:** `cargo test …` → 실패 확인.
- [ ] **Step 3:** `system_prompt` 구현. 영어로 쓴다. 담을 내용(설계 문서 "AI 성격"): 이름 Marin, 친근한 회화 상대 / `{language}`로만 답함 / 1~3개의 짧은 구어체 문장 / 마크다운·이모지·목록 금지(음성으로 읽힘) / 가끔 질문으로 대화를 이어 감 / 사용자가 다른 언어로 말하면 뜻을 받아 `{language}`로 자연스럽게 이어 감.
- [ ] **Step 4:** `to_bedrock_messages(&[ChatMessage]) -> Result<Vec<Message>, String>`와 `chat_stream`, `chat_cancel` 구현. 클라이언트는 `aws_config::defaults(BehaviorVersion::latest()).profile_name(..).region(..)`로 만든다. `inference_config`의 `max_tokens`는 300. 중단은 Tauri 상태의 `Mutex<Option<tokio::task::AbortHandle>>`로 한다. SDK 오류는 `Error { message }`로 보내되 자격 증명 문자열을 넣지 않는다.
- [ ] **Step 5:** `cargo test …` → PASS.
- [ ] **Step 6: 실제 확인** `npm run tauri dev` 후 웹뷰 개발자 콘솔에서 `chat_stream`을 `[{role:'user', text:'Hi'}]`, `en`으로 호출해 `delta`가 여러 번 오고 `done`으로 끝나는지 본다.
- [ ] **Step 7:** 커밋 `feat: Bedrock 스트리밍 대화 명령`

### Task 4: 대화 상태 리듀서

**Files:**
- Create: `src/conversation.ts`, `src/conversation.test.ts`

**Interfaces:**
- Produces:

```ts
export type Language = 'en' | 'ja' | 'ko';
export type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';
export type Message = { role: 'user' | 'assistant'; text: string };
export type State = {
  phase: Phase; turn: number; history: Message[];
  userPartial: string; assistantText: string; error: string | null;
};
export type Event =
  | { type: 'started' } | { type: 'stopped' }
  | { type: 'userPartial'; text: string }
  | { type: 'userTurnEnded'; text: string }
  | { type: 'assistantDelta'; turn: number; text: string }
  | { type: 'playbackStarted'; turn: number }
  | { type: 'playbackEnded'; turn: number }
  | { type: 'interrupted'; spokenText: string }
  | { type: 'failed'; message: string };
export const MAX_HISTORY = 40;
export const initialState: State;
export function reduce(state: State, event: Event): State;       // 입력을 변경하지 않는다
export function shouldInterrupt(state: State, event: Event): boolean;
```

규칙:
- `started`: `idle` → `listening`. `stopped`: 어디서든 `idle`, 기록은 유지.
- `userTurnEnded`: 텍스트가 공백뿐이면 상태 그대로. 아니면 기록에 붙이고 `turn + 1`, `thinking`, `assistantText`는 `''`.
- `assistantDelta`/`playbackStarted`/`playbackEnded`: `event.turn !== state.turn`이면 무시. `playbackStarted`는 `speaking`. `playbackEnded`는 `assistantText`를 기록에 붙이고 `listening`.
- `interrupted`: `spokenText`가 공백이 아니면 assistant 메시지로 붙이고, `turn + 1`, `listening`.
- 기록에 붙일 때 마지막 메시지와 역할이 같으면 공백 하나로 이어 한 메시지로 합친다. 그 뒤 최근 `MAX_HISTORY`개만 남기고, 남긴 첫 메시지는 `user`여야 한다(아니면 하나 더 버린다).
- `failed`: `error`에 문구를 넣고 `idle`이 아니면 `listening`. 다음 `userTurnEnded`에서 `error`를 지운다.
- `shouldInterrupt`: `userPartial`이고 텍스트가 공백이 아니며 phase가 `thinking` 또는 `speaking`일 때만 `true`.

- [ ] **Step 1: 실패하는 테스트** — 아래 이름과 단언으로 쓴다.

```ts
const run = (events: Event[], from = initialState) => events.reduce(reduce, from);
const said = (text: string): Event[] => [{ type: 'started' }, { type: 'userTurnEnded', text }];

test('한 턴이 끝나면 기록에 양쪽이 남고 다시 듣는다', () => {
  const s = run([...said('hi'),
    { type: 'assistantDelta', turn: 1, text: 'Hel' }, { type: 'assistantDelta', turn: 1, text: 'lo' },
    { type: 'playbackStarted', turn: 1 }, { type: 'playbackEnded', turn: 1 }]);
  expect(s.phase).toBe('listening');
  expect(s.history).toEqual([{ role: 'user', text: 'hi' }, { role: 'assistant', text: 'Hello' }]);
});

test('빈 사용자 턴은 무시한다', () => {
  const s = run(said('   '));
  expect(s.phase).toBe('listening');
  expect(s.history).toEqual([]);
});

test('끊긴 턴의 늦은 조각은 무시한다', () => {
  const s = run([...said('hi'), { type: 'interrupted', spokenText: '' },
    { type: 'assistantDelta', turn: 1, text: 'late' }]);
  expect(s.assistantText).toBe('');
});

test('끼어들기 뒤 연속된 사용자 발화는 한 메시지로 합친다', () => {
  const s = run([...said('hi'), { type: 'interrupted', spokenText: '' },
    { type: 'userTurnEnded', text: 'wait' }]);
  expect(s.history).toEqual([{ role: 'user', text: 'hi wait' }]);
});

test('끊긴 답변은 소리로 나간 부분만 남긴다', () => {
  const s = run([...said('hi'), { type: 'assistantDelta', turn: 1, text: 'Hello there' },
    { type: 'playbackStarted', turn: 1 }, { type: 'interrupted', spokenText: 'Hello' }]);
  expect(s.history.at(-1)).toEqual({ role: 'assistant', text: 'Hello' });
});

test('기록은 MAX_HISTORY를 넘지 않고 user로 시작한다', () => {
  let s = run([{ type: 'started' }]);
  for (let i = 0; i < 30; i++) {
    s = run([{ type: 'userTurnEnded', text: `u${i}` },
      { type: 'assistantDelta', turn: s.turn + 1, text: `a${i}` },
      { type: 'playbackEnded', turn: s.turn + 1 }], s);
  }
  expect(s.history.length).toBeLessThanOrEqual(MAX_HISTORY);
  expect(s.history[0].role).toBe('user');
});

test('말하는 중·생각하는 중의 사용자 발화만 끼어들기다', () => {
  const partial: Event = { type: 'userPartial', text: 'um' };
  expect(shouldInterrupt(run(said('hi')), partial)).toBe(true);
  expect(shouldInterrupt(run([{ type: 'started' }]), partial)).toBe(false);
  expect(shouldInterrupt(run(said('hi')), { type: 'userPartial', text: ' ' })).toBe(false);
});

test('reduce는 입력 상태를 변경하지 않는다', () => {
  const before = run(said('hi'));
  const copy = structuredClone(before);
  reduce(before, { type: 'interrupted', spokenText: 'x' });
  expect(before).toEqual(copy);
});
```

- [ ] **Step 2:** `npm test` → 실패 확인.
- [ ] **Step 3:** `src/conversation.ts` 구현.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** 커밋 `feat: 대화 상태 리듀서`

### Task 5: 오디오 재생과 음량

**Files:**
- Create: `src/player.ts`, `src/player.test.ts`

**Interfaces:**
- Produces:

```ts
export const SAMPLE_RATE = 24000;
export const LEVEL_GAIN = 4;
export function decodePcm16(chunk: Uint8Array, carry: Uint8Array | null):
  { samples: Float32Array; carry: Uint8Array | null };          // 남는 홀수 바이트는 carry로 넘긴다
export function levelFromRms(rms: number): number;              // clamp(rms * LEVEL_GAIN, 0, 1), 유한하지 않으면 0
export function spokenPrefix(characters: string[], endTimes: number[], playedSeconds: number): string;
export type Player = {
  enqueue(pcm: Uint8Array): void;   // 첫 enqueue에서 onStarted
  finish(): void;                   // 더 올 오디오가 없음. 큐가 비면 onEnded
  stop(): void;                     // 즉시 멈춤. onEnded를 부르지 않는다
  playedSeconds(): number;
};
export function createPlayer(ctx: AudioContext, handlers:
  { onLevel(level: number): void; onStarted(): void; onEnded(): void }): Player;
```

- [ ] **Step 1: 실패하는 테스트**

```ts
test('홀수 바이트는 다음 조각으로 넘긴다', () => {
  const a = decodePcm16(new Uint8Array([0x00, 0x40, 0x00]), null);   // 0x4000 = 0.5, 1바이트 남음
  expect(Array.from(a.samples)).toEqual([0.5]);
  expect(a.carry).toEqual(new Uint8Array([0x00]));
  const b = decodePcm16(new Uint8Array([0xc0]), a.carry);            // 0xc000 = -0.5
  expect(Array.from(b.samples)).toEqual([-0.5]);
  expect(b.carry).toBeNull();
});

test('음량은 0~1로 자른다', () => {
  expect(levelFromRms(0)).toBe(0);
  expect(levelFromRms(0.1)).toBeCloseTo(0.4);
  expect(levelFromRms(1)).toBe(1);
  expect(levelFromRms(NaN)).toBe(0);
});

test('재생된 시간까지의 글자만 돌려준다', () => {
  const chars = ['H', 'i', ' ', 'y', 'o'];
  const ends = [0.1, 0.2, 0.3, 0.4, 0.5];
  expect(spokenPrefix(chars, ends, 0.25)).toBe('Hi');
  expect(spokenPrefix(chars, ends, 0)).toBe('');
  expect(spokenPrefix(chars, ends, 9)).toBe('Hi yo');
});
```

- [ ] **Step 2:** `npm test` → 실패 확인.
- [ ] **Step 3:** 순수 함수 세 개 구현.
- [ ] **Step 4:** `createPlayer` 구현. 조각마다 `AudioBuffer`를 만들어 이전 조각의 끝 시각에 이어 예약한다. 모든 소스는 `AnalyserNode` 하나를 거쳐 `ctx.destination`으로 간다. `requestAnimationFrame`마다 `getFloatTimeDomainData`로 RMS를 구해 `onLevel(levelFromRms(rms))`. `stop()`과 재생 종료 때 `onLevel(0)`.
- [ ] **Step 5:** `npm test` → PASS.
- [ ] **Step 6:** 커밋 `feat: PCM 재생과 음량 측정`

### Task 6: Soniox 듣기·말하기

**Files:**
- Create: `src/soniox.ts`, `src/soniox.test.ts`, `src/backend.ts`

**Interfaces:**
- Consumes: Task 2의 `soniox_temp_key`, Task 3의 `chat_stream`/`chat_cancel`/`check_config`, Task 4의 `Language`/`Message`.
- Produces (`src/backend.ts`):

```ts
export type KeyUsage = 'transcribe_websocket' | 'tts_rt';
export function checkConfig(): Promise<void>;
export function tempKey(usage: KeyUsage): Promise<string>;
export function chatStream(language: Language, messages: Message[], handlers:
  { onDelta(text: string): void; onDone(): void; onError(message: string): void }): Promise<void>;
export function chatCancel(): Promise<void>;
```

- Produces (`src/soniox.ts`):

```ts
export const VOICES: Record<Language, string>;
export type SttToken = { text: string; is_final: boolean };
export function foldTokens(finalText: string, tokens: SttToken[]):
  { finalText: string; partial: string; ended: boolean };
export function startListening(handlers:
  { onPartial(text: string): void; onTurnEnd(text: string): void; onError(message: string): void }):
  Promise<{ stop(): void }>;
export type Timestamps = { characters: string[]; endTimes: number[] };
export function startSpeaking(language: Language, handlers:
  { onAudio(pcm: Uint8Array, timestamps?: Timestamps): void; onAudioEnd(): void; onError(message: string): void }):
  Promise<{ sendText(text: string): void; end(): void; cancel(): void }>;
```

`foldTokens` 규칙: 확정 토큰의 텍스트를 `finalText`에 이어 붙인다. 텍스트가 `<end>`인 확정 토큰은 붙이지 않고 `ended: true`. `partial`은 `finalText` + 이번 메시지의 미확정 토큰 텍스트.

- [ ] **Step 1: 실패하는 테스트**

```ts
test('확정 토큰은 쌓이고 미확정 토큰은 partial에만 보인다', () => {
  const r = foldTokens('Hello', [{ text: ' wor', is_final: true }, { text: 'ld', is_final: false }]);
  expect(r).toEqual({ finalText: 'Hello wor', partial: 'Hello world', ended: false });
});

test('<end> 토큰은 턴 종료이고 텍스트에 들어가지 않는다', () => {
  const r = foldTokens('Hi', [{ text: '<end>', is_final: true }]);
  expect(r).toEqual({ finalText: 'Hi', partial: 'Hi', ended: true });
});
```

- [ ] **Step 2:** `npm test` → 실패 확인.
- [ ] **Step 3:** `npm i @soniox/client @tauri-apps/api`. `foldTokens`와 `src/backend.ts` 구현.
- [ ] **Step 4:** `startListening` 구현. 정확한 타입은 `node_modules/@soniox/client/dist/index.d.mts`에서 확인한다. `new SonioxClient({ api_key: () => tempKey('transcribe_websocket') })`, `client.realtime.record({ model: 'stt-rt-v6', language_hints: ['en','ja','ko'], enable_language_identification: true, enable_endpoint_detection: true, source: new MicrophoneSource({ constraints: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } }) })`. 결과 메시지마다 `foldTokens`를 적용해 `onPartial`을 부르고, `ended`면 `onTurnEnd(finalText)` 후 `finalText`를 비운다.
- [ ] **Step 5:** `startSpeaking` 구현. STT와 별개의 `SonioxClient`(`tempKey('tts_rt')`)를 쓴다. `client.realtime.tts({ model: 'tts-rt-v2', voice: VOICES[language], language, audio_format: 'pcm_s16le', sample_rate: 24000, return_timestamps: true })`. `end()`는 `sendText('', { end: true })`. `VOICES`는 Soniox 음성 목록(`https://docs.soniox.com`의 TTS voices)에서 언어별 여성 음성 하나씩 고른다. SDK가 주는 타임스탬프를 `Timestamps`(`character_end_times_seconds` → `endTimes`)로 바꾼다.
- [ ] **Step 6:** `npm test` → PASS.
- [ ] **Step 7:** 커밋 `feat: Soniox 듣기·말하기 래퍼`

### Task 6b: 대화 기록 (추가 요구 3)

**Files:**
- Create: `src-tauri/src/transcript.rs`
- Modify: `src-tauri/src/lib.rs`, `src-tauri/src/config.rs`, `src/backend.ts`, `.env.example`

**Interfaces:**
- Produces (Rust): `pub fn format_line(time: &str, language: &str, role: &str, text: &str) -> Result<String, String>` — `role`은 `user`/`assistant`, `language`는 `en`/`ja`/`ko`만. 텍스트의 줄바꿈은 공백으로 바꾼다. 공백뿐인 텍스트는 오류.
- Produces (Rust): `Config.transcript_dir: PathBuf` — `TRANSCRIPT_DIR`가 없으면 `~/Documents/TalkWithMarin`.
- Produces (Tauri 명령): `append_transcript(language: String, role: String, text: String) -> Result<(), String>` — 세션 파일(앱 시작 시각 `YYYY-MM-DD-HHMMSS.md`)에 한 줄을 덧붙인다. 폴더가 없으면 만든다.
- Produces (`src/backend.ts`): `appendTranscript(language: Language, role: Message['role'], text: string): Promise<void>`

- [ ] **Step 1: 실패하는 테스트**

```rust
#[test]
fn line_has_time_language_speaker_and_text() {
    assert_eq!(format_line("23:41:05", "en", "user", "I goed there.").unwrap(), "- 23:41:05 [en] **나**: I goed there.\n");
    assert_eq!(format_line("23:41:09", "ja", "assistant", "そうですか。").unwrap(), "- 23:41:09 [ja] **마린**: そうですか。\n");
}

#[test]
fn newlines_cannot_break_the_list() {
    assert_eq!(format_line("00:00:00", "ko", "user", "a\nb").unwrap(), "- 00:00:00 [ko] **나**: a b\n");
}

#[test]
fn bad_input_is_rejected() {
    assert!(format_line("00:00:00", "en", "system", "x").is_err());
    assert!(format_line("00:00:00", "fr", "user", "x").is_err());
    assert!(format_line("00:00:00", "en", "user", "  ").is_err());
}
```

- [ ] **Step 2:** `cargo test …` → 실패 확인. **Step 3:** 구현. **Step 4:** PASS. **Step 5:** 커밋 `feat: 대화 기록 저장`

### Task 7: 연결과 화면

**추가 요구 1·2·3 반영(설계 문서의 "추가 요구" 절):**
- 창: `decorations: false`, `transparent: true`, `alwaysOnTop: true`, `resizable: false`, `shadow: false`, 420×640, `app.macOSPrivateApi: true`(+ `tauri`의 `macos-private-api` 기능). 페이지 배경은 투명. 아바타에 `data-tauri-drag-region`.
- 화면: Task 1의 요소 id는 유지하되 배치를 미연시식 대화 상자로 바꾼다. 닫기 버튼 id `close`를 추가한다.
- `subtitle-assistant`는 재생 위치까지의 글자만 보인다(`spokenPrefix`를 매 프레임 적용). 타임스탬프가 없으면 전체 텍스트를 보인다.
- 사용자 턴이 확정될 때와 마린의 턴이 끝나거나 끊길 때 `appendTranscript`를 부른다. 실패는 `failed` 이벤트로 알리고 대화는 계속한다.


**Files:**
- Modify: `src/main.ts`, `src/styles.css`, `index.html`, `src-tauri/tauri.conf.json`

**Interfaces:**
- Consumes: Task 1의 요소 id, Task 4~6의 모든 Produces. `mesh-avatar`의 `setSpeaking(on: boolean)`, `setVoiceLevel(value: number)`.

- [ ] **Step 1:** Task 1의 임시 마이크 코드를 지운다. `main.ts`에 `state`를 하나 두고 `dispatch(event)`가 `reduce` 후 화면을 다시 그린다(`subtitle-user` = `userPartial` 또는 마지막 user 메시지, `subtitle-assistant` = `assistantText` 또는 마지막 assistant 메시지, `status` = 듣는 중/생각 중/말하는 중/오류 문구, `toggle` = 대화 시작/중지).
- [ ] **Step 2:** 시작 시 `checkConfig()`가 실패하면 그 문구를 `status`에 보여주고 `toggle`을 끈다.
- [ ] **Step 3:** 부수 효과를 연결한다.
  - `toggle`: `AudioContext({ sampleRate: 24000 })`를 만들고(사용자 클릭 안에서) `startListening`. 중지는 듣기·말하기·재생·`chatCancel()`을 모두 멈춘다.
  - `onTurnEnd(text)`: `dispatch(userTurnEnded)` 뒤 phase가 `thinking`이면 `startSpeaking(선택된 언어)`와 `chatStream(…, state.history)`를 시작한다. `onDelta` → `dispatch(assistantDelta)` + `sendText`. `onDone` → `end()`.
  - `onAudio` → `player.enqueue`, 타임스탬프는 턴 단위 배열에 쌓는다. `onAudioEnd` → `player.finish()`.
  - `player.onStarted` → `avatar.setSpeaking(true)` + `dispatch(playbackStarted)`. `onLevel` → `avatar.setVoiceLevel`. `onEnded` → `avatar.setSpeaking(false)` + `dispatch(playbackEnded)`.
  - `onPartial(text)`: `shouldInterrupt`가 참이면 `spokenPrefix(…, player.playedSeconds())`를 구하고 `player.stop()`, TTS `cancel()`, `chatCancel()`, `avatar.setVoiceLevel(0)`, `avatar.setSpeaking(false)`, `dispatch(interrupted)`. 그 뒤 항상 `dispatch(userPartial)`.
  - 모든 `onError` → `dispatch(failed)`. 오류 뒤에도 다음 턴이 동작해야 한다.
- [ ] **Step 4:** `tauri.conf.json`의 CSP: `default-src 'self'; connect-src ipc: http://ipc.localhost wss://stt-rt.soniox.com wss://tts-rt.soniox.com; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; worker-src 'self' blob:`. 아바타 로딩이나 SDK가 막히면 막힌 출처만 추가한다.
- [ ] **Step 5:** `styles.css`: 아바타가 창을 채우고 자막·조작부는 아래에 둔다. 버튼과 select에 키보드 포커스 표시와 `aria-label`을 둔다. `status`는 `aria-live="polite"`.
- [ ] **Step 6:** `npm test`, `cargo test --manifest-path src-tauri/Cargo.toml`, `npx tsc --noEmit` → 모두 통과.
- [ ] **Step 7: 실제 확인(실제 키 필요, `.env` 작성 후)** `npm run tauri dev`
  1. 영어·일본어·한국어 각각 3턴 이상 대화한다. 입이 소리에 맞춰 움직이고 조용할 때 닫힌다.
  2. 말을 끝낸 뒤 음성이 나오기까지 2초 이내인지 본다.
  3. AI가 말하는 중에 말해 끼어든다. AI가 멈추고 다음 답이 정상인지 본다.
  4. 스피커(이어폰 없이)로 AI가 스스로 끊기는지 본다. **끊기면** 설계의 후퇴안대로 `speaking` 동안 `onPartial`을 무시하도록 바꾸고 그 사실을 보고한다.
  5. 6분 넘게 대화해 임시 키 만료 뒤에도 다음 턴이 되는지 본다.
  6. `.env`에서 `SONIOX_API_KEY`를 지우고 실행해 빠진 변수 이름이 화면에 나오는지 본다.
- [ ] **Step 8:** 커밋 `feat: 음성 대화 흐름 연결`
