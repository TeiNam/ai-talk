# A.I Talk!

![TypeScript](https://img.shields.io/badge/TypeScript-7.1-blue.svg)
![Rust](https://img.shields.io/badge/Rust-2024%20edition-orange.svg)
![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB.svg)
![Gitea Actions](https://img.shields.io/badge/Gitea%20Actions-CI/CD-609926.svg)
![License](https://img.shields.io/badge/License-PolyForm%20Noncommercial%201.0.0-blue.svg)

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/teinam)

화면 한쪽에 떠 있는 캐릭터와 **목소리로** 영어·일본어·한국어 회화를 연습하는 macOS 데스크톱 앱입니다.
말하면 음성 인식이 받아 적고, AI가 캐릭터로서 답하고, 캐릭터가 그 답을 소리 내어 말하며 입 모양과 표정을 바꿉니다.

<img src="docs/images/conversation-poster.webp" alt="A.I Talk! 대화 화면" width="420">

## 목차

- [주요 기능](#주요-기능)
- [설치: 저장소를 받아 직접 빌드](#설치-저장소를-받아-직접-빌드)
- [처음 설정](#처음-설정)
  - [1. Soniox API 키 발급](#1-soniox-api-키-발급)
  - [2. AI 프로바이더 설정](#2-ai-프로바이더-설정)
  - [3. 캐릭터와 목소리](#3-캐릭터와-목소리)
- [왜 이렇게 만들었나](#왜-이렇게-만들었나)
- [대화 창](#대화-창)
- [데이터와 개인정보](#데이터와-개인정보)
- [개발](#개발)
- [크레딧](#크레딧)
- [라이선스](#라이선스)

## 주요 기능

**대화**
- 마이크로 말하고 캐릭터의 목소리로 답을 듣는 실시간 회화(영어·일본어·한국어)
- 말투 고르기: 캐주얼(친구 사이 반말) / 표준(시험 대비 정중체) / 비즈니스(경어), 말투 성별
- 전용 말투와 전용 목소리: 일본어 갸루·양키, 영어 AAVE(아프리카계 미국인 영어)·인도 영어. 다른 언어로 연습할 때는 캐주얼로 말합니다. 전용 목소리는 내 음성 파일로 바꿀 수 있습니다
- 시간대에 맞는 인사, 답변에 맞춰 바뀌는 표정, 정해 둔 간격마다 캐릭터가 먼저 말 걸기
- 뜻 번역 토글
- 질문 뒤 10초 동안 대답이 없으면 캐릭터 머리 위 말풍선에 긍정·부정·중립 대답 힌트(고른 말투에 맞춰 나옵니다)
- 일본어 한자 위 히라가나 읽기(후리가나)
- 위치의 날씨를 배경 정보로 알고 있다가 날씨 이야기가 나오면 활용(기본 꺼짐)

**기록과 복습**
- 새 대화 버튼, 별도의 대화 목록 창
- 지난 대화를 AI가 평가: 문법, 단어 선택, 잘한 점, 다음 연습할 점
- 대화는 마지막으로 말한 뒤 14일 동안 보관

**캐릭터와 목소리**
- [Mesh Avatar Studio](https://github.com/shinshin86/mesh-avatar-studio)에서 만든 `.mavatar` 캐릭터 등록·전환
- 캐릭터마다 목소리 등록(음성 복제), 말하기 속도 0.7~1.3배

**화면**
- 대화 상자 테마 8종, 글자 크기·너비·높이 조절(오른쪽 아래 손잡이로도), 창 위치·크기 기억
- 앱 아이콘 라이트/다크, 항상 위에 표시(핀), X를 누르면 끄지 않고 숨기기

## 설치: 저장소를 받아 직접 빌드

[Releases](../../releases)에 올라가는 빌드 파일에는 **Apple 개발자 인증서 서명과 공증이 없습니다.**
그래서 받은 앱은 macOS가 실행을 막고, 권한 요청도 매끄럽지 않습니다. 저장소를 받아 내 맥에서 직접 빌드해 쓰는 것을 권합니다.

**필요한 것**: Apple Silicon 맥(Intel 맥은 지원하지 않습니다), [Node.js LTS](https://nodejs.org), [Rust stable](https://rustup.rs), Xcode Command Line Tools(`xcode-select --install`)

```bash
git clone https://github.com/TeiNam/ai-talk.git
cd ai-talk
npm install
npm run tauri build
open "src-tauri/target/release/bundle/macos/A.I Talk!.app"
```

- 첫 빌드는 일본어 사전(IPADIC)을 lindera.dev에서 내려받아 SHA256을 확인하므로 인터넷이 필요하고 몇 분 걸립니다.
- 계속 쓰려면 만들어진 `A.I Talk!.app`을 응용 프로그램 폴더로 옮깁니다.
- 처음 켜면 마이크, 키체인(API 키 저장), 문서 폴더(대화 기록) 접근을 묻습니다. 허용하세요.
- 직접 빌드한 앱도 임시(ad-hoc) 서명이라, **다시 빌드할 때마다** macOS가 이 권한들을 한 번씩 다시 묻습니다.
- 마이크 권한을 실수로 거부했다면 설정의 **음성 › 마이크 권한 설정 열기**로 시스템 설정을 바로 열 수 있습니다.

<details>
<summary>그래도 릴리스 파일을 쓰고 싶다면</summary>

`A.I Talk!_<버전>_aarch64.dmg`를 받아 응용 프로그램 폴더로 옮긴 뒤, 터미널에서 격리 속성을 한 번 지웁니다.

```bash
xattr -dr com.apple.quarantine "/Applications/A.I Talk!.app"
```

</details>

## 처음 설정

상단 메뉴 **A.I Talk! › 설정…**(`⌘,`)이나 대화 창의 톱니바퀴에서 엽니다. 대화하려면 **음성 키 하나와 AI 모델 하나**가 필요합니다.

| 탭 | 할 일 |
|---|---|
| 캐릭터 | 캐릭터를 고르거나 추가하고, 이름·말투·목소리를 정합니다. |
| 음성 | 음성 프로바이더를 고르고 API 키를 넣습니다. 말하기 속도와 마이크·스피커도 여기서 고릅니다. |
| AI 모델 | 프로바이더를 고르고 키(또는 AWS 프로필, 로컬 서버 주소)를 넣은 뒤 모델을 골라 저장합니다. |
| 일반 | 테마, 크기, 후리가나, 번역 언어, 대답 힌트, 위치와 날씨, 먼저 말 걸기를 정합니다. |
| 정보 | 버전과 업데이트 확인. |

API 키는 macOS 키체인에만 저장되고 화면에 다시 보이지 않습니다.

### 1. Soniox API 키 발급

기본 음성 프로바이더는 [Soniox](https://soniox.com)입니다. 듣기(음성 인식)와 말하기(음성 합성)를 이 키 하나로 씁니다.

1. [Soniox 가입 페이지](https://console.soniox.com/signup)에서 계정을 만들고 [Console](https://console.soniox.com)에 로그인합니다.
2. 프로젝트(처음에는 **My First Project**)를 열고 **API Keys**로 갑니다. 키는 프로젝트마다 따로 만듭니다.
3. **Create API key**를 눌러 이름을 정하고 **Full access**를 켠 뒤 만듭니다. 이 앱은 음성 인식, 음성 합성, 임시 키 발급, 목소리 등록을 모두 쓰기 때문입니다.
4. 키를 복사합니다. **전체 키는 이때 한 번만 보입니다.**
5. 앱의 **설정 › 음성**에서 프로바이더를 **Soniox**로 두고 API 키 칸에 붙여 넣은 뒤 **저장**을 누릅니다.

대화 창 맨 아래에 이번 대화의 추정 비용이 보입니다(Soniox 음성과 Bedrock의 Claude Haiku 5.5만 셈하고, **설정 › 일반**에서 끌 수 있습니다). 사용량만큼 요금이 나가므로 Console의 **Limits**에서 월 한도를 정해 두면 안심입니다.

xAI Grok 음성을 쓰려면 [xAI Console](https://console.x.ai)에서 만든 키를 같은 칸에 넣습니다. AI 모델도 Grok을 쓰면 이 키 하나를 함께 씁니다.

### 2. AI 프로바이더 설정

**설정 › AI 모델**에서 프로바이더를 고르면 그 프로바이더에 필요한 칸만 나옵니다.
값을 넣고 **목록 새로고침**으로 모델 목록을 불러와 고른 뒤 **이 프로바이더로 저장**을 누릅니다.

| 프로바이더 | 넣을 것 | 키·준비 |
|---|---|---|
| Amazon Bedrock (기본) | AWS 프로필 이름, 리전 | `~/.aws/config`에 있는 프로필. SSO, IAM Roles Anywhere 프로필도 됩니다. 계정에서 해당 모델 사용이 허용돼 있어야 합니다. |
| Anthropic | API 키 | [Anthropic Console](https://console.anthropic.com) |
| OpenAI | API 키 | [OpenAI Platform](https://platform.openai.com/api-keys) |
| Google Gemini | API 키 | [Google AI Studio](https://aistudio.google.com/apikey) |
| xAI Grok | API 키 | [xAI Console](https://console.x.ai) |
| Ollama | 서버 주소 | 내 컴퓨터에서 Ollama를 켜고 모델을 받아 둡니다. 키가 필요 없습니다. |
| LM Studio | 서버 주소 | LM Studio에서 로컬 서버를 켜고 모델을 올려 둡니다. 키가 필요 없습니다. |

- 회화는 답이 빨라야 자연스럽습니다. 작고 빠른 모델을 권합니다(기본값은 Bedrock의 Claude Haiku 5.5).
- 프로바이더마다 고른 모델을 따로 기억하므로, 프로바이더를 바꿔 가며 비교할 수 있습니다.
- 로컬 모델(Ollama, LM Studio)은 AI 모델에 보내는 대화 글이 내 컴퓨터 밖으로 나가지 않습니다. 음성 인식·합성은 그대로 음성 프로바이더를 거치므로 내 목소리와 캐릭터의 답변 글은 음성 프로바이더로 갑니다. 속도와 말투 품질은 모델과 맥 사양에 달려 있습니다.

### 3. 캐릭터와 목소리

**샘플 캐릭터는 공개 캐릭터 Miko입니다.** 저장소에는 [AITuber OnAir](https://miko.aituberonair.com)가 공개한 캐릭터 **Miko**(© Yuki Shindo)가 `samples/avatar/miko-qipao.mavatar`로 들어 있고, 따로 캐릭터를 등록하지 않으면 이 캐릭터가 나옵니다.
Miko는 [Miko Character Usage Guidelines](https://miko.aituberonair.com/#terms)를 따라 써야 합니다(`samples/avatar/MIKO_ASSET_TERMS.md`). 위 화면의 캐릭터는 저장소에 들어 있지 않습니다.

- **캐릭터 바꾸기**: [Mesh Avatar Studio](https://github.com/shinshin86/mesh-avatar-studio)에서 만든 `.mavatar` 파일을 **설정 › 캐릭터**에서 추가합니다(최대 128MB). 이름도 여기서 바꿉니다.
- **목소리 바꾸기**: 캐릭터마다 짧은 음성 파일을 올려 그 목소리로 말하게 할 수 있습니다(음성 복제).

| 음성 프로바이더 | 올릴 수 있는 파일 |
|---|---|
| Soniox | 20초 이하, 10MB 이하 |
| xAI Grok | 120초 이하, 20MB 이하 |

형식은 `wav`, `mp3`, `m4a`, `flac`, `ogg`, `webm`, `aac`입니다. 목소리는 프로바이더마다 따로 등록됩니다.

다른 PC에서 이미 올린 목소리는 **올린 목소리 불러오기**에서 들어 보고 고르면 됩니다. 같은 프로바이더 계정(Soniox는 같은 프로젝트)의 API 키를 쓰면 보입니다.

**목소리 샘플이 없다면 [Fish Audio](https://fish.audio)에서 만들 수 있습니다.** 원하는 목소리를 골라 문장을 읽게 한 뒤 내려받은 파일을 그대로 올리면 됩니다.
다른 사람의 목소리를 올릴 때는 목소리 주인의 동의가 필요하고, 앱도 올리기 전에 이를 확인합니다. 만든 음성의 이용 조건은 Fish Audio의 약관을 따르세요.

## 왜 이렇게 만들었나

### 음성과 AI를 따로 고르게 한 이유

대화 한 턴은 세 단계입니다.

![대화 한 턴의 흐름](docs/diagram/conversation-turn.png)

주황색 두 칸(음성 인식, 음성 합성)이 **음성 프로바이더**, 초록색 한 칸(AI 모델)이 **AI 프로바이더**입니다. 초록 화살표는 소리, 회색 화살표는 글입니다.

듣기·말하기와 생각하기는 잘하는 회사도, 요구 조건도 다릅니다. 그래서 설정을 **음성**과 **AI 모델** 두 가지로 나눴습니다.

- **AI 모델은 글만 주고받습니다.** 글을 한 글자씩 흘려 보내 주기만 하면 어떤 모델이든 붙일 수 있어서, 클라우드 모델과 내 컴퓨터의 로컬 모델까지 일곱 곳을 지원합니다.
- **모델을 바꿔도 목소리는 그대로입니다.** 더 똑똑한 모델, 더 싼 모델, 로컬 모델로 바꿔도 캐릭터의 목소리와 듣기·말하기의 반응 속도는 변하지 않습니다.
- **음성까지 한 모델에 맡기는 방식(음성 대 음성 모델)을 쓰지 않은 이유**: 그 방식은 모델을 고를 수 없고, 캐릭터가 한 말이 글로 남지 않습니다. 이 앱은 대사를 글로 보여 주고, 번역하고, 힌트를 주고, 대화를 기록해 평가하는 **학습용**이라 글이 꼭 필요합니다.

### 음성을 Soniox와 xAI Grok만 쓰는 이유

음성 쪽은 "되는 곳"이 아니라 "사람과 말하는 느낌이 나는 곳"만 골랐습니다. 이 앱의 음성 프로바이더는 아래를 모두 해야 합니다.

| 필요한 것 | 이유 |
|---|---|
| 실시간 음성 인식 | 말하는 도중에 받아 적어야 화면에 바로 보이고, 캐릭터가 말하는 중에 끼어들 수 있습니다. |
| 말 끝 감지 | 버튼을 누르지 않아도 말이 끝나면 캐릭터가 답합니다. |
| 영어·일본어·한국어 인식 | 세 언어를 모두 같은 품질로 받아 적어야 합니다. |
| 실시간 음성 합성 | AI가 답을 쓰는 대로 소리가 나와야 기다림이 없습니다. 입 모양은 이 소리의 크기를 따라 움직입니다. |
| 한 목소리로 세 언어 | 언어를 바꿔도 같은 캐릭터여야 합니다. |
| 목소리 등록(음성 복제) | 캐릭터마다 제 목소리를 가질 수 있어야 합니다. |

듣기와 말하기를 **같은 회사의 키 하나로** 쓸 수 있고 이 조건을 다 채우는 곳이 Soniox와 xAI Grok입니다.
듣기와 말하기를 서로 다른 회사로 섞으면 키도, 지연도, 고장 날 곳도 늘어나서 넣지 않았습니다.

- **Soniox(기본)**: 앱이 Soniox에 직접 연결합니다. 원래 키는 앱 안쪽(Rust)에만 있고, 화면 쪽에는 5분짜리 임시 키만 건넵니다. 글자별 시간 정보를 함께 줘서 대사가 소리에 맞춰 나타나고, 한 번의 연결로 세 언어를 모두 알아들어 연습 언어가 아닌 말로 물어도 됩니다.
- **xAI Grok**: 연결에 원래 키가 필요해서, 앱 안쪽(Rust)이 중간에서 대신 연결합니다. 키가 화면 쪽으로 나가지 않습니다. 고른 연습 언어로만 알아듣습니다.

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
| API 키 | macOS 키체인(`com.teinam.ai-talk`) |
| 설정 | 앱 설정 폴더(`~/Library/Application Support/com.teinam.ai-talk`) |
| 대화 기록·평가 | `~/Documents/AI-Talk`(`TRANSCRIPT_DIR`로 바꿀 수 있음), 마지막 기록 후 14일이 지나면 자동 삭제 |
| 등록한 캐릭터 | 앱 안의 웹뷰 저장소 |

밖으로 보내는 것:
- 내 목소리와 소리 내어 읽을 캐릭터의 답변 글은 고른 음성 프로바이더로, 대화 글은 고른 AI 프로바이더로 갑니다.
- 목소리를 등록하면 그 음성 파일이 음성 프로바이더 서버에 저장됩니다.
- 위치·날씨를 켜면 좌표가 [Open-Meteo](https://open-meteo.com)로, 위치 이름과 날씨가 AI 프로바이더로 갑니다.
- 업데이트 확인은 GitHub API에 최신 릴리스를 묻습니다.

## 개발

```bash
npm install
npm run tauri dev            # 개발 모드로 실행
npm test                     # 웹 테스트(Vitest)
cd src-tauri && cargo test   # Rust 테스트
npm run tauri build          # 앱 만들기
```

- `.env.example`을 `.env`로 복사하면 설정 창에 값이 없을 때의 기본값(키, AWS 프로필, 대화 기록 폴더)을 둘 수 있습니다. `.env`는 커밋하지 않습니다.
- 기본 캐릭터는 로컬의 `public/avatars/marin.mavatar`(저장소에는 없음)를 쓰고, 없으면 `samples/avatar`의 샘플 캐릭터 Miko를 씁니다.

```text
src/          웹뷰(TypeScript): 대화 창(main.ts), 설정(settings.ts), 대화 목록(history.ts)
src-tauri/    Rust: AI·음성 호출, 키체인, 대화 기록, Grok 중계, 후리가나, 날씨, 업데이트 확인
samples/      샘플 캐릭터와 이용 약관
```

**릴리스**: `main`에 머지되면 Gitea Actions(`.gitea/workflows/release.yml`)가 테스트를 돌리고 Apple Silicon용 앱을 빌드해
Gitea와 GitHub(공개 미러)에 `v<버전>` 릴리스를 만듭니다(서명·공증 없음). 버전마다 한 번만 릴리스하므로, 앱을 바꾸는 PR에서는 머지 전에 버전을 올립니다.

```bash
npm version patch --no-git-tag-version   # 0.2.4 → 0.2.5
```

버전은 `package.json` 하나가 기준입니다. 이 명령이 `Cargo.toml`까지 맞추고, 앱의 정보 탭·업데이트 확인·릴리스 태그는 모두 이 값을 따릅니다.

## 크레딧

- 샘플 캐릭터 **Miko**: © Yuki Shindo (AITuber OnAir). [Miko Character Usage Guidelines](https://miko.aituberonair.com/#terms)를 따릅니다(`samples/avatar/MIKO_ASSET_TERMS.md`). 이 앱은 AITuber OnAir와 공식 관계가 없습니다.
- 캐릭터 런타임: [mesh-avatar](https://www.npmjs.com/package/mesh-avatar), 형식: [Mesh Avatar Studio](https://github.com/shinshin86/mesh-avatar-studio)
- 음성: [Soniox](https://soniox.com), [xAI](https://x.ai)
- 일본어 형태소 분석: [Lindera](https://github.com/lindera/lindera) + IPADIC
- 날씨·위치 검색: [Open-Meteo](https://open-meteo.com)

## 라이선스

© 2026 teinam ([rastalion.dev](https://rastalion.dev)). [PolyForm Noncommercial License 1.0.0](LICENSE)으로 공개합니다.

- 개인 학습·연구·취미 같은 **비상업적 용도**로는 자유롭게 쓰고, 고치고, 나눌 수 있습니다.
- **상업적 용도로는 쓸 수 없습니다.** 상업적으로 쓰려면 따로 허락을 받아야 합니다.
- 샘플 캐릭터 Miko(`samples/avatar`)는 이 라이선스가 아니라 [Miko Character Usage Guidelines](https://miko.aituberonair.com/#terms)를 따릅니다.
