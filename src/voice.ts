import { characterVoice, currentCharacterId, styleVoiceOwner } from './avatar-store';
import { getSettings } from './backend';
import { spendVoice } from './cost';
import type { Language } from './conversation';
import * as grok from './grok';
import {
  activeOnlyStyle, defaultStyleVoice, voiceProviderInfo, type Settings, type SpeechStyle, type VoiceProvider,
} from './providers';
import * as soniox from './soniox';
import { storedSpeed } from './speed';
import type { Listener, ListenHandlers, Speaker, SpeakHandlers } from './soniox';
import { userNameTerms } from './user-name';

/** 설정에서 고른 음성 프로바이더. 대화를 시작하거나 답할 때마다 새로 읽는다. */
const voiceProvider = async (): Promise<VoiceProvider> => (await getSettings()).settings.voiceProvider;

/** 지금 캐릭터가 이 프로바이더에 등록한 목소리. 없으면 프로바이더의 기본 목소리. */
const voiceFor = async (provider: VoiceProvider): Promise<string> => {
  const registered = await characterVoice(await currentCharacterId(), provider);
  return registered?.id ?? voiceProviderInfo(provider).defaultVoice;
};

/** 전용 말투면 따로 지정한 목소리, 그 말투의 기본 목소리, 캐릭터 목소리 순으로 고른다. style이 null이면 캐릭터 목소리. */
export async function voiceForStyle(
  { voiceProvider: provider, speakerGender }: Settings, style: SpeechStyle | null,
): Promise<string> {
  if (!style) return voiceFor(provider);
  const registered = await characterVoice(styleVoiceOwner(style), provider);
  return registered?.id ?? defaultStyleVoice(style, provider, speakerGender) ?? voiceFor(provider);
}

/**
 * 대화를 빨리 시작할 수 있게 미리 준비한다. Soniox는 임시 키를 받아 둔다(Grok은 미리 받을 키가 없다).
 * isFresh면 받아 둔 키를 버리고 새로 받는다(설정이 바뀌었을 때).
 */
export async function warmVoice(isFresh = false): Promise<void> {
  if (isFresh) soniox.forgetKeys();
  if ((await voiceProvider()) === 'soniox') soniox.warmKeys();
}

/** name은 캐릭터 이름이다. 사용자가 부를 때 다른 말로 받아 적지 않도록 인식에 알려 준다. */
export async function startListening(language: Language, name: string, handlers: ListenHandlers): Promise<Listener> {
  // 캐릭터 이름과 사용자가 정한 자기 이름을 잘 알아듣게 한다.
  const terms = [name, ...userNameTerms()];
  const provider = await voiceProvider();
  if (provider === 'grok') spendVoice(null); // Grok 음성은 비용을 셈하지 않는다.
  return provider === 'grok'
    ? grok.startListening(language, terms, handlers)
    : soniox.startListening(terms, handlers);
}

const speakWith = (
  provider: VoiceProvider, language: Language, voice: string, handlers: SpeakHandlers,
): Promise<Speaker> => {
  if (provider === 'grok') spendVoice(null);
  return provider === 'grok'
    ? grok.startSpeaking(language, voice, storedSpeed(), handlers)
    : soniox.startSpeaking(language, voice, storedSpeed(), handlers);
};

export async function startSpeaking(language: Language, handlers: SpeakHandlers): Promise<Speaker> {
  const { settings } = await getSettings();
  const voice = await voiceForStyle(settings, activeOnlyStyle(settings.speechStyle, language));
  return speakWith(settings.voiceProvider, language, voice, handlers);
}

const PREVIEW_TEXT: Record<Language, string> = {
  en: 'Hi! It is nice to talk with you today.',
  ja: 'こんにちは。今日も一緒に話そうね。',
  ko: '안녕! 오늘도 같이 이야기하자.',
};

/** 고르기 전에 짧은 문장으로 목소리를 들려준다. */
export async function previewVoice(
  provider: VoiceProvider, voice: string, language: Language, handlers: SpeakHandlers,
): Promise<Speaker> {
  soniox.forgetKeys(); // 방금 API 키를 바꿨을 수 있다.
  const speaker = await speakWith(provider, language, voice, handlers);
  speaker.sendText(PREVIEW_TEXT[language]);
  speaker.end();
  return speaker;
}
