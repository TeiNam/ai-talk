import type { Phase } from './conversation';
import { spokenPrefix } from './player';
import type { Timestamps } from './soniox';

const pad = (value: number): string => String(value).padStart(2, '0');

const MAX_NAME_LENGTH = 30;

/**
 * 캐릭터 이름으로 쓸 수 있게 다듬는다. 남는 글자가 없으면 null.
 * 이름은 AI 지시문과 기록 파일에 들어가므로 글자·숫자와 `. ' -`만 남긴다(Rust도 같은 규칙으로 검증한다).
 */
const USER_SPEAKER = '나';

export function cleanName(input: string): string | null {
  const kept = input.replace(/\s+/g, ' ').replace(/[^\p{L}\p{N} .'-]/gu, '').replace(/ +/g, ' ').trim();
  const name = [...kept].slice(0, MAX_NAME_LENGTH).join('').trim();
  // '나'는 대화 기록에서 사용자를 가리킨다. 캐릭터가 쓰면 누가 한 말인지 가릴 수 없다(Rust도 거절한다).
  return name === '' || name === USER_SPEAKER ? null : name;
}

/** 아바타 파일의 이름에서 "Miko (qipao)" 같은 괄호 설명을 뺀다. */
export function displayName(manifestName: string): string {
  const withoutNote = manifestName.replace(/\s*\([^)]*\)\s*$/, '');
  return cleanName(withoutNote) ?? cleanName(manifestName) ?? manifestName;
}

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
