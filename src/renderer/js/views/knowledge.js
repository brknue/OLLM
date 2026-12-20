// Knowledge & memory: document folders for retrieval (RAG) and everything OLLM remembers about you.
import { api, h, btn, toast, guard, promptText, confirmBox, fmtTime, toggle, serial } from '../ui.js';

export function create(tab, app) {
  const el = h('section.page');
  const inner = h('div.page-inner');
  el.append(inner);
  const progress = new Map();
  const off = api.on('kb:progress', (p) => { progress.set(p.id, p); if (p.result) { toast(`Indexed ${p.result.files} files`); render(); } else { const n = el.querySelector(`[data-kb="${p.id}"]`); if (n) n.textContent = `Indexing ${p.done} / ${p.total} files…`; } });

  const render = serial(renderNow);
  async function renderNow() {
    const [kbs, mem, settings, okb] = await Promise.all([api['kb:list'](), api['memory:list'](), api['settings:get'](), api['okb:status']().catch(() => null)]);
    inner.replaceChildren(h('h2', 'Knowledge & memory'));
    if (okb && okb.available) {
      const gb = (b) => (b / 1e9).toFixed(b < 1e9 ? 1 : 0) + ' GB';
      const okbCard = h('div.card', h('div.card-head', h('h3', 'Offline knowledge')),
        h('p.muted.small', 'Compressed copies of Wikipedia that live on this PC. When Offline mode is on, or the internet is down, web search and research answer from here instead, so every model keeps working with no connection. Packs come from the Kiwix project and are checked with SHA-256 after download.'));
      for (const p of okb.packs) okbCard.append(h('div.list-item', h('div.list-main', h('strong', p.name), h('div.muted.small', `${gb(p.size)} · ${p.note} · ${p.license}`)),
        p.installed ? btn('Remove', async () => { if (await confirmBox('Remove pack', `Delete "${p.name}" (${gb(p.size)}) from this PC?`, 'Remove', true)) { await guard(() => api['okb:remove'](p.id)); render(); } }, { small: true })
          : btn('Download', () => { toast('Downloading ' + p.name + ' (see Downloads)'); guard(() => api['okb:install'](p.id)).then((r) => { if (r) { toast(p.name + ' is ready offline'); render(); } }); }, { small: true, primary: true })));
      if (okb.ready) okbCard.append(h('div.row', btn('Try an offline search', async () => { const q = await promptText('Offline search', 'Search the offline knowledge base', 'Photosynthesis'); if (!q) return; const r = await guard(() => api['okb:search'](q)); if (r) toast(r.length ? r.slice(0, 3).map((x) => x.title).join(' · ') : 'No results'); }, { small: true })));
      inner.append(okbCard);
    }

    const kbCard = h('div.card', h('div.card-head', h('h3', 'Document folders'), btn('Add folders', async () => { const name = await promptText('New knowledge base', 'Name', 'My documents'); if (name !== null) { const id = await guard(() => api['kb:create'](name)); if (id) render(); } }, { small: true, primary: true }),
      btn('Ask my Obsidian vault', async () => { const id = await guard(() => api['kb:obsidian']()); if (id) { toast('Indexing your vault. Then press Ask.'); render(); } }, { small: true }),
      btn('Summarise my week', async () => { toast('Reading this week\'s daily notes…'); const r = await guard(() => api['kb:week']()); if (r) toast(`Summary of ${r.days} daily notes written to ${r.week}`); }, { small: true })),
      h('p.muted.small', 'Text, Markdown, code and HTML files are indexed on this computer. Pick a knowledge base in a chat to answer from it, with citations. Search combines keywords with meaning when an embedding model is installed.'));
    if (!kbs.length) kbCard.append(h('p.empty-note', 'No document folders yet.'));
    for (const k of kbs) kbCard.append(h('div.list-item', h('div.list-main', h('strong', k.name), h('div.muted', `${k.files} files · ${k.chunks} passages · ${k.indexedAt ? 'indexed ' + fmtTime(k.indexedAt) : 'not indexed yet'}`), h('div.muted.small', k.folders.join(', ')), h('div.muted.small', { dataset: { kb: k.id } })),
      btn('Reindex', () => { guard(() => api['kb:index'](k.id)); }, { small: true }),
      btn('Ask', () => app.open('chat', { knowledgeId: k.id }), { small: true }),
      btn('Delete', async () => { if (await confirmBox('Delete knowledge base', `Delete the index for "${k.name}"? Your files are not touched.`, 'Delete', true)) { await guard(() => api['kb:remove'](k.id)); render(); } }, { small: true })));
    inner.append(kbCard);

    const memCard = h('div.card', h('div.card-head', h('h3', 'Memory'),
      btn('Add', async () => { const t = await promptText('Remember', 'What should OLLM remember?', '', true); if (t) { await guard(() => api['memory:add'](t)); render(); } }, { small: true, primary: true }),
      btn('Export', () => guard(() => api['memory:export']()), { small: true }), btn('Import', async () => { const n = await guard(() => api['memory:import']()); if (n !== undefined) { toast(`Imported ${n} memories`); render(); } }, { small: true }),
      btn('Delete all', async () => { if (await guard(() => api['memory:clear']())) render(); }, { small: true, danger: true })),
      toggle('Use memory in chats', settings.memoryEnabled, async (v) => { await guard(() => api['settings:set']({ memoryEnabled: v })); window.dispatchEvent(new Event('ollm-settings')); }, 'Saved facts are added to new requests. Incognito chats never use or add memory.'),
      toggle('Encrypt conversations and memory on disk', settings.encryptAtRest, async (v) => { await guard(() => api['settings:set']({ encryptAtRest: v })); }, settings.keysAvailable ? 'Uses Windows data protection, tied to your Windows account.' : 'Not available on this system.'));
    if (!mem.length) memCard.append(h('p.empty-note', 'Nothing remembered yet. Ask OLLM to remember something, or add it here.'));
    for (const m of mem.slice().reverse()) memCard.append(h('div.list-item', h('div.list-main', h('div', m.text), h('div.muted.small', `${m.source} · ${m.scope} · ${fmtTime(m.updated || m.created)}`)),
      btn('Edit', async () => { const t = await promptText('Edit memory', 'Text', m.text, true); if (t) { await guard(() => api['memory:update'](m.id, t)); render(); } }, { small: true }),
      btn('Delete', async () => { await guard(() => api['memory:remove'](m.id)); render(); }, { small: true })));
    inner.append(memCard);
  }

  render();
  return { el, onShow: render, dispose: off };
}
