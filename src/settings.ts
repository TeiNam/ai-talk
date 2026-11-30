import { emit } from '@tauri-apps/api/event';
import { avatarFileProblem, clearSavedAvatar, loadSavedAvatar, saveAvatar } from './avatar-store';
import { errorMessage, getSettings, reportError, saveSettings, setSecret } from './backend';
import { CHARACTER_CHANGED, NAME_CHANGED, originalName, storedName, storeName } from './character';
import { cleanName } from './format';
import { providerInfo, PROVIDERS, type Provider, type Settings } from './providers';

const SONIOX_KEY = 'soniox';
const TABS = ['character', 'voice', 'model'] as const;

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
  characterReset: element<HTMLButtonElement>('character-reset'),
  sonioxKey: element<HTMLInputElement>('soniox-key'),
  sonioxSave: element<HTMLButtonElement>('soniox-save'),
  sonioxDelete: element<HTMLButtonElement>('soniox-delete'),
  sonioxState: element<HTMLParagraphElement>('soniox-state'),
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
  model: element<HTMLInputElement>('model'),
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
const selectTab = (selected: (typeof TABS)[number]) => {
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

const showName = async () => {
  const saved = await loadSavedAvatar().catch(() => null);
  const original = await originalName(saved).catch(() => '');
  dom.characterName.value = storedName() ?? original;
};

dom.characterName.addEventListener('change', async () => {
  storeName(cleanName(dom.characterName.value));
  await showName();
  await tellWidget(NAME_CHANGED);
  say('이름을 바꿨습니다.');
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
  try {
    await originalName(file); // 열어 보고 올바른 아바타 파일인지 확인한다.
    await saveAvatar(file);
    storeName(null); // 새 캐릭터는 자기 이름으로 시작한다.
    await showName();
    await tellWidget(CHARACTER_CHANGED);
    say('캐릭터를 바꿨습니다.');
  } catch (error) {
    failed('이 파일은 쓸 수 없습니다', error);
  }
});
dom.characterReset.addEventListener('click', async () => {
  try {
    await clearSavedAvatar();
    storeName(null);
    await showName();
    await tellWidget(CHARACTER_CHANGED);
    say('기본 캐릭터로 돌아갔습니다.');
  } catch (error) {
    failed('기본 캐릭터로 돌리지 못했습니다', error);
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

dom.sonioxSave.addEventListener('click', () => saveKeyFrom(SONIOX_KEY, dom.sonioxKey));
dom.sonioxDelete.addEventListener('click', () => void storeKey(SONIOX_KEY, dom.sonioxKey, ''));
dom.providerKeySave.addEventListener('click', () => saveKeyFrom(dom.provider.value, dom.providerKey));
dom.providerKeyDelete.addEventListener('click', () => void storeKey(dom.provider.value, dom.providerKey, ''));

const showKeyStates = () => {
  dom.sonioxState.textContent = keyState(SONIOX_KEY);
  dom.providerKeyState.textContent = keyState(dom.provider.value);
};

const refreshKeys = async () => {
  savedKeys = (await getSettings()).savedKeys;
  showKeyStates();
};

// ── AI 모델 ───────────────────────────────────────────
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
  dom.model.value = settings.models[provider] ?? '';
  dom.providerKey.value = '';
  showKeyStates();
};
dom.provider.addEventListener('change', showProvider);

dom.modelSave.addEventListener('click', async () => {
  if (!settings) return;
  const provider = dom.provider.value as Provider;
  const { kind, label } = providerInfo(provider);
  const next: Settings = {
    ...settings,
    provider,
    models: { ...settings.models, [provider]: dom.model.value },
    ...(kind === 'bedrock' ? { awsProfile: dom.awsProfile.value, awsRegion: dom.awsRegion.value } : {}),
    ...(provider === 'ollama' ? { ollamaUrl: dom.localUrl.value } : {}),
    ...(provider === 'lmstudio' ? { lmstudioUrl: dom.localUrl.value } : {}),
  };
  try {
    await saveSettings(next);
    await load();
    say(`저장했습니다. 지금 쓰는 프로바이더: ${label}`);
  } catch (error) {
    failed('설정을 저장하지 못했습니다', error);
  }
});

// ── 시작 ─────────────────────────────────────────────
const load = async () => {
  const view = await getSettings();
  settings = view.settings;
  savedKeys = view.savedKeys;
  dom.provider.value = settings.provider;
  showProvider();
};

dom.provider.replaceChildren(
  ...PROVIDERS.map(provider => new Option(provider.label, provider.id)),
);
load().catch((error: unknown) => failed('설정을 불러오지 못했습니다', error));
showName().catch((error: unknown) => failed('캐릭터 이름을 불러오지 못했습니다', error));
