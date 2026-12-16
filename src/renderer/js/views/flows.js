// Workflows: describe a task, choose how much of the computer the agents may use and how fast it
// should be, and a planner agent designs a multi-agent workflow (always starting at you and ending
// back at you) with If steps that can loop back, e.g. tester -> bugs? -> debugger -> tester.
// You see, edit and run it on a node canvas. One tab per workflow.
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
  decision: 'M12 2l10 10-10 10L2 12zM12 8v5M12 16h.01',
  loop: 'M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2M20 4v5h-5M4 20v-5h5',
  tools: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z',
};
const CAP_COLOR = { chat: '#8b9cff', reasoning: '#c08bff', code: '#5fd0a0', math: '#ffd166', translation: '#4cc9f0', vision: '#ff8fab', writing: '#f4a261', research: '#90be6d' };
const TYPE_LABEL = { human_in: 'You (prompt)', human_out: 'Back to you', agent: 'AI agent', search: 'Web search', fetch: 'Read web pages', merge: 'Merge', decision: 'If step' };
const CAPS = ['chat', 'reasoning', 'code', 'math', 'translation', 'vision', 'writing', 'research'];
// What a speed level does, in plain words.
const speedDetail = (s) => [s.model, s.agents ? `${s.agents[0]}-${s.agents[1]} agents` : null, s.drafts > 1 ? `${s.drafts} drafts each` : null, s.reflect ? `${s.reflect} self-review${s.reflect > 1 ? 's' : ''}` : null,
  s.loops ? `up to ${s.loops} fix round${s.loops > 1 ? 's' : ''}` : 'no fix loops', s.planReview ? 'design review' : null, s.think ? 'deep thinking' : null, s.trimmed ? 'trimmed to fit its time' : null].filter(Boolean).join(' · ');
const fmtTime = (s) => (s == null ? '?' : s < 60 ? `~${Math.max(5, Math.round(s / 5) * 5)} s` : s < 3600 ? `~${Math.round(s / 60)} min` : `~${(s / 3600).toFixed(1)} h`);

function svgIcon(d, size = 24) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); s.append(p);
  return s;
}
function reaches(edges, from, to) { const st = [from], seen = new Set(); while (st.length) { const x = st.pop(); if (x === to) return true; if (seen.has(x)) continue; seen.add(x); for (const e of edges) if (e.from === x) st.push(e.to); } return false; }
// Loop edges: from an If step back to a step that leads to it again.
function markLoops(f) {
  const type = new Map(f.nodes.map((n) => [n.id, n.type]));
  for (const e of f.edges) e.loop = type.get(e.from) === 'decision' && reaches(f.edges.filter((x) => x !== e), e.to, e.from);
}
// Layered left-to-right layout over forward connections (same idea as the planner's).
function layout(f) {
  markLoops(f);
  const fwd = f.edges.filter((e) => !e.loop);
  const deps = new Map(f.nodes.map((n) => [n.id, new Set()]));
  for (const e of fwd) deps.get(e.to) && deps.get(e.to).add(e.from);
  const done = new Set(), cols = [];
  while (done.size < f.nodes.length) {
    const col = f.nodes.filter((n) => !done.has(n.id) && [...deps.get(n.id)].every((d) => done.has(d))).map((n) => n.id);
    if (!col.length) break;
    col.forEach((id) => done.add(id)); cols.push(col);
  }
  const byId = new Map(f.nodes.map((n) => [n.id, n]));
  // Steps that only run inside a loop go under the If step that sends work to them.
  const loopOnly = new Set(f.nodes.filter((n) => n.type !== 'human_in' && !fwd.some((e) => e.to === n.id) && f.edges.some((e) => e.loop && e.to === n.id)).map((n) => n.id));
  const colOf = new Map(); cols.forEach((col, x) => col.forEach((id) => colOf.set(id, x)));
  cols.map((col) => col.filter((id) => !loopOnly.has(id))).forEach((col, x) => col.forEach((id, y) => { const n = byId.get(id); n.x = 60 + x * 180; n.y = 340 + (y - (col.length - 1) / 2) * 125; }));
  for (const id of loopOnly) {
    const src = f.edges.find((e) => e.loop && e.to === id).from;
    const x = colOf.get(src) ?? 1;
    const below = Math.max(340, ...f.nodes.filter((m) => !loopOnly.has(m.id) && colOf.get(m.id) === x).map((m) => m.y));
    const n = byId.get(id); n.x = 60 + x * 180 - 90; n.y = below + 150;
  }
}

export function create(tab, app) {
  const el = h('section.flows');
  let tabs = [], cur = null;          // open workflow ids, current workflow object
  const state = {};                    // flowId -> { nodes: {id: event}, busy, phase, done, error, analysis }
  let selected = null, view = { x: 0, y: 0, k: 1 };
  let saveTimer = null, skillsCache = null, accessList = null;

  const tabBar = h('div.flow-tabs');
  const prompt = h('textarea.input.flow-prompt', { rows: 2, placeholder: 'What should this workflow do? e.g. "Build a small Python app that renames photos by date, test it and fix any bugs"', oninput: () => { if (cur) { cur.prompt = prompt.value; queueSave(); } } });
  const onlineBox = h('input', { type: 'checkbox', onchange: () => { if (cur) { cur.online = onlineBox.checked; queueSave(true); drawSide(); drawChips(); } } });
  const onlineNote = h('small.muted');
  const createBtn = btn('Create workflow', () => createFlow(), { primary: true });
  const runBtn = btn('Run', () => runFlow());
  const stopBtn = btn('Stop', () => cur && api['flows:stop'](cur.id), { danger: true });
  const accessChip = h('button.flow-chip', { type: 'button', title: 'How much of your computer the agents may use', onclick: () => setupDialog(false) });
  const speedChip = h('button.flow-chip', { type: 'button', title: 'Speed versus quality', onclick: () => setupDialog(false) });
  // Sleep mode: fully autonomous runs while you are away (turning it on is confirmed in a Windows dialog).
  const sleepChip = h('button.flow-chip.sleep', { type: 'button', title: 'Sleep mode: agents never ask you anything, research on their own and may use your whole computer', onclick: () => toggleSleep() });
  async function toggleSleep() {
    if (!cur) return;
    const on = cur.access === 'sleep';
    const key = 'ollm-flow-prev-access-' + cur.id;
    if (!on) localStorage.setItem(key, cur.access || 'none');
    const f = await guard(() => api['flows:setAccess'](cur.id, on ? (localStorage.getItem(key) || 'none') : 'sleep'));
    if (f) cur.access = f.access;
    if (!on && cur.access !== 'sleep') toast('Sleep mode was not confirmed', 'error');
    else toast(cur.access === 'sleep' ? 'Sleep mode on: agents act on their own until the workflow finishes' : 'Sleep mode off');
    drawChips(); drawSide(); drawStatus();
  }
  // Restrictionless: like Sleep mode but with every OLLM limit removed (confirmed in a Windows dialog).
  const freeChip = h('button.flow-chip.sleep', { type: 'button', title: 'Restrictionless: agents never ask and nothing is blocked; they may use the whole computer without limits', onclick: () => toggleFree() });
  async function toggleFree() {
    if (!cur) return;
    const on = cur.access === 'unrestricted';
    const key = 'ollm-flow-prev-access-' + cur.id;
    if (!on) localStorage.setItem(key, cur.access === 'unrestricted' ? 'none' : cur.access || 'none');
    const f = await guard(() => api['flows:setAccess'](cur.id, on ? (localStorage.getItem(key) || 'none') : 'unrestricted'));
    if (f) cur.access = f.access;
    if (!on && cur.access !== 'unrestricted') toast('Restrictionless mode was not confirmed', 'error');
    else toast(cur.access === 'unrestricted' ? 'Restrictionless on: no limits until you turn it off' : 'Restrictionless off');
    drawChips(); drawSide(); drawStatus();
  }
  const addBtn = btn('Add step', () => addMenu(), { small: true });
  const tidyBtn = btn('Tidy up', () => { if (!cur) return; layout(cur); queueSave(true); draw(); fit(); }, { small: true });
  const fitBtn = btn('Fit', () => fit(), { small: true });
  const status = h('div.flow-status.muted.small');
  const canvas = h('div.flow-canvas', { tabIndex: 0 });
  const world = h('div.flow-world');
  const edgesSvg = document.createElementNS(SVG, 'svg'); edgesSvg.classList.add('flow-edges');
  world.append(edgesSvg); canvas.append(world);
  const side = h('aside.flow-side');
  const menu = h('div.flow-menu', { hidden: true });
  const empty = h('div.flow-empty', h('strong', 'Describe a task above and click Create workflow.'), h('span.muted.small', 'First you choose how much of your computer the agents may use and how fast it should be. Then a planner agent designs the team: specialists, checks like "bugs found?" that send work back to be fixed, and a final writer. Workflows start with your prompt and end back with you.'));
  canvas.append(empty, menu);

  el.append(tabBar,
    h('div.flow-bar', prompt, h('div.flow-actions', h('label.toggle.flow-online', onlineBox, h('span.toggle-text', h('span', 'Online'), onlineNote)), createBtn, runBtn, stopBtn)),
    h('div.flow-tools', sleepChip, freeChip, accessChip, speedChip, addBtn, tidyBtn, fitBtn, status),
    h('div.flow-main', canvas, side));

  const offEv = api.on('flows:event', (e) => {
    const st = state[e.id] || (state[e.id] = { nodes: {} });
    if (e.phase) { st.phase = e.text; if (e.phase === 'analysis') st.analysis = e.text; }
    if (e.node) st.nodes[e.node] = { ...st.nodes[e.node], ...e, ...(e.state === 'waiting' ? { result: st.nodes[e.node] && st.nodes[e.node].result } : {}) };
    if (cur && e.id === cur.id) { if (e.node) drawNodeState(e.node); drawStatus(); if (e.node && selected === e.node) drawSide(); if (e.node === 'answer' && e.state === 'done') { selected = null; drawSide(); } }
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
    markLoops(cur);
    prompt.value = cur.prompt || '';
    onlineBox.checked = !!cur.online;
    const st0 = state[cur.id] || (state[cur.id] = { nodes: {} });
    if (cur.analysis && !st0.analysis) st0.analysis = cur.analysis;
    if (cur.lastRun && !st0.busy && !Object.keys(st0.nodes).length) { st0.nodes = { ...cur.lastRun.steps }; st0.done = 'Last run ' + new Date(cur.lastRun.at).toLocaleString() + '. Click Run to run it again.'; }
    drawTabs(); draw(); fit(); drawStatus(); drawSide(); refreshOnline(); drawChips();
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
    saveTimer = setTimeout(async () => { if (!f) return; try { const s = await api['flows:save']({ id: f.id, name: f.name, prompt: f.prompt, online: f.online, speed: f.speed, nodes: f.nodes.length ? f.nodes : undefined, edges: f.nodes.length ? f.edges : undefined }); if (cur && cur.id === s.id) { cur.updated = s.updated; cur.access = s.access; } } catch (e) { toast(cleanErr(e), 'error'); } }, now ? 0 : 600);
  }
  async function refreshOnline() {
    const st = await api['settings:get']();
    const agents = cur ? (await api['flows:check']('')).onlineAgents : [];
    onlineNote.textContent = st.offline ? 'Offline mode is on in Settings' : agents.length ? `web search + ${agents.length} online agent${agents.length > 1 ? 's' : ''} from your API keys` : 'web search; add API keys in Settings for online agents';
    onlineBox.disabled = !!st.offline;
  }
  async function drawChips() {
    if (!cur) return;
    accessList = accessList || await api['flows:access']();
    const a = accessList.find((x) => x.id === (cur.access || 'none'));
    accessChip.replaceChildren(svgIcon(ICON.tools, 14), h('span', 'Access: ' + (a ? a.label : 'none')));
    accessChip.classList.toggle('warn', ['full', 'sleep', 'unrestricted'].includes(cur.access));
    sleepChip.textContent = cur.access === 'sleep' ? 'Sleep mode: ON' : 'Sleep mode';
    sleepChip.classList.toggle('on', cur.access === 'sleep');
    freeChip.textContent = cur.access === 'unrestricted' ? 'Restrictionless: ON' : 'Restrictionless';
    freeChip.classList.toggle('on', cur.access === 'unrestricted');
    const speeds = await api['flows:speeds'](cur.nodes.length ? cur.nodes.filter((n) => n.type === 'agent' || n.type === 'decision').length : undefined);
    const sp = speeds.find((x) => x.id === (cur.speed || 'mid')) || speeds[3];
    speedChip.replaceChildren(h('span', sp.seconds ? `Speed: ${sp.label} · ${fmtTime(sp.seconds)}` : `Speed: ${sp.label}`));
    speedChip.title = `${sp.model ? 'Uses ' + sp.model : 'No model installed'}; up to ${sp.slots} agent${sp.slots > 1 ? 's' : ''} at once on this PC; up to ${sp.loops} fix rounds per check`;
  }

  // ---------- setup: access + speed (before every new design) ----------
  async function setupDialog(forCreate) {
    if (!cur) return null;
    accessList = accessList || await api['flows:access']();
    const speeds = await api['flows:speeds'](forCreate || !cur.nodes.length ? undefined : cur.nodes.filter((n) => n.type === 'agent' || n.type === 'decision').length);
    let access = cur.access || 'none', speed = cur.speed || 'mid';
    const accBox = h('div.flow-choice-grid'), spBox = h('div.flow-speed-list');
    const draw = () => {
      accBox.replaceChildren(...accessList.map((a) => h('button.flow-choice' + (a.id === access ? '.on' : '') + (['full', 'sleep', 'unrestricted'].includes(a.id) ? '.danger' : ''), { type: 'button', 'aria-pressed': String(a.id === access), onclick: () => { access = a.id; draw(); } }, h('strong', a.label), h('span.muted.small', a.note))));
      spBox.replaceChildren(...speeds.map((s) => h('button.flow-speed' + (s.id === speed ? '.on' : ''), { type: 'button', 'aria-pressed': String(s.id === speed), onclick: () => { speed = s.id; draw(); } },
        h('span.flow-speed-name', s.label), h('span.flow-speed-time', s.seconds == null ? 'no model' : fmtTime(s.seconds)), h('span.muted.small', s.model ? speedDetail(s) : 'install a model first'))));
    };
    draw();
    const ok = await modal(forCreate ? 'Before the workflow is designed' : 'Workflow settings', h('div',
      h('h3', '1. Computer access for the agents'), accBox,
      h('h3', { style: { marginTop: '14px' } }, '2. Speed or quality'), h('p.muted.small', 'Faster uses a smaller model, fewer agents and no or fewer fix rounds. Times are estimates for this PC' + (speeds[0] && speeds[0].slots > 1 ? `; up to ${Math.max(...speeds.map((s) => s.slots))} agents work at the same time.` : '.')), spBox),
    [{ label: 'Cancel', value: false }, { label: forCreate ? 'Continue' : 'Save', value: true, primary: true }]);
    if (!ok) return null;
    cur.speed = speed;
    if (access !== (cur.access || 'none')) {
      const f = await guard(() => api['flows:setAccess'](cur.id, access));
      if (f) cur.access = f.access;
      if (access === 'full' && cur.access !== 'full') toast('Full access was not confirmed; the workflow keeps its previous access', 'error');
    }
    await api['flows:save']({ id: cur.id, speed, prompt: prompt.value, online: cur.online });
    drawChips(); drawSide();
    return { access: cur.access, speed };
  }

  // ---------- canvas ----------
  function draw() {
    for (const n of [...world.querySelectorAll('.fnode')]) n.remove();
    empty.hidden = !!(cur && cur.nodes.length);
    if (!cur) return;
    markLoops(cur);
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
    if (n.type === 'decision') box.classList.add('decision');
    const e = h('div.fnode', { dataset: { id: n.id }, style: { left: n.x + 'px', top: n.y + 'px' } },
      n.type !== 'human_in' ? h('div.fport.in', { title: 'Input' }) : null,
      box,
      n.type !== 'human_out' ? h('div.fport.out', { title: 'Drag to connect' }) : null,
      n.each ? h('div.fnode-badge.loop', { title: 'Repeats for each item' }, svgIcon(ICON.loop, 12)) : null,
      n.type === 'agent' && n.model !== 'local' ? h('div.fnode-badge.online', { title: 'Online agent' }, svgIcon(ICON.fetch, 12)) : null,
      n.type === 'agent' && n.tools ? h('div.fnode-badge.tools', { title: 'Uses the computer' }, svgIcon(ICON.tools, 11)) : null,
      h('div.fnode-label', n.label), h('div.fnode-sub', n.type === 'agent' ? (n.role && n.role !== n.label ? n.role : n.cap) : n.type === 'decision' ? (n.question || 'If step') : TYPE_LABEL[n.type]));
    if (n.id === selected) e.classList.add('sel');
    e.addEventListener('contextmenu', (ev) => { ev.preventDefault(); ev.stopPropagation(); selectNode(n.id); openMenu(ev, n); });
    // Drag node / start a connection from the output port.
    e.addEventListener('pointerdown', (ev) => {
      if (ev.button === 2) return;
      ev.stopPropagation(); closeMenu(); canvas.focus({ preventScroll: true });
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
  // Loop edges arc underneath the steps, from the If step back to the earlier step.
  function loopCurve(a, b) { const depth = 95 + Math.abs(a.x - b.x) * 0.12; return `M${a.x},${a.y} C${a.x + 60},${a.y + depth} ${b.x - 60},${b.y + depth} ${b.x},${b.y}`; }
  function svgText(x, y, text, cls) { const t = document.createElementNS(SVG, 'text'); t.setAttribute('x', x); t.setAttribute('y', y); t.setAttribute('class', cls); t.textContent = text; return t; }
  function drawEdges(temp) {
    edgesSvg.replaceChildren();
    if (!cur) return;
    const byId = new Map(cur.nodes.map((n) => [n.id, n]));
    const st = state[cur.id] || { nodes: {} };
    for (const e of cur.edges) {
      const a = byId.get(e.from), b = byId.get(e.to); if (!a || !b) continue;
      const pa = port(a, 'out'), pb = port(b, 'in');
      const d = e.loop ? loopCurve(pa, pb) : curve(pa, pb);
      const p = document.createElementNS(SVG, 'path');
      p.setAttribute('d', d);
      p.classList.add('fedge');
      if (e.loop) p.classList.add('loop');
      if (e.branch) p.classList.add(e.branch);
      const sa = st.nodes[e.from], sb = st.nodes[e.to];
      const taken = !e.branch || (sa && sa.choice === e.branch);
      if (sa && sa.state === 'done' && taken && sb && sb.state === 'running') p.classList.add('active');
      if (sa && sa.state === 'done' && taken && sb && sb.state === 'done') p.classList.add('done');
      if (sa && sa.state === 'done' && e.branch && sa.choice && sa.choice !== e.branch) p.classList.add('untaken');
      if (selected === edgeKey(e)) p.classList.add('sel');
      const hit = document.createElementNS(SVG, 'path'); hit.setAttribute('d', d); hit.classList.add('fedge-hit');
      hit.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); selectNode(edgeKey(e)); });
      hit.addEventListener('contextmenu', (ev) => { ev.preventDefault(); ev.stopPropagation(); selectNode(edgeKey(e)); openMenu(ev, null, e); });
      edgesSvg.append(p, hit);
      const end = document.createElementNS(SVG, 'circle'); end.setAttribute('cx', pb.x); end.setAttribute('cy', pb.y); end.setAttribute('r', 3.5); end.classList.add('fedge-end'); if (e.loop) end.classList.add('loop'); edgesSvg.append(end);
      if (e.branch) edgesSvg.append(svgText(pa.x + 8, pa.y + (e.loop ? 18 : e.branch === 'yes' ? -6 : 14), e.branch === 'yes' ? 'yes' : 'no', 'fedge-label ' + e.branch));
      if (e.loop) edgesSvg.append(svgText((pa.x + pb.x) / 2 - 12, Math.max(pa.y, pb.y) + 78 + Math.abs(pa.x - pb.x) * 0.09, '↺ loop', 'fedge-label loop'));
    }
    if (temp) { const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', curve(temp.a, temp.b)); p.classList.add('fedge', 'temp'); edgesSvg.append(p); }
  }
  const edgeKey = (e) => e.from + '>' + e.to + '>' + (e.branch || '');
  function startLink(n, ev) {
    const rect = canvas.getBoundingClientRect();
    const toWorld = (m) => ({ x: (m.clientX - rect.left - view.x) / view.k, y: (m.clientY - rect.top - view.y) / view.k });
    const a = port(n, 'out');
    const move = (m) => drawEdges({ a, b: toWorld(m) });
    const up = async (m) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      const t = document.elementFromPoint(m.clientX, m.clientY);
      const target = t && t.closest('.fnode');
      const to = target && target.dataset.id;
      drawEdges();
      if (!to || to === n.id || to === 'human' || n.id === 'answer') return;
      let branch;
      if (n.type === 'decision') {
        const used = cur.edges.filter((e) => e.from === n.id).map((e) => e.branch);
        branch = await modal('Which branch?', h('p', `When "${n.question || n.label}" is answered…`), [{ label: 'Cancel', value: null }, { label: 'no' + (used.includes('no') ? ' (add another)' : ''), value: 'no' }, { label: 'yes' + (used.includes('yes') ? ' (add another)' : ''), value: 'yes', primary: true }]);
        if (!branch) return;
      }
      if (cur.edges.some((e) => e.from === n.id && e.to === to && (e.branch || '') === (branch || ''))) return;
      const trial = cur.edges.concat(branch ? { from: n.id, to, branch } : { from: n.id, to });
      const type = new Map(cur.nodes.map((x) => [x.id, x.type]));
      const fwd = trial.filter((e) => !(type.get(e.from) === 'decision' && reaches(trial.filter((x) => x !== e), e.to, e.from)));
      if (fwd.some((e) => reaches(fwd.filter((x) => x !== e), e.to, e.from))) return toast('Only an If step can send work back to an earlier step. Add an If step (Add step) to make a loop.', 'error');
      cur.edges = trial; markLoops(cur); queueSave(true); drawEdges();
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
    ev.preventDefault();
  }
  function drawNodeState(id) {
    const e = world.querySelector(`.fnode[data-id="${CSS.escape(id)}"]`); if (!e) return;
    const s = cur && state[cur.id] && state[cur.id].nodes[id];
    for (const c of ['running', 'done', 'error', 'waiting', 'skipped']) e.classList.toggle(c, !!s && s.state === c);
    let tag = e.querySelector('.fnode-time');
    const round = s && s.round > 1 ? ` · round ${s.round}` : '';
    const txt = s ? (s.state === 'running' ? (s.progress || 'working…') + round : s.state === 'done' ? (s.warning ? 'skipped after an error' : (s.choice ? s.choice.toUpperCase() + ' · ' : '') + (s.ms != null ? (s.ms / 1000).toFixed(1) + ' s' : 'done') + round) : s.state === 'error' ? 'failed' : s.state === 'skipped' ? 'skipped' : s.state === 'waiting' ? 'waiting' : '') : '';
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
    const hasLoop = cur.edges.some((e) => e.loop);
    const minX = Math.min(...xs) - 40, maxX = Math.max(...xs) + NODE + 80, minY = Math.min(...ys) - 40, maxY = Math.max(...ys) + NODE + (hasLoop ? 150 : 70);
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
    if (ev.target.closest('.fnode') || ev.target.closest('.flow-menu')) return;
    closeMenu();
    const sx = ev.clientX, sy = ev.clientY, ox = view.x, oy = view.y; let moved = false;
    canvas.classList.add('panning');
    const move = (m) => { view.x = ox + m.clientX - sx; view.y = oy + m.clientY - sy; if (Math.abs(m.clientX - sx) + Math.abs(m.clientY - sy) > 3) moved = true; applyView(); };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); canvas.classList.remove('panning'); if (!moved && selected) selectNode(null); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
  // Delete / Backspace removes the selected step or connection (anywhere in the view, not while typing).
  el.addEventListener('keydown', (ev) => {
    if ((ev.key === 'Delete' || ev.key === 'Backspace') && selected && !ev.target.closest('input,textarea,select,[contenteditable]')) { ev.preventDefault(); deleteSelected(); }
    if (ev.key === 'Escape') closeMenu();
  });

  // Right-click menu on a step or connection.
  function openMenu(ev, n, edge) {
    const r = canvas.getBoundingClientRect();
    const items = [];
    if (n && n.type !== 'human_in' && n.type !== 'human_out') {
      items.push(['Delete step', () => deleteSelected()]);
      items.push(['Duplicate', () => duplicate(n)]);
      if (n.type === 'agent') items.push(['Add an If check after it', () => addCheckAfter(n)]);
    }
    if (edge) items.push(['Delete connection', () => deleteSelected()]);
    if (!items.length) items.push(['Workflows always start and end with you', () => {}]);
    menu.replaceChildren(...items.map(([label, fn]) => h('button', { type: 'button', onclick: () => { closeMenu(); fn(); } }, label)));
    menu.style.left = (ev.clientX - r.left) + 'px'; menu.style.top = (ev.clientY - r.top) + 'px';
    menu.hidden = false;
  }
  function closeMenu() { menu.hidden = true; }

  function selectNode(id) { selected = id; for (const e of world.querySelectorAll('.fnode')) e.classList.toggle('sel', e.dataset.id === id); drawEdges(); drawSide(); }
  function deleteSelected() {
    if (!cur || !selected) return;
    if (selected.includes('>')) { const [a, b, br] = selected.split('>'); cur.edges = cur.edges.filter((e) => !(e.from === a && e.to === b && (e.branch || '') === (br || ''))); }
    else {
      if (selected === 'human' || selected === 'answer') return toast('Workflows always start and end with you', 'error');
      const id = selected;
      // Keep the flow connected: link the deleted step's inputs to its outputs.
      const ins = cur.edges.filter((e) => e.to === id && !e.loop), outs = cur.edges.filter((e) => e.from === id && !e.loop);
      cur.nodes = cur.nodes.filter((n) => n.id !== id);
      cur.edges = cur.edges.filter((e) => e.from !== id && e.to !== id);
      for (const i of ins) for (const o of outs) if (!cur.edges.some((e) => e.from === i.from && e.to === o.to)) cur.edges.push(i.branch ? { from: i.from, to: o.to, branch: i.branch } : { from: i.from, to: o.to });
      if (!cur.nodes.some((n) => n.type !== 'human_in' && n.type !== 'human_out')) cur.edges = [];
    }
    selected = null; markLoops(cur); queueSave(true); draw(); drawSide(); drawChips();
    toast('Deleted');
  }
  function newId(type) { let i = 1; while (cur.nodes.some((n) => n.id === type + '_' + i)) i++; return type + '_' + i; }
  function duplicate(n) {
    const c = { ...JSON.parse(JSON.stringify(n)), id: newId(n.type), label: n.label + ' (copy)', x: n.x + 30, y: n.y + 90 };
    cur.nodes.splice(cur.nodes.length - 1, 0, c);
    for (const e of cur.edges.filter((x) => (x.to === n.id || x.from === n.id) && !x.loop)) cur.edges.push({ ...e, from: e.from === n.id ? c.id : e.from, to: e.to === n.id ? c.id : e.to });
    markLoops(cur); queueSave(true); draw(); selectNode(c.id);
  }
  // Inserts "check -> if problems: fixer -> back to the check" after an agent.
  function addCheckAfter(n) {
    const outs = cur.edges.filter((e) => e.from === n.id && !e.loop);
    const chk = { id: newId('decision'), type: 'decision', label: 'Problems found?', question: `Did the ${n.label} report any problems, bugs or failures?`, maxLoops: 3, x: n.x + 180, y: n.y, cap: 'reasoning', model: 'local', skills: [] };
    const fixer = { id: newId('agent'), type: 'agent', label: 'Fixer', role: 'Debugger', instructions: 'Fix every problem reported. Return the complete corrected result and a short list of what changed.', cap: n.cap === 'code' ? 'code' : 'reasoning', model: 'local', each: false, tools: false, skills: [], x: n.x + 90, y: n.y + 150 };
    cur.nodes.splice(cur.nodes.length - 1, 0, chk, fixer);
    cur.edges = cur.edges.filter((e) => !outs.includes(e));
    cur.edges.push({ from: n.id, to: chk.id }, { from: chk.id, to: fixer.id, branch: 'yes' }, { from: fixer.id, to: n.id });
    for (const o of outs) cur.edges.push({ from: chk.id, to: o.to, branch: 'no' });
    if (!outs.length) cur.edges.push({ from: chk.id, to: 'answer', branch: 'no' });
    markLoops(cur); queueSave(true); draw(); selectNode(chk.id);
  }
  function addMenu() {
    if (!cur) return;
    if (!cur.nodes.length) return toast('Create the workflow first, then add steps', 'error');
    const types = [['agent', 'AI agent'], ['decision', 'If step (yes / no)'], ['merge', 'Merge'], ...(cur.online ? [['search', 'Web search'], ['fetch', 'Read web pages']] : [])];
    modal('Add step', (close) => h('div.row', types.map(([t, l]) => btn(l, () => { close(); addNode(t); }))), [{ label: 'Cancel', value: null }]);
  }
  function addNode(type) {
    const r = canvas.getBoundingClientRect();
    const n = { id: newId(type), type, label: TYPE_LABEL[type], role: type === 'agent' ? 'Specialist' : '', instructions: '', question: type === 'decision' ? 'Is the work correct and complete?' : '', maxLoops: type === 'decision' ? 3 : 0, cap: 'chat', model: 'local', each: false, tools: false, skills: [],
      x: Math.round((r.width / 2 - view.x) / view.k), y: Math.round((r.height / 2 - view.y) / view.k) };
    cur.nodes.splice(cur.nodes.length - 1, 0, n);
    if (type === 'decision') cur.edges.push({ from: 'human', to: n.id }, { from: n.id, to: 'answer', branch: 'no' });
    else cur.edges.push({ from: 'human', to: n.id }, { from: n.id, to: 'answer' });
    markLoops(cur); queueSave(true); draw(); selectNode(n.id);
  }

  // ---------- side panel ----------
  async function drawSide() {
    if (!cur) return side.replaceChildren();
    const st = state[cur.id] || { nodes: {} };
    const n = selected && !selected.includes('>') && cur.nodes.find((x) => x.id === selected);
    if (selected && selected.includes('>')) { const [a, b, br] = selected.split('>'); return side.replaceChildren(h('h3', 'Connection'), h('p.muted.small', `${a} → ${b}${br ? ' (when the answer is ' + br + ')' : ''}`), btn('Delete connection', deleteSelected, { danger: true, small: true })); }
    if (!n) {
      const ans = st.nodes.answer;
      return side.replaceChildren(...[h('h3', 'Back to you'),
        ans && ans.state === 'done' ? h('div', btn('Copy answer', () => { navigator.clipboard.writeText(ans.result || ''); toast('Copied'); }, { small: true }), markdown(ans.result)) : h('p.muted.small', cur.nodes.length ? 'Click Run to send your prompt through the workflow. The answer appears here. Click a step to see or edit what it does; right-click a step for more.' : 'No workflow yet.'),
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
        skillsCache = skillsCache || (await api['ext:skills']()).filter((x) => x.enabled);
        const skillBox = h('div.flow-skills');
        const drawSkills = () => skillBox.replaceChildren(...(n.skills || []).map((id) => h('span.badge.flow-skill', id, h('button.linkbtn', { type: 'button', title: 'Remove', onclick: () => { n.skills = n.skills.filter((x) => x !== id); queueSave(true); drawSkills(); } }, ' ×'))),
          (n.skills || []).length < 4 ? select([{ value: '', label: skillsCache.length ? '+ add a skill' : 'no skills installed (Quick setup or Skills and tools)' }, ...skillsCache.filter((x) => !(n.skills || []).includes(x.id)).map((x) => ({ value: x.id, label: x.id }))], '', (v) => { if (v) { n.skills = [...(n.skills || []), v]; queueSave(true); drawSkills(); } }, 'Add skill') : null);
        drawSkills();
        parts.push(field('Role', h('input.input', { value: n.role, onchange: (e) => { n.role = e.target.value.slice(0, 120); queueSave(true); draw(); } })),
          field('Instructions', h('textarea.input', { rows: 7, value: n.instructions, onchange: (e) => { n.instructions = e.target.value; queueSave(true); } })),
          field('Skills (expert guidance)', skillBox),
          field('Ability', select(CAPS.map((c) => ({ value: c, label: c })), n.cap, (v) => { n.cap = v; queueSave(true); draw(); }, 'Ability')),
          field('Model', select([{ value: 'local', label: 'Local model chosen by speed' }, ...(agents.length ? [{ value: 'online', label: 'Online (first configured provider)' }, ...agents] : [])], agents.length || n.model === 'local' ? n.model : 'local', (v) => { n.model = v; queueSave(true); draw(); }, 'Model')),
          h('label.toggle', h('input', { type: 'checkbox', checked: n.each, onchange: (e) => { n.each = e.target.checked; queueSave(true); draw(); } }), h('span.toggle-text', h('span', 'Repeat for each item'), h('small', 'Runs once per item of a list from the previous step (up to 12).'))),
          h('label.toggle', h('input', { type: 'checkbox', checked: n.tools || ['sleep', 'unrestricted'].includes(cur.access), disabled: (cur.access || 'none') === 'none' || ['sleep', 'unrestricted'].includes(cur.access), onchange: (e) => { n.tools = e.target.checked; queueSave(true); draw(); } }), h('span.toggle-text', h('span', 'Uses the computer'), h('small', (cur.access || 'none') === 'none' ? 'Give the workflow computer access first (Access button above).' : 'Can read/write files and run commands within the workflow\'s access.'))));
      } else if (n.type === 'decision') {
        parts.push(field('Question (answered yes or no about its input)', h('textarea.input', { rows: 3, value: n.question, onchange: (e) => { n.question = e.target.value.slice(0, 300); queueSave(true); draw(); } })),
          field('Maximum rounds when a branch loops back', h('input.input', { type: 'number', min: 0, max: 8, value: n.maxLoops ?? 3, onchange: (e) => { n.maxLoops = Math.max(0, Math.min(8, parseInt(e.target.value, 10) || 0)); queueSave(true); } })),
          h('p.muted.small', 'Drag from this step\'s right dot to another step and choose yes or no. A branch to an earlier step makes a loop (for example: bugs found → debugger → tester again).'));
      } else if (n.type === 'search') parts.push(field('Search query', h('textarea.input', { rows: 3, value: n.instructions, placeholder: 'Leave empty to search for the prompt', onchange: (e) => { n.instructions = e.target.value; queueSave(true); } })));
      else if (n.type === 'fetch') parts.push(h('p.muted.small', 'Opens up to 3 links found in the previous step and reads their text.'));
      else if (n.type === 'merge') parts.push(h('p.muted.small', 'Combines the results of every step connected to it.'));
      if ((n.lessons || []).length) parts.push(h('h4', 'Error fixer lessons'), h('p.muted.small', 'Saved by the error-fixing agent after this step failed; later runs follow them.'), h('ul', n.lessons.map((l) => h('li.small', l))), btn('Clear lessons', () => { n.lessons = []; queueSave(true); draw(); }, { small: true }));
      parts.push(h('div.row', btn('Delete step', deleteSelected, { danger: true, small: true }), btn('Duplicate', () => duplicate(n), { small: true })));
    }
    if (s && s.state !== 'waiting') parts.push(h('h4', s.state === 'error' ? 'Error' : s.state === 'running' ? 'Working…' : s.state === 'skipped' ? 'Skipped (its branch was not taken)' : 'Result' + (s.model ? ' · ' + s.model : '') + (s.ms != null ? ' · ' + (s.ms / 1000).toFixed(1) + ' s' : '') + (s.round > 1 ? ' · round ' + s.round : '')),
      s.state === 'running' && s.progress ? h('p.muted.small', s.progress) : null,
      s.choice ? h('p', h('strong', 'Answer: ' + s.choice), s.note ? ' (' + s.note + ')' : '') : null, s.error ? h('p.badge.bad', s.error) : s.warning ? h('p.badge.warn', 'Skipped after an error: ' + s.warning) : s.result ? markdown(s.result) : null);
    side.replaceChildren(...parts.filter(Boolean));
  }
  function drawStatus() {
    const st = cur && state[cur.id];
    status.textContent = (cur && cur.access === 'sleep' ? 'Sleep mode: agents act without asking · ' : cur && cur.access === 'unrestricted' ? 'Restrictionless: no limits · ' : '') + (st && st.busy ? (st.phase || 'Working…') : st && st.error ? st.error : st && st.done ? st.done : cur && cur.nodes.length ? `${cur.nodes.length} steps · ${cur.edges.length} connections${cur.edges.some((e) => e.loop) ? ' · with fix loops' : ''} · ${cur.online ? 'online allowed' : 'offline'}` : '');
    createBtn.disabled = runBtn.disabled = !!(st && st.busy);
    stopBtn.hidden = !(st && st.busy);
    runBtn.disabled = runBtn.disabled || !(cur && cur.nodes.length);
  }

  // ---------- create (setup -> requirements -> downloads -> planner) ----------
  async function createFlow() {
    if (!cur) return;
    cur.prompt = prompt.value.trim();
    if (!cur.prompt) { prompt.focus(); return toast('Describe the task first', 'error'); }
    if (cur.nodes.length && !(await confirmBox('Replace workflow', 'Design a new workflow for this prompt? The current steps are replaced.', 'Create'))) return;
    const setup = await setupDialog(true);
    if (!setup) return;
    await api['flows:save']({ id: cur.id, prompt: cur.prompt, online: cur.online, speed: cur.speed });
    const st = state[cur.id] = { nodes: {}, busy: true, phase: 'Checking which models this task needs…' };
    drawStatus(); drawTabs();
    const id = cur.id;
    try {
      const [chk, engine, hw] = await Promise.all([api['flows:check'](cur.prompt), api['engine:status'](), api['hw:get']()]);
      const needEngine = !engine.installed.length && hw && hw.autoBackend;
      const items = [...(needEngine ? [{ kind: 'engine', id: hw.autoBackend, name: 'Inference engine (' + hw.autoBackend + ')', size: engine.sizes[hw.autoBackend] || 0, caps: ['runs the models'] }] : []), ...chk.missing.map((m) => ({ kind: 'model', ...m })),
        ...(chk.skills < 12 ? [{ kind: 'skills', id: 'skills', name: 'Expert skills for agents (top 25)', size: 100000, caps: ['debugging, testing, coding, writing, research'] }] : [])];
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
            try { if (m.kind === 'engine') await api['engine:install'](m.id); else if (m.kind === 'skills') { await api['skills:installLibrary']({ count: 25 }); skillsCache = null; } else await api['models:install'](m.id); } finally { off(); }
          }
          window.dispatchEvent(new Event('ollm-models'));
        }
      }
      st.phase = 'Planner is thinking…'; drawStatus();
      const f = await api['flows:plan'](id);
      st.busy = false; st.done = `Workflow ready: ${f.nodes.length} steps${f.edges.some((e) => e.loop) ? ' with fix loops' : ''}${f.usedFallback ? ' (the model\'s design was unusable, so a standard team was used; edit it as you like)' : ''}. Click Run.`;
      if (cur && cur.id === id) { cur = await api['flows:get'](id); cur.analysis = f.analysis; selected = null; draw(); fit(); drawSide(); drawChips(); }
    } catch (e) { st.busy = false; st.error = 'Could not create the workflow: ' + cleanErr(e); toast(st.error, 'error'); }
    finally { if (state[id]) state[id].busy = false; if (cur && cur.id === id) drawStatus(); drawTabs(); }
  }

  async function runFlow() {
    if (!cur || !cur.nodes.length) return;
    cur.prompt = prompt.value.trim();
    if (!cur.prompt) return toast('Write a prompt first', 'error');
    await api['flows:save']({ id: cur.id, prompt: cur.prompt, online: cur.online, speed: cur.speed });
    const id = cur.id;
    const st = state[id] = { nodes: {}, busy: true, phase: 'Running…', analysis: (state[id] || {}).analysis };
    selected = null; draw(); drawStatus(); drawTabs(); drawSide();
    const t0 = Date.now();
    const timer = setInterval(() => { if (!st.busy) return clearInterval(timer); const run = Object.values(st.nodes).filter((x) => x.state === 'running').map((x) => (cur.nodes.find((n) => n.id === x.node) || {}).label).filter(Boolean); st.phase = `Running ${Math.round((Date.now() - t0) / 1000)} s${run.length ? ' · ' + run.join(', ') : ''}`; if (cur && cur.id === id) drawStatus(); }, 1000);
    try {
      const response = await api['flows:run'](id, cur.prompt);
      if (response?.result) st.nodes.answer = { ...st.nodes.answer, node: 'answer', state: 'done', result: response.result, error: null };
      st.done = `Done in ${Math.round((Date.now() - t0) / 1000)} s. The answer is on the right.`;
      if (cur && cur.id === id) { selected = null; drawSide(); }
    } catch (e) { st.error = cleanErr(e); toast(st.error, 'error'); }
    finally { st.busy = false; clearInterval(timer); if (cur && cur.id === id) drawStatus(); drawTabs(); }
  }

  window.addEventListener('ollm-models', () => { skillsCache = null; });
  init();
  return { el, onShow: () => { refreshOnline(); drawChips(); setTimeout(fit, 50); }, dispose: () => offEv() };
}
