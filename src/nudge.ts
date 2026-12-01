import { appendMessage, type Message } from './conversation';

/** 설정 창이 먼저 말 걸기 간격을 바꾸면 대화 창에 알리는 이벤트. */
export const NUDGE_CHANGED = 'nudge-changed';

export const MIN_NUDGE_MINUTES = 1;
/** 하루에 한 번보다 드물면 켜 둘 의미가 없다. */
export const MAX_NUDGE_MINUTES = 24 * 60;
const NUDGE_KEY = 'nudgeMinutes';

/**
 * 캐릭터에게만 보내는 지시. 화면·기록·대화 이력에는 남기지 않는다.
 * 답은 시스템 지시문대로 연습 언어로, 감정 태그를 붙여 나온다.
 */
export const NUDGE_PROMPT =
  '(No reply from your friend for a while. Do not mention this note. Start talking to them first: '
  + 'check in on them or bring up a light new topic in one or two short sentences.)';

/** 저장한 간격(분). 꺼져 있으면 null. 두 창이 같은 저장소를 본다. */
export function storedNudgeMinutes(): number | null {
  const minutes = Number(localStorage.getItem(NUDGE_KEY) ?? Number.NaN);
  if (!Number.isInteger(minutes) || minutes < MIN_NUDGE_MINUTES) return null;
  return Math.min(minutes, MAX_NUDGE_MINUTES);
}

/** null이면 끈다. */
export function storeNudgeMinutes(minutes: number | null): void {
  if (minutes === null) localStorage.removeItem(NUDGE_KEY);
  else localStorage.setItem(NUDGE_KEY, String(Math.round(minutes)));
}

/** 시간·분 입력을 분으로 합친다. 범위를 벗어나면 이유를 돌려준다. */
export function nudgeMinutesFrom(hours: number, minutes: number): number | string {
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || minutes < 0 || minutes > 59) {
    return '시간과 분은 0 이상의 정수로 넣으세요(분은 59까지).';
  }
  const total = hours * 60 + minutes;
  if (total < MIN_NUDGE_MINUTES) return `간격은 ${MIN_NUDGE_MINUTES}분 이상이어야 합니다.`;
  if (total > MAX_NUDGE_MINUTES) return '간격은 24시간 이하여야 합니다.';
  return total;
}

/** 대답 없이 연달아 말을 거는 최대 횟수. 자리를 비운 동안 끝없이 말을 걸며 사용료를 쓰지 않게 한다. */
export const MAX_UNANSWERED_NUDGES = 2;

/** 마지막으로 무슨 일이 있고 나서 간격이 지났는지. 대답 없이 건 횟수가 한도에 닿았으면 더 걸지 않는다. */
export function isNudgeDue(lastActivityAt: number, now: number, minutes: number | null, unanswered = 0): boolean {
  return minutes !== null && unanswered < MAX_UNANSWERED_NUDGES && now - lastActivityAt >= minutes * 60_000;
}

/** 먼저 말을 걸 때 보낼 대화 이력. 숨은 지시는 이번 요청에만 붙인다. */
export const nudgeMessages = (history: Message[]): Message[] =>
  appendMessage(history, { role: 'user', text: NUDGE_PROMPT });
