import type { HistoryLine } from './backend';
import { toLanguage, type Language } from './conversation';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
/** Rust(chat.rs)의 평가 입력 한도와 같다. 넘으면 앞부분을 덜어 낸다. */
export const MAX_REVIEW_INPUT_CHARS = 30_000;

/** `2026-12-01-091530` → `12월 1일 (화) 09:15`. 형식이 다르면 그대로 둔다. */
export function sessionLabel(session: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})\d{2}$/.exec(session);
  if (!match) return session;
  const [, year, month, day, hour, minute] = match.map(Number);
  const weekday = WEEKDAYS[new Date(year ?? 0, (month ?? 1) - 1, day ?? 1).getDay()];
  return `${month}월 ${day}일 (${weekday}) ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** 사용자가 가장 많이 쓴 언어. 평가는 이 언어의 선생님 입장에서 한다. */
export function mainLanguage(lines: HistoryLine[]): Language {
  const counts = new Map<Language, number>();
  lines.filter(line => line.isUser).forEach(line => {
    const language = toLanguage(line.language);
    if (language) counts.set(language, (counts.get(language) ?? 0) + 1);
  });
  const [best] = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return best?.[0] ?? toLanguage(lines[0]?.language) ?? 'en';
}

/** 평가에 보낼 대화 글. 너무 길면 최근 대화 쪽을 남긴다. */
export function reviewInput(lines: HistoryLine[]): string {
  const rows = lines.map(line => `${line.isUser ? '나' : line.speaker}: ${line.text}`);
  const kept: string[] = [];
  let length = 0;
  for (const row of [...rows].reverse()) {
    if (length + row.length + 1 > MAX_REVIEW_INPUT_CHARS) break;
    kept.unshift(row);
    length += row.length + 1;
  }
  return kept.join('\n');
}
