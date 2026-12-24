/* التخزين المحلي (IndexedDB) مع بديل في الذاكرة إن كان محجوبًا */
window.Store = (() => {
  const mem = { projects: new Map(), blobs: new Map(), kv: new Map() };
  let db = null, volatile = false;
  const ready = new Promise(res => {
    try {
      const r = indexedDB.open('mishkat', 1);
      r.onupgradeneeded = () => ['projects', 'blobs', 'kv'].forEach(s => r.result.createObjectStore(s));
      r.onsuccess = () => { db = r.result; res(); };
      r.onerror = () => { volatile = true; res(); };
    } catch { volatile = true; res(); }
  });
  async function run(store, mode, fn, alt) {
    await ready;
    if (!db) return alt(mem[store]);
    return new Promise((ok, no) => {
      const t = db.transaction(store, mode), q = fn(t.objectStore(store));
      t.oncomplete = () => ok(q.result);
      t.onerror = t.onabort = () => no(t.error || new Error('storage'));
    });
  }
  return {
    ready, isVolatile: () => volatile,
    get: (s, k) => run(s, 'readonly', o => o.get(k), m => m.get(k)),
    all: s => run(s, 'readonly', o => o.getAll(), m => [...m.values()]),
    put: (s, k, v) => run(s, 'readwrite', o => o.put(v, k), m => { m.set(k, v); }),
    del: (s, k) => run(s, 'readwrite', o => o.delete(k), m => { m.delete(k); })
  };
})();
