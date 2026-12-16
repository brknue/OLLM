// OLLM for Android: private AI chat that runs on the phone. Screens: chat (with a drawer of chats),
// models and settings. Everything stays on the phone; the network is only used to download models.
import { native } from './native.js';
import { MODELS, urlOf, recommend, fits } from './models.js';
import * as engine from './engine.js';
import { markdown } from './md.js';
import { listChats, saveChat, deleteChat, clearChats, settings, setSettings } from './store.js';

// ---------- helpers ----------
const $ = (id) => document.getElementById(id);
function h(tag, attrs, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(9)) if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}
const P = {
  chatSearch: 'M18 10a8 8 0 11-16 0 8 8 0 0116 0M16 16l6 6',
  pin: 'M9 3h6M10 3v6l-4 5h12l-4-5V3M12 14v7',
  menu: 'M3 6h18M3 12h18M3 18h18', back: 'M15 5l-7 7 7 7', more: 'M12 5h.01M12 12h.01M12 19h.01', send: 'M5 12h14M13 6l6 6-6 6', stop: 'M7 7h10v10H7z',
  copy: 'M9 9h10v10H9zM5 15V5h10', volume: 'M5 10v4h4l5 4V6l-5 4H5zM17 9a4 4 0 010 6', share: 'M18 8a3 3 0 10-3-3M6 15a3 3 0 100-6 3 3 0 000 6zM18 22a3 3 0 10-3-3M8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
  redo: 'M20 12a8 8 0 11-3-6.2M20 4v5h-5', edit: 'M4 20h4L19 9l-4-4L4 16v4z', plus: 'M12 5v14M5 12h14', trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  box: 'M21 8l-9-5-9 5v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8', gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.6 1.6 0 00.3 1.8l.1.1-2 3.4-.2-.1a1.6 1.6 0 00-1.8.2 1.6 1.6 0 00-1 1.5V22H9v-.2a1.6 1.6 0 00-1-1.5 1.6 1.6 0 00-1.8-.2l-.2.1-2-3.4.1-.1A1.6 1.6 0 004.6 15 1.6 1.6 0 003 14H2.8v-4H3a1.6 1.6 0 001.5-1 1.6 1.6 0 00-.3-1.8l-.1-.1 2-3.4.2.1A1.6 1.6 0 008 3.6 1.6 1.6 0 009 2.1V2h4v.2a1.6 1.6 0 001 1.5 1.6 1.6 0 001.8-.2l.2-.1 2 3.4-.1.1a1.6 1.6 0 00-.3 1.8A1.6 1.6 0 0021 10h.2v4H21a1.6 1.6 0 00-1.6 1z',
  chat: 'M4 5h16v11H9l-5 4V5z', eye: 'M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.4 5.3A9.6 9.6 0 0112 5c5 0 9 5 9 7a11 11 0 01-2.6 3.4M6.6 6.6C4.4 8 3 10.4 3 12c0 2 4 7 9 7a9 9 0 004-1', download: 'M12 4v11M7 10l5 5 5-5M5 20h14', check: 'M5 12l5 5 9-10',
};
const svg = (name) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', P[name]); s.append(p); return s; };
const iconBtn = (name, label, onclick, cls = '') => h('button.icon' + cls, { type: 'button', 'aria-label': label, title: label, onclick }, svg(name));
const gb = (b) => (b / 1e9 >= 1 ? (b / 1e9).toFixed(1) + ' GB' : Math.round(b / 1e6) + ' MB');
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function toast(msg, err) { const t = h('div.toast' + (err ? '.err' : ''), { role: err ? 'alert' : 'status' }, msg); $('snack').append(t); setTimeout(() => t.remove(), err ? 6000 : 3200); }
const errText = (e) => String((e && e.message) || e || 'Something went wrong').replace(/^Error:\s*/, '');

// ---------- state ----------
window.addEventListener('ollm-settings-unsaved', () => toast('Storage is unavailable. These settings will last until you close the app.', true));
let S = settings();
let mem = native.memory(), space = Infinity;
const suggested = () => recommend(mem.total, mem.avail, mem.low, space);
async function refreshPhone() {
  mem = native.memory();
  const stats = await navigator.storage?.estimate?.().catch(() => null);
  if (stats?.quota) space = Math.max(0, stats.quota - (stats.usage || 0));
}
const state = { screen: 'chat', chats: [], chat: null, running: null, downloads: new Map(), have: new Map(), reading: null, overlay: null };
const modelById = (id) => MODELS.find((m) => m.id === id);
const currentModel = () => modelById(S.model) || null;

// ---------- theme ----------
let systemDark = native.isNight();
window.ollmSystemDark = (d) => { systemDark = !!d; applyTheme(); }; // the app tells us when Android switches light/dark
function applyTheme() {
  const dark = S.theme === 'dark' || (S.theme === 'system' && systemDark);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  native.setTheme(dark, dark ? '#111214' : '#ffffff');
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => { if (!native.isApp) { systemDark = e.matches; applyTheme(); } });

// ---------- overlays: drawer and bottom sheets (Back closes them) ----------
function closeOverlay() { if (!state.overlay) return false; const old = state.overlay; old.forEach((n) => n.remove()); state.overlay = null; old.dismiss?.(); return true; }
function sheet(...content) {
  closeOverlay();
  const scrim = h('div.scrim.over', { onclick: closeOverlay });
  const box = h('div.sheet', { role: 'dialog', 'aria-modal': 'true' }, ...content);
  box.setAttribute('aria-label', box.querySelector('h2')?.textContent || 'Options');
  document.body.append(scrim, box);
  state.overlay = [scrim, box];
  return box;
}
function menuSheet(title, items) {
  return sheet(title ? h('h2', title) : null, items.filter(Boolean).map((it) => h('button.navbtn', { type: 'button', onclick: () => { closeOverlay(); it.run(); } }, svg(it.icon), it.label)));
}
function confirmSheet(title, text, okLabel, danger) {
  return new Promise((resolve) => {
    const done = (v) => { resolve(v); closeOverlay(); };
    sheet(h('h2', title), h('p.muted', text), h('div.actions', h('button.btn', { type: 'button', onclick: () => done(false) }, 'Cancel'), h('button.btn' + (danger ? '.danger' : '.primary'), { type: 'button', onclick: () => done(true) }, okLabel)));
    state.overlay.dismiss = () => resolve(false);
  });
}
// Android Back: close a sheet or the drawer, go back to the chat, else leave the app (returns false).
window.ollmBack = () => {
  if (closeOverlay()) return true;
  if (state.screen !== 'chat') { show('chat'); return true; }
  if (state.running) { stop(); return true; }
  return false;
};

// ---------- screens ----------
function show(name) {
  state.screen = name;
  for (const s of ['chat', 'models', 'settings']) $(s).hidden = s !== name;
  closeOverlay();
  renderBar();
  if (name === 'chat' && state.chat && !state.chat.messages.length) renderEmpty();
  if (name === 'models') renderModels();
  if (name === 'settings') renderSettings();
}
function renderBar() {
  const bar = $('bar');
  if (state.screen !== 'chat') {
    bar.replaceChildren(iconBtn('back', 'Back', () => show('chat')), h('h1', state.screen === 'models' ? 'Models' : 'Settings'));
    return;
  }
  const m = currentModel();
  const title = state.chat && state.chat.incognito ? 'Incognito chat' : state.chat && state.chat.messages.length ? state.chat.title : 'OLLM';
  bar.replaceChildren(
    iconBtn('menu', 'Chats and menu', openDrawer),
    h('h1', title),
    h('button.modelchip', { type: 'button', 'aria-label': 'Choose the model', onclick: pickModel }, m && state.have.has(urlOf(m)) ? m.name : 'Choose a model'),
    iconBtn('more', 'More', () => menuSheet(null, [
      { icon: 'plus', label: 'New chat', run: () => newChat(false) },
      { icon: 'eye', label: 'New Incognito chat', run: () => newChat(true) },
      state.chat?.messages.length ? { icon: 'chatSearch', label: 'Find in chat', run: () => findMessages() } : null,
      state.chat && !state.chat.incognito && state.chat.messages.length ? { icon: 'edit', label: 'Rename this chat', run: () => renameChat(state.chat) } : null,
      state.chat && state.chat.messages.length ? { icon: 'trash', label: state.chat.incognito ? 'Delete this Incognito chat' : 'Delete this chat', run: () => removeChat(state.chat) } : null,
      { icon: 'box', label: 'Models', run: () => show('models') },
      { icon: 'gear', label: 'Settings', run: () => show('settings') },
    ])),
  );
}

// ---------- drawer ----------
async function openDrawer() {
  closeOverlay();
  flushDraft();
  const ticket = state.drawerTicket = {};
  try { state.chats = await listChats(); if (state.drawerTicket !== ticket || state.overlay || state.screen !== 'chat') return; }
  catch { toast('Could not open saved chats. Please try again.', true); return; }
  const list = h('div.chatlist');
  const search = h('input.search', { type: 'search', placeholder: 'Search chats', 'aria-label': 'Search chats', oninput: () => fill(search.value) });
  const fill = (q) => {
    list.replaceChildren();
    const ql = String(q || '').trim().toLowerCase();
    const items = state.chats.map(c => {
      const match = ql ? c.messages.findIndex(m => m.content?.toLowerCase().includes(ql)) : -1;
      return { c, match };
    }).filter(({c, match}) => !ql || match >= 0 || c.title.toLowerCase().includes(ql) || c.draft?.toLowerCase().includes(ql));
    if (!items.length) list.append(h('p.muted.small', { style: { padding: '8px 16px' } }, state.chats.length ? 'No chat matches.' : 'Your chats appear here.'));
    let last = '';
    for (const {c, match} of items) {
      const g = c.pinned ? 'Pinned' : groupOf(c.updated);
      if (g !== last) { list.append(h('div.group', g)); last = g; }
      let timer = null;
      const b = h('button.chatitem' + (state.chat && state.chat.id === c.id ? '.active' : ''), {
        type: 'button', onclick: () => { if (b.dataset.long) { delete b.dataset.long; return; } openChat(c, match); },
        ontouchstart: () => { timer = setTimeout(() => { b.dataset.long = '1'; native.vibrate(15); chatMenu(c); }, 500); }, ontouchend: () => clearTimeout(timer), ontouchcancel: () => clearTimeout(timer), ontouchmove: () => clearTimeout(timer),
        oncontextmenu: (e) => { e.preventDefault(); chatMenu(c); },
      }, c.messages.length ? c.title : 'Draft', match >= 0 ? h('span.preview', snippet(c.messages[match].content, ql))
        : c.draft ? h('span.preview', (c.messages.length ? 'Draft · ' : '') + c.draft.slice(0, 100)) : null);
      list.append(b);
    }
  };
  fill('');
  const scrim = h('div.scrim', { onclick: closeOverlay });
  const d = h('aside.drawer', { role: 'navigation', 'aria-label': 'Chats' },
    h('div.drawer-head', h('span.logo', { style: { fontSize: '20px' } }, 'OLLM'), h('span.muted.small', 'v' + native.version())),
    h('div', { style: { padding: '0 8px' } }, h('button.navbtn', { type: 'button', onclick: () => newChat(false) }, svg('plus'), 'New chat'), h('button.navbtn', { type: 'button', onclick: () => newChat(true) }, svg('eye'), 'New Incognito chat')),
    search, list,
    h('div.drawer-foot', h('button.navbtn', { type: 'button', onclick: () => show('models') }, svg('box'), 'Models'), h('button.navbtn', { type: 'button', onclick: () => show('settings') }, svg('gear'), 'Settings')));
  document.body.append(scrim, d);
  state.overlay = [scrim, d];
}
function groupOf(t) { const d = (Date.now() - t) / 864e5; return d < 1 && new Date(t).toDateString() === new Date().toDateString() ? 'Today' : d < 7 ? 'This week' : d < 31 ? 'This month' : 'Older'; }
async function togglePin(c) {
  const target = state.chat?.id === c.id ? state.chat : c;
  const pinned = !!target.pinned;
  target.pinned = !pinned;
  try { await saveChat(target); openDrawer(); }
  catch { target.pinned = pinned; toast('Could not update the chat.', true); }
}
function chatMenu(c) { menuSheet(c.title, [{ icon: 'pin', label: c.pinned ? 'Unpin chat' : 'Pin chat', run: () => togglePin(c) }, { icon: 'edit', label: 'Rename', run: () => renameChat(c) }, { icon: 'share', label: 'Share as text', run: () => native.share(c.messages.map((m) => (m.role === 'user' ? 'You: ' : 'OLLM: ') + m.content).join('\n\n')) }, { icon: 'trash', label: 'Delete', run: () => removeChat(c) }]); }
function renameChat(c) {
  const input = h('input.search', { value: c.title, 'aria-label': 'Chat name', style: { margin: '8px 20px', width: 'calc(100% - 40px)' } });
  const done = async () => { const t = input.value.trim(); if (t) {
    const target = state.chat?.id === c.id ? state.chat : c;
    const prev = target.title;
    target.title = [...t].slice(0, 80).join('');
    try { await saveChat(target); }
    catch { target.title = prev; toast('Could not rename this chat. Check available storage.', true); return; }
  } closeOverlay(); renderBar(); };
  sheet(h('h2', 'Rename chat'), input, h('div.actions', h('button.btn', { type: 'button', onclick: closeOverlay }, 'Cancel'), h('button.btn.primary', { type: 'button', onclick: done }, 'Save')));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(); });
  setTimeout(() => input.focus(), 50);
}
async function removeChat(c) {
  if (!(await confirmSheet(c.incognito ? 'Delete this Incognito chat?' : 'Delete this chat?', 'It is removed from this phone and cannot be restored.', 'Delete', true))) return;
  const current = state.chat?.id === c.id;
  if (current) { clearTimeout(draftTimer); draftTimer = null; stop(); state.chat = null; }
  try { if (!c.incognito) await deleteChat(c.id); }
  catch { if (current) openChat(c); toast('Could not delete the chat.', true); return; }
  if (current) newChat(false);
  toast('Chat deleted');
}

// ---------- chat ----------
const chatEl = { messages: null, empty: null, input: null, send: null, think: null, incog: null, scroll: null };
function buildChat() {
  chatEl.messages = h('div', { id: 'messages' });
  chatEl.empty = h('div.empty');
  chatEl.scroll = h('div.scroll', chatEl.empty, chatEl.messages);
  chatEl.input = h('textarea', { id: 'input', rows: '1', placeholder: 'Message OLLM', 'aria-label': 'Message', enterkeyhint: 'send', oninput: () => { autosize(); rememberDraft(); } });
  chatEl.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); send(); } });
  chatEl.think = h('button.chip' + (S.think ? '.on' : ''), { type: 'button', 'aria-pressed': String(!!S.think), onclick: () => { S = setSettings({ think: !S.think }); chatEl.think.classList.toggle('on', S.think); chatEl.think.setAttribute('aria-pressed', String(S.think)); toast(S.think ? 'Thinking on: slower, better for hard questions' : 'Thinking off: faster answers'); } }, 'Think');
  chatEl.send = h('button.send', { type: 'button', 'aria-label': 'Send', onclick: () => (state.running ? stop() : send()) }, svg('send'));
  chatEl.incog = h('div.incog-bar', { hidden: true }, svg('eye'), 'Incognito: not saved on this phone, gone when you leave this chat or close the app.');
  chatEl.incog.querySelector('svg').style.cssText = 'width:16px;height:16px';
  $('chat').append(chatEl.scroll, h('div.composer', chatEl.incog, h('div.row', h('div.inputbox', chatEl.input, h('div.chips', chatEl.think)), chatEl.send)));
}
function autosize() { const t = chatEl.input; t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, innerHeight * 0.34) + 'px'; }
function scrollDown(force) { const s = chatEl.scroll; if (force || s.scrollHeight - s.scrollTop - s.clientHeight < 140) s.scrollTop = s.scrollHeight; }

// Drafts live with their conversation. Never save an Incognito message or draft.
let draftTimer;
function rememberDraft() {
  const c = state.chat;
  if (!c || c.incognito) return;
  c.draft = chatEl.input.value;
  c.updated = Date.now();
  clearTimeout(draftTimer);
  draftTimer = setTimeout(flushDraft, 400);
}
function flushDraft() {
  if (!draftTimer) return;
  clearTimeout(draftTimer); draftTimer = null;
  const c = state.chat;
  if (!c || c.incognito) return;
  (c.messages.length || c.draft?.trim() ? saveChat(c) : deleteChat(c.id))
    .catch(() => toast('Could not save your draft.', true));
}
function snippet(text, q) {
  const i = Math.max(0, text.toLowerCase().indexOf(q) - 24);
  return (i ? '…' : '') + text.slice(i, i + 105).replace(/\s+/g, ' ');
}
function jumpTo(index) {
  const row = chatEl.messages.children[index];
  if (!row) return;
  row.scrollIntoView({ block: 'center' });
  row.classList.add('found');
  setTimeout(() => row.classList.remove('found'), 2600);
}
function findMessages() {
  const results = h('div', { 'aria-live': 'polite' });
  const input = h('input.search', { type: 'search', placeholder: 'Find in chat', 'aria-label': 'Find in chat' });
  input.addEventListener('input', () => {
    const q = input.value.toLowerCase().trim();
    results.replaceChildren();
    if (!q) return;
    state.chat.messages.forEach((m, i) => {
      if (m.content?.toLowerCase().includes(q)) results.append(h('button.chatitem', { type: 'button', onclick: () => {
        closeOverlay(); jumpTo(i);
      } }, m.role === 'user' ? 'You' : 'OLLM', h('span.preview', snippet(m.content, q))));
    });
    if (!results.childElementCount) results.append(h('p.muted', 'No matching messages.'));
  });
  sheet(h('h2', 'Find in chat'), input, results);
  input.focus();
}
window.addEventListener('pagehide', flushDraft);
function leaveChat() {
  state.drawerTicket = null;
  flushDraft();
  stop();
  if (state.reading) { native.stopSpeaking(); endRead(); }
  chatEl.input.value = '';
  autosize();
}
function newChat(incognito, focus = true) {
  leaveChat();
  if (state.chat && state.chat.incognito) state.chat = null; // leaving an Incognito chat forgets it
  state.chat = { id: newId(), title: 'New chat', messages: [], updated: Date.now(), incognito: !!incognito, lastUsed: Date.now() };
  closeOverlay();
  if (state.screen !== 'chat') show('chat'); else renderBar();
  renderChat();
  if (focus) chatEl.input.focus();
}
function openChat(c, match = -1) {
  if (state.chat?.id === c.id) { closeOverlay(); if (match >= 0) jumpTo(match); return; }
  leaveChat(); state.chat = c; show('chat'); renderChat();
  chatEl.input.value = c.draft || ''; autosize();
  if (match >= 0) jumpTo(match); else scrollDown(true);
}

function renderEmpty() {
  const m = currentModel();
  const have = m && state.have.has(urlOf(m));
  const rec = modelById(suggested());
  const ready = fits(rec, mem.total) && space >= rec.size * 1.05;
  chatEl.empty.replaceChildren(
    h('div.logo', 'OLLM'),
    state.chat && state.chat.incognito ? h('p.muted', 'Incognito chat. Nothing is saved, and it is gone when you leave it.') : h('p.muted', 'Private AI that runs on your phone. Works offline.'),
    have ? h('div.sugs', ['Explain how vaccines work, simply', 'Write a short birthday message', 'Plan a 3-day trip on a budget', 'Help me reply to this email'].map((s) => h('button.sug', { type: 'button', onclick: () => { chatEl.input.value = s; autosize(); rememberDraft(); chatEl.input.focus(); } }, s)))
      : h('div.card', { style: { maxWidth: '420px', textAlign: 'left', marginTop: '12px' } },
        h('h3', 'Download a model to start'),
        h('p.muted.small', !ready ? 'No model fits comfortably right now. Check the memory and free storage in All models.' : `Recommended for this phone (${gb(mem.total)} RAM): ${rec.name}, ${gb(rec.size)}. It is downloaded once and then works without internet.`),
        h('div', { style: { display: 'flex', gap: '8px', marginTop: '10px', flexWrap: 'wrap' } }, ready && h('button.btn.primary', { type: 'button', onclick: () => { S = setSettings({ model: rec.id }); show('models'); startDownload(rec); } }, svg('download'), 'Download ' + rec.name), h('button.btn', { type: 'button', onclick: () => show('models') }, 'All models'))));
}
function renderChat() {
  const c = state.chat;
  chatEl.incog.hidden = !c.incognito;
  chatEl.messages.replaceChildren(...c.messages.map(renderMsg));
  if (c.messages.at(-1)?.role === 'user') {
    chatEl.messages.append(h('button.btn', { type: 'button', onclick: () => {
      if (state.running || state.chat !== c) return;
      if (!currentModel() || !state.have.has(urlOf(currentModel()))) { show('models'); return; }
      answer();
    } }, 'Answer last message'));
  }
  chatEl.empty.hidden = c.messages.length > 0;
  if (!c.messages.length) renderEmpty();
  renderBar();
}
function renderMsg(m) {
  if (m.role === 'user') {
    const el = h('div.msg.user', m.content);
    longPress(el, () => msgMenu(m));
    return el;
  }
  const el = h('div.msg.ai');
  if (m.reasoning) el.append(h('details.reason', h('summary', m.content ? 'Reasoning' : 'Reasoning (no answer yet)'), h('div', m.reasoning)));
  if (m.error) el.append(h('div.error', { role: 'alert' }, m.error));
  if (m.content) el.append(h('div.md', { html: markdown(m.content || '') }));
  if (m.context?.shortened) el.append(h('p.note', 'The model saw the start and end of your message. The middle did not fit.'));
  if (m.context?.omitted) el.append(h('p.note', 'Older turns outside the model’s memory: ' + m.context.omitted));
  if (m.error) el.append(h('button.btn', { type: 'button', onclick: () => redo(m) }, 'Try again'));
  if (m.stopped && !m.content && !m.reasoning) el.append(h('p.note', 'Stopped before the first word.'));
  else if (m.stopped) el.append(h('p.note', 'Stopped by you. This is what the model wrote' + (m.reasoning ? ' and thought (open Reasoning)' : '') + ' up to then.'));
  const readBtn = iconBtn('volume', 'Read aloud', () => read(m, readBtn));
  if (state.reading && state.reading.id === m.id) { readBtn.classList.add('on'); state.reading.btn = readBtn; }
  if (!m.error) el.append(h('div.meta', iconBtn('copy', 'Copy', () => { native.copy(m.content || ''); toast('Copied'); }), readBtn, iconBtn('share', 'Share', () => native.share(m.content || '')), iconBtn('redo', 'Redo', () => redo(m)), h('span.stat', [m.model, m.tps ? m.tps.toFixed(1) + ' tok/s' : ''].filter(Boolean).join(' · '))));
  longPress(el, () => msgMenu(m));
  el.addEventListener('click', (e) => { const a = e.target.closest('a[data-link]'); if (a) { e.preventDefault(); native.openUrl(a.href); } });
  return el;
}
function longPress(el, fn) {
  let t = null;
  el.addEventListener('touchstart', (e) => { if (e.target.closest('button, a, summary')) return; t = setTimeout(() => { native.vibrate(15); fn(); }, 550); }, { passive: true });
  for (const ev of ['touchend', 'touchmove', 'touchcancel']) el.addEventListener(ev, () => clearTimeout(t), { passive: true });
  el.addEventListener('contextmenu', (e) => { if (getSelection().toString()) return; e.preventDefault(); fn(); });
}
function msgMenu(m) {
  menuSheet(null, [
    { icon: 'copy', label: 'Copy', run: () => { native.copy(m.content || ''); toast('Copied'); } },
    { icon: 'share', label: 'Share', run: () => native.share(m.content || '') },
    m.role === 'assistant' ? { icon: 'volume', label: state.reading && state.reading.id === m.id ? 'Stop reading' : 'Read aloud', run: () => read(m) } : null,
    m.role === 'assistant' ? { icon: 'redo', label: 'Redo this answer', run: () => redo(m) } : null,
    !state.chat.incognito && m.role === 'assistant' && !m.error ? { icon: 'plus', label: 'Branch from here', run: () => branchAt(state.chat.messages.indexOf(m) + 1) } : null,
    m.role === 'user' ? { icon: 'edit', label: 'Edit and send again', run: () => editMsg(m) } : null,
  ]);
}

// Read aloud with Android's own text-to-speech (works offline with the phone's voices).
function read(m, btn) {
  if (state.reading && state.reading.id === m.id) { native.stopSpeaking(); endRead(); return; }
  native.stopSpeaking(); endRead();
  const text = String(m.content || '').replace(/```[\s\S]*?```/g, ' (code) ').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/https?:\/\/\S+/g, ' (link) ').replace(/[#*_`>|]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return;
  state.reading = { id: m.id, btn };
  if (btn) btn.classList.add('on');
  native.speak(text, '');
}
function endRead() { if (state.reading && state.reading.btn) state.reading.btn.classList.remove('on'); state.reading = null; }
window.addEventListener('ollm-tts-done', endRead);
window.addEventListener('ollm-no-voice', () => { endRead(); toast('Install an offline voice in your phone’s speech settings.'); });

async function send(text) {
  const c = state.chat;
  const q = (text ?? chatEl.input.value).trim();
  if (!q || !c) return;
  if (state.running) return toast('Wait for the current answer to finish stopping.');
  if (state.removing) return toast('Wait for the model list to refresh.');
  const m = currentModel();
  if (!m || !state.have.has(urlOf(m))) { toast(m ? m.name + ' is not downloaded yet' : 'Choose and download a model first'); show('models'); return; }
  if (text == null) { clearTimeout(draftTimer); draftTimer = null; delete c.draft; chatEl.input.value = ''; autosize(); }
  c.messages.push({ id: newId(), role: 'user', content: q, time: Date.now() });
  if (c.title === 'New chat') c.title = q.replace(/\s+/g, ' ').slice(0, 48);
  await answer();
}
async function answer() {
  if (state.running || state.removing || !state.chat) return;
  const c = state.chat, m = currentModel();
  const { nCtx, gpu, think, keepAwake } = S;
  c.updated = c.lastUsed = Date.now();
  // Save the question before loading the model, even if Android later kills the app.
  if (!c.incognito) saveChat(c).catch(() => toast('Could not save the question.', true));
  chatEl.empty.hidden = true;
  chatEl.messages.replaceChildren(...c.messages.map(renderMsg));
  renderBar();
  const live = h('div.msg.ai'), status = h('div.status', h('span.dot'), h('span', 'Starting'));
  const reason = h('details.reason', { hidden: true }, h('summary', 'Thinking'), h('div'));
  const body = h('div.md');
  live.append(status, reason, body);
  chatEl.messages.append(live);
  scrollDown(true);
  const ac = new AbortController();
  state.running = ac;
  chatEl.send.replaceChildren(svg('stop')); chatEl.send.setAttribute('aria-label', 'Stop');
  if (keepAwake) native.keepAwake(true);
  let partial = { content: '', reasoning: '' }, raf = 0;
  const paint = () => { raf = 0; if (partial.reasoning) { reason.hidden = false; reason.lastChild.textContent = partial.reasoning; } body.innerHTML = markdown(partial.content); if (partial.content || partial.reasoning) status.lastChild.textContent = partial.content ? 'Writing' : 'Thinking'; scrollDown(); };
  let msg, context;
  try {
    await engine.load(m, { nCtx, gpu, onStatus: (t) => { status.lastChild.textContent = t; } });
    if (ac.signal.aborted) throw new DOMException('Stopped', 'AbortError');
    status.lastChild.textContent = 'Reading your message';
    const r = await engine.chat(c.messages.filter((x) => !x.error), { model: m, think, nCtx, signal: ac.signal, onContext: info => { context = info; }, onDelta: (d) => { partial = d; if (!raf) raf = requestAnimationFrame(paint); } });
    if (!r.stopped && !ac.signal.aborted && !r.content?.trim()) throw new Error('The model returned no answer. Retry or select a different model.');
    msg = { id: newId(), role: 'assistant', content: r.content || '', reasoning: r.reasoning || undefined, stopped: !!r.stopped || ac.signal.aborted, model: m.name, tps: r.tps, time: Date.now() };
  } catch (e) {
    msg = ac.signal.aborted ? { id: newId(), role: 'assistant', content: partial.content, reasoning: partial.reasoning || undefined, stopped: true, model: m.name, time: Date.now() }
      : { id: newId(), role: 'assistant', content: partial.content || '', error: (partial.content ? 'Reply interrupted. ' : 'Could not answer. ') + errText(e), model: m.name, time: Date.now() };
  } finally {
    if (raf) cancelAnimationFrame(raf);
    state.running = null;
    native.keepAwake(false);
    chatEl.send.replaceChildren(svg('send')); chatEl.send.setAttribute('aria-label', 'Send');
  }
  if (state.chat !== c) return; // the user left this chat meanwhile
  if (context?.shortened || context?.omitted) msg.context = context;
  c.messages.push(msg);
  c.updated = Date.now();
  live.replaceWith(renderMsg(msg));
  if (!c.incognito) saveChat(c).catch((e) => toast('Could not save the chat: ' + errText(e), true));
  scrollDown();
}
function stop() {
  if (!state.running || state.running.signal.aborted) return;
  state.running.abort();
  chatEl.send.setAttribute('aria-label', 'Stopping');
  toast('Stopping the answer…');
}
// A regular edit or retry creates an independent conversation. The old path stays searchable.
function branchAt(end) {
  const c = state.chat;
  if (state.running || end < 0 || !c) return false;
  if (c.incognito) { c.messages = c.messages.slice(0, end); return true; }
  const branch = { id: newId(), title: 'Branch · ' + c.title.replace(/^Branch · /, '').slice(0, 68),
    messages: c.messages.slice(0, end), updated: Date.now(), lastUsed: Date.now(), incognito: false };
  openChat(branch);
  if (branch.messages.at(-1)?.role === 'assistant') saveChat(branch).catch(() => toast('Could not save the branch.', true));
  toast('New branch. Original kept in Chats.');
  return true;
}
async function redo(m) {
  const c = state.chat;
  if (state.running) return;
  if (!currentModel() || !state.have.has(urlOf(currentModel()))) { show('models'); return; }
  const i = c.messages.indexOf(m);
  if (i < 0) return;
  if (c.incognito && !await confirmSheet('Redo in Incognito?', 'This replaces the answer and any later messages in this private chat.', 'Redo')) return;
  if (c === state.chat && branchAt(i)) answer();
}
function editMsg(m) {
  const c = state.chat;
  if (state.running) return;
  const i = c.messages.indexOf(m);
  const input = h('textarea.search', { 'aria-label': 'Message', style: { margin: '8px 20px', width: 'calc(100% - 40px)', height: '140px', borderRadius: '16px', padding: '12px' } });
  input.value = m.content;
  sheet(h('h2', 'Edit message'), input, h('div.actions', h('button.btn', { type: 'button', onclick: closeOverlay }, 'Cancel'), h('button.btn.primary', { type: 'button', onclick: async () => { const t = input.value.trim(); closeOverlay(); if (!t || state.running || i < 0) return; if (!currentModel() || !state.have.has(urlOf(currentModel()))) { show('models'); return; } if (c.incognito && !await confirmSheet('Edit in Incognito?', 'This replaces the message and any later replies in this private chat.', 'Edit')) return;
    if (state.chat === c && branchAt(i)) send(t); } }, 'Send')));
  setTimeout(() => input.focus(), 50);
}

// ---------- model picker ----------
function pickModel() {
  const have = MODELS.filter((m) => state.have.has(urlOf(m)));
  menuSheet('Model', [
    ...have.map((m) => ({ icon: S.model === m.id ? 'check' : 'box', label: m.name + (S.model === m.id ? ' (in use)' : ''), run: () => { S = setSettings({ model: m.id }); renderBar(); if (state.chat && !state.chat.messages.length) renderEmpty(); toast('Using ' + m.name); } })),
    { icon: 'download', label: have.length ? 'Download more models' : 'Download a model', run: () => show('models') },
  ]);
}

// ---------- models screen ----------
function chooseInstalled() {
  if (currentModel() && state.have.has(urlOf(currentModel()))) return;
  const first = MODELS.find(m => state.have.has(urlOf(m)));
  if (first || S.model) S = setSettings({ model: first?.id ?? null });
}
async function refreshHave() { state.have = await engine.downloaded(); }
function renderModels() {
  mem = native.memory();
  const recId = suggested();
  const page = h('div.page');
  const facts = h('div.facts', h('div', h('b', gb(mem.total)), h('span.muted.small', 'RAM')), h('div', h('b', native.cores() + ' cores'), h('span.muted.small', 'processor')), h('div', h('b', '...'), h('span.muted.small', 'free for models')), h('div', h('b', navigator.gpu ? 'Yes' : 'No'), h('span.muted.small', 'graphics chip (WebGPU)')));
  navigator.storage?.estimate?.().then((e) => { facts.children[2].firstChild.textContent = e && e.quota ? gb(e.quota - e.usage) : 'unknown'; }).catch(() => {});
  page.append(h('div.card', h('h3', 'This phone'), facts, h('p.muted.small', { style: { marginTop: '10px' } }, 'Models are downloaded once (Wi-Fi recommended) and then work without internet. Bigger models are smarter but slower and use more battery.')));
  const ordered = [modelById(recId), ...MODELS.filter((m) => m.id !== recId &&
    (m.size < 2 ** 32 || (self.crossOriginIsolated && native.cores() >= 4)))];
  for (const m of ordered) page.append(modelCard(m, m.id === recId));
  page.append(h('p.muted.small', 'Models come from Hugging Face: Qwen3.5 by Alibaba Qwen, Gemma 4 by Google.'));
  $('models').replaceChildren(h('div.scroll', page));
}
function modelCard(m, rec) {
  const have = state.have.has(urlOf(m)), dl = state.downloads.get(m.id), ok = fits(m, mem.total);
  const room = space >= m.size * 1.05;
  const bar = h('div.progress', { hidden: !dl }, h('div'));
  const label = h('p.muted.small', { hidden: !dl });
  if (dl) { bar.firstChild.style.width = dl.pct + '%'; label.textContent = dl.text; dl.bar = bar; dl.label = label; }
  const card = h('div.card.model',
    h('div.top', h('div', h('h3', m.name, rec && ok && (room || have) ? h('span.badge.rec', 'Recommended') : null, !ok ? h('span.badge.warn', 'Needs ' + m.minRam + ' GB RAM') : null, S.model === m.id && have ? h('span.badge', 'In use') : null),
      h('p.muted.small', m.about), h('p.muted.small', `${gb(m.size)} · speed: ${m.speed}`))),
    bar, label,
    h('div.btns',
      have ? [S.model !== m.id ? h('button.btn.primary', { type: 'button', onclick: () => { S = setSettings({ model: m.id }); renderModels(); toast('Using ' + m.name); } }, 'Use') : null, h('button.btn', { type: 'button', onclick: () => removeModel(m) }, svg('trash'), 'Delete')]
        : !room && !dl ? h('p.muted.small', 'Free up storage to download this model.') : dl ? h('button.btn', { type: 'button', onclick: () => dl.ac.abort() }, 'Cancel download')
          : h('button.btn' + (rec ? '.primary' : ''), { type: 'button', onclick: () => startDownload(m) }, svg('download'), 'Download ' + gb(m.size))));
  return card;
}
async function startDownload(m) {
  if (state.downloads.has(m.id) || state.removing) return;
  if (state.downloads.size) return toast('Let the current model finish downloading or cancel it first.');
  if (!fits(m, mem.total) && !(await confirmSheet(m.name + ' may be too big', `It needs about ${m.minRam} GB of RAM and this phone has ${gb(mem.total)}. It may crash or be very slow. A smaller model is recommended.`, 'Download anyway'))) return;
  const ac = new AbortController();
  const dl = { ac, pct: 0, text: 'Starting download', bar: null, label: null };
  state.downloads.set(m.id, dl);
  if (state.screen === 'models') renderModels();
  const t0 = Date.now();
  try {
    await engine.download(m, { signal: ac.signal, onProgress: (l, t, verifying) => {
      dl.pct = Math.min(100, (l / (t || m.size)) * 100);
      const speed = l / Math.max(1, (Date.now() - t0) / 1000);
      dl.text = verifying ? `Checking model · ${Math.round(dl.pct)}%` : `${gb(l)} of ${gb(t)} · ${(speed / 1e6).toFixed(1)} MB/s` + (speed > 0 ? ` · about ${Math.max(1, Math.round((t - l) / speed / 60))} min left` : '');
      if (dl.bar) dl.bar.firstChild.style.width = dl.pct + '%';
      if (dl.label) dl.label.textContent = dl.text;
    } });
    await refreshHave();
    if (!currentModel() || !state.have.has(urlOf(currentModel()))) S = setSettings({ model: m.id });
    toast(m.name + ' is ready');
  } catch (e) {
    toast(ac.signal.aborted ? 'Download cancelled. It continues where it stopped next time.' : /HTTP 502|Failed to fetch/i.test(errText(e)) ? 'Cannot reach the model host. Check your connection and retry the download.' : 'Download failed: ' + errText(e), !ac.signal.aborted);
  } finally {
    await refreshPhone();
    state.downloads.delete(m.id);
    if (state.screen === 'models') renderModels();
    if (state.screen === 'chat' && state.chat && !state.chat.messages.length) renderEmpty();
    renderBar();
  }
}
async function removeModel(m) {
  if (!canRemoveModels()) return;
  if (!(await confirmSheet('Delete ' + m.name + '?', `This frees ${gb(m.size)}. You can download it again later.`, 'Delete', true))) return;
  state.removing = true;
  try { await engine.remove(m); await refreshHave(); chooseInstalled(); await refreshPhone(); toast(m.name + ' deleted'); } catch (e) { toast('Could not delete: ' + errText(e), true); }
  finally { state.removing = false; }
  if (state.screen === 'models') renderModels();
  renderBar();
}
function canRemoveModels() {
  if (state.running || state.downloads.size || state.removing) {
    toast('Finish or stop the active answer or download before deleting models.');
    return false;
  }
  return true;
}
async function clearModels() {
  if (!canRemoveModels() || !await confirmSheet('Delete all downloaded models?', 'This frees their space. You can download them again.', 'Delete all', true)) return;
  state.removing = true;
  try {
    await engine.removeAll();
    await refreshHave(); chooseInstalled(); await refreshPhone();
    toast('All models deleted');
  } catch (e) {
    await refreshHave().catch(() => {});
    chooseInstalled(); toast('Could not delete all models. ' + errText(e), true);
  } finally { state.removing = false; }
  if (state.screen === 'settings') renderSettings();
  renderBar();
}

// ---------- settings screen ----------
function seg(value, options, onPick) {
  const box = h('div.seg', { role: 'radiogroup' });
  for (const [v, label] of options) box.append(h('button' + (v === value ? '.on' : ''), { type: 'button', role: 'radio', 'aria-checked': String(v === value), onclick: () => { onPick(v); box.querySelectorAll('button').forEach((b) => { const on = b.textContent === label; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }); } }, label));
  return box;
}
function toggle(on, onChange, label) { const b = h('button.switch' + (on ? '.on' : ''), { type: 'button', role: 'switch', 'aria-checked': String(!!on), 'aria-label': label, onclick: () => { const v = !b.classList.contains('on'); b.classList.toggle('on', v); b.setAttribute('aria-checked', String(v)); onChange(v); } }); return b; }
const setting = (title, sub, control) => h('div.setting', h('div', h('div', title), sub ? h('div.muted.small', sub) : null), control);
function renderSettings() {
  const info = engine.info();
  const page = h('div.page',
    h('div.card', h('h3', 'Appearance'), setting('Theme', null, seg(S.theme, [['system', 'Phone'], ['light', 'Light'], ['dark', 'Dark']], (v) => { S = setSettings({ theme: v }); applyTheme(); }))),
    h('div.card', h('h3', 'Answers'),
      setting('Think before answering', 'Smarter on hard questions, but slower. You can also switch it per message with the Think button.', toggle(S.think, (v) => { S = setSettings({ think: v }); chatEl.think.classList.toggle('on', v); chatEl.think.setAttribute('aria-pressed', String(v)); }, 'Think before answering')),
      setting('Memory for long chats', 'More remembers more of the chat but uses more RAM.', seg(S.nCtx, [[2048, 'Less'], [4096, 'Normal'], [8192, 'More']], (v) => { S = setSettings({ nCtx: v }); })),
      setting('Use the graphics chip', navigator.gpu ? 'Usually faster. If a model fails on it, OLLM uses the processor.' : 'Not available on this phone; the processor is used.', seg(S.gpu, [['auto', 'Auto'], ['off', 'Off']], (v) => { S = setSettings({ gpu: v }); })),
      setting('Keep the screen on while answering', null, toggle(S.keepAwake, (v) => { S = setSettings({ keepAwake: v }); }, 'Keep the screen on while answering'))),
    h('div.card', h('h3', 'Privacy'),
      h('p.muted.small', 'Everything runs on this phone. Chats are stored only in this app and are never uploaded. The internet is used only to download models from Hugging Face. There are no accounts, ads or tracking.'),
      setting('Delete all chats', null, h('button.btn.danger', { type: 'button', onclick: async () => { if (state.running) return toast('Stop the active answer first.'); if (await confirmSheet('Delete all chats?', 'Every saved chat is removed from this phone.', 'Delete all', true)) { flushDraft();
        try { await clearChats(); state.chats = []; } catch { toast('Could not delete all chats.', true); return; }
        if (!state.chat?.incognito) { state.chat = null; newChat(false); show('settings'); } toast('All chats deleted'); } } }, 'Delete')),
      setting('Delete all models', null, h('button.btn.danger', { type: 'button', onclick: clearModels }, 'Delete'))),
    h('div.card', h('h3', 'About'),
      h('p.muted.small', `OLLM for Android ${native.version()} · engine: wllama (llama.cpp) · ${info.isolated ? 'multi-thread capable' : 'single thread'}${navigator.gpu ? ' · WebGPU available' : ''}`),
      h('p.muted.small', 'Open source under the Apache License 2.0. Made by the OLLM project; OLLM for Windows, macOS and Linux is on the website.'),
      h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' } },
        h('button.btn', { type: 'button', onclick: () => native.openUrl('https://brknue.github.io/OLLM/') }, 'Website'),
        h('button.btn', { type: 'button', onclick: () => native.openUrl('https://github.com/brknue/OLLM') }, 'Source code'),
        h('button.btn', { type: 'button', onclick: () => native.openUrl('https://github.com/brknue/OLLM/blob/main/android/NOTICE.md') }, 'Licenses'))));
  $('settings').replaceChildren(h('div.scroll', page));
}

// ---------- first start ----------
function welcome() {
  const rec = modelById(suggested());
  sheet(h('h2', 'Welcome to OLLM'),
    h('p', 'Private AI that runs completely on your phone. Your chats never leave it, and it works without internet.'),
    h('p.muted.small', `This phone has ${gb(mem.total)} of RAM and ${native.cores()} processor cores. We suggest ${rec.name} (${gb(rec.size)} download, once). Wi-Fi is recommended.`),
    h('div.actions', h('button.btn', { type: 'button', onclick: () => { closeOverlay(); S = setSettings({ welcomed: true }); } }, 'Later'), h('button.btn.primary', { type: 'button', onclick: () => { closeOverlay(); S = setSettings({ welcomed: true, model: rec.id }); show('models'); startDownload(rec); } }, 'Download ' + rec.name)));
}

// Text shared from another app ("Share > OLLM") starts a new message.
let pendingText = '';
window.ollmShared = (text) => { if (!state.chat) { pendingText = String(text || ''); return; } if (state.running) { toast('Stop the current answer before sharing text.'); return; } newChat(false); chatEl.input.value = String(text || ''); autosize(); chatEl.input.focus(); };

// ---------- Incognito after 32 hours, app lifecycle ----------
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { flushDraft(); native.stopSpeaking(); endRead(); return; }
  if (state.chat && state.chat.incognito && Date.now() - state.chat.lastUsed > 32 * 3600e3) { newChat(false); toast('Incognito chat deleted after 32 hours without use'); }
});

// ---------- self-test (CI: the app is started with #selftest) ----------
async function selftest() {
  const out = { stage: 'download', isolated: !!self.crossOriginIsolated, webgpu: !!navigator.gpu, ram: mem.total };
  try {
    const m = modelById('qwen3.5-0.8b');
    const t0 = Date.now();
    out.cached = state.have.has(urlOf(m));
    if (!out.cached) await engine.download(m, { onProgress: (_, __, verifying) => { if (verifying) out.stage = 'verify'; } });
    out.downloadSecs = Math.round((Date.now() - t0) / 1000);
    out.stage = 'load'; console.log('OLLM_TEST_LOAD');
    await engine.load(m, { nCtx: 2048, gpu: 'off' });
    out.stage = 'chat'; console.log('OLLM_TEST_CHAT');
    out.threads = engine.info().threads;
    const r = await engine.chat([{ role: 'user', content: 'What is 2 + 3? Reply with the number only.' }], { model: m, think: false, nCtx: 2048 });
    out.answer = r.content.slice(0, 80); out.tps = Math.round(r.tps * 10) / 10; out.ok = /\b5\b/.test(r.content);
    if (out.ok && out.cached) {
      out.stage = 'recall';
      const history = [
        { role: 'user', content: 'The observatory project is named ORCHID.' },
        { role: 'assistant', content: 'Understood.' },
        { role: 'user', content: 'Describe a long walk.' },
        { role: 'assistant', content: 'A green field, then a tree. '.repeat(350) },
        { role: 'user', content: 'What is the observatory project named? Reply with the single name only.' }
      ];
      const recall = await engine.chat(history, { model: m, think: false, nCtx: 2048 });
      out.recalled = /\borchid\b/i.test(recall.content); out.ok = out.recalled;
    }
  } catch (e) { out.ok = false; out.error = errText(e); }
  console.log('OLLM_SELFTEST ' + JSON.stringify(out));
  document.body.dataset.selftest = out.ok ? 'ok' : 'fail';
}

// ---------- start ----------
(async () => {
  applyTheme();
  buildChat();
  await refreshPhone();
  await refreshHave().catch(() => {});
  chooseInstalled();
  newChat(false, false);
  show('chat');
  if (location.hash === '#selftest') { selftest(); return; }
  if (pendingText) { window.ollmShared(pendingText); pendingText = ''; return; }
  if (!S.welcomed && !state.have.size && fits(MODELS[0], mem.total) && space >= MODELS[0].size * 1.05) welcome();
})();
