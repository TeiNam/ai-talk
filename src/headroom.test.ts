import { expect, test } from 'vitest';
import { firstOpaqueRow } from './headroom';

/** 가로 2, 세로 4짜리 RGBA 그림. rows[i]가 true면 그 줄에 불투명한 점이 있다. */
const image = (rows: boolean[]) =>
  Uint8ClampedArray.from(rows.flatMap(isOpaque => [0, 0, 0, 0, 0, 0, 0, isOpaque ? 255 : 0]));

test('위에서부터 처음으로 불투명한 점이 나오는 줄을 찾는다', () => {
  expect(firstOpaqueRow(image([false, false, true, true]), 2, 4)).toBe(2);
  expect(firstOpaqueRow(image([true, false, false, false]), 2, 4)).toBe(0);
});

test('전부 투명하면 그림 높이를 돌려준다', () => {
  expect(firstOpaqueRow(image([false, false, false, false]), 2, 4)).toBe(4);
});

test('거의 투명한 점(가장자리 번짐)은 세지 않는다', () => {
  const faint = Uint8ClampedArray.from([0, 0, 0, 10, 0, 0, 0, 0, 0, 0, 0, 200, 0, 0, 0, 0]);
  expect(firstOpaqueRow(faint, 2, 2)).toBe(1);
});
