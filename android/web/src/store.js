// Chats are kept in the app's private IndexedDB on the phone. Incognito chats are never written here.
const DB = 'ollm', STORE = 'chats';
let dbp = null;
const db = () => dbp || (dbp = new Promise((resolve, reject) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
  r.onsuccess = () => {
    const d = r.result;
    d.onversionchange = () => { d.close(); dbp = null; };
    d.onclose = () => { dbp = null; };
    resolve(d);
  };
  r.onerror = () => { dbp = null; reject(r.error); };
}));
const tx = async (mode, fn) => { const d = await db(); return new Promise((resolve, reject) => { const t = d.transaction(STORE, mode); const out = fn(t.objectStore(STORE)); t.oncomplete = () => resolve(out && out.result); t.onabort = t.onerror = () => reject(t.error); }); };

export const listChats = async () => ((await tx('readonly', (s) => s.getAll())) || []).filter(c => c && typeof c.id === 'string' && typeof c.title === 'string' &&
    Array.isArray(c.messages) && c.messages.every(m => m && typeof m.content === 'string')).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updated - a.updated);
export const saveChat = (c) => c.incognito ? Promise.resolve() : tx('readwrite', (s) => s.put(c));
export const deleteChat = (id) => tx('readwrite', (s) => s.delete(id));
export const clearChats = () => tx('readwrite', (s) => s.clear());

const SETTINGS = 'ollm.settings';
export const DEFAULTS = { theme: 'system', think: false, nCtx: 4096, gpu: 'auto', keepAwake: true, model: null, welcomed: false };
let session;
export function settings() {
  if (session) return session;
  let stored;
  try { stored = JSON.parse(localStorage.getItem(SETTINGS) || '{}'); } catch { /* defaults */ }
  const s = { ...DEFAULTS, ...stored };
  if (![2048,4096,8192].includes(s.nCtx)) s.nCtx = DEFAULTS.nCtx;
  if (!['auto','off'].includes(s.gpu)) s.gpu = DEFAULTS.gpu;
  if (!['light','dark','system'].includes(s.theme)) s.theme = DEFAULTS.theme;
  for (const k of ['think','keepAwake','welcomed']) if (typeof s[k] !== 'boolean') s[k] = DEFAULTS[k];
  return session = s;
}
export function setSettings(patch) {
  session = { ...settings(), ...patch };
  try { localStorage.setItem(SETTINGS, JSON.stringify(session)); }
  catch { window.dispatchEvent(new Event('ollm-settings-unsaved')); }
  return session;
}
