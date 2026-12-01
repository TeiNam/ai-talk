import { expect, test } from 'vitest';
import type { HistoryLine } from './backend';
import { mainLanguage, MAX_REVIEW_INPUT_CHARS, reviewInput, sessionLabel } from './history-model';

const line = (isUser: boolean, text: string, language: HistoryLine['language'] = 'en'): HistoryLine => ({
  time: '09:00:00', language, speaker: isUser ? '나' : 'Marin', isUser, text,
});

test('세션 이름을 읽기 좋은 날짜로 바꾼다', () => {
  expect(sessionLabel('2026-12-01-091530')).toBe('12월 1일 (화) 09:15');
  expect(sessionLabel('oops')).toBe('oops');
});

test('사용자가 가장 많이 쓴 언어를 고른다', () => {
  expect(mainLanguage([line(true, 'a', 'ja'), line(true, 'b', 'ja'), line(true, 'c', 'en'), line(false, 'd', 'en')])).toBe('ja');
  expect(mainLanguage([line(false, 'hi', 'ko')])).toBe('ko');
});

test('평가 글은 화자와 말을 잇고, 길면 최근 쪽을 남긴다', () => {
  expect(reviewInput([line(false, 'Hi!'), line(true, 'I goed home.')])).toBe('Marin: Hi!\n나: I goed home.');
  const long = Array.from({ length: 400 }, (_, i) => line(true, `${i} ${'x'.repeat(100)}`));
  const text = reviewInput(long);
  expect(text.length).toBeLessThanOrEqual(MAX_REVIEW_INPUT_CHARS);
  expect(text.endsWith(`399 ${'x'.repeat(100)}`)).toBe(true);
});
