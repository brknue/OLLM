// Chats are kept in the app's private IndexedDB on the phone. Incognito chats are never written here.
const DB = 'ollm', STORE = 'chats';
let dbp = null;
const db = () => dbp || (dbp = new Promise((resolve, reject) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
}));
const tx = async (mode, fn) => { const d = await db(); return new Promise((resolve, reject) => { const t = d.transaction(STORE, mode); const out = fn(t.objectStore(STORE)); t.oncomplete = () => resolve(out && out.result); t.onabort = t.onerror = () => reject(t.error); }); };

export const listChats = async () => ((await tx('readonly', (s) => s.getAll())) || []).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updated - a.updated);
export const saveChat = (c) => c.incognito ? Promise.resolve() : tx('readwrite', (s) => s.put(c));
export const deleteChat = (id) => tx('readwrite', (s) => s.delete(id));
export const clearChats = () => tx('readwrite', (s) => s.clear());

const SETTINGS = 'ollm.settings';
export const DEFAULTS = { theme: 'system', think: false, nCtx: 4096, gpu: 'auto', keepAwake: true, model: null, welcomed: false };
export function settings() { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS) || '{}') }; } catch { return { ...DEFAULTS }; } }
export function setSettings(patch) { const s = { ...settings(), ...patch }; localStorage.setItem(SETTINGS, JSON.stringify(s)); return s; }
