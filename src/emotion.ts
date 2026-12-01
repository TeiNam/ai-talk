/** 아바타 런타임(setEmotion)이 아는 감정. Rust 지시문(prompt.rs)의 태그 목록과 같다. */
export const EMOTIONS = ['happy', 'sad', 'angry', 'surprised', 'relaxed', 'neutral'] as const;
export type Emotion = (typeof EMOTIONS)[number];

/** 이 길이 안에 `]`가 없으면 태그가 아니라 그냥 말로 본다. */
const MAX_TAG_LENGTH = 16;
const TAG = /^\[([a-z]+)\]\s*/i;

export type EmotionSplit =
  | { isDone: false }
  | { isDone: true; emotion: Emotion | null; text: string };

const isEmotion = (value: string): value is Emotion => (EMOTIONS as readonly string[]).includes(value);

/**
 * 답변 앞부분에서 `[happy]` 같은 감정 태그를 떼어 낸다.
 * 아직 태그인지 알 수 없으면 isDone:false — 조각을 더 모아 다시 부른다.
 * 모르는 단어의 태그도 떼어 낸다(자막·TTS에 `[laugh]`가 새지 않게).
 */
export function splitEmotion(head: string): EmotionSplit {
  const start = head.trimStart();
  if (start === '') return { isDone: false };
  if (!start.startsWith('[')) return { isDone: true, emotion: null, text: head };
  const tag = TAG.exec(start);
  if (tag) {
    const word = (tag[1] ?? '').toLowerCase();
    return { isDone: true, emotion: isEmotion(word) ? word : null, text: start.slice(tag[0].length) };
  }
  const isStillOpen = !start.includes(']') && start.length <= MAX_TAG_LENGTH;
  return isStillOpen ? { isDone: false } : { isDone: true, emotion: null, text: head };
}
