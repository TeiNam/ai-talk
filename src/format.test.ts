import { expect, test } from 'vitest';
import { cleanName, clockTime, displayName, sessionName, spokenReply, visibleReply } from './format';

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

test('아바타 이름에서 괄호 설명은 뺀다', () => {
  expect(displayName('Miko (qipao)')).toBe('Miko');
  expect(displayName('marin')).toBe('marin');
  expect(displayName('(qipao)')).toBe('qipao');
});

test('이름은 글자·숫자와 몇 가지 기호만 남기고 30자로 자른다', () => {
  expect(cleanName('  미코  짱 ')).toBe('미코 짱');
  expect(cleanName('**Mi*ko**\n# x')).toBe('Miko x');
  expect(cleanName('a'.repeat(40))).toBe('a'.repeat(30));
  expect(cleanName("Anne-Marie O'Neil Jr.")).toBe("Anne-Marie O'Neil Jr.");
});

test('남는 글자가 없으면 이름이 아니다', () => {
  expect(cleanName('   ')).toBeNull();
  expect(cleanName('()[]')).toBeNull();
});

test("기록에서 사용자를 가리키는 '나'는 캐릭터 이름으로 쓸 수 없다", () => {
  expect(cleanName('나')).toBeNull();
  expect(cleanName(' 나 ')).toBeNull();
  expect(cleanName('나나')).toBe('나나');
});
