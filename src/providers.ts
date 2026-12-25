import type { Language } from './conversation';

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

/** 듣기(STT)와 말하기(TTS)를 맡는 프로바이더. Rust의 VoiceProvider와 같다. */
export type VoiceProvider = 'soniox' | 'grok';

export type VoiceProviderInfo = {
  id: VoiceProvider;
  label: string;
  /** 키체인의 키 이름. Grok은 대화 모델과 같은 xAI 키를 쓴다. */
  secret: string;
  /** 등록하지 않은 캐릭터가 쓰는 기본 목소리. */
  defaultVoice: string;
  /** 목소리 등록에 쓸 수 있는 참고 음성의 최대 길이(초)와 크기(바이트). */
  maxCloneSeconds: number;
  maxCloneBytes: number;
};

const MB = 1024 * 1024;

export const VOICE_PROVIDERS: VoiceProviderInfo[] = [
  { id: 'soniox', label: 'Soniox', secret: 'soniox', defaultVoice: 'Nora', maxCloneSeconds: 20, maxCloneBytes: 10 * MB },
  { id: 'grok', label: 'xAI Grok', secret: 'grok', defaultVoice: 'eve', maxCloneSeconds: 120, maxCloneBytes: 20 * MB },
];

export function voiceProviderInfo(id: VoiceProvider): VoiceProviderInfo {
  const info = VOICE_PROVIDERS.find(provider => provider.id === id);
  if (!info) throw new Error(`알 수 없는 음성 프로바이더: ${id}`);
  return info;
}

/** 캐릭터 말투. Rust의 SpeechStyle과 같다. */
export type SpeechStyle = 'casual' | 'standard' | 'business' | 'gyaru' | 'yankee' | 'aave' | 'indian';
export type SpeakerGender = 'female' | 'male';

/** 한 언어에만 있는 말투와, 따로 지정하지 않았을 때 그 말투로 말할 Soniox 목소리. 다른 언어로 연습할 때는 캐주얼로 말한다. */
export type OnlyStyle = { language: Language; voices: Record<SpeakerGender, string> };

export const SPEECH_STYLES: { id: SpeechStyle; label: string; only?: OnlyStyle }[] = [
  { id: 'casual', label: '캐주얼 — 친구 사이 반말·평어체' },
  { id: 'standard', label: '표준 — 언어 시험 대비 정중체' },
  { id: 'business', label: '비즈니스 — 정중한 존댓말·경어' },
  { id: 'gyaru', label: '갸루 — 텐션 높은 친구', only: { language: 'ja', voices: { female: 'Rina', male: 'Haruto' } } },
  { id: 'yankee', label: '양키 — 거칠지만 의리 있는 친구', only: { language: 'ja', voices: { female: 'Hikari', male: 'Kenji' } } },
  // Soniox에 AAVE 억양 목소리가 없어 미국 영어 목소리를 쓴다.
  { id: 'aave', label: 'AAVE — 아프리카계 미국인 영어', only: { language: 'en', voices: { female: 'Kayla', male: 'Bryce' } } },
  { id: 'indian', label: '인도 영어', only: { language: 'en', voices: { female: 'Priya', male: 'Dev' } } },
];

/** 고른 말투의 전용 정보. 전용 말투가 아니면 null. */
export const onlyStyle = (style: SpeechStyle): OnlyStyle | null =>
  SPEECH_STYLES.find(({ id }) => id === style)?.only ?? null;

/** 전용 말투의 기본 목소리. Soniox에만 있고, 없으면 null이라 캐릭터의 목소리를 쓴다. */
export const defaultStyleVoice = (style: SpeechStyle, provider: VoiceProvider, gender: SpeakerGender): string | null =>
  (provider === 'soniox' && onlyStyle(style)?.voices[gender]) || null;

/** 이 언어로 말할 때 실제로 쓰는 전용 말투. 전용 말투가 아니거나 다른 언어면 null. */
export const activeOnlyStyle = (style: SpeechStyle, language: Language): SpeechStyle | null =>
  onlyStyle(style)?.language === language ? style : null;

export const SPEAKER_GENDERS: { id: SpeakerGender; label: string }[] = [
  { id: 'female', label: '여성' },
  { id: 'male', label: '남성' },
];

/** 날씨를 볼 곳. Rust의 Place와 같다. */
export type Place = { name: string; latitude: number; longitude: number };

/** 앱 아이콘. Rust의 AppIcon과 같다. */
export type AppIcon = 'light' | 'dark';

/** Rust의 Settings와 같은 모양이다. */
export type Settings = {
  appIcon: AppIcon;
  weatherEnabled: boolean;
  place: Place | null;
  provider: Provider;
  voiceProvider: VoiceProvider;
  speechStyle: SpeechStyle;
  speakerGender: SpeakerGender;
  awsProfile: string;
  awsRegion: string;
  models: Partial<Record<Provider, string>>;
  ollamaUrl: string;
  lmstudioUrl: string;
};

/** 키는 저장 여부만 온다. 값은 웹뷰로 오지 않는다. */
export type SettingsView = { settings: Settings; savedKeys: string[] };
