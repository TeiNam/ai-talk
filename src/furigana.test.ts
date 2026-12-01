import { expect, test } from 'vitest';
import { visibleSegments } from './furigana';

const sentence = [
  { text: '今日', reading: 'きょう' },
  { text: 'は' },
  { text: '駅', reading: 'えき' },
  { text: 'に行く' },
];

test('보이는 글자 수만큼만 남기고, 다 보인 한자에만 읽기를 붙인다', () => {
  expect(visibleSegments(sentence, 0)).toEqual([]);
  expect(visibleSegments(sentence, 1)).toEqual([{ text: '今' }]);
  expect(visibleSegments(sentence, 2)).toEqual([{ text: '今日', reading: 'きょう' }]);
  expect(visibleSegments(sentence, 4)).toEqual([{ text: '今日', reading: 'きょう' }, { text: 'は' }, { text: '駅', reading: 'えき' }]);
  expect(visibleSegments(sentence, 99)).toEqual(sentence);
});
