/** 설정 창이 오디오 기기를 바꾸면 대화 창에 알리는 이벤트. */
export const DEVICES_CHANGED = 'audio-devices-changed';

const INPUT_KEY = 'audioInputId';
const OUTPUT_KEY = 'audioOutputId';

/** 고른 기기 id. 없으면(시스템 기본) null. 두 창이 같은 저장소를 본다. */
export const storedInputId = (): string | null => localStorage.getItem(INPUT_KEY) || null;
export const storedOutputId = (): string | null => localStorage.getItem(OUTPUT_KEY) || null;

const store = (key: string, id: string | null) => {
  if (id) localStorage.setItem(key, id);
  else localStorage.removeItem(key);
};
export const storeInputId = (id: string | null): void => store(INPUT_KEY, id);
export const storeOutputId = (id: string | null): void => store(OUTPUT_KEY, id);

/**
 * 마이크 제약. deviceId는 ideal로 줘서, 고른 기기가 빠져 있으면 기본 마이크로 넘어간다.
 * 반향 제거는 캐릭터 목소리가 내 말로 잡히지 않게 늘 켠다.
 */
export function micConstraints(inputId: string | null): MediaTrackConstraints {
  return {
    echoCancellation: true,
    noiseSuppression: true,
    channelCount: 1,
    ...(inputId ? { deviceId: { ideal: inputId } } : {}),
  };
}

type SinkContext = AudioContext & { setSinkId(id: string): Promise<void> };

/** 이 웹뷰가 소리 내보낼 기기를 고를 수 있는지(AudioContext.setSinkId). */
export const canChooseOutput = (): boolean =>
  typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;

/** 고른 출력 기기로 보낸다. 고를 수 없거나 고른 기기가 없으면 시스템 기본을 그대로 쓴다. */
export async function routeOutput(context: AudioContext): Promise<void> {
  const outputId = storedOutputId();
  if (!outputId || !canChooseOutput()) return;
  await (context as SinkContext).setSinkId(outputId);
}

export type AudioDevice = { id: string; label: string };

export type DeviceList = { inputs: AudioDevice[]; outputs: AudioDevice[]; hasPermission: boolean };

/**
 * 오디오 기기 목록. 마이크 권한이 없으면 이름이 비어 오므로, 한 번 마이크를 잠깐 열어 권한을 받는다.
 * 권한을 거절해도 목록은 돌려주고 hasPermission만 false로 알린다.
 * "default" 같은 가상 항목은 빼고, 시스템 기본은 화면에서 따로 보인다.
 */
export async function listDevices(): Promise<DeviceList> {
  const read = () => navigator.mediaDevices.enumerateDevices();
  let devices = await read();
  let hasPermission = !devices.some(device => device.kind === 'audioinput' && !device.label);
  if (!hasPermission) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(track => track.stop());
      devices = await read();
      hasPermission = true;
    } catch {
      // 권한이 없어도 "시스템 기본"은 고를 수 있다. 화면에서 권한 안내를 보인다.
    }
  }
  const pick = (kind: MediaDeviceKind): AudioDevice[] =>
    devices
      .filter(device => device.kind === kind && device.deviceId && !['default', 'communications'].includes(device.deviceId))
      .map((device, index) => ({ id: device.deviceId, label: device.label || `기기 ${index + 1}` }));
  return { inputs: pick('audioinput'), outputs: pick('audiooutput'), hasPermission };
}
