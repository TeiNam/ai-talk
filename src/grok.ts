import { errorMessage, grokClose, grokOpen, grokSendAudio, grokSendText, reportError } from './backend';
import type { Language } from './conversation';
import { micConstraints, storedInputId } from './devices';
import { SAMPLE_RATE } from './player';
import type { Listener, ListenHandlers, Speaker, SpeakHandlers, Timestamps } from './soniox';

/** Grok STT가 받는 샘플레이트. 마이크는 기기 기본값(보통 48000)으로 그대로 보낸다. */
const STT_SAMPLE_RATES = [8000, 16000, 22050, 24000, 44100, 48000];
/** 약 85ms(48kHz 기준)마다 한 조각씩 보낸다. */
const MIC_BUFFER_SIZE = 4096;
/** 조각마다 타임스탬프가 0부터 다시 시작하는지 가늠할 때 쓰는 여유(초). */
const RESTART_TOLERANCE_SECONDS = 0.05;
const BYTES_PER_SAMPLE = 2;
const CLOSED_EVENT = 'proxy.closed';

type GrokEvent = {
  type: string;
  text?: string;
  is_final?: boolean;
  speech_final?: boolean;
  delta?: string;
  audio_timestamps?: { graph_chars: string[]; graph_times: number[][] };
  message?: string | null;
};

const parseEvent = (json: string): GrokEvent | null => {
  try {
    const value: unknown = JSON.parse(json);
    return typeof value === 'object' && value !== null && typeof (value as GrokEvent).type === 'string'
      ? (value as GrokEvent)
      : null;
  } catch {
    reportError('Grok 메시지를 읽지 못했습니다', json.slice(0, 200));
    return null;
  }
};

// ── 듣기(STT) ─────────────────────────────────────────

/** 이번 발화에서 확정된 조각들과 아직 바뀔 수 있는 조각. */
export type TranscriptState = { locked: string[]; interim: string };
export const EMPTY_TRANSCRIPT: TranscriptState = { locked: [], interim: '' };

export type FoldedTranscript = { state: TranscriptState; partial: string; turnText: string | null };

/** 일본어는 띄어 쓰지 않으므로 조각을 그냥 잇는다. */
export const joinerFor = (language: Language): string => (language === 'ja' ? '' : ' ');

/**
 * transcript.partial 하나를 합친다.
 * is_final=false는 바뀔 수 있는 조각, is_final=true는 확정 조각,
 * speech_final=true는 말이 끝났다는 뜻이고 그 text는 발화 전체다.
 */
export function foldGrokTranscript(state: TranscriptState, event: GrokEvent, joiner: string): FoldedTranscript {
  const text = (event.text ?? '').trim();
  const join = (parts: string[]) => parts.filter(Boolean).join(joiner);
  if (event.speech_final) {
    const turnText = text || join([...state.locked, state.interim]);
    return { state: EMPTY_TRANSCRIPT, partial: turnText, turnText };
  }
  if (event.is_final) {
    const locked = [...state.locked, text].filter(Boolean);
    return { state: { locked, interim: '' }, partial: join(locked), turnText: null };
  }
  return { state: { ...state, interim: text }, partial: join([...state.locked, text]), turnText: null };
}

/** 마이크의 float 샘플을 16비트 PCM(little-endian)으로 바꾼다. */
export function toPcm16(samples: Float32Array): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(samples.length * BYTES_PER_SAMPLE));
  samples.forEach((sample, index) => {
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(index * BYTES_PER_SAMPLE, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  });
  return view.buffer;
}

export async function startListening(language: Language, terms: string[], handlers: ListenHandlers): Promise<Listener> {
  const media = await navigator.mediaDevices.getUserMedia({ audio: micConstraints(storedInputId()) });
  const context = new AudioContext();
  const release = () => {
    media.getTracks().forEach(track => track.stop());
    context.close().catch(() => {
      // 이미 닫힌 오디오는 다시 닫을 것이 없다.
    });
  };
  if (!STT_SAMPLE_RATES.includes(context.sampleRate)) {
    release();
    throw new Error(`이 마이크의 샘플레이트(${context.sampleRate}Hz)는 Grok이 받지 않습니다`);
  }

  let transcript = EMPTY_TRANSCRIPT;
  let isReady = false;
  let isStopped = false;
  let hasSendFailed = false;
  const joiner = joinerFor(language);

  const onMessage = (json: string) => {
    const event = parseEvent(json);
    if (!event || isStopped) return;
    if (event.type === 'transcript.created') {
      isReady = true; // 서버가 준비되기 전에 보낸 소리는 버려진다.
      handlers.onConnected();
    } else if (event.type === 'transcript.partial') {
      const folded = foldGrokTranscript(transcript, event, joiner);
      transcript = folded.state;
      handlers.onPartial(folded.partial);
      if (folded.turnText?.trim()) handlers.onTurnEnd(folded.turnText);
    } else if (event.type === 'error' || event.type === CLOSED_EVENT) {
      isStopped = true;
      handlers.onError(event.message ?? '음성 인식 연결이 끊겼습니다');
    }
  };

  let id: number;
  try {
    id = await grokOpen({ kind: 'stt', language, sampleRate: context.sampleRate, keyterms: terms }, onMessage);
  } catch (error) {
    release();
    throw error;
  }

  // shortcut: ScriptProcessorNode는 폐기 예정이고 메인 스레드에서 돈다. 끊김이 보이면 AudioWorklet으로 옮긴다.
  const source = context.createMediaStreamSource(media);
  const processor = context.createScriptProcessor(MIC_BUFFER_SIZE, 1, 1);
  processor.onaudioprocess = event => {
    if (!isReady || isStopped) return;
    grokSendAudio(id, toPcm16(event.inputBuffer.getChannelData(0))).catch((error: unknown) => {
      if (hasSendFailed) return; // 연결이 끊기면 조각마다 실패하므로 한 번만 알린다.
      hasSendFailed = true;
      reportError('Grok에 마이크 소리를 보내지 못했습니다', error);
    });
  };
  source.connect(processor);
  processor.connect(context.destination); // 연결해 둬야 onaudioprocess가 불린다. 출력은 무음이다.

  return {
    isLanguageBound: true,
    stop: () => {
      isStopped = true;
      processor.disconnect();
      source.disconnect();
      release();
      grokClose(id).catch((error: unknown) => reportError('Grok 음성 인식 종료 실패', error));
    },
    // Grok STT에는 캐릭터가 말하는 글자를 알려 줄 방법이 없다. 반향은 마이크의 echoCancellation에 맡긴다.
    sendAgentText: () => {},
  };
}

// ── 말하기(TTS) ───────────────────────────────────────

/**
 * 조각의 글자별 [시작, 끝] 시간을 발화 시작 기준의 끝 시간으로 바꾼다.
 * shortcut: 스트리밍 타임스탬프가 발화 기준인지 조각 기준인지 문서에 없어서 둘 다 받는다.
 * 실제 응답으로 확인되면 한쪽만 남긴다.
 */
export function grokTimestamps(characters: string[], times: number[][], elapsedSeconds: number): Timestamps {
  const firstStart = times[0]?.[0] ?? 0;
  const isChunkRelative = firstStart + RESTART_TOLERANCE_SECONDS < elapsedSeconds;
  const offset = isChunkRelative ? elapsedSeconds : 0;
  return { characters, endTimes: times.map(([, end]) => (end ?? 0) + offset) };
}

const base64ToBytes = (base64: string): Uint8Array => Uint8Array.from(atob(base64), char => char.charCodeAt(0));

export async function startSpeaking(
  language: Language, voice: string, speed: number, handlers: SpeakHandlers,
): Promise<Speaker> {
  let elapsedSeconds = 0;
  let isClosed = false;
  let id: number | null = null;

  const close = () => {
    if (isClosed) return;
    isClosed = true;
    if (id !== null) grokClose(id).catch((error: unknown) => reportError('Grok 음성 합성 종료 실패', error));
  };

  const onMessage = (json: string) => {
    const event = parseEvent(json);
    if (!event || isClosed) return;
    if (event.type === 'audio.delta' && event.delta) {
      const pcm = base64ToBytes(event.delta);
      const stamps = event.audio_timestamps;
      const timestamps = stamps && grokTimestamps(stamps.graph_chars, stamps.graph_times, elapsedSeconds);
      elapsedSeconds += pcm.length / BYTES_PER_SAMPLE / SAMPLE_RATE;
      handlers.onAudio(pcm, timestamps);
    } else if (event.type === 'audio.done') {
      close();
      handlers.onAudioEnd();
    } else if (event.type === 'error' || event.type === CLOSED_EVENT) {
      close();
      handlers.onError(event.message ?? '음성 합성 연결이 끊겼습니다');
    }
  };

  id = await grokOpen({ kind: 'tts', language, sampleRate: SAMPLE_RATE, voice, speed }, onMessage);
  const opened = id;
  const send = (message: object) => {
    if (isClosed) return;
    grokSendText(opened, JSON.stringify(message)).catch((error: unknown) => {
      close();
      handlers.onError(errorMessage(error));
    });
  };

  return {
    sendText: text => send({ type: 'text.delta', delta: text }),
    end: () => send({ type: 'text.done' }),
    cancel: close,
  };
}
