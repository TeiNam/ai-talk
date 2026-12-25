export type Language = 'en' | 'ja' | 'ko';
export const LANGUAGES: readonly Language[] = ['en', 'ja', 'ko'];

/** 저장소 등 밖에서 온 값을 연습 언어로. 모르는 값이면 null. */
export const toLanguage = (value: string | null | undefined): Language | null =>
  LANGUAGES.find(language => language === value) ?? null;

/** 연습 언어를 두는 저장소 키. 대화 창이 바꾸고 설정 창이 읽는다. */
export const LANGUAGE_KEY = 'practiceLanguage';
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
  /** 대화를 켜지 않은 채 캐릭터가 먼저 말을 거는 중이면 true. 답이 끝나면 다시 idle로 돌아간다. */
  idleAfterReply: boolean;
};

export type Event =
  | { type: 'started' }
  | { type: 'stopped' }
  | { type: 'userPartial'; text: string }
  | { type: 'userTurnEnded'; text: string }
  /** 캐릭터가 먼저 말을 건다. 듣는 중이거나 대화가 꺼져 있을 때만 받는다. */
  | { type: 'nudgeStarted' }
  /** 새 대화. 지난 이력과 화면의 글을 비운다. 마이크 상태(듣는 중/꺼짐)는 그대로 둔다. */
  | { type: 'newConversation' }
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
  idleAfterReply: false,
};

// Bedrock은 역할이 번갈아 나오고 user로 시작해야 한다.
export const appendMessage = (history: Message[], message: Message): Message[] => {
  const text = message.text.trim();
  if (!text) return history;
  const last = history.at(-1);
  const merged = last?.role === message.role
    ? [...history.slice(0, -1), { role: last.role, text: `${last.text} ${text}` }]
    : [...history, { role: message.role, text }];
  const recent = merged.slice(-MAX_HISTORY);
  return recent[0]?.role === 'assistant' ? recent.slice(1) : recent;
};

/** 답이 끝나거나 끊긴 뒤의 단계. 먼저 말을 건 답은 원래 상태(대화 꺼짐)로 돌아간다. */
const afterReply = (state: State): Phase => (state.idleAfterReply ? 'idle' : 'listening');

/** 지금 먼저 말을 걸어도 되는지. 사용자가 말하는 중이거나 답하는 중이면 안 된다. */
export function canNudge(state: State): boolean {
  return (state.phase === 'idle' || state.phase === 'listening') && state.userPartial.trim() === '';
}

export function reduce(state: State, event: Event): State {
  switch (event.type) {
    case 'started':
      return state.phase === 'idle' ? { ...state, phase: 'listening', error: null } : state;
    case 'stopped':
      return { ...state, phase: 'idle', turn: state.turn + 1, userPartial: '', idleAfterReply: false };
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
    case 'newConversation':
      return {
        ...initialState,
        phase: state.phase === 'idle' ? 'idle' : 'listening',
        turn: state.turn + 1,
      };
    case 'nudgeStarted':
      if (!canNudge(state)) return state;
      return {
        ...state,
        phase: 'thinking',
        turn: state.turn + 1,
        assistantText: '',
        error: null,
        idleAfterReply: state.phase === 'idle',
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
        phase: afterReply(state),
        history: appendMessage(state.history, { role: 'assistant', text: state.assistantText }),
        idleAfterReply: false,
      };
    case 'interrupted':
      return {
        ...state,
        phase: afterReply(state),
        idleAfterReply: false,
        turn: state.turn + 1,
        history: appendMessage(state.history, { role: 'assistant', text: event.spokenText }),
        assistantText: event.spokenText,
      };
    case 'notice':
      return { ...state, error: event.message };
    case 'failed':
      return {
        ...state,
        phase: state.phase === 'idle' ? 'idle' : afterReply(state),
        turn: state.turn + 1,
        error: event.message,
        idleAfterReply: false,
      };
  }
}

export function shouldInterrupt(state: State, event: Event): boolean {
  return event.type === 'userPartial'
    && event.text.trim() !== ''
    && (state.phase === 'thinking' || state.phase === 'speaking');
}
