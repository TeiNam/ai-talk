import { beforeEach, expect, test } from 'vitest';
import {
  DEFAULT_LAYOUT, DEFAULT_THEME_ID, draggedLayout, windowWidthFor, storedLayout, storedTheme, storeLayout, storeTheme, themeById, THEMES,
} from './appearance';

// vitest는 node 환경이라 localStorage가 없다. 필요한 만큼만 흉내 낸다.
const memory = new Map<string, string>();
globalThis.localStorage = {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => void memory.set(key, value),
} as Storage;

beforeEach(() => memory.clear());

test('테마는 8가지이고 기본은 벚꽃이다', () => {
  expect(THEMES).toHaveLength(8);
  expect(new Set(THEMES.map(theme => theme.id)).size).toBe(8);
  expect(storedTheme().id).toBe(DEFAULT_THEME_ID);
  expect(themeById(DEFAULT_THEME_ID).label).toBe('벚꽃');
});

test('고른 테마를 기억하고, 모르는 값은 기본으로 돌린다', () => {
  storeTheme('mint');
  expect(storedTheme().id).toBe('mint');
  memory.set('dialogueTheme', 'gone');
  expect(storedTheme().id).toBe(DEFAULT_THEME_ID);
  storeTheme('nope');
  expect(memory.get('dialogueTheme')).toBe(DEFAULT_THEME_ID);
});

// 글자가 배경 위에서 읽히는지 WCAG 대비로 확인한다(배경 알파는 무시하고 불투명으로 본다).
const luminance = (color: string): number => {
  const hex = color.startsWith('#') ? color.slice(1) : '';
  const channels = hex
    ? [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16))
    : (color.match(/\d+/g) ?? []).slice(0, 3).map(Number);
  const [r, g, b] = channels.map(c => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
};

test('모든 테마의 글자가 배경과 4.5:1 이상 대비된다', () => {
  THEMES.forEach(({ id, colors }) => {
    expect(contrast(colors.text, colors.background), `${id} text`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.muted, colors.background), `${id} muted`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.tagText, colors.tagTo), `${id} tag`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.whoText, colors.muted), `${id} who`).toBeGreaterThanOrEqual(4.5);
  });
});

test('대화 상자 크기는 기본값이 지금 모양이고, 범위를 벗어나면 끝값으로 자른다', () => {
  expect(storedLayout()).toEqual(DEFAULT_LAYOUT);
  expect(DEFAULT_LAYOUT).toEqual({ fontSize: 16, widthPercent: 100, maxLines: 4 });
  storeLayout({ fontSize: 99, widthPercent: 10, maxLines: 7 });
  expect(storedLayout()).toEqual({ fontSize: 24, widthPercent: 100, maxLines: 7 });
  memory.set('dialogueLayout', '{broken');
  expect(storedLayout()).toEqual(DEFAULT_LAYOUT);
});

test('너비는 처음 크기가 최소, 두 배가 최대다', () => {
  expect(windowWidthFor(DEFAULT_LAYOUT)).toBe(420);
  expect(windowWidthFor({ ...DEFAULT_LAYOUT, widthPercent: 200 })).toBe(840);
});

test('손잡이를 끈 만큼 가운데 기준으로 넓어지고 줄 수가 는다', () => {
  // 오른쪽으로 105px 끌면 양쪽으로 105px씩 → 420+210=630 → 150%
  expect(draggedLayout(DEFAULT_LAYOUT, 105, 0, 24).widthPercent).toBe(150);
  expect(draggedLayout(DEFAULT_LAYOUT, 0, 48, 24).maxLines).toBe(6);
  // 범위를 넘으면 끝값
  expect(draggedLayout(DEFAULT_LAYOUT, -500, -500, 24)).toEqual({ ...DEFAULT_LAYOUT, widthPercent: 100, maxLines: 3 });
  expect(draggedLayout(DEFAULT_LAYOUT, 2000, 0, 24).widthPercent).toBe(200);
});
