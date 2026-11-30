/** Mesh Avatar Studio의 가져오기 한도와 같다. */
export const MAX_AVATAR_BYTES = 128 * 1024 * 1024;

const AVATAR_EXTENSION = '.mavatar';
const DATABASE = 'talk-with-ai';
const STORE = 'settings';
const AVATAR_KEY = 'avatar';

/** 고른 파일을 쓸 수 없는 이유. 문제가 없으면 null. 내용 검증은 아바타 런타임이 한다. */
export function avatarFileProblem(file: { name: string; size: number }): string | null {
  if (!file.name.toLowerCase().endsWith(AVATAR_EXTENSION)) return '.mavatar 파일만 쓸 수 있습니다.';
  if (file.size === 0) return '빈 파일입니다.';
  if (file.size > MAX_AVATAR_BYTES) return '파일이 너무 큽니다(최대 128MB).';
  return null;
}

const request = <T>(pending: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    pending.onsuccess = () => resolve(pending.result);
    pending.onerror = () => reject(pending.error ?? new Error('저장소를 열 수 없습니다'));
  });

// 고른 캐릭터 파일은 웹뷰의 IndexedDB에 통째로 둔다. 앱을 다시 켜도 남는다.
const withStore = async <T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const opening = indexedDB.open(DATABASE, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
  const database = await request(opening);
  try {
    return await request(run(database.transaction(STORE, mode).objectStore(STORE)));
  } finally {
    database.close();
  }
};

export async function saveAvatar(file: Blob): Promise<void> {
  await withStore('readwrite', store => store.put(file, AVATAR_KEY));
}

export async function loadSavedAvatar(): Promise<Blob | null> {
  const saved: unknown = await withStore('readonly', store => store.get(AVATAR_KEY));
  return saved instanceof Blob ? saved : null;
}

export async function clearSavedAvatar(): Promise<void> {
  await withStore('readwrite', store => store.delete(AVATAR_KEY));
}
