<div align="center">

<img src="src-tauri/icons/128x128@2x.png" alt="A.I Talk! のアプリアイコン" width="112">

# A.I Talk!

**Macの画面にいるキャラクターと声に出して練習する、英語・日本語・韓国語の会話**

[![Release](https://img.shields.io/github/v/release/TeiNam/ai-talk)](https://github.com/TeiNam/ai-talk/releases/latest)
[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue)](LICENSE)
[![Platform: macOS, Apple Silicon](https://img.shields.io/badge/platform-macOS%20%7C%20Apple%20Silicon-black?logo=apple&logoColor=white)](#quick-start)

![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-2024%20edition-B7410E?logo=rust&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7.1-3178C6?logo=typescript&logoColor=white)

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/teinam)

[ダウンロード](https://github.com/TeiNam/ai-talk/releases/latest) · [必要なもの](#必要なもの) · [Quick Start](#quick-start) · [プライバシー](#データの送信先) · [ガイド](docs/guide.md)

[English](README.md) · [한국어](README.ko.md) · **日本語**

<img src="docs/assets/demo.gif" alt="アプリ画面で再生した会話例:ハイキングに行ったと話すと、Mikoが口を動かしながら英語で答え、返事の下に韓国語訳、上に返答例が3つ表示される" width="800">

</div>

A.I Talk! は、デスクトップに表示したキャラクターと声で会話するアプリです。キャラクターは話を聞き取り、口の動きと表情を変えながら自分の声で答えます。やり取りはすべて文字でも表示されます。
外国語を読めても話す機会が少ない人が、講師を予約せずに練習できるように作りました。

アプリの画面は韓国語のみです。以下の手順では、画面の表記に日本語の意味を添えています。

## 特長

- **打たずに話せる。** マイクを一度オンにして話すだけです。話し終えるとキャラクターが答え、相手が話している途中でも割り込めます。
- **言いよどんでも待ってくれる。** Sonioxの音声なら、文の途中で2秒ほど止まっても、たいてい話し終えたとは見なされません。
- **詰まったら答え方を3つ提案。** 質問のあと10秒間黙っていると、肯定・否定・中立の返事が吹き出しに出ます。設定でオンにしてください。
- **必要な話し方で練習できる。** カジュアル、試験向けの丁寧な話し方、ビジネスから選べます。日本語にはギャルとヤンキー、英語にはAAVEとインド英語もあります。
- **読みながら聞ける。** セリフの下に翻訳を、漢字の上にひらがなを表示します。
- **前の会話から学べる。** AIが過去の会話の文法、言葉選び、良かった点、次に練習することをまとめます。
- **キャラクターも声も変えられる。** [Mesh Avatar Studio](https://github.com/shinshin86/mesh-avatar-studio)の`.mavatar`ファイルを読み込んだり、使う権利のある短い音声から声を作ったりできます。

## 必要なもの

アプリは非商用なら無料ですが、外部サービスは自分のアカウントで使います。利用した分の料金は、各サービスに直接支払います。

| | どれか1つを選ぶ | 必要なもの |
|---|---|---|
| **音声**(必須) | Soniox(既定)または xAI Grok | APIキー |
| **AIモデル** | Amazon Bedrock(既定) | モデルを使えるAWSプロファイル |
| | Anthropic、OpenAI、Google Gemini、xAI Grok | APIキー |
| | Ollama、LM Studio | 自分のMacで動くモデル。キーも料金も不要 |

アプリに入っている単価(2026-12-25確認)で計算すると、Sonioxはマイクをオンにしている1時間あたり約$0.06、キャラクターが話した音声1時間あたり約$0.65で、文字の料金が少し加わります。既定のモデルClaude Haiku 5.5は、100万トークンあたり入力$0.10、出力$0.50です。会話ウィンドウには、SonioxとBedrockのHaiku 5.5の推定額が常に表示されます。ほかのサービスは計算に入りません。

## Quick Start

Apple Silicon搭載のMac(M1以降)が必要です。Intel Macには対応していません。macOS 11以降を対象にビルドしていますが、実際に動く最も古いバージョンは確認できていません。

1. [最新リリース](https://github.com/TeiNam/ai-talk/releases/latest)から`A.I.Talk._x.y.z_aarch64.dmg`をダウンロードして開き、アプリを`Applications`にドラッグします。
2. Appleの公証を受けていないため、macOSにブロックされます。ターミナルでダウンロードの印を一度だけ消します。

   ```bash
   xattr -dr com.apple.quarantine "/Applications/A.I Talk!.app"
   ```

3. アプリを開き、マイク、キーチェーン(APIキーの保存)、書類フォルダ(会話の記録)へのアクセスを許可します。
4. `⌘,`を押し、**음성**(音声)タブにSonioxのキーを貼り付けて**저장**(保存)を押します。キーは**Full access**で作成してください。
5. **AI 모델**(AIモデル)タブでプロバイダーを選び、表示された欄に入力します。**목록 새로고침**(一覧を更新)を押してモデルを選び、**이 프로바이더로 저장**(このプロバイダーで保存)を押します。
6. 地球儀のボタンで練習する言語を選び、マイクを押してあいさつしてみてください。

ボタンの横に**듣는 중**(聞き取り中)と出て、キャラクターが答えれば成功です。
翻訳と評価を日本語で受け取るには、**일반 › 번역 언어**(一般 › 翻訳言語)を日本語に変えます。

> [!NOTE]
> `xattr`コマンドは、このアプリに限ってAppleのチェックを省きます。避けたい場合は自分でビルドしてください。

<details>
<summary>ソースからビルドする</summary>

[Node.js LTS](https://nodejs.org)と[Rust stable](https://rustup.rs)が必要です。初回のビルドは日本語辞書をダウンロードするため、数分かかります。

```bash
xcode-select --install   # インストール済みなら不要
git clone https://github.com/TeiNam/ai-talk.git
cd ai-talk
npm install
npm run tauri build -- --bundles app
open "src-tauri/target/release/bundle/macos/A.I Talk!.app"
```

Appleの開発者署名がないため、再ビルドや更新のあとにmacOSが許可をもう一度求めることがあります。

</details>

## 会話の流れ

<img src="docs/assets/workflow.ja.svg" alt="マイクを入れたまま話すと、SonioxかxAI Grokが文字に起こし、選んだAIモデルが返事を書き、キャラクターが声と口の動き、表情で答える。そしてまた自分の番になる。会話はMacに14日間保存される。評価するを押すとAIが文法と表現を指摘し、それをもとにもう一度練習する。" width="800">

音声とAIは別々に選ぶので、モデルを変えても声は変わりません。

## データの送信先

| データ | 送信先・保存先 |
|---|---|
| 自分の声、読み上げる返事の文 | 選んだ音声サービス |
| 会話の文 | 選んだAIプロバイダー。自分のMacのOllamaやLM Studioなら外に出ません |
| 登録した音声ファイル | 音声サービスのサーバーに保存 |
| 座標(天気をオンにした場合のみ。既定はオフ) | Open-Meteo。地名と天気はAIプロバイダーに送られます |
| APIキー | macOSのキーチェーン |
| 会話の記録と評価 | `~/Documents/AI-Talk`。最後に話してから14日で削除 |

ローカルのAIモデルを使っても、自分の声とキャラクターの返事は音声サービスに送られます。

## 関連資料

次の文書は韓国語です。

- [ガイド](docs/guide.md): プロバイダー別のキー、費用の計算、キャラクターと声、すべての設定
- [設計の理由](docs/design.md): 音声とAIを分けた理由、音声サービスが2つだけの理由
- [開発ガイド](docs/development.md): テスト、環境変数、構成、リリース
- [Issues](https://github.com/TeiNam/ai-talk/issues): 不具合の報告と提案

[mesh-avatar](https://www.npmjs.com/package/mesh-avatar)、[Lindera](https://github.com/lindera/lindera)とIPADIC、[Open-Meteo](https://open-meteo.com)を使っています。

## ライセンス

© 2026 teinam. [PolyForm Noncommercial 1.0.0](LICENSE)。学習・研究・趣味などの非商用なら、自由に使用・改変・共有できます。商用利用には別途許可が必要です。

サンプルキャラクターの**Miko**(© Yuki Shindo、AITuber OnAir)はこのライセンスの対象外で、[Miko Character Usage Guidelines](https://miko.aituberonair.com/#terms)に従います。このアプリはAITuber OnAirと公式な関係はありません。
