import { getCurrentWindow } from '@tauri-apps/api/window';
import { loadMeshAvatar } from 'mesh-avatar';
import { appendTranscript, chatCancel, chatStream, checkConfig, errorMessage, reportError } from './backend';
import { initialState, reduce, shouldInterrupt, type Event, type Language, type Message, type State } from './conversation';
import { clockTime, sessionName, spokenReply, visibleReply } from './format';
import { createPlayer, SAMPLE_RATE, type Player } from './player';
import { startListening, startSpeaking, type Listener, type Speaker, type Timestamps } from './soniox';

const element = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} 요소가 없습니다`);
  return found as T;
};

const dom = {
  canvas: element<HTMLCanvasElement>('avatar'),
  user: element<HTMLSpanElement>('subtitle-user'),
  reply: element<HTMLParagraphElement>('subtitle-assistant'),
  language: element<HTMLSelectElement>('language'),
  status: element<HTMLSpanElement>('status'),
  toggle: element<HTMLButtonElement>('toggle'),
  close: element<HTMLButtonElement>('close'),
};

const STATUS_TEXT: Record<State['phase'], string> = {
  idle: '',
  listening: '듣는 중',
  thinking: '생각 중',
  speaking: '말하는 중',
};
const NO_TIMING: Timestamps = { characters: [], endTimes: [] };
const SESSION = sessionName(new Date());

/** 마린이 답하는 한 턴 동안 살아 있는 것들. */
type Reply = {
  turn: number;
  language: Language;
  player: Player;
  speaker: Promise<Speaker>;
  timing: Timestamps;
};

type Avatar = Awaited<ReturnType<typeof loadMeshAvatar>>;

// 앱 전체에서 바뀌는 값은 여기 네 개뿐이다. 대화 상태는 reduce로만 바꾼다.
let state = initialState;
let avatar: Avatar | null = null;
let session: { listener: Listener; audio: AudioContext } | null = null;
let reply: Reply | null = null;

const lastText = (role: Message['role']): string =>
  state.history.findLast(message => message.role === role)?.text ?? '';

const render = () => {
  dom.user.textContent = state.userPartial || lastText('user');
  dom.reply.textContent = visibleReply(
    state.assistantText || lastText('assistant'),
    state.phase,
    reply?.timing ?? NO_TIMING,
    reply?.player.playedSeconds() ?? 0,
  );
  dom.status.textContent = state.error ?? STATUS_TEXT[state.phase];
  dom.status.classList.toggle('error', state.error !== null);
  dom.toggle.textContent = state.phase === 'idle' ? '대화 시작' : '대화 중지';
};

const dispatch = (event: Event) => {
  state = reduce(state, event);
  render();
};

const fail = (context: string, error: unknown) => {
  reportError(context, error);
  dispatch({ type: 'failed', message: errorMessage(error) });
};

const record = (role: Message['role'], language: Language, text: string) => {
  if (!text.trim()) return;
  appendTranscript({ session: SESSION, time: clockTime(new Date()), language, role, text })
    .catch((error: unknown) => {
      // 기록이 안 돼도 대화는 계속한다. 턴을 건드리지 않고 알리기만 한다.
      reportError('대화 기록 실패', error);
      dispatch({ type: 'notice', message: errorMessage(error) });
    });
};

/** 진행 중인 답변을 멈추고 치운다. 소리로 나간 부분을 기록하고 돌려준다. */
const dropReply = (): string => {
  if (!reply) return '';
  const current = reply;
  reply = null;
  const spoken = spokenReply(state.assistantText, current.timing, current.player.playedSeconds());
  current.player.stop();
  current.speaker.then(speaker => speaker.cancel()).catch(() => {
    // 연결에 실패한 스트림은 취소할 것이 없다. 실패 자체는 startReply가 알린다.
  });
  chatCancel().catch((error: unknown) => reportError('답변 중단 실패', error));
  session?.listener.sendAgentText('', true);
  avatar?.setVoiceLevel(0);
  avatar?.setSpeaking(false);
  record('assistant', current.language, spoken);
  return spoken;
};

const startReply = () => {
  dropReply(); // 남아 있는 답변이 있으면 겹쳐 나오지 않게 먼저 치운다.
  const turn = state.turn;
  const language = dom.language.value as Language;
  const audio = session?.audio;
  if (!audio) return;
  const isCurrent = () => reply?.turn === turn;
  const failReply = (context: string, error: unknown) => {
    if (!isCurrent()) return;
    // 소리로 나간 부분은 기록과 대화 이력에 남기고 나서 실패를 알린다.
    dispatch({ type: 'interrupted', spokenText: dropReply() });
    fail(context, error);
  };

  const player = createPlayer(audio, {
    onStarted: () => {
      avatar?.setSpeaking(true);
      dispatch({ type: 'playbackStarted', turn });
    },
    onLevel: level => {
      avatar?.setVoiceLevel(level);
      // 매 프레임 불리므로 여기서 글자도 소리에 맞춰 드러낸다.
      if (isCurrent()) render();
    },
    onEnded: () => {
      if (!isCurrent()) return;
      reply = null;
      avatar?.setSpeaking(false);
      session?.listener.sendAgentText('', true);
      record('assistant', language, state.assistantText);
      dispatch({ type: 'playbackEnded', turn });
    },
  });
  const speaker = startSpeaking(language, {
    onAudio: (pcm, timestamps) => {
      if (!isCurrent() || !reply) return;
      player.enqueue(pcm);
      if (!timestamps) return;
      reply = {
        ...reply,
        timing: {
          characters: [...reply.timing.characters, ...timestamps.characters],
          endTimes: [...reply.timing.endTimes, ...timestamps.endTimes],
        },
      };
      session?.listener.sendAgentText(timestamps.characters.join(''), false);
    },
    onAudioEnd: () => player.finish(),
    onError: message => failReply('음성 합성 실패', message),
  });
  reply = { turn, language, player, speaker, timing: NO_TIMING };
  speaker.catch((error: unknown) => failReply('음성 합성 연결 실패', error));

  // 답변 조각은 TTS 연결을 기다렸다가 순서대로 보낸다.
  const toSpeaker = (send: (speaker: Speaker) => void) => {
    speaker.then(connected => {
      if (isCurrent()) send(connected);
    }).catch(() => {
      // 연결 실패는 위의 speaker.catch가 알린다.
    });
  };
  chatStream(language, state.history, {
    onDelta: text => {
      if (!isCurrent()) return;
      dispatch({ type: 'assistantDelta', turn, text });
      toSpeaker(connected => connected.sendText(text));
    },
    onDone: () => toSpeaker(connected => connected.end()),
    onError: message => failReply('답변 생성 실패', message),
  }).catch((error: unknown) => failReply('답변 요청 실패', error));
};

const onPartial = (text: string) => {
  const event: Event = { type: 'userPartial', text };
  if (shouldInterrupt(state, event)) {
    dispatch({ type: 'interrupted', spokenText: dropReply() });
  }
  dispatch(event);
};

const onTurnEnd = (text: string) => {
  const turnBefore = state.turn;
  dispatch({ type: 'userTurnEnded', text });
  // 빈 턴은 리듀서가 무시한다. 턴이 올라갔을 때만 답변을 시작한다.
  if (state.turn === turnBefore) return;
  record('user', dom.language.value as Language, text);
  startReply();
};

const stop = () => {
  if (reply) dispatch({ type: 'interrupted', spokenText: dropReply() });
  session?.listener.stop();
  session?.audio.close().catch((error: unknown) => reportError('오디오 종료 실패', error));
  session = null;
  dispatch({ type: 'stopped' });
};

const start = async () => {
  // 사용자 클릭 안에서 만들어야 소리가 난다.
  const audio = new AudioContext({ sampleRate: SAMPLE_RATE });
  try {
    const listener = await startListening({
      onPartial,
      onTurnEnd,
      onError: message => {
        // 듣기가 끊기면 대화를 이어 갈 수 없으므로 멈추고 이유를 보여 준다.
        stop();
        fail('음성 인식 실패', message);
      },
    });
    session = { listener, audio };
    dispatch({ type: 'started' });
  } catch (error) {
    audio.close().catch(() => {
      // 시작도 못 한 오디오라 닫기 실패는 영향이 없다.
    });
    fail('대화 시작 실패', error);
  }
};

dom.toggle.addEventListener('click', () => {
  if (session) stop();
  else void start();
});
dom.close.addEventListener('click', () => {
  getCurrentWindow().close().catch((error: unknown) => reportError('창 닫기 실패', error));
});

loadMeshAvatar(dom.canvas, '/avatars/marin.mavatar')
  .then(loaded => {
    avatar = loaded;
  })
  .catch((error: unknown) => fail('아바타 로딩 실패', error));

checkConfig().catch((error: unknown) => {
  dom.toggle.disabled = true;
  fail('설정 오류', error);
});

render();
