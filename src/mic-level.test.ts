import { expect, test } from 'vitest';
import { nextMicLevel } from './mic-level';

test('커지는 소리는 바로 따라가고 1을 넘지 않는다', () => {
  expect(nextMicLevel(0, 0.05)).toBeCloseTo(0.4);
  expect(nextMicLevel(0, 1)).toBe(1);
});

test('작아지는 소리는 천천히 가라앉고 잘못된 값은 0으로 본다', () => {
  expect(nextMicLevel(1, 0)).toBeCloseTo(0.85);
  expect(nextMicLevel(0, Number.NaN)).toBe(0);
});
