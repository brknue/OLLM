// Workflows: describe a task, a planner agent designs a multi-agent workflow (always starting at
// you and ending back at you), and you see and run it on a node canvas. One tab per workflow.
import { api, h, btn, toast, guard, modal, confirmBox, fmtBytes, markdown, cleanErr, select } from '../ui.js';

const SVG = 'http://www.w3.org/2000/svg';
const NODE = 58; // node box size (px)
const ICON = {
  human_in: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  human_out: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  agent: 'M9 3h6M12 3v3M5 9a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3zM9 12h.01M15 12h.01M2 12h3M19 12h3',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5',
  fetch: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18',
  merge: 'M6 4v5a6 6 0 0 0 6 6h6M6 20v-5M15 12l3 3-3 3',
  loop: 'M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2M20 4v5h-5M4 20v-5h5',
};
const CAP_COLOR = { chat: '#8b9cff', reasoning: '#c08bff', code: '#5fd0a0', math: '#ffd166', translation: '#4cc9f0', vision: '#ff8fab', writing: '#f4a261', research: '#90be6d' };
const TYPE_LABEL = { human_in: 'You (prompt)', human_out: 'Back to you', agent: 'AI agent', search: 'Web search', fetch: 'Read web pages', merge: 'Merge' };
const CAPS = ['chat', 'reasoning', 'code', 'math', 'translation', 'vision', 'writing', 'research'];

function svgIcon(d, size = 24) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); s.append(p);
  return s;
}

// Layered left-to-right layout (same idea as the planner's).
function layout(f) {
  const deps = new Map(f.nodes.map((n) => [n.id, new Set()]));
  for (const e of f.edges) deps.get(e.to) && deps.get(e.to).add(e.from);
  const done = new Set(), cols = [];
  while (done.size < f.nodes.length) {
    const col = f.nodes.filter((n) => !done.has(n.id) && [...deps.get(n.id)].every((d) => done.has(d))).map((n) => n.id);
    if (!col.length) break;
    col.forEach((id) => done.add(id)); cols.push(col);
  }
  const byId = new Map(f.nodes.map((n) => [n.id, n]));
  cols.forEach((col, x) => col.forEach((id, y) => { const n = byId.get(id); n.x = 60 + x * 180; n.y = 340 + (y - (col.length - 1) / 2) * 125; }));
}

export function create(tab, app) {
  const el = h('section.flows');
  let tabs = [], cur = null;          // open workflow ids, current workflow object
  const state = {};                    // flowId -> { nodes: {id: event}, busy, phase, result, error }
  let selected = null, view = { x: 0, y: 0, k: 1 };
  let saveTimer = null;

  const tabBar = h('div.flow-tabs');
  const prompt = h('textarea.input.flow-prompt', { rows: 2, placeholder: 'What should this workflow do? e.g. "Research the best budget 3D printers, compare them and write a buying guide"', oninput: () => { if (cur) { cur.prompt = prompt.value; queueSave(); } } });
  const onlineBox = h('input', { type: 'checkbox', onchange: () => { if (cur) { cur.online = onlineBox.checked; queueSave(true); drawSide(); } } });
  const onlineNote = h('small.muted');
  const createBtn = btn('Create workflow', () => createFlow(), { primary: true });
  const runBtn = btn('Run', () => runFlow());
  const stopBtn = btn('Stop', () => cur && api['flows:stop'](cur.id), { danger: true });
  const addBtn = btn('Add step', (e) => addMenu(e.currentTarget), { small: true });
  const tidyBtn = btn('Tidy up', () => { if (!cur) return; layout(cur); queueSave(true); draw(); fit(); }, { small: true });
  const fitBtn = btn('Fit', () => fit(), { small: true });
  const status = h('div.flow-status.muted.small');
  const canvas = h('div.flow-canvas', { tabIndex: 0 });
  const world = h('div.flow-world');
  const edgesSvg = document.createElementNS(SVG, 'svg'); edgesSvg.classList.add('flow-edges');
  world.append(edgesSvg); canvas.append(world);
  const side = h('aside.flow-side');
  const empty = h('div.flow-empty', h('strong', 'Describe a task above and click Create workflow.'), h('span.muted.small', 'A planner agent thinks through the task, picks every agent it needs and connects them. Workflows start with your prompt and end back with you.'));
  canvas.append(empty);

  el.append(tabBar,
    h('div.flow-bar', prompt, h('div.flow-actions', h('label.toggle.flow-online', onlineBox, h('span.toggle-text', h('span', 'Online'), onlineNote)), createBtn, runBtn, stopBtn)),
    h('div.flow-tools', addBtn, tidyBtn, fitBtn, status),
    h('div.flow-main', canvas, side));

  const offEv = api.on('flows:event', (e) => {
    const st = state[e.id] || (state[e.id] = { nodes: {} });
    if (e.phase) { st.phase = e.text; if (e.phase === 'analysis') st.analysis = e.text; }
    if (e.node) st.nodes[e.node] = e;
    if (cur && e.id === cur.id) { if (e.node) drawNodeState(e.node); drawStatus(); if (e.node && selected === e.node) drawSide(); if (e.node === 'answer' && e.state === 'done') { selected = 'answer'; drawSide(); } }
  });

  // ---------- tabs ----------
  async function init() {
    tabs = await api['flows:open']();
    if (!tabs.length) { const f = await api['flows:create']('New workflow'); tabs = [f.id]; }
    await openFlow(tabs[0]);
  }
  async function openFlow(id) {
    cur = await guard(() => api['flows:get'](id));
    if (!cur) { tabs = tabs.filter((x) => x !== id); await api['flows:setOpen'](tabs); return tabs.length ? openFlow(tabs[0]) : init(); }
    selected = null;
    prompt.value = cur.prompt || '';
    onlineBox.checked = !!cur.online;
    const st0 = state[cur.id] || (state[cur.id] = { nodes: {} });
    if (cur.analysis && !st0.analysis) st0.analysis = cur.analysis;
    if (cur.lastRun && !st0.busy && !Object.keys(st0.nodes).length) { st0.nodes = { ...cur.lastRun.steps }; st0.done = 'Last run ' + new Date(cur.lastRun.at).toLocaleString() + '. Click Run to run it again.'; }
    drawTabs(); draw(); fit(); drawStatus(); drawSide(); refreshOnline();
  }
  async function drawTabs() {
    const all = await api['flows:list']();
    const name = (id) => (all.find((f) => f.id === id) || {}).name || 'Workflow';
    tabBar.replaceChildren(...tabs.map((id) => h('div.flow-tab' + (cur && cur.id === id ? '.on' : ''), { onclick: () => id !== (cur && cur.id) && openFlow(id), title: name(id) },
      h('span', name(id)), (state[id] && state[id].busy) ? h('span.flow-dot') : null,
      h('button.flow-tab-x', { type: 'button', title: 'Close tab (the workflow is kept)', onclick: async (ev) => { ev.stopPropagation(); tabs = tabs.filter((x) => x !== id); await api['flows:setOpen'](tabs); if (!tabs.length) return init(); if (cur.id === id) openFlow(tabs[0]); else drawTabs(); } }, '×'))),
    h('button.flow-tab-add', { type: 'button', title: 'New workflow', onclick: async () => { const f = await api['flows:create']('New workflow'); tabs.push(f.id); await api['flows:setOpen'](tabs); openFlow(f.id); } }, '+'),
    h('span.spacer'),
    btn('All workflows', () => allMenu(all), { small: true }));
  }
  async function allMenu(all) {
    await modal('All workflows', (close) => h('div', all.length ? all.map((f) => h('div.list-item', h('div.list-main', h('strong', f.name), h('div.muted.small', new Date(f.updated).toLocaleString())),
      btn('Open', async () => { if (!tabs.includes(f.id)) { tabs.push(f.id); await api['flows:setOpen'](tabs); } close(); openFlow(f.id); }, { small: true }),
      btn('Delete', async () => { if (await confirmBox('Delete workflow', `Delete "${f.name}"?`, 'Delete', true)) { await api['flows:remove'](f.id); tabs = tabs.filter((x) => x !== f.id); close(); if (!tabs.length) init(); else openFlow(cur && cur.id !== f.id ? cur.id : tabs[0]); } }, { small: true, danger: true })))
      : h('p.muted', 'No workflows yet.')), [{ label: 'Close', value: true }]);
  }
  function queueSave(now) {
    clearTimeout(saveTimer);
    const f = cur;
    saveTimer = setTimeout(async () => { if (!f) return; try { const s = await api['flows:save']({ id: f.id, name: f.name, prompt: f.prompt, online: f.online, nodes: f.nodes.length ? f.nodes : undefined, edges: f.nodes.length ? f.edges : undefined }); if (cur && cur.id === s.id) cur.updated = s.updated; } catch (e) { toast(cleanErr(e), 'error'); } }, now ? 0 : 600);
  }
  async function refreshOnline() {
    const st = await api['settings:get']();
    const agents = cur ? (await api['flows:check']('')).onlineAgents : [];
    onlineNote.textContent = st.offline ? 'Offline mode is on in Settings' : agents.length ? `web search + ${agents.length} online agent${agents.length > 1 ? 's' : ''} from your API keys` : 'web search; add API keys in Settings for online agents';
    onlineBox.disabled = !!st.offline;
  }

  // ---------- canvas ----------
  function draw() {
    for (const n of [...world.querySelectorAll('.fnode')]) n.remove();
    empty.hidden = !!(cur && cur.nodes.length);
    if (!cur) return;
    for (const n of cur.nodes) world.append(nodeEl(n));
    drawEdges();
    for (const n of cur.nodes) drawNodeState(n.id);
    applyView();
  }
  function nodeEl(n) {
    const isHuman = n.type === 'human_in' || n.type === 'human_out';
    const box = h('div.fnode-box', svgIcon(ICON[n.type] || ICON.agent, 26));
    if (n.type === 'agent') box.style.color = CAP_COLOR[n.cap] || '';
    if (isHuman) box.classList.add('human');
    const e = h('div.fnode', { dataset: { id: n.id }, style: { left: n.x + 'px', top: n.y + 'px' } },
      n.type !== 'human_in' ? h('div.fport.in', { title: 'Input' }) : null,
      box,
      n.type !== 'human_out' ? h('div.fport.out', { title: 'Drag to connect' }) : null,
      n.each ? h('div.fnode-badge.loop', { title: 'Repeats for each item' }, svgIcon(ICON.loop, 12)) : null,
      n.type === 'agent' && n.model !== 'local' ? h('div.fnode-badge.online', { title: 'Online agent' }, svgIcon(ICON.fetch, 12)) : null,
      h('div.fnode-label', n.label), h('div.fnode-sub', n.type === 'agent' ? (n.role && n.role !== n.label ? n.role : n.cap) : TYPE_LABEL[n.type]));
    if (n.id === selected) e.classList.add('sel');
    // Drag node / start a connection from the output port.
    e.addEventListener('pointerdown', (ev) => {
      ev.stopPropagation();
      if (ev.target.closest('.fport.out')) return startLink(n, ev);
      const sx = ev.clientX, sy = ev.clientY, ox = n.x, oy = n.y; let moved = false;
      const move = (m) => { const dx = (m.clientX - sx) / view.k, dy = (m.clientY - sy) / view.k; if (Math.abs(dx) + Math.abs(dy) > 3) moved = true; n.x = Math.round(ox + dx); n.y = Math.round(oy + dy); e.style.left = n.x + 'px'; e.style.top = n.y + 'px'; drawEdges(); };
      const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); if (moved) queueSave(); else selectNode(n.id); };
      addEventListener('pointermove', move); addEventListener('pointerup', up);
    });
    return e;
  }
  function port(n, side) { return { x: side === 'out' ? n.x + NODE + 6 : n.x - 6, y: n.y + NODE / 2 }; }
  function curve(a, b) { const dx = Math.max(50, Math.abs(b.x - a.x) / 2); return `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`; }
  function drawEdges(temp) {
    edgesSvg.replaceChildren();
    if (!cur) return;
    const byId = new Map(cur.nodes.map((n) => [n.id, n]));
    const st = state[cur.id] || { nodes: {} };
    for (const e of cur.edges) {
      const a = byId.get(e.from), b = byId.get(e.to); if (!a || !b) continue;
      const p = document.createElementNS(SVG, 'path');
      p.setAttribute('d', curve(port(a, 'out'), port(b, 'in')));
      p.classList.add('fedge');
      const sa = st.nodes[e.from], sb = st.nodes[e.to];
      if (sa && sa.state === 'done' && sb && sb.state === 'running') p.classList.add('active');
      if (sa && sa.state === 'done' && sb && sb.state === 'done') p.classList.add('done');
      if (selected === e.from + '>' + e.to) p.classList.add('sel');
      const hit = document.createElementNS(SVG, 'path'); hit.setAttribute('d', p.getAttribute('d')); hit.classList.add('fedge-hit');
      hit.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); selectNode(e.from + '>' + e.to); });
      edgesSvg.append(p, hit);
      const arrow = document.createElementNS(SVG, 'circle'); const pb = port(b, 'in'); arrow.setAttribute('cx', pb.x); arrow.setAttribute('cy', pb.y); arrow.setAttribute('r', 3.5); arrow.classList.add('fedge-end'); edgesSvg.append(arrow);
    }
    if (temp) { const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', curve(temp.a, temp.b)); p.classList.add('fedge', 'temp'); edgesSvg.append(p); }
  }
  function startLink(n, ev) {
    const rect = canvas.getBoundingClientRect();
    const toWorld = (m) => ({ x: (m.clientX - rect.left - view.x) / view.k, y: (m.clientY - rect.top - view.y) / view.k });
    const a = port(n, 'out');
    const move = (m) => drawEdges({ a, b: toWorld(m) });
    const up = (m) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      const t = document.elementFromPoint(m.clientX, m.clientY);
      const target = t && t.closest('.fnode');
      const to = target && target.dataset.id;
      if (to && to !== n.id && to !== 'human' && n.id !== 'answer' && !cur.edges.some((e) => e.from === n.id && e.to === to)) {
        if (reaches(cur.edges, to, n.id)) toast('That connection would make a loop; workflows flow in one direction', 'error');
        else { cur.edges.push({ from: n.id, to }); queueSave(true); }
      }
      drawEdges();
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
    ev.preventDefault();
  }
  function reaches(edges, from, to) { const st = [from], seen = new Set(); while (st.length) { const x = st.pop(); if (x === to) return true; if (seen.has(x)) continue; seen.add(x); for (const e of edges) if (e.from === x) st.push(e.to); } return false; }
  function drawNodeState(id) {
    const e = world.querySelector(`.fnode[data-id="${CSS.escape(id)}"]`); if (!e) return;
    const s = cur && state[cur.id] && state[cur.id].nodes[id];
    e.classList.toggle('running', !!s && s.state === 'running');
    e.classList.toggle('done', !!s && s.state === 'done');
    e.classList.toggle('error', !!s && s.state === 'error');
    let tag = e.querySelector('.fnode-time');
    const txt = s ? (s.state === 'running' ? (s.progress || 'working…') : s.state === 'done' ? (s.ms != null ? (s.ms / 1000).toFixed(1) + ' s' : 'done') : 'failed') : '';
    if (!tag) { tag = h('div.fnode-time'); e.append(tag); }
    tag.textContent = txt;
    drawEdges();
  }
  function applyView() { world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`; canvas.style.backgroundPosition = `${view.x}px ${view.y}px`; canvas.style.backgroundSize = `${22 * view.k}px ${22 * view.k}px`; }
  function fit() {
    if (!cur || !cur.nodes.length) { view = { x: 40, y: 0, k: 1 }; return applyView(); }
    const r = canvas.getBoundingClientRect();
    if (!r.width) return setTimeout(fit, 100);
    const xs = cur.nodes.map((n) => n.x), ys = cur.nodes.map((n) => n.y);
    const minX = Math.min(...xs) - 40, maxX = Math.max(...xs) + NODE + 80, minY = Math.min(...ys) - 40, maxY = Math.max(...ys) + NODE + 70;
    // Keep text readable: never zoom out below 0.7. A wider graph starts at "You" and pans right.
    const k = Math.max(0.7, Math.min(1.2, r.width / (maxX - minX), r.height / (maxY - minY)));
    const fitsX = (maxX - minX) * k <= r.width, fitsY = (maxY - minY) * k <= r.height;
    const human = cur.nodes.find((n) => n.type === 'human_in') || cur.nodes[0];
    view = { k,
      x: fitsX ? (r.width - (maxX - minX) * k) / 2 - minX * k : 30 - (human.x - 40) * k,
      y: fitsY ? (r.height - (maxY - minY) * k) / 2 - minY * k : r.height / 2 - (human.y + NODE / 2) * k };
    applyView();
  }
  canvas.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const r = canvas.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top;
    const k = Math.max(0.25, Math.min(2.5, view.k * (ev.deltaY < 0 ? 1.1 : 1 / 1.1)));
    view.x = mx - (mx - view.x) * (k / view.k); view.y = my - (my - view.y) * (k / view.k); view.k = k;
    applyView();
  }, { passive: false });
  canvas.addEventListener('pointerdown', (ev) => {
    if (ev.target.closest('.fnode')) return;
    const sx = ev.clientX, sy = ev.clientY, ox = view.x, oy = view.y; let moved = false;
    canvas.classList.add('panning');
    const move = (m) => { view.x = ox + m.clientX - sx; view.y = oy + m.clientY - sy; if (Math.abs(m.clientX - sx) + Math.abs(m.clientY - sy) > 3) moved = true; applyView(); };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); canvas.classList.remove('panning'); if (!moved && selected) selectNode(null); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
  canvas.addEventListener('keydown', (ev) => { if ((ev.key === 'Delete' || ev.key === 'Backspace') && selected && !ev.target.closest('input,textarea')) deleteSelected(); });

  function selectNode(id) { selected = id; for (const e of world.querySelectorAll('.fnode')) e.classList.toggle('sel', e.dataset.id === id); drawEdges(); drawSide(); }
  function deleteSelected() {
    if (!cur || !selected) return;
    if (selected.includes('>')) { const [a, b] = selected.split('>'); cur.edges = cur.edges.filter((e) => !(e.from === a && e.to === b)); }
    else { if (selected === 'human' || selected === 'answer') return toast('Workflows always start and end with you', 'error'); cur.nodes = cur.nodes.filter((n) => n.id !== selected); cur.edges = cur.edges.filter((e) => e.from !== selected && e.to !== selected); }
    selected = null; queueSave(true); draw(); drawSide();
  }
  function addMenu(anchor) {
    if (!cur) return;
    if (!cur.nodes.length) return toast('Create the workflow first, then add steps', 'error');
    const types = [['agent', 'AI agent'], ['merge', 'Merge'], ...(cur.online ? [['search', 'Web search'], ['fetch', 'Read web pages']] : [])];
    modal('Add step', (close) => h('div.row', types.map(([t, l]) => btn(l, () => { close(); addNode(t); }))), [{ label: 'Cancel', value: null }]);
    void anchor;
  }
  function addNode(type) {
    let i = 1; while (cur.nodes.some((n) => n.id === type + '_' + i)) i++;
    const r = canvas.getBoundingClientRect();
    const n = { id: type + '_' + i, type, label: TYPE_LABEL[type], role: type === 'agent' ? 'Specialist' : '', instructions: '', cap: 'chat', model: 'local', each: false, x: Math.round((r.width / 2 - view.x) / view.k), y: Math.round((r.height / 2 - view.y) / view.k) };
    cur.nodes.splice(cur.nodes.length - 1, 0, n);
    cur.edges.push({ from: 'human', to: n.id }, { from: n.id, to: 'answer' });
    queueSave(true); draw(); selectNode(n.id);
  }

  // ---------- side panel ----------
  async function drawSide() {
    if (!cur) return side.replaceChildren();
    const st = state[cur.id] || { nodes: {} };
    const n = selected && !selected.includes('>') && cur.nodes.find((x) => x.id === selected);
    if (selected && selected.includes('>')) return side.replaceChildren(h('h3', 'Connection'), h('p.muted.small', selected.replace('>', ' → ')), btn('Delete connection', deleteSelected, { danger: true, small: true }));
    if (!n) {
      const ans = st.nodes.answer;
      return side.replaceChildren(...[h('h3', 'Back to you'),
        ans && ans.state === 'done' ? h('div', btn('Copy answer', () => { navigator.clipboard.writeText(ans.result || ''); toast('Copied'); }, { small: true }), markdown(ans.result)) : h('p.muted.small', cur.nodes.length ? 'Click Run to send your prompt through the workflow. The answer appears here. Click a step to see or edit what it does.' : 'No workflow yet.'),
        st.analysis ? h('details.flow-analysis', h('summary', 'What the planner considered'), markdown(st.analysis)) : null].filter(Boolean));
    }
    const s = st.nodes[n.id];
    const field = (label, input) => h('label.field', h('span', label), input);
    const parts = [h('h3', n.label), h('p.muted.small', TYPE_LABEL[n.type] + (n.type === 'agent' ? ' · ' + n.cap : ''))];
    if (n.type === 'human_in') parts.push(h('p.small', 'Your prompt starts the workflow. Edit it in the box at the top.'), h('pre.preview', cur.prompt || '(empty)'));
    else if (n.type === 'human_out') parts.push(h('p.small', 'The final result comes back to you here.'));
    else {
      parts.push(field('Name', h('input.input', { value: n.label, onchange: (e) => { n.label = e.target.value.slice(0, 60) || n.label; queueSave(true); draw(); } })));
      if (n.type === 'agent') {
        const st2 = await api['settings:get']();
        const agents = cur.online && !st2.offline ? (await api['flows:check']('')).onlineAgents : [];
        parts.push(field('Role', h('input.input', { value: n.role, onchange: (e) => { n.role = e.target.value.slice(0, 120); queueSave(true); draw(); } })),
          field('Instructions', h('textarea.input', { rows: 7, value: n.instructions, onchange: (e) => { n.instructions = e.target.value; queueSave(true); } })),
          field('Ability', select(CAPS.map((c) => ({ value: c, label: c })), n.cap, (v) => { n.cap = v; queueSave(true); draw(); }, 'Ability')),
          field('Model', select([{ value: 'local', label: 'Best local model for this ability' }, ...(agents.length ? [{ value: 'online', label: 'Online (first configured provider)' }, ...agents] : [])], agents.length || n.model === 'local' ? n.model : 'local', (v) => { n.model = v; queueSave(true); draw(); }, 'Model')),
          h('label.toggle', h('input', { type: 'checkbox', checked: n.each, onchange: (e) => { n.each = e.target.checked; queueSave(true); draw(); } }), h('span.toggle-text', h('span', 'Repeat for each item'), h('small', 'Runs once per item of a list from the previous step (up to 12).'))));
        if (!cur.online && n.model !== 'local') parts.push(h('p.muted.small', 'Tick Online to use online agents.'));
      } else if (n.type === 'search') parts.push(field('Search query', h('textarea.input', { rows: 3, value: n.instructions, placeholder: 'Leave empty to search for the prompt', onchange: (e) => { n.instructions = e.target.value; queueSave(true); } })));
      else if (n.type === 'fetch') parts.push(h('p.muted.small', 'Opens up to 3 links found in the previous step and reads their text.'));
      else if (n.type === 'merge') parts.push(h('p.muted.small', 'Combines the results of every step connected to it.'));
      parts.push(btn('Delete step', deleteSelected, { danger: true, small: true }));
    }
    if (s) parts.push(h('h4', s.state === 'error' ? 'Error' : s.state === 'running' ? 'Working…' : 'Result' + (s.model ? ' · ' + s.model : '') + (s.ms != null ? ' · ' + (s.ms / 1000).toFixed(1) + ' s' : '')), s.error ? h('p.badge.bad', s.error) : s.result ? markdown(s.result) : null);
    side.replaceChildren(...parts.filter(Boolean));
  }
  function drawStatus() {
    const st = cur && state[cur.id];
    status.textContent = st && st.busy ? (st.phase || 'Working…') : st && st.error ? st.error : st && st.done ? st.done : cur && cur.nodes.length ? `${cur.nodes.length} steps · ${cur.edges.length} connections · ${cur.online ? 'online allowed' : 'offline'}` : '';
    createBtn.disabled = runBtn.disabled = !!(st && st.busy);
    stopBtn.hidden = !(st && st.busy);
    runBtn.disabled = runBtn.disabled || !(cur && cur.nodes.length);
  }

  // ---------- create (requirements -> downloads -> planner) ----------
  async function createFlow() {
    if (!cur) return;
    cur.prompt = prompt.value.trim();
    if (!cur.prompt) { prompt.focus(); return toast('Describe the task first', 'error'); }
    if (cur.nodes.length && !(await confirmBox('Replace workflow', 'Design a new workflow for this prompt? The current steps are replaced.', 'Create'))) return;
    await api['flows:save']({ id: cur.id, prompt: cur.prompt, online: cur.online });
    const st = state[cur.id] = { nodes: {}, busy: true, phase: 'Checking which models this task needs…' };
    drawStatus(); drawTabs();
    const id = cur.id;
    try {
      const [chk, engine, hw] = await Promise.all([api['flows:check'](cur.prompt), api['engine:status'](), api['hw:get']()]);
      const needEngine = !engine.installed.length && hw && hw.autoBackend;
      const items = [...(needEngine ? [{ kind: 'engine', id: hw.autoBackend, name: 'Inference engine (' + hw.autoBackend + ')', size: engine.sizes[hw.autoBackend] || 0, caps: ['runs the models'] }] : []), ...chk.missing.map((m) => ({ kind: 'model', ...m }))];
      if (items.length) {
        const total = items.reduce((a, b) => a + b.size, 0);
        const choice = await modal('Agents this workflow needs', h('div',
          h('p.muted.small', `This computer: ${fmtBytes(chk.specs.ramGB * 1e9)} RAM · ${chk.specs.gpu ? chk.specs.gpu + ' (' + fmtBytes(chk.specs.vramGB * 1e9) + ')' : 'no dedicated GPU'}${chk.specs.diskGB != null ? ' · ' + fmtBytes(chk.specs.diskGB * 1e9) + ' free' : ''}. These fit it:`),
          ...items.map((m) => h('div.list-item', h('div.list-main', h('strong', m.name), h('div.muted.small', 'for ' + m.caps.join(', ') + ' · ' + fmtBytes(m.size))))),
          Object.keys(chk.have).length ? h('p.muted.small', 'Already installed: ' + Object.entries(chk.have).map(([c, n]) => `${c}: ${n}`).join(' · ')) : null,
          h('p', `Total download: ${fmtBytes(total)}`),
          chk.specs.diskGB != null && total / 1e9 + 3 > chk.specs.diskGB ? h('p.badge.bad', 'Not enough free disk space.') : null),
        [{ label: 'Cancel', value: null }, ...(chk.anyChat && !needEngine ? [{ label: 'Build with what I have', value: 'skip' }] : []), { label: 'Download all and build', value: 'dl', primary: true }]);
        if (!choice) { state[id] = { nodes: {} }; return; }
        if (choice === 'dl') {
          for (const [i, m] of items.entries()) {
            st.phase = `Downloading ${i + 1} of ${items.length}: ${m.name} (${fmtBytes(m.size)})…`; drawStatus();
            const off = api.on('downloads:update', (d) => { if (d.size && d.state === 'running') { st.phase = `Downloading ${i + 1} of ${items.length}: ${m.name} · ${Math.round((d.received / d.size) * 100)}%`; if (cur && cur.id === id) drawStatus(); } });
            try { if (m.kind === 'engine') await api['engine:install'](m.id); else await api['models:install'](m.id); } finally { off(); }
          }
          window.dispatchEvent(new Event('ollm-models'));
        }
      }
      st.phase = 'Planner is thinking…'; drawStatus();
      const f = await api['flows:plan'](id);
      st.busy = false; st.done = `Workflow ready: ${f.nodes.length} steps${f.usedFallback ? ' (the model\'s design was unusable, so a standard team was used; edit it as you like)' : ''}. Click Run.`;
      if (cur && cur.id === id) { cur = await api['flows:get'](id); cur.analysis = f.analysis; selected = null; draw(); fit(); drawSide(); }
    } catch (e) { st.busy = false; st.error = 'Could not create the workflow: ' + cleanErr(e); toast(st.error, 'error'); }
    finally { if (state[id]) state[id].busy = false; if (cur && cur.id === id) drawStatus(); drawTabs(); }
  }

  async function runFlow() {
    if (!cur || !cur.nodes.length) return;
    cur.prompt = prompt.value.trim();
    if (!cur.prompt) return toast('Write a prompt first', 'error');
    await api['flows:save']({ id: cur.id, prompt: cur.prompt, online: cur.online });
    const id = cur.id;
    const st = state[id] = { nodes: {}, busy: true, phase: 'Running…', analysis: (state[id] || {}).analysis };
    selected = null; draw(); drawStatus(); drawTabs(); drawSide();
    const t0 = Date.now();
    const timer = setInterval(() => { if (!st.busy) return clearInterval(timer); const run = Object.values(st.nodes).filter((x) => x.state === 'running').map((x) => (cur.nodes.find((n) => n.id === x.node) || {}).label).filter(Boolean); st.phase = `Running ${Math.round((Date.now() - t0) / 1000)} s${run.length ? ' · ' + run.join(', ') : ''}`; if (cur && cur.id === id) drawStatus(); }, 1000);
    try {
      await api['flows:run'](id, cur.prompt);
      st.done = `Done in ${Math.round((Date.now() - t0) / 1000)} s. The answer is on the right.`;
      if (cur && cur.id === id) { selected = null; drawSide(); }
    } catch (e) { st.error = cleanErr(e); toast(st.error, 'error'); }
    finally { st.busy = false; clearInterval(timer); if (cur && cur.id === id) drawStatus(); drawTabs(); }
  }

  init();
  return { el, onShow: () => { refreshOnline(); setTimeout(fit, 50); }, dispose: () => offEv() };
}
