export const DEFAULT_SPEED = 1;
/** 답변 말하기 속도 범위(배). Soniox(0.7~1.3)와 Grok(0.7~1.5)이 함께 받는 범위다. */
export const MIN_SPEED = 0.7;
export const MAX_SPEED = 1.3;
/** 슬라이더 한 칸. */
export const SPEED_STEP = 0.05;
const SPEED_KEY = 'speechSpeed';

/** 저장한 말하기 속도(배). 없거나 이상하면 1.0, 범위를 벗어나면 끝값. 두 창이 같은 저장소를 본다. */
export function storedSpeed(): number {
  const saved = Number(localStorage.getItem(SPEED_KEY) ?? Number.NaN);
  if (!Number.isFinite(saved)) return DEFAULT_SPEED;
  return Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, saved)) * 100) / 100;
}

export function storeSpeed(speed: number): void {
  localStorage.setItem(SPEED_KEY, String(Math.round(speed * 100) / 100));
}
