// Models tab: this PC's hardware and performance profile, the inference engine, installed models,
// the catalog (with licenses and hardware fit), imports, discovery, and voice/image components.
import { api, h, btn, toast, guard, fmtBytes, confirmBox, modal, select, openLink, serial } from '../ui.js';
import { LEVELS, plan as quickPlan } from '../../../shared/quicksetup.js';

const LICENSE = { 'apache-2.0': 'Apache 2.0', mit: 'MIT' };

export function create(tab, app) {
  const el = h('section.page');
  const inner = h('div.page-inner');
  el.append(inner);
  const dl = new Map(); // download id -> info
  let renderQueued = false, filterText = '';
  let quick = null; // running Quick setup: { level, items, index, current, failed }

  const offDl = api.on('downloads:update', (info) => { dl.set(info.id, info); updateProgress(info); });
  const offChanged = api.on('models:changed', () => { render(); window.dispatchEvent(new Event('ollm-models')); });
  const offEngine = api.on('engine:status', () => queue());
  function queue() { if (renderQueued) return; renderQueued = true; setTimeout(() => { renderQueued = false; if (el.isConnected) render(); }, 300); }

  function updateProgress(info) {
    for (const bar of el.querySelectorAll(`[data-dl="${CSS.escape(info.id)}"]`)) {
      const pct = info.size ? Math.round((info.received / info.size) * 100) : 0;
      bar.querySelector('.progress > div').style.width = pct + '%';
      bar.querySelector('.dl-text').textContent = `${info.state === 'verifying' ? 'Verifying checksum' : info.state} · ${fmtBytes(info.received)} of ${fmtBytes(info.size)}${info.speed && info.state === 'running' ? ' · ' + fmtBytes(info.speed) + '/s' : ''}${info.error ? ' · ' + info.error : ''}`;
    }
    if (['done', 'error', 'cancelled'].includes(info.state)) queue();
  }
  function dlBar(prefix) {
    const items = [...dl.values()].filter((d) => d.id.startsWith(prefix) && !['done', 'cancelled'].includes(d.state));
    return items.map((d) => h('div', { dataset: { dl: d.id } }, h('div.row', h('span.dl-text.muted.small', d.state), h('span.spacer'),
      d.state === 'running' ? btn('Pause', () => api['downloads:pause'](d.id), { small: true }) : null,
      ['paused', 'error'].includes(d.state) ? btn('Resume', () => api['downloads:resume'](d.id), { small: true }) : null,
      btn('Cancel', () => api['downloads:cancel'](d.id), { small: true })), h('div.progress', h('div', { style: { width: (d.size ? (d.received / d.size) * 100 : 0) + '%' } }))));
  }

  const render = serial(renderNow);
  async function renderNow() {
    const [hw, settings, engine, installed, catalog, mediaSt, stats] = await Promise.all([
      api['hw:get'](), api['settings:get'](), api['engine:status'](), api['models:installed'](), api['models:catalog'](), api['media:status'](), api['models:stats']()]);
    for (const d of await api['downloads:list']()) dl.set(d.id, d);
    inner.replaceChildren(h('h2', 'Models'));

    // Quick setup
    const qs = h('div.card', h('div.card-head', h('h3', 'Quick setup'),
      btn(quick ? 'Setting up…' : 'Quick setup', () => openQuick(hw, settings, engine, installed, catalog, mediaSt), { primary: !installed.length, disabled: !!quick || !hw })),
      h('p.muted.small', 'Downloads the recommended models and expert skills for this computer in one go. Choose a level from Ultra low to Maximum usage; you see every item and the total size before anything downloads.'));
    if (quick) qs.append(h('p', `${quick.level.label}: ${Math.min(quick.index + 1, quick.items.length)} of ${quick.items.length} · ${quick.current || ''}`),
      h('div.progress', h('div', { style: { width: (quick.index / quick.items.length) * 100 + '%' } })), btn('Stop after this item', () => { quick.stop = true; toast('Quick setup stops after the current download'); }, { small: true }));
    inner.append(qs);

    // Hardware
    const hwCard = h('div.card');
    if (!hw) hwCard.append(h('p.muted', 'Detecting hardware…'));
    else {
      const g = hw.gpus.filter((x) => !x.integrated).sort((a, b) => b.vramBytes - a.vramBytes)[0];
      hwCard.append(h('div.card-head', h('h3', 'This computer'), btn('Detect again', async () => { await guard(() => api['hw:detect']()); render(); }, { small: true })),
        h('div.stats',
          stat(hw.cpu.model.trim(), `${hw.cpu.physical} cores / ${hw.cpu.logical} threads`),
          stat(fmtBytes(hw.ram.totalBytes) + ' RAM', fmtBytes(hw.ram.freeBytes) + ' free at detection'),
          stat(g ? g.name : hw.gpus[0] ? hw.gpus[0].name : 'No GPU', g ? fmtBytes(g.vramBytes) + ' video memory' : 'models run on the CPU'),
          stat(fmtBytes(hw.disk.freeBytes) + ' free', 'on the data drive'),
          stat('Tier: ' + hw.tier, 'engine: ' + hw.backend + (settings.backend ? ' (manual)' : ' (automatic)'))),
        h('div.row', { style: { marginTop: '10px' } }, h('span', 'Performance profile'),
          select(Object.entries(hw.profiles).map(([value, label]) => ({ value, label })), settings.profile, async (v) => { await guard(() => api['settings:set']({ profile: v })); await api['engine:stop'](); toast('Profile changed; models reload with the new settings'); render(); }, 'Performance profile'),
          h('span.muted.small', `${hw.plan.threads} threads · context up to ${hw.plan.ctx} tokens · GPU layers ${hw.plan.gpuLayers} · keeps ${hw.plan.fitTargetMiB} MB video memory free · unloads after ${hw.plan.idleMinutes} idle min`)));
      if (settings.profile === 'custom') hwCard.append(customProfile(settings));
    }
    inner.append(hwCard);

    // Engine
    const eng = h('div.card', h('div.card-head', h('h3', 'Inference engine'), h('span.muted.small', `llama.cpp ${engine.tag}`)));
    for (const b of engine.available) {
      const inst = engine.installed.includes(b);
      eng.append(h('div.list-item', h('div.list-main', h('strong', b), ' ', b === (hw && hw.autoBackend) ? h('span.badge.ok', 'best for this PC') : null, h('div.muted', inst ? 'Installed' : 'Download ' + fmtBytes(engine.sizes[b])), ...dlBar('engine:')),
        inst ? btn('Remove', () => guard(async () => { await api['engine:remove'](b); render(); }), { small: true }) : btn('Install', () => { guard(() => api['engine:install'](b).then(render)); setTimeout(render, 500); }, { small: true }),
        h('select.input', { 'aria-label': 'Use engine', onchange: async (e) => { await guard(() => api['settings:set']({ backend: e.target.value === 'auto' ? null : e.target.value })); await api['engine:stop'](); render(); }, style: { display: b === engine.available[0] ? '' : 'none' } },
          h('option', { value: 'auto', selected: !settings.backend }, 'Use: automatic'), engine.available.map((x) => h('option', { value: x, selected: settings.backend === x }, 'Use: ' + x)))));
    }
    if (engine.running.length) eng.append(h('div.row', h('span.muted.small', 'Loaded: ' + engine.running.map((r) => `${r.model} (${r.role}, ${r.state})`).join(', ')), btn('Unload all', async () => { await api['engine:stop'](); render(); }, { small: true })));
    inner.append(eng);

    // Installed
    const ins = h('div.card', h('div.card-head', h('h3', 'Installed models'), btn('Import GGUF file', async () => { const m = await guard(() => api['models:import']()); if (m) { toast('Imported ' + m.name); render(); window.dispatchEvent(new Event('ollm-models')); } }, { small: true }),
      btn('Find models from other apps', () => discover(), { small: true }), btn('Open folder', () => api['app:reveal']('models'), { small: true })));
    if (!installed.length) ins.append(h('p.empty-note', 'No models yet. Install the recommended model below.'));
    for (const m of installed) {
      const st = stats[m.id];
      ins.append(h('div.list-item', h('div.list-main', h('strong', m.name), ' ', m.missing ? h('span.badge.bad', 'file missing') : null, ' ', (m.tasks || []).map((t) => h('span.badge', t)),
        h('div.muted', [m.params, m.quant, fmtBytes(m.size), m.source === 'import' ? 'imported: ' + m.path : null, st && st.tps ? Math.round(st.tps) + ' tok/s measured' : null, st && (st.up || st.down) ? `${st.up} up / ${st.down} down` : null].filter(Boolean).join(' · '))),
      btn('Verify', async () => { const r = await guard(() => api['models:verify'](m.id)); if (r) toast(r.reason, r.ok ? '' : 'error'); }, { small: true, title: 'Check the file against its published checksum' }),
      (m.tasks || []).some((t) => ['embedding', 'code-embedding', 'rerank', 'next-edit'].includes(t)) ? null : btn('Tools', () => modelTools(m), { small: true, title: 'LoRA adapters, conversion and fine-tuning' }),
      (m.tasks || []).some((t) => ['embedding', 'code-embedding', 'rerank', 'next-edit'].includes(t)) ? null : btn('Benchmark', async (e) => { e.currentTarget.disabled = true; toast('Benchmarking ' + m.name + '…'); const r = await guard(() => api['models:benchmark'](m.id)); if (r) modal('Benchmark: ' + r.model, h('div.stats', stat(r.genTps + ' tok/s', 'generation'), stat(r.promptTps + ' tok/s', 'prompt processing'), stat((r.loadMs / 1000).toFixed(1) + ' s', 'load time'), stat(r.backend, 'engine'))); render(); }, { small: true }),
      btn('Remove', async () => { if (await confirmBox('Remove model', m.source === 'catalog' ? `Delete ${m.name} (${fmtBytes(m.size)}) from this computer?` : `Remove ${m.name} from OLLM? The file itself stays where it is.`, 'Remove', true)) { await guard(() => api['models:remove'](m.id)); render(); window.dispatchEvent(new Event('ollm-models')); } }, { small: true })));
    }
    inner.append(ins);

    // Catalog
    const have = new Set(installed.filter(m => !m.missing).map(m => m.id));
    const missing = new Set(installed.filter(m => m.missing).map(m => m.id));
    const filter = h('input.input', { type:'search', value:filterText, placeholder:'Name, task, fits…', 'aria-label':'Find models',
      title:'Find by name, task, license, fits or installed (Ctrl+F)', style:{width:'45%',maxWidth:'250px'} });
    const cat = h('div.card', h('div.card-head', h('h3', 'Model library'), filter), h('p.muted.small', 'Every model here is openly licensed (Apache 2.0 or MIT), downloaded from Hugging Face or GitHub and checked against its SHA-256 before use. "Fits" compares its needs with this computer.'));
    const rows = [];
    for (const m of catalog) {
      const busy = [...dl.values()].some((d) => d.id.startsWith('model:' + m.id + ':') && ['running', 'queued', 'verifying', 'paused'].includes(d.state));
      cat.append(h('div.list-item', h('div.list-main', h('strong', m.name), ' ', m.recommended ? h('span.badge.ok', 'recommended') : null, ' ', m.fits === false ? h('span.badge.warn', 'too large for this PC') : null, ' ', (m.tasks || []).map((t) => h('span.badge', t)),
        h('div.muted', `${m.params} · ${fmtBytes((m.size || 0) + (m.mmprojSize || 0))} · needs ~${m.minRamGB} GB RAM · `, h('button.linkbtn', { type: 'button', onclick: () => openLink(m.licenseUrl) }, LICENSE[m.license] || m.license), m.openSource ? ' (open source)' : ' (open weights, restrictions)'),
        h('div.muted.small', m.notes), ...dlBar('model:' + m.id + ':')),
      have.has(m.id) ? h('span.badge.ok', 'installed') : btn(busy ? 'Downloading' : missing.has(m.id) ? 'Repair' : 'Install', async () => {
        if (m.fits === false && !(await confirmBox('Model may be too large', `${m.name} needs about ${m.minRamGB} GB of memory. It may run very slowly or fail on this computer. Install anyway?`, 'Install anyway'))) return;
        await guard(() => api['models:install'](m.id)); setTimeout(render, 400);
      }, { small: true, primary: m.recommended, disabled: busy })));
      const words = [m.id, m.name, m.family, m.quant, m.params, m.license, ...(m.tasks || []), m.fits === true ? 'fits' : '',
        m.recommended ? 'recommended' : '', have.has(m.id) ? 'installed' : '', missing.has(m.id) ? 'missing' : ''].join(' ').toLowerCase();
      rows.push({ row:cat.lastElementChild, words });
    }
    const empty = h('p.muted', { role:'status' }, 'No matching models. Clear the search to see all models.');
    cat.append(empty);
    function applyFilter() {
      filterText = filter.value;
      const terms = filterText.trim().toLowerCase().split(/\s+/);
      for (const {row,words} of rows) row.hidden = !terms.every(w => words.includes(w));
      empty.hidden = rows.some(x => !x.row.hidden);
    }
    filter.addEventListener('input', applyFilter);
    filter.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); filter.value = ''; applyFilter(); } });
    applyFilter();
    inner.append(cat);

    // Voice and images
    const med = h('div.card', h('div.card-head', h('h3', 'Voice and images')));
    med.append(h('div.list-item', h('div.list-main', h('strong', 'Voice input (whisper.cpp)'), ' ', mediaSt.stt.installed ? h('span.badge.ok', 'installed') : null,
      h('div.muted', 'Speech to text on this computer. Read-aloud uses your system voices.'), ...dlBar('media:whisper'), ...dlBar('media:ggml')),
      mediaSt.stt.installed ? null : select(mediaSt.stt.catalog.map((c) => ({ value: c.id, label: `${c.name} (${fmtBytes(c.size)})` })), 'whisper-base', (v) => { med.dataset.stt = v; }, 'Speech model'),
      mediaSt.stt.installed ? null : btn('Install', async () => { toast('Installing voice input…'); setTimeout(render, 600); await guard(() => api['media:installStt'](med.dataset.stt || 'whisper-base'), 'Voice input installed'); render(); }, { small: true })));
    const bundles = await api['media:bundles']();
    const kindLabel = { video: 'Video generation', music: 'Music generation', model3d: '3D model generation' };
    for (const [kind, list] of Object.entries(bundles)) for (const b of list) med.append(h('div.list-item', h('div.list-main', h('strong', kindLabel[kind] + ': ' + b.name), ' ', b.installed ? h('span.badge.ok', 'installed') : null, ' ', b.openSource ? null : h('span.badge.warn', 'some parts have use restrictions'),
      h('div.muted', `${fmtBytes(b.size)} · ~${b.recVramGB} GB video memory recommended · ${LICENSE[b.license] || b.license}`), h('div.muted.small', b.notes), ...dlBar('media:' + b.id), ...dlBar('media:sd'), ...dlBar('media:trellis'), ...dlBar('media:acestep')),
      b.installed ? btn('Open Create', () => app.open('images', { mode: kind }), { small: true }) : btn(b.available ? 'Install' : 'Coming soon', async () => { setTimeout(render, 600); await guard(() => api['media:installBundle'](kind, b.id), b.name + ' installed'); render(); }, { small: true, disabled: !b.available })));
    const sp = await api['speech:status']();
    for (const c of sp.components) med.append(h('div.list-item', h('div.list-main', h('strong', c.name), ' ', c.installed ? h('span.badge.ok', 'installed') : null,
      h('div.muted', `${fmtBytes(c.size)} · ${LICENSE[c.license] || c.license} · ` + ({ kokoro: 'natural read-aloud voices', vad: 'needed for voice conversation', kws: 'optional wake word', gtcrn: 'noise removal for recordings' }[c.id] || '')), ...dlBar('speech:' + c.id)),
      c.installed ? (c.id === 'gtcrn' ? btn('Clean a recording', async () => { const out = await guard(() => api['speech:denoiseFile']()); if (out) toast('Saved ' + out); }, { small: true }) : null)
        : btn('Install', async () => { setTimeout(render, 500); await guard(() => api['speech:install']([c.id]), c.name + ' installed'); render(); }, { small: true, disabled: !sp.available })));
    med.append(h('div.list-item', h('div.list-main', h('strong', 'Image generation (stable-diffusion.cpp)'), ' ', mediaSt.image.installed ? h('span.badge.ok', 'installed') : null,
      h('div.muted', mediaSt.image.catalog.map((c) => `${c.name}: ${fmtBytes(c.size)}, ${LICENSE[c.license] || c.license}, ~${c.recVramGB} GB video memory recommended`).join(' · ')), ...dlBar('media:sd'), ...dlBar('media:cudart'), ...dlBar('media:z-image'), ...dlBar('media:flux')),
      mediaSt.image.installed ? btn('Open image studio', () => app.open('images'), { small: true }) : select(mediaSt.image.catalog.map((c) => ({ value: c.id, label: c.name })), 'z-image-turbo', (v) => { med.dataset.img = v; }, 'Image model'),
      mediaSt.image.installed ? null : btn('Install', async () => { toast('Installing image generation…'); setTimeout(render, 600); await guard(() => api['media:installImage'](med.dataset.img || 'z-image-turbo'), 'Image generation installed'); render(); }, { small: true })));
    inner.append(med);
  }

  async function openQuick(hw, settings, engine, installed, catalog, mediaSt) {
    const [bundles, sp, library] = await Promise.all([api['media:bundles'](), api['speech:status'](), api['skills:library']()]);
    const inv = { catalog, installed: installed.filter((m) => !m.missing).map((m) => m.id), engine, autoBackend: settings.backend || hw.autoBackend, stt: mediaSt.stt, image: mediaSt.image, bundles, speech: sp, library };
    const plans = Object.fromEntries(LEVELS.map((l) => [l.id, quickPlan(l.id, hw, inv)]));
    const s = plans[LEVELS[0].id].specs;
    let chosen = 'mid';
    const detail = h('div');
    const levelBtns = h('div.quick-levels');
    const draw = () => {
      levelBtns.replaceChildren(...LEVELS.map((l) => { const p = plans[l.id]; const chat = p.items.find((i) => i.why === 'chat');
        return h('button.quick-level' + (l.id === chosen ? '.on' : ''), { type: 'button', 'aria-pressed': String(l.id === chosen), onclick: () => { chosen = l.id; draw(); } },
          h('strong', l.label), h('span.muted.small', chat ? chat.name : 'no chat model fits'), h('span.small', p.todo.length ? fmtBytes(p.total) : 'all installed')); }));
      const p = plans[chosen];
      detail.replaceChildren(h('p.muted.small', p.level.blurb),
        ...p.items.map((i) => h('div.list-item', h('div.list-main', h('strong', i.name), h('div.muted.small', i.why + ' · ' + fmtBytes(i.size))), i.installed ? h('span.badge.ok', 'installed') : null)),
        h('p', p.todo.length ? `${p.todo.length} downloads, about ${fmtBytes(p.total)} in total.` : 'Everything for this level is already installed.'),
        p.fitsDisk ? null : h('p.badge.bad', `Not enough free space: needs ${fmtBytes(p.total)} plus 5 GB spare, ${fmtBytes(s.diskGB * 1e9)} free.`));
    };
    draw();
    const go = await modal('Quick setup', (close) => h('div',
      h('p.muted.small', `This computer: ${fmtBytes(s.ramGB * 1e9)} RAM · ${s.vramGB ? fmtBytes(s.vramGB * 1e9) + ' video memory' : 'no dedicated GPU'} · ${fmtBytes(s.diskGB * 1e9)} free. Models are chosen to fit; higher levels use more memory and disk.`),
      levelBtns, detail,
      h('div.modal-actions', btn('Cancel', () => close(null)), btn('Download', () => { const p = plans[chosen]; if (!p.todo.length) return close(null); if (!p.fitsDisk) return toast('Not enough free disk space for this level', 'error'); close(p); }, { primary: true }))), []);
    if (go) runQuick(go);
  }

  async function runQuick(p) {
    quick = { level: p.level, items: p.todo, index: 0, current: '', failed: [] };
    render();
    for (; quick.index < quick.items.length && !quick.stop; quick.index++) {
      const it = quick.items[quick.index];
      quick.current = 'downloading ' + it.name;
      render();
      try {
        if (it.kind === 'engine') await api['engine:install'](it.id);
        else if (it.kind === 'model') await api['models:install'](it.id);
        else if (it.kind === 'stt') await api['media:installStt'](it.id);
        else if (it.kind === 'speech') await api['speech:install']([it.id]);
        else if (it.kind === 'image') await api['media:installImage'](it.id);
        else if (it.kind === 'bundle') await api['media:installBundle'](it.bundleKind, it.id);
        else if (it.kind === 'skills') await api['skills:installLibrary']({ count: it.count });
      } catch (e) { quick.failed.push(it.name); toast(`${it.name} failed: ${String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`, 'error'); }
    }
    const { failed, stop, index, items, level } = quick;
    quick = null;
    window.dispatchEvent(new Event('ollm-models'));
    render();
    toast(failed.length ? `Quick setup finished with ${failed.length} failed: ${failed.join(', ')}` : stop && index < items.length ? `Quick setup stopped (${index} of ${items.length} done)` : `Quick setup (${level.label}) is done`, failed.length ? 'error' : '');
  }

  function customProfile(settings) {
    const c = settings.custom || {};
    const num = (k, label, min, max) => h('label.field', h('span', label), h('input.input', { type: 'number', min, max, value: c[k] ?? '', placeholder: 'automatic', onchange: (e) => { const v = e.target.value === '' ? undefined : parseInt(e.target.value, 10); guard(() => api['settings:set']({ custom: { ...c, [k]: v } })); c[k] = v; } }));
    return h('div.row', num('threads', 'CPU threads', 1, 256), num('ctx', 'Context length', 512, 1048576), num('batch', 'Batch size', 32, 8192), num('idleMinutes', 'Unload after idle minutes', 0, 1440),
      h('label.field', h('span', 'GPU layers'), h('input.input', { value: c.gpuLayers || '', placeholder: 'auto', onchange: (e) => guard(() => api['settings:set']({ custom: { ...c, gpuLayers: e.target.value || undefined } })) })));
  }

  // LoRA adapters, conversion (quantization) and fine-tuning for one model.
  async function modelTools(m) {
    const ts = await api['tune:status']();
    const progress = h('p.muted.small');
    const off = api.on('media:progress', (t) => { progress.textContent = t; });
    const adapters = h('div');
    const drawAdapters = (list) => adapters.replaceChildren(...(list || []).map((a) => h('div.list-item', h('div.list-main', h('strong', a.name), h('div.muted.small', a.path)),
      h('label.toggle', { style: { margin: 0 } }, h('input', { type: 'checkbox', checked: a.enabled, onchange: async (e) => drawAdapters(await guard(() => api['models:setAdapter'](m.id, a.path, { enabled: e.target.checked }))) }), h('span', 'On')),
      h('input.input', { type: 'number', step: 0.1, min: -2, max: 2, value: a.scale, style: { width: '80px' }, title: 'Strength', onchange: async (e) => drawAdapters(await guard(() => api['models:setAdapter'](m.id, a.path, { scale: Number(e.target.value) }))) }),
      btn('Remove', async () => drawAdapters(await guard(() => api['models:removeAdapter'](m.id, a.path))), { small: true }))), (list || []).length ? null : h('p.muted.small', 'No adapters.'));
    drawAdapters(m.adapters);
    const qSel = select(ts.quants.map((q) => ({ value: q, label: q })), 'Q4_K_M', () => {}, 'Format');
    const epochs = h('input.input', { type: 'number', min: 1, max: 20, value: 2, style: { width: '70px' } });
    const runTool = async (b, fn, okMsg) => { b.disabled = true; try { const r = await guard(fn); if (r) { toast(okMsg(r)); render(); window.dispatchEvent(new Event('ollm-models')); } } finally { b.disabled = false; } };
    await modal('Tools: ' + m.name, h('div',
      h('h3', 'LoRA adapters'), h('p.muted.small', 'Adapters (GGUF) change a model\'s style or skills without replacing it. They must be made for this model family.'), adapters,
      btn('Add adapter', async () => drawAdapters(await guard(() => api['models:addAdapter'](m.id)) || m.adapters), { small: true }),
      h('h3', { style: { marginTop: '16px' } }, 'Convert'), h('p.muted.small', 'Makes a copy in another format: smaller and faster (Q4_K_M) or closer to the original (Q8_0). The original stays.'),
      h('div.row', qSel, btn('Convert', (e) => runTool(e.currentTarget, () => api['models:quantize'](m.id, qSel.value), (r) => 'Created ' + r.name), { small: true })),
      h('h3', { style: { marginTop: '16px' } }, 'Fine-tune'), h('p.muted.small', 'Trains a copy of this model on your own text, on the CPU (llama.cpp training: small models of about 1B parameters or less; can take hours). The original stays.'),
      ts.finetune.installed ? h('div.row', h('span.muted', 'Epochs'), epochs, btn('Choose text file and train', (e) => runTool(e.currentTarget, () => api['models:finetune'](m.id, Number(epochs.value)), (r) => 'Created ' + r.name), { small: true }), btn('Stop', () => api['tune:stop'](), { small: true, danger: true }))
        : btn(ts.finetune.available ? 'Install the fine-tuning tool' : 'Fine-tuning tool not published yet', async (e) => runTool(e.currentTarget, () => api['tune:installFinetune'](), () => 'Fine-tuning tool installed. Reopen this window.'), { small: true, disabled: !ts.finetune.available }),
      progress), [{ label: 'Close', value: true }]);
    off();
  }

  async function discover() {
    const found = await guard(() => api['models:discover']());
    if (!found) return;
    await modal('Models found on this computer', (close) => h('div', found.length ? found.map((f) => h('div.list-item', h('div.list-main', h('strong', f.name), h('div.muted.small', `${f.source} · ${fmtBytes(f.size)} · ${f.path}`)),
      btn('Add', async (e) => { const button = e.currentTarget; button.disabled = true; const m = await guard(() => api['models:addDiscovered'](f.path)); if (!m) button.disabled = false; if (m) { toast('Added ' + m.name + ' (file stays where it is)'); render(); window.dispatchEvent(new Event('ollm-models')); } }, { small: true })))
      : h('p.muted', 'No GGUF models from LM Studio, Ollama, Jan, GPT4All or the Hugging Face cache were found.')), [{ label: 'Close', value: true }]);
  }

  render();
  return { el, onShow: render, findChat: () => { const f = el.querySelector('input[aria-label="Find models"]'); if (f) { f.focus(); f.select(); } }, dispose: () => { offDl(); offChanged(); offEngine(); } };
}

function stat(big, small) { return h('div.stat', h('b', big), h('span', small)); }
export { stat };
