import { expect, test } from 'vitest';
import { foldTokens, STT_OPTIONS } from './soniox';

test('확정 토큰은 쌓이고 미확정 토큰은 partial에만 보인다', () => {
  const r = foldTokens('Hello', [{ text: ' wor', is_final: true }, { text: 'ld', is_final: false }]);
  expect(r).toEqual({ finalText: 'Hello wor', partial: 'Hello world', ended: false });
});

test('<end> 토큰은 턴 종료이고 텍스트에 들어가지 않는다', () => {
  const r = foldTokens('Hi', [{ text: '<end>', is_final: true }]);
  expect(r).toEqual({ finalText: 'Hi', partial: 'Hi', ended: true });
});

test('연결이 끊기면 다시 연결하도록 설정한다', () => {
  expect(STT_OPTIONS.auto_reconnect).toBe(true);
  expect(STT_OPTIONS.enable_endpoint_detection).toBe(true);
});

test('말하다 멈칫해도 기다리게 말 끝 감지를 가장 느긋하게 둔다', () => {
  expect(STT_OPTIONS.endpoint_sensitivity).toBe(-1);
  expect(STT_OPTIONS.max_endpoint_delay_ms).toBe(3000);
});
