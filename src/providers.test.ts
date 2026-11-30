import { expect, test } from 'vitest';
import { providerInfo, PROVIDERS } from './providers';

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
