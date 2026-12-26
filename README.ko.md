<div align="center">

<img src="src-tauri/icons/128x128@2x.png" alt="A.I Talk! 앱 아이콘" width="112">

# A.I Talk!

**Mac 화면 속 캐릭터와 소리 내어 연습하는 영어·일본어·한국어 회화**

[![Release](https://img.shields.io/github/v/release/TeiNam/ai-talk)](https://github.com/TeiNam/ai-talk/releases/latest)
[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue)](LICENSE)
[![Platform: macOS, Apple Silicon](https://img.shields.io/badge/platform-macOS%20%7C%20Apple%20Silicon-black?logo=apple&logoColor=white)](#quick-start)

![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-2024%20edition-B7410E?logo=rust&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7.1-3178C6?logo=typescript&logoColor=white)

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/teinam)

[다운로드](https://github.com/TeiNam/ai-talk/releases/latest) · [준비할 것](#준비할-것) · [Quick Start](#quick-start) · [개인정보](#데이터가-가는-곳) · [사용 안내](docs/guide.md)

[English](README.md) · **한국어** · [日本語](README.ja.md)

<img src="docs/assets/demo.gif" alt="앱 화면에서 재생한 예시 대화: 등산을 다녀왔다고 말하면 Miko 가 입을 움직이며 영어로 답하고, 대사 아래에 한국어 뜻이, 위쪽에 대답 예시 세 개가 나온다" width="800">

</div>

A.I Talk! 은 바탕화면에 캐릭터를 띄워 놓고 소리 내어 대화하는 앱이다. 캐릭터는 내 말을 듣고 제 목소리로 답하면서 입 모양과 표정을 바꾸고, 주고받은 말은 모두 글로도 보여 준다.
외국어를 읽을 줄은 알지만 말할 기회가 없는 사람이, 강사를 예약하지 않고 연습할 수 있게 만들었다.

앱 화면은 한국어로만 나온다.

## 무엇이 좋은가

- **타자 대신 말로 한다.** 마이크를 한 번 켜고 말하면 된다. 말이 끝나면 캐릭터가 답하고, 캐릭터가 말하는 중에 끼어들어도 된다.
- **머뭇거려도 기다린다.** Soniox 음성을 쓰면 문장 중간에 2초쯤 쉬어도 대개 말이 끝난 것으로 보지 않는다.
- **막히면 대답 세 가지를 보여 준다.** 질문을 받고 10초 동안 말이 없으면 긍정·부정·중립 대답이 말풍선으로 뜬다. 설정에서 켜야 한다.
- **필요한 말투로 연습한다.** 캐주얼, 시험용 정중체, 비즈니스 중에 고른다. 일본어에는 갸루와 양키, 영어에는 AAVE 와 인도 영어가 더 있다.
- **읽으면서 듣는다.** 대사 아래에 번역을, 한자 위에 히라가나를 붙인다.
- **지난 대화에서 배운다.** AI 가 지난 대화의 문법과 단어 선택, 잘한 점, 다음에 연습할 점을 정리한다.
- **캐릭터와 목소리를 바꾼다.** [Mesh Avatar Studio](https://github.com/shinshin86/mesh-avatar-studio)의 `.mavatar` 파일을 넣거나, 쓸 권리가 있는 짧은 음성으로 목소리를 만든다.

## 준비할 것

앱은 비상업적 용도라면 무료지만 내 계정으로 외부 서비스를 쓴다. 사용한 만큼의 요금은 그 서비스에 직접 낸다.

| | 하나를 고른다 | 필요한 것 |
|---|---|---|
| **음성** (반드시 필요) | Soniox(기본) 또는 xAI Grok | API 키 |
| **AI 모델** | Amazon Bedrock(기본) | 모델을 쓸 수 있는 AWS 프로필 |
| | Anthropic, OpenAI, Google Gemini, xAI Grok | API 키 |
| | Ollama, LM Studio | 내 Mac 에서 도는 모델. 키도 요금도 없다 |

앱에 든 단가(2026-12-25 확인)로 셈하면 Soniox 는 마이크를 켜 둔 1시간에 약 $0.06, 캐릭터가 말한 소리 1시간에 약 $0.65 이고 글자 요금이 조금 더 붙는다. 기본 모델인 Claude Haiku 5.5 는 100만 토큰당 입력 $0.10, 출력 $0.50 이다. 대화 창에는 Soniox 와 Bedrock 의 Haiku 5.5 추정 비용이 계속 표시되고, 다른 서비스는 셈하지 않는다.

## Quick Start

Apple Silicon Mac(M1 이상)이 필요하다. Intel Mac 은 지원하지 않는다. macOS 11 이상을 대상으로 빌드하지만, 실제로 동작하는 가장 낮은 버전은 확인되지 않았다.

1. [최신 릴리스](https://github.com/TeiNam/ai-talk/releases/latest)에서 `A.I.Talk._x.y.z_aarch64.dmg` 를 내려받아 열고, 앱을 `Applications` 로 끌어다 놓는다.
2. Apple 공증을 받지 않은 앱이라 macOS 가 막는다. 터미널에서 다운로드 표시를 한 번 지운다.

   ```bash
   xattr -dr com.apple.quarantine "/Applications/A.I Talk!.app"
   ```

3. 앱을 열고 마이크, 키체인(API 키 저장), 문서 폴더(대화 기록) 접근을 허용한다.
4. `⌘,` 를 누르고 **음성** 탭에 Soniox 키를 붙여 넣은 뒤 **저장**을 누른다. 키는 **Full access** 로 만들어야 한다.
5. **AI 모델** 탭에서 프로바이더를 고르고 나온 칸을 채운다. **목록 새로고침**을 눌러 모델을 고른 뒤 **이 프로바이더로 저장**을 누른다.
6. 지구본 버튼에서 연습할 언어를 고르고, 마이크를 누른 뒤 인사를 건넨다.

버튼 옆에 **듣는 중**이 나오고 캐릭터가 대답하면 성공이다.
번역과 평가는 한국어로 나온다. 다른 언어로 받으려면 **일반 › 번역 언어**에서 바꾼다.

> [!NOTE]
> `xattr` 명령은 이 앱 하나에 대해 Apple 의 검사를 건너뛴다. 내키지 않으면 직접 빌드한다.

<details>
<summary>소스에서 빌드하기</summary>

[Node.js LTS](https://nodejs.org)와 [Rust stable](https://rustup.rs)이 필요하다. 첫 빌드는 일본어 사전을 내려받느라 몇 분 걸린다.

```bash
xcode-select --install   # 이미 설치했으면 건너뛴다
git clone https://github.com/TeiNam/ai-talk.git
cd ai-talk
npm install
npm run tauri build -- --bundles app
open "src-tauri/target/release/bundle/macos/A.I Talk!.app"
```

Apple 개발자 서명이 없어서, 다시 빌드하거나 업데이트하면 macOS 가 권한을 다시 물을 수 있다.

</details>

## 대화는 이렇게 흘러간다

<img src="docs/assets/workflow.ko.svg" alt="마이크를 켜 둔 채 말하면 Soniox 나 xAI Grok 이 받아 적고, 내가 고른 AI 모델이 답하고, 캐릭터가 목소리와 입 모양, 표정으로 말한다. 그리고 다시 내 차례가 된다. 대화는 내 Mac 에 14일 동안 저장된다. 평가하기를 누르면 AI 가 문법과 표현을 짚어 주고, 그걸로 다시 연습한다." width="800">

음성과 AI 를 따로 고르므로 모델을 바꿔도 목소리는 그대로다.

## 데이터가 가는 곳

| 데이터 | 가는 곳 |
|---|---|
| 내 목소리, 소리 내어 읽을 답변 글 | 내가 고른 음성 서비스 |
| 대화 글 | 내가 고른 AI 프로바이더. 내 Mac 의 Ollama·LM Studio 를 쓰면 밖으로 나가지 않는다 |
| 등록한 음성 파일 | 음성 서비스의 서버에 저장 |
| 좌표(날씨를 켰을 때만, 기본은 꺼짐) | Open-Meteo. 위치 이름과 날씨는 AI 프로바이더로 간다 |
| API 키 | macOS 키체인 |
| 대화 기록과 평가 | `~/Documents/AI-Talk`. 마지막으로 말한 뒤 14일이 지나면 지운다 |

로컬 AI 모델을 써도 내 목소리와 캐릭터의 답변은 음성 서비스로 간다.

## 더 보기

- [사용 안내](docs/guide.md): 프로바이더별 키, 비용 계산, 캐릭터와 목소리, 모든 설정
- [설계 이유](docs/design.md): 음성과 AI 를 나눈 까닭, 음성 서비스가 두 곳뿐인 까닭
- [개발 안내](docs/development.md): 테스트, 환경 변수, 구조, 릴리스
- [Issues](https://github.com/TeiNam/ai-talk/issues): 버그 신고와 제안

[mesh-avatar](https://www.npmjs.com/package/mesh-avatar), [Lindera](https://github.com/lindera/lindera)와 IPADIC, [Open-Meteo](https://open-meteo.com)를 쓴다.

## 라이선스

© 2026 teinam. [PolyForm Noncommercial 1.0.0](LICENSE). 공부·연구·취미 같은 비상업적 용도로는 자유롭게 쓰고, 고치고, 나눌 수 있다. 상업적으로 쓰려면 따로 허락을 받아야 한다.

샘플 캐릭터 **Miko**(© Yuki Shindo, AITuber OnAir)는 이 라이선스가 아니라 [Miko Character Usage Guidelines](https://miko.aituberonair.com/#terms)를 따른다. 이 앱은 AITuber OnAir 와 공식 관계가 없다.
