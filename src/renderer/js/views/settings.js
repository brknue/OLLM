// Settings: appearance, privacy and network, agent permissions, online providers and spending,
// personas and prompts, shortcuts, startup and updates, about.
import { api, h, btn, toast, guard, toggle, select, promptText, modal, openLink, fmtBytes, serial } from '../ui.js';
import { shortcuts, SHORTCUT_LABELS, comboOf } from '../app.js';
import { checkForUpdates } from '../updates.js';

export function create(tab, app) {
  const el = h('section.page');
  const inner = h('div.page-inner');
  el.append(inner);
  const set = async (patch, msg) => { const r = await guard(() => api['settings:set'](patch), msg); window.dispatchEvent(new Event('ollm-settings')); return r; };

  const render = serial(renderNow);
  async function renderNow() {
    const [s, presets, keys, usage, info] = await Promise.all([api['settings:get'](), api['providers:presets'](), api['providers:keys'](), api['usage:report'](), api['app:info']()]);
    inner.replaceChildren(h('h2', 'Settings'));

    inner.append(section('Appearance',
      h('div.row', h('span', 'Theme'), select([{ value: 'system', label: 'Same as Windows' }, { value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }], s.theme, (v) => set({ theme: v }), 'Theme'))));

    inner.append(section('Privacy and network',
      toggle('Offline mode', s.offline, (v) => set({ offline: v }, v ? 'Offline: nothing will leave this computer' : 'Online features enabled'), 'Blocks online models, web search, page reading and update checks. Local models keep working.'),
      toggle('Let Auto use online models when no local model fits', s.allowAutoCloud, (v) => set({ allowAutoCloud: v }), 'Off by default: online models are only used when you pick one in the chat.'),
      h('div.row', h('span', 'Web search'), select([{ value: 'duckduckgo', label: 'Automatic · web, news and reference sources (no key)' }, { value: 'wikipedia', label: 'Wikipedia only' }, { value: 'searxng', label: 'SearXNG (your instance)' }, { value: 'brave', label: 'Brave Search API (your key)' }], s.searchProvider, (v) => set({ searchProvider: v }).then(render), 'Search provider')),
      s.searchProvider === 'duckduckgo' ? h('p.muted.small', 'Uses DuckDuckGo, Mwmbl and Wikipedia, plus GDELT for news and specialized sources such as arXiv, Stack Overflow and GitHub. Choose a single provider above to limit where searches go.') : null,
      s.searchProvider === 'searxng' ? h('label.field', h('span', 'SearXNG address'), h('input.input', { value: s.searxngUrl, placeholder: 'https://searx.example.org', onchange: (e) => set({ searxngUrl: e.target.value.trim() }) })) : null,
      s.searchProvider === 'brave' ? keyRow('brave', 'Brave Search API key', keys, 'https://api-dashboard.search.brave.com/app/keys') : null,
      h('h3', { style: { marginTop: '14px' } }, 'Browser tabs (protection from CrbHub)'),
      toggle('Block trackers and ads', s.browserBlockTrackers, (v) => set({ browserBlockTrackers: v })),
      toggle('HTTPS only', s.browserHttpsOnly, (v) => set({ browserHttpsOnly: v }), 'Upgrades plain http links to https.'),
      toggle('Strip third-party cookies', s.browserBlockThirdPartyCookies, (v) => set({ browserBlockThirdPartyCookies: v }), 'Also trims cross-site referrers and sends Do-Not-Track and Global Privacy Control.'),
      toggle('Hide cookie banners', s.browserHideBanners, (v) => set({ browserHideBanners: v }), 'Hidden with CSS only; nothing is accepted for you.'),
      h('p.muted.small', 'Panic (top right, Ctrl+Shift+P) stops all AI, turns off the microphone, forgets Incognito chats and wipes browser-tab data.')));

    const modeNotes = { read: 'The agent can read files in your workspaces and search the web. It cannot change anything.', ask: 'Reading is allowed; every change, command and web request asks you first.', workspace: 'The agent may read and change files inside your workspace folders. Commands ask first.', full: 'The agent may act anywhere on this computer. Destructive commands and writes outside workspaces still ask.', custom: 'Choose for each kind of action.' };
    const perm = section('Agent permissions',
      h('div.row', h('span', 'Mode'), select(Object.entries(s.modes).map(([value, label]) => ({ value, label })).concat([{ value: 'custom', label: 'Custom' }]), s.permissionMode, async (v) => { await set({ permissionMode: v }); render(); }, 'Permission mode')),
      h('p.muted.small', modeNotes[s.permissionMode]),
      h('p.muted.small', 'In every mode: once a web page or file has been read in a run, actions ask first (protection against instructions hidden in content). Every file change can be undone, and Stop all ends everything.'));
    if (s.permissionMode === 'custom') {
      const cp = { fs_read: 'ask', fs_write: 'ask', command: 'ask', web: 'ask', memory: 'ask', outside: 'deny', ...s.customPermissions };
      const labels = { fs_read: 'Read files', fs_write: 'Change files', command: 'Run commands', web: 'Use the internet', memory: 'Save memory', outside: 'Outside workspace folders' };
      for (const k of Object.keys(labels)) perm.append(h('div.row', h('span', { style: { width: '200px' } }, labels[k]), select((k === 'outside' ? ['allow', 'deny'] : ['allow', 'ask', 'deny']).map((v) => ({ value: v, label: v })), cp[k], (v) => { cp[k] = v; set({ customPermissions: cp }); }, labels[k])));
    }
    const roots = await api['ws:roots']();
    perm.append(h('h3', { style: { marginTop: '14px' } }, 'Workspace folders'), h('p.muted.small', 'The agent and the code editor can only work inside these folders (unless full access is on).'),
      ...roots.map((r) => h('div.list-item', h('div.list-main', r), btn('Remove', async () => { await api['ws:remove'](r); render(); }, { small: true }))),
      btn('Add folder', async () => { if (await guard(() => api['ws:add']())) render(); }, { small: true }),
      h('label.field', h('span', 'Maximum agent steps per request'), h('input.input', { type: 'number', min: 1, max: 200, value: s.maxAgentSteps, style: { width: '120px' }, onchange: (e) => set({ maxAgentSteps: parseInt(e.target.value, 10) }) })));
    inner.append(perm);

    const prov = section('Online providers (optional)', h('p.muted.small', 'Use your own API keys. Keys are encrypted with Windows data protection and never shown again. Messages go to a provider only when you pick one of its models.' + (s.keysAvailable ? '' : ' Secure key storage is not available on this system, so keys cannot be saved.')));
    for (const [id, p] of Object.entries(presets)) {
      const conf = s.providers[id] || {};
      const row = h('div.list-item', { style: { flexWrap: 'wrap' } }, h('div.list-main', h('strong', p.name), ' ', keys[id] ? h('span.badge.ok', 'key ••••' + keys[id].hint) : h('span.badge', id === 'custom' ? 'key optional' : 'no key'), ' ', conf.enabled ? h('span.badge.ok', 'in model menu') : null,
        h('div.muted.small', (conf.models || []).length ? 'Models: ' + conf.models.join(', ') : 'No models chosen')),
      btn(keys[id] ? 'Replace key' : 'Add key', async () => { const k = await promptText(p.name + ' API key', 'Paste the key'); if (k) { await guard(() => api['providers:setKey'](id, k), 'Key saved securely'); render(); } }, { small: true }),
      p.keyUrl ? btn('Get a key', () => openLink(p.keyUrl), { small: true }) : null,
      btn('Models', () => chooseModels(id, p, conf), { small: true }),
      keys[id] ? btn('Remove key', async () => { await guard(() => api['providers:removeKey'](id)); render(); }, { small: true }) : null);
      prov.append(row);
      if (id === 'custom') prov.append(h('label.field', h('span', 'Custom server address (OpenAI-compatible, https, or http on this computer)'), h('input.input', { value: conf.base || '', placeholder: 'https://example.com/v1 or http://127.0.0.1:8000/v1', onchange: (e) => set({ providers: { ...s.providers, custom: { ...conf, base: e.target.value.trim() } } }) })));
    }
    inner.append(prov);

    const spend = section('Spending',
      h('label.field', h('span', 'Monthly limit for online models in US$ (0 = no limit)'), h('input.input', { type: 'number', min: 0, step: '0.5', value: s.spendLimit, style: { width: '140px' }, onchange: (e) => set({ spendLimit: Number(e.target.value) || 0 }) })),
      h('p.muted.small', `This month: $${usage.total.toFixed(4)}. OpenRouter reports exact costs; for other providers, enter prices per million tokens so OLLM can estimate.`),
      btn('Set a model price', async () => {
        const prov = h('select.input', {}, Object.keys(presets).map((k) => h('option', { value: k }, presets[k].name)));
        const model = h('input.input', { placeholder: 'model id, e.g. gpt-5-mini' }), inp = h('input.input', { type: 'number', step: '0.01', placeholder: 'input $ / 1M tokens' }), out = h('input.input', { type: 'number', step: '0.01', placeholder: 'output $ / 1M tokens' });
        if (await modal('Model price', h('div', prov, model, inp, out), [{ label: 'Cancel', value: null }, { label: 'Save', value: true, primary: true }])) { await guard(() => api['usage:setPrice'](prov.value, model.value.trim(), Number(inp.value), Number(out.value)), 'Price saved'); render(); }
      }, { small: true }),
      ...Object.entries(usage.prices).map(([k, v]) => h('div.muted.small', `${k}: $${v.input} in / $${v.output} out per million tokens`)));
    inner.append(spend);

    const pers = section('Personas and prompts',
      h('p.muted.small', 'Personas are system prompts you can pick in a chat. Prompts are reusable texts.'),
      ...(s.personas || []).map((p, i) => h('div.list-item', h('div.list-main', h('strong', p.name), h('div.muted.small', p.prompt.slice(0, 160))), btn('Delete', () => { const list = s.personas.slice(); list.splice(i, 1); set({ personas: list }).then(render); }, { small: true }))),
      btn('Add persona', async () => { const name = await promptText('New persona', 'Name'); if (!name) return; const prompt = await promptText('Persona: ' + name, 'System prompt (how it should behave)', '', true); if (prompt) { await set({ personas: [...(s.personas || []), { name, prompt }] }); render(); } }, { small: true }),
      h('hr'),
      ...(s.prompts || []).map((p, i) => h('div.list-item', h('div.list-main', h('strong', p.title), h('div.muted.small', p.text.slice(0, 160))), btn('Use', () => app.open('chat').view.setPrompt(p.text), { small: true }), btn('Delete', () => { const list = s.prompts.slice(); list.splice(i, 1); set({ prompts: list }).then(render); }, { small: true }))),
      btn('Add prompt', async () => { const title = await promptText('New prompt', 'Title'); if (!title) return; const text = await promptText('Prompt: ' + title, 'Text', '', true); if (text) { await set({ prompts: [...(s.prompts || []), { title, text }] }); render(); } }, { small: true }));
    inner.append(pers);

    const keysSec = section('Keyboard shortcuts', h('p.muted.small', 'Click a shortcut, then press the new key combination.'));
    const sc = shortcuts();
    for (const [action, label] of Object.entries(SHORTCUT_LABELS)) {
      const b = h('button.btn.small', { type: 'button', onclick: () => { b.textContent = 'Press keys…'; const onKey = (e) => { e.preventDefault(); e.stopPropagation(); if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return; window.removeEventListener('keydown', onKey, true); const combo = e.key === 'Escape' ? sc[action] : comboOf(e); set({ shortcuts: { ...(s.shortcuts || {}), [action]: combo } }).then(render); }; window.addEventListener('keydown', onKey, true); } }, sc[action]);
      keysSec.append(h('div.row', h('span', { style: { width: '200px' } }, label), b));
    }
    keysSec.append(btn('Reset to defaults', () => set({ shortcuts: {} }).then(render), { small: true }));
    inner.append(keysSec);

    const sp = await api['speech:status']();
    const kokoro = sp.components.find((c) => c.id === 'kokoro');
    inner.append(section('Voice',
      h('p.muted.small', kokoro && kokoro.installed ? 'Answers are read aloud with Kokoro, on this computer.' : 'Install "Kokoro voices" in Models > Voice and images for natural local voices; until then the Windows voices are used.'),
      h('div.row', h('span', 'Voice number (0–102)'), h('input.input', { type: 'number', min: 0, max: 102, value: s.ttsVoice, style: { width: '90px' }, onchange: (e) => set({ ttsVoice: parseInt(e.target.value, 10) || 0 }) }),
        h('span', 'Speed'), h('input.input', { type: 'number', min: 0.5, max: 2, step: 0.1, value: s.ttsSpeed, style: { width: '90px' }, onchange: (e) => set({ ttsSpeed: Number(e.target.value) || 1 }) }),
        btn('Test voice', async () => { const w = await guard(() => api['speech:speak']('Hello. This is how I sound.')); if (w) { const { playWav } = await import('../voice.js'); playWav(w); } }, { small: true, disabled: !(kokoro && kokoro.installed) })),
      toggle('Wake word', s.wakeWordEnabled, (v) => set({ wakeWordEnabled: v }, v ? 'Wake word on: it listens only while voice conversation is active in a chat' : 'Wake word off'), 'Off by default. When on, voice conversation waits for the wake phrase before each request. Detection runs on this computer; audio is never saved or sent.'),
      h('label.field', h('span', 'Wake phrase (English words)'), h('input.input', { value: s.wakePhrase, onchange: (e) => set({ wakePhrase: e.target.value.trim() }) }))));

    const la = await api['localapi:status']();
    const keyBox = h('code', { style: { userSelect: 'all', wordBreak: 'break-all' } }, la.key);
    const portIn = h('input.input', { type: 'number', min: 1024, max: 65535, value: la.port, style: { width: '120px' } });
    inner.append(section('Local API',
      h('p.muted.small', 'Lets other programs on this computer use OLLM\'s models through an OpenAI-compatible API (for example code editors and scripts). It listens on 127.0.0.1 only and every request needs the key. Web pages cannot use it.'),
      toggle('Run the local API', la.enabled, async (v) => { const r = await guard(() => api['localapi:set'](v, Number(portIn.value))); if (r) toast(r.running ? 'Local API running at ' + r.url : 'Local API stopped'); render(); }),
      h('div.row', h('span', 'Port'), portIn, la.running ? h('span.badge.ok', la.url) : h('span.badge', 'stopped')),
      h('div.row', h('span', 'Key'), keyBox, btn('Copy', () => { navigator.clipboard.writeText(la.key); toast('Key copied'); }, { small: true }), btn('New key', async () => { if (await guard(() => api['localapi:regenerate']())) render(); }, { small: true })),
      h('pre.preview', `curl ${la.url || 'http://127.0.0.1:' + la.port + '/v1'}/chat/completions -H "Authorization: Bearer <key>" -H "Content-Type: application/json" -d '{"model":"auto","messages":[{"role":"user","content":"Hello"}]}'`)));

    inner.append(section('Startup and updates',
      toggle('Start OLLM when Windows starts', s.launchAtStartup, (v) => set({ launchAtStartup: v }), info.packaged ? null : 'Only in the installed app.'),
      toggle('Check for updates when OLLM starts', s.checkUpdatesOnStart, (v) => set({ checkUpdatesOnStart: v }), 'Asks GitHub for the newest release. Nothing is downloaded without asking.'),
      btn('Check for updates now', () => checkForUpdates(), { small: true }),
      toggle('Show setup again on next start', !s.firstRunDone, (v) => set({ firstRunDone: !v }))));

    inner.append(section('Clear OLLM',
      h('p.muted.small', 'Reset OLLM to how it was when you first opened it: chats, workflows, memories, knowledge bases, skills, keys and settings are deleted and setup starts again. You can choose to keep downloaded models and AI tools. Files in your own folders are kept. Asks twice.'),
      btn('Clear OLLM', async () => { const ok = await guard(() => api['privacy:reset']()); if (ok) toast('Clearing OLLM and restarting'); }, { small: true, danger: true })));

    inner.append(section('About',
      h('p', `OLLM ${info.version} · Electron ${info.electron} · ${info.platform}-${info.arch}`),
      h('p.muted.small', 'Open source under the Apache License 2.0. No telemetry, no accounts, no ads. Data folder: ' + info.dataDir),
      h('div.row', btn('GitHub profile', () => openLink(info.links.github), { small: true, icon: 'github' }), btn('Source code', () => openLink(info.links.ollmRepo), { small: true }), btn('Releases', () => openLink(info.links.releases), { small: true }),
        btn('Documentation', () => openLink(info.links.docs), { small: true }), btn('Changelog', () => openLink(info.links.changelog), { small: true }), btn('Report an issue', () => openLink(info.links.issues), { small: true }),
        btn('Open data folder', () => api['app:reveal']('data'), { small: true }))));
  }

  function keyRow(id, label, keys, url) {
    return h('div.row', h('span', label), keys[id] ? h('span.badge.ok', '••••' + keys[id].hint) : h('span.badge', 'not set'),
      btn(keys[id] ? 'Replace' : 'Add', async () => { const k = await promptText(label, 'Paste the key'); if (k) { await guard(() => api['providers:setKey'](id, k), 'Key saved securely'); render(); } }, { small: true }),
      btn('Get a key', () => openLink(url), { small: true }));
  }

  async function chooseModels(id, p, conf) {
    const s = await api['settings:get']();
    const ta = h('textarea.input', { rows: 4, value: (conf.models || []).join('\n'), placeholder: 'One model id per line' });
    const note = h('p.muted.small', '');
    const enabled = h('input', { type: 'checkbox', checked: conf.enabled !== false });
    const body = h('div', h('p.muted.small', 'Model ids exactly as the provider names them. "Fetch list" asks the provider (needs the key).'), ta, note,
      h('label.toggle', enabled, h('span', 'Show these models in the chat model menu')),
      h('div.row', btn('Fetch list', async () => { const list = await guard(() => api['providers:models'](id)); if (list) { note.textContent = 'Available: ' + list.slice(0, 80).join(', ') + (list.length > 80 ? ' …' : ''); } }, { small: true }),
        btn('Test first model', async () => { const m = ta.value.split('\n').map((x) => x.trim()).filter(Boolean)[0]; if (!m) return toast('Add a model id first', 'error'); const r = await guard(() => api['providers:test'](id, m)); if (r) note.textContent = `Works: replied "${r.reply}" in ${r.ms} ms`; }, { small: true })));
    if (await modal(p.name + ' models', body, [{ label: 'Cancel', value: null }, { label: 'Save', value: true, primary: true }])) {
      const models = ta.value.split('\n').map((x) => x.trim()).filter(Boolean);
      await set({ providers: { ...s.providers, [id]: { ...conf, models, enabled: enabled.checked && models.length > 0 } } }, 'Saved');
      render();
    }
  }

  render();
  return { el, onShow: render };
}

function section(title, ...kids) { return h('div.card', h('h3', title), ...kids); }
export { fmtBytes };
