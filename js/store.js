// © 2026 Sergio Santiago Bendaña Quesada. All rights reserved: no use, copy or reuse without written permission,
// and no use by AI or automated tools (training, datasets, retrieval, code generation, scraping). See LICENSE. bsketch-7f3a9c2e
// Where the drawings' scenes are kept in this browser: IndexedDB, which holds far more than localStorage (whose
// ~5 MB fill up quickly with several drawings or images). Where IndexedDB can't be opened (blocked site data, some
// private windows), localStorage under `sketch.drawing.<id>`; and if that can't be read either, memory, so the
// page still works until the tab closes. Every call is async; scenes go in and out as JSON text.
//
// swap(id, expected, text) writes only if what is stored is still `expected` (what this tab last read or wrote) or
// nothing: it resolves false, writing nothing, when another tab changed it meanwhile. If what is stored is already
// `text` (two tabs made the same change), that is a save, not a conflict: it resolves true. In IndexedDB the read
// and the write are one readwrite transaction, and those are run one at a time over the same store, so two tabs
// can't both pass the check. In localStorage the read and the write are a Web Lock per drawing (`locked`).

export const DB_NAME = 'bsketch';
export const DB_STORE = 'scenes';
export const itemKey = (id) => `sketch.drawing.${id}`;

// Runs `fn` holding this origin's lock for one drawing, so two tabs' read-compare-write never interleave. Where
// navigator.locks is missing (browsers before 2022, or a page that isn't a secure context) it runs as it is: two
// tabs could then both pass the check in the moment between one's read and its write, as before the locks.
function locked(id, fn) {
  const locks = globalThis.navigator?.locks;
  return typeof locks?.request === 'function' ? locks.request(`bsketch-scene-${id}`, fn) : fn();
}

function idbStore(idb) {
  return new Promise((resolve, reject) => {
    const req = idb.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('blocked'));
    req.onsuccess = () => {
      const db = req.result;
      const run = (mode, fn) => new Promise((res, rej) => {
        const tx = db.transaction(DB_STORE, mode);
        const r = fn(tx.objectStore(DB_STORE));
        tx.oncomplete = () => res(r.result);
        tx.onerror = () => rej(tx.error);
        tx.onabort = () => rej(tx.error || new Error('aborted'));
      });
      resolve({
        kind: 'indexeddb',
        get: async (id) => (await run('readonly', (s) => s.get(id))) ?? null,
        set: (id, text) => run('readwrite', (s) => s.put(String(text), id)).then(() => {}),
        swap: (id, expected, text) => new Promise((res, rej) => {
          const tx = db.transaction(DB_STORE, 'readwrite');
          const store = tx.objectStore(DB_STORE);
          let written = false;
          let failed = null;
          const got = store.get(id);
          got.onsuccess = () => {
            const now = got.result ?? null;
            if (now === String(text)) {
              written = true;
              return;
            }
            if (now !== null && now !== expected) return;
            try {
              store.put(String(text), id);
              written = true;
            } catch (err) {
              // A put that throws (a value the store refuses) fails the whole save, not the page.
              failed = err;
              tx.abort();
            }
          };
          tx.oncomplete = () => res(written);
          tx.onerror = () => rej(failed || tx.error);
          tx.onabort = () => rej(failed || tx.error || new Error('aborted'));
        }),
        remove: (id) => run('readwrite', (s) => s.delete(id)).then(() => {}),
        keys: async () => (await run('readonly', (s) => s.getAllKeys())).filter((k) => typeof k === 'string'),
      });
    };
  });
}

export function webStore(storage) {
  return {
    kind: 'localstorage',
    get: async (id) => storage.getItem(itemKey(id)),
    set: async (id, text) => storage.setItem(itemKey(id), String(text)),
    swap: (id, expected, text) => locked(id, async () => {
      const now = storage.getItem(itemKey(id));
      if (now === String(text)) return true;
      if (now !== null && now !== expected) return false;
      storage.setItem(itemKey(id), String(text));
      return true;
    }),
    remove: async (id) => storage.removeItem(itemKey(id)),
    keys: async () => {
      const out = [];
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (k?.startsWith('sketch.drawing.')) out.push(k.slice('sketch.drawing.'.length));
      }
      return out;
    },
  };
}

export function memoryStore() {
  const m = new Map();
  return {
    kind: 'memory',
    get: async (id) => m.get(id) ?? null,
    set: async (id, text) => { m.set(id, String(text)); },
    swap: async (id, expected, text) => {
      const now = m.get(id) ?? null;
      if (now === String(text)) return true;
      if (now !== null && now !== expected) return false;
      m.set(id, String(text));
      return true;
    },
    remove: async (id) => { m.delete(id); },
    keys: async () => [...m.keys()],
  };
}

// The best store this browser allows. `storage` is localStorage, or null when it can't be read.
export async function openSceneStore(idb, storage) {
  if (idb) {
    try {
      return await Promise.race([idbStore(idb), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000))]);
    } catch { /* fall back below */ }
  }
  return storage ? webStore(storage) : memoryStore();
}
