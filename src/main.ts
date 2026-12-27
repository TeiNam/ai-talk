import { getCurrentWindow, LogicalPosition, LogicalSize } from '@tauri-apps/api/window';
import { createVowelDetector, loadMeshAvatar, openAvatar } from 'mesh-avatar';
import { listen } from '@tauri-apps/api/event';
import { loadSavedAvatar, selectCharacter } from './avatar-store';
import {
  CHARACTER_CHANGED, DEFAULT_CHARACTER_NAME, defaultCharacter, NAME_CHANGED, SETTINGS_CHANGED, storedName,
} from './character';
import {
  appendTranscript, chatCancel, chatStream, checkConfig, errorMessage, reportError, showSettings, toggleHistory,
} from './backend';
import { CONVERSATIONS_CHANGED, CURRENT_SESSION_KEY } from './history-events';
import {
  canNudge, initialState, reduce, shouldInterrupt, LANGUAGE_KEY, toLanguage, type Event, type Language, type Message, type State,
} from './conversation';
import { emit } from '@tauri-apps/api/event';
import {
  applyLayout, applyTheme, DIALOGUE_LAYOUT_CHANGED, DIALOGUE_THEME_CHANGED, draggedLayout, storedLayout, storedTheme,
  storeLayout, windowWidthFor, type DialogueLayout,
} from './appearance';
import { DEVICES_CHANGED, micConstraints, routeOutput, storedInputId } from './devices';
import {
  ASSIST_CHANGED, collectAssist, isHintsOn, isQuestion, isTranslateOn, parseHints, storeTranslate, translateTarget,
  type Hint,
} from './assist';
import { splitEmotion } from './emotion';
import { headroomOf } from './headroom';
import { FURIGANA_CHANGED, isFuriganaOn, renderRuby, rubySegments, visibleSegments } from './furigana';
import { clockTime, displayName, sessionName, spokenReply, visibleReply } from './format';
import { storedUserName } from './user-name';
import { isNudgeDue, NUDGE_CHANGED, nudgeMessages, storedNudgeMinutes } from './nudge';
import { createPlayer, SAMPLE_RATE, type Player, type PlayerHandlers } from './player';
import { startMicMeter, type MicMeter } from './mic-level';
import type { Listener, Speaker, SpeakHandlers, Timestamps } from './soniox';
import { COST_CHANGED, costText, isCostOn, resetCost, watchCost } from './cost';
import { startListening, startSpeaking, warmVoice } from './voice';

const element = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} 요소가 없습니다`);
  return found as T;
};

const dom = {
  canvas: element<HTMLCanvasElement>('avatar'),
  user: element<HTMLSpanElement>('subtitle-user'),
  reply: element<HTMLParagraphElement>('subtitle-assistant'),
  language: element<HTMLButtonElement>('language'),
  languageMenu: element<HTMLDivElement>('language-menu'),
  status: element<HTMLSpanElement>('status'),
  toggle: element<HTMLButtonElement>('toggle'),
  close: element<HTMLButtonElement>('close'),
  pin: element<HTMLButtonElement>('pin'),
  settings: element<HTMLButtonElement>('settings'),
  nameTag: element<HTMLSpanElement>('name-tag'),
  history: element<HTMLButtonElement>('history'),
  newConversation: element<HTMLButtonElement>('new-conversation'),
  resizeGrip: element<HTMLButtonElement>('resize-grip'),
  translation: element<HTMLParagraphElement>('translation'),
  translate: element<HTMLButtonElement>('translate'),
  cost: element<HTMLParagraphElement>('cost'),
  hints: element<HTMLElement>('hints'),
  hintsList: element<HTMLUListElement>('hints-list'),
  hintsClose: element<HTMLButtonElement>('hints-close'),
};

const STATUS_TEXT: Record<State['phase'], string> = {
  idle: '',
  listening: '듣는 중',
  thinking: '생각 중',
  speaking: '말하는 중',
};
const NO_TIMING: Timestamps = { characters: [], endTimes: [] };
/** 대화 기록 파일 이름. 새 대화를 시작하면 바뀌고, 지난 대화는 대화 목록에 남는다. */
let transcriptSession = sessionName(new Date());
localStorage.setItem(CURRENT_SESSION_KEY, transcriptSession);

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
let session: { listener: Listener; audio: AudioContext; meter: MicMeter | null } | null = null;
let reply: Reply | null = null;
// 지금 캐릭터의 원래 이름과, 화면·AI·기록에 실제로 쓰는 이름(설정에서 바꿀 수 있다).
let defaultName = DEFAULT_CHARACTER_NAME;
let characterName = DEFAULT_CHARACTER_NAME;
/** 연습 언어. 지구본 버튼으로 바꾸고, 다음에 켜면 마지막으로 고른 언어로 시작한다(처음이면 영어). */
let language: Language = toLanguage(localStorage.getItem(LANGUAGE_KEY)) ?? 'en';
// 설정이 덜 돼서 대화를 시작할 수 없는 이유. 준비됐으면 null.
let configProblem: string | null = null;

const lastText = (role: Message['role']): string =>
  state.history.findLast(message => message.role === role)?.text ?? '';

/** 맨 아래로 보고 있다고 칠 여유(px). 글자 한 줄보다 작게 둔다. */
const SCROLL_SLACK_PX = 8;

/**
 * 대사를 바꾸고, 넘치면 맨 아래 줄이 보이게 따라 내린다.
 * 사용자가 위로 올려 읽는 중이면 따라가지 않는다(맨 아래로 다시 내리면 다시 따라간다).
 */
const showReply = (full: string, count: number) => {
  const box = dom.reply;
  const isFollowing = box.scrollHeight - box.scrollTop - box.clientHeight <= SCROLL_SLACK_PX;
  drawText(box, full, count);
  if (isFollowing) box.scrollTop = box.scrollHeight;
};

/** 일본어로 연습 중이고 설정에서 켰으면 한자에 읽기를 붙인다. */
const isRubyShown = () => language === 'ja' && isFuriganaOn();

/**
 * 글을 그린다. 읽기를 붙일 때는 full 전체로 읽기를 구하고 앞에서 count 글자만 보인다.
 * 읽기가 아직 안 왔으면 일단 글자만 보이고, 오면 다시 그린다.
 */
const drawText = (element: HTMLElement, full: string, count: number) => {
  const segments = isRubyShown() ? rubySegments(full, render) : null;
  const key = `${segments ? 'ruby' : 'plain'}|${count}|${full}`;
  if (element.dataset.shown === key) return;
  element.dataset.shown = key;
  if (segments) renderRuby(element, visibleSegments(segments, count));
  else element.textContent = full.slice(0, count);
};

// 뜻 번역: 원문(캐릭터 대사)과 지금까지 받은 번역. 원문이 지금 보이는 대사일 때만 보인다.
let translation: { source: string; text: string } | null = null;
/** 번역 언어가 연습 언어와 같으면 옮길 것이 없다. */
const isTranslating = () => isTranslateOn() && translateTarget() !== language;

const render = () => {
  const userText = state.userPartial || lastText('user');
  drawText(dom.user, userText, userText.length);
  const replyText = state.assistantText || lastText('assistant');
  showReply(replyText, visibleReply(replyText, state.phase, reply?.timing ?? NO_TIMING, reply?.player.playedSeconds() ?? 0).length);
  const translated = translation?.source === replyText ? translation.text : '';
  if (dom.translation.textContent !== translated) dom.translation.textContent = translated;
  const isWaitingForServer = isConnecting && state.phase === 'listening';
  dom.status.textContent = state.error ?? (isWaitingForServer ? '연결 중…' : STATUS_TEXT[state.phase]);
  dom.status.classList.toggle('error', state.error !== null);
  const isTalking = state.phase !== 'idle';
  const toggleLabel = isTalking ? '대화 중지' : '대화 시작';
  dom.toggle.setAttribute('aria-pressed', String(isTalking));
  dom.toggle.setAttribute('aria-label', toggleLabel);
  dom.toggle.title = toggleLabel;
  // 설정에 문제가 있으면 시작만 막는다. 진행 중인 대화는 언제든 멈출 수 있어야 한다.
  dom.toggle.disabled = !session && configProblem !== null;
};

// 힌트 말풍선을 위해 창 위쪽에 낸 자리(px). 0이면 말풍선이 없다.
let topInset = 0;
const setTopInset = (pixels: number) => {
  if (pixels === topInset) return;
  topInset = pixels;
  document.documentElement.style.setProperty('--top-inset', `${pixels}px`);
  return fitWindow(true).catch((error: unknown) => notify('대화 창 크기를 바꾸지 못했습니다', error));
};

// 마지막으로 대화에 무슨 일이 있었던 시각. 먼저 말 걸기 간격을 여기서부터 잰다.
let lastActivityAt = Date.now();
// 사용자의 대답 없이 연달아 먼저 말을 건 횟수. 사용자가 말하거나 대화를 새로 시작하면 0으로 돌아간다.
let unansweredNudges = 0;

const dispatch = (event: Event) => {
  state = reduce(state, event);
  if (event.type !== 'notice') lastActivityAt = Date.now();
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
  appendTranscript({ session: transcriptSession, time: clockTime(new Date()), language, role, name: characterName, text })
    .then(() => emit(CONVERSATIONS_CHANGED).catch((error: unknown) => reportError('대화 목록 알림 실패', error)))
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
  // 말을 시작하기 전에 끊긴 답변은 런타임이 표정을 되돌리지 않으므로 직접 돌린다.
  avatar?.setEmotion('neutral', { playMotion: false });
  record('assistant', current.language, spoken);
  return spoken;
};

/** 캐릭터 대사를 번역 언어로 옮긴다. 같은 대사는 한 번만 옮긴다. */
const translateReply = (source: string) => {
  if (!isTranslating() || !source.trim() || translation?.source === source) return;
  translation = { source, text: '' };
  const target = translateTarget();
  const update = (text: string) => {
    if (translation?.source !== source) return; // 그사이 다음 대사로 넘어갔다.
    translation = { source, text: text.trim() };
    render();
  };
  collectAssist('translate', language, target, source, {
    onText: update,
    onDone: update,
    onError: message => reportError('번역 실패', message),
  });
};

// ── 힌트 ── 캐릭터가 물은 뒤 이만큼 대답이 없으면 대답 예시를 캐릭터 위 말풍선으로 띄운다.
const HINT_DELAY_MS = 10_000;
/** 기다린 끝에 사용자가 말하는 중이면 이만큼 뒤에 다시 본다. */
const HINT_RETRY_MS = 2_000;
/** 말풍선 아래 자리를 낼 때 더하는 값(px). 말풍선이 창 위에서 6px 내려와 있어, 머리끝과의 틈은 이보다 6px 작다. */
const HINT_GAP_PX = 13;
const HINT_TONES: Record<Hint['tone'], string> = { positive: '긍정', negative: '부정', neutral: '중립' };
let hintTimer: ReturnType<typeof setTimeout> | null = null;
let hintTurn: number | null = null;

/** 말풍선을 완전히 치우고 위쪽에 냈던 자리를 돌려준다. */
const removeHints = () => {
  dom.hints.classList.remove('shown', 'leaving');
  dom.hints.hidden = true;
  setTopInset(0);
};
// 사라지는 움직임이 끝나야 자리를 거둔다. 창이 먼저 줄면 말풍선이 잘려 보인다.
dom.hints.addEventListener('animationend', (event) => {
  if (event.animationName === 'hints-out' || event.animationName === 'hints-fade-out') removeHints();
});

/** 아직 안 뜬 힌트를 취소한다. 떠 있는 말풍선은 그대로 둔다. */
const cancelPendingHints = () => {
  if (hintTimer) clearTimeout(hintTimer);
  hintTimer = null;
  hintTurn = null;
};

const hideHints = () => {
  cancelPendingHints();
  if (dom.hints.hidden) return;
  if (!dom.hints.classList.contains('shown')) {
    removeHints();
    return;
  }
  dom.hints.classList.replace('shown', 'leaving');
};

/**
 * 말풍선이 캐릭터를 가리지 않게 그 높이만큼 창 위쪽에 자리를 낸다.
 * 캐릭터 그림의 머리 위 빈 자리만큼은 말풍선이 그림 위로 내려와도 되므로, 머리 바로 위에 붙는다.
 */
const fitHints = () =>
  setTopInset(dom.hints.hidden ? 0 : Math.max(0, dom.hints.offsetHeight + HINT_GAP_PX - headroomOf(dom.canvas)));

const showHints = (hints: Hint[]) => {
  dom.hintsList.replaceChildren(...hints.map(({ tone, reply: text, meaning }) => {
    const item = document.createElement('li');
    const label = Object.assign(document.createElement('span'), { className: `tone ${tone}`, textContent: HINT_TONES[tone] });
    const line = Object.assign(document.createElement('span'), { className: 'reply-text' });
    // 일본어 대답에는 대사와 같이 읽기를 붙인다. 읽기가 아직 안 왔으면 글자만 먼저 보이고, 오면 다시 그린다.
    const draw = () => {
      const segments = isRubyShown() ? rubySegments(text, draw) : null;
      if (segments) renderRuby(line, segments);
      else line.textContent = text;
      fitHints(); // 읽기가 붙으면 줄이 높아진다.
    };
    draw();
    const gloss = Object.assign(document.createElement('span'), { className: 'meaning', textContent: meaning });
    item.append(label, line, gloss);
    return item;
  }));
  if (hints.length === 0) {
    removeHints();
    return;
  }
  // 창이 위로 다 늘어난 다음에 나타나야 말풍선이 들썩이지 않는다. 그동안은 투명하게 자리만 잰다.
  dom.hints.classList.remove('shown', 'leaving');
  dom.hints.hidden = false;
  // 자리 크기가 그대로면 setTopInset은 아무것도 돌려주지 않으므로 Promise로 감싼다.
  void Promise.resolve(fitHints()).then(() => {
    if (!dom.hints.hidden) dom.hints.classList.add('shown');
  });
};

/** 대화 중이고 캐릭터가 질문으로 끝냈으면, 한동안 대답이 없을 때 힌트를 만든다. */
const scheduleHints = () => {
  hideHints();
  const question = lastText('assistant');
  if (!isHintsOn() || !session || !isQuestion(question)) return;
  const turn = state.turn;
  const isSameTurn = () => session !== null && state.turn === turn && state.phase === 'listening';
  const check = () => {
    hintTimer = null;
    if (!isSameTurn()) return;
    // 잡음이 잠깐 글자로 잡혔다고 힌트를 포기하지 않는다. 말하는 중이면 조금 뒤에 다시 본다.
    if (state.userPartial.trim()) {
      hintTimer = setTimeout(check, HINT_RETRY_MS);
      return;
    }
    hintTurn = turn;
    collectAssist('hints', language, translateTarget(), question, {
      onText: () => {},
      onDone: text => {
        if (hintTurn === turn && isSameTurn()) showHints(parseHints(text));
      },
      onError: message => reportError('힌트 만들기 실패', message),
    });
  };
  hintTimer = setTimeout(check, HINT_DELAY_MS);
};
dom.hintsClose.addEventListener('click', hideHints);

/** 소리를 낼 수 없을 때 쓰는 재생기와 TTS. 글자만 보이고 답이 끝나면 바로 끝난다. */
const silentPlayer = (handlers: PlayerHandlers): Player => ({
  enqueue: () => {},
  // 시작과 끝을 함께 알린다. 그래야 표정이 말이 끝난 것으로 보고 평소 얼굴로 돌아간다.
  finish: () => {
    handlers.onStarted();
    handlers.onEnded();
  },
  stop: () => {},
  playedSeconds: () => 0,
});
const silentSpeaker = (handlers: SpeakHandlers): Promise<Speaker> =>
  Promise.resolve({ sendText: () => {}, end: () => handlers.onAudioEnd(), cancel: () => {} });

/** messages로 답을 받아 말한다. audio가 null이면 소리 없이 글자로만 답한다. */
const startReply = (messages: Message[], audio: AudioContext | null) => {
  dropReply(); // 남아 있는 답변이 있으면 겹쳐 나오지 않게 먼저 치운다.
  // 떠 있는 힌트는 캐릭터가 말을 시작할 때 치운다. 말하다 멈칫한 것이면 이어 말할 때도 볼 수 있어야 한다.
  cancelPendingHints();
  const turn = state.turn;
  // 답하는 도중 연습 언어를 바꿔도 이 답변은 시작할 때의 언어로 말하고 기록한다.
  const replyLanguage = language;
  const isCurrent = () => reply?.turn === turn;
  const failReply = (context: string, error: unknown) => {
    if (!isCurrent()) return;
    // 소리로 나간 부분은 기록과 대화 이력에 남기고 나서 실패를 알린다.
    dispatch({ type: 'interrupted', spokenText: dropReply() });
    fail(context, error);
  };

  const vowelDetector = createVowelDetector();
  const playerHandlers: PlayerHandlers = {
    onStarted: () => {
      hideHints();
      avatar?.setSpeaking(true);
      dispatch({ type: 'playbackStarted', turn });
    },
    onLevel: (level, samples) => {
      avatar?.setVoiceLevel(level);
      if (audio && samples) {
        const { vowel, confidence } = vowelDetector.analyze(samples, audio.sampleRate);
        // 모음을 못 찾은 프레임은 넘긴다. null을 주면 잡아 둔 입 모양이 풀린다.
        if (vowel) avatar?.setVoiceVowel(vowel, confidence);
      } else {
        avatar?.setVoiceVowel(null);
      }
      // 매 프레임 불리므로 여기서 글자도 소리에 맞춰 드러낸다.
      if (isCurrent()) render();
    },
    onEnded: () => {
      if (!isCurrent()) return;
      reply = null;
      avatar?.setSpeaking(false);
      session?.listener.sendAgentText('', true);
      record('assistant', replyLanguage, state.assistantText);
      dispatch({ type: 'playbackEnded', turn });
      scheduleHints();
    },
  };
  const player = audio ? createPlayer(audio, playerHandlers) : silentPlayer(playerHandlers);
  const speakHandlers: SpeakHandlers = {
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
  };
  const speaker = audio ? startSpeaking(replyLanguage, speakHandlers) : silentSpeaker(speakHandlers);
  reply = { turn, language: replyLanguage, player, speaker, timing: NO_TIMING };
  speaker.catch((error: unknown) => failReply('음성 합성 연결 실패', error));

  // 답변 조각은 TTS 연결을 기다렸다가 순서대로 보낸다.
  const toSpeaker = (send: (speaker: Speaker) => void) => {
    speaker.then(connected => {
      if (isCurrent()) send(connected);
    }).catch(() => {
      // 연결 실패는 위의 speaker.catch가 알린다.
    });
  };
  const sendDelta = (text: string) => {
    if (!text) return;
    dispatch({ type: 'assistantDelta', turn, text });
    toSpeaker(connected => connected.sendText(text));
  };
  // 답변 앞의 감정 태그([happy] 등)는 표정으로 바꾸고 자막·TTS에는 넣지 않는다. null이면 태그 판단이 끝났다.
  let head: string | null = '';
  chatStream(replyLanguage, characterName, storedUserName(replyLanguage), messages, {
    onDelta: text => {
      if (!isCurrent()) return;
      if (head === null) {
        sendDelta(text);
        return;
      }
      const split = splitEmotion(head + text);
      if (!split.isDone) {
        head += text;
        return;
      }
      head = null;
      // 표정은 말하는 동안 유지되고, 말이 끝나면 런타임이 잠시 뒤 평소 얼굴로 돌린다.
      if (split.emotion) avatar?.setEmotion(split.emotion);
      sendDelta(split.text);
    },
    onDone: () => {
      if (!isCurrent()) return;
      if (head) sendDelta(head); // 태그인지 가리기 전에 끝난 짧은 답변
      head = null;
      toSpeaker(connected => connected.end());
      translateReply(state.assistantText);
    },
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
  unansweredNudges = 0;
  record('user', language, text);
  startReply(state.history, session?.audio ?? null);
};

/** 설정에서 고른 스피커로 보낸다. 실패하면 시스템 기본 스피커로 계속 말한다. */
const useOutput = (audio: AudioContext) => {
  routeOutput(audio).catch((error: unknown) => notify('고른 스피커로 바꾸지 못했습니다', error));
};

// ── 먼저 말 걸기 ── 설정한 간격 동안 아무 일이 없으면 캐릭터가 먼저 말을 건다.
const NUDGE_CHECK_MS = 15_000;
const AUDIO_RESUME_TIMEOUT_MS = 500;
// 대화를 켜지 않았을 때 쓰는 오디오. 웹뷰가 클릭 없는 재생을 막으면 글자로만 말을 건다.
let idleAudio: AudioContext | null = null;

const audioForNudge = async (): Promise<AudioContext | null> => {
  if (session) return session.audio;
  if (!idleAudio) {
    idleAudio = new AudioContext({ sampleRate: SAMPLE_RATE });
    useOutput(idleAudio);
  }
  if (idleAudio.state !== 'running') {
    const waited = new Promise(resolve => setTimeout(resolve, AUDIO_RESUME_TIMEOUT_MS));
    await Promise.race([idleAudio.resume().catch(() => {}), waited]);
  }
  return idleAudio.state === 'running' ? idleAudio : null;
};

const nudge = async () => {
  if (reply || configProblem !== null || !canNudge(state)) return;
  // 창을 숨겨 둔 동안에는 먼저 말을 걸지 않는다.
  if (!(await getCurrentWindow().isVisible())) return;
  const audio = await audioForNudge();
  // 오디오를 기다리는 사이 사용자가 말하기 시작했으면 건너뛴다.
  if (reply || !canNudge(state)) return;
  dispatch({ type: 'nudgeStarted' });
  unansweredNudges += 1;
  startReply(nudgeMessages(state.history), audio);
};

setInterval(() => {
  if (isNudgeDue(lastActivityAt, Date.now(), storedNudgeMinutes(), unansweredNudges)) {
    nudge().catch((error: unknown) => fail('먼저 말 걸기 실패', error));
  }
}, NUDGE_CHECK_MS);

// 인식 서버에 연결되기 전이면 true. 이때는 "듣는 중" 대신 "연결 중"으로 보인다.
let isConnecting = false;

// 시작은 한 번에 하나만 한다. 번호가 달라졌으면 그 시작은 취소된 것이다(중지, 창 닫기).
let isStarting = false;
let startRequest = 0;
const cancelStart = () => {
  startRequest += 1;
};

const stop = () => {
  cancelStart();
  isConnecting = false;
  hideHints();
  if (reply) dispatch({ type: 'interrupted', spokenText: dropReply() });
  session?.meter?.stop();
  session?.listener.stop();
  session?.audio.close().catch((error: unknown) => reportError('오디오 종료 실패', error));
  session = null;
  dispatch({ type: 'stopped' });
};

/** 대화에 쓰지 않게 된 오디오를 닫는다. 시작도 못 한 오디오라 닫기 실패는 영향이 없다. */
/** 내 목소리 크기(0~1)를 마이크 버튼 둘레 링에 넣는다. */
const showMicLevel = (level: number) => dom.toggle.style.setProperty('--mic-level', level.toFixed(3));

const closeUnused = (audio: AudioContext) => {
  audio.close().catch(() => {});
};

const start = async () => {
  // 시작하는 중에 또 누르면 듣기 연결이 둘 생기고 먼저 만든 쪽은 멈출 수 없게 된다.
  if (isStarting) return;
  isStarting = true;
  startRequest += 1;
  const request = startRequest;
  unansweredNudges = 0;
  // 먼저 말을 거는 중이었으면 끊고 듣기로 넘어간다.
  if (reply) dispatch({ type: 'interrupted', spokenText: dropReply() });
  // 사용자 클릭 안에서 만들어야 소리가 난다.
  const audio = new AudioContext({ sampleRate: SAMPLE_RATE });
  useOutput(audio);
  try {
    isConnecting = true;
    const listener = await startListening(language, characterName, {
      onConnected: () => {
        isConnecting = false;
        render();
      },
      onPartial,
      onTurnEnd,
      onError: message => {
        // 듣기가 끊기면 대화를 이어 갈 수 없으므로 멈추고 이유를 보여 준다.
        stop();
        fail('음성 인식 실패', message);
      },
    });
    // 음량 링은 덤이라, 못 열어도 대화는 그대로 한다.
    const meter = await startMicMeter(audio, showMicLevel).catch((error: unknown) => {
      reportError('마이크 음량 표시 실패', error);
      return null;
    });
    if (request !== startRequest) {
      // 연결을 기다리는 사이 중지하거나 창을 닫았다. 마이크를 바로 놓는다.
      meter?.stop();
      listener.stop();
      closeUnused(audio);
      return;
    }
    session = { listener, audio, meter };
    dispatch({ type: 'started' });
  } catch (error) {
    closeUnused(audio);
    if (request === startRequest) fail('대화 시작 실패', error);
  } finally {
    isStarting = false;
  }
};

// ── 연습 언어: 지구본을 누르면 언어 기호가 옆에 펼쳐진다 ──
const LANGUAGE_NAMES: Record<Language, string> = { ko: '한국어', en: 'English', ja: '日本語' };
const isLanguage = (value: string | undefined): value is Language => value !== undefined && value in LANGUAGE_NAMES;

const openLanguageMenu = (isOpen: boolean) => {
  dom.languageMenu.hidden = !isOpen;
  dom.language.setAttribute('aria-expanded', String(isOpen));
};

const showLanguage = () => {
  const label = `연습 언어: ${LANGUAGE_NAMES[language]}`;
  dom.language.setAttribute('aria-label', label);
  dom.language.title = label;
  dom.languageMenu.querySelectorAll<HTMLButtonElement>('button').forEach(option => {
    option.setAttribute('aria-pressed', String(option.dataset.language === language));
  });
};

dom.language.addEventListener('click', () => openLanguageMenu(dom.language.getAttribute('aria-expanded') !== 'true'));
dom.languageMenu.addEventListener('click', event => {
  const picked = (event.target as Element).closest<HTMLButtonElement>('button')?.dataset.language;
  if (!isLanguage(picked)) return;
  const isChanged = picked !== language;
  language = picked;
  localStorage.setItem(LANGUAGE_KEY, picked);
  // 언어를 정해 두고 듣는 인식기(Grok)는 새 언어로 다시 연결한다.
  if (isChanged && session?.listener.isLanguageBound) {
    stop();
    void start();
  }
  showLanguage();
  applyRubyMode();
  applyTranslateMode();
  openLanguageMenu(false);
  dom.language.focus();
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || dom.languageMenu.hidden) return;
  openLanguageMenu(false);
  dom.language.focus();
});
document.addEventListener('pointerdown', event => {
  if (!(event.target as Element).closest('.language-picker')) openLanguageMenu(false);
});
showLanguage();

dom.toggle.addEventListener('click', () => {
  // 시작하는 중의 누름은 무시한다. 두 번 눌러도 한 번만 시작한다.
  if (isStarting) return;
  if (session) stop();
  else void start();
});
// 창은 처음에 항상 위로 뜬다(tauri.conf.json의 alwaysOnTop). 핀으로 켜고 끈다.
let isPinned = true;
const showPin = () => {
  dom.pin.setAttribute('aria-pressed', String(isPinned));
  dom.pin.title = isPinned ? '항상 위에 표시: 켜짐' : '항상 위에 표시: 꺼짐';
};
dom.pin.addEventListener('click', () => {
  const next = !isPinned;
  getCurrentWindow().setAlwaysOnTop(next).then(
    () => {
      isPinned = next;
      showPin();
    },
    (error: unknown) => notify('항상 위에 표시 전환 실패', error),
  );
});
showPin();

dom.history.addEventListener('click', () => {
  toggleHistory().catch((error: unknown) => notify('대화 목록 창을 열지 못했습니다', error));
});

/** 지금 대화를 지난 대화로 보내고 새로 시작한다. 마이크가 켜져 있으면 계속 듣는다. */
dom.newConversation.addEventListener('click', () => {
  if (reply) dispatch({ type: 'interrupted', spokenText: dropReply() });
  hideHints();
  translation = null;
  unansweredNudges = 0;
  dispatch({ type: 'newConversation' });
  resetCost();
  transcriptSession = sessionName(new Date());
  localStorage.setItem(CURRENT_SESSION_KEY, transcriptSession);
  emit(CONVERSATIONS_CHANGED).catch((error: unknown) => reportError('대화 목록 알림 실패', error));
});

dom.settings.addEventListener('click', () => {
  showSettings().catch((error: unknown) => notify('설정 창을 열지 못했습니다', error));
});
// X는 앱을 끄지 않고 대화 창만 숨긴다(Rust가 닫기를 숨기기로 바꾼다). 숨기기 전에 듣기를 멈춰 마이크를 끈다.
dom.close.addEventListener('click', () => {
  // 시작하는 중이어도 취소해서, 숨긴 창에서 마이크가 켜지지 않게 한다.
  if (session || isStarting) stop();
  getCurrentWindow().close().catch((error: unknown) => reportError('창 닫기 실패', error));
});

/** 설정에서 정한 이름이 있으면 그것을, 없으면 캐릭터의 원래 이름을 쓴다. */
const applyName = () => {
  characterName = storedName() ?? defaultName;
  dom.nameTag.textContent = characterName;
};

/** 캐릭터를 바꾼다(null이면 기본 캐릭터). 쓸 수 없는 파일이면 지금 캐릭터를 둔 채로 던진다. */
const showCharacter = async (file: Blob | null) => {
  const fallback = file ? null : await defaultCharacter();
  const source = file ?? fallback?.file ?? null;
  if (!source) throw new Error('기본 캐릭터 파일을 찾지 못했습니다');
  // 지금 캐릭터를 지우기 전에 파일이 올바른지 먼저 열어 본다.
  (await openAvatar(source)).release();
  avatar?.destroy();
  avatar = null;
  const loaded = await loadMeshAvatar(dom.canvas, source);
  loaded.setSpeaking(state.phase === 'speaking');
  avatar = loaded;
  defaultName = fallback?.name ?? displayName(loaded.package.manifest.name);
  applyName();
};

/** 고른 캐릭터(없으면 기본)를 띄운다. 못 쓰게 된 파일이면 선택을 풀고 기본 캐릭터로 간다. */
const loadCharacter = async () => {
  const saved = await loadSavedAvatar().catch((error: unknown) => {
    notify('저장된 캐릭터 읽기 실패', error);
    return null;
  });
  try {
    await showCharacter(saved);
  } catch (error) {
    notify('캐릭터 로딩 실패', error);
    if (!saved) return;
    await selectCharacter(null).catch((cleanup: unknown) => notify('캐릭터 설정 초기화 실패', cleanup));
    await showCharacter(null).catch((fallback: unknown) => notify('기본 캐릭터 로딩 실패', fallback));
  }
};

/** 설정이 대화를 시작할 수 있는 상태인지 확인하고, 아니면 빠진 항목을 보여 준다. */
const refreshConfig = async () => {
  const previous = configProblem;
  configProblem = await checkConfig().then(() => null, (error: unknown) => errorMessage(error));
  // 다른 오류 문구(기록 실패 등)는 지우지 않는다. 설정 문제로 띄운 문구만 바꾸거나 지운다.
  const isShowingConfigProblem = previous !== null && state.error === previous;
  if (configProblem !== null || isShowingConfigProblem) dispatch({ type: 'notice', message: configProblem });
  else render();
  if (configProblem !== null) return;
  // 대화를 빨리 시작할 수 있게 미리 준비한다. 설정이 바뀌었을 수 있으니 받아 둔 키는 새로 받는다.
  warmVoice(true).catch((error: unknown) => reportError('음성 준비 실패', error));
  primeMicrophone();
};

/**
 * 마이크를 한 번 열었다 닫는다. 권한을 아직 묻지 않았으면 여기서 허용 창이 뜬다.
 * 켜 둔 채로 두지는 않는다(메뉴 막대의 마이크 표시가 계속 켜져 있으면 안 된다). 앱을 켠 뒤 한 번만 한다.
 */
let hasPrimedMicrophone = false;
const primeMicrophone = () => {
  if (hasPrimedMicrophone) return;
  hasPrimedMicrophone = true;
  navigator.mediaDevices.getUserMedia({ audio: micConstraints(storedInputId()) }).then(
    stream => stream.getTracks().forEach(track => track.stop()),
    (error: unknown) => {
      reportError('마이크 권한 확인 실패', error);
      dispatch({ type: 'notice', message: '마이크를 쓸 수 없습니다. 설정 › 음성의 "마이크 권한 설정 열기"에서 이 앱을 허용하세요.' });
    },
  );
};

// 위젯에 마우스를 올리면 곧 누를 수 있으니, 받아 둔 키가 오래됐으면 새로 받아 둔다.
document.documentElement.addEventListener('pointerenter', () => {
  if (configProblem === null) warmVoice().catch((error: unknown) => reportError('음성 준비 실패', error));
});

// 설정 창에서 바꾼 내용을 바로 반영한다.
const subscribe = (event: string, handler: () => void) => {
  listen(event, handler).catch((error: unknown) => notify('설정 변경 알림 연결 실패', error));
};
// 캐릭터 로딩은 한 번에 하나씩 한다. 겹치면 먼저 만든 아바타가 치워지지 않고 남는다.
let characterLoad: Promise<void> = Promise.resolve();
const queueCharacterLoad = () => {
  characterLoad = characterLoad.then(loadCharacter);
};
subscribe(CHARACTER_CHANGED, queueCharacterLoad);
subscribe(NAME_CHANGED, applyName);
// 스피커는 바로 바꾼다. 마이크는 다음에 대화를 시작할 때부터 쓴다.
subscribe(DEVICES_CHANGED, () => {
  if (session) useOutput(session.audio);
  if (idleAudio) useOutput(idleAudio);
});
// 간격을 바꾸면 그때부터 다시 잰다.
subscribe(NUDGE_CHANGED, () => {
  lastActivityAt = Date.now();
  unansweredNudges = 0;
});
watchCost(cost => {
  const text = costText(cost);
  if (dom.cost.textContent !== text) dom.cost.textContent = text;
});
const showTheme = () => applyTheme(document.documentElement, storedTheme());
subscribe(DIALOGUE_THEME_CHANGED, showTheme);
showTheme();
// ── 대화 상자 크기 ── 너비는 창 너비로 정한다. 창은 가운데를 기준으로 넓히고 좁힌다.
// 높이는 대화 상자가 캐릭터 아랫부분을 이만큼만 덮도록 맞춘다(위쪽은 그대로, 아래로 늘어난다).
const CHARACTER_OVERLAP_PX = 22;
const DIALOGUE_BOTTOM_PX = 10; // styles.css의 .dialogue bottom
const dialogue = element<HTMLElement>('dialogue');
let wantedWidth = windowWidthFor(storedLayout());
const wantedHeight = () =>
  Math.round(topInset + dom.canvas.offsetHeight - CHARACTER_OVERLAP_PX + dialogue.offsetHeight + DIALOGUE_BOTTOM_PX);
/** 끄는 동안 쌓인 요청을 따라잡는 데 충분하고, 크기가 안 바뀔 때는 금방 멈추는 횟수. */
const MAX_RESIZE_STEPS = 20;
let isResizing = false;
// 창에 이미 반영한 위쪽 자리(px). topInset과 다르면 그 차이만큼 창을 위아래로 옮긴다.
let appliedInset = 0;

/** 창을 wantedWidth로 맞춘다. 끄는 동안 여러 번 불려도 한 번에 하나씩, 마지막 값까지 따라간다. */
const fitWindow = async (keepCenter: boolean) => {
  if (isResizing) return;
  isResizing = true;
  try {
    const widget = getCurrentWindow();
    // 운영체제가 원하는 크기를 주지 않아도 끝없이 돌지 않게 횟수를 막는다.
    for (let attempt = 0; attempt < MAX_RESIZE_STEPS; attempt += 1) {
      const scale = await widget.scaleFactor();
      const size = (await widget.innerSize()).toLogical(scale);
      const target = wantedWidth;
      const height = wantedHeight();
      const inset = topInset;
      const isWidthOff = Math.round(size.width) !== target;
      if (!isWidthOff && Math.round(size.height) === height && inset === appliedInset) break;
      // 너비는 가운데를 기준으로, 위쪽 자리는 창을 위로 올려서 낸다. 캐릭터는 화면에서 제자리에 있다.
      const shiftX = keepCenter && isWidthOff ? (target - size.width) / 2 : 0;
      const shiftY = inset - appliedInset;
      if (shiftX !== 0 || shiftY !== 0) {
        const position = (await widget.outerPosition()).toLogical(scale);
        await widget.setPosition(new LogicalPosition(Math.round(position.x - shiftX), Math.round(position.y - shiftY)));
        appliedInset = inset;
      }
      await widget.setSize(new LogicalSize(target, height));
    }
  } finally {
    isResizing = false;
  }
};

const showLayout = (layout: DialogueLayout, keepCenter: boolean) => {
  applyLayout(document.documentElement, layout);
  wantedWidth = windowWidthFor(layout);
  fitWindow(keepCenter).catch((error: unknown) => notify('대화 창 크기를 바꾸지 못했습니다', error));
};
subscribe(DIALOGUE_LAYOUT_CHANGED, () => showLayout(storedLayout(), true));
// 켤 때는 창 위치를 플러그인이 지난번 자리로 돌려 두므로, 왼쪽 끝을 둔 채 너비만 맞춘다.
showLayout(storedLayout(), false);
// 창 높이는 설정을 바꿀 때만 다시 잰다. 대화 중 글자가 늘어도 창이 들썩이지 않는다.

/** 후리가나를 보일 때는 읽기가 윗줄과 겹치지 않게 줄 간격을 넓히고, 바뀐 높이에 창을 맞춘다. */
const applyRubyMode = () => {
  const isOn = isRubyShown();
  if (dialogue.classList.contains('ruby') !== isOn) {
    dialogue.classList.toggle('ruby', isOn);
    showLayout(storedLayout(), true);
  }
  render();
};
subscribe(FURIGANA_CHANGED, applyRubyMode);

/** 번역 줄을 보이거나 숨기고, 바뀐 높이에 창을 맞춘다. 켜면 지금 대사부터 옮긴다. */
const applyTranslateMode = () => {
  const isOn = isTranslating();
  dom.translate.setAttribute('aria-pressed', String(isTranslateOn()));
  dom.translate.title = isTranslateOn() ? `뜻 번역: 켜짐` : '뜻 번역: 꺼짐';
  if (dom.translation.hidden === isOn) {
    dom.translation.hidden = !isOn;
    showLayout(storedLayout(), true);
  }
  if (isOn) translateReply(state.assistantText || lastText('assistant'));
  render();
};
dom.translate.addEventListener('click', () => {
  storeTranslate(!isTranslateOn());
  applyTranslateMode();
});
subscribe(ASSIST_CHANGED, () => {
  translation = null; // 번역 언어가 바뀌었을 수 있으니 다시 옮긴다.
  applyTranslateMode();
});
applyTranslateMode();
applyRubyMode();

/** 비용 줄을 보이거나 숨기고, 바뀐 높이에 창을 맞춘다. 숨겨도 셈은 계속한다. */
const applyCostMode = () => {
  if (dom.cost.hidden !== isCostOn()) return;
  dom.cost.hidden = !isCostOn();
  showLayout(storedLayout(), true);
};
subscribe(COST_CHANGED, applyCostMode);
applyCostMode();

// 오른쪽 아래 손잡이: 오른쪽으로 끌면 넓어지고, 아래로 끌면 위쪽으로 줄이 는다.
dom.resizeGrip.addEventListener('pointerdown', event => {
  event.preventDefault();
  dom.resizeGrip.setPointerCapture(event.pointerId);
  const start = { x: event.screenX, y: event.screenY, layout: storedLayout() };
  const lineHeight = parseFloat(getComputedStyle(dom.reply).lineHeight) || 24;
  let current = start.layout;
  const onMove = (move: PointerEvent) => {
    current = draggedLayout(start.layout, move.screenX - start.x, move.screenY - start.y, lineHeight);
    showLayout(current, true);
  };
  const onUp = () => {
    dom.resizeGrip.removeEventListener('pointermove', onMove);
    storeLayout(current);
    // 설정 창이 열려 있으면 슬라이더를 맞추게 알린다.
    emit(DIALOGUE_LAYOUT_CHANGED).catch((error: unknown) => reportError('크기 변경 알림 실패', error));
  };
  dom.resizeGrip.addEventListener('pointermove', onMove);
  dom.resizeGrip.addEventListener('pointerup', onUp, { once: true });
  dom.resizeGrip.addEventListener('pointercancel', onUp, { once: true });
});
subscribe(SETTINGS_CHANGED, () => void refreshConfig());

queueCharacterLoad();
void refreshConfig();

render();
