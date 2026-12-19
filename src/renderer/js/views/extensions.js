// Extensions: Skills (instruction packs for the agent) and MCP servers (external tools).
import { api, h, btn, toast, guard, modal, select, openLink, toggle, confirmBox, serial } from '../ui.js';

export function create(tab, app) {
  const el = h('section.page');
  const inner = h('div.page-inner');
  el.append(inner);

  const render = serial(renderNow);
  async function renderNow() {
    const [skills, mcp, library] = await Promise.all([api['ext:skills'](), api['ext:mcpList'](), api['skills:library']()]);
    inner.replaceChildren(h('h2', 'Skills and tools'));
    // The 100-skill library shipped with OLLM (installed on request; Quick setup installs the top ones).
    const have = library.filter((x) => x.installed).length;
    const lib = h('div.card', h('div.card-head', h('h3', `Skill library (${have} of ${library.length} installed)`),
      have < library.length ? btn('Install all', async () => { const r = await guard(() => api['skills:installLibrary']({ count: library.length })); if (r) { toast(`Installed ${r.added} skills`); render(); } }, { small: true, primary: true }) : null,
      btn('Browse', () => browseLibrary(library), { small: true })),
      h('p.muted.small', 'Expert guidance for agents: debugging, testing, code review, programming languages, security, data, writing, research, product and more. Workflow agents get the skills that fit their role. From MIT, ISC and Apache-licensed collections, including the official skills of Anthropic, OpenAI, Hugging Face, Google, Cloudflare, Microsoft, Stripe and Sentry; every skill links to its exact source and license.'));
    inner.append(lib);
    const sk = h('div.card', h('div.card-head', h('h3', 'Skills'), btn('Install skill folder', async () => { const r = await guard(() => api['ext:skillInstall']()); if (r) { toast(`Installed ${r.id}` + (r.skipped ? ` (${r.skipped} non-text files skipped)` : '')); render(); } }, { small: true })),
      h('p.muted.small', 'Skills are instructions the agent loads when a task matches (folders with a SKILL.md, the format other agent tools use too). They contain text only and never run code themselves.'));
    for (const s of skills) sk.append(h('div.list-item', h('div.list-main', h('strong', s.name), ' ', h('span.badge', s.source), h('div.muted', s.description)),
      toggle('Enabled', s.enabled, (v) => guard(() => api['ext:skillSet'](s.id, v))),
      s.source === 'installed' ? btn('Remove', async () => { await guard(() => api['ext:skillRemove'](s.id)); render(); }, { small: true }) : null));
    inner.append(sk);

    const mc = h('div.card', h('div.card-head', h('h3', 'MCP servers'), btn('Add server', () => addServer(), { small: true, primary: true })),
      h('p.muted.small', 'Model Context Protocol servers give the agent extra tools. Each runs as its own program with no access to OLLM\'s keys. Only add servers you trust: they run with your user rights. Every tool call asks first unless you change that per server.'));
    if (!mcp.servers.length) mc.append(h('p.empty-note', 'No servers added.'));
    for (const s of mcp.servers) mc.append(h('div.list-item', h('div.list-main', h('strong', s.id), ' ', s.running ? h('span.badge.ok', 'running') : h('span.badge', 'stopped'),
      h('div.muted.small', s.command + ' ' + s.args.join(' ')), s.tools.length ? h('div.muted.small', 'Tools: ' + s.tools.map((t) => t.name).join(', ')) : null),
      select([{ value: 'ask', label: 'Ask each time' }, { value: 'allow', label: 'Allow' }, { value: 'deny', label: 'Block' }], s.permission, (v) => guard(() => api['ext:mcpSet'](s.id, { permission: v })), 'Permission'),
      s.running ? btn('Stop', async () => { await guard(() => api['ext:mcpStop'](s.id)); render(); }, { small: true }) : btn('Start', async (e) => { e.currentTarget.disabled = true; const t = await guard(() => api['ext:mcpStart'](s.id)); if (t) toast(`${s.id}: ${t.length} tools`); render(); }, { small: true }),
      btn('Remove', async () => { if (await confirmBox('Remove server', 'Remove ' + s.id + '?', 'Remove', true)) { await guard(() => api['ext:mcpRemove'](s.id)); render(); } }, { small: true })));
    mc.append(h('h3', { style: { marginTop: '14px' } }, 'Suggested servers'), ...mcp.suggestions.map((sg) => h('div.list-item', h('div.list-main', h('strong', sg.name), ' ', h('span.badge', 'needs ' + sg.needs), h('div.muted.small', sg.note), h('div.muted.small', sg.command + ' ' + sg.args.join(' '))),
      btn('Details', () => openLink(sg.url), { small: true }), btn('Add', () => addServer(sg), { small: true }))));
    inner.append(mc);
  }

  async function addServer(sg = {}) {
    const id = h('input.input', { value: sg.id || '', placeholder: 'short-name' });
    const cmd = h('input.input', { value: sg.command || '', placeholder: 'npx, uvx, or a full path to the program' });
    const args = h('textarea.input', { rows: 3, value: (sg.args || []).join('\n'), placeholder: 'One argument per line' });
    const env = h('textarea.input', { rows: 2, placeholder: 'Optional environment variables, NAME=value per line' });
    if (sg.env && sg.env.length) env.value = sg.env.map((n) => n + '=').join('\n');
    const ok = await modal('Add MCP server', h('div', h('label.field', h('span', 'Name'), id), h('label.field', h('span', 'Command'), cmd), h('label.field', h('span', 'Arguments'), args), h('label.field', h('span', 'Environment'), env),
      sg.args && sg.args.some((a) => /^<.+>$/.test(a)) ? h('p.warn', 'Replace the <…> placeholder with the folder or file this server may use.') : null), [{ label: 'Cancel', value: null }, { label: 'Add', value: true, primary: true }]);
    if (!ok) return;
    const envObj = {};
    for (const line of env.value.split('\n')) { const m = /^\s*([A-Za-z_][\w]*)=(.*)$/.exec(line); if (m) envObj[m[1]] = m[2]; }
    if (await guard(() => api['ext:mcpAdd']({ id: id.value.trim(), command: cmd.value.trim(), args: args.value.split('\n').map((x) => x.trim()).filter(Boolean), env: envObj }), 'Added. Press Start to run it.') !== undefined) render();
  }

  async function browseLibrary(library) {
    const cats = [...new Set(library.map((x) => x.category))];
    await modal('Skill library', (close) => h('div', ...cats.map((c) => h('div', h('h3', c), ...library.filter((x) => x.category === c).map((x) => h('div.list-item', h('div.list-main', h('strong', x.name), ' ', x.installed ? h('span.badge.ok', 'installed') : null, h('div.muted.small', x.description), h('button.linkbtn', { type: 'button', onclick: () => openLink(x.source) }, 'source')),
      x.installed ? null : btn('Install', async (e) => { e.currentTarget.disabled = true; const r = await guard(() => api['skills:installLibrary']({ names: [x.name] })); x.installed = true; const c = r && r.checks && r.checks[x.name]; toast(c ? (c.ok ? 'Installed and tested ' + x.name + ' ✓ (' + c.words + ' words of guidance' + (c.notes.length ? '; ' + c.notes.length + ' linked file(s) not included' : '') + ')' : 'Installed ' + x.name + ', but: ' + c.problems.join('; ')) : 'Installed ' + x.name); render(); }, { small: true })))))), [{ label: 'Close', value: true }]);
  }

  render();
  return { el, onShow: render };
}
