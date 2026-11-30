export type Provider = 'bedrock' | 'anthropic' | 'openai' | 'gemini' | 'grok' | 'ollama' | 'lmstudio';

/** bedrock: AWS 프로필로 인증. key: API 키 필요. local: 내 컴퓨터나 사설망의 서버, 키 없음. */
export type ProviderKind = 'bedrock' | 'key' | 'local';

export type ProviderInfo = { id: Provider; label: string; kind: ProviderKind };

export const PROVIDERS: ProviderInfo[] = [
  { id: 'bedrock', label: 'Amazon Bedrock', kind: 'bedrock' },
  { id: 'anthropic', label: 'Anthropic', kind: 'key' },
  { id: 'openai', label: 'OpenAI (GPT)', kind: 'key' },
  { id: 'gemini', label: 'Google Gemini', kind: 'key' },
  { id: 'grok', label: 'xAI Grok', kind: 'key' },
  { id: 'ollama', label: 'Ollama', kind: 'local' },
  { id: 'lmstudio', label: 'LM Studio', kind: 'local' },
];

export function providerInfo(id: Provider): ProviderInfo {
  const info = PROVIDERS.find(provider => provider.id === id);
  if (!info) throw new Error(`알 수 없는 프로바이더: ${id}`);
  return info;
}

/** Rust의 Settings와 같은 모양이다. */
export type Settings = {
  provider: Provider;
  awsProfile: string;
  awsRegion: string;
  models: Partial<Record<Provider, string>>;
  ollamaUrl: string;
  lmstudioUrl: string;
};

/** 키는 저장 여부만 온다. 값은 웹뷰로 오지 않는다. */
export type SettingsView = { settings: Settings; savedKeys: string[] };
