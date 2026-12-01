import { MicrophoneSource, SonioxClient } from '@soniox/client';
import { errorMessage, tempKey } from './backend';
import { micConstraints, storedInputId } from './devices';
import type { Language } from './conversation';
import { SAMPLE_RATE } from './player';

const STT_MODEL = 'stt-rt-v6';
const TTS_MODEL = 'tts-rt-v2';
const END_TOKEN = '<end>';
const LANGUAGE_HINTS: Language[] = ['en', 'ja', 'ko'];

/** 연결이 끊기면 SDK가 임시 키를 새로 받아 다시 연결한다. 재시도를 다 쓰면 error 이벤트가 온다. */
export const STT_OPTIONS = {
  model: STT_MODEL,
  language_hints: LANGUAGE_HINTS,
  enable_language_identification: true,
  enable_endpoint_detection: true,
  enable_agent_text_input: true,
  auto_reconnect: true,
} as const;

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
  // 임시 키는 누르자마자 받기 시작한다. SDK는 마이크를 연 뒤에야 키를 찾으므로, 미리 받아 두면 그만큼 빨리 연결된다.
  // 다시 연결할 때는 새 키를 받는다.
  let earlyKey: Promise<string> | null = tempKey('transcribe_websocket');
  earlyKey.catch(() => {
    // 실패는 SDK가 키를 찾을 때 같은 약속에서 받아 error 이벤트로 알린다.
  });
  const client = new SonioxClient({
    api_key: () => {
      const key = earlyKey ?? tempKey('transcribe_websocket');
      earlyKey = null;
      return key;
    },
  });
  // 이번 사용자 턴에서 확정된 텍스트. 턴이 끝나면 비운다.
  let finalText = '';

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
    finalText = folded.finalText;
    handlers.onPartial(folded.partial);
    if (folded.ended) endTurn();
  });
  // SDK는 <end> 토큰을 결과에서 걸러 내고 이 이벤트로 턴 종료를 알린다.
  recording.on('endpoint', () => {
    if (finalText.trim()) endTurn();
  });
  recording.on('connected', () => handlers.onConnected());
  recording.on('error', error => handlers.onError(errorMessage(error)));

  return {
    isLanguageBound: false, // 세 언어를 모두 알아듣는다.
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

/** voice는 기본 목소리 이름이나 등록한 목소리 ID다. Soniox 목소리는 모든 언어를 말한다. */
/** speed는 말하기 속도(배)다. 범위는 부르는 쪽(voice.ts)이 맞춘다. */
export async function startSpeaking(
  language: Language, voice: string, speed: number, handlers: SpeakHandlers,
): Promise<Speaker> {
  const client = new SonioxClient({ api_key: () => tempKey('tts_rt') });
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
