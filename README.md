# A.I Talk!

![TypeScript](https://img.shields.io/badge/TypeScript-6.0-blue.svg)
![Rust](https://img.shields.io/badge/Rust-2024%20edition-orange.svg)
![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB.svg)
![GitHub Actions](https://img.shields.io/badge/GitHub%20Actions-CI/CD-2088FF.svg)

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/teinam)

화면 한쪽에 떠 있는 캐릭터와 **목소리로** 영어·일본어·한국어 회화를 연습하는 macOS 데스크톱 앱입니다.
말하면 음성 인식이 받아 적고, AI가 캐릭터로서 답하고, 캐릭터가 그 답을 소리 내어 말하며 표정을 바꿉니다.

## 주요 기능

**대화**
- 마이크로 말하고 캐릭터의 목소리로 답을 듣는 실시간 회화(영어·일본어·한국어)
- 말투 고르기: 캐주얼(친구 사이 반말) / 표준(시험 대비 정중체) / 비즈니스(경어), 말투 성별
- 시간대에 맞는 인사, 답변에 맞춰 바뀌는 표정, 정해 둔 간격마다 캐릭터가 먼저 말 걸기
- 뜻 번역 토글, 질문 뒤 15초 동안 대답이 없으면 긍정·부정·중립 대답 힌트
- 일본어 한자 위 히라가나 읽기(후리가나)
- 위치의 날씨를 배경 정보로 알고 있다가 날씨 이야기가 나오면 활용(기본 꺼짐)

**기록과 복습**
- 새 대화 버튼, 별도의 대화 목록 창
- 지난 대화를 AI가 평가: 문법, 단어 선택, 잘한 점, 다음 연습할 점
- 대화는 마지막으로 말한 뒤 14일 동안 보관

**캐릭터와 목소리**
- [Mesh Avatar Studio](https://github.com/shinshin86/mesh-avatar-studio)에서 만든 `.mavatar` 캐릭터 등록·전환
- 캐릭터마다 목소리 등록(음성 복제, 목소리 주인의 동의 확인 후 업로드)
- 음성 프로바이더: Soniox(기본) 또는 xAI Grok, 말하기 속도 0.7~1.3배

**AI 모델**
- Amazon Bedrock, Anthropic, OpenAI, Google Gemini, xAI Grok, Ollama, LM Studio
- 프로바이더에서 실시간 대화에 맞는 빠른 모델 목록을 불러와 고르기

**화면**
- 대화 상자 테마 8종, 글자 크기·너비·높이 조절(오른쪽 아래 손잡이로도), 창 위치·크기 기억
- 앱 아이콘 라이트/다크, 항상 위에 표시(핀), X를 누르면 끄지 않고 숨기기

## 설치

1. [Releases](../../releases)에서 최신 `A.I Talk!_<버전>_aarch64.dmg`를 받습니다(Apple Silicon 전용, Intel 맥은 지원하지 않습니다).
2. 열어서 `A.I Talk!`을 응용 프로그램 폴더로 옮깁니다.
3. 서명·공증하지 않은 앱이라 처음 열 때 macOS가 막습니다. 터미널에서 한 번 실행하세요.

   ```bash
   xattr -dr com.apple.quarantine "/Applications/A.I Talk!.app"
   ```

4. 처음 대화를 시작하면 마이크 권한을 묻습니다. 허용하세요.

## 처음 설정

상단 메뉴 **A.I Talk! › 설정…**(`⌘,`)이나 대화 창의 톱니바퀴에서 엽니다.

| 탭 | 할 일 |
|---|---|
| 음성 | 음성 프로바이더를 고르고 API 키를 넣습니다. Soniox 키 또는 xAI 키가 필요합니다. |
| AI 모델 | 프로바이더를 고르고 키(또는 AWS 프로필, 로컬 서버 주소)를 넣은 뒤 **목록 새로고침**으로 모델을 고르고 저장합니다. |
| 캐릭터 | 캐릭터를 고르거나 추가하고, 이름·말투·목소리를 정합니다. |
| 일반 | 테마, 크기, 후리가나, 번역 언어, 대답 힌트, 위치와 날씨, 먼저 말 걸기를 정합니다. |
| 정보 | 버전과 업데이트 확인. |

API 키는 macOS 키체인에만 저장되고 화면에 다시 보이지 않습니다.

## 대화 창

| 위치 | 버튼 |
|---|---|
| 오른쪽 위 | 대화 목록 · 핀(항상 위) · 설정 · 닫기(숨기기) |
| 아래 왼쪽 | 연습 언어(지구본) · 뜻 번역 · 새 대화 |
| 아래 오른쪽 | 마이크(대화 시작/멈춤) |
| 오른쪽 아래 모서리 | 끌어서 대화 상자 크기 조절 |

캐릭터를 끌면 창이 움직입니다. 숨긴 창은 Dock 아이콘이나 메뉴 막대 아이콘의 **대화 창 보이기**로 다시 엽니다.
완전히 끄려면 메뉴의 **A.I Talk! 종료**를 씁니다.

## 데이터와 개인정보

| 무엇 | 어디에 |
|---|---|
| API 키 | macOS 키체인(`com.teinam.talkwithai`) |
| 설정 | 앱 설정 폴더(`~/Library/Application Support/com.teinam.talkwithai`) |
| 대화 기록·평가 | `~/Documents/TalkWithMarin`(`TRANSCRIPT_DIR`로 바꿀 수 있음), 마지막 기록 후 14일이 지나면 자동 삭제 |
| 등록한 캐릭터 | 앱 안의 웹뷰 저장소 |

밖으로 보내는 것:
- 내 목소리는 고른 음성 프로바이더로, 대화 글은 고른 AI 프로바이더로 갑니다.
- 목소리를 등록하면 그 음성 파일이 음성 프로바이더 서버에 저장됩니다.
- 위치·날씨를 켜면 좌표가 [Open-Meteo](https://open-meteo.com)로, 위치 이름과 날씨가 AI 프로바이더로 갑니다.
- 업데이트 확인은 GitHub API에 최신 릴리스를 묻습니다.

## 개발

**필요한 것**: macOS, Node.js LTS, Rust stable(2024 edition)

```bash
npm install
npm run tauri dev       # 개발 모드로 실행
npm test                # 웹 테스트(Vitest)
cd src-tauri && cargo test   # Rust 테스트
npm run tauri build     # 앱 만들기
```

- 첫 Rust 빌드는 일본어 사전(IPADIC)을 lindera.dev에서 내려받아 SHA256을 확인하므로 인터넷이 필요하고 몇 분 걸립니다.
- `.env.example`을 `.env`로 복사하면 설정 창에 값이 없을 때의 기본값(키, AWS 프로필, 대화 기록 폴더)을 둘 수 있습니다. `.env`는 커밋하지 않습니다.
- 기본 캐릭터는 로컬의 `public/avatars/marin.mavatar`(저장소에는 없음)를 쓰고, 없으면 `samples/avatar`의 샘플 캐릭터 Miko를 씁니다.

```text
src/          웹뷰(TypeScript): 대화 창(main.ts), 설정(settings.ts), 대화 목록(history.ts)
src-tauri/    Rust: AI·음성 호출, 키체인, 대화 기록, Grok 중계, 후리가나, 날씨, 업데이트 확인
samples/      샘플 캐릭터와 이용 약관
```

## 릴리스

`main`에 머지되면 GitHub Actions(`.github/workflows/release.yml`)가 테스트를 돌리고 유니버설 macOS 앱을 빌드해
`v<버전>` 릴리스를 만듭니다. 버전마다 한 번만 릴리스하므로, 새로 내려면 머지 전에 아래 세 곳의 버전을 함께 올립니다.

- `package.json`(`npm version <버전> --no-git-tag-version`)
- `src-tauri/tauri.conf.json`의 `version`
- `src-tauri/Cargo.toml`의 `version`

## 크레딧

- 샘플 캐릭터 **Miko**: © Yuki Shindo (AITuber OnAir). [Miko Character Usage Guidelines](https://miko.aituberonair.com/#terms)를 따릅니다(`samples/avatar/MIKO_ASSET_TERMS.md`). 이 앱은 AITuber OnAir와 공식 관계가 없습니다.
- 캐릭터 런타임: [mesh-avatar](https://www.npmjs.com/package/mesh-avatar), 형식: [Mesh Avatar Studio](https://github.com/shinshin86/mesh-avatar-studio)
- 일본어 형태소 분석: [Lindera](https://github.com/lindera/lindera) + IPADIC
- 날씨·위치 검색: [Open-Meteo](https://open-meteo.com)
