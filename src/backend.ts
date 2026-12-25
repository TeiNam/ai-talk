import { Channel, invoke } from '@tauri-apps/api/core';
import type { Language, Message } from './conversation';
import { aiCost, spendAi } from './cost';
import type { Place, Provider, Settings, SettingsView, VoiceProvider } from './providers';
import type { UserName } from './user-name';

export type KeyUsage = 'transcribe_websocket' | 'tts_rt';

type ChatEvent =
  | { type: 'delta'; text: string }
  /** 이 답에 쓴 토큰. 알려 주는 프로바이더(Bedrock)만 온다. */
  | { type: 'usage'; model: string; inputTokens: number; outputTokens: number }
  | { type: 'done' }
  | { type: 'error'; message: string };

export type ChatHandlers = {
  onDelta(text: string): void;
  onDone(): void;
  onError(message: string): void;
};

/** 답변 조각을 handlers로 넘기고, 쓴 토큰은 이번 대화 비용에 더한다. */
function chatChannel(handlers: ChatHandlers): Channel<ChatEvent> {
  const channel = new Channel<ChatEvent>();
  let isUsageKnown = false;
  channel.onmessage = event => {
    switch (event.type) {
      case 'delta':
        handlers.onDelta(event.text);
        break;
      case 'usage':
        isUsageKnown = true;
        spendAi(aiCost(event.model, event.inputTokens, event.outputTokens));
        break;
      case 'done':
        if (!isUsageKnown) spendAi(null);
        handlers.onDone();
        break;
      case 'error':
        handlers.onError(event.message);
        break;
    }
  };
  return channel;
}

/** Tauri 명령은 실패를 문자열로 던진다. 그 밖의 값은 일반 문구로 바꾼다. */
export function errorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  return '알 수 없는 오류가 발생했습니다';
}

/** 설정 창을 연다. 이미 열려 있으면 앞으로 가져온다. */
export function showSettings(): Promise<void> {
  return invoke('show_settings');
}

export function checkConfig(): Promise<void> {
  return invoke('check_config');
}

export function tempKey(usage: KeyUsage): Promise<string> {
  return invoke('soniox_temp_key', { usage });
}

/** userName은 캐릭터가 사용자를 부를 이름이다. 정하지 않았으면 null. */
export function chatStream(
  language: Language, name: string, userName: UserName | null, messages: Message[], handlers: ChatHandlers,
): Promise<void> {
  const onEvent = chatChannel(handlers);
  // 때에 맞는 인사를 하도록 사용자 컴퓨터의 지금 시각을 함께 보낸다.
  const now = new Date();
  return invoke('chat_stream', {
    language, name, userName, messages, onEvent, hour: now.getHours(), minute: now.getMinutes(), weekday: now.getDay(),
  });
}

export function chatCancel(): Promise<void> {
  return invoke('chat_cancel');
}

export type TranscriptEntry = {
  /** `YYYY-MM-DD-HHMMSS`. 앱을 켠 시각이며 파일 이름이 된다. */
  session: string;
  /** `HH:MM:SS` */
  time: string;
  language: Language;
  role: Message['role'];
  /** 캐릭터 이름. 마린 쪽 줄의 화자로 적힌다. */
  name: string;
  text: string;
};

export function appendTranscript(entry: TranscriptEntry): Promise<void> {
  return invoke('append_transcript', entry);
}

/** 웹뷰 콘솔은 터미널에서 보이지 않으므로 오류를 Rust 로그로도 남긴다. */
export function reportError(context: string, error: unknown): void {
  console.error(context, error);
  invoke('report_error', { message: `${context}: ${errorMessage(error)}` }).catch(() => {
    // 로그 전송 실패까지 알릴 곳은 없다. 화면 오류 표시는 호출한 쪽이 한다.
  });
}

export function getSettings(): Promise<SettingsView> {
  return invoke('get_settings');
}

export function saveSettings(settings: Settings): Promise<void> {
  return invoke('save_settings', { settings });
}

/** 키를 키체인에 저장한다. 빈 값이면 지운다. */
export function setSecret(name: string, value: string): Promise<void> {
  return invoke('set_secret', { name, value });
}

// ── xAI Grok 음성 중계 ── Rust가 키를 붙여 연결하고 서버 메시지(JSON 문자열)를 그대로 넘긴다.
export type GrokStreamOptions = {
  kind: 'stt' | 'tts';
  language: Language;
  sampleRate: number;
  voice?: string;
  /** TTS 말하기 속도(배). */
  speed?: number;
  /** STT가 잘 알아들어야 할 낱말(캐릭터 이름 등). */
  keyterms?: string[];
};

/** 연결을 열고 세션 번호를 돌려준다. 연결이 끝나면 `{"type":"proxy.closed"}`가 온다. */
export function grokOpen(options: GrokStreamOptions, onMessage: (json: string) => void): Promise<number> {
  const channel = new Channel<string>();
  channel.onmessage = onMessage;
  return invoke('grok_open', { options, onMessage: channel });
}

export function grokSendText(id: number, text: string): Promise<void> {
  return invoke('grok_send_text', { id, text });
}

/** PCM 조각은 JSON으로 바꾸지 않고 바이트 그대로 보낸다. */
export function grokSendAudio(id: number, pcm: ArrayBuffer): Promise<void> {
  return invoke('grok_send_audio', pcm, { headers: { 'x-session': String(id) } });
}

export function grokClose(id: number): Promise<void> {
  return invoke('grok_close', { id });
}

/** 헤더에는 ASCII만 실을 수 있어 한글 등을 \u로 바꾼 JSON 문자열로 보낸다. */
const headerJson = (text: string): string =>
  JSON.stringify(text).replace(/[^\x20-\x7e]/g, unit => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** 참고 음성을 올려 목소리 ID를 받는다. 파일 이름은 ASCII여야 하고, 목소리 이름은 계정 안에서 겹치면 안 된다. */
export function createVoice(provider: VoiceProvider, name: string, fileName: string, bytes: ArrayBuffer): Promise<string> {
  return invoke('create_voice', bytes, {
    headers: { 'x-provider': provider, 'x-name': headerJson(name), 'x-file-name': fileName },
  });
}

/** 계정에 이미 올라가 있는 목소리. createdAt은 ISO 시각이고 모르면 비어 있다. */
export type UploadedVoice = { id: string; name: string; createdAt: string };
export const listVoices = (provider: VoiceProvider): Promise<UploadedVoice[]> => invoke('list_voices', { provider });

export type ModelOption = { id: string; label: string };

/** 설정 창에서 입력 중인 값(프로필·리전·주소)으로 프로바이더의 모델 목록을 받는다. */
export type ModelQuery = { provider: Provider; awsProfile: string; awsRegion: string; url: string };

export function listModels(query: ModelQuery): Promise<ModelOption[]> {
  return invoke('list_models', { query });
}

/** Rust(furigana.rs)의 Segment. 조각의 text를 이으면 원문과 같다. */
export type RubySegment = { text: string; reading?: string };

/** 일본어 문장의 한자에 히라가나 읽기를 붙인 조각들. */
export function furigana(text: string): Promise<RubySegment[]> {
  return invoke('furigana', { text });
}

/** 도시 이름으로 위치 후보를 찾는다(Open-Meteo). */
export function searchPlaces(query: string): Promise<Place[]> {
  return invoke('search_places', { query });
}

export type AssistKind = 'translate' | 'hints' | 'review';

/** 번역이나 힌트를 스트리밍으로 받는다. 대화 스트림과 따로 돌아 대화를 끊지 않는다. */
export function assistStream(
  kind: AssistKind, language: Language, target: Language, text: string, handlers: ChatHandlers,
): Promise<void> {
  const onEvent = chatChannel(handlers);
  return invoke('assist_stream', { kind, language, target, text, onEvent });
}

// ── 대화 목록 ──
export type HistoryLine = { time: string; language: Language; speaker: string; isUser: boolean; text: string };
export type ConversationSummary = { session: string; preview: string; lineCount: number; hasReview: boolean };

export const listConversations = (): Promise<ConversationSummary[]> => invoke('list_conversations');
export const readConversation = (session: string): Promise<HistoryLine[]> => invoke('read_conversation', { session });
export const readReview = (session: string): Promise<string | null> => invoke('read_review', { session });
export const saveReview = (session: string, review: string): Promise<void> => invoke('save_review', { session, review });
/** 대화와 그 평가를 지운다. */
export const deleteConversation = (session: string): Promise<void> => invoke('delete_conversation', { session });
/** 대화 목록 창을 열고, 열려 있으면 닫는다. */
export const toggleHistory = (): Promise<void> => invoke('toggle_history');

// ── 업데이트 ──
export type UpdateInfo = { current: string; latest: string; isNewer: boolean; url: string };
/** GitHub Releases의 최신 릴리스와 지금 버전을 비교한다. */
export const checkUpdate = (): Promise<UpdateInfo> => invoke('check_update');
/** 이 저장소의 릴리스 페이지를 기본 브라우저로 연다. */
/** 시스템 설정 › 개인정보 보호 및 보안 › 마이크를 연다. */
export const openMicrophoneSettings = (): Promise<void> => invoke('open_microphone_settings');

/** 정보 탭의 링크를 기본 브라우저로 연다. 주소는 Rust에 정해 둔 것만 열린다. */
export type AboutLink = 'repository' | 'homepage' | 'license';
export const openAboutLink = (name: AboutLink): Promise<void> => invoke('open_about_link', { name });

export const openReleasePage = (url: string): Promise<void> => invoke('open_release_page', { url });
