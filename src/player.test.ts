import { expect, test } from 'vitest';
import { decodePcm16, levelFromRms, spokenPrefix } from './player';

test('홀수 바이트는 다음 조각으로 넘긴다', () => {
  const a = decodePcm16(new Uint8Array([0x00, 0x40, 0x00]), null); // 0x4000 = 0.5, 1바이트 남음
  expect(Array.from(a.samples)).toEqual([0.5]);
  expect(a.carry).toEqual(new Uint8Array([0x00]));
  const b = decodePcm16(new Uint8Array([0xc0]), a.carry); // 0xc000 = -0.5
  expect(Array.from(b.samples)).toEqual([-0.5]);
  expect(b.carry).toBeNull();
});

test('음량은 0~1로 자른다', () => {
  expect(levelFromRms(0)).toBe(0);
  expect(levelFromRms(0.1)).toBeCloseTo(0.4);
  expect(levelFromRms(1)).toBe(1);
  expect(levelFromRms(NaN)).toBe(0);
});

test('재생된 시간까지의 글자만 돌려준다', () => {
  const chars = ['H', 'i', ' ', 'y', 'o'];
  const ends = [0.1, 0.2, 0.3, 0.4, 0.5];
  expect(spokenPrefix(chars, ends, 0.25)).toBe('Hi');
  expect(spokenPrefix(chars, ends, 0)).toBe('');
  expect(spokenPrefix(chars, ends, 9)).toBe('Hi yo');
});
