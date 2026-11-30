import { loadMeshAvatar } from 'mesh-avatar';

const element = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} 요소가 없습니다`);
  return found as T;
};

const canvas = element<HTMLCanvasElement>('avatar');
const status = element<HTMLSpanElement>('status');
const toggle = element<HTMLButtonElement>('toggle');

const showStatus = (text: string, isError = false) => {
  status.textContent = text;
  status.classList.toggle('error', isError);
};

loadMeshAvatar(canvas, '/avatars/marin.mavatar').catch((error: unknown) => {
  console.error('아바타 로딩 실패:', error);
  showStatus('아바타를 불러오지 못했습니다.', true);
});

// 임시: 마이크 권한 확인용. Task 7에서 실제 대화 흐름으로 바꾼다.
toggle.addEventListener('click', async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach(track => track.stop());
    showStatus('마이크 사용 가능');
  } catch (error) {
    console.error('마이크 열기 실패:', error);
    showStatus(`마이크를 열 수 없습니다: ${error instanceof Error ? error.name : '알 수 없는 오류'}`, true);
  }
});
