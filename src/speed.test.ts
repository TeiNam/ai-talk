import { beforeEach, expect, test } from 'vitest';
import { DEFAULT_SPEED, storedSpeed, storeSpeed } from './speed';

const memory = new Map<string, string>();
globalThis.localStorage = {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => void memory.set(key, value),
} as Storage;

beforeEach(() => memory.clear());

test('기본 속도는 1.0이고 저장한 값을 기억한다', () => {
  expect(storedSpeed()).toBe(DEFAULT_SPEED);
  storeSpeed(1.234);
  expect(storedSpeed()).toBe(1.23);
  memory.set('speechSpeed', 'fast');
  expect(storedSpeed()).toBe(DEFAULT_SPEED);
});

test('0.7~1.3 범위를 벗어나면 끝값으로 자른다', () => {
  storeSpeed(0.5);
  expect(storedSpeed()).toBe(0.7);
  storeSpeed(1.5);
  expect(storedSpeed()).toBe(1.3);
});
