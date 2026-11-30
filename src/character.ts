import { openAvatar } from 'mesh-avatar';
import { cleanName, displayName } from './format';

export const DEFAULT_AVATAR_URL = '/avatars/marin.mavatar';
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

/** 캐릭터의 원래 이름. 파일이 올바르지 않으면 던진다(검증 겸용). */
export async function originalName(file: Blob | null): Promise<string> {
  if (!file) return DEFAULT_CHARACTER_NAME;
  const opened = await openAvatar(file);
  try {
    return displayName(opened.manifest.name);
  } finally {
    opened.release();
  }
}
