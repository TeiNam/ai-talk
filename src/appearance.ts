/** 설정 창이 대화 상자 테마를 바꾸면 대화 창에 알리는 이벤트. */
export const DIALOGUE_THEME_CHANGED = 'dialogue-theme-changed';

/** 대화 상자에 쓰는 색. 글자색은 배경과 4.5:1 이상이 되게 골랐다. */
export interface ThemeColors {
  background: string;
  border: string;
  /** 이름표는 위→아래 그라데이션이다. */
  tagFrom: string;
  tagTo: string;
  tagText: string;
  text: string;
  /** 내 말 줄, 상태 문구, "나" 꼬리표 바탕. */
  muted: string;
  /** "나" 꼬리표 글자. */
  whoText: string;
  /** 대화 중인 마이크, 포커스 테두리. */
  accent: string;
  danger: string;
}

export interface DialogueTheme {
  id: string;
  label: string;
  colors: ThemeColors;
}

export const DEFAULT_THEME_ID = 'pink';

export const THEMES: DialogueTheme[] = [
  {
    id: 'pink', label: '벚꽃',
    colors: {
      background: 'rgba(34, 22, 44, 0.88)', border: 'rgba(255, 190, 220, 0.85)',
      tagFrom: '#ffd3e6', tagTo: '#ffb3d1', tagText: '#3a1d33',
      text: '#fdf6fb', muted: '#c9b8d6', whoText: '#2a2033', accent: '#ffb3d1', danger: '#ffb0b0',
    },
  },
  {
    id: 'mint', label: '민트',
    colors: {
      background: 'rgba(14, 38, 42, 0.9)', border: '#8fe3d6',
      tagFrom: '#d2f7ef', tagTo: '#8fe3d6', tagText: '#0f3a35',
      text: '#effcf9', muted: '#a9cfc9', whoText: '#0f3a35', accent: '#8fe3d6', danger: '#ffb0b0',
    },
  },
  {
    id: 'night', label: '밤하늘',
    colors: {
      background: 'rgba(18, 26, 52, 0.9)', border: '#9cc3ff',
      tagFrom: '#dce9ff', tagTo: '#9cc3ff', tagText: '#142347',
      text: '#f2f6ff', muted: '#b3c2de', whoText: '#142347', accent: '#9cc3ff', danger: '#ffb0b0',
    },
  },
  {
    id: 'sunset', label: '노을',
    colors: {
      background: 'rgba(48, 24, 18, 0.9)', border: '#ffb98a',
      tagFrom: '#ffe3cc', tagTo: '#ffb98a', tagText: '#4a2210',
      text: '#fff6ef', muted: '#e0bfa9', whoText: '#4a2210', accent: '#ffb98a', danger: '#ffb0b0',
    },
  },
  {
    id: 'forest', label: '숲',
    colors: {
      background: 'rgba(22, 38, 24, 0.9)', border: '#a8d8a0',
      tagFrom: '#ddf3d7', tagTo: '#a8d8a0', tagText: '#1e3a1c',
      text: '#f3fbf1', muted: '#b9d1b4', whoText: '#1e3a1c', accent: '#a8d8a0', danger: '#ffb0b0',
    },
  },
  {
    id: 'mono', label: '흑백',
    colors: {
      background: 'rgba(18, 18, 20, 0.9)', border: '#e6e6e6',
      tagFrom: '#ffffff', tagTo: '#d9d9d9', tagText: '#1a1a1a',
      text: '#fafafa', muted: '#b5b5b5', whoText: '#1a1a1a', accent: '#ffffff', danger: '#ffb0b0',
    },
  },
  {
    id: 'cream', label: '크림',
    colors: {
      background: 'rgba(255, 249, 240, 0.95)', border: '#e0a96d',
      tagFrom: '#f8cf9f', tagTo: '#e0a96d', tagText: '#3d2410',
      text: '#3a2a1c', muted: '#6f5a46', whoText: '#fff9f0', accent: '#b8611a', danger: '#b3261e',
    },
  },
  {
    id: 'lavender', label: '라벤더',
    colors: {
      background: 'rgba(246, 242, 255, 0.95)', border: '#a98be0',
      tagFrom: '#ddd0ff', tagTo: '#b59cf0', tagText: '#2a1b4d',
      text: '#2b2340', muted: '#61587a', whoText: '#f6f2ff', accent: '#6f48c9', danger: '#b3261e',
    },
  },
];

const THEME_KEY = 'dialogueTheme';

/** 없는 id면 기본 테마. */
export function themeById(id: string | null): DialogueTheme {
  return THEMES.find(theme => theme.id === id) ?? (THEMES[0] as DialogueTheme);
}

/** 저장한 테마. 두 창이 같은 저장소를 본다. */
export function storedTheme(): DialogueTheme {
  return themeById(localStorage.getItem(THEME_KEY));
}

export function storeTheme(id: string): void {
  localStorage.setItem(THEME_KEY, themeById(id).id);
}

/** CSS 변수 이름. styles.css와 settings.css의 미리보기가 같은 이름을 쓴다. */
const VARIABLES: Record<keyof ThemeColors, string> = {
  background: '--dlg-bg', border: '--dlg-border', tagFrom: '--tag-from', tagTo: '--tag-to',
  tagText: '--tag-text', text: '--dlg-text', muted: '--dlg-muted', whoText: '--who-text',
  accent: '--dlg-accent', danger: '--dlg-danger',
};

/** 테마 색을 요소의 CSS 변수로 넣는다. 대화 창은 루트에, 설정 창은 미리보기 카드마다 넣는다. */
export function applyTheme(element: HTMLElement, theme: DialogueTheme): void {
  (Object.keys(VARIABLES) as (keyof ThemeColors)[]).forEach(key => {
    element.style.setProperty(VARIABLES[key], theme.colors[key]);
  });
}

// ── 대화 상자 크기와 글자 ── 기본값은 지금 모양이다.
export const DIALOGUE_LAYOUT_CHANGED = 'dialogue-layout-changed';

export interface DialogueLayout {
  /** 캐릭터 대사 글자 크기(px). 내 말 줄은 이것의 3/4로 따라간다. */
  fontSize: number;
  /** 처음 크기 대비 대화 상자 너비(%). 100이 처음 크기, 200이 두 배. 창도 같이 넓어진다. */
  widthPercent: number;
  /** 캐릭터 대사 칸의 높이(줄 수). 넘치면 스크롤한다. 높이가 고정이라 대화 중에 창이 들썩이지 않는다. */
  maxLines: number;
}

type Range = { min: number; max: number; fallback: number };
export const LAYOUT_RANGES: Record<keyof DialogueLayout, Range> = {
  fontSize: { min: 12, max: 24, fallback: 16 },
  widthPercent: { min: 100, max: 200, fallback: 100 },
  maxLines: { min: 3, max: 10, fallback: 4 },
};

export const DEFAULT_LAYOUT: DialogueLayout = {
  fontSize: LAYOUT_RANGES.fontSize.fallback,
  widthPercent: LAYOUT_RANGES.widthPercent.fallback,
  maxLines: LAYOUT_RANGES.maxLines.fallback,
};

const LAYOUT_KEY = 'dialogueLayout';

const clampTo = ({ min, max, fallback }: Range, value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(max, Math.max(min, value))) : fallback;

/** 저장한 크기. 없거나 이상한 값은 기본값, 범위를 벗어나면 끝값. */
export function storedLayout(): DialogueLayout {
  let saved: Partial<Record<keyof DialogueLayout, unknown>> = {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}');
    if (typeof parsed === 'object' && parsed !== null) saved = parsed;
  } catch {
    // 깨진 값은 기본값으로 돌린다.
  }
  return {
    fontSize: clampTo(LAYOUT_RANGES.fontSize, saved.fontSize),
    widthPercent: clampTo(LAYOUT_RANGES.widthPercent, saved.widthPercent),
    maxLines: clampTo(LAYOUT_RANGES.maxLines, saved.maxLines),
  };
}

export function storeLayout(layout: DialogueLayout): void {
  localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
}

/** 글자 크기와 줄 수를 CSS 변수로 넣는다(styles.css가 읽는다). 너비는 창 크기로 정한다. */
export function applyLayout(element: HTMLElement, layout: DialogueLayout): void {
  element.style.setProperty('--chat-font', `${layout.fontSize}px`);
  element.style.setProperty('--reply-lines', String(layout.maxLines));
}

/** tauri.conf.json의 위젯 창 너비(논리 px). 너비 100%일 때 창 너비이고 캐릭터 캔버스 너비다. */
export const BASE_WINDOW_WIDTH = 420;

export const windowWidthFor = (layout: DialogueLayout): number =>
  Math.round((BASE_WINDOW_WIDTH * layout.widthPercent) / 100);

/**
 * 오른쪽 아래 손잡이를 끈 만큼 크기를 바꾼다. 대화 상자는 가운데 기준이라 오른쪽 모서리가 dx만큼 가면
 * 너비는 2dx만큼 는다. 아래로 끌면 위쪽으로 줄 수가 는다(상자가 창 아래에 붙어 있다).
 */
export function draggedLayout(start: DialogueLayout, dx: number, dy: number, lineHeight: number): DialogueLayout {
  const width = windowWidthFor(start) + 2 * dx;
  return {
    ...start,
    widthPercent: clampTo(LAYOUT_RANGES.widthPercent, (width / BASE_WINDOW_WIDTH) * 100),
    maxLines: clampTo(LAYOUT_RANGES.maxLines, start.maxLines + dy / lineHeight),
  };
}
