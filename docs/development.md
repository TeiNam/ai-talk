# 개발 안내

Apple Silicon Mac, [Node.js LTS](https://nodejs.org), [Rust](https://rustup.rs)(버전은 `rust-toolchain.toml`에 고정, rustup이 자동으로 맞춘다), Xcode Command Line Tools(`xcode-select --install`)가 필요하다.

```bash
npm install
npm run tauri dev              # 개발 모드로 실행
npm test                       # 웹 테스트(Vitest)
(cd src-tauri && cargo test)   # Rust 테스트
npm run tauri build            # 앱과 DMG 만들기
```

- 첫 빌드는 일본어 사전(IPADIC)을 lindera.dev 에서 내려받아 SHA256 을 확인하므로 인터넷이 필요하고 몇 분 걸린다.
- 빌드한 앱은 임시(ad-hoc) 서명이라 다시 빌드할 때마다 macOS 가 마이크·키체인·문서 폴더 권한을 다시 묻는다.
- 기본 캐릭터는 로컬의 `public/avatars/marin.mavatar`(저장소에는 없음)를 쓰고, 없으면 `samples/avatar`의 샘플 캐릭터 Miko 를 쓴다.

## 환경 변수

개발 모드에서는 `.env.example`을 `.env`로 복사해 설정 창에 값이 없을 때의 기본값을 둘 수 있다. `.env`는 커밋하지 않는다.

| 변수 | 내용 |
|---|---|
| `SONIOX_API_KEY`, `XAI_API_KEY` | 음성 키 |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` | AI 모델 키 |
| `AWS_PROFILE`, `AWS_REGION`, `BEDROCK_MODEL_ID` | Bedrock 기본값 |
| `TRANSCRIPT_DIR` | 대화 기록 폴더. 비우면 `~/Documents/AI-Talk` |

설정 창에서 저장한 값이 우선한다.

## 구조

```text
src/          웹뷰(TypeScript): 대화 창(main.ts), 설정(settings.ts), 대화 목록(history.ts)
src-tauri/    Rust: AI·음성 호출, 키체인, 대화 기록, Grok 중계, 후리가나, 날씨, 업데이트 확인
samples/      샘플 캐릭터와 이용 약관
docs/         사용 안내, 설계 이유, 그림
```

README 의 흐름도는 `docs/assets/workflow.<언어>.json`을 고친 뒤 `archify` 로 다시 만든다.

## 릴리스

`main`에 머지되면 릴리스 워크플로(`.gitea/workflows/release.yml`)가 테스트를 돌리고 Apple Silicon 용 앱을 빌드해
`v<버전>` 릴리스를 만든다(공증 없음). 문서만 바뀐 변경에는 돌지 않는다. 버전마다 한 번만 릴리스하므로, 앱을 바꾸는 변경에서는 머지 전에 버전을 올린다.

```bash
npm version patch --no-git-tag-version
```

버전은 `package.json` 하나가 기준이다. 이 명령이 `Cargo.toml`까지 맞추고, 앱의 정보 탭·업데이트 확인·릴리스 태그는 모두 이 값을 따른다.
