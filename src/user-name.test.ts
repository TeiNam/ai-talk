import { describe, expect, it } from 'vitest';
import { parseUserNames } from './user-name';

describe('parseUserNames', () => {
  it('keeps usable names per language and drops the rest', () => {
    const raw = JSON.stringify({
      en: { name: 'Alex', reading: 'Alex' },
      ja: { name: '泰南', reading: 'テナム' },
      ko: { name: '**', reading: '태남' },
      fr: { name: 'Jean' },
    });
    expect(parseUserNames(raw)).toEqual({
      en: { name: 'Alex', reading: null },
      ja: { name: '泰南', reading: 'テナム' },
    });
  });

  it('treats broken storage as empty', () => {
    expect(parseUserNames('not json')).toEqual({});
    expect(parseUserNames('null')).toEqual({});
    expect(parseUserNames(null)).toEqual({});
  });
});
