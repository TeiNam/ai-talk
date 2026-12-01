import { expect, test } from 'vitest';
import { initialState, MAX_HISTORY, reduce, shouldInterrupt, toLanguage, type Event } from './conversation';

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

test('대화가 꺼져 있을 때 먼저 말을 걸면 답이 끝난 뒤 다시 꺼진 상태로 돌아간다', () => {
  const nudged = reduce(initialState, { type: 'nudgeStarted' });
  expect(nudged.phase).toBe('thinking');
  expect(nudged.idleAfterReply).toBe(true);
  const spoke = reduce(reduce(nudged, { type: 'assistantDelta', turn: nudged.turn, text: 'Hi!' }), {
    type: 'playbackEnded', turn: nudged.turn,
  });
  expect(spoke.phase).toBe('idle');
  expect(spoke.idleAfterReply).toBe(false);
});

test('듣는 중에 먼저 말을 걸면 답이 끝난 뒤 다시 듣는다', () => {
  const listening = reduce(initialState, { type: 'started' });
  const nudged = reduce(listening, { type: 'nudgeStarted' });
  expect(nudged.idleAfterReply).toBe(false);
  const failed = reduce(nudged, { type: 'failed', message: 'x' });
  expect(failed.phase).toBe('listening');
});

test('사용자가 말하는 중이거나 답하는 중에는 먼저 말을 걸지 않는다', () => {
  const listening = reduce(initialState, { type: 'started' });
  const talking = reduce(listening, { type: 'userPartial', text: 'hel' });
  expect(reduce(talking, { type: 'nudgeStarted' })).toBe(talking);
  const thinking = reduce(listening, { type: 'userTurnEnded', text: 'hello' });
  expect(reduce(thinking, { type: 'nudgeStarted' })).toBe(thinking);
});

test('먼저 건 말이 끊기거나 실패하면 대화가 꺼진 상태로 돌아간다', () => {
  const nudged = reduce(initialState, { type: 'nudgeStarted' });
  expect(reduce(nudged, { type: 'interrupted', spokenText: '' }).phase).toBe('idle');
  expect(reduce(nudged, { type: 'failed', message: 'x' }).phase).toBe('idle');
});

test('저장된 연습 언어는 아는 값만 받는다', () => {
  expect(toLanguage('ja')).toBe('ja');
  expect(toLanguage('fr')).toBeNull();
  expect(toLanguage(null)).toBeNull();
});

test('새 대화는 이력과 글을 비우고 듣는 중이면 계속 듣는다', () => {
  const talked = reduce(reduce(initialState, { type: 'started' }), { type: 'userTurnEnded', text: 'Hello' });
  const fresh = reduce(talked, { type: 'newConversation' });
  expect(fresh.history).toEqual([]);
  expect(fresh.assistantText).toBe('');
  expect(fresh.phase).toBe('listening');
  expect(fresh.turn).toBeGreaterThan(talked.turn);
  expect(reduce(initialState, { type: 'newConversation' }).phase).toBe('idle');
});
