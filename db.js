// IndexedDB 얇은 래퍼
let dbp;
export function open() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('novel-desk', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('works', { keyPath: 'id' });
      d.createObjectStore('chapters', { keyPath: 'id' }).createIndex('workId', 'workId');
      d.createObjectStore('snapshots', { keyPath: 'id' }).createIndex('chapterId', 'chapterId');
      d.createObjectStore('settings', { keyPath: 'key' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const read = async s => (await open()).transaction(s).objectStore(s);
// 쓰기는 트랜잭션 커밋까지 기다린다(저장 직후 새로고침해도 안전)
async function write(s, fn) {
  const d = await open();
  return new Promise((res, rej) => {
    const t = d.transaction(s, 'readwrite');
    fn(t.objectStore(s));
    t.oncomplete = () => res();
    t.onerror = t.onabort = () => rej(t.error);
  });
}
export const STORES = ['works', 'chapters', 'snapshots', 'settings'];
export const get = async (s, k) => req((await read(s)).get(k));
export const all = async s => req((await read(s)).getAll());
export const byIndex = async (s, i, k) => req((await read(s)).index(i).getAll(k));
export const put = (s, v) => write(s, o => o.put(v));
export const putMany = (s, vs) => write(s, o => vs.forEach(v => o.put(v)));
export const del = (s, k) => write(s, o => o.delete(k));
export const delMany = (s, ks) => write(s, o => ks.forEach(k => o.delete(k)));
