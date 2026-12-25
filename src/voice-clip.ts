import type { VoiceProviderInfo } from './providers';

/** Rust(voice.rs)가 받는 확장자와 같다. */
const CLIP_EXTENSIONS = ['wav', 'mp3', 'm4a', 'flac', 'ogg', 'webm', 'aac'];

const extensionOf = (fileName: string): string => fileName.split('.').pop()?.toLowerCase() ?? '';

/** 고른 음성 파일을 올릴 수 없는 이유. 문제가 없으면 null. 길이는 따로 잰다. */
export function clipFileProblem(file: { name: string; size: number }, provider: VoiceProviderInfo): string | null {
  if (!CLIP_EXTENSIONS.includes(extensionOf(file.name))) {
    return `음성 파일만 올릴 수 있습니다(${CLIP_EXTENSIONS.join(', ')}).`;
  }
  if (file.size === 0) return '빈 파일입니다.';
  const maxMb = provider.maxCloneBytes / (1024 * 1024);
  if (file.size > provider.maxCloneBytes) return `${provider.label}에는 ${maxMb}MB 이하 파일만 올릴 수 있습니다.`;
  return null;
}

/** 녹음 길이가 한도를 넘으면 이유를 돌려준다. */
export function clipDurationProblem(seconds: number, provider: VoiceProviderInfo): string | null {
  return seconds > provider.maxCloneSeconds
    ? `${provider.label}에는 ${provider.maxCloneSeconds}초 이하 녹음만 올릴 수 있습니다(지금 ${Math.ceil(seconds)}초).`
    : null;
}

/** 프로바이더로 보낼 파일 이름. 원래 이름은 한글 등이 섞여 있어 확장자만 살린다. */
export const clipUploadName = (fileName: string): string => `reference.${extensionOf(fileName)}`;

/** 이름이 길어도 프로바이더 한도(Rust의 MAX_NAME_CHARS)를 넘지 않게 자르는 길이. */
const MAX_LABEL_CHARS = 100;
/** 예전 버전이 임의로 붙인 이름. 사람이 알아볼 수 없다. */
const LEGACY_NAME = /^talk-with-ai-[0-9a-f-]{36}$/;

/** 다른 PC에서도 알아볼 수 있는 목소리 이름. 같은 이름은 거절되므로 뒤에 구분 문자를 붙인다. */
export const voiceUploadName = (character: string, fileName: string, suffix: string): string =>
  `${[...`${character} · ${fileName}`].slice(0, MAX_LABEL_CHARS).join('')} #${suffix}`;

/** 목록에 보여 줄 이름. 구분 문자는 뗀다. */
export const uploadedVoiceLabel = (name: string): string =>
  !name.trim() || LEGACY_NAME.test(name) ? '이름 없는 목소리' : name.replace(/ #[0-9a-f]{4}$/, '');
