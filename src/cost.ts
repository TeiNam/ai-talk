/**
 * 이번 대화에 든 비용(USD). 공시 단가로 셈한 추정치라 실제 청구액과 조금 다를 수 있다.
 * 단가 확인: 2026-12-25, soniox.com/pricing, platform.claude.com/docs/en/about-claude/pricing
 */
export type Cost = { voice: number; ai: number; isVoiceUnknown: boolean; isAiUnknown: boolean };

/** 설정 창이 비용 표시를 켜고 끄면 대화 창에 알리는 이벤트. */
export const COST_CHANGED = 'cost-changed';
const COST_KEY = 'costOn';
/** 대화 창에 비용을 보일지. 기본은 켜짐. 두 창이 같은 저장소를 본다. */
export const isCostOn = (): boolean => localStorage.getItem(COST_KEY) !== 'off';
export const storeCostOn = (isOn: boolean): void => localStorage.setItem(COST_KEY, isOn ? 'on' : 'off');

export const NO_COST: Cost = { voice: 0, ai: 0, isVoiceUnknown: false, isAiUnknown: false };

const PER_MILLION = 1 / 1_000_000;
const SECONDS_PER_HOUR = 3600;
/** Soniox: 소리 1시간은 약 30,000토큰, 글자 하나는 약 0.3토큰. */
const AUDIO_TOKENS_PER_SECOND = 30_000 / SECONDS_PER_HOUR;
const TOKENS_PER_CHARACTER = 0.3;
const SONIOX_TEXT_USD = 4 * PER_MILLION;
const SONIOX_LISTEN_USD = 2 * PER_MILLION;
const SONIOX_SPEAK_USD = 21.5 * PER_MILLION;
/** Claude Haiku 5.5의 입력·출력 단가. 다른 모델은 단가를 모르는 것으로 둔다. */
const HAIKU = /claude-haiku-5-5/;
const HAIKU_INPUT_USD = 0.1 * PER_MILLION;
const HAIKU_OUTPUT_USD = 0.5 * PER_MILLION;
/** 전역(global.)이 아닌 Bedrock 지역 엔드포인트는 10% 비싸다. */
const REGIONAL_PREMIUM = 1.1;
const REGIONAL_PROFILE = /^(?!global\.)[a-z-]+\.anthropic\./;

export const listeningCost = (seconds: number): number => seconds * AUDIO_TOKENS_PER_SECOND * SONIOX_LISTEN_USD;
export const speakingCost = (seconds: number): number => seconds * AUDIO_TOKENS_PER_SECOND * SONIOX_SPEAK_USD;
export const voiceTextCost = (text: string): number => text.length * TOKENS_PER_CHARACTER * SONIOX_TEXT_USD;

/** 단가를 모르는 모델이면 null. */
export function aiCost(model: string, inputTokens: number, outputTokens: number): number | null {
  if (!HAIKU.test(model)) return null;
  const premium = REGIONAL_PROFILE.test(model) ? REGIONAL_PREMIUM : 1;
  return (inputTokens * HAIKU_INPUT_USD + outputTokens * HAIKU_OUTPUT_USD) * premium;
}

const usd = (amount: number): string => `$${amount.toFixed(3)}`;

export function costText(cost: Cost): string {
  const total = `이번 대화 약 ${usd(cost.voice + cost.ai)}${cost.isVoiceUnknown || cost.isAiUnknown ? ' 이상' : ''}`;
  const voice = cost.isVoiceUnknown ? '음성 –' : `Soniox ${usd(cost.voice)}`;
  return `${total} · ${voice} · AI ${cost.isAiUnknown ? '–' : usd(cost.ai)}`;
}

// 창마다 하나씩 있는 합계. 음성·AI 모듈이 쓴 만큼 더하고 대화 창이 보여 준다.
let current = NO_COST;
let notify: (cost: Cost) => void = () => {};
const update = (next: Cost) => {
  current = next;
  notify(current);
};

/** 비용이 바뀔 때마다 부른다. 지금 값으로 바로 한 번 부른다. */
export const watchCost = (listener: (cost: Cost) => void): void => {
  notify = listener;
  notify(current);
};
export const resetCost = (): void => update(NO_COST);
/** 금액을 모르면 null을 준다. */
export const spendVoice = (amount: number | null): void =>
  update(amount === null ? { ...current, isVoiceUnknown: true } : { ...current, voice: current.voice + amount });
export const spendAi = (amount: number | null): void =>
  update(amount === null ? { ...current, isAiUnknown: true } : { ...current, ai: current.ai + amount });
