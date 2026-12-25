import { expect, test } from 'vitest';
import { aiCost, costText, listeningCost, NO_COST, resetCost, speakingCost, spendAi, spendVoice, voiceTextCost, watchCost, type Cost } from './cost';

test('Soniox 공시 요금(시간당)과 맞는다', () => {
  // 듣기: 소리 $0.06 + 글자 약 15,000토큰 $0.06 = 시간당 $0.12
  expect(listeningCost(3600) + voiceTextCost('가'.repeat(50_000))).toBeCloseTo(0.12);
  // 말하기: 소리 $0.645 + 글자 약 15,000토큰 $0.06 = 시간당 약 $0.70
  expect(speakingCost(3600) + voiceTextCost('가'.repeat(50_000))).toBeCloseTo(0.705);
});

test('Haiku 5.5만 단가를 알고 지역 엔드포인트는 10% 더한다', () => {
  expect(aiCost('global.anthropic.claude-haiku-5-5', 1_000_000, 1_000_000)).toBeCloseTo(0.6);
  expect(aiCost('us.anthropic.claude-haiku-5-5-20260301-v1:0', 1_000_000, 1_000_000)).toBeCloseTo(0.66);
  expect(aiCost('global.anthropic.claude-sonnet-5-6', 1, 1)).toBeNull();
});

test('쓴 만큼 더하고 새 대화에서 0으로 돌아간다', () => {
  let shown: Cost = NO_COST;
  watchCost(cost => { shown = cost; });
  spendVoice(0.019);
  spendAi(0.0015);
  spendAi(0.0005);
  expect(costText(shown)).toBe('이번 대화 약 $0.021 · Soniox $0.019 · AI $0.002');
  resetCost();
  expect(shown).toEqual(NO_COST);
});

test('단가를 모르는 항목은 –로 보이고 합계는 이상으로 적는다', () => {
  expect(costText({ ...NO_COST, voice: 0.01, isAiUnknown: true })).toBe('이번 대화 약 $0.010 이상 · Soniox $0.010 · AI –');
  expect(costText({ ...NO_COST, ai: 0.01, isVoiceUnknown: true })).toBe('이번 대화 약 $0.010 이상 · 음성 – · AI $0.010');
});
