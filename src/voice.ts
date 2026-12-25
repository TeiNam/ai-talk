import { characterVoice, currentCharacterId } from './avatar-store';
import { getSettings } from './backend';
import { spendVoice } from './cost';
import type { Language } from './conversation';
import * as grok from './grok';
import { voiceProviderInfo, type VoiceProvider } from './providers';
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

export async function startSpeaking(language: Language, handlers: SpeakHandlers): Promise<Speaker> {
  const provider = await voiceProvider();
  const voice = await voiceFor(provider);
  const speed = storedSpeed();
  if (provider === 'grok') spendVoice(null);
  return provider === 'grok'
    ? grok.startSpeaking(language, voice, speed, handlers)
    : soniox.startSpeaking(language, voice, speed, handlers);
}
