import { assistStream, errorMessage, type AssistKind } from './backend';
import { toLanguage, type Language } from './conversation';

/** 설정 창이 번역 언어나 힌트를 바꾸면 대화 창에 알리는 이벤트. */
export const ASSIST_CHANGED = 'assist-changed';

const TRANSLATE_KEY = 'translateOn';
const TARGET_KEY = 'translateTarget';
const HINTS_KEY = 'hintsOn';

/** 번역은 대화 창의 토글로, 번역 언어와 힌트는 설정에서 바꾼다. 둘 다 기본은 꺼짐. */
export const isTranslateOn = (): boolean => localStorage.getItem(TRANSLATE_KEY) === 'on';
export const storeTranslate = (isOn: boolean): void => localStorage.setItem(TRANSLATE_KEY, isOn ? 'on' : 'off');
export const translateTarget = (): Language => toLanguage(localStorage.getItem(TARGET_KEY)) ?? 'ko';
export const storeTranslateTarget = (target: Language): void => localStorage.setItem(TARGET_KEY, target);
export const isHintsOn = (): boolean => localStorage.getItem(HINTS_KEY) === 'on';
export const storeHints = (isOn: boolean): void => localStorage.setItem(HINTS_KEY, isOn ? 'on' : 'off');

/** 캐릭터가 질문으로 끝냈는지. 물음표(반각·전각)로 판단한다. */
export const isQuestion = (text: string): boolean => /[?？]/.test(text.trim().slice(-30));

export type HintTone = 'positive' | 'negative' | 'neutral';
export type Hint = { tone: HintTone; reply: string; meaning: string };
const TONES: HintTone[] = ['positive', 'negative', 'neutral'];

/**
 * `positive|<대답>|<뜻>` 줄들을 읽는다(prompt.rs의 형식). 형식이 어긋난 줄은 버린다.
 * 모델이 번호나 별표를 붙여도 읽히게 앞뒤를 다듬는다.
 */
export function parseHints(text: string): Hint[] {
  return text
    .split('\n')
    .map(line => line.replace(/^[\s*\-\d.)]+/, '').split('|').map(part => part.trim()))
    .flatMap(([tone, reply, meaning]) => {
      const known = TONES.find(candidate => candidate === tone?.toLowerCase());
      return known && reply ? [{ tone: known, reply, meaning: meaning ?? '' }] : [];
    })
    .slice(0, TONES.length);
}

/** 보조 작업을 끝까지 받아 글을 모은다. 조각이 올 때마다 onText로 지금까지의 글을 준다. */
export function collectAssist(
  kind: AssistKind, language: Language, target: Language, text: string,
  handlers: { onText(text: string): void; onDone(text: string): void; onError(message: string): void },
): void {
  let collected = '';
  assistStream(kind, language, target, text, {
    onDelta: delta => {
      collected += delta;
      handlers.onText(collected);
    },
    onDone: () => handlers.onDone(collected),
    onError: message => handlers.onError(message),
  }).catch((error: unknown) => handlers.onError(errorMessage(error)));
}
