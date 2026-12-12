// Automations: scheduled tasks and a visual workflow builder (steps on a canvas, connected by
// dragging from a step's output dot to another step's input dot).
import { api, h, btn, toast, guard, modal, select, confirmBox, fmtTime, markdown, cleanErr, serial } from '../ui.js';
import { setRunning } from '../app.js';

const TYPE_INFO = {
  input: { label: 'Input', hint: 'The text you start the workflow with ({{input}}). Optional fixed text.' },
  llm: { label: 'AI step', hint: 'A prompt. Use {{step_name}} to insert results of earlier steps.' },
  search: { label: 'Web search', hint: 'Search query; may use {{step_name}}.' },
  fetch: { label: 'Read page', hint: 'Text containing a link to open.' },
  skill: { label: 'Skill', hint: 'Name of an enabled skill; its instructions become this step\'s result.' },
  agent: { label: 'Agent', hint: 'A task for the tool-using agent (asks before acting, per your permission settings).' },
  output: { label: 'Output', hint: 'The final result; usually {{step_name}}.' },
};
const W = 200, HGT = 74;

export function create(tab, app) {
  const el = h('section.page');
  const inner = h('div.page-inner', { style: { maxWidth: '1200px' } });
  el.append(inner);
  let wf = null, selected = null, linkFrom = null;
  const nodeState = {};
  const offEv = api.on('auto:event', (e) => { nodeState[e.node] = e; if (wf) drawCanvas(); });

  const render = serial(renderNow);
  async function renderNow() {
    const [tasks, workflows] = await Promise.all([api['auto:tasks'](), api['auto:workflows']()]);
    inner.replaceChildren(h('h2', 'Automations'));
    inner.append(tasksCard(tasks, workflows), workflowsCard(workflows));
    if (wf) inner.append(editor());
  }

  // ---------- scheduled tasks ----------
  function describe(s) {
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return s.type === 'hourly' ? `every ${s.every} hour(s)` : s.type === 'daily' ? `daily at ${s.time}` : s.type === 'weekly' ? `every ${days[s.day]} at ${s.time}` : `once on ${s.date} at ${s.time}`;
  }
  function tasksCard(tasks, workflows) {
    const card = h('div.card', h('div.card-head', h('h3', 'Scheduled tasks'), btn('New task', () => editTask({}, workflows), { small: true, primary: true })),
      h('p.muted.small', 'Tasks run while OLLM is open (turn on "Start OLLM when Windows starts" in Settings for reliable schedules). Results appear as conversations named "Scheduled: …". Missed runs can catch up when OLLM starts.'));
    if (!tasks.length) card.append(h('p.empty-note', 'No scheduled tasks yet.'));
    for (const t of tasks) {
      const last = (t.history || [])[0];
      card.append(h('div.list-item', h('div.list-main', h('strong', t.name), ' ', t.enabled ? null : h('span.badge', 'paused'),
        h('div.muted', `${describe(t.schedule)} · ${t.kind === 'workflow' ? 'workflow' : t.agent ? 'agent task' : 'prompt'} · next: ${t.nextRun ? fmtTime(t.nextRun) + ' ' + new Date(t.nextRun).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}`),
        last ? h('div.muted.small', `Last run ${fmtTime(last.at)}: ${last.ok ? 'finished' : 'failed (' + last.error + ')'} `, last.convId ? h('button.linkbtn', { type: 'button', onclick: () => app.openChat(last.convId) }, 'show result') : null) : null),
      btn('Run now', async (e) => { e.currentTarget.disabled = true; toast('Running ' + t.name); const r = await guard(() => api['auto:runTask'](t.id)); if (r) { toast(r.ok ? 'Finished' : 'Failed: ' + r.error, r.ok ? '' : 'error'); render(); app.refreshChats(); } }, { small: true }),
      btn('Edit', () => editTask(t, workflows), { small: true }),
      btn('Delete', async () => { if (await confirmBox('Delete task', `Delete "${t.name}"?`, 'Delete', true)) { await guard(() => api['auto:removeTask'](t.id)); render(); } }, { small: true })));
    }
    return card;
  }
  async function editTask(t, workflows) {
    const s = t.schedule || { type: 'daily', time: '08:00', day: 1, every: 1, date: new Date().toISOString().slice(0, 10) };
    const name = h('input.input', { value: t.name || '', placeholder: 'e.g. Morning news digest' });
    const kind = select([{ value: 'prompt', label: 'Ask the AI' }, { value: 'workflow', label: 'Run a workflow' }], t.kind || 'prompt', () => sync(), 'Kind');
    const prompt = h('textarea.input', { rows: 4, value: t.prompt || '', placeholder: 'What should OLLM do? For a workflow: the input text.' });
    const wfSel = select(workflows.map((w) => ({ value: w.id, label: w.name })), t.workflowId || (workflows[0] || {}).id, () => {}, 'Workflow');
    const agent = h('input', { type: 'checkbox', checked: !!t.agent });
    const type = select([{ value: 'daily', label: 'Every day' }, { value: 'weekly', label: 'Every week' }, { value: 'hourly', label: 'Every few hours' }, { value: 'once', label: 'Once' }], s.type, () => sync(), 'When');
    const time = h('input.input', { type: 'time', value: s.time, style: { width: '130px' } });
    const day = select(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => ({ value: String(i), label: d })), String(s.day), () => {}, 'Day');
    const every = h('input.input', { type: 'number', min: 1, max: 24, value: s.every, style: { width: '80px' } });
    const date = h('input.input', { type: 'date', value: s.date || '', style: { width: '160px' } });
    const enabled = h('input', { type: 'checkbox', checked: t.enabled !== false });
    const catchUp = h('input', { type: 'checkbox', checked: t.catchUp !== false });
    const rowWf = h('label.field', h('span', 'Workflow'), wfSel), rowAgent = h('label.toggle', agent, h('span.toggle-text', h('span', 'Use the agent (tools)'), h('small', 'Actions that need approval wait for you in the app.')));
    const rowDay = h('span', ' on ', day), rowEvery = h('span', ' every ', every, ' hours'), rowDate = h('span', ' on ', date), rowTime = h('span', ' at ', time);
    function sync() { rowWf.hidden = kind.value !== 'workflow'; rowAgent.hidden = kind.value === 'workflow'; rowDay.hidden = type.value !== 'weekly'; rowEvery.hidden = type.value !== 'hourly'; rowDate.hidden = type.value !== 'once'; rowTime.hidden = type.value === 'hourly'; }
    sync();
    const ok = await modal(t.id ? 'Edit task' : 'New scheduled task', h('div', h('label.field', h('span', 'Name'), name), h('label.field', h('span', 'What it does'), kind), rowWf, prompt, rowAgent,
      h('div.row', { style: { marginTop: '10px' } }, type, rowDay, rowEvery, rowDate, rowTime), h('label.toggle', enabled, h('span', 'Enabled')), h('label.toggle', catchUp, h('span', 'Catch up a missed run when OLLM starts'))),
    [{ label: 'Cancel', value: null }, { label: 'Save', value: true, primary: true }]);
    if (!ok) return;
    const saved = await guard(() => api['auto:saveTask']({ id: t.id, name: name.value, kind: kind.value, prompt: prompt.value, workflowId: wfSel.value, agent: agent.checked, enabled: enabled.checked, catchUp: catchUp.checked,
      schedule: { type: type.value, time: time.value, day: Number(day.value), every: Number(every.value), date: date.value } }));
    if (saved) { toast('Saved: next run ' + (saved.nextRun ? new Date(saved.nextRun).toLocaleString() : '—')); render(); }
  }

  // ---------- workflows ----------
  function workflowsCard(workflows) {
    const card = h('div.card', h('div.card-head', h('h3', 'Workflows'), btn('New workflow', () => openWf({ name: 'New workflow', nodes: [{ id: 'input', type: 'input', x: 40, y: 80, config: { text: '' } }, { id: 'result', type: 'output', x: 520, y: 80, config: { text: '{{input}}' } }], edges: [{ from: 'input', to: 'result' }] }), { small: true, primary: true }),
      btn('From template', () => fromTemplate(), { small: true })),
      h('p.muted.small', 'Chain AI steps, web searches, skills and agents. Steps that do not depend on each other run in parallel; several AI steps feeding one judge make a multi-agent panel.'));
    if (!workflows.length) card.append(h('p.empty-note', 'No workflows yet. Start from a template.'));
    for (const w of workflows) card.append(h('div.list-item', h('div.list-main', h('strong', w.name), h('div.muted', `${w.nodes.length} steps · updated ${fmtTime(w.updated)}`)),
      btn('Open', () => openWf(JSON.parse(JSON.stringify(w))), { small: true }),
      btn('Delete', async () => { if (await confirmBox('Delete workflow', `Delete "${w.name}"? Scheduled tasks using it are deleted too.`, 'Delete', true)) { await guard(() => api['auto:removeWorkflow'](w.id)); if (wf && wf.id === w.id) wf = null; render(); } }, { small: true })));
    return card;
  }
  async function fromTemplate() {
    const tpl = await api['auto:templates']();
    const pick = await modal('Workflow templates', (close) => h('div', tpl.map((t, i) => h('div.list-item', h('div.list-main', h('strong', t.name), h('div.muted.small', t.nodes.map((n) => n.id).join(' → '))), btn('Use', () => close(i), { small: true })))), [{ label: 'Cancel', value: null }]);
    if (pick !== null && pick !== undefined) openWf(JSON.parse(JSON.stringify(tpl[pick])));
  }
  function openWf(w) { wf = w; selected = null; linkFrom = null; for (const k of Object.keys(nodeState)) delete nodeState[k]; render(); }

  let canvas, svg, panel, runOut;
  function editor() {
    const name = h('input.input', { value: wf.name, style: { maxWidth: '320px' }, oninput: (e) => { wf.name = e.target.value; } });
    const input = h('textarea.input', { rows: 2, placeholder: 'Input for this run ({{input}})' });
    const runBtn = btn('Run', async () => {
      const saved = await save(); if (!saved) return;
      for (const k of Object.keys(nodeState)) delete nodeState[k];
      runBtn.disabled = true; setRunning(tab.id, true); runOut.replaceChildren(h('p.muted', 'Running…'));
      try { const r = await api['auto:runWorkflow'](saved.id, input.value); runOut.replaceChildren(h('h3', 'Result'), markdown(r.result || '(empty)')); }
      catch (e) { runOut.replaceChildren(h('p', { style: { color: 'var(--danger)' } }, cleanErr(e))); }
      finally { runBtn.disabled = false; setRunning(tab.id, false); drawCanvas(); }
    }, { primary: true, small: true });
    canvas = h('div', { style: { position: 'relative', height: '440px', overflow: 'auto', border: '1px solid var(--line)', borderRadius: '10px', background: 'var(--bg2)' } });
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    Object.assign(svg.style, { position: 'absolute', left: 0, top: 0, width: '2000px', height: '1200px', pointerEvents: 'none' });
    panel = h('div.card', { style: { marginTop: '10px' } });
    runOut = h('div');
    const addBar = h('div.row', h('span.muted.small', 'Add step:'), ...Object.entries(TYPE_INFO).filter(([k]) => k !== 'input').map(([type, info]) => btn(info.label, () => addNode(type), { small: true })));
    const card = h('div.card', h('div.card-head', name, h('span.spacer'), btn('Save', async () => { if (await save()) { toast('Saved'); render(); } }, { small: true }), btn('Stop', () => api['auto:stop'](), { small: true, danger: true }), btn('Close', () => { wf = null; render(); }, { small: true })),
      addBar, h('p.muted.small', 'Drag steps by their title. Drag from a step\'s right dot to another step\'s left dot to connect them. Click a connection to remove it.'), canvas, panel, h('div.row', { style: { marginTop: '10px' } }, input, runBtn), runOut);
    drawCanvas(); drawPanel();
    return card;
  }
  async function save() { const r = await guard(() => api['auto:saveWorkflow'](wf)); if (r) { wf.id = r.id; } return r; }
  function addNode(type) {
    let i = 1; while (wf.nodes.some((n) => n.id === type + i)) i++;
    const n = { id: type + i, type, x: 60 + (wf.nodes.length % 5) * 230, y: 220 + Math.floor(wf.nodes.length / 5) * 110, config: { text: type === 'output' ? '' : '' } };
    wf.nodes.push(n); selected = n.id; drawCanvas(); drawPanel();
  }
  function drawCanvas() {
    if (!canvas) return;
    canvas.replaceChildren(svg);
    svg.replaceChildren();
    const pos = (id) => wf.nodes.find((n) => n.id === id);
    for (const e of wf.edges) {
      const a = pos(e.from), b = pos(e.to); if (!a || !b) continue;
      const x1 = a.x + W, y1 = a.y + HGT / 2, x2 = b.x, y2 = b.y + HGT / 2, mid = (x1 + x2) / 2;
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`);
      p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '2'); p.setAttribute('opacity', '0.5');
      p.style.pointerEvents = 'stroke'; p.style.cursor = 'pointer';
      p.addEventListener('click', () => { wf.edges = wf.edges.filter((x) => x !== e); drawCanvas(); });
      svg.append(p);
    }
    for (const n of wf.nodes) {
      const st = nodeState[n.id];
      const border = st ? ({ running: 'var(--warn)', done: 'var(--ok)', error: 'var(--danger)' }[st.state]) : n.id === selected ? 'var(--fg)' : 'var(--line)';
      const box = h('div', { style: { position: 'absolute', left: n.x + 'px', top: n.y + 'px', width: W + 'px', height: HGT + 'px', background: 'var(--bg)', border: '2px solid ' + border, borderRadius: '10px', fontSize: '13px', userSelect: 'none' } },
        h('div', { style: { padding: '6px 10px', cursor: 'move', fontWeight: 650, borderBottom: '1px solid var(--line)' }, onmousedown: (ev) => drag(ev, n) }, n.id, h('span.muted', { style: { fontWeight: 400 } }, ' · ' + TYPE_INFO[n.type].label)),
        h('div.muted', { style: { padding: '4px 10px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', cursor: 'pointer' }, onclick: () => { selected = n.id; drawCanvas(); drawPanel(); } }, st && st.state === 'error' ? st.error : (n.config.text || '(click to edit)')),
        n.type !== 'input' ? h('div', { title: 'Input', style: dot('left'), onmouseup: () => { if (linkFrom && linkFrom !== n.id && !wf.edges.some((x) => x.from === linkFrom && x.to === n.id)) { wf.edges.push({ from: linkFrom, to: n.id }); } linkFrom = null; drawCanvas(); } }) : null,
        n.type !== 'output' ? h('div', { title: 'Drag to connect', style: dot('right'), onmousedown: (ev) => { ev.stopPropagation(); linkFrom = n.id; } }) : null);
      canvas.append(box);
    }
  }
  const dot = (side) => ({ position: 'absolute', [side]: '-8px', top: (HGT / 2 - 7) + 'px', width: '14px', height: '14px', borderRadius: '50%', background: 'var(--fg)', cursor: 'crosshair', border: '2px solid var(--bg)' });
  function drag(ev, n) {
    const sx = ev.clientX, sy = ev.clientY, ox = n.x, oy = n.y;
    const move = (e) => { n.x = Math.max(0, ox + e.clientX - sx); n.y = Math.max(0, oy + e.clientY - sy); drawCanvas(); };
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
    selected = n.id; drawPanel();
  }
  window.addEventListener('mouseup', () => { if (linkFrom) { linkFrom = null; } });
  async function drawPanel() {
    if (!panel) return;
    const n = wf.nodes.find((x) => x.id === selected);
    if (!n) { panel.replaceChildren(h('p.muted', 'Select a step to edit it.')); return; }
    const idIn = h('input.input', { value: n.id, style: { width: '200px' } });
    idIn.addEventListener('change', () => { const v = idIn.value.trim().toLowerCase(); if (!/^[a-z][a-z0-9_]{0,30}$/.test(v) || wf.nodes.some((x) => x.id === v)) { toast('Use a unique name: lowercase letters, digits, _', 'error'); idIn.value = n.id; return; } for (const e of wf.edges) { if (e.from === n.id) e.from = v; if (e.to === n.id) e.to = v; } n.id = v; selected = v; drawCanvas(); });
    const text = h('textarea.input', { rows: 5, value: n.config.text || '', oninput: (e) => { n.config.text = e.target.value; drawCanvas(); } });
    const result = nodeState[n.id] && nodeState[n.id].result;
    panel.replaceChildren(h('div.row', h('strong', TYPE_INFO[n.type].label), idIn, h('span.spacer'), n.type === 'input' && wf.nodes.filter((x) => x.type === 'input').length === 1 ? null : btn('Delete step', () => { wf.nodes = wf.nodes.filter((x) => x !== n); wf.edges = wf.edges.filter((e) => e.from !== n.id && e.to !== n.id); selected = null; drawCanvas(); drawPanel(); }, { small: true, danger: true })),
      h('p.muted.small', TYPE_INFO[n.type].hint), text, result ? h('details.thinking', { open: true }, h('summary', 'Last result'), h('div.thinking-body', result)) : null);
  }

  render();
  return { el, onShow: render, dispose: offEv };
}
