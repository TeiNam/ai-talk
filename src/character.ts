import { openAvatar, unpackAvatar } from 'mesh-avatar';
import { cleanName, displayName } from './format';

// 저장소에 든 샘플 캐릭터. 빌드하면 앱 안에 함께 들어간다(Miko 이용 약관상 소프트웨어의 일부로 배포 가능).
import sampleAvatarUrl from '../samples/avatar/miko-qipao.mavatar?url';

/** 로컬에만 두는 기본 캐릭터(저장소에는 없다). 없으면 샘플 캐릭터를 쓴다. */
const LOCAL_AVATAR_URL = '/avatars/marin.mavatar';
/** 로컬 기본 캐릭터의 이름. 기본 캐릭터를 읽기 전 잠깐 보이는 이름이기도 하다. */
export const DEFAULT_CHARACTER_NAME = '마린';
/** 설정 창이 캐릭터나 이름을 바꾸면 대화 창에 알리는 이벤트. */
export const CHARACTER_CHANGED = 'character-changed';
/** 이름만 바뀌었을 때. 아바타를 다시 불러올 필요가 없다. */
export const NAME_CHANGED = 'character-name-changed';
export const SETTINGS_CHANGED = 'settings-changed';

const NAME_KEY = 'characterName';

/** 설정에서 정한 이름. 없으면 null. 두 창이 같은 저장소를 본다. */
export function storedName(): string | null {
  return cleanName(localStorage.getItem(NAME_KEY) ?? '');
}

/** 이름을 저장한다. null이면 지워서 캐릭터의 원래 이름으로 돌아간다. */
export function storeName(name: string | null): void {
  if (name) localStorage.setItem(NAME_KEY, name);
  else localStorage.removeItem(NAME_KEY);
}

/** 매니페스트에 미리보기 그림이 없으면 Studio가 넣는 원본 그림을 쓴다. */
const FALLBACK_THUMBNAIL = 'source.png';

export interface AvatarInfo {
  name: string;
  thumbnail: Blob | null;
}

/** 캐릭터의 원래 이름과 미리보기 그림. 파일이 올바르지 않으면 던진다(검증 겸용). */
export async function describeAvatar(file: Blob): Promise<AvatarInfo> {
  const opened = await openAvatar(file);
  try {
    const files = unpackAvatar(new Uint8Array(await file.arrayBuffer()));
    const picture = files[opened.manifest.thumbnail ?? FALLBACK_THUMBNAIL];
    return {
      name: displayName(opened.manifest.name),
      thumbnail: picture ? new Blob([new Uint8Array(picture)]) : null,
    };
  } finally {
    opened.release();
  }
}

export type DefaultCharacter = { file: Blob; name: string };

/** .mavatar는 ZIP이다. 개발 서버는 없는 파일에 index.html을 주므로 앞 두 바이트(PK)로 진짜 파일인지 본다. */
const fetchAvatar = async (url: string): Promise<Blob | null> => {
  const response = await fetch(url);
  if (!response.ok) return null;
  const blob = await response.blob();
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  return head[0] === 0x50 && head[1] === 0x4b ? blob : null;
};

let defaultCharacterLoad: Promise<DefaultCharacter> | null = null;

/** 기본 캐릭터. 로컬 파일이 있으면 그것을, 없으면 샘플(Miko)을 쓴다. 한 번 읽으면 기억한다. */
export function defaultCharacter(): Promise<DefaultCharacter> {
  defaultCharacterLoad ??= (async () => {
    const local = await fetchAvatar(LOCAL_AVATAR_URL).catch(() => null);
    if (local) return { file: local, name: DEFAULT_CHARACTER_NAME };
    const sample = await fetchAvatar(sampleAvatarUrl);
    if (!sample) throw new Error('기본 캐릭터 파일을 찾지 못했습니다');
    return { file: sample, name: (await describeAvatar(sample)).name };
  })();
  defaultCharacterLoad.catch(() => {
    defaultCharacterLoad = null; // 실패했으면 다음에 다시 읽어 본다.
  });
  return defaultCharacterLoad;
}
