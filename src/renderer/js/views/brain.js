// Second brain: the knowledge graph OLLM builds from everything you do (chats and workflow runs).
// Layout follows Graphify's graph view (Apache-2.0, github.com/graphify-labs/graphify): a
// force-directed graph with community colours and a right-hand sidebar with search, node info,
// a communities legend and stats. Drawn with vis-network (Apache-2.0 / MIT).
import { Network, DataSet } from 'vis-network/standalone/esm/vis-network.min.js';
import { api, h, btn, toast, guard, modal, confirmBox, toggle, promptText } from '../ui.js';

// Graphify's community palette (Tableau 10).
const COLORS = ['#4E79A7', '#F28E2B', '#E15759', '#76B7B2', '#59A14F', '#EDC948', '#B07AA1', '#FF9DA7', '#9C755F', '#BAB0AC'];
const colorOf = (c) => COLORS[(c || 0) % COLORS.length];
const esc = (s) => String(s ?? '');
function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; }

export function create(tab, app) {
  const el = h('section.brain');
  const graphEl = h('div.brain-graph');
  const emptyEl = h('div.brain-empty', h('strong', 'Your second brain is empty.'), h('span', 'It grows by itself as you chat and run workflows: every project adds the concepts, tools and facts it involved, linked to what OLLM already knows. Incognito chats are never added.'));
  const search = h('input.brain-search', { type: 'text', placeholder: 'Search nodes...', autocomplete: 'off' });
  const results = h('div.brain-results');
  const info = h('div.brain-info-content', h('span.empty', 'Click a node to inspect it'));
  const legend = h('div.brain-legend');
  const allCb = h('input', { type: 'checkbox', checked: true });
  const hullCb = h('input', { type: 'checkbox', checked: true });
  const stats = h('div.brain-stats');
  const settingsBox = h('div.brain-settings');
  const sidebar = h('div.brain-sidebar',
    h('div.brain-head', h('strong', 'Second brain'), h('span.spacer'), btn('Add note', () => addNote(), { small: true }), btn('Clear', () => clearAll(), { small: true, danger: true })),
    settingsBox,
    h('div.brain-search-wrap', search, results),
    h('div.brain-info', h('h3', 'Node info'), info),
    h('div.brain-legend-wrap', h('h3', 'Communities'), h('div.brain-legend-controls', h('label', allCb, 'Select All'), h('label', hullCb, 'Show hulls')), legend),
    stats);
  el.append(h('div.brain-main', graphEl, emptyEl), sidebar);

  let network = null, nodesDS = null, edgesDS = null, data = null, hidden = new Set(), selected = null, refreshTimer = null;
  const offChange = api.on('brain:changed', () => { clearTimeout(refreshTimer); refreshTimer = setTimeout(() => load(true), 800); });

  async function drawSettings() {
    const s = await api['settings:get']();
    settingsBox.replaceChildren(
      toggle('Learn from my chats and workflows', s.brainLearnChats !== false && s.brainEnabled !== false, (v) => guard(() => api['settings:set']({ brainLearnChats: v }))),
      toggle('Use it when answering', s.brainEnabled !== false, (v) => guard(() => api['settings:set']({ brainEnabled: v }))));
  }

  function toVisNode(n) {
    const c = colorOf(n.community);
    const size = 8 + Math.min(30, Math.sqrt(n.degree || 0) * 5);
    return { id: n.id, label: n.label.length > 28 ? n.label.slice(0, 26) + '…' : n.label, community: n.community, value: n.degree, size,
      color: { background: c, border: n.type === 'project' ? '#ffffff' : hexA(c, 0.9), highlight: { background: c, border: '#ffffff' }, hover: { background: c, border: '#ffffff' } },
      borderWidth: n.type === 'project' ? 2 : 1.5, font: { color: '#ffffff', size: n.type === 'project' ? 13 : 12, strokeWidth: 3, strokeColor: '#0f0f1a' },
      title: `${n.label} (${n.type})${n.description ? '\n' + n.description : ''}`, hidden: hidden.has(n.community) };
  }
  function toVisEdge(e, i, byId) {
    const src = byId.get(e.from);
    const c = colorOf(src ? src.community : 0);
    return { id: e.from + '|' + e.to + '|' + e.rel, from: e.from, to: e.to, title: e.rel, width: Math.min(4, 0.8 + Math.log1p(e.weight)), color: { color: hexA(c, 0.35), highlight: c, hover: c }, arrows: { to: { enabled: true, scaleFactor: 0.5 } }, dashes: e.rel === 'related to' };
  }

  async function load(incremental) {
    data = await api['brain:graph']();
    emptyEl.hidden = data.nodes.length > 0;
    const byId = new Map(data.nodes.map((n) => [n.id, n]));
    if (!network || !incremental) {
      nodesDS = new DataSet(data.nodes.map((n, i) => ({ ...toVisNode(n), x: 30 * Math.sqrt(i) * Math.cos(i * 2.4), y: 30 * Math.sqrt(i) * Math.sin(i * 2.4) })));
      edgesDS = new DataSet(data.edges.map((e, i) => toVisEdge(e, i, byId)));
      if (network) network.destroy();
      // Same physics as Graphify's viewer: ForceAtlas2, then frozen once stable.
      network = new Network(graphEl, { nodes: nodesDS, edges: edgesDS }, {
        physics: { enabled: true, solver: 'forceAtlas2Based', forceAtlas2Based: { gravitationalConstant: -60, centralGravity: 0.005, springLength: 120, springConstant: 0.08, damping: 0.4, avoidOverlap: 0.8 }, stabilization: { iterations: 200, fit: true } },
        interaction: { hover: true, tooltipDelay: 100, hideEdgesOnDrag: true, navigationButtons: false, keyboard: false },
        nodes: { shape: 'dot', borderWidth: 1.5 },
        edges: { smooth: { type: 'continuous', roundness: 0.2 }, selectionWidth: 3 },
      });
      graphEl.__vis = network; // for tests and debugging
      network.once('stabilizationIterationsDone', () => network.setOptions({ physics: { enabled: false } }));
      network.on('click', (p) => { if (p.nodes.length) showNode(p.nodes[0]); else { selected = null; info.replaceChildren(h('span.empty', 'Click a node to inspect it')); } });
      network.on('afterDrawing', drawHulls);
    } else {
      // Keep positions: add new nodes near their neighbours, update the rest, then settle briefly.
      const have = new Set(nodesDS.getIds());
      const add = [], upd = [];
      for (const n of data.nodes) (have.has(n.id) ? upd : add).push(toVisNode(n));
      nodesDS.update(upd);
      if (add.length) nodesDS.add(add);
      nodesDS.remove(nodesDS.getIds().filter((id) => !byId.has(id)));
      edgesDS.clear(); edgesDS.add(data.edges.map((e, i) => toVisEdge(e, i, byId)));
      if (add.length) { network.setOptions({ physics: { enabled: true } }); setTimeout(() => network && network.setOptions({ physics: { enabled: false } }), 2500); }
    }
    drawLegend(); drawStats();
    if (selected && byId.has(selected)) showNode(selected, true);
  }

  // Shaded region around each community (convex hull), like Graphify's hulls.
  function drawHulls(ctx) {
    if (!hullCb.checked || !data) return;
    const groups = new Map();
    const pos = network.getPositions();
    for (const n of data.nodes) { if (hidden.has(n.community) || !pos[n.id]) continue; if (!groups.has(n.community)) groups.set(n.community, []); groups.get(n.community).push(pos[n.id]); }
    for (const [c, pts] of groups) {
      if (pts.length < 3) continue;
      const hull = convexHull(pts);
      const cx = hull.reduce((a, p) => a + p.x, 0) / hull.length, cy = hull.reduce((a, p) => a + p.y, 0) / hull.length;
      ctx.beginPath();
      hull.forEach((p, i) => { const dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy) || 1, x = p.x + (dx / d) * 28, y = p.y + (dy / d) * 28; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.closePath();
      ctx.fillStyle = hexA(colorOf(c), 0.07); ctx.strokeStyle = hexA(colorOf(c), 0.35); ctx.lineWidth = 1.5;
      ctx.fill(); ctx.stroke();
    }
  }
  function convexHull(pts) {
    const p = pts.slice().sort((a, b) => (a.x - b.x) || (a.y - b.y));
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const build = (seq) => { const out = []; for (const q of seq) { while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop(); out.push(q); } out.pop(); return out; };
    const hull = build(p).concat(build(p.slice().reverse()));
    return hull.length >= 3 ? hull : p;
  }

  function drawLegend() {
    legend.replaceChildren(...(data.communities || []).map((c) => h('label.legend-item' + (hidden.has(c.id) ? '.dimmed' : ''), { title: c.name },
      h('input.legend-cb', { type: 'checkbox', checked: !hidden.has(c.id), onchange: (e) => { if (e.target.checked) hidden.delete(c.id); else hidden.add(c.id); applyHidden(); } }),
      h('span.legend-dot', { style: { background: colorOf(c.id) } }), h('span.legend-label', c.name), h('span.legend-count', String(c.size)))));
    allCb.checked = hidden.size === 0;
    allCb.indeterminate = hidden.size > 0 && hidden.size < (data.communities || []).length;
  }
  function applyHidden() {
    nodesDS.update(data.nodes.map((n) => ({ id: n.id, hidden: hidden.has(n.community) })));
    drawLegend(); network.redraw();
  }
  allCb.addEventListener('change', () => { if (allCb.checked) hidden.clear(); else for (const c of data.communities || []) hidden.add(c.id); applyHidden(); });
  hullCb.addEventListener('change', () => network && network.redraw());
  function drawStats() {
    const s = data.stats;
    stats.textContent = `${s.nodes} nodes · ${s.edges} edges · ${(data.communities || []).length} communities · learned from ${s.sources} ${s.sources === 1 ? 'project' : 'projects'} (chats, workflows, notes)${s.queued ? ` · ${s.queued} waiting to be learned` : ''}`;
  }

  async function showNode(id, quiet) {
    selected = id;
    const n = await guard(() => api['brain:node'](id));
    if (!n) return;
    if (!quiet) { network.selectNodes([id]); network.focus(id, { scale: Math.max(network.getScale(), 1), animation: { duration: 400 } }); }
    const comm = (data.communities || []).find((c) => c.id === n.community);
    info.replaceChildren(...[
      h('div.brain-node-title', h('span.legend-dot', { style: { background: colorOf(n.community) } }), h('strong', n.label)),
      h('div.field', 'Type: ' + n.type),
      h('div.field', 'Community: ' + (comm ? comm.name : '')),
      h('div.field', `Connections: ${n.neighbors.length} · seen in ${n.sources.length} project${n.sources.length === 1 ? '' : 's'}`),
      n.description || n.summary ? h('p.brain-desc', esc(n.summary || n.description)) : null,
      n.aliases && n.aliases.length ? h('div.field.muted', 'Also called: ' + n.aliases.join(', ')) : null,
      n.sources.length ? h('div.field.brain-sub', 'Learned from') : null,
      ...n.sources.slice(0, 8).map((s) => h('div.brain-source', { title: s.summary || '' }, h('span', `${s.kind === 'workflow' ? 'Workflow:' : s.kind === 'note' ? 'Note:' : 'Chat:'} ${s.title}`), h('span.muted', ' ' + String(s.at).slice(0, 10)),
        s.kind === 'chat' && s.ref ? h('button.linkbtn', { type: 'button', onclick: () => app.openChat(s.ref) }, ' open') : null)),
      n.neighbors.length ? h('div.field.brain-sub', `Neighbors (${n.neighbors.length})`) : null,
      h('div', ...n.neighbors.slice(0, 40).map((x) => h('button.neighbor-link', { type: 'button', style: { borderLeftColor: colorOf(x.community) }, title: x.rel, onclick: () => showNode(x.id) }, `${x.dir === 'out' ? '→' : '←'} ${x.label}`, h('span.muted', ` (${x.rel})`)))),
      h('div.row', { style: { marginTop: '10px' } }, btn('Forget this', async () => { if (await confirmBox('Forget', `Remove "${n.label}" from your second brain?`, 'Forget', true)) { await api['brain:remove'](n.id); selected = null; info.replaceChildren(h('span.empty', 'Click a node to inspect it')); load(true); } }, { small: true, danger: true }))].filter(Boolean));
  }

  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    if (!q || !data) return results.replaceChildren();
    const hits = data.nodes.filter((n) => n.label.toLowerCase().includes(q)).sort((a, b) => b.degree - a.degree).slice(0, 12);
    results.replaceChildren(...hits.map((n) => h('div.search-item', { onclick: () => { showNode(n.id); results.replaceChildren(); search.value = ''; } }, h('span.legend-dot', { style: { background: colorOf(n.community) } }), ' ' + n.label)));
  });

  async function addNote() {
    const text = await promptText('Add a note', 'Something OLLM should know and connect (a fact, a decision, a preference…)', '', true);
    if (!text || !text.trim()) return;
    if (await guard(() => api['brain:note']('', text.trim()))) toast('Added. It will appear in the graph in a moment.');
  }
  async function clearAll() {
    if (!(await confirmBox('Clear second brain', 'Delete everything your second brain has learned? This cannot be undone.', 'Clear everything', true))) return;
    await api['brain:clear'](); selected = null; info.replaceChildren(h('span.empty', 'Click a node to inspect it')); load();
  }

  drawSettings(); load();
  return { el, onShow: () => { drawSettings(); load(true); if (network) setTimeout(() => network.redraw(), 50); }, dispose: () => { offChange(); if (network) network.destroy(); } };
}
