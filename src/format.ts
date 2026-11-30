import type { Phase } from './conversation';
import { spokenPrefix } from './player';
import type { Timestamps } from './soniox';

const pad = (value: number): string => String(value).padStart(2, '0');

/** 대화 기록 파일 이름. Rust가 `dddd-dd-dd-dddddd` 형식을 검증한다. */
export function sessionName(now: Date): string {
  const date = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-');
  return `${date}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

export function clockTime(now: Date): string {
  return [now.getHours(), now.getMinutes(), now.getSeconds()].map(pad).join(':');
}

/**
 * 대화 상자에 보일 마린의 문장.
 * TTS 타임스탬프는 전처리된 글자 기준이라 원문과 조금 다를 수 있어, 글자 수만 맞춰 원문을 자른다.
 */
/** 끊긴 답변에서 실제로 소리로 나간 부분. 타임스탬프가 없으면 말한 것이 없다고 본다. */
export function spokenReply(assistantText: string, timing: Timestamps, playedSeconds: number): string {
  return assistantText.slice(0, spokenPrefix(timing.characters, timing.endTimes, playedSeconds).length);
}

export function visibleReply(assistantText: string, phase: Phase, timing: Timestamps, playedSeconds: number): string {
  if (phase === 'thinking') return '';
  if (phase !== 'speaking' || timing.characters.length === 0) return assistantText;
  return spokenReply(assistantText, timing, playedSeconds);
}
