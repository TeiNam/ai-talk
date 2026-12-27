export const SAMPLE_RATE = 24000;
/** 말소리 RMS는 보통 0.05~0.25라서 입이 충분히 열리도록 키운다. */
export const LEVEL_GAIN = 4;

export const BYTES_PER_SAMPLE = 2;
const INT16_SCALE = 0x8000;
/** 첫 조각을 예약할 때 두는 여유. 너무 작으면 첫 소리가 잘린다. */
const START_LEAD_SECONDS = 0.05;

export type DecodedPcm = { samples: Float32Array; carry: Uint8Array | null };

/** s16le 조각을 -1~1 샘플로 바꾼다. 샘플 중간에서 잘린 바이트는 carry로 넘긴다. */
export function decodePcm16(chunk: Uint8Array, carry: Uint8Array | null): DecodedPcm {
  const bytes = carry ? new Uint8Array([...carry, ...chunk]) : chunk;
  const sampleCount = Math.floor(bytes.length / BYTES_PER_SAMPLE);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const samples = Float32Array.from(
    { length: sampleCount },
    (_, index) => view.getInt16(index * BYTES_PER_SAMPLE, true) / INT16_SCALE,
  );
  const rest = bytes.slice(sampleCount * BYTES_PER_SAMPLE);
  return { samples, carry: rest.length > 0 ? rest : null };
}

export function levelFromRms(rms: number): number {
  if (!Number.isFinite(rms)) return 0;
  return Math.min(1, Math.max(0, rms * LEVEL_GAIN));
}

/** 끝 시각이 재생 위치를 넘지 않은 글자까지만 이어 붙인다. */
export function spokenPrefix(characters: string[], endTimes: number[], playedSeconds: number): string {
  const firstUnspoken = endTimes.findIndex(end => end > playedSeconds);
  return characters.slice(0, firstUnspoken === -1 ? characters.length : firstUnspoken).join('');
}

export type PlayerHandlers = {
  /** samples는 방금 잰 소리다. 재생이 끝나 0을 알릴 때는 없다. */
  onLevel(level: number, samples?: Float32Array): void;
  onStarted(): void;
  onEnded(): void;
};

export type Player = {
  /** 첫 호출에서 onStarted를 부른다. */
  enqueue(pcm: Uint8Array): void;
  /** 더 올 오디오가 없다. 예약된 소리가 끝나면 onEnded를 부른다. */
  finish(): void;
  /** 즉시 멈춘다. onEnded를 부르지 않는다. */
  stop(): void;
  playedSeconds(): number;
};

export const rmsOf = (samples: Float32Array): number =>
  Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);

/** 한 턴의 음성을 재생한다. 턴마다 새로 만든다. */
export function createPlayer(ctx: AudioContext, handlers: PlayerHandlers): Player {
  const analyser = ctx.createAnalyser();
  analyser.connect(ctx.destination);
  const levelBuffer = new Float32Array(analyser.fftSize);

  // 재생 진행 상황. 이 클로저 안에서만 바뀐다.
  let carry: Uint8Array | null = null;
  let sources: AudioBufferSourceNode[] = [];
  let startTime: number | null = null;
  let nextTime = 0;
  let scheduledSeconds = 0;
  let gapSeconds = 0;
  let isFinished = false;
  let isClosed = false;
  let frame = 0;

  const close = (notifyEnded: boolean) => {
    if (isClosed) return;
    isClosed = true;
    cancelAnimationFrame(frame);
    sources.forEach(source => {
      source.onended = null;
      source.stop();
    });
    sources = [];
    analyser.disconnect();
    handlers.onLevel(0);
    if (notifyEnded) handlers.onEnded();
  };

  const measure = () => {
    analyser.getFloatTimeDomainData(levelBuffer);
    handlers.onLevel(levelFromRms(rmsOf(levelBuffer)), levelBuffer);
    frame = requestAnimationFrame(measure);
  };

  const closeIfDrained = () => {
    if (isFinished && sources.length === 0) close(true);
  };

  return {
    enqueue(pcm) {
      if (isClosed) return;
      const decoded = decodePcm16(pcm, carry);
      carry = decoded.carry;
      if (decoded.samples.length === 0) return;

      const buffer = ctx.createBuffer(1, decoded.samples.length, SAMPLE_RATE);
      buffer.getChannelData(0).set(decoded.samples);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(analyser);

      if (startTime === null) {
        startTime = ctx.currentTime + START_LEAD_SECONDS;
        nextTime = startTime;
        handlers.onStarted();
        frame = requestAnimationFrame(measure);
      } else if (nextTime < ctx.currentTime) {
        // 오디오가 늦게 도착해 끊겼다. 끊긴 시간은 재생 위치에서 뺀다.
        gapSeconds += ctx.currentTime - nextTime;
        nextTime = ctx.currentTime;
      }
      source.onended = () => {
        sources = sources.filter(other => other !== source);
        closeIfDrained();
      };
      source.start(nextTime);
      sources = [...sources, source];
      nextTime += buffer.duration;
      scheduledSeconds += buffer.duration;
    },
    finish() {
      isFinished = true;
      closeIfDrained();
    },
    stop() {
      close(false);
    },
    playedSeconds() {
      if (startTime === null) return 0;
      return Math.min(scheduledSeconds, Math.max(0, ctx.currentTime - startTime - gapSeconds));
    },
  };
}
