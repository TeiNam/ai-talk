import { expect, test } from 'vitest';
import { clockTime, sessionName, spokenReply, visibleReply } from './format';

test('세션 이름과 시각은 현지 시각을 0으로 채워 만든다', () => {
  const at = new Date(2026, 10, 30, 3, 4, 5);
  expect(sessionName(at)).toBe('2026-11-30-030405');
  expect(clockTime(at)).toBe('03:04:05');
});

test('말하는 중에는 소리로 나간 글자 수만큼만 보인다', () => {
  const timing = { characters: ['H', 'i', ' ', 'y', 'o'], endTimes: [0.1, 0.2, 0.3, 0.4, 0.5] };
  expect(visibleReply('Hi you there', 'speaking', timing, 0.25)).toBe('Hi');
});

test('타임스탬프가 없으면 전체를 보인다', () => {
  expect(visibleReply('Hi you', 'speaking', { characters: [], endTimes: [] }, 0.1)).toBe('Hi you');
});

test('생각하는 중에는 비우고, 말이 끝나면 전체를 보인다', () => {
  const timing = { characters: ['H'], endTimes: [0.1] };
  expect(visibleReply('Hi', 'thinking', timing, 0)).toBe('');
  expect(visibleReply('Hi', 'listening', timing, 0)).toBe('Hi');
});

test('끊긴 답변은 소리로 나간 글자 수만큼만 남긴다', () => {
  const timing = { characters: ['H', 'i', ' ', 'y', 'o'], endTimes: [0.1, 0.2, 0.3, 0.4, 0.5] };
  expect(spokenReply('Hi you there', timing, 0.25)).toBe('Hi');
});

test('타임스탬프가 오기 전에 끊기면 말한 것이 없다', () => {
  expect(spokenReply('Hi you there', { characters: [], endTimes: [] }, 0.3)).toBe('');
});
