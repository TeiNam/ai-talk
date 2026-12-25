import { expect, test } from 'vitest';
import { activeOnlyStyle, defaultStyleVoice, providerInfo, PROVIDERS } from './providers';

test('일곱 프로바이더가 모두 있고 이름이 겹치지 않는다', () => {
  expect(PROVIDERS.map(provider => provider.id)).toEqual(
    ['bedrock', 'anthropic', 'openai', 'gemini', 'grok', 'ollama', 'lmstudio'],
  );
  expect(new Set(PROVIDERS.map(provider => provider.label)).size).toBe(PROVIDERS.length);
});

test('프로바이더 종류에 따라 필요한 입력이 다르다', () => {
  expect(providerInfo('bedrock').kind).toBe('bedrock');
  expect(providerInfo('anthropic').kind).toBe('key');
  expect(providerInfo('grok').kind).toBe('key');
  expect(providerInfo('ollama').kind).toBe('local');
  expect(providerInfo('lmstudio').kind).toBe('local');
});

test('전용 말투는 그 언어로 말할 때만 쓴다', () => {
  expect(activeOnlyStyle('indian', 'en')).toBe('indian');
  expect(activeOnlyStyle('indian', 'ja')).toBeNull();
  expect(activeOnlyStyle('casual', 'en')).toBeNull();
});

test('전용 말투의 기본 목소리는 성별을 따르고 Soniox에만 있다', () => {
  expect(defaultStyleVoice('indian', 'soniox', 'female')).toBe('Priya');
  expect(defaultStyleVoice('indian', 'soniox', 'male')).toBe('Dev');
  expect(defaultStyleVoice('casual', 'soniox', 'female')).toBeNull();
  expect(defaultStyleVoice('indian', 'grok', 'female')).toBeNull();
});
