import { characterVoice, currentCharacterId } from './avatar-store';
import { getSettings } from './backend';
import type { Language } from './conversation';
import * as grok from './grok';
import { voiceProviderInfo, type VoiceProvider } from './providers';
import * as soniox from './soniox';
import { storedSpeed } from './speed';
import type { Listener, ListenHandlers, Speaker, SpeakHandlers } from './soniox';

/** 설정에서 고른 음성 프로바이더. 대화를 시작하거나 답할 때마다 새로 읽는다. */
const voiceProvider = async (): Promise<VoiceProvider> => (await getSettings()).settings.voiceProvider;

/** 지금 캐릭터가 이 프로바이더에 등록한 목소리. 없으면 프로바이더의 기본 목소리. */
const voiceFor = async (provider: VoiceProvider): Promise<string> => {
  const registered = await characterVoice(await currentCharacterId(), provider);
  return registered?.id ?? voiceProviderInfo(provider).defaultVoice;
};

/** name은 캐릭터 이름이다. 사용자가 부를 때 다른 말로 받아 적지 않도록 인식에 알려 준다. */
export async function startListening(language: Language, name: string, handlers: ListenHandlers): Promise<Listener> {
  const terms = [name];
  return (await voiceProvider()) === 'grok'
    ? grok.startListening(language, terms, handlers)
    : soniox.startListening(terms, handlers);
}

export async function startSpeaking(language: Language, handlers: SpeakHandlers): Promise<Speaker> {
  const provider = await voiceProvider();
  const voice = await voiceFor(provider);
  const speed = storedSpeed();
  return provider === 'grok'
    ? grok.startSpeaking(language, voice, speed, handlers)
    : soniox.startSpeaking(language, voice, speed, handlers);
}
