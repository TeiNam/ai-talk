import { Channel, invoke } from '@tauri-apps/api/core';
import type { Language, Message } from './conversation';

export type KeyUsage = 'transcribe_websocket' | 'tts_rt';

type ChatEvent =
  | { type: 'delta'; text: string }
  | { type: 'done' }
  | { type: 'error'; message: string };

export type ChatHandlers = {
  onDelta(text: string): void;
  onDone(): void;
  onError(message: string): void;
};

/** Tauri 명령은 실패를 문자열로 던진다. 그 밖의 값은 일반 문구로 바꾼다. */
export function errorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  return '알 수 없는 오류가 발생했습니다';
}

export function checkConfig(): Promise<void> {
  return invoke('check_config');
}

export function tempKey(usage: KeyUsage): Promise<string> {
  return invoke('soniox_temp_key', { usage });
}

export function chatStream(language: Language, messages: Message[], handlers: ChatHandlers): Promise<void> {
  const onEvent = new Channel<ChatEvent>();
  onEvent.onmessage = event => {
    if (event.type === 'delta') handlers.onDelta(event.text);
    else if (event.type === 'done') handlers.onDone();
    else handlers.onError(event.message);
  };
  return invoke('chat_stream', { language, messages, onEvent });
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
  text: string;
};

export function appendTranscript(entry: TranscriptEntry): Promise<void> {
  return invoke('append_transcript', entry);
}
