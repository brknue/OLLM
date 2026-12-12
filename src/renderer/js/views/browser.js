// Browser tab: a sandboxed <webview> (own session, no Node, no preload), with search, bookmarks
// and "Ask about this page", which sends the page text to a chat as untrusted content.
import { api, h, icon, iconBtn, toast, guard, openLink } from '../ui.js';

const HOME = 'about:blank';
function bookmarks() { try { return JSON.parse(localStorage.getItem('bookmarks') || '[]'); } catch { return []; } }
function setBookmarks(b) { localStorage.setItem('bookmarks', JSON.stringify(b.slice(0, 200))); }

export function toUrl(input) {
  const t = String(input || '').trim();
  if (!t) return HOME;
  if (/^https?:\/\//i.test(t)) return t;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(t) && !/\s/.test(t)) return 'https://' + t;
  return 'https://duckduckgo.com/?q=' + encodeURIComponent(t);
}

export function create(tab, app) {
  const el = h('section.browser');
  const addr = h('input.input.addr', { placeholder: 'Search or enter an address', 'aria-label': 'Address', spellcheck: false });
  const star = iconBtn('star', 'Bookmark this page', () => toggleBookmark());
  const view = h('webview', { src: HOME, partition: 'persist:browser', allowpopups: false });
  const shield = h('span.badge', { title: 'Trackers and ads blocked on this page (Settings > Privacy and network)' }, '0 blocked');
  const offBlocked = api.on('browser:blocked', (b) => { try { if (b.id === view.getWebContentsId()) { shield.textContent = b.n + ' blocked'; shield.title = 'Last blocked: ' + b.host; } } catch { /* not attached yet */ } });
  view.addEventListener('did-start-navigation', (e) => { if (e.isMainFrame) shield.textContent = '0 blocked'; });
  const bar = h('div.toolbar',
    iconBtn('arrowLeft', 'Back', () => view.canGoBack() && view.goBack()), iconBtn('arrowRight', 'Forward', () => view.canGoForward() && view.goForward()),
    iconBtn('refresh', 'Reload', () => view.reload()), addr, star, iconBtn('bookmark', 'Bookmarks', (e) => showBookmarks(e)),
    shield, iconBtn('chat', 'Ask about this page', () => askPage()), iconBtn('external', 'Open in your browser', () => { const u = view.getURL(); if (/^https?:/.test(u)) openLink(u); }));
  const empty = h('div.home', h('h1', 'Browse'), h('p.muted', 'Pages open in an isolated browser session. "Ask about this page" sends the page text to a chat.'));
  el.append(bar, view);
  if (!tab.state.url) el.append(empty);
  view.style.display = tab.state.url ? '' : 'none';

  const go = (input) => { const u = toUrl(input); empty.remove(); view.style.display = ''; view.loadURL(u).catch(() => {}); };
  addr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(addr.value); });
  const sync = () => {
    const u = view.getURL();
    if (document.activeElement !== addr) addr.value = u === HOME ? '' : u;
    tab.state.url = u === HOME ? '' : u;
    star.classList.toggle('on', bookmarks().some((b) => b.url === u));
    app.saveSession();
  };
  view.addEventListener('did-navigate', sync);
  view.addEventListener('did-navigate-in-page', sync);
  view.addEventListener('page-title-updated', (e) => app.setTitle(tab, e.title));
  view.addEventListener('did-fail-load', (e) => { if (e.errorCode !== -3 && e.isMainFrame) toast('Could not load the page (' + e.errorDescription + ')', 'error'); });

  function toggleBookmark() {
    const u = view.getURL();
    if (!/^https?:/.test(u)) return;
    const b = bookmarks();
    const i = b.findIndex((x) => x.url === u);
    if (i >= 0) b.splice(i, 1); else b.unshift({ url: u, title: view.getTitle() || u });
    setBookmarks(b); sync();
  }
  function showBookmarks(e) {
    const b = bookmarks();
    document.querySelectorAll('.menu').forEach((m) => m.remove());
    const m = h('div.menu', b.length ? b.map((x) => h('button.menu-item', { type: 'button', onclick: () => { m.remove(); go(x.url); } }, icon('bookmark', 14), h('span', x.title))) : h('p.muted.pad', 'No bookmarks yet.'));
    document.body.append(m);
    const r = e.currentTarget.getBoundingClientRect();
    m.style.left = Math.max(8, r.right - 300) + 'px'; m.style.top = r.bottom + 4 + 'px';
    setTimeout(() => document.addEventListener('click', () => m.remove(), { once: true }), 0);
  }
  async function askPage() {
    const u = view.getURL();
    if (!/^https?:/.test(u)) return toast('Open a page first', 'error');
    const text = await guard(() => view.executeJavaScript('document.body ? document.body.innerText.slice(0, 200000) : ""'));
    if (!text) return;
    const t = app.open('chat');
    t.view.setPrompt('Summarise this page and list its key points.', [{ type: 'file', name: (view.getTitle() || 'page') + ' (' + u + ')', text }]);
  }

  if (tab.state.url) setTimeout(() => go(tab.state.url), 0);
  return {
    el,
    state: () => ({ url: tab.state.url || '' }),
    onShow: () => { if (!tab.state.url) addr.focus(); },
    focus: (st) => { if (st && st.url) go(st.url); },
    dispose: offBlocked,
  };
}
