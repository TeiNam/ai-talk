import { expect, test } from 'vitest';
import { splitEmotion } from './emotion';

test('앞의 감정 태그를 떼어 내고 나머지는 말로 둔다', () => {
  expect(splitEmotion('[happy] Oh, really?')).toEqual({ isDone: true, emotion: 'happy', text: 'Oh, really?' });
  expect(splitEmotion(' [Surprised]えっ、本当？')).toEqual({ isDone: true, emotion: 'surprised', text: 'えっ、本当？' });
});

test('태그가 조각 사이에 끊겨 오면 더 기다린다', () => {
  expect(splitEmotion('')).toEqual({ isDone: false });
  expect(splitEmotion('[hap')).toEqual({ isDone: false });
  expect(splitEmotion('[happy]')).toEqual({ isDone: true, emotion: 'happy', text: '' });
});

test('태그가 없거나 모르는 태그면 표정은 두고 글자는 새지 않게 한다', () => {
  expect(splitEmotion('Hello!')).toEqual({ isDone: true, emotion: null, text: 'Hello!' });
  expect(splitEmotion('[laugh] Haha')).toEqual({ isDone: true, emotion: null, text: 'Haha' });
});

test('괄호로 시작하는 긴 말은 태그로 보지 않는다', () => {
  const text = '[this is not a tag at all] ok';
  expect(splitEmotion(text)).toEqual({ isDone: true, emotion: null, text });
  const open = '[an unfinished bracket that goes on';
  expect(splitEmotion(open)).toEqual({ isDone: true, emotion: null, text: open });
});
