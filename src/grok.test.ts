import { expect, test } from 'vitest';
import { EMPTY_TRANSCRIPT, foldGrokTranscript, grokTimestamps, joinerFor, toPcm16 } from './grok';

const partial = (text: string, isFinal: boolean, speechFinal = false) =>
  ({ type: 'transcript.partial', text, is_final: isFinal, speech_final: speechFinal });

test('바뀔 수 있는 조각은 보이기만 하고 확정 조각은 쌓인다', () => {
  const first = foldGrokTranscript(EMPTY_TRANSCRIPT, partial('Hello', false), ' ');
  expect(first.partial).toBe('Hello');
  const locked = foldGrokTranscript(first.state, partial('Hello there', true), ' ');
  expect(locked.state).toEqual({ locked: ['Hello there'], interim: '' });
  const next = foldGrokTranscript(locked.state, partial('how are', false), ' ');
  expect(next.partial).toBe('Hello there how are');
  expect(next.turnText).toBeNull();
});

test('말이 끝나면 발화 전체로 턴을 끝내고 비운다', () => {
  const state = { locked: ['Hello there'], interim: 'how' };
  const ended = foldGrokTranscript(state, partial('Hello there, how are you?', true, true), ' ');
  expect(ended.turnText).toBe('Hello there, how are you?');
  expect(ended.state).toEqual(EMPTY_TRANSCRIPT);
  // 끝 이벤트에 글자가 없으면 모아 둔 조각을 쓴다.
  expect(foldGrokTranscript(state, partial('', true, true), ' ').turnText).toBe('Hello there how');
});

test('일본어는 조각을 띄우지 않고 잇는다', () => {
  expect(joinerFor('ja')).toBe('');
  expect(joinerFor('ko')).toBe(' ');
});

test('타임스탬프가 조각마다 0부터 시작하면 앞 조각 길이만큼 민다', () => {
  expect(grokTimestamps(['a', 'b'], [[0, 0.1], [0.1, 0.2]], 0).endTimes).toEqual([0.1, 0.2]);
  // 이미 1초가 나간 뒤인데 0초부터 시작한다 → 조각 기준
  expect(grokTimestamps(['c'], [[0, 0.1]], 1).endTimes).toEqual([1.1]);
  // 발화 기준 시간이면 그대로 둔다
  expect(grokTimestamps(['c'], [[1, 1.1]], 1).endTimes).toEqual([1.1]);
});

test('float 샘플을 16비트 PCM으로 바꾸고 범위를 자른다', () => {
  const view = new DataView(toPcm16(new Float32Array([0, 1, -1, 2])));
  expect([0, 2, 4, 6].map(offset => view.getInt16(offset, true))).toEqual([0, 32767, -32768, 32767]);
});
