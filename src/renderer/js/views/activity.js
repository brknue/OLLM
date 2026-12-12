// Activity: loaded models (resource monitor), downloads manager, online usage and costs, and the
// security-relevant activity log (every agent action, command, file write, web request and key change).
import { api, h, btn, fmtBytes, serial } from '../ui.js';
import { stat } from './models.js';

export function create(tab, app) {
  const el = h('section.page');
  const inner = h('div.page-inner');
  el.append(inner);
  const logBox = h('div.log');
  const filter = h('select.input', { 'aria-label': 'Filter', onchange: () => renderLog() }, ['all', 'agent', 'command', 'file', 'web', 'cloud', 'security', 'engine', 'models', 'error'].map((k) => h('option', { value: k }, k)));
  let entries = [];
  const offLog = api.on('log:entry', (e) => { entries.push(e); if (entries.length > 1000) entries.shift(); if (el.isConnected) renderLog(); });
  const offDl = api.on('downloads:update', () => { if (el.isConnected) renderDownloads(); });
  const dlBox = h('div');

  function renderLog() {
    const k = filter.value;
    logBox.replaceChildren(...entries.filter((e) => k === 'all' || e.kind === k).slice(-400).reverse().map((e) => h('div', h('span.t', new Date(e.t).toLocaleTimeString()), h('span.k', e.kind), h('span', e.detail))));
  }
  async function renderDownloads() {
    const list = await api['downloads:list']();
    dlBox.replaceChildren(...(list.length ? list.map((d) => h('div.list-item', h('div.list-main', h('strong', d.label), h('div.muted', `${d.state} · ${fmtBytes(d.received)} of ${fmtBytes(d.size)}${d.error ? ' · ' + d.error : ''}`), h('div.progress', h('div', { style: { width: (d.size ? (d.received / d.size) * 100 : 0) + '%' } }))),
      d.state === 'running' ? btn('Pause', () => api['downloads:pause'](d.id), { small: true }) : null,
      ['paused', 'error'].includes(d.state) ? btn('Resume', () => api['downloads:resume'](d.id), { small: true }) : null,
      ['running', 'paused', 'error', 'queued'].includes(d.state) ? btn('Cancel', () => api['downloads:cancel'](d.id), { small: true }) : null)) : [h('p.empty-note', 'No downloads in this session.')]));
  }

  const render = serial(renderNow);
  async function renderNow() {
    const [engine, usage] = await Promise.all([api['engine:status'](), api['usage:report']()]);
    entries = await api['log:recent'](500);
    inner.replaceChildren(h('h2', 'Activity'));
    inner.append(h('div.card', h('div.card-head', h('h3', 'Loaded models'), btn('Unload all', async () => { await api['engine:stop'](); render(); }, { small: true })),
      engine.running.length ? h('div.stats', engine.running.map((r) => stat(r.model, `${r.role} · ${r.backend} · ${r.state} · idle ${Math.round((Date.now() - r.lastUsed) / 60000)} min · pid ${r.pid}`))) : h('p.empty-note', 'No model is loaded. Models load on demand and unload when idle.')));
    inner.append(h('div.card', h('div.card-head', h('h3', 'Downloads'), btn('Clear finished', async () => { await api['downloads:clear'](); renderDownloads(); }, { small: true })), dlBox));
    const rows = Object.entries(usage.entries);
    inner.append(h('div.card', h('div.card-head', h('h3', 'Online usage this month (' + usage.month + ')'), h('strong', '$' + usage.total.toFixed(4))),
      rows.length ? rows.map(([k, e]) => h('div.list-item', h('div.list-main', h('strong', k), h('div.muted', `${e.requests} requests · ${e.input} input / ${e.output} output tokens · $${e.cost.toFixed(4)}${e.costUnknown ? ` · ${e.costUnknown} requests without a price (set prices in Settings)` : ''}`)))) : h('p.empty-note', 'No online requests this month. Everything ran on this computer.')));
    inner.append(h('div.card', h('div.card-head', h('h3', 'Activity log'), filter, btn('Open data folder', () => api['app:reveal']('logs'), { small: true })), h('p.muted.small', 'Secrets are removed before anything is written to the log.'), logBox));
    renderLog(); renderDownloads();
  }

  render();
  return { el, onShow: render, dispose: () => { offLog(); offDl(); } };
}
