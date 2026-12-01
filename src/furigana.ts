import { furigana, type RubySegment } from './backend';

/** 설정 창이 후리가나 켜기/끄기를 바꾸면 대화 창에 알리는 이벤트. */
export const FURIGANA_CHANGED = 'furigana-changed';

const FURIGANA_KEY = 'furigana';

export type { RubySegment };

/** 기본은 켜짐. 두 창이 같은 저장소를 본다. */
export const isFuriganaOn = (): boolean => localStorage.getItem(FURIGANA_KEY) !== 'off';
export const storeFurigana = (isOn: boolean): void => localStorage.setItem(FURIGANA_KEY, isOn ? 'on' : 'off');

/**
 * 앞에서부터 count 글자(UTF-16 길이, visibleReply와 같은 단위)만 남긴다.
 * 한자 덩어리가 중간에 잘리면 다 보일 때까지 읽기는 붙이지 않는다.
 */
export function visibleSegments(segments: RubySegment[], count: number): RubySegment[] {
  const result: RubySegment[] = [];
  let left = count;
  for (const segment of segments) {
    if (left <= 0) break;
    if (segment.text.length <= left) {
      result.push(segment);
    } else {
      result.push({ text: segment.text.slice(0, left) });
    }
    left -= segment.text.length;
  }
  return result;
}

// 같은 글을 다시 묻지 않게 최근 결과를 기억한다. 대화 목록 창이 지난 대화의 줄을 한꺼번에 묻기도 해서 넉넉히 둔다.
const MAX_CACHED = 200;
const cache = new Map<string, RubySegment[]>();
const pending = new Set<string>();

/**
 * 읽기를 붙인 조각. 아직 없으면 null을 돌려주고 Rust에 물어 둔다. 답이 오면 onReady를 부른다.
 * 실패하면 그 글은 읽기 없이 보인다.
 */
export function rubySegments(text: string, onReady: () => void): RubySegment[] | null {
  const cached = cache.get(text);
  if (cached) return cached;
  if (!pending.has(text)) {
    pending.add(text);
    furigana(text)
      .catch(() => [{ text }])
      .then(segments => {
        pending.delete(text);
        cache.set(text, segments);
        if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value as string);
        onReady();
      });
  }
  return null;
}

/** 조각을 <ruby>로 그린다. 읽기 없는 조각은 글자 그대로 둔다. */
export function renderRuby(element: HTMLElement, segments: RubySegment[]): void {
  element.replaceChildren(
    ...segments.map(({ text, reading }) => {
      if (!reading) return document.createTextNode(text);
      const ruby = document.createElement('ruby');
      const rt = document.createElement('rt');
      rt.textContent = reading;
      ruby.append(text, rt);
      return ruby;
    }),
  );
}
