/* 本地数据库（IndexedDB）：每次改动立即写入；关闭浏览器后内容保留。
   预览版不含本文件，自动退回内存存储。 */
'use strict';
(function(S){
const NAME = 'shenzhen_survey', VER = 1;
const STORES = ['kv', 'sessions', 'blobs', 'chunks', 'plans', 'schedule', 'packs'];
function open(){
  return new Promise((res, rej) => {
    const rq = indexedDB.open(NAME, VER);
    rq.onupgradeneeded = () => { const db = rq.result; STORES.forEach(s => { if (!db.objectStoreNames.contains(s)) db.createObjectStore(s); }); };
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
}
let dbp = null;
const db = () => dbp || (dbp = open());
function tx(s, mode, fn){
  return db().then(d => new Promise((res, rej) => {
    const t = d.transaction(s, mode), st = t.objectStore(s);
    let out; const r = fn(st);
    if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('abort'));
  }));
}
const idbStore = {
  kind: 'idb', persistent: true,
  get: (s, k) => tx(s, 'readonly', st => st.get(k)),
  put: (s, k, v) => tx(s, 'readwrite', st => st.put(v, k)),
  del: (s, k) => tx(s, 'readwrite', st => st.delete(k)),
  all: s => tx(s, 'readonly', st => st.getAll()),
  keys: s => tx(s, 'readonly', st => st.getAllKeys()),
};
S.idbAvailable = async () => {
  try { if (!self.indexedDB) return false; await db(); return true; } catch(e){ console.warn('IndexedDB 不可用', e); return false; }
};
S.idbStore = idbStore;
})(window.S);
