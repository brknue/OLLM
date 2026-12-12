// Terminal tab: xterm.js on a real PTY. "Explain" sends the selection (or the last lines) to a chat;
// "Suggest command" asks the AI to write a command for what you describe.
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { api, h, btn, toast, guard, promptText } from '../ui.js';

const THEMES = {
  dark: { background: '#0c0d0f', foreground: '#e8e8ea', cursor: '#e8e8ea', selectionBackground: '#3a3b40' },
  light: { background: '#fafafa', foreground: '#151516', cursor: '#151516', selectionBackground: '#d5d5da' },
};

export function create(tab, app) {
  const el = h('section.terminal');
  const host = h('div.term-host');
  const shellSel = h('select.input', { 'aria-label': 'Shell', style: { height: '28px', minHeight: '28px', padding: '0 6px' } });
  const toolbar = h('div.toolbar', shellSel, btn('Restart', () => start(), { small: true }), btn('Explain output', () => explain(), { small: true, icon: 'chat' }),
    btn('Suggest command', () => suggest(), { small: true, icon: 'bolt' }), btn('Clear', () => term.clear(), { small: true }), h('span.spacer'), h('span.muted.small', { id: 'term-cwd' }));
  el.append(toolbar, host);
  const term = new Terminal({ fontFamily: 'ui-monospace, "Cascadia Code", Consolas, monospace', fontSize: 13, cursorBlink: true, scrollback: 5000, theme: THEMES[document.documentElement.dataset.theme] || THEMES.dark, allowProposedApi: false });
  const fit = new FitAddon();
  term.loadAddon(fit);
  let id = null, opened = false;
  const offData = api.on('terminal:data', (d) => { if (d.id === id) term.write(d.data); });
  const offExit = api.on('terminal:exit', (d) => { if (d.id === id) { term.write('\r\n[process exited with code ' + d.code + ']\r\n'); id = null; } });
  term.onData((data) => { if (id !== null) api['terminal:write'](id, data); });
  const ro = new ResizeObserver(() => { if (!el.isConnected || !opened) return; try { fit.fit(); if (id !== null) api['terminal:resize'](id, term.cols, term.rows); } catch { /* hidden */ } });
  window.addEventListener('ollm-theme', () => { term.options.theme = THEMES[document.documentElement.dataset.theme] || THEMES.dark; });

  async function init() {
    const av = await api['terminal:available']();
    if (!av.ok) { host.replaceChildren(h('p.pad', 'The terminal could not start: ' + av.error)); return; }
    shellSel.replaceChildren(...av.shells.map((s) => h('option', { value: s.id, selected: s.id === tab.state.shell }, s.name)));
    shellSel.addEventListener('change', () => { tab.state.shell = shellSel.value; start(); });
    start();
  }
  async function start() {
    if (id !== null) api['terminal:close'](id);
    if (!opened) { term.open(host); opened = true; ro.observe(host); }
    try { fit.fit(); } catch { /* not visible yet */ }
    term.reset();
    const r = await guard(() => api['terminal:open'](shellSel.value, tab.state.cwd || null, term.cols, term.rows));
    if (!r) return;
    id = r.id;
    tab.state.shell = shellSel.value;
    app.setTitle(tab, r.shell);
    el.querySelector('#term-cwd').textContent = r.cwd;
    term.focus();
  }
  function lastLines(n = 60) {
    const b = term.buffer.active, out = [];
    for (let i = Math.max(0, b.length - n); i < b.length; i++) out.push(b.getLine(i)?.translateToString(true) || '');
    return out.join('\n').trim();
  }
  function explain() {
    const text = term.getSelection() || lastLines();
    if (!text) return toast('Nothing to explain yet', 'error');
    app.open('chat').view.setPrompt('Explain this terminal output. If there is an error, say what caused it and how to fix it.', [{ type: 'file', name: 'terminal output', text }]);
  }
  async function suggest() {
    const what = await promptText('Suggest a command', 'What do you want to do?');
    if (!what) return;
    app.open('chat').view.sendNow(`Write a single ${shellSel.selectedOptions[0]?.textContent || 'shell'} command to: ${what}\nReply with the command in a code block and one sentence explaining it. Do not run it.`);
  }

  init();
  return {
    el,
    state: () => ({ shell: tab.state.shell, cwd: tab.state.cwd }),
    onShow: () => setTimeout(() => { try { fit.fit(); } catch { /* ignore */ } term.focus(); }, 0),
    dispose: () => { if (id !== null) api['terminal:close'](id); offData(); offExit(); ro.disconnect(); term.dispose(); },
  };
}
