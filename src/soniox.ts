import { MicrophoneSource, SonioxClient } from '@soniox/client';
import { errorMessage, tempKey } from './backend';
import type { Language } from './conversation';
import { SAMPLE_RATE } from './player';

const STT_MODEL = 'stt-rt-v6';
const TTS_MODEL = 'tts-rt-v2';
const END_TOKEN = '<end>';
const LANGUAGE_HINTS: Language[] = ['en', 'ja', 'ko'];

/** Soniox 음성은 모든 언어를 말한다. 언어별로 바꾸고 싶으면 여기만 고친다. */
export const VOICES: Record<Language, string> = { en: 'Nora', ja: 'Nora', ko: 'Nora' };

export type SttToken = { text: string; is_final: boolean };
export type FoldedTokens = { finalText: string; partial: string; ended: boolean };

/** 한 결과 메시지의 토큰을 지금까지의 확정 텍스트에 합친다. */
export function foldTokens(finalText: string, tokens: SttToken[]): FoldedTokens {
  const ended = tokens.some(token => token.is_final && token.text === END_TOKEN);
  const spoken = tokens.filter(token => token.text !== END_TOKEN);
  const nextFinal = finalText + spoken.filter(token => token.is_final).map(token => token.text).join('');
  const pending = spoken.filter(token => !token.is_final).map(token => token.text).join('');
  return { finalText: nextFinal, partial: nextFinal + pending, ended };
}

export type ListenHandlers = {
  onPartial(text: string): void;
  onTurnEnd(text: string): void;
  onError(message: string): void;
};

export type Listener = {
  stop(): void;
  /** 마린이 말하는 글자를 알려 준다. 스피커 소리가 사용자의 말로 인식되는 것을 줄인다. */
  sendAgentText(text: string, isEndOfTurn: boolean): void;
};

export async function startListening(handlers: ListenHandlers): Promise<Listener> {
  const client = new SonioxClient({ api_key: () => tempKey('transcribe_websocket') });
  // 이번 사용자 턴에서 확정된 텍스트. 턴이 끝나면 비운다.
  let finalText = '';

  const endTurn = () => {
    const text = finalText;
    finalText = '';
    handlers.onTurnEnd(text);
  };

  const recording = client.realtime.record({
    model: STT_MODEL,
    language_hints: LANGUAGE_HINTS,
    enable_language_identification: true,
    enable_endpoint_detection: true,
    enable_agent_text_input: true,
    source: new MicrophoneSource({
      constraints: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
    }),
  });
  recording.on('result', result => {
    const folded = foldTokens(finalText, result.tokens);
    finalText = folded.finalText;
    handlers.onPartial(folded.partial);
    if (folded.ended) endTurn();
  });
  // SDK가 <end> 토큰 대신 이벤트로만 알려 주는 경우를 대비한다. 빈 턴은 받는 쪽이 무시한다.
  recording.on('endpoint', () => {
    if (finalText) endTurn();
  });
  recording.on('error', error => handlers.onError(errorMessage(error)));

  return {
    stop: () => recording.cancel(),
    sendAgentText: (text, isEndOfTurn) => recording.sendAgentText(text, { end_of_segment: isEndOfTurn }),
  };
}

export type Timestamps = { characters: string[]; endTimes: number[] };

export type SpeakHandlers = {
  onAudio(pcm: Uint8Array, timestamps?: Timestamps): void;
  onAudioEnd(): void;
  onError(message: string): void;
};

export type Speaker = {
  sendText(text: string): void;
  end(): void;
  cancel(): void;
};

export async function startSpeaking(language: Language, handlers: SpeakHandlers): Promise<Speaker> {
  const client = new SonioxClient({ api_key: () => tempKey('tts_rt') });
  const stream = await client.realtime.tts({
    model: TTS_MODEL,
    voice: VOICES[language],
    language,
    audio_format: 'pcm_s16le',
    sample_rate: SAMPLE_RATE,
    return_timestamps: true,
  });
  stream.on('audio', (chunk, timestamps) => {
    handlers.onAudio(
      chunk,
      timestamps && { characters: timestamps.characters, endTimes: timestamps.character_end_times_seconds },
    );
  });
  stream.on('audioEnd', () => handlers.onAudioEnd());
  stream.on('error', error => handlers.onError(errorMessage(error)));

  return {
    sendText: text => stream.sendText(text),
    end: () => stream.sendText('', { end: true }),
    cancel: () => stream.cancel(),
  };
}
