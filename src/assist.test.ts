import { expect, test } from 'vitest';
import { isQuestion, parseHints } from './assist';

test('질문으로 끝났는지 반각·전각 물음표로 본다', () => {
  expect(isQuestion('What did you do today?')).toBe(true);
  expect(isQuestion('今日は何をしたの？')).toBe(true);
  expect(isQuestion('오늘 뭐 했어? 나는 카페 갔어!')).toBe(true);
  expect(isQuestion('I went to a cafe.')).toBe(false);
});

test('힌트 줄을 읽고 어긋난 줄은 버린다', () => {
  const text = [
    'positive|Yes, I loved it!|응, 정말 좋았어!',
    '2. negative | Not really. | 별로였어.',
    'some chatter',
    '* neutral|It was okay.|그냥 그랬어.',
    'positive|extra|넷째 줄',
  ].join('\n');
  expect(parseHints(text)).toEqual([
    { tone: 'positive', reply: 'Yes, I loved it!', meaning: '응, 정말 좋았어!' },
    { tone: 'negative', reply: 'Not really.', meaning: '별로였어.' },
    { tone: 'neutral', reply: 'It was okay.', meaning: '그냥 그랬어.' },
  ]);
});

test('뜻이 빠져도 대답은 보인다', () => {
  expect(parseHints('neutral|Maybe.')).toEqual([{ tone: 'neutral', reply: 'Maybe.', meaning: '' }]);
});
