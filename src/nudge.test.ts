import { beforeEach, expect, test } from 'vitest';
import { isNudgeDue, MAX_UNANSWERED_NUDGES, nudgeMessages, nudgeMinutesFrom, NUDGE_PROMPT, storedNudgeMinutes, storeNudgeMinutes } from './nudge';

const memory = new Map<string, string>();
globalThis.localStorage = {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => void memory.set(key, value),
  removeItem: key => void memory.delete(key),
} as Storage;

beforeEach(() => memory.clear());

test('간격을 저장하고 끄면 null이 된다', () => {
  expect(storedNudgeMinutes()).toBeNull();
  storeNudgeMinutes(90);
  expect(storedNudgeMinutes()).toBe(90);
  storeNudgeMinutes(null);
  expect(storedNudgeMinutes()).toBeNull();
  memory.set('nudgeMinutes', '0');
  expect(storedNudgeMinutes()).toBeNull();
});

test('시간·분을 분으로 합치고 범위를 지킨다', () => {
  expect(nudgeMinutesFrom(1, 30)).toBe(90);
  expect(nudgeMinutesFrom(0, 0)).toContain('1분 이상');
  expect(nudgeMinutesFrom(25, 0)).toContain('24시간');
  expect(nudgeMinutesFrom(0, 60)).toContain('59');
  expect(nudgeMinutesFrom(1.5, 0)).toContain('정수');
});

test('마지막 활동 뒤 간격이 지나야 말을 건다', () => {
  const start = 1_000_000;
  expect(isNudgeDue(start, start + 59_000, 1)).toBe(false);
  expect(isNudgeDue(start, start + 60_000, 1)).toBe(true);
  expect(isNudgeDue(start, start + 10 ** 9, null)).toBe(false);
});

test('숨은 지시는 user 차례로 붙고, 이미 user로 끝나면 합친다', () => {
  expect(nudgeMessages([])).toEqual([{ role: 'user', text: NUDGE_PROMPT }]);
  const history = [{ role: 'user' as const, text: 'Hi' }, { role: 'assistant' as const, text: 'Hello!' }];
  expect(nudgeMessages(history).at(-1)).toEqual({ role: 'user', text: NUDGE_PROMPT });
  expect(nudgeMessages(history.slice(0, 1))).toEqual([{ role: 'user', text: `Hi ${NUDGE_PROMPT}` }]);
});

test('대답이 없으면 정해진 횟수까지만 먼저 말을 건다', () => {
  const start = 1_000_000;
  const later = start + 10 ** 9;
  expect(isNudgeDue(start, later, 1, MAX_UNANSWERED_NUDGES - 1)).toBe(true);
  expect(isNudgeDue(start, later, 1, MAX_UNANSWERED_NUDGES)).toBe(false);
});
