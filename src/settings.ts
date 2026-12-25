import { getVersion } from '@tauri-apps/api/app';
import { emit, listen } from '@tauri-apps/api/event';
import {
  applyTheme, DEFAULT_LAYOUT, DIALOGUE_LAYOUT_CHANGED, DIALOGUE_THEME_CHANGED, LAYOUT_RANGES, storedLayout,
  storedTheme, storeLayout, storeTheme, THEMES, type DialogueLayout,
} from './appearance';
import {
  canChooseOutput, DEVICES_CHANGED, listDevices, routeOutput, storedInputId, storedOutputId, storeInputId, storeOutputId,
  type AudioDevice,
} from './devices';
import { ASSIST_CHANGED, isHintsOn, storeHints, storeTranslateTarget, translateTarget } from './assist';
import { COST_CHANGED, isCostOn, storeCostOn } from './cost';
import { FURIGANA_CHANGED, isFuriganaOn, storeFurigana } from './furigana';
import { DEFAULT_SPEED, MAX_SPEED, MIN_SPEED, SPEED_STEP, storedSpeed, storeSpeed } from './speed';
import { NUDGE_CHANGED, nudgeMinutesFrom, storedNudgeMinutes, storeNudgeMinutes } from './nudge';
import {
  addCharacter, avatarFileProblem, characterVoice, currentCharacterId, DEFAULT_CHARACTER_ID, listCharacters,
  removeCharacter, selectCharacter, selectedCharacterId, setCharacterVoice, styleVoiceOwner,
} from './avatar-store';
import {
  checkUpdate, createVoice, errorMessage, getSettings, openAboutLink, openMicrophoneSettings, openReleasePage, listModels, listVoices, reportError, saveSettings, searchPlaces, setSecret,
  type AboutLink, type ModelOption, type UploadedVoice,
} from './backend';
import {
  CHARACTER_CHANGED, DEFAULT_CHARACTER_NAME, defaultCharacter, describeAvatar, NAME_CHANGED, storedName, storeName,
} from './character';
import { cleanName } from './format';
import { LANGUAGE_KEY, LANGUAGES, toLanguage, type Language } from './conversation';
import { createPlayer, SAMPLE_RATE } from './player';
import type { Speaker } from './soniox';
import { storedUserName, storeUserName } from './user-name';
import {
  defaultStyleVoice, onlyStyle, providerInfo, PROVIDERS, SPEAKER_GENDERS, SPEECH_STYLES, VOICE_PROVIDERS, voiceProviderInfo, type Provider,
  type AppIcon, type Place, type Settings, type SpeakerGender, type SpeechStyle, type VoiceProvider,
} from './providers';
import { previewVoice, voiceForStyle } from './voice';
import { clipDurationProblem, clipFileProblem, clipUploadName, uploadedVoiceLabel, voiceUploadName } from './voice-clip';

const TABS = ['character', 'voice', 'model', 'display', 'about'] as const;
/** 기본 캐릭터 카드의 라디오 값. 등록한 캐릭터는 UUID를 쓴다. */
const DEFAULT_CARD = DEFAULT_CHARACTER_ID;

const element = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} 요소가 없습니다`);
  return found as T;
};

const dom = {
  message: element<HTMLParagraphElement>('message'),
  characterName: element<HTMLInputElement>('character-name'),
  characterFile: element<HTMLInputElement>('character-file'),
  characterPick: element<HTMLButtonElement>('character-pick'),
  characterList: element<HTMLDivElement>('character-list'),
  characterCard: element<HTMLTemplateElement>('character-card'),
  voiceProvider: element<HTMLSelectElement>('voice-provider'),
  voiceKey: element<HTMLInputElement>('voice-key'),
  voiceKeyLabel: element<HTMLLabelElement>('voice-key-label'),
  voiceKeySave: element<HTMLButtonElement>('voice-key-save'),
  voiceKeyDelete: element<HTMLButtonElement>('voice-key-delete'),
  voiceKeyState: element<HTMLParagraphElement>('voice-key-state'),
  voiceKeyHint: element<HTMLParagraphElement>('voice-key-hint'),
  voiceCurrent: element<HTMLParagraphElement>('voice-current'),
  voiceOwner: element<HTMLSelectElement>('voice-owner'),
  voiceListen: element<HTMLButtonElement>('voice-listen'),
  speechStyle: element<HTMLSelectElement>('speech-style'),
  speakerGender: element<HTMLSelectElement>('speaker-gender'),
  styleNote: element<HTMLParagraphElement>('style-note'),
  voiceFile: element<HTMLInputElement>('voice-file'),
  voicePick: element<HTMLButtonElement>('voice-pick'),
  voiceReset: element<HTMLButtonElement>('voice-reset'),
  voiceLoad: element<HTMLButtonElement>('voice-load'),
  voiceList: element<HTMLUListElement>('voice-list'),
  voiceLimits: element<HTMLParagraphElement>('voice-limits'),
  voiceConsent: element<HTMLInputElement>('voice-consent'),
  themeList: element<HTMLDivElement>('theme-list'),
  iconList: element<HTMLDivElement>('icon-list'),
  aboutVersion: element<HTMLParagraphElement>('about-version'),
  updateState: element<HTMLParagraphElement>('update-state'),
  updateCheck: element<HTMLButtonElement>('update-check'),
  updateOpen: element<HTMLButtonElement>('update-open'),
  layoutFont: element<HTMLInputElement>('layout-font'),
  layoutFontValue: element<HTMLOutputElement>('layout-font-value'),
  layoutWidth: element<HTMLInputElement>('layout-width'),
  layoutWidthValue: element<HTMLOutputElement>('layout-width-value'),
  layoutLines: element<HTMLInputElement>('layout-lines'),
  layoutLinesValue: element<HTMLOutputElement>('layout-lines-value'),
  layoutReset: element<HTMLButtonElement>('layout-reset'),
  nudgeEnabled: element<HTMLInputElement>('nudge-enabled'),
  furiganaEnabled: element<HTMLInputElement>('furigana-enabled'),
  costEnabled: element<HTMLInputElement>('cost-enabled'),
  weatherEnabled: element<HTMLInputElement>('weather-enabled'),
  translateTarget: element<HTMLSelectElement>('translate-target'),
  hintsEnabled: element<HTMLInputElement>('hints-enabled'),
  placeCurrent: element<HTMLParagraphElement>('place-current'),
  placeQuery: element<HTMLInputElement>('place-query'),
  placeSearch: element<HTMLButtonElement>('place-search'),
  placeResultsRow: element<HTMLDivElement>('place-results-row'),
  placeResults: element<HTMLSelectElement>('place-results'),
  placeSave: element<HTMLButtonElement>('place-save'),
  placeLocate: element<HTMLButtonElement>('place-locate'),
  audioInput: element<HTMLSelectElement>('audio-input'),
  speechSpeed: element<HTMLInputElement>('speech-speed'),
  speechSpeedValue: element<HTMLOutputElement>('speech-speed-value'),
  speechSpeedReset: element<HTMLButtonElement>('speech-speed-reset'),
  audioOutput: element<HTMLSelectElement>('audio-output'),
  outputFields: element<HTMLDivElement>('output-fields'),
  outputHint: element<HTMLParagraphElement>('output-hint'),
  devicesRefresh: element<HTMLButtonElement>('devices-refresh'),
  micPrivacy: element<HTMLButtonElement>('mic-privacy'),
  devicePermission: element<HTMLParagraphElement>('device-permission'),
  nudgeHours: element<HTMLInputElement>('nudge-hours'),
  nudgeMinutes: element<HTMLInputElement>('nudge-minutes'),
  provider: element<HTMLSelectElement>('provider'),
  bedrockFields: element<HTMLDivElement>('bedrock-fields'),
  keyFields: element<HTMLDivElement>('key-fields'),
  localFields: element<HTMLDivElement>('local-fields'),
  awsProfile: element<HTMLInputElement>('aws-profile'),
  awsRegion: element<HTMLInputElement>('aws-region'),
  providerKey: element<HTMLInputElement>('provider-key'),
  providerKeySave: element<HTMLButtonElement>('provider-key-save'),
  providerKeyDelete: element<HTMLButtonElement>('provider-key-delete'),
  providerKeyState: element<HTMLParagraphElement>('provider-key-state'),
  localUrl: element<HTMLInputElement>('local-url'),
  model: element<HTMLSelectElement>('model'),
  modelRefresh: element<HTMLButtonElement>('model-refresh'),
  modelState: element<HTMLParagraphElement>('model-state'),
  modelSave: element<HTMLButtonElement>('model-save'),
};

// 이 창에서 바뀌는 값. settings는 저장할 때마다 새 객체로 바꾼다.
let settings: Settings | null = null;
let savedKeys: string[] = [];

const say = (text: string, isError = false) => {
  dom.message.textContent = text;
  dom.message.classList.toggle('error', isError);
};

const failed = (context: string, error: unknown) => {
  reportError(context, error);
  say(`${context}: ${errorMessage(error)}`, true);
};

// ── 탭 ──────────────────────────────────────────────
// 오디오 기기 목록은 마이크 권한을 물을 수 있어서, 음성 탭을 처음 열 때 읽는다.
let hasListedDevices = false;
const selectTab = (selected: (typeof TABS)[number]) => {
  if (selected === 'voice' && !hasListedDevices) {
    hasListedDevices = true;
    showDevices().catch((error: unknown) => failed('오디오 기기 목록을 읽지 못했습니다', error));
  }
  TABS.forEach(tab => {
    element(`tab-${tab}`).setAttribute('aria-selected', String(tab === selected));
    element(`panel-${tab}`).hidden = tab !== selected;
  });
  say('');
};
TABS.forEach(tab => element(`tab-${tab}`).addEventListener('click', () => selectTab(tab)));

// ── 캐릭터 ────────────────────────────────────────────
const tellWidget = (event: string) =>
  emit(event).catch((error: unknown) => failed('대화 창에 알리지 못했습니다', error));

// 기본 캐릭터의 미리보기는 창을 열 때 한 번만 읽는다.
const defaultThumbnail: Promise<Blob | null> = defaultCharacter()
  .then(character => describeAvatar(character.file))
  .then(info => info.thumbnail)
  .catch((error: unknown) => {
    reportError('기본 캐릭터 미리보기를 읽지 못했습니다', error);
    return null;
  });

// 목록을 다시 그릴 때 이전 미리보기 URL을 놓아 준다.
let thumbnailUrls: string[] = [];

interface Card {
  id: string;
  name: string;
  thumbnail: Blob | null;
  isRemovable: boolean;
}

const cardElement = (card: Card, isSelected: boolean): HTMLElement => {
  const fragment = dom.characterCard.content.cloneNode(true) as DocumentFragment;
  const root = fragment.firstElementChild as HTMLElement;
  const radio = root.querySelector('input') as HTMLInputElement;
  const thumb = root.querySelector('.thumb') as HTMLSpanElement;
  const remove = root.querySelector('.remove') as HTMLButtonElement;
  radio.value = card.id;
  radio.checked = isSelected;
  (root.querySelector('.character-name') as HTMLSpanElement).textContent = card.name;
  if (card.thumbnail) {
    const url = URL.createObjectURL(card.thumbnail);
    thumbnailUrls = [...thumbnailUrls, url];
    (thumb.querySelector('img') as HTMLImageElement).src = url;
  } else {
    thumb.replaceChildren(card.name.slice(0, 1)); // 그림이 없으면 첫 글자로 대신한다.
  }
  remove.hidden = !card.isRemovable;
  remove.dataset.id = card.id;
  remove.setAttribute('aria-label', `${card.name} 삭제`);
  return root;
};

/** 등록된 캐릭터 목록을 그리고, 고른 캐릭터의 원래 이름을 돌려준다. */
const renderCharacters = async (): Promise<string> => {
  const [characters, selected, thumbnail, defaultName] = await Promise.all([
    listCharacters(), selectedCharacterId(), defaultThumbnail,
    defaultCharacter().then(character => character.name, () => DEFAULT_CHARACTER_NAME),
  ]);
  thumbnailUrls.forEach(url => URL.revokeObjectURL(url));
  thumbnailUrls = [];
  const cards: Card[] = [
    { id: DEFAULT_CARD, name: defaultName, thumbnail, isRemovable: false },
    ...characters.map(({ id, name, thumbnail: picture }) => ({ id, name, thumbnail: picture, isRemovable: true })),
  ];
  const selectedCard = selected ?? DEFAULT_CARD;
  const hadFocus = dom.characterList.contains(document.activeElement);
  dom.characterList.replaceChildren(...cards.map(card => cardElement(card, card.id === selectedCard)), dom.characterPick);
  // 다시 그리면 포커스가 사라지므로, 키보드로 고르던 중이면 고른 카드로 돌려 놓는다.
  if (hadFocus) dom.characterList.querySelector<HTMLInputElement>('input:checked')?.focus();
  return cards.find(card => card.id === selectedCard)?.name ?? DEFAULT_CHARACTER_NAME;
};

/** 목록과 이름 입력란을 저장된 상태에 맞춘다. */
const showCharacters = async () => {
  const original = await renderCharacters();
  dom.characterName.value = storedName() ?? original;
  await showVoice();
};

/** 캐릭터가 바뀐 뒤 공통으로 할 일. 새 캐릭터는 자기 이름으로 시작한다. */
const characterChanged = async (message: string) => {
  storeName(null);
  await showCharacters();
  await tellWidget(CHARACTER_CHANGED);
  say(message);
};

// ── 나를 부르는 이름 ── 언어마다 이름과 발음 두 칸. 두 창이 같은 저장소를 보므로 대화 창에 알릴 필요가 없다.
const userNameInput = (language: Language, field: 'name' | 'reading') =>
  element<HTMLInputElement>(`user-${field}-${language}`);
const showUserName = (language: Language) => {
  const user = storedUserName(language);
  userNameInput(language, 'name').value = user?.name ?? '';
  userNameInput(language, 'reading').value = user?.reading ?? '';
};
for (const language of LANGUAGES) {
  showUserName(language);
  for (const field of ['name', 'reading'] as const) {
    userNameInput(language, field).addEventListener('change', () => {
      const user = storeUserName(language, userNameInput(language, 'name').value, userNameInput(language, 'reading').value);
      showUserName(language);
      say(user ? '부를 이름을 저장했습니다.' : '부를 이름을 지웠습니다.');
    });
  }
}

dom.characterName.addEventListener('change', async () => {
  storeName(cleanName(dom.characterName.value));
  await showCharacters();
  await tellWidget(NAME_CHANGED);
  say('이름을 바꿨습니다.');
});

dom.characterList.addEventListener('change', async event => {
  const radio = event.target as HTMLInputElement;
  const name = radio.closest('.character-card')?.querySelector('.character-name')?.textContent ?? '';
  try {
    await selectCharacter(radio.value === DEFAULT_CARD ? null : radio.value);
    await characterChanged(`${name}(으)로 바꿨습니다.`);
  } catch (error) {
    failed('캐릭터를 바꾸지 못했습니다', error);
  }
});

// 삭제는 두 번 눌러야 한다. 첫 번째 누름은 확인 상태로만 바꾼다.
dom.characterList.addEventListener('click', async event => {
  const button = (event.target as Element).closest<HTMLButtonElement>('button.remove');
  if (!button?.dataset.id) return;
  const label = button.getAttribute('aria-label') ?? '';
  if (button.dataset.confirm !== 'true') {
    button.dataset.confirm = 'true';
    button.setAttribute('aria-label', `한 번 더 누르면 ${label}`);
    say('한 번 더 누르면 삭제합니다.');
    return;
  }
  try {
    const wasSelected = (await selectedCharacterId()) === button.dataset.id;
    await removeCharacter(button.dataset.id);
    if (wasSelected) await characterChanged('삭제하고 기본 캐릭터로 돌아갔습니다.');
    else {
      await showCharacters();
      say('삭제했습니다.');
    }
  } catch (error) {
    failed('캐릭터를 지우지 못했습니다', error);
  }
});
dom.characterList.addEventListener('focusout', event => {
  const button = event.target as HTMLElement;
  if (!button.matches('button.remove') || button.dataset.confirm !== 'true') return;
  delete button.dataset.confirm;
  button.setAttribute('aria-label', (button.getAttribute('aria-label') ?? '').replace('한 번 더 누르면 ', ''));
});

dom.characterPick.addEventListener('click', () => dom.characterFile.click());
dom.characterFile.addEventListener('change', async () => {
  const file = dom.characterFile.files?.[0];
  dom.characterFile.value = ''; // 같은 파일을 다시 골라도 change가 오게 한다.
  if (!file) return;
  const problem = avatarFileProblem(file);
  if (problem) {
    say(problem, true);
    return;
  }
  dom.characterPick.disabled = true;
  say('캐릭터 파일을 읽는 중…');
  try {
    const added = await addCharacter(file); // 열어 보고 올바른 아바타 파일인지 확인한다.
    await selectCharacter(added.id);
    await characterChanged(`${added.name}을(를) 추가했습니다.`);
  } catch (error) {
    failed('이 파일은 쓸 수 없습니다', error);
  } finally {
    dom.characterPick.disabled = false;
  }
});

// ── 키 ──────────────────────────────────────────────
const keyState = (name: string): string =>
  savedKeys.includes(name)
    ? '쓸 수 있는 키가 있습니다(키체인 또는 .env). 바꾸려면 새 키를 넣고 저장하세요.'
    : '키가 없습니다.';

const storeKey = async (name: string, input: HTMLInputElement, value: string) => {
  try {
    await setSecret(name, value);
    input.value = '';
    // 고르던 프로바이더와 입력하던 값은 건드리지 않고 키 상태만 다시 읽는다.
    await refreshKeys();
    if (value) say('키를 저장했습니다.');
    else if (savedKeys.includes(name)) say('키체인의 키를 지웠습니다. .env에 키가 남아 있어 그 키를 계속 씁니다.');
    else say('키를 지웠습니다.');
  } catch (error) {
    failed('키를 저장하지 못했습니다', error);
  }
};

const saveKeyFrom = (name: string, input: HTMLInputElement) => {
  if (!input.value.trim()) {
    say('키를 입력하세요.', true);
    return;
  }
  void storeKey(name, input, input.value);
};

const voiceSecret = () => voiceProviderInfo(currentVoiceProvider()).secret;
dom.voiceKeySave.addEventListener('click', () => saveKeyFrom(voiceSecret(), dom.voiceKey));
dom.voiceKeyDelete.addEventListener('click', () => void storeKey(voiceSecret(), dom.voiceKey, ''));
dom.providerKeySave.addEventListener('click', () => saveKeyFrom(dom.provider.value, dom.providerKey));
dom.providerKeyDelete.addEventListener('click', () => void storeKey(dom.provider.value, dom.providerKey, ''));

const showKeyStates = () => {
  dom.voiceKeyState.textContent = keyState(voiceSecret());
  dom.providerKeyState.textContent = keyState(dom.provider.value);
};

const refreshKeys = async () => {
  savedKeys = (await getSettings()).savedKeys;
  showKeyStates();
};

// 저장은 한 번에 하나씩 하고, 늘 가장 최근 설정에 바뀐 부분만 덧붙인다.
// 연달아 바꿔도 나중 저장이 앞의 변경을 되돌리지 않는다.
let saveQueue: Promise<void> = Promise.resolve();
const saveChange = (change: (current: Settings) => Settings): Promise<void> => {
  const saved = saveQueue.then(async () => {
    if (!settings) throw new Error('설정을 아직 불러오지 못했습니다');
    await saveSettings(change(settings));
    await load();
  });
  // 실패한 저장이 다음 저장까지 막지 않게 한다. 실패는 부른 쪽이 알린다.
  saveQueue = saved.catch(() => {});
  return saved;
};

// ── 대화 스타일 ──
const showSpeechStyle = () => {
  if (!settings) return;
  dom.speechStyle.value = settings.speechStyle;
  dom.speakerGender.value = settings.speakerGender;
  showStyleNote();
};

const ONLY_LANGUAGE_NAMES: Partial<Record<Language, string>> = { ja: '일본어', en: '영어' };
const RUDE_STYLES: SpeechStyle[] = ['gyaru', 'yankee'];

/** 전용 말투를 골랐으면 언제 쓰이는지 알린다. */
const showStyleNote = () => {
  const only = settings && onlyStyle(settings.speechStyle);
  dom.styleNote.hidden = !only;
  if (!settings || !only) return;
  dom.styleNote.textContent = [
    `${ONLY_LANGUAGE_NAMES[only.language]}로 연습할 때만 이 말투와 전용 목소리를 쓰고, 다른 언어에서는 캐주얼로 말합니다.`,
    '전용 목소리는 아래 목소리 칸에서 바꿀 수 있습니다.',
    RUDE_STYLES.includes(settings.speechStyle) ? '친한 사이에서만 쓰는 말투라 윗사람이나 직장에서 쓰면 무례하게 들립니다.' : '',
  ].join(' ').trim();
};

const saveSpeechStyle = async () => {
  if (!settings) return;
  const speechStyle = dom.speechStyle.value as SpeechStyle;
  const speakerGender = dom.speakerGender.value as SpeakerGender;
  try {
    await saveChange(current => ({ ...current, speechStyle, speakerGender }));
    showStyleNote();
    dom.voiceOwner.value = onlyStyle(speechStyle) ? speechStyle : ''; // 고른 말투의 목소리를 바로 바꿀 수 있게 맞춘다.
    await showVoice();
    say('대화 스타일을 바꿨습니다. 다음 답변부터 적용됩니다.');
  } catch (error) {
    showSpeechStyle();
    failed('대화 스타일을 저장하지 못했습니다', error);
  }
};
dom.speechStyle.addEventListener('change', () => void saveSpeechStyle());
dom.speakerGender.addEventListener('change', () => void saveSpeechStyle());

// ── 음성 ─────────────────────────────────────────────
const currentVoiceProvider = (): VoiceProvider => settings?.voiceProvider ?? 'soniox';

/** 고른 음성 프로바이더에 맞게 키 입력란과 안내를 바꾼다. */
const showVoiceProvider = () => {
  const info = voiceProviderInfo(currentVoiceProvider());
  dom.voiceProvider.value = info.id;
  dom.voiceKeyLabel.textContent = `${info.id === 'grok' ? 'xAI' : 'Soniox'} API 키`;
  dom.voiceKeyHint.textContent = info.id === 'grok'
    ? 'AI 모델 탭의 xAI Grok과 같은 키입니다. 키는 macOS 키체인에 저장되고 화면에 다시 표시되지 않습니다.'
    : '키는 macOS 키체인에 저장되고 화면에 다시 표시되지 않습니다.';
  dom.voiceKey.value = '';
  dom.voiceLimits.textContent =
    `지금 음성 프로바이더(${info.label})에 올립니다. ${info.maxCloneSeconds}초 이하, ` +
    `${info.maxCloneBytes / (1024 * 1024)}MB 이하. 잡음 없이 한 사람만 또렷하게 말하는 녹음이 좋습니다.`;
  showKeyStates();
};

dom.voiceProvider.addEventListener('change', async () => {
  if (!settings) return;
  const voiceProvider = dom.voiceProvider.value as VoiceProvider;
  try {
    await saveChange(current => ({ ...current, voiceProvider }));
    await showVoice();
    say(`음성 프로바이더를 ${voiceProviderInfo(voiceProvider).label}(으)로 바꿨습니다.`);
  } catch (error) {
    failed('음성 프로바이더를 바꾸지 못했습니다', error);
  }
});

/** 목소리를 정할 전용 말투. null이면 캐릭터의 목소리를 정한다. */
const ownerStyle = (): SpeechStyle | null => SPEECH_STYLES.find(({ id }) => id === dom.voiceOwner.value)?.id ?? null;
const voiceOwnerId = async (): Promise<string> => {
  const style = ownerStyle();
  return style ? styleVoiceOwner(style) : currentCharacterId();
};
/** 말투 이름만. 설명은 뺀다. */
const styleName = (label: string) => label.split(' — ')[0] ?? label;

dom.voiceOwner.addEventListener('change', () => {
  showVoice().catch((error: unknown) => failed('목소리를 읽지 못했습니다', error));
});
dom.voiceListen.addEventListener('click', () => {
  if (!settings) return;
  const style = ownerStyle();
  const language = (style && onlyStyle(style)?.language) ?? toLanguage(localStorage.getItem(LANGUAGE_KEY)) ?? 'en';
  playPreview(settings.voiceProvider, voiceForStyle(settings, style), language, dom.voiceListen);
});

/** 고른 캐릭터나 전용 말투가 지금 음성 프로바이더에서 쓰는 목소리를 보여 준다. */
const showVoice = async () => {
  const info = voiceProviderInfo(currentVoiceProvider());
  const style = ownerStyle();
  const voice = await characterVoice(await voiceOwnerId(), info.id);
  const preset = style ? defaultStyleVoice(style, info.id, settings?.speakerGender ?? 'female') : info.defaultVoice;
  dom.voiceCurrent.textContent = voice
    ? `등록한 목소리: ${voice.fileName} (${info.label})`
    : preset ? `${info.label} 기본 목소리(${preset})` : '캐릭터의 목소리를 함께 씁니다';
  dom.voiceReset.hidden = !voice;
  closeVoiceList(); // 캐릭터나 프로바이더가 바뀌었을 수 있다.
};

// ── 올린 목소리 불러오기 ── 목소리는 프로바이더 계정에 있어, 다른 PC에서 올린 것도 다시 올리지 않고 쓴다.
let stopPreview: () => void = () => {};

const closeVoiceList = () => {
  stopPreview();
  dom.voiceList.hidden = true;
  dom.voiceList.replaceChildren();
  dom.voiceLoad.setAttribute('aria-expanded', 'false');
};

/** 짧은 문장을 읽어 준다. 듣는 중에 다시 누르거나 다른 목소리를 누르면 멈춘다. */
const playPreview = (
  provider: VoiceProvider, voice: string | Promise<string>, language: Language, button: HTMLButtonElement,
) => {
  const isPlaying = button.dataset.playing === 'true';
  stopPreview();
  if (isPlaying) return;
  // 사용자 클릭 안에서 만들어야 소리가 난다.
  const audio = new AudioContext({ sampleRate: SAMPLE_RATE });
  routeOutput(audio).catch((error: unknown) => reportError('고른 스피커로 바꾸지 못했습니다', error));
  let speaker: Speaker | null = null;
  let isStopped = false;
  const stop = () => {
    if (isStopped) return;
    isStopped = true;
    player.stop();
    speaker?.cancel();
    audio.close().catch((error: unknown) => reportError('오디오 종료 실패', error));
    button.dataset.playing = 'false';
    button.textContent = '들어보기';
  };
  const fail = (error: unknown) => {
    if (isStopped) return;
    stop();
    failed('목소리를 들려주지 못했습니다', error);
  };
  const player = createPlayer(audio, { onLevel: () => {}, onStarted: () => {}, onEnded: stop });
  stopPreview = stop;
  button.dataset.playing = 'true';
  button.textContent = '멈추기';
  Promise.resolve(voice).then(voiceId => previewVoice(provider, voiceId, language, {
    onAudio: pcm => player.enqueue(pcm),
    onAudioEnd: () => player.finish(),
    onError: fail,
  })).then(connected => {
    speaker = connected;
    if (isStopped) connected.cancel();
  }).catch(fail);
};

const voiceItem = (provider: VoiceProvider, owner: string, usedId: string | undefined, voice: UploadedVoice) => {
  const label = uploadedVoiceLabel(voice.name);
  const created = new Date(voice.createdAt);
  const date = Number.isNaN(created.getTime())
    ? ''
    : `${created.toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })} 등록`;
  const isUsed = voice.id === usedId;
  const name = Object.assign(document.createElement('span'), { className: 'voice-name', textContent: label });
  name.append(Object.assign(document.createElement('span'), { className: 'voice-date', textContent: date }));
  const button = (text: string) => {
    const made = Object.assign(document.createElement('button'), { type: 'button', textContent: text });
    made.setAttribute('aria-description', `${label} ${date}`); // 같은 이름의 버튼이 줄마다 있어 어느 목소리인지 알린다.
    return made;
  };
  const listen = button('들어보기');
  listen.addEventListener('click', () => {
    playPreview(provider, voice.id, toLanguage(localStorage.getItem(LANGUAGE_KEY)) ?? 'en', listen);
  });
  const choose = button(isUsed ? '사용 중' : '선택');
  choose.disabled = isUsed;
  choose.addEventListener('click', async () => {
    try {
      await setCharacterVoice(owner, provider, { id: voice.id, fileName: label });
      await showVoice();
      say('목소리를 바꿨습니다. 다음 답변부터 이 목소리로 말합니다.');
    } catch (error) {
      failed('목소리를 바꾸지 못했습니다', error);
    }
  });
  const item = document.createElement('li');
  item.append(name, listen, choose);
  return item;
};

dom.voiceLoad.addEventListener('click', async () => {
  if (!dom.voiceList.hidden) {
    closeVoiceList();
    return;
  }
  const info = voiceProviderInfo(currentVoiceProvider());
  dom.voiceLoad.disabled = true;
  try {
    const [voices, owner] = await Promise.all([listVoices(info.id), voiceOwnerId()]);
    const used = await characterVoice(owner, info.id);
    // 기다리는 사이 프로바이더나 캐릭터·말투를 바꿨으면 엉뚱한 목소리를 연결하지 않게 버린다.
    if (info.id !== currentVoiceProvider() || owner !== (await voiceOwnerId())) return;
    if (voices.length === 0) {
      say(`${info.label} 계정에 올린 목소리가 없습니다.`);
      return;
    }
    dom.voiceList.replaceChildren(...voices.map(voice => voiceItem(info.id, owner, used?.id, voice)));
    dom.voiceList.hidden = false;
    dom.voiceLoad.setAttribute('aria-expanded', 'true');
  } catch (error) {
    failed('올린 목소리를 불러오지 못했습니다', error);
  } finally {
    dom.voiceLoad.disabled = false;
  }
});

// 동의를 확인해야 올릴 수 있다.
dom.voiceConsent.addEventListener('change', () => {
  dom.voicePick.disabled = !dom.voiceConsent.checked;
});
dom.voicePick.addEventListener('click', () => dom.voiceFile.click());

/** 녹음 길이(초). 웹뷰가 읽지 못하는 형식이면 던진다. */
const clipSeconds = async (bytes: ArrayBuffer): Promise<number> => {
  const context = new AudioContext();
  try {
    return (await context.decodeAudioData(bytes.slice(0))).duration;
  } finally {
    void context.close();
  }
};

dom.voiceFile.addEventListener('change', async () => {
  const file = dom.voiceFile.files?.[0];
  dom.voiceFile.value = ''; // 같은 파일을 다시 골라도 change가 오게 한다.
  if (!file) return;
  const info = voiceProviderInfo(currentVoiceProvider());
  const problem = clipFileProblem(file, info);
  if (problem) {
    say(problem, true);
    return;
  }
  dom.voicePick.disabled = true;
  try {
    const bytes = await file.arrayBuffer();
    const seconds = await clipSeconds(bytes).catch(() => {
      throw new Error('이 음성 파일을 읽을 수 없습니다. wav나 mp3로 바꿔 보세요.');
    });
    const tooLong = clipDurationProblem(seconds, info);
    if (tooLong) {
      say(tooLong, true);
      return;
    }
    say(`${info.label}에 목소리를 만드는 중… (최대 1분 정도 걸립니다)`);
    const owner = await voiceOwnerId();
    const ownerName = ownerStyle() ? dom.voiceOwner.selectedOptions[0]?.text : dom.characterName.value;
    const voiceId = await createVoice(
      info.id,
      voiceUploadName(ownerName || DEFAULT_CHARACTER_NAME, file.name, crypto.randomUUID().slice(0, 4)),
      clipUploadName(file.name),
      bytes,
    );
    await setCharacterVoice(owner, info.id, { id: voiceId, fileName: file.name });
    dom.voiceConsent.checked = false; // 다음 파일도 다시 확인하게 한다.
    await showVoice();
    say('목소리를 등록했습니다. 다음 답변부터 이 목소리로 말합니다.');
  } catch (error) {
    failed('목소리를 등록하지 못했습니다', error);
  } finally {
    dom.voicePick.disabled = !dom.voiceConsent.checked;
  }
});

dom.voiceReset.addEventListener('click', async () => {
  try {
    await setCharacterVoice(await voiceOwnerId(), currentVoiceProvider(), null);
    await showVoice();
    say('기본 목소리로 돌아갔습니다.');
  } catch (error) {
    failed('기본 목소리로 돌리지 못했습니다', error);
  }
});

// ── AI 모델 ───────────────────────────────────────────
// 받아 온 모델 목록은 프로바이더마다 기억해 두고, 창을 다시 열면 그대로 보인다.
const MODEL_LIST_KEY = 'modelOptions:';

const cachedModels = (provider: Provider): ModelOption[] | null => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(MODEL_LIST_KEY + provider) ?? 'null');
    return Array.isArray(saved) ? (saved as ModelOption[]) : null;
  } catch {
    return null;
  }
};

/** 모델 목록을 채운다. 저장한 모델이 목록에 없으면(예전 모델 등) 그대로 남겨 둔다. */
const showModels = (provider: Provider, selected: string) => {
  const options = cachedModels(provider) ?? [];
  const isMissing = selected !== '' && !options.some(option => option.id === selected);
  dom.model.replaceChildren(
    ...(options.length === 0 && !selected ? [new Option('목록을 새로고침해 고르세요', '')] : []),
    ...options.map(option => new Option(option.label, option.id)),
    ...(isMissing ? [new Option(`${selected} (저장한 모델)`, selected)] : []),
  );
  dom.model.value = selected || (options[0]?.id ?? '');
  dom.modelState.textContent = options.length === 0
    ? '목록 새로고침을 누르면 프로바이더에서 실시간 대화에 맞는 빠른 모델만 불러옵니다.'
    : '실시간 대화에 맞는 빠른 모델의 최신판만 보입니다. 고른 뒤 아래 저장을 누르세요.';
};

const refreshModels = async () => {
  const provider = dom.provider.value as Provider;
  dom.modelRefresh.disabled = true;
  dom.modelState.textContent = '모델 목록을 불러오는 중…';
  try {
    const options = await listModels({
      provider,
      awsProfile: dom.awsProfile.value,
      awsRegion: dom.awsRegion.value,
      url: dom.localUrl.value,
    });
    localStorage.setItem(MODEL_LIST_KEY + provider, JSON.stringify(options));
    // 기다리는 사이 다른 프로바이더로 바꿨으면 그쪽 선택란을 이 목록으로 덮어쓰지 않는다.
    if (dom.provider.value !== provider) return;
    // 고르던 값은 지키고, 아직 아무것도 없으면 맨 앞(가장 빠른) 모델을 고른다.
    showModels(provider, dom.model.value);
    say(options.length ? `모델 ${options.length}개를 불러왔습니다.` : '쓸 수 있는 모델이 없습니다.', !options.length);
  } catch (error) {
    if (dom.provider.value === provider) showModels(provider, dom.model.value);
    failed('모델 목록을 불러오지 못했습니다', error);
  } finally {
    dom.modelRefresh.disabled = false;
  }
};
dom.modelRefresh.addEventListener('click', () => void refreshModels());

const localUrlOf = (current: Settings, provider: Provider): string =>
  provider === 'ollama' ? current.ollamaUrl : current.lmstudioUrl;

/** 고른 프로바이더에 맞는 입력란만 보이고 저장된 값을 채운다. */
const showProvider = () => {
  if (!settings) return;
  const provider = dom.provider.value as Provider;
  const { kind } = providerInfo(provider);
  dom.bedrockFields.hidden = kind !== 'bedrock';
  dom.keyFields.hidden = kind !== 'key';
  dom.localFields.hidden = kind !== 'local';
  dom.awsProfile.value = settings.awsProfile;
  dom.awsRegion.value = settings.awsRegion;
  dom.localUrl.value = localUrlOf(settings, provider);
  showModels(provider, settings.models[provider] ?? '');
  dom.providerKey.value = '';
  showKeyStates();
};
dom.provider.addEventListener('change', showProvider);

dom.modelSave.addEventListener('click', async () => {
  if (!settings) return;
  const provider = dom.provider.value as Provider;
  const { kind, label } = providerInfo(provider);
  // 입력란의 값은 저장 순서를 기다리는 동안 바뀔 수 있으므로 지금 읽어 둔다.
  const model = dom.model.value;
  const awsProfile = dom.awsProfile.value;
  const awsRegion = dom.awsRegion.value;
  const localUrl = dom.localUrl.value;
  try {
    await saveChange(current => ({
      ...current,
      provider,
      models: { ...current.models, [provider]: model },
      ...(kind === 'bedrock' ? { awsProfile, awsRegion } : {}),
      ...(provider === 'ollama' ? { ollamaUrl: localUrl } : {}),
      ...(provider === 'lmstudio' ? { lmstudioUrl: localUrl } : {}),
    }));
    say(`저장했습니다. 지금 쓰는 프로바이더: ${label}`);
  } catch (error) {
    failed('설정을 저장하지 못했습니다', error);
  }
});

// ── 화면 ─────────────────────────────────────────────
/** 테마마다 작은 대화 상자 미리보기를 라디오 카드로 그린다. */
const themeCard = (theme: (typeof THEMES)[number], isSelected: boolean): HTMLLabelElement => {
  const card = document.createElement('label');
  card.className = 'theme-option';
  const radio = Object.assign(document.createElement('input'), {
    type: 'radio', name: 'theme', value: theme.id, checked: isSelected, className: 'visually-hidden',
  });
  const preview = document.createElement('span');
  preview.className = 'theme-preview';
  preview.setAttribute('aria-hidden', 'true');
  applyTheme(preview, theme);
  const tag = Object.assign(document.createElement('span'), { className: 'theme-tag', textContent: '이름' });
  const line = Object.assign(document.createElement('span'), { className: 'theme-line', textContent: '안녕!' });
  preview.append(tag, line);
  const name = Object.assign(document.createElement('span'), { className: 'theme-name', textContent: theme.label });
  card.append(radio, preview, name);
  return card;
};

const showThemes = () => {
  const selected = storedTheme().id;
  dom.themeList.replaceChildren(...THEMES.map(theme => themeCard(theme, theme.id === selected)));
};

dom.themeList.addEventListener('change', event => {
  const radio = event.target as HTMLInputElement;
  storeTheme(radio.value);
  void tellWidget(DIALOGUE_THEME_CHANGED);
  say(`대화 상자 테마를 ${storedTheme().label}(으)로 바꿨습니다.`);
});
showThemes();

// ── 말하기 속도 ── 대화 창은 답할 때마다 저장소에서 읽으므로 알릴 필요가 없다.
const showSpeed = () => {
  const speed = storedSpeed();
  dom.speechSpeed.value = String(speed);
  dom.speechSpeedValue.textContent = `${speed.toFixed(2)}배`;
};
Object.assign(dom.speechSpeed, { min: String(MIN_SPEED), max: String(MAX_SPEED), step: String(SPEED_STEP) });
dom.speechSpeed.addEventListener('input', () => {
  storeSpeed(Number(dom.speechSpeed.value));
  showSpeed();
});
dom.speechSpeedReset.addEventListener('click', () => {
  storeSpeed(DEFAULT_SPEED);
  showSpeed();
  say('보통 속도로 되돌렸습니다.');
});
showSpeed();

// ── 오디오 기기 ──
const SYSTEM_DEFAULT = '';

/** 기기 목록을 채운다. 고른 기기가 지금 없으면 "(연결 안 됨)"으로 남겨 둬서 다시 꽂으면 그대로 쓴다. */
const fillDevices = (select: HTMLSelectElement, devices: AudioDevice[], selected: string | null) => {
  const options = [
    new Option('시스템 기본', SYSTEM_DEFAULT),
    ...devices.map(device => new Option(device.label, device.id)),
  ];
  const isMissing = selected !== null && !devices.some(device => device.id === selected);
  if (isMissing) options.push(new Option('고른 기기 (연결 안 됨)', selected));
  select.replaceChildren(...options);
  select.value = selected ?? SYSTEM_DEFAULT;
};

const showDevices = async () => {
  const canPickOutput = canChooseOutput();
  dom.outputFields.hidden = !canPickOutput;
  dom.outputHint.hidden = canPickOutput;
  // 목록을 읽기 전에도 시스템 기본은 고를 수 있게 둔다.
  fillDevices(dom.audioInput, [], storedInputId());
  if (canPickOutput) fillDevices(dom.audioOutput, [], storedOutputId());
  const { inputs, outputs, hasPermission } = await listDevices();
  dom.devicePermission.hidden = hasPermission;
  fillDevices(dom.audioInput, inputs, storedInputId());
  if (canPickOutput) fillDevices(dom.audioOutput, outputs, storedOutputId());
};

dom.audioInput.addEventListener('change', () => {
  storeInputId(dom.audioInput.value || null);
  void tellWidget(DEVICES_CHANGED);
  say('마이크를 바꿨습니다. 다음에 대화를 시작할 때부터 씁니다.');
});
dom.audioOutput.addEventListener('change', () => {
  storeOutputId(dom.audioOutput.value || null);
  void tellWidget(DEVICES_CHANGED);
  say('스피커를 바꿨습니다.');
});
dom.devicesRefresh.addEventListener('click', () => {
  showDevices().then(() => say('기기 목록을 새로 읽었습니다.'), (error: unknown) => failed('기기 목록을 읽지 못했습니다', error));
});
dom.micPrivacy.addEventListener('click', () => {
  openMicrophoneSettings().catch((error: unknown) => failed('시스템 설정을 열지 못했습니다', error));
});
// 기기를 꽂거나 빼면 목록을 다시 읽는다.
navigator.mediaDevices?.addEventListener('devicechange', () => {
  showDevices().catch((error: unknown) => reportError('기기 목록을 다시 읽지 못했습니다', error));
});

// ── 앱 아이콘 ── 저장하면 Rust가 Dock과 메뉴 막대 아이콘을 바로 바꾼다.
const showAppIcon = () => {
  const icon = settings?.appIcon ?? 'light';
  dom.iconList.querySelectorAll<HTMLInputElement>('input').forEach(radio => {
    radio.checked = radio.value === icon;
  });
};

dom.iconList.addEventListener('change', async event => {
  if (!settings) return;
  const appIcon = (event.target as HTMLInputElement).value as AppIcon;
  try {
    await saveChange(current => ({ ...current, appIcon }));
    say(`앱 아이콘을 ${appIcon === 'dark' ? '다크' : '라이트'}로 바꿨습니다.`);
  } catch (error) {
    showAppIcon();
    failed('앱 아이콘을 바꾸지 못했습니다', error);
  }
});

// ── 대화 상자 크기와 글자 ──
const layoutSliders: [keyof DialogueLayout, HTMLInputElement, HTMLOutputElement, (value: number) => string][] = [
  ['fontSize', dom.layoutFont, dom.layoutFontValue, value => `${value}px`],
  ['widthPercent', dom.layoutWidth, dom.layoutWidthValue, value => `${value}%`],
  ['maxLines', dom.layoutLines, dom.layoutLinesValue, value => `${value}줄`],
];

const showLayout = () => {
  const layout = storedLayout();
  layoutSliders.forEach(([key, slider, output, format]) => {
    slider.value = String(layout[key]);
    output.textContent = format(layout[key]);
  });
};

const saveLayout = (layout: DialogueLayout) => {
  storeLayout(layout);
  showLayout();
  void tellWidget(DIALOGUE_LAYOUT_CHANGED);
};

layoutSliders.forEach(([key, slider]) => {
  slider.min = String(LAYOUT_RANGES[key].min);
  slider.max = String(LAYOUT_RANGES[key].max);
  // 움직이는 동안 바로 보이도록 값이 바뀔 때마다 저장하고 알린다.
  slider.addEventListener('input', () => saveLayout({ ...storedLayout(), [key]: Number(slider.value) }));
});
dom.layoutReset.addEventListener('click', () => {
  saveLayout(DEFAULT_LAYOUT);
  say('대화 상자를 기본 크기로 되돌렸습니다.');
});
showLayout();
listen(DIALOGUE_LAYOUT_CHANGED, showLayout).catch((error: unknown) => reportError('크기 변경 알림 연결 실패', error));

// ── 뜻 번역과 대답 힌트 ──
dom.translateTarget.value = translateTarget();
dom.hintsEnabled.checked = isHintsOn();
dom.translateTarget.addEventListener('change', () => {
  const target = toLanguage(dom.translateTarget.value);
  if (!target) return;
  storeTranslateTarget(target);
  void tellWidget(ASSIST_CHANGED);
  say('번역 언어를 바꿨습니다.');
});
dom.hintsEnabled.addEventListener('change', () => {
  storeHints(dom.hintsEnabled.checked);
  void tellWidget(ASSIST_CHANGED);
  say(dom.hintsEnabled.checked ? '대답 힌트를 켰습니다.' : '대답 힌트를 껐습니다.');
});

// ── 위치와 날씨 ──
/** 현재 위치를 기다리는 최대 시간. 권한 창에 답하는 시간도 들어간다. */
const LOCATE_TIMEOUT_MS = 30_000;
let foundPlaces: Place[] = [];

const showPlace = () => {
  if (!settings) return;
  dom.weatherEnabled.checked = settings.weatherEnabled;
  dom.placeCurrent.textContent = settings.place ? `위치: ${settings.place.name}` : '위치를 아직 정하지 않았습니다.';
};

const savePlaceSettings = async (patch: Partial<Settings>, message: string) => {
  if (!settings) return;
  try {
    await saveChange(current => ({ ...current, ...patch }));
    say(message);
  } catch (error) {
    showPlace();
    failed('위치 설정을 저장하지 못했습니다', error);
  }
};

dom.weatherEnabled.addEventListener('change', () => {
  const isOn = dom.weatherEnabled.checked;
  if (isOn && !settings?.place) say('날씨를 쓰려면 아래에서 위치를 정하세요.');
  void savePlaceSettings({ weatherEnabled: isOn }, isOn ? '위치와 날씨를 대화에 씁니다.' : '위치와 날씨를 대화에 쓰지 않습니다.');
});

const searchPlace = async () => {
  dom.placeSearch.disabled = true;
  try {
    foundPlaces = await searchPlaces(dom.placeQuery.value);
    dom.placeResults.replaceChildren(...foundPlaces.map((place, index) => new Option(place.name, String(index))));
    dom.placeResultsRow.hidden = foundPlaces.length === 0;
    say(foundPlaces.length ? `${foundPlaces.length}곳을 찾았습니다. 고른 뒤 "이 위치로"를 누르세요.` : '찾은 곳이 없습니다.', !foundPlaces.length);
  } catch (error) {
    failed('위치를 찾지 못했습니다', error);
  } finally {
    dom.placeSearch.disabled = false;
  }
};
dom.placeSearch.addEventListener('click', () => void searchPlace());
dom.placeQuery.addEventListener('keydown', event => {
  if (event.key === 'Enter') void searchPlace();
});
dom.placeSave.addEventListener('click', () => {
  const place = foundPlaces[Number(dom.placeResults.value)];
  if (!place) return;
  dom.placeResultsRow.hidden = true;
  void savePlaceSettings({ place, weatherEnabled: true }, `위치를 ${place.name}(으)로 정했습니다.`);
});

/** 좌표를 소수 둘째 자리로 줄인다(약 1km). 날씨에는 충분하고 정확한 위치는 남기지 않는다. */
const roundCoordinate = (value: number) => Math.round(value * 100) / 100;

dom.placeLocate.addEventListener('click', () => {
  if (!navigator.geolocation) {
    say('이 화면에서는 현재 위치를 쓸 수 없습니다. 도시를 찾아 고르세요.', true);
    return;
  }
  dom.placeLocate.disabled = true;
  say('현재 위치를 확인하는 중…');
  navigator.geolocation.getCurrentPosition(
    position => {
      dom.placeLocate.disabled = false;
      const latitude = roundCoordinate(position.coords.latitude);
      const longitude = roundCoordinate(position.coords.longitude);
      const place: Place = { name: `현재 위치 (${latitude}, ${longitude})`, latitude, longitude };
      void savePlaceSettings({ place, weatherEnabled: true }, '현재 위치로 정했습니다.');
    },
    error => {
      dom.placeLocate.disabled = false;
      const reason = error.code === error.PERMISSION_DENIED
        ? '위치 권한이 없습니다. 시스템 설정 › 개인정보 보호 및 보안 › 위치 서비스에서 이 앱을 허용하거나, 도시를 찾아 고르세요.'
        : '현재 위치를 알 수 없습니다. 도시를 찾아 고르세요.';
      say(reason, true);
    },
    { timeout: LOCATE_TIMEOUT_MS, maximumAge: 10 * 60_000 },
  );
});

// ── 후리가나 ──
dom.furiganaEnabled.checked = isFuriganaOn();
dom.furiganaEnabled.addEventListener('change', () => {
  storeFurigana(dom.furiganaEnabled.checked);
  void tellWidget(FURIGANA_CHANGED);
  say(dom.furiganaEnabled.checked ? '일본어 한자에 읽는 법을 붙입니다.' : '후리가나를 껐습니다.');
});

dom.costEnabled.checked = isCostOn();
dom.costEnabled.addEventListener('change', () => {
  storeCostOn(dom.costEnabled.checked);
  void tellWidget(COST_CHANGED);
  say(dom.costEnabled.checked ? '대화 상자에 이번 대화 비용을 보여 줍니다.' : '비용 표시를 껐습니다.');
});

// ── 먼저 말 걸기 ──
/** 처음 켤 때 넣어 두는 간격(분). */
const DEFAULT_NUDGE_MINUTES = 30;

const showNudge = () => {
  const minutes = storedNudgeMinutes();
  const shown = minutes ?? DEFAULT_NUDGE_MINUTES;
  dom.nudgeEnabled.checked = minutes !== null;
  dom.nudgeHours.value = String(Math.floor(shown / 60));
  dom.nudgeMinutes.value = String(shown % 60);
  dom.nudgeHours.disabled = minutes === null;
  dom.nudgeMinutes.disabled = minutes === null;
};

const saveNudge = () => {
  if (!dom.nudgeEnabled.checked) {
    storeNudgeMinutes(null);
    showNudge();
    void tellWidget(NUDGE_CHANGED);
    say('먼저 말 걸기를 껐습니다.');
    return;
  }
  const minutes = nudgeMinutesFrom(Number(dom.nudgeHours.value || 0), Number(dom.nudgeMinutes.value || 0));
  if (typeof minutes === 'string') {
    say(minutes, true);
    return;
  }
  storeNudgeMinutes(minutes);
  showNudge();
  void tellWidget(NUDGE_CHANGED);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const label = [hours ? `${hours}시간` : '', rest ? `${rest}분` : ''].filter(Boolean).join(' ');
  say(`대화가 ${label} 동안 없으면 캐릭터가 먼저 말을 겁니다.`);
};

dom.nudgeEnabled.addEventListener('change', () => {
  // 켤 때는 지금 보이는 간격(처음이면 30분)으로 바로 저장한다.
  dom.nudgeHours.disabled = !dom.nudgeEnabled.checked;
  dom.nudgeMinutes.disabled = !dom.nudgeEnabled.checked;
  saveNudge();
});
dom.nudgeHours.addEventListener('change', saveNudge);
dom.nudgeMinutes.addEventListener('change', saveNudge);
showNudge();

// ── 정보와 업데이트 ──
let releaseUrl: string | null = null;

const runUpdateCheck = async () => {
  dom.updateCheck.disabled = true;
  dom.updateOpen.hidden = true;
  dom.updateState.textContent = '확인하는 중…';
  try {
    const info = await checkUpdate();
    releaseUrl = info.url;
    dom.updateState.textContent = info.isNewer
      ? `새 버전 ${info.latest}이(가) 있습니다. 지금 버전은 ${info.current}입니다.`
      : `최신 버전입니다(${info.current}).`;
    dom.updateOpen.hidden = !info.isNewer;
  } catch (error) {
    dom.updateState.textContent = errorMessage(error);
    reportError('업데이트 확인 실패', error);
  } finally {
    dom.updateCheck.disabled = false;
  }
};
dom.updateCheck.addEventListener('click', () => void runUpdateCheck());
dom.updateOpen.addEventListener('click', () => {
  if (releaseUrl) openReleasePage(releaseUrl).catch((error: unknown) => failed('릴리스 페이지를 열지 못했습니다', error));
});
// 정보 탭의 링크. 주소는 Rust(open_about_link)가 정한 것만 열린다.
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-link]')) {
  button.addEventListener('click', () => {
    openAboutLink(button.dataset.link as AboutLink)
      .catch((error: unknown) => failed('링크를 열지 못했습니다', error));
  });
}
getVersion()
  .then(version => {
    dom.aboutVersion.textContent = `버전 ${version}`;
  })
  .catch((error: unknown) => reportError('버전을 읽지 못했습니다', error));

/** 메뉴의 "업데이트 확인…"으로 열리면 정보 탭을 보이고 바로 확인한다. */
const openTab = (tab: string) => {
  if (tab === 'update') {
    selectTab('about');
    void runUpdateCheck();
  } else if ((TABS as readonly string[]).includes(tab)) {
    selectTab(tab as (typeof TABS)[number]);
  }
};
listen<string>('settings-open-tab', event => openTab(event.payload))
  .catch((error: unknown) => reportError('탭 열기 알림 연결 실패', error));
if (location.hash) openTab(location.hash.slice(1));

// ── 시작 ─────────────────────────────────────────────
const load = async () => {
  const view = await getSettings();
  settings = view.settings;
  savedKeys = view.savedKeys;
  dom.provider.value = settings.provider;
  showProvider();
  showVoiceProvider();
  showSpeechStyle();
  showPlace();
  showAppIcon();
};

dom.provider.replaceChildren(
  ...PROVIDERS.map(provider => new Option(provider.label, provider.id)),
);
const styleOptions = (language?: Language) =>
  SPEECH_STYLES.filter(({ only }) => only?.language === language).map(({ id, label }) => new Option(label, id));
const styleGroup = (label: string, language: Language) => {
  const group = Object.assign(document.createElement('optgroup'), { label });
  group.append(...styleOptions(language));
  return group;
};
dom.speechStyle.replaceChildren(...styleOptions(), styleGroup('일본어 전용', 'ja'), styleGroup('영어 전용', 'en'));
dom.voiceOwner.replaceChildren(
  new Option('캐릭터', ''),
  ...SPEECH_STYLES.filter(({ only }) => only).map(({ id, label }) => new Option(`${styleName(label)} 전용`, id)),
);
dom.speakerGender.replaceChildren(...SPEAKER_GENDERS.map(({ id, label }) => new Option(label, id)));
dom.voiceProvider.replaceChildren(
  ...VOICE_PROVIDERS.map(({ id, label }) => new Option(id === 'soniox' ? `${label} (기본)` : label, id)),
);
// 목소리 표시는 음성 프로바이더 설정을 읽은 뒤에 한다.
load()
  .catch((error: unknown) => failed('설정을 불러오지 못했습니다', error))
  .then(showCharacters)
  .catch((error: unknown) => failed('캐릭터 목록을 불러오지 못했습니다', error));
