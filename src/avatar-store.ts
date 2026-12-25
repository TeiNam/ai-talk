import { reportError } from './backend';
import { describeAvatar } from './character';
import type { SpeechStyle, VoiceProvider } from './providers';

/** Mesh Avatar Studio의 가져오기 한도와 같다. */
export const MAX_AVATAR_BYTES = 128 * 1024 * 1024;

const AVATAR_EXTENSION = '.mavatar';
const DATABASE = 'talk-with-ai';
const STORE = 'settings';
const CHARACTERS_KEY = 'characters';
const SELECTED_KEY = 'selected';
const VOICES_KEY = 'voices';
/** 기본 캐릭터의 id. 등록한 캐릭터는 UUID를 쓴다. */
export const DEFAULT_CHARACTER_ID = 'default';
/** 예전 버전은 캐릭터 하나만 이 키에 뒀다. */
const LEGACY_AVATAR_KEY = 'avatar';

/** 설정에서 등록한 캐릭터. 이름과 미리보기는 등록할 때 파일에서 한 번 읽어 둔다. */
export interface Character {
  id: string;
  name: string;
  file: Blob;
  thumbnail: Blob | null;
}

/** 고른 파일을 쓸 수 없는 이유. 문제가 없으면 null. 내용 검증은 아바타 런타임이 한다. */
export function avatarFileProblem(file: { name: string; size: number }): string | null {
  if (!file.name.toLowerCase().endsWith(AVATAR_EXTENSION)) return '.mavatar 파일만 쓸 수 있습니다.';
  if (file.size === 0) return '빈 파일입니다.';
  if (file.size > MAX_AVATAR_BYTES) return '파일이 너무 큽니다(최대 128MB).';
  return null;
}

const request = <T>(pending: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    pending.onsuccess = () => resolve(pending.result);
    pending.onerror = () => reject(pending.error ?? new Error('저장소를 열 수 없습니다'));
  });

// 캐릭터 파일은 웹뷰의 IndexedDB에 통째로 둔다. 앱을 다시 켜도 남는다.
const withStore = async <T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const opening = indexedDB.open(DATABASE, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
  const database = await request(opening);
  try {
    return await request(run(database.transaction(STORE, mode).objectStore(STORE)));
  } finally {
    database.close();
  }
};

const read = (key: string): Promise<unknown> => withStore('readonly', store => store.get(key));
const write = (key: string, value: unknown) => withStore('readwrite', store => store.put(value, key));
const remove = (key: string) => withStore('readwrite', store => store.delete(key));

const isCharacter = (value: unknown): value is Character =>
  typeof value === 'object' && value !== null && typeof (value as Character).id === 'string'
  && typeof (value as Character).name === 'string' && (value as Character).file instanceof Blob;

const storedCharacters = async (): Promise<Character[]> => {
  const saved = await read(CHARACTERS_KEY);
  return Array.isArray(saved) ? saved.filter(isCharacter) : [];
};

/** 예전 단일 캐릭터를 목록으로 옮기고 골라 둔다. 못 쓰는 파일이면 버린다. */
const migrateLegacyAvatar = async (): Promise<void> => {
  const legacy = await read(LEGACY_AVATAR_KEY);
  if (!(legacy instanceof Blob)) return;
  try {
    const added = await addCharacter(legacy);
    await selectCharacter(added.id);
  } catch (error) {
    reportError('예전 캐릭터를 옮기지 못해 버립니다', error);
  } finally {
    await remove(LEGACY_AVATAR_KEY);
  }
};

export async function listCharacters(): Promise<Character[]> {
  await migrateLegacyAvatar();
  return storedCharacters();
}

/** 파일을 검증하고 등록한다. 쓸 수 없는 파일이면 던진다. */
export async function addCharacter(file: Blob): Promise<Character> {
  const character: Character = { id: crypto.randomUUID(), ...(await describeAvatar(file)), file };
  await write(CHARACTERS_KEY, [...(await storedCharacters()), character]);
  return character;
}

/** 등록을 지운다. 쓰던 캐릭터였으면 기본 캐릭터로 돌아간다. */
export async function removeCharacter(id: string): Promise<void> {
  await write(CHARACTERS_KEY, (await storedCharacters()).filter(character => character.id !== id));
  // shortcut: 프로바이더 서버에 올린 목소리는 지우지 않는다. 쌓이는 게 문제가 되면 삭제 API를 부른다.
  const { [id]: _removed, ...rest } = await storedVoices();
  await write(VOICES_KEY, rest);
  if ((await selectedCharacterId()) === id) await selectCharacter(null);
}

/** 쓸 캐릭터를 고른다. null이면 기본 캐릭터. */
export async function selectCharacter(id: string | null): Promise<void> {
  await (id ? write(SELECTED_KEY, id) : remove(SELECTED_KEY));
}

/** 고른 캐릭터의 id. 기본 캐릭터이거나 고른 캐릭터가 지워졌으면 null. */
export async function selectedCharacterId(): Promise<string | null> {
  const [characters, id] = await Promise.all([listCharacters(), read(SELECTED_KEY)]);
  return characters.some(character => character.id === id) ? (id as string) : null;
}

/** 고른 캐릭터의 파일. 기본 캐릭터면 null. */
export async function loadSavedAvatar(): Promise<Blob | null> {
  const [characters, id] = await Promise.all([listCharacters(), read(SELECTED_KEY)]);
  return characters.find(character => character.id === id)?.file ?? null;
}

// ── 캐릭터 목소리 ── 주인(캐릭터 id 또는 전용 말투) → 프로바이더별로 등록한 목소리. 목소리 ID는 프로바이더마다 다르다.

/** 등록한 목소리. fileName은 화면에 보여 주기 위한 원래 파일 이름이다. */
export interface CharacterVoice {
  id: string;
  fileName: string;
}

/** 전용 말투(갸루 등)에 따로 지정한 목소리의 주인 id. 캐릭터 id(UUID, default)와 겹치지 않는다. */
export const styleVoiceOwner = (style: SpeechStyle): string => `style:${style}`;

type VoiceMap = Record<string, Partial<Record<VoiceProvider, CharacterVoice>>>;

const storedVoices = async (): Promise<VoiceMap> => {
  const saved = await read(VOICES_KEY);
  return typeof saved === 'object' && saved !== null ? (saved as VoiceMap) : {};
};

/** 이 주인이 프로바이더에 등록한 목소리. 없으면 null. */
export async function characterVoice(owner: string, provider: VoiceProvider): Promise<CharacterVoice | null> {
  const voice = (await storedVoices())[owner]?.[provider];
  return voice && typeof voice.id === 'string' ? voice : null;
}

/** 목소리를 저장한다. null이면 지워서 기본 목소리로 돌아간다. */
export async function setCharacterVoice(
  characterId: string,
  provider: VoiceProvider,
  voice: CharacterVoice | null,
): Promise<void> {
  const voices = await storedVoices();
  const { [provider]: _old, ...others } = voices[characterId] ?? {};
  const next = voice ? { ...others, [provider]: voice } : others;
  await write(VOICES_KEY, { ...voices, [characterId]: next });
}

/** 지금 고른 캐릭터의 id. 기본 캐릭터면 DEFAULT_CHARACTER_ID. */
export async function currentCharacterId(): Promise<string> {
  return (await selectedCharacterId()) ?? DEFAULT_CHARACTER_ID;
}
