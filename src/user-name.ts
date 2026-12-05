import type { Language } from './conversation';
import { LANGUAGES } from './conversation';
import { cleanName } from './format';

/** 캐릭터가 사용자를 부르는 이름. 연습 언어마다 따로 둔다. reading은 소리 내어 읽는 표기다. */
export interface UserName {
  name: string;
  reading: string | null;
}

export type UserNames = Partial<Record<Language, UserName>>;

const KEY = 'userNames';

/** 저장소의 값을 읽는다. 모양이 다르거나 쓸 수 없는 이름은 버린다. */
export function parseUserNames(raw: string | null): UserNames {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw ?? '{}');
  } catch {
    return {};
  }
  if (typeof parsed !== 'object' || parsed === null) return {};
  const source = parsed as Record<string, { name?: unknown; reading?: unknown } | undefined>;
  return Object.fromEntries(LANGUAGES.flatMap(language => {
    const entry = source[language];
    const name = cleanName(typeof entry?.name === 'string' ? entry.name : '');
    if (!name) return [];
    const reading = cleanName(typeof entry?.reading === 'string' ? entry.reading : '');
    return [[language, { name, reading: reading === name ? null : reading }]];
  }));
}

const storedAll = (): UserNames => parseUserNames(localStorage.getItem(KEY));

/** 이 언어로 대화할 때 부를 이름. 정하지 않았으면 null. */
export const storedUserName = (language: Language): UserName | null => storedAll()[language] ?? null;

/** 이름을 저장한다. 이름이 비면 그 언어의 이름을 지운다. 저장된 값을 돌려준다. */
export function storeUserName(language: Language, name: string, reading: string): UserName | null {
  const { [language]: _old, ...others } = storedAll();
  const cleaned = parseUserNames(JSON.stringify({ [language]: { name, reading } }))[language] ?? null;
  localStorage.setItem(KEY, JSON.stringify(cleaned ? { ...others, [language]: cleaned } : others));
  return cleaned;
}

/** 음성 인식이 잘 알아듣도록 넘길 이름들(모든 언어). */
export const userNameTerms = (): string[] =>
  [...new Set(Object.values(storedAll()).flatMap(user => [user.name, user.reading ?? '']).filter(Boolean))];
