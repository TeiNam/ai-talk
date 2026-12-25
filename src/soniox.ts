import { MicrophoneSource, SonioxClient } from '@soniox/client';
import { errorMessage, tempKey, type KeyUsage } from './backend';
import { micConstraints, storedInputId } from './devices';
import type { Language } from './conversation';
import { listeningCost, speakingCost, spendVoice, voiceTextCost } from './cost';
import { BYTES_PER_SAMPLE, SAMPLE_RATE } from './player';

const STT_MODEL = 'stt-rt-v6';
const TTS_MODEL = 'tts-rt-v2';
const END_TOKEN = '<end>';
const METER_INTERVAL_MS = 1000;
const LANGUAGE_HINTS: Language[] = ['en', 'ja', 'ko'];

/** 연결이 끊기면 SDK가 임시 키를 새로 받아 다시 연결한다. 재시도를 다 쓰면 error 이벤트가 온다. */
export const STT_OPTIONS = {
  model: STT_MODEL,
  language_hints: LANGUAGE_HINTS,
  enable_language_identification: true,
  enable_endpoint_detection: true,
  // 외국어로 말하다 멈칫해도 끊지 않게 가장 느긋하게 둔다. 이만큼(ms) 조용하면 말이 끝난 것으로 본다.
  endpoint_sensitivity: -1,
  max_endpoint_delay_ms: 3000,
  enable_agent_text_input: true,
  auto_reconnect: true,
} as const;

/** 임시 키는 300초 동안 쓸 수 있다. 연결에 걸리는 시간을 남기고 이만큼만 다시 쓴다. */
export const KEY_FRESH_MS = 240_000;
export const isKeyFresh = (fetchedAt: number, now: number): boolean => now - fetchedAt < KEY_FRESH_MS;

// 받아 둔 임시 키. 앱을 켤 때 미리 받아 두면 대화를 시작하거나 답할 때 키를 기다리지 않는다.
const keys = new Map<KeyUsage, { key: Promise<string>; fetchedAt: number }>();

/** 받아 둔 키가 아직 쓸 만하면 그것을, 아니면 새로 받아서 준다. */
function cachedKey(usage: KeyUsage): Promise<string> {
  const cached = keys.get(usage);
  if (cached && isKeyFresh(cached.fetchedAt, Date.now())) return cached.key;
  const entry = { key: tempKey(usage), fetchedAt: Date.now() };
  keys.set(usage, entry);
  entry.key.catch(() => {
    // 받지 못한 키는 기억하지 않는다. 실패는 키를 쓰는 쪽이 같은 약속에서 받아 알린다.
    if (keys.get(usage) === entry) keys.delete(usage);
  });
  return entry.key;
}

/** 듣기·말하기용 키를 미리 받아 둔다. 이미 쓸 만한 키가 있으면 아무것도 하지 않는다. */
export function warmKeys(): void {
  cachedKey('transcribe_websocket').catch(() => {});
  cachedKey('tts_rt').catch(() => {});
}

/** 받아 둔 키를 버린다. 설정에서 API 키를 바꿨을 때 예전 키로 만든 임시 키를 쓰지 않게 한다. */
export function forgetKeys(): void {
  keys.clear();
}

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
  /** 서버에 연결돼 실제로 듣기 시작했다. 그 전에 한 말은 모아 뒀다가 보낸다. */
  onConnected(): void;
  onPartial(text: string): void;
  onTurnEnd(text: string): void;
  onError(message: string): void;
};

export type Listener = {
  /** 연결할 때 언어를 정해 두는 인식기면 true. 연습 언어를 바꾸면 다시 연결해야 한다. */
  isLanguageBound: boolean;
  stop(): void;
  /** 마린이 말하는 글자를 알려 준다. 스피커 소리가 사용자의 말로 인식되는 것을 줄인다. */
  sendAgentText(text: string, isEndOfTurn: boolean): void;
};

/** terms는 잘 알아들어야 할 낱말(캐릭터 이름 등)이다. 인식이 그 표기 쪽으로 기운다. */
export async function startListening(terms: string[], handlers: ListenHandlers): Promise<Listener> {
  const client = new SonioxClient({ api_key: () => cachedKey('transcribe_websocket') });
  // 이번 사용자 턴에서 확정된 텍스트. 턴이 끝나면 비운다.
  let finalText = '';
  // 듣기는 말이 없어도 연결된 시간만큼 요금이 든다.
  let meteredAt: number | null = null;
  const meter = () => {
    if (meteredAt === null) return;
    const now = Date.now();
    spendVoice(listeningCost((now - meteredAt) / 1000));
    meteredAt = now;
  };
  const meterTimer = setInterval(meter, METER_INTERVAL_MS);
  const stopMeter = () => {
    meter();
    meteredAt = null;
    clearInterval(meterTimer);
  };

  const endTurn = () => {
    const text = finalText;
    finalText = '';
    handlers.onTurnEnd(text);
  };

  const recording = client.realtime.record({
    ...STT_OPTIONS,
    language_hints: [...LANGUAGE_HINTS],
    ...(terms.length ? { context: { terms } } : {}),
    source: new MicrophoneSource({ constraints: micConstraints(storedInputId()) }),
  });
  recording.on('result', result => {
    const folded = foldTokens(finalText, result.tokens);
    spendVoice(voiceTextCost(folded.finalText.slice(finalText.length)));
    finalText = folded.finalText;
    handlers.onPartial(folded.partial);
    if (folded.ended) endTurn();
  });
  // SDK는 <end> 토큰을 결과에서 걸러 내고 이 이벤트로 턴 종료를 알린다.
  recording.on('endpoint', () => {
    if (finalText.trim()) endTurn();
  });
  recording.on('connected', () => {
    meteredAt ??= Date.now();
    handlers.onConnected();
  });
  recording.on('error', error => {
    stopMeter();
    handlers.onError(errorMessage(error));
  });

  return {
    isLanguageBound: false, // 세 언어를 모두 알아듣는다.
    stop: () => {
      stopMeter();
      recording.cancel();
    },
    sendAgentText: (text, isEndOfTurn) => {
      spendVoice(voiceTextCost(text));
      recording.sendAgentText(text, { end_of_segment: isEndOfTurn });
    },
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

/** voice는 기본 목소리 이름이나 등록한 목소리 ID다. Soniox 목소리는 모든 언어를 말한다. */
/** speed는 말하기 속도(배)다. 범위는 부르는 쪽(voice.ts)이 맞춘다. */
export async function startSpeaking(
  language: Language, voice: string, speed: number, handlers: SpeakHandlers,
): Promise<Speaker> {
  const client = new SonioxClient({ api_key: () => cachedKey('tts_rt') });
  const stream = await client.realtime.tts({
    model: TTS_MODEL,
    voice,
    language,
    speed,
    audio_format: 'pcm_s16le',
    sample_rate: SAMPLE_RATE,
    return_timestamps: true,
  });
  stream.on('audio', (chunk, timestamps) => {
    spendVoice(speakingCost(chunk.byteLength / BYTES_PER_SAMPLE / SAMPLE_RATE));
    handlers.onAudio(
      chunk,
      timestamps && { characters: timestamps.characters, endTimes: timestamps.character_end_times_seconds },
    );
  });
  stream.on('audioEnd', () => handlers.onAudioEnd());
  stream.on('error', error => handlers.onError(errorMessage(error)));

  return {
    sendText: text => {
      spendVoice(voiceTextCost(text));
      stream.sendText(text);
    },
    end: () => stream.sendText('', { end: true }),
    cancel: () => stream.cancel(),
  };
}
