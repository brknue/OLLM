// Code tab: workspace explorer, CodeMirror editor with file tabs, git status/diff/commit, and AI help.
import { EditorView, basicSetup } from 'codemirror';
import { EditorState, Compartment } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { markdown as mdLang } from '@codemirror/lang-markdown';
import { oneDark } from '@codemirror/theme-one-dark';
import { api, h, icon, iconBtn, btn, toast, guard, promptText, confirmBox, modal } from '../ui.js';

function langFor(path) {
  const ext = (path.split('.').pop() || '').toLowerCase();
  if (['js', 'mjs', 'cjs', 'jsx'].includes(ext)) return javascript({ jsx: true });
  if (['ts', 'tsx'].includes(ext)) return javascript({ typescript: true, jsx: ext === 'tsx' });
  if (ext === 'py') return python();
  if (['html', 'htm', 'vue', 'svelte'].includes(ext)) return html();
  if (['css', 'scss', 'less'].includes(ext)) return css();
  if (ext === 'json') return json();
  if (['md', 'markdown'].includes(ext)) return mdLang();
  return [];
}
const base = (p) => p.split(/[\\/]/).pop();
const isDark = () => document.documentElement.dataset.theme === 'dark';

export function create(tab, app) {
  const el = h('section.code');
  const explorer = h('div.explorer', { role: 'tree', 'aria-label': 'Files' });
  const fileTabs = h('div.file-tabs');
  const host = h('div.cm-host');
  const gitPanel = h('div.git-panel');
  const editorArea = h('div.editor-area', fileTabs, host);
  const status = h('span.muted.small');
  const toolbar = h('div.toolbar',
    btn('Open folder', () => addRoot(), { small: true, icon: 'folder' }), btn('New file', () => newFile(false), { small: true, icon: 'file' }),
    btn('Save', () => save(), { small: true, title: 'Save (Ctrl+S)' }), btn('Ask AI about this file', () => askAI(), { small: true, icon: 'chat' }),
    btn('Next edit', () => nextEdit(), { small: true, icon: 'bolt', title: 'Predict your next edit from your recent changes (Alt+]); needs Sweep Next-Edit in Models' }),
    btn('Agent on this folder', () => agentHere(), { small: true, icon: 'bolt', title: 'Open an agent chat that works in this workspace' }),
    btn('Terminal here', () => app.open('terminal', { cwd: s.root }), { small: true, icon: 'terminal' }), h('span.spacer'), status,
    iconBtn('branch', 'Git panel', () => { gitPanel.hidden = !gitPanel.hidden; if (!gitPanel.hidden) refreshGit(); }));
  el.append(toolbar, h('div.code-layout', explorer, editorArea, gitPanel));
  gitPanel.hidden = true;

  const s = { root: tab.state.root || null, files: [], active: null, expanded: new Set() };
  const theme = new Compartment(), lang = new Compartment();
  let view = null;

  function mkState(text, path) {
    return EditorState.create({ doc: text, extensions: [basicSetup, lang.of(langFor(path)), theme.of(isDark() ? oneDark : []), keymap.of([{ key: 'Mod-s', run: () => { save(); return true; } }, { key: 'Alt-]', run: () => { nextEdit(); return true; } }]),
      EditorView.updateListener.of((u) => { if (u.docChanged && s.active) { s.active.dirty = true; renderFileTabs(); } })] });
  }
  window.addEventListener('ollm-theme', () => { if (view) view.dispatch({ effects: theme.reconfigure(isDark() ? oneDark : []) }); });

  async function addRoot() { const r = await guard(() => api['ws:add']()); if (r) { s.root = r; app.setTitle(tab, base(r)); renderTree(); app.saveSession(); } }
  async function renderTree() {
    explorer.replaceChildren();
    const roots = await api['ws:roots']().catch(() => []);
    if (!s.root || !roots.includes(s.root)) s.root = roots[0] || null;
    if (!s.root) { explorer.append(h('p.muted.pad', 'Open a folder to start.'), h('div.pad', btn('Open folder', addRoot, { small: true }))); return; }
    if (roots.length > 1) explorer.append(h('div.pad', h('select.input', { onchange: (e) => { s.root = e.target.value; renderTree(); app.setTitle(tab, base(s.root)); } }, roots.map((r) => h('option', { value: r, selected: r === s.root }, base(r))))));
    await renderDir(s.root, 0, explorer);
  }
  async function renderDir(dir, depth, into) {
    const items = await guard(() => api['ws:list'](dir)) || [];
    for (const it of items) {
      const row = h('div.tree-item' + (s.active && s.active.path === it.path ? '.active' : ''), { role: 'treeitem', tabIndex: 0, style: { paddingLeft: 8 + depth * 14 + 'px' }, title: it.path },
        icon(it.dir ? 'folder' : 'file', 14), h('span', it.name));
      into.append(row);
      const kids = h('div');
      into.append(kids);
      const act = async () => {
        if (it.dir) { if (s.expanded.has(it.path)) { s.expanded.delete(it.path); kids.replaceChildren(); } else { s.expanded.add(it.path); await renderDir(it.path, depth + 1, kids); } }
        else openFile(it.path);
      };
      row.addEventListener('click', act);
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter') act(); });
      if (it.dir && s.expanded.has(it.path)) await renderDir(it.path, depth + 1, kids);
    }
  }

  async function openFile(path) {
    let f = s.files.find((x) => x.path === path);
    if (!f) {
      const r = await guard(() => api['ws:read'](path));
      if (!r) return;
      f = { path, mtime: r.mtime, state: mkState(r.text, path), dirty: false, original: r.text };
      s.files.push(f);
    }
    activateFile(f);
  }
  function activateFile(f) {
    if (s.active && view) s.active.state = view.state;
    s.active = f;
    if (!view) { view = new EditorView({ state: f.state, parent: host }); } else view.setState(f.state);
    view.dispatch({ effects: theme.reconfigure(isDark() ? oneDark : []) });
    status.textContent = f.path;
    renderFileTabs();
    explorer.querySelectorAll('.tree-item').forEach((n) => n.classList.toggle('active', n.title === f.path));
    view.focus();
  }
  function renderFileTabs() {
    fileTabs.replaceChildren(...s.files.map((f) => h('div.file-tab' + (f === s.active ? '.active' : '') + (f.dirty ? '.dirty' : ''), { onclick: () => activateFile(f), title: f.path },
      h('span.ft-name', base(f.path)), h('button.tab-close', { type: 'button', 'aria-label': 'Close file', onclick: (e) => { e.stopPropagation(); closeFile(f); } }, icon('x', 12)))));
  }
  async function closeFile(f) {
    if (f.dirty && !(await confirmBox('Unsaved changes', base(f.path) + ' has unsaved changes. Close it anyway?', 'Close without saving', true))) return;
    s.files = s.files.filter((x) => x !== f);
    if (s.active === f) { s.active = null; if (s.files.length) activateFile(s.files[s.files.length - 1]); else if (view) { view.destroy(); view = null; status.textContent = ''; } }
    renderFileTabs();
  }
  async function save() {
    const f = s.active;
    if (!f || !view) return;
    if (f.saving) return toast('A save is still in progress');
    const written = view.state.doc.toString();
    f.saving = true;
    try {
      const r = await guard(() => api['ws:write'](f.path, written, f.mtime));
      if (!r) return;
      f.mtime = r.mtime; f.original = written;
      f.dirty = (s.active === f && view ? view.state : f.state).doc.toString() !== written;
      renderFileTabs(); toast(f.dirty ? 'Newer edits still need saving' : 'Saved ' + base(f.path));
      if (!gitPanel.hidden) refreshGit();
    } finally { f.saving = false; }
  }
  async function newFile() {
    if (!s.root) return toast('Open a folder first', 'error');
    const name = await promptText('New file', 'Path inside ' + base(s.root), 'untitled.txt');
    if (!name) return;
    const p = await guard(() => api['ws:create'](s.root + (s.root.includes('\\') ? '\\' : '/') + name, false));
    if (p) { await renderTree(); openFile(p); }
  }
  // Sweep Next-Edit: compares the window around the cursor with the last saved version and predicts how it changes next.
  async function nextEdit() {
    if (!s.active || !view) return toast('Open a file first', 'error');
    const doc = view.state.doc, line = doc.lineAt(view.state.selection.main.head).number;
    const from = Math.max(1, line - 12), to = Math.min(doc.lines, line + 12);
    const current = doc.sliceString(doc.line(from).from, doc.line(to).to);
    const origLines = String(s.active.original || '').split('\n');
    const original = origLines.slice(from - 1, Math.min(origLines.length, to + (origLines.length - doc.lines))).join('\n');
    status.textContent = 'Predicting the next edit…';
    const r = await guard(() => api['code:nextEdit']({ path: base(s.active.path), original, current }));
    status.textContent = s.active.path;
    if (!r) return;
    if (!r.updated || r.updated.trim() === current.trim()) return toast('No next edit predicted here');
    const ok = await modal('Suggested next edit', h('pre.preview', r.updated.slice(0, 6000)), [{ label: 'Dismiss', value: false }, { label: 'Apply', value: true, primary: true }]);
    if (ok === true) view.dispatch({ changes: { from: doc.line(from).from, to: doc.line(to).to, insert: r.updated.replace(/\n$/, '') } });
  }
  function askAI() {
    if (!s.active || !view) return toast('Open a file first', 'error');
    const t = app.open('chat');
    t.view.setPrompt('Review this file: explain what it does, then point out bugs and improvements.', [{ type: 'file', name: base(s.active.path), text: view.state.doc.toString() }]);
  }
  function agentHere() {
    if (!s.root) return toast('Open a folder first', 'error');
    app.open('chat', { agent: true }).view.setPrompt(`In the workspace folder ${s.root}: `);
  }

  async function refreshGit() {
    gitPanel.replaceChildren(h('h3', 'Git'));
    if (!s.root) return gitPanel.append(h('p.muted', 'Open a folder.'));
    const st = await api['ws:gitStatus'](s.root).catch((e) => ({ repo: false, error: e.message }));
    if (!st.repo) return gitPanel.append(h('p.muted', 'Not a git repository.'));
    gitPanel.append(h('p.muted.small', st.branch));
    if (!st.files.length) gitPanel.append(h('p.muted', 'No changes.'));
    for (const f of st.files) gitPanel.append(h('div.tree-item', { onclick: () => showDiff(f.path), title: 'Show diff' }, h('code', f.status.trim() || '?'), h('span', f.path)));
    const msg = h('textarea.input', { rows: 3, placeholder: 'Commit message' });
    gitPanel.append(h('div', { style: { marginTop: '10px' } }, msg, h('div.row', { style: { marginTop: '6px' } },
      btn('Commit all', async () => { const r = await guard(() => api['ws:gitCommit'](s.root, msg.value)); if (r !== undefined) { toast('Committed'); refreshGit(); } }, { small: true, primary: true }),
      btn('Log', async () => { const l = await guard(() => api['ws:gitLog'](s.root)); if (l !== undefined) modal('Recent commits', h('pre.diff', l || 'No commits yet')); }, { small: true }),
      btn('Write message with AI', async () => { const d = await guard(() => api['ws:gitDiff'](s.root)); if (d) app.open('chat').view.setPrompt('Write a concise git commit message (subject line + short body) for this diff.', [{ type: 'file', name: 'diff.patch', text: d.slice(0, 100000) }]); }, { small: true }))));
  }
  async function showDiff(file) {
    const d = await guard(() => api['ws:gitDiff'](s.root, file));
    if (d === undefined) return;
    const pre = h('pre.diff');
    for (const line of (d || 'No diff (new untracked file?)').split('\n')) pre.append(h('div' + (line.startsWith('+') && !line.startsWith('+++') ? '.add' : line.startsWith('-') && !line.startsWith('---') ? '.del' : ''), line || ' '));
    modal('Changes in ' + file, pre);
  }

  renderTree();
  if (s.root) app.setTitle(tab, base(s.root));
  return {
    el,
    state: () => ({ root: s.root }),
    canClose: async () => !s.files.some((f) => f.dirty) || confirmBox('Unsaved changes', 'Some files have unsaved changes. Close anyway?', 'Close without saving', true),
    dispose: () => { if (view) view.destroy(); },
  };
}
