import { expect, test } from 'vitest';
import { avatarFileProblem, MAX_AVATAR_BYTES } from './avatar-store';

test('mavatar 파일은 문제없다', () => {
  expect(avatarFileProblem({ name: 'miko.mavatar', size: 3_000_000 })).toBeNull();
  expect(avatarFileProblem({ name: 'MIKO.MAVATAR', size: 1 })).toBeNull();
});

test('다른 확장자는 거절한다', () => {
  expect(avatarFileProblem({ name: 'miko.png', size: 100 })).toBe('.mavatar 파일만 쓸 수 있습니다.');
});

test('빈 파일과 너무 큰 파일은 거절한다', () => {
  expect(avatarFileProblem({ name: 'a.mavatar', size: 0 })).toBe('빈 파일입니다.');
  expect(avatarFileProblem({ name: 'a.mavatar', size: MAX_AVATAR_BYTES + 1 })).toBe('파일이 너무 큽니다(최대 128MB).');
});
