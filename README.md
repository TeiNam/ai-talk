<div align="center">

<img src="src-tauri/icons/128x128@2x.png" alt="A.I Talk! app icon" width="112">

# A.I Talk!

**Practice spoken English, Japanese or Korean with a character on your Mac**

[![Release](https://img.shields.io/github/v/release/TeiNam/ai-talk)](https://github.com/TeiNam/ai-talk/releases/latest)
[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue)](LICENSE)
[![Platform: macOS, Apple Silicon](https://img.shields.io/badge/platform-macOS%20%7C%20Apple%20Silicon-black?logo=apple&logoColor=white)](#quick-start)

![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-2024%20edition-B7410E?logo=rust&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7.1-3178C6?logo=typescript&logoColor=white)

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/teinam)

[Download](https://github.com/TeiNam/ai-talk/releases/latest) · [What you need](#what-you-need) · [Quick Start](#quick-start) · [Privacy](#where-your-data-goes) · [Guide](docs/guide.md)

**English** · [한국어](README.ko.md) · [日本語](README.ja.md)

<img src="docs/assets/demo.gif" alt="Scripted example in the app: the user says they went hiking, Miko answers with moving lips, a Korean translation appears under the reply, and three reply suggestions pop up" width="800">

</div>

A.I Talk! puts a character on your desktop that you talk to out loud. It listens, answers in its own voice with moving lips and changing expressions, and shows every line as text.
It is for people who can read a language but rarely get to speak it, and who want practice without booking a tutor.

The app's own screens are in Korean only. The steps below give each label with its meaning.

## Why it helps

- **Talk, don't type.** Turn the mic on once and speak. The character answers when you finish a sentence, and you can cut in while it talks.
- **Room to hesitate.** With Soniox speech, a pause of a couple of seconds in mid-sentence usually does not end your turn.
- **Stuck? Get three ways to answer.** If you say nothing for 10 seconds after a question, a bubble suggests a positive, a negative and a neutral reply. Turn this on in Settings.
- **Practice the tone you need.** Casual, exam-style polite, or business. Japanese adds gyaru and yankee; English adds AAVE and Indian English.
- **Read along.** See a translation under each line and hiragana over kanji.
- **Learn from the last chat.** AI reviews a past conversation: grammar, word choice, what went well and what to practice next.
- **Bring your own character and voice.** Load a `.mavatar` from [Mesh Avatar Studio](https://github.com/shinshin86/mesh-avatar-studio), or give the character a voice from a short clip you have the right to use.

## What you need

The app is free for noncommercial use, but it runs on your own accounts. You pay those services for what you use.

| | Choose one | Needs |
|---|---|---|
| **Speech** (always required) | Soniox (default) or xAI Grok | An API key |
| **AI model** | Amazon Bedrock (default) | An AWS profile with access to the model |
| | Anthropic, OpenAI, Google Gemini or xAI Grok | An API key |
| | Ollama or LM Studio | A model running on your Mac; no key, no fee |

At the rates built into the app (checked 2026-12-25), Soniox comes to about $0.06 per hour with the mic on, plus about $0.65 per hour of character speech and a small charge for text. The default model, Claude Haiku 5.5, is $0.10 per million input tokens and $0.50 per million output tokens. The window shows a running estimate for Soniox and for Haiku 5.5 on Bedrock; other services are not counted.

## Quick Start

You need an Apple Silicon Mac (M1 or later); Intel Macs are not supported. The app is built for macOS 11 and later, but the oldest version that works has not been confirmed.

1. Download `A.I.Talk._x.y.z_aarch64.dmg` from the [latest release](https://github.com/TeiNam/ai-talk/releases/latest), open it, and drag the app to `Applications`.
2. The app is not notarized by Apple, so macOS blocks it. Clear the download flag once in Terminal:

   ```bash
   xattr -dr com.apple.quarantine "/Applications/A.I Talk!.app"
   ```

3. Open the app and allow the microphone, the keychain (for API keys) and the Documents folder (for transcripts).
4. Press `⌘,`. Under **음성** (Voice), paste your Soniox key and press **저장** (Save). The key needs **Full access**.
5. Under **AI 모델** (AI Model), pick a provider and fill in its fields. Press **목록 새로고침** (Refresh list), choose a model, then **이 프로바이더로 저장** (Save with this provider).
6. Pick the language to practice with the globe button, press the microphone and say hello.

It works when **듣는 중** (Listening) appears next to the buttons and the character answers you.
To get translations and reviews in English, set **일반 › 번역 언어** (General › Translation language) to English.

> [!NOTE]
> The `xattr` command skips Apple's check for this one app. If you would rather not, build it yourself.

<details>
<summary>Build from source</summary>

You need [Node.js LTS](https://nodejs.org) and [Rust stable](https://rustup.rs). The first build takes several minutes and downloads a Japanese dictionary.

```bash
xcode-select --install   # skip if already installed
git clone https://github.com/TeiNam/ai-talk.git
cd ai-talk
npm install
npm run tauri build -- --bundles app
open "src-tauri/target/release/bundle/macos/A.I Talk!.app"
```

macOS may ask for the permissions again after each rebuild or update, because the app has no Apple developer signature.

</details>

## How a conversation goes

<img src="docs/assets/workflow.en.svg" alt="You speak with the mic on. Soniox or xAI Grok writes it down, the AI model you chose replies, and the character talks back with voice, lips and expression. Then it is your turn again. The chat is saved on your Mac for 14 days. Press Review and AI comments on grammar and wording, so you can practice again." width="800">

Speech and AI are separate choices, so you can switch models and keep the same voice.

## Where your data goes

| Data | Goes to |
|---|---|
| Your voice, and the replies to be read aloud | The speech service you chose |
| The conversation text | The AI provider you chose. With Ollama or LM Studio on your Mac, it stays there |
| A voice clip you register | Stored on the speech service's servers |
| Coordinates, only if you turn on weather (off by default) | Open-Meteo. The place name and weather go to the AI provider |
| API keys | Your macOS keychain |
| Transcripts and reviews | `~/Documents/AI-Talk`, deleted 14 days after you last spoke |

Even with a local AI model, your voice and the character's replies still go to the speech service.

## More

These documents are in Korean.

- [Guide](docs/guide.md): keys for each provider, cost details, characters and voices, every setting
- [Design notes](docs/design.md): why speech and AI are separate, and why only two speech services
- [Development](docs/development.md): tests, environment variables, structure, releases
- [Issues](https://github.com/TeiNam/ai-talk/issues): bugs and suggestions

Built with [mesh-avatar](https://www.npmjs.com/package/mesh-avatar), [Lindera](https://github.com/lindera/lindera) with IPADIC, and [Open-Meteo](https://open-meteo.com).

## License

© 2026 teinam. [PolyForm Noncommercial 1.0.0](LICENSE): free to use, change and share for noncommercial purposes such as study, research and hobbies. Commercial use needs separate permission.

The sample character **Miko** (© Yuki Shindo, AITuber OnAir) is not covered by this license. It follows the [Miko Character Usage Guidelines](https://miko.aituberonair.com/#terms). This app has no official affiliation with AITuber OnAir.
