import { getCurrentWindow } from '@tauri-apps/api/window';
import { loadMeshAvatar, openAvatar } from 'mesh-avatar';
import { avatarFileProblem, clearSavedAvatar, loadSavedAvatar, saveAvatar } from './avatar-store';
import { appendTranscript, chatCancel, chatStream, checkConfig, errorMessage, reportError } from './backend';
import { initialState, reduce, shouldInterrupt, type Event, type Language, type Message, type State } from './conversation';
import { cleanName, clockTime, displayName, sessionName, spokenReply, visibleReply } from './format';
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
  nameTag: element<HTMLSpanElement>('name-tag'),
  settings: element<HTMLDivElement>('settings'),
  settingsToggle: element<HTMLButtonElement>('settings-toggle'),
  characterName: element<HTMLInputElement>('character-name'),
  characterFile: element<HTMLInputElement>('character-file'),
  characterPick: element<HTMLButtonElement>('character-pick'),
  characterReset: element<HTMLButtonElement>('character-reset'),
};

const STATUS_TEXT: Record<State['phase'], string> = {
  idle: '',
  listening: '듣는 중',
  thinking: '생각 중',
  speaking: '말하는 중',
};
const NO_TIMING: Timestamps = { characters: [], endTimes: [] };
const SESSION = sessionName(new Date());
const DEFAULT_AVATAR_URL = '/avatars/marin.mavatar';
const DEFAULT_CHARACTER_NAME = '마린';
const NAME_KEY = 'characterName';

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
// 지금 캐릭터의 원래 이름과, 화면·AI·기록에 실제로 쓰는 이름(설정에서 바꿀 수 있다).
let defaultName = DEFAULT_CHARACTER_NAME;
let characterName = DEFAULT_CHARACTER_NAME;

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

/** 대화 흐름과 무관한 문제를 알린다. 진행 중인 턴은 건드리지 않는다. */
const notify = (context: string, error: unknown) => {
  reportError(context, error);
  dispatch({ type: 'notice', message: errorMessage(error) });
};

const record = (role: Message['role'], language: Language, text: string) => {
  if (!text.trim()) return;
  appendTranscript({ session: SESSION, time: clockTime(new Date()), language, role, name: characterName, text })
    .catch((error: unknown) => notify('대화 기록 실패', error));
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
  chatStream(language, characterName, state.history, {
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

/** 설정에서 정한 이름이 있으면 그것을, 없으면 캐릭터의 원래 이름을 쓴다. */
const applyName = () => {
  characterName = cleanName(localStorage.getItem(NAME_KEY) ?? '') ?? defaultName;
  dom.nameTag.textContent = characterName;
  dom.characterName.value = characterName;
};

/** 캐릭터를 바꾼다(null이면 기본 캐릭터). 쓸 수 없는 파일이면 지금 캐릭터를 둔 채로 던진다. */
const showCharacter = async (file: Blob | null) => {
  const source = file ?? DEFAULT_AVATAR_URL;
  // 지금 캐릭터를 지우기 전에 파일이 올바른지 먼저 열어 본다.
  (await openAvatar(source)).release();
  avatar?.destroy();
  avatar = null;
  const loaded = await loadMeshAvatar(dom.canvas, source);
  loaded.setSpeaking(state.phase === 'speaking');
  avatar = loaded;
  defaultName = file ? displayName(loaded.package.manifest.name) : DEFAULT_CHARACTER_NAME;
  applyName();
};

/** 바꾸는 데 성공하면 true. 실패하면 알리고, 화면이 비지 않게 기본 캐릭터를 띄운다. */
const changeCharacter = async (file: Blob | null): Promise<boolean> => {
  dom.characterPick.disabled = true;
  dom.characterReset.disabled = true;
  try {
    await showCharacter(file);
    return true;
  } catch (error) {
    notify('캐릭터 변경 실패', error);
    if (!avatar && file) await showCharacter(null).catch((fallback: unknown) => notify('기본 캐릭터 로딩 실패', fallback));
    return false;
  } finally {
    dom.characterPick.disabled = false;
    dom.characterReset.disabled = false;
  }
};

dom.settingsToggle.addEventListener('click', () => {
  dom.settings.hidden = !dom.settings.hidden;
  dom.settingsToggle.setAttribute('aria-expanded', String(!dom.settings.hidden));
});
dom.characterName.addEventListener('change', () => {
  const name = cleanName(dom.characterName.value);
  // 비우면 캐릭터의 원래 이름으로 돌아간다.
  if (name) localStorage.setItem(NAME_KEY, name);
  else localStorage.removeItem(NAME_KEY);
  applyName();
});
dom.characterPick.addEventListener('click', () => dom.characterFile.click());
dom.characterFile.addEventListener('change', async () => {
  const file = dom.characterFile.files?.[0];
  dom.characterFile.value = ''; // 같은 파일을 다시 골라도 change가 오게 한다.
  if (!file) return;
  const problem = avatarFileProblem(file);
  if (problem) {
    dispatch({ type: 'notice', message: problem });
    return;
  }
  if (await changeCharacter(file)) {
    // 새 캐릭터는 자기 이름으로 시작한다.
    localStorage.removeItem(NAME_KEY);
    applyName();
    await saveAvatar(file).catch((error: unknown) => notify('캐릭터 저장 실패', error));
  }
});
dom.characterReset.addEventListener('click', async () => {
  if (await changeCharacter(null)) {
    localStorage.removeItem(NAME_KEY);
    applyName();
    await clearSavedAvatar().catch((error: unknown) => notify('캐릭터 설정 초기화 실패', error));
  }
});

loadSavedAvatar()
  .catch((error: unknown) => {
    notify('저장된 캐릭터 읽기 실패', error);
    return null;
  })
  .then(async saved => {
    const isShown = await changeCharacter(saved);
    // 저장된 파일을 못 쓰게 됐으면 다음 실행에서 또 실패하지 않게 지운다.
    if (saved && !isShown) await clearSavedAvatar();
  })
  .catch((error: unknown) => notify('아바타 로딩 실패', error));

checkConfig().catch((error: unknown) => {
  dom.toggle.disabled = true;
  fail('설정 오류', error);
});

render();
