import { expect, test } from 'vitest';
import { parseInline, parseMarkdown } from './markdown';

test('제목, 목록, 문단을 나눈다', () => {
  const blocks = parseMarkdown('## 문법\n- I goed → **I went**\n- 2번째\n\n좋아요!');
  expect(blocks).toEqual([
    { kind: 'heading', inlines: [{ text: '문법', isBold: false }] },
    {
      kind: 'list',
      items: [
        [{ text: 'I goed → ', isBold: false }, { text: 'I went', isBold: true }],
        [{ text: '2번째', isBold: false }],
      ],
    },
    { kind: 'paragraph', inlines: [{ text: '좋아요!', isBold: false }] },
  ]);
});

test('HTML처럼 보이는 글도 글자 그대로 둔다', () => {
  expect(parseInline('<img src=x onerror=alert(1)>')).toEqual([{ text: '<img src=x onerror=alert(1)>', isBold: false }]);
});

test('번호 목록도 목록으로 읽는다', () => {
  expect(parseMarkdown('1. 하나\n2) 둘')).toEqual([
    { kind: 'list', items: [[{ text: '하나', isBold: false }], [{ text: '둘', isBold: false }]] },
  ]);
});
