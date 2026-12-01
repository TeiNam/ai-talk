import { beforeEach, expect, test } from 'vitest';
import { micConstraints, storedInputId, storeInputId } from './devices';

const memory = new Map<string, string>();
globalThis.localStorage = {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => void memory.set(key, value),
  removeItem: key => void memory.delete(key),
} as Storage;

beforeEach(() => memory.clear());

test('고른 마이크가 없으면 시스템 기본을 쓴다', () => {
  expect(micConstraints(null)).not.toHaveProperty('deviceId');
  expect(micConstraints(null).echoCancellation).toBe(true);
});

test('고른 마이크는 ideal로 줘서 빠져 있으면 기본으로 넘어간다', () => {
  expect(micConstraints('mic-1').deviceId).toEqual({ ideal: 'mic-1' });
});

test('기기 선택을 저장하고 지우면 기본으로 돌아간다', () => {
  storeInputId('mic-1');
  expect(storedInputId()).toBe('mic-1');
  storeInputId(null);
  expect(storedInputId()).toBeNull();
});
