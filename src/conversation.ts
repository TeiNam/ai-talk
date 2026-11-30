export type Language = 'en' | 'ja' | 'ko';
export type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';
export type Message = { role: 'user' | 'assistant'; text: string };

export type State = {
  phase: Phase;
  /** 사용자 턴이나 끼어들기마다 올라간다. 지난 턴의 늦은 이벤트를 걸러 낸다. */
  turn: number;
  history: Message[];
  userPartial: string;
  assistantText: string;
  error: string | null;
};

export type Event =
  | { type: 'started' }
  | { type: 'stopped' }
  | { type: 'userPartial'; text: string }
  | { type: 'userTurnEnded'; text: string }
  | { type: 'assistantDelta'; turn: number; text: string }
  | { type: 'playbackStarted'; turn: number }
  | { type: 'playbackEnded'; turn: number }
  | { type: 'interrupted'; spokenText: string }
  | { type: 'failed'; message: string }
  /** 대화 흐름과 무관한 문제(기록 저장 실패 등)를 알린다. null이면 문구를 지운다. 턴은 그대로 간다. */
  | { type: 'notice'; message: string | null };

export const MAX_HISTORY = 40;

export const initialState: State = {
  phase: 'idle',
  turn: 0,
  history: [],
  userPartial: '',
  assistantText: '',
  error: null,
};

// Bedrock은 역할이 번갈아 나오고 user로 시작해야 한다.
const appendMessage = (history: Message[], message: Message): Message[] => {
  const text = message.text.trim();
  if (!text) return history;
  const last = history.at(-1);
  const merged = last?.role === message.role
    ? [...history.slice(0, -1), { role: last.role, text: `${last.text} ${text}` }]
    : [...history, { role: message.role, text }];
  const recent = merged.slice(-MAX_HISTORY);
  return recent[0]?.role === 'assistant' ? recent.slice(1) : recent;
};

export function reduce(state: State, event: Event): State {
  switch (event.type) {
    case 'started':
      return state.phase === 'idle' ? { ...state, phase: 'listening', error: null } : state;
    case 'stopped':
      return { ...state, phase: 'idle', turn: state.turn + 1, userPartial: '' };
    case 'userPartial':
      return { ...state, userPartial: event.text };
    case 'userTurnEnded':
      if (state.phase === 'idle' || !event.text.trim()) return state;
      return {
        ...state,
        phase: 'thinking',
        turn: state.turn + 1,
        history: appendMessage(state.history, { role: 'user', text: event.text }),
        userPartial: '',
        assistantText: '',
        error: null,
      };
    case 'assistantDelta':
      if (event.turn !== state.turn) return state;
      return { ...state, assistantText: state.assistantText + event.text };
    case 'playbackStarted':
      if (event.turn !== state.turn) return state;
      return { ...state, phase: 'speaking' };
    case 'playbackEnded':
      if (event.turn !== state.turn) return state;
      return {
        ...state,
        phase: 'listening',
        history: appendMessage(state.history, { role: 'assistant', text: state.assistantText }),
      };
    case 'interrupted':
      return {
        ...state,
        phase: 'listening',
        turn: state.turn + 1,
        history: appendMessage(state.history, { role: 'assistant', text: event.spokenText }),
        assistantText: event.spokenText,
      };
    case 'notice':
      return { ...state, error: event.message };
    case 'failed':
      return {
        ...state,
        phase: state.phase === 'idle' ? 'idle' : 'listening',
        turn: state.turn + 1,
        error: event.message,
      };
  }
}

export function shouldInterrupt(state: State, event: Event): boolean {
  return event.type === 'userPartial'
    && event.text.trim() !== ''
    && (state.phase === 'thinking' || state.phase === 'speaking');
}
