import { micConstraints, storedInputId } from './devices';
import { rmsOf } from './player';

/** 마이크 RMS는 말소리에서 보통 0.02~0.12라 링이 눈에 띄게 키운다. */
// shortcut: 맥북 내장 마이크 기준 값, 외장 마이크에서 너무 작거나 크면 설정으로 뺀다.
const MIC_LEVEL_GAIN = 8;
/** 소리가 줄 때는 프레임마다 이만큼만 남겨서 링이 깜빡이지 않고 천천히 가라앉는다. */
const MIC_LEVEL_DECAY = 0.85;

export type MicMeter = { stop(): void };

/** 다음 표시값. 커질 때는 바로 따라가고, 작아질 때는 천천히 줄어든다. */
export const nextMicLevel = (previous: number, rms: number): number => {
  const level = Number.isFinite(rms) ? Math.min(1, Math.max(0, rms * MIC_LEVEL_GAIN)) : 0;
  return Math.max(level, previous * MIC_LEVEL_DECAY);
};

/**
 * 듣기 SDK가 마이크 스트림을 쥐고 있어서, 같은 기기를 따로 열어 소리 크기만 잰다.
 * audio는 사용자 클릭 안에서 만든 대화 오디오다. 그래야 멈춰 있지 않다.
 */
export async function startMicMeter(audio: AudioContext, onLevel: (level: number) => void): Promise<MicMeter> {
  const media = await navigator.mediaDevices.getUserMedia({ audio: micConstraints(storedInputId()) });
  const source = audio.createMediaStreamSource(media);
  // 목적지에 잇지 않으므로 내 목소리가 스피커로 다시 나오지 않는다.
  const analyser = audio.createAnalyser();
  source.connect(analyser);
  const buffer = new Float32Array(analyser.fftSize);
  let level = 0;
  let frame = 0;
  const measure = () => {
    analyser.getFloatTimeDomainData(buffer);
    level = nextMicLevel(level, rmsOf(buffer));
    onLevel(level);
    frame = requestAnimationFrame(measure);
  };
  frame = requestAnimationFrame(measure);
  return {
    stop() {
      cancelAnimationFrame(frame);
      source.disconnect();
      media.getTracks().forEach(track => track.stop());
      onLevel(0);
    },
  };
}
