// OLLM interface shell: sidebar, tabs, split view, shortcuts, session restore and global dialogs.
import { api, h, icon, iconBtn, btn, toast, modal, guard, cleanErr, fmtTime, openLink, confirmBox } from './ui.js';
import { checkForUpdates, markAvailable } from './updates.js';
import { readAloud } from './reader.js';
import * as chat from './views/chat.js';
import * as browser from './views/browser.js';
import * as code from './views/code.js';
import * as terminal from './views/terminal.js';
import * as modelsView from './views/models.js';
import * as images from './views/images.js';
import * as knowledge from './views/knowledge.js';
import * as activity from './views/activity.js';
import * as settingsView from './views/settings.js';
import * as extensionsView from './views/extensions.js';
import * as automationsView from './views/automations.js';
import * as flowsView from './views/flows.js';
import * as brainView from './views/brain.js';
import * as studioView from './views/studio.js';
import { firstRun } from './views/welcome.js';
import { setupSystemControls } from './syscontrols.js';

const VIEWS = {
  chat: { mod: chat, icon: 'chat', title: 'New chat' },
  browser: { mod: browser, icon: 'globe', title: 'Browser' },
  code: { mod: code, icon: 'code', title: 'Code' },
  terminal: { mod: terminal, icon: 'terminal', title: 'Terminal' },
  models: { mod: modelsView, icon: 'box', title: 'Models', single: true },
  images: { mod: images, icon: 'image', title: 'Create', single: true },
  knowledge: { mod: knowledge, icon: 'book', title: 'Knowledge & memory', single: true },
  activity: { mod: activity, icon: 'activity', title: 'Activity', single: true },
  settings: { mod: settingsView, icon: 'settings', title: 'Settings', single: true },
  automations: { mod: automationsView, icon: 'refresh', title: 'Automations', single: true },
  flows: { mod: flowsView, icon: 'grid', title: 'Workflows', single: true },
  brain: { mod: brainView, icon: 'brain', title: 'Second brain', single: true },
  extensions: { mod: extensionsView, icon: 'layers', title: 'Skills and tools', single: true },
  studio: { mod: studioView, icon: 'image', title: 'AI tools', single: true },
};

export const app = {
  tabs: [], active: null, split: null, closed: [], info: null, settings: null, running: new Set(),
  open, closeTab, activate, refreshChats, setTitle, saveSession, openChat,
};
window.__ollmApp = app; // for debugging in DevTools only

const $ = (id) => document.getElementById(id);
let nextId = 1;

function makeTab(type, state = {}, opts = {}) {
  const v = VIEWS[type];
  const tab = { id: nextId++, type, title: opts.title || v.title, pinned: !!opts.pinned, state };
  tab.view = v.mod.create(tab, app);
  tab.view.el.classList.add('view');
  return tab;
}

function open(type, state = {}, opts = {}) {
  if (VIEWS[type].single) { const t = app.tabs.find((x) => x.type === type); if (t) { activate(t.id); if (t.view.focus) t.view.focus(state); return t; } }
  const tab = makeTab(type, state, opts);
  const at = opts.after ? app.tabs.findIndex((t) => t.id === opts.after) + 1 : app.tabs.length;
  app.tabs.splice(at || app.tabs.length, 0, tab);
  if (opts.background) renderTabs(); else activate(tab.id);
  saveSession();
  return tab;
}

function openChat(convId, hit = null) {
  const existing = app.tabs.find(t => t.type === 'chat' && t.state.convId === convId);
  if (existing) {
    activate(existing.id);
    if (hit?.messageId) existing.view.reveal(hit);
    return;
  }
  const cur = app.tabs.find(t => t.id === app.active);
  if (cur?.type === 'chat' && cur.view.isEmpty()) { cur.view.load(convId, hit); return; }
  open('chat', { convId, hit });
}

function activate(id) {
  const tab = app.tabs.find((t) => t.id === id);
  if (!tab) return;
  const prev = app.tabs.find((t) => t.id === app.active);
  if (prev && prev !== tab && prev.id !== app.split && prev.view.onHide) prev.view.onHide();
  app.active = id;
  for (const row of $('chat-list').querySelectorAll('[data-chat]')) {
    row.classList.toggle('active', row.dataset.chat === tab.state.convId);
  }
  if (app.split === id) app.split = null;
  renderPanes();
  renderTabs();
  if (tab.view.onShow) tab.view.onShow();
  saveSession();
}

async function closeTab(id) {
  const tab = app.tabs.find(t => t.id === id);
  if (!tab || tab.closing) return;
  tab.closing = true;
  try {
    if (tab.view.canClose && !(await tab.view.canClose())) return;
  } finally { tab.closing = false; }
  const i = app.tabs.indexOf(tab);
  if (i < 0) return;
  if (tab.view.dispose) tab.view.dispose();
  tab.view.el.remove();
  app.tabs.splice(i, 1);
  if (!tab.view.incognito?.()) app.closed.push({ type: tab.type, state: tab.view.state ? tab.view.state() : tab.state, title: tab.title });
  if (app.closed.length > 20) app.closed.shift();
  if (app.split === id) app.split = null;
  if (app.active === id) {
    const next = app.tabs[i] || app.tabs[i - 1];
    if (next) activate(next.id); else open('chat');
  } else { renderTabs(); renderPanes(); }
  saveSession();
}

function restoreClosed() { const c = app.closed.pop(); if (c) open(c.type, c.state, { title: c.title }); }
function duplicate(id) { const t = app.tabs.find((x) => x.id === id); if (t?.view.incognito?.()) return open('chat', { isPrivate: true }, { after: id });
  if (t && !VIEWS[t.type].single) open(t.type, t.view.state ? t.view.state() : t.state, { after: id, title: t.title }); }
function setTitle(tab, title) { tab.title = String(title || VIEWS[tab.type].title).slice(0, 80); renderTabs(); saveSession(); }

function renderPanes() {
  const main = $('panes');
  const keep = [app.active, app.split].filter(Boolean);
  for (const t of app.tabs) {
    if (!keep.includes(t.id)) { if (t.view.el.parentNode) t.view.el.remove(); }
  }
  main.classList.toggle('split', !!app.split);
  for (const id of keep) {
    const t = app.tabs.find((x) => x.id === id);
    if (t && t.view.el.parentNode !== main) main.append(t.view.el);
  }
  // Order: active left, split right
  const a = app.tabs.find((t) => t.id === app.active);
  if (a) main.prepend(a.view.el);
}

let dragId = null;
function renderTabs() {
  const bar = $('tabs');
  bar.replaceChildren();
  const sorted = [...app.tabs.filter((t) => t.pinned), ...app.tabs.filter((t) => !t.pinned)];
  app.tabs = sorted;
  for (const t of sorted) {
    const el = h('div.tab' + (t.id === app.active ? '.active' : '') + (t.id === app.split ? '.split' : '') + (t.pinned ? '.pinned' : ''), {
      role: 'tab', 'aria-selected': String(t.id === app.active), draggable: 'true', title: t.title,
      onclick: (e) => { if (e.ctrlKey && t.id !== app.active) { app.split = t.id; renderPanes(); renderTabs(); if (t.view.onShow) t.view.onShow(); } else activate(t.id); },
      onauxclick: (e) => { if (e.button === 1 && !t.pinned) closeTab(t.id); },
      oncontextmenu: (e) => { e.preventDefault(); tabMenu(t, e); },
      ondragstart: () => { dragId = t.id; },
      ondragover: (e) => e.preventDefault(),
      ondrop: (e) => { e.preventDefault(); if (dragId === null || dragId === t.id) return; const from = app.tabs.findIndex((x) => x.id === dragId); const [m] = app.tabs.splice(from, 1); app.tabs.splice(app.tabs.findIndex((x) => x.id === t.id), 0, m); dragId = null; renderTabs(); saveSession(); },
    }, icon(VIEWS[t.type].icon, 15), t.pinned ? null : h('span.tab-title', t.title), app.running.has(t.id) ? h('span.dot', { title: 'Working' }) : null,
    t.pinned ? null : h('button.tab-close', { type: 'button', title: 'Close tab (Ctrl+W)', 'aria-label': 'Close tab', onclick: (e) => { e.stopPropagation(); closeTab(t.id); } }, icon('x', 13)));
    bar.append(el);
  }
  bar.append(h('button.tab-new', { type: 'button', title: 'New tab (Ctrl+T)', 'aria-label': 'New tab', onclick: (e) => newTabMenu(e) }, icon('plus', 16)));
  // Many tabs scroll sideways; the active one always stays in view.
  requestAnimationFrame(() => { const a = bar.querySelector('.tab.active'); if (a) a.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
}
$('tabs').addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { $('tabs').scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });

export function popMenu(e, items) {
  document.querySelectorAll('.menu').forEach((m) => m.remove());
  const m = h('div.menu', { role: 'menu' }, items.filter(Boolean).map((it) => it === '-' ? h('hr') : h('button.menu-item', { type: 'button', role: 'menuitem', onclick: () => { m.remove(); it.run(); } }, it.icon ? icon(it.icon, 15) : h('span.sp'), h('span', it.label), it.key ? h('kbd', it.key) : null)));
  document.body.append(m);
  const r = (e.currentTarget || e.target).getBoundingClientRect();
  const x = e.clientX && e.type === 'contextmenu' ? e.clientX : r.left, y = e.clientY && e.type === 'contextmenu' ? e.clientY : r.bottom + 4;
  m.style.left = Math.min(x, innerWidth - m.offsetWidth - 8) + 'px';
  m.style.top = Math.min(y, innerHeight - m.offsetHeight - 8) + 'px';
  setTimeout(() => document.addEventListener('click', () => m.remove(), { once: true }), 0);
  // Keyboard: arrows and Home/End move, Esc or Tab closes.
  m.addEventListener('keydown', (k) => {
    const items = [...m.querySelectorAll('button.menu-item')], i = items.indexOf(document.activeElement);
    const go = (n) => { k.preventDefault(); items[(n + items.length) % items.length].focus(); };
    if (k.key === 'ArrowDown') go(i + 1); else if (k.key === 'ArrowUp') go(i - 1); else if (k.key === 'Home') go(0); else if (k.key === 'End') go(items.length - 1);
    else if (k.key === 'Escape' || k.key === 'Tab') { k.preventDefault(); m.remove(); }
  });
  const first = m.querySelector('button'); if (first) first.focus();
}

function newTabMenu(e) {
  popMenu(e, [
    { label: 'Chat', icon: 'chat', key: 'Ctrl+T', run: () => open('chat') },
    { label: 'Browser', icon: 'globe', run: () => open('browser') },
    { label: 'Code editor', icon: 'code', run: () => open('code') },
    { label: 'Terminal', icon: 'terminal', key: 'Ctrl+`', run: () => open('terminal') },
    { label: 'Image studio', icon: 'image', run: () => open('images') },
  ]);
}

function tabMenu(t, e) {
  popMenu(e, [
    { label: t.pinned ? 'Unpin' : 'Pin', icon: 'pin', run: () => { t.pinned = !t.pinned; renderTabs(); saveSession(); } },
    VIEWS[t.type].single || t.view.incognito?.() ? null : { label: 'Duplicate', icon: 'copy', run: () => duplicate(t.id) },
    t.id !== app.active ? { label: 'Open in split view', icon: 'split', run: () => { app.split = t.id; renderPanes(); renderTabs(); } } : null,
    app.split ? { label: 'Close split view', icon: 'sidebar', run: () => { app.split = null; renderPanes(); renderTabs(); } } : null,
    '-',
    { label: 'Close', icon: 'x', key: 'Ctrl+W', run: () => closeTab(t.id) },
    { label: 'Close other tabs', run: async () => { for (const x of [...app.tabs]) if (x.id !== t.id && !x.pinned) await closeTab(x.id); } },
    { label: 'Reopen closed tab', icon: 'undo', key: 'Ctrl+Shift+T', run: restoreClosed },
  ]);
}

// ---------- sidebar ----------
async function refreshChats() {
  const list = await guard(() => api['chat:list']()) || [];
  const box = $('chat-list');
  box.replaceChildren();
  if (!list.length) { box.append(h('p.muted.small.pad', 'Your conversations appear here.')); return; }
  let lastGroup = '';
  for (const c of list) {
    const g = c.pinned ? 'Pinned' : groupOf(c.updated);
    if (g !== lastGroup) { box.append(h('div.side-group', g)); lastGroup = g; }
    const activeTab = app.tabs.find((t) => t.id === app.active);
    box.append(h('div.chat-item' + (activeTab && activeTab.state.convId === c.id ? '.active' : ''), {
      role: 'button', tabIndex: 0, dataset: { chat: c.id }, title: c.title, onclick: () => openChat(c.id), onkeydown: (e) => { if (e.key === 'Enter') openChat(c.id); },
      oncontextmenu: (e) => { e.preventDefault(); chatMenu(c, e); },
    }, h('span.chat-title', c.title), h('button.chat-more', { type: 'button', 'aria-label': 'More', onclick: (e) => { e.stopPropagation(); chatMenu(c, e); } }, icon('more', 15))));
  }
}
function groupOf(iso) {
  const d = (Date.now() - new Date(iso)) / 86400000;
  return d < 1 && new Date(iso).toDateString() === new Date().toDateString() ? 'Today' : d < 7 ? 'This week' : d < 31 ? 'This month' : 'Older';
}
function chatMenu(c, e) {
  popMenu(e, [
    { label: 'Open in new tab', icon: 'plus', run: () => open('chat', { convId: c.id }) },
    { label: c.pinned ? 'Unpin' : 'Pin', icon: 'pin', run: async () => { await guard(() => api['chat:update'](c.id, { pinned: !c.pinned })); refreshChats(); } },
    { label: 'Rename', icon: 'edit', run: async () => { const { promptText } = await import('./ui.js'); const t = await promptText('Rename conversation', 'Title', c.title); if (t) { await guard(() => api['chat:update'](c.id, { title: t })); refreshChats(); app.tabs.filter((x) => x.state.convId === c.id).forEach((x) => setTitle(x, t)); } } },
    { label: 'Export as Markdown', icon: 'download', run: () => guard(() => api['chat:export'](c.id)) },
    '-',
    { label: 'Delete', icon: 'trash', run: async () => { if (await confirmBox('Delete conversation', `Delete "${c.title}"? This cannot be undone.`, 'Delete', true)) { if (!await guard(() => api['chat:delete'](c.id))) return;
      for (const tab of app.tabs.filter(x => x.state.convId === c.id)) await closeTab(tab.id);
      app.closed = app.closed.filter(x => x.state?.convId !== c.id);
      refreshChats(); } } },
  ]);
}

async function globalSearch() {
  const input = h('input.input', { placeholder: 'Search saved chats', 'aria-label': 'Search saved chats', type: 'search' });
  const results = h('div.search-results', { 'aria-live': 'polite' });
  let timer, revision = 0, dismiss;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim(), request = ++revision;
    results.replaceChildren();
    if (!q) return;
    timer = setTimeout(async () => {
      const hits = await guard(() => api['chat:search'](q)) || [];
      if (request !== revision || !input.isConnected) return;
      if (!hits.length) results.append(h('p.muted', 'No conversations match.'));
      for (const r of hits) results.append(h('button.result', { type: 'button', onclick: () => {
        dismiss(); openChat(r.id, r);
      } }, h('strong', r.title + (r.otherVersion ? ' · Other version' : '')), h('span.muted', r.snippet)));
      if (!app.settings.offline) results.append(h('button.result', { type: 'button', onclick: () => {
        dismiss(); open('browser', { url: q });
      } }, 'Search the web for “' + q + '”'));
    }, 170);
  });
  input.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); results.querySelector('button strong')?.parentElement.click(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); results.querySelector('button')?.focus(); }
  });
  await modal('Search', close => { dismiss = close; return h('div', input, results); }, []);
  ++revision; clearTimeout(timer);
}

function websitesMenu(e) {
  popMenu(e, app.info.sites.map((s) => ({ label: s.name + ' — ' + s.note, icon: 'globe', run: () => openLink(s.url) })).concat(['-',
    { label: 'GitHub profile', icon: 'github', run: () => openLink(app.info.links.github) },
    { label: 'OLLM releases', icon: 'download', run: () => openLink(app.info.links.releases) },
    { label: 'Documentation', icon: 'book', run: () => openLink(app.info.links.docs) },
    { label: 'Changelog', icon: 'layers', run: () => openLink(app.info.links.changelog) },
    { label: 'Report an issue', icon: 'edit', run: () => openLink(app.info.links.issues) },
  ]));
}

// ---------- agent approvals and emergency stop ----------
async function panic() {
  await guard(() => api['privacy:panic']());
  app.running.clear(); $('estop').hidden = true; renderTabs();
  toast('Panic: everything stopped, microphone off, Incognito chats forgotten, browser data wiped');
}

function setupConfirm() {
  api.on('agent:confirm', async (req) => {
    const body = h('div.confirm',
      h('p', h('strong', ({ fs_write: 'Change files', command: 'Run a command', web: 'Use the internet', memory: 'Save to memory', fs_read: 'Read files' })[req.kind] || req.tool), ' — ', req.reason),
      req.destructive ? h('p.warn', icon('shield', 16), ' This command can delete or change things that may not be recoverable. Read it carefully.') : null,
      h('pre.preview', req.preview));
    const ok = await modal('The agent wants to act', body, [{ label: 'Decline', value: false }, { label: req.destructive ? 'Run it anyway' : 'Allow once', value: true, primary: !req.destructive, danger: req.destructive }]);
    api['agent:confirm-reply'](req.id, ok === true);
  });
  $('panic').addEventListener('click', panic);
  $('estop').addEventListener('click', async () => { await api['chat:stopAll'](); await guard(() => api['media:stop']()); toast('Stopped all AI actions'); });
}
export function setRunning(tabId, on) {
  if (on) app.running.add(tabId); else app.running.delete(tabId);
  $('estop').hidden = app.running.size === 0;
  renderTabs();
}

// ---------- shortcuts ----------
const DEFAULT_KEYS = {
  newTab: 'Ctrl+T', closeTab: 'Ctrl+W', reopenTab: 'Ctrl+Shift+T', nextTab: 'Ctrl+Tab', prevTab: 'Ctrl+Shift+Tab', search: 'Ctrl+K', findChat: 'Ctrl+F',
  sidebar: 'Ctrl+B', settings: 'Ctrl+,', terminal: 'Ctrl+`', split: 'Ctrl+\\', stop: 'Ctrl+Shift+X', models: 'Ctrl+M', panic: 'Ctrl+Shift+P',
  incognito: 'Ctrl+Shift+N', browserTab: 'Ctrl+Shift+B', focusInput: 'Ctrl+L', copyLast: 'Ctrl+Shift+C', redoLast: 'Ctrl+Shift+R', readLast: 'Ctrl+Shift+S',
  workflows: 'Ctrl+Shift+W', aiTools: 'Ctrl+Shift+A', knowledge: 'Ctrl+Shift+K', zoomIn: 'Ctrl+=', zoomOut: 'Ctrl+-', zoomReset: 'Ctrl+0', fullscreen: 'F11', help: 'Ctrl+/',
};
export const SHORTCUT_LABELS = { newTab: 'New chat tab', closeTab: 'Close tab', reopenTab: 'Reopen closed tab', nextTab: 'Next tab', prevTab: 'Previous tab', search: 'Search', findChat: 'Find in chat or model library', sidebar: 'Toggle sidebar', settings: 'Settings', terminal: 'New terminal', split: 'Toggle split view', stop: 'Emergency stop', models: 'Models', panic: 'Panic',
  incognito: 'New Incognito chat', browserTab: 'New browser tab', focusInput: 'Go to the message box or address bar', copyLast: 'Copy the last answer', redoLast: 'Redo the last answer', readLast: 'Read the last answer aloud (again to stop)',
  workflows: 'Workflows', aiTools: 'AI tools', knowledge: 'Knowledge and memory', zoomIn: 'Zoom in', zoomOut: 'Zoom out', zoomReset: 'Reset zoom', fullscreen: 'Full screen', help: 'Show keyboard shortcuts' };
export function shortcuts() { return { ...DEFAULT_KEYS, ...((app.settings && app.settings.shortcuts) || {}) }; }
export function comboOf(e) { return [e.ctrlKey || e.metaKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : '', e.key.length === 1 ? e.key.toUpperCase() : e.key].filter(Boolean).join('+'); }
const ACTIONS = {
  newTab: () => open('chat'), closeTab: () => { const t = app.tabs.find((x) => x.id === app.active); if (t && !t.pinned) closeTab(t.id); }, reopenTab: restoreClosed,
  nextTab: () => cycle(1), prevTab: () => cycle(-1), search: globalSearch, findChat: () => activeView()?.findChat?.(), sidebar: toggleSidebar, settings: () => open('settings'), terminal: () => open('terminal'),
  split: () => { if (app.split) app.split = null; else { const other = app.tabs.find((t) => t.id !== app.active); if (other) app.split = other.id; } renderPanes(); renderTabs(); },
  stop: () => $('estop').click(), models: () => open('models'), panic: () => panic(),
  incognito: () => open('chat', { isPrivate: true }), browserTab: () => open('browser'),
  focusInput: () => { const v = activeView(); if (v && v.focus) v.focus(); else { const f = document.querySelector('#panes > .view:not([hidden]) textarea, #panes > .view:not([hidden]) input[type=text]'); if (f) f.focus(); } },
  copyLast: () => { const v = activeView(); if (v && v.copyLast) v.copyLast(); }, redoLast: () => { const v = activeView(); if (v && v.redoLast) v.redoLast(); }, readLast: () => { const v = activeView(); if (v && v.readLast) v.readLast(); },
  workflows: () => open('flows'), aiTools: () => open('studio'), knowledge: () => open('knowledge'),
  zoomIn: () => api['ui:zoom'](1), zoomOut: () => api['ui:zoom'](-1), zoomReset: () => api['ui:zoom'](0), fullscreen: () => api['ui:fullscreen'](), help: () => shortcutHelp(),
};
// In the terminal, keys like Ctrl+L or Ctrl+Shift+C belong to the shell; only these work there.
const TERMINAL_KEYS = new Set(['newTab', 'closeTab', 'reopenTab', 'nextTab', 'prevTab', 'search', 'sidebar', 'settings', 'split', 'stop', 'panic', 'help', 'zoomIn', 'zoomOut', 'zoomReset', 'fullscreen']);
function activeView() { const t = app.tabs.find((x) => x.id === app.active); return t && t.view; }
function shortcutHelp() {
  const keys = shortcuts();
  const rows = Object.entries(SHORTCUT_LABELS).map(([k, label]) => h('tr', h('td', label), h('td', h('kbd', keys[k] || ''))));
  const fixed = [['Go to tab 1 to 8', 'Ctrl+1 ... Ctrl+8'], ['Go to the last tab', 'Ctrl+9'], ['Send the message', 'Enter'], ['New line in a message', 'Shift+Enter'], ['Stop the answer or reading', 'Esc'], ['Menu for a message, tab, chat or text', 'Right-click']];
  modal('Keyboard shortcuts', h('div', h('table.keys', h('tbody', rows, fixed.map(([a, b]) => h('tr', h('td', a), h('td', h('kbd', b)))))), h('p.muted.small', 'Change them in Settings > Keyboard shortcuts.')), [{ label: 'Close', value: true, primary: true }]);
}
function cycle(d) { const i = app.tabs.findIndex((t) => t.id === app.active); const n = app.tabs[(i + d + app.tabs.length) % app.tabs.length]; if (n) activate(n.id); }
function toggleSidebar() { document.body.classList.toggle('no-sidebar'); localStorage.setItem('sidebar', document.body.classList.contains('no-sidebar') ? 'off' : 'on'); }
document.addEventListener('keydown', (e) => {
  if (e.isComposing || e.defaultPrevented) return;
  const combo = comboOf(e);
  if (document.querySelector('dialog[open]') && combo.toLowerCase() !== shortcuts().panic?.toLowerCase()) return;
  const inTerminal = !!(e.target && e.target.closest && e.target.closest('.xterm'));
  // Ctrl+1..8 go to that tab, Ctrl+9 to the last one.
  if (/^Ctrl\+[1-9]$/.test(combo) && app.tabs.length) { e.preventDefault(); const n = Number(combo.slice(-1)); const t = n === 9 ? app.tabs[app.tabs.length - 1] : app.tabs[n - 1]; if (t) activate(t.id); return; }
  const keys = shortcuts();
  // Symbols that need Shift on some keyboards (/ and = on German ones) match with or without it; Ctrl++ zooms in too.
  const plain = /^(Ctrl\+)?(Alt\+)?Shift\+[^A-Za-z0-9]$/.test(combo) ? combo.replace('Shift+', '') : combo;
  const tries = [combo, plain, plain === 'Ctrl++' ? 'Ctrl+=' : null, combo === 'F1' ? keys.help : null].filter(Boolean).map((x) => x.toLowerCase());
  for (const [action, k] of Object.entries(keys)) {
    if (action === 'findChat' && (!activeView()?.findChat || document.querySelector('dialog[open]'))) continue;
    if (k && tries.includes(k.toLowerCase()) && ACTIONS[action] && (!inTerminal || TERMINAL_KEYS.has(action))) { e.preventDefault(); ACTIONS[action](); return; }
  }
});

// ---------- session restore ----------
let saveTimer = null;
function saveSession() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    // Incognito chat tabs are never saved, not even their title.
    const state = { tabs: app.tabs.filter((t) => !(t.view.incognito && t.view.incognito())).map((t) => ({ type: t.type, title: t.title, pinned: t.pinned, state: t.view.state ? t.view.state() : t.state, active: t.id === app.active })) };
    api['session:save'](state).catch(e => {
      if (!saveSession.warned) { toast('Session could not be saved. ' + cleanErr(e), 'error'); saveSession.warned = true; }
    });
  }, 400);
}
setInterval(saveSession, 15000);

// ---------- theme ----------
export function applyTheme(theme) {
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  window.dispatchEvent(new Event('ollm-theme'));
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => app.settings && applyTheme(app.settings.theme));

async function boot() {
  app.info = await api['app:info']();
  app.settings = await api['settings:get']();
  applyTheme(app.settings.theme);
  if (localStorage.getItem('sidebar') === 'off') document.body.classList.add('no-sidebar');
  $('version').textContent = 'v' + app.info.version;
  $('new-chat').addEventListener('click', () => open('chat'));
  $('toggle-sidebar').addEventListener('click', toggleSidebar);
  $('show-sidebar').append(icon('sidebar'));
  $('show-sidebar').addEventListener('click', toggleSidebar);
  $('side-search').addEventListener('click', globalSearch);
  $('websites').addEventListener('click', websitesMenu);
  $('github').addEventListener('click', () => openLink(app.info.links.github));
  $('update-btn').addEventListener('click', () => checkForUpdates());
  for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', () => open(b.dataset.open));
  $('offline-badge').hidden = !app.settings.offline;
  setupConfirm();
  setupSystemControls();
  api.on('toast', (t) => toast(t.error || t.message, t.error ? 'error' : ''));
  // From the right-click menu: ask about selected text, open a link or search, read a selection aloud.
  api.on('ui:ask', (text) => { const t = open('chat'); if (t.view.setPrompt) t.view.setPrompt('Explain this:\n\n' + String(text).split('\n').map((l) => '> ' + l).join('\n') + '\n\n'); });
  api.on('ui:openUrl', (url) => open('browser', { url: String(url) }));
  api.on('ui:read', (text) => readAloud(String(text), { onError: (e) => toast(cleanErr(e), 'error') }));
  api.on('update:available', (r) => { markAvailable(r.version); toast(`OLLM ${r.version} is available. Click "Update to ${r.version}" in the sidebar to install it.`); });
  window.addEventListener('ollm-settings', async () => { app.settings = await api['settings:get'](); $('offline-badge').hidden = !app.settings.offline; applyTheme(app.settings.theme); });
  startResourceMeter();

  const session = await api['session:load']().catch(() => null);
  if (session && Array.isArray(session.tabs) && session.tabs.length) {
    let activeId = null;
    for (const s of session.tabs) {
      if (!VIEWS[s.type]) continue;
      try { const t = makeTab(s.type, s.state || {}, { title: s.title, pinned: s.pinned }); app.tabs.push(t); if (s.active) activeId = t.id; } catch (e) { console.error(e); }
    }
    if (app.tabs.length) activate(activeId || app.tabs[0].id);
  }
  if (!app.tabs.length) open('chat');
  refreshChats();
  if (!app.settings.firstRunDone) firstRun(app).then(() => { app.settings.firstRunDone = true; });
}

async function startResourceMeter() {
  const el = $('resources');
  const tick = async () => {
    const s = await api['engine:status']().catch(() => null);
    if (!s) return;
    const running = s.running.filter((r) => r.state !== 'stopped');
    el.replaceChildren(icon('cpu', 14), h('span', running.length ? running.map((r) => r.model).join(', ') + ' loaded' : 'No model loaded'));
    el.title = running.length ? running.map((r) => `${r.role}: ${r.model} on ${r.backend} (port ${r.port})`).join('\n') + '\nClick to open Activity' : 'Models load when you send a message and unload when idle.';
  };
  api.on('engine:status', tick);
  el.addEventListener('click', () => open('activity'));
  tick();
}

window.addEventListener('error', (e) => console.error('UI error', e.error || e.message));
window.addEventListener('unhandledrejection', (e) => { console.error(e.reason); toast(cleanErr(e.reason), 'error'); });
boot().catch((e) => { document.body.prepend(h('p.fatal', 'OLLM could not start its interface: ' + cleanErr(e))); });

export { open, fmtTime, btn, iconBtn };
