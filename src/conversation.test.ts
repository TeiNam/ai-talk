import { expect, test } from 'vitest';
import { initialState, MAX_HISTORY, reduce, shouldInterrupt, type Event } from './conversation';

const run = (events: Event[], from = initialState) => events.reduce(reduce, from);
const said = (text: string): Event[] => [{ type: 'started' }, { type: 'userTurnEnded', text }];

test('한 턴이 끝나면 기록에 양쪽이 남고 다시 듣는다', () => {
  const s = run([...said('hi'),
    { type: 'assistantDelta', turn: 1, text: 'Hel' }, { type: 'assistantDelta', turn: 1, text: 'lo' },
    { type: 'playbackStarted', turn: 1 }, { type: 'playbackEnded', turn: 1 }]);
  expect(s.phase).toBe('listening');
  expect(s.history).toEqual([{ role: 'user', text: 'hi' }, { role: 'assistant', text: 'Hello' }]);
});

test('빈 사용자 턴은 무시한다', () => {
  const s = run(said('   '));
  expect(s.phase).toBe('listening');
  expect(s.history).toEqual([]);
});

test('끊긴 턴의 늦은 조각은 무시한다', () => {
  const s = run([...said('hi'), { type: 'interrupted', spokenText: '' },
    { type: 'assistantDelta', turn: 1, text: 'late' }]);
  expect(s.assistantText).toBe('');
});

test('끼어들기 뒤 연속된 사용자 발화는 한 메시지로 합친다', () => {
  const s = run([...said('hi'), { type: 'interrupted', spokenText: '' },
    { type: 'userTurnEnded', text: 'wait' }]);
  expect(s.history).toEqual([{ role: 'user', text: 'hi wait' }]);
});

test('끊긴 답변은 소리로 나간 부분만 남긴다', () => {
  const s = run([...said('hi'), { type: 'assistantDelta', turn: 1, text: 'Hello there' },
    { type: 'playbackStarted', turn: 1 }, { type: 'interrupted', spokenText: 'Hello' }]);
  expect(s.history.at(-1)).toEqual({ role: 'assistant', text: 'Hello' });
});

test('기록은 MAX_HISTORY를 넘지 않고 user로 시작한다', () => {
  let s = run([{ type: 'started' }]);
  for (let i = 0; i < 30; i++) {
    s = run([{ type: 'userTurnEnded', text: `u${i}` },
      { type: 'assistantDelta', turn: s.turn + 1, text: `a${i}` },
      { type: 'playbackEnded', turn: s.turn + 1 }], s);
  }
  expect(s.history.length).toBeLessThanOrEqual(MAX_HISTORY);
  expect(s.history[0].role).toBe('user');
});

test('말하는 중·생각하는 중의 사용자 발화만 끼어들기다', () => {
  const partial: Event = { type: 'userPartial', text: 'um' };
  expect(shouldInterrupt(run(said('hi')), partial)).toBe(true);
  expect(shouldInterrupt(run([{ type: 'started' }]), partial)).toBe(false);
  expect(shouldInterrupt(run(said('hi')), { type: 'userPartial', text: ' ' })).toBe(false);
});

test('reduce는 입력 상태를 변경하지 않는다', () => {
  const before = run(said('hi'));
  const copy = structuredClone(before);
  reduce(before, { type: 'interrupted', spokenText: 'x' });
  expect(before).toEqual(copy);
});

test('알림은 오류 문구만 바꾸고 진행 중인 턴을 건드리지 않는다', () => {
  const before = run([...said('hi'), { type: 'assistantDelta', turn: 1, text: 'Hel' }, { type: 'playbackStarted', turn: 1 }]);
  const after = reduce(before, { type: 'notice', message: '기록 실패' });
  expect(after).toEqual({ ...before, error: '기록 실패' });
});

test('알림을 null로 보내면 오류 문구가 지워진다', () => {
  const withError = reduce(initialState, { type: 'notice', message: '설정 오류' });
  expect(reduce(withError, { type: 'notice', message: null }).error).toBeNull();
});
