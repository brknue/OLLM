// Small DOM helpers, icons, toasts and dialogs shared by every view.
import { marked } from 'marked';
import DOMPurify from 'dompurify';

export const api = window.ollm;

// h('div.cls#id', { onclick, title, ... }, child, ...) -> element. Strings become text nodes (never HTML).
export function h(sel, props, ...kids) {
  const m = /^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i.exec(sel) || [];
  const el = document.createElement(m[1] || 'div');
  for (const part of (m[2] || '').match(/[.#][\w-]+/g) || []) part[0] === '.' ? el.classList.add(part.slice(1)) : (el.id = part.slice(1));
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v); // el.dataset itself is read-only
    else if (k === 'class') el.className += ' ' + v;
    else if (k in el && k !== 'list' && k !== 'form') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (c) => { if (c === null || c === undefined || c === false) return; if (Array.isArray(c)) c.forEach(add); else el.append(c instanceof Node ? c : document.createTextNode(String(c))); };
  kids.forEach(add);
  return el;
}

const P = {
  plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6L6 18', chat: 'M4 5h16v11H8l-4 4z', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  cpu: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4', box: 'M4 7l8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4M12 11v10',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01', code: 'M8 7l-5 5 5 5M16 7l5 5-5 5', terminal: 'M4 5h16v14H4zM7 9l3 3-3 3M12 15h5',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18', book: 'M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h10',
  activity: 'M3 12h4l3-8 4 16 3-8h4', settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1',
  send: 'M5 12h13M13 6l6 6-6 6', stop: 'M7 7h10v10H7z', mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  paperclip: 'M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7', monitor: 'M3 4h18v12H3zM8 20h8M12 16v4',
  menu: 'M4 6h16M4 12h16M4 18h16', sidebar: 'M4 4h16v16H4zM9 4v16', split: 'M4 4h16v16H4zM12 4v16', github: 'M9 19c-4 1.5-4-2-6-2.5M15 21v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1-.3-3.4 1.3a11.7 11.7 0 0 0-6.2 0C6.6 2.8 5.6 3.1 5.6 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4.2 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', copy: 'M8 8h12v12H8zM4 16V4h12', check: 'M5 12l5 5L20 7', refresh: 'M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3', pin: 'M12 17v5M8 3h8l-1 6 3 4H6l3-4z', download: 'M12 4v12M7 11l5 5 5-5M5 20h14',
  pause: 'M8 5v14M16 5v14', play: 'M7 5l12 7-12 7z', arrowLeft: 'M19 12H5M11 6l-6 6 6 6', arrowRight: 'M5 12h14M13 6l6 6-6 6', star: 'M12 3l2.7 5.6 6.2.9-4.5 4.4 1 6.1L12 17l-5.5 3 1-6.1L3 9.5l6.2-.9z',
  folder: 'M3 6h6l2 2h10v11H3z', file: 'M6 3h8l4 4v14H6zM14 3v4h4', branch: 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4', bolt: 'M13 3L4 14h7l-1 7 9-11h-7z', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  brain: 'M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V4.5A3 3 0 0 0 9 4zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1', thumbUp: 'M7 11v9H4v-9zM7 11l4-8a2 2 0 0 1 2 2v4h6a2 2 0 0 1 2 2l-2 7a2 2 0 0 1-2 2H7',
  thumbDown: 'M7 13V4H4v9zM7 13l4 8a2 2 0 0 0 2-2v-4h6a2 2 0 0 0 2-2l-2-7a2 2 0 0 0-2-2H7', edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4', more: 'M5 12h.01M12 12h.01M19 12h.01', external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  volume: 'M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6', undo: 'M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3', bookmark: 'M6 3h12v18l-6-4-6 4z', layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
  offline: 'M2 8.8a15 15 0 0 1 4-2.6M10.7 5.1A15 15 0 0 1 22 8.8M5 12.5a10 10 0 0 1 3.5-2.2M15.5 10.3a10 10 0 0 1 3.5 2.2M8.5 16a5 5 0 0 1 7 0M12 20h.01M3 3l18 18',
};
export function icon(name, size = 18) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', size); svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round'); svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', P[name] || P.box);
  svg.append(p);
  return svg;
}

export const btn = (label, onclick, opts = {}) => h('button.btn' + (opts.primary ? '.primary' : '') + (opts.danger ? '.danger' : '') + (opts.small ? '.small' : ''), { type: 'button', onclick, title: opts.title, disabled: opts.disabled }, opts.icon ? icon(opts.icon, 16) : null, label ? h('span', label) : null);
export const iconBtn = (name, title, onclick, cls = '') => h('button.iconbtn' + cls, { type: 'button', title, 'aria-label': title, onclick }, icon(name));

export function toast(msg, kind = '') {
  const t = h('div.toast' + (kind ? '.' + kind : ''), { role: kind === 'error' ? 'alert' : 'status' }, msg);
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 8000 : 3500);
}

export async function guard(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast(cleanErr(e), 'error'); return undefined; }
}
export function cleanErr(e) { return String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); }

// Modal dialog. content: element; buttons: [{ label, value, primary, danger }]. Resolves with value or null.
export function modal(title, content, buttons = [{ label: 'OK', value: true, primary: true }]) {
  return new Promise((resolve) => {
    const d = h('dialog.modal');
    const close = (v) => { d.close(); d.remove(); resolve(v); };
    if (typeof content === 'function') content = content(close);
    d.append(h('div.modal-head', h('h2', title), iconBtn('x', 'Close', () => close(null))), h('div.modal-body', content),
      h('div.modal-actions', buttons.map((b) => btn(b.label, () => close(b.value), b))));
    d.addEventListener('cancel', (e) => { e.preventDefault(); close(null); });
    document.body.append(d);
    d.showModal();
    const first = d.querySelector('input,textarea,select'); if (first) first.focus();
  });
}
export async function promptText(title, label, value = '', multiline = false) {
  const input = multiline ? h('textarea.input', { rows: 8, value }) : h('input.input', { value });
  const p = modal(title, h('label.field', h('span', label), input), [{ label: 'Cancel', value: null }, { label: 'Save', value: 'ok', primary: true }]);
  if (!multiline) input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); input.closest('dialog').querySelector('.btn.primary').click(); } });
  return (await p) ? input.value : null;
}
export const confirmBox = (title, text, okLabel = 'Continue', danger = false) => modal(title, h('p', text), [{ label: 'Cancel', value: false }, { label: okLabel, value: true, primary: !danger, danger }]);

// Model output is untrusted: Markdown is rendered, then sanitised; links open in the system browser.
marked.setOptions({ gfm: true, breaks: false });
DOMPurify.addHook('afterSanitizeAttributes', (n) => { if (n.tagName === 'A') { n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener noreferrer'); } });
export function markdown(text) {
  const div = h('div.md');
  div.innerHTML = DOMPurify.sanitize(marked.parse(String(text || '')), { FORBID_TAGS: ['style', 'form', 'input', 'iframe'], FORBID_ATTR: ['style'] });
  for (const pre of div.querySelectorAll('pre')) {
    const code = pre.querySelector('code');
    const lang = code && /language-(\S+)/.exec(code.className || '');
    pre.prepend(h('div.code-head', h('span', lang ? lang[1] : 'code'), h('button.linkbtn', { type: 'button', onclick: () => { navigator.clipboard.writeText(code ? code.textContent : pre.textContent); toast('Copied'); } }, 'Copy')));
  }
  return div;
}

export const fmtBytes = (n) => { if (!n && n !== 0) return '?'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1024 && i < 4) { n /= 1024; i++; } return n.toFixed(i > 1 ? 1 : 0) + ' ' + u[i]; };
export const fmtTime = (iso) => { const d = new Date(iso); const now = new Date(); return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString(); };
export function select(options, value, onchange, label) {
  const s = h('select.input', { onchange: () => onchange(s.value), 'aria-label': label });
  for (const o of options) s.append(h('option', { value: o.value, selected: o.value === value }, o.label));
  return s;
}
export function toggle(label, checked, onchange, note) {
  const input = h('input', { type: 'checkbox', checked, onchange: () => onchange(input.checked) });
  return h('label.toggle', input, h('span.toggle-text', h('span', label), note ? h('small', note) : null));
}
// Runs calls one after another, so an async render can't interleave with another and duplicate content.
export function serial(fn) { let p = Promise.resolve(); return (...a) => (p = p.then(() => fn(...a)).catch((e) => console.error(e))); }
export function openLink(url) { return guard(() => api['link:open'](url)); }
