import { expect, test } from 'vitest';
import { foldTokens } from './soniox';

test('확정 토큰은 쌓이고 미확정 토큰은 partial에만 보인다', () => {
  const r = foldTokens('Hello', [{ text: ' wor', is_final: true }, { text: 'ld', is_final: false }]);
  expect(r).toEqual({ finalText: 'Hello wor', partial: 'Hello world', ended: false });
});

test('<end> 토큰은 턴 종료이고 텍스트에 들어가지 않는다', () => {
  const r = foldTokens('Hi', [{ text: '<end>', is_final: true }]);
  expect(r).toEqual({ finalText: 'Hi', partial: 'Hi', ended: true });
});
