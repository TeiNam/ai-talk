import { expect, test } from 'vitest';
import { isKeyFresh, KEY_FRESH_MS } from './soniox';

test('받은 지 얼마 안 된 임시 키만 다시 쓴다', () => {
  const fetchedAt = 1_000_000;
  expect(isKeyFresh(fetchedAt, fetchedAt)).toBe(true);
  expect(isKeyFresh(fetchedAt, fetchedAt + KEY_FRESH_MS - 1)).toBe(true);
  expect(isKeyFresh(fetchedAt, fetchedAt + KEY_FRESH_MS)).toBe(false);
});

test('키의 유효 시간(300초)보다 일찍 버린다', () => {
  expect(KEY_FRESH_MS).toBeLessThan(300_000);
});
