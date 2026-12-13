'use strict';
// Quick setup: picks the recommended models and components for this computer at a chosen level.
// Pure function, so it is unit-tested and shared by the renderer. It only plans; the Models view
// shows the plan (names and sizes) and starts the downloads after the user confirms.

const GB = 1e9;

// ram: share of system RAM the main chat model may need (its minRamGB).
// gpuStrict: the chat model's recommended video memory must fit the GPU (if there is one).
const LEVELS = [
  { id: 'ultra-low', skills: 12, label: 'Ultra low', blurb: 'Smallest download. A tiny chat model and search for your files.', ram: 0.2, gpuStrict: true,
    embed: 'nomic-embed-text-v1.5' },
  { id: 'low', skills: 40, label: 'Low', blurb: 'Light chat model, file search and voice input.', ram: 0.4, gpuStrict: true,
    embed: 'qwen3-embedding-0.6b', whisper: 'whisper-base' },
  { id: 'mid', skills: 120, label: 'Mid', blurb: 'Balanced: good chat model, code completion, voice conversation.', ram: 0.6, gpuStrict: true,
    embed: 'qwen3-embedding-0.6b', whisper: 'whisper-small-q8', models: ['qwen2.5-coder-1.5b-fim'], speech: ['vad', 'kokoro'] },
  { id: 'high', skills: 300, label: 'High', blurb: 'Strong chat model, text-from-images, image generation.', ram: 0.8, gpuStrict: true,
    embed: 'qwen3-embedding-0.6b', whisper: 'whisper-large-v3-turbo-q5', models: ['qwen2.5-coder-1.5b-fim', 'glm-ocr'], speech: ['vad', 'kokoro', 'gtcrn'], image: true },
  { id: 'ultra-high', skills: 500, label: 'Ultra high', blurb: 'The biggest chat model this PC can run, plus translation and music.', ram: 1.0, gpuStrict: true,
    embed: 'qwen3-embedding-0.6b', whisper: 'whisper-large-v3-turbo-q8', models: ['qwen2.5-coder-1.5b-fim', 'glm-ocr', 'hy-mt3-7b'], speech: ['vad', 'kokoro', 'gtcrn', 'kws'], image: true, bundles: ['music'] },
  { id: 'maximum', skills: 'all', label: 'Maximum usage', blurb: 'Everything that fits: largest models, a coding model, video, music and 3D.', ram: 1.0, gpuStrict: false,
    embed: 'qwen3-embedding-0.6b', whisper: 'whisper-large-v3-turbo-q8', models: ['qwen2.5-coder-1.5b-fim', 'glm-ocr', 'hy-mt3-7b'], code: true, speech: ['vad', 'kokoro', 'gtcrn', 'kws'], image: true, bundles: ['music', 'video', 'model3d'] },
];

function specs(hw) {
  const gpu = ((hw && hw.gpus) || []).filter((g) => !g.integrated).sort((a, b) => b.vramBytes - a.vramBytes)[0];
  return { ramGB: hw ? hw.ram.totalBytes / GB : 0, vramGB: gpu ? gpu.vramBytes / GB : 0, diskGB: hw && hw.disk ? hw.disk.freeBytes / GB : Infinity };
}

// Best model with the task that fits: highest memory need (a proxy for capability), then the
// catalog's starter pick, then the larger file.
function best(catalog, task, s, lv, exclude = []) {
  const ok = catalog.filter((m) => (m.tasks || []).includes(task) && !exclude.includes(m.id) && m.minRamGB <= s.ramGB * lv.ram + 0.01
    && (!lv.gpuStrict || s.vramGB === 0 || m.recVramGB <= s.vramGB + 0.01));
  ok.sort((a, b) => b.minRamGB - a.minRamGB || (b.starter ? 1 : 0) - (a.starter ? 1 : 0) || b.size - a.size);
  return ok[0] || null;
}

// inv: { catalog, installed:[ids], engine:{installed:[], sizes:{}}, autoBackend, stt:{installed,catalog}, image:{installed,catalog},
//        bundles:{kind:[...]}, speech:{available, components:[...]} }
function plan(levelId, hw, inv) {
  const lv = LEVELS.find((l) => l.id === levelId);
  if (!lv) throw new Error('Unknown level: ' + levelId);
  const s = specs(hw);
  const have = new Set(inv.installed || []);
  const items = [];
  const add = (it) => { if (!items.some((x) => x.kind === it.kind && x.id === it.id)) items.push(it); };
  const model = (m, why) => { if (m) add({ kind: 'model', id: m.id, name: m.name, size: (m.size || 0) + (m.mmprojSize || 0), why, installed: have.has(m.id) }); };

  if (inv.autoBackend && inv.engine) add({ kind: 'engine', id: inv.autoBackend, name: 'Inference engine (' + inv.autoBackend + ')', size: inv.engine.sizes[inv.autoBackend] || 0, why: 'runs the models', installed: inv.engine.installed.includes(inv.autoBackend) });
  const chat = best(inv.catalog, 'chat', s, lv) || best(inv.catalog, 'chat', s, { ...lv, ram: 1, gpuStrict: false });
  model(chat, 'chat');
  const byId = (id) => inv.catalog.find((m) => m.id === id);
  const fitsRam = (m) => m && m.minRamGB <= s.ramGB + 0.01;
  model(byId(lv.embed), 'search your files and memory');
  if (lv.code) model(best(inv.catalog, 'code', s, lv, [chat && chat.id, 'qwen2.5-coder-1.5b-fim']), 'coding');
  for (const id of lv.models || []) { const m = byId(id); if (fitsRam(m)) model(m, { code: 'code completion', vision: 'read text in images', translation: 'translation' }[m.tasks[0]] || m.tasks[0]); }

  if (lv.whisper && inv.stt) { const w = inv.stt.catalog.find((c) => c.id === lv.whisper); if (w) add({ kind: 'stt', id: w.id, name: 'Voice input: ' + w.name, size: w.size, why: 'speech to text', installed: !!inv.stt.installed }); }
  if (lv.speech && inv.speech && inv.speech.available) for (const c of inv.speech.components) if (lv.speech.includes(c.id)) add({ kind: 'speech', id: c.id, name: c.name, size: c.size, why: { vad: 'voice conversation', kokoro: 'read-aloud voices', gtcrn: 'noise removal', kws: 'wake word' }[c.id] || 'voice', installed: c.installed });
  const gpuFits = (rec) => s.vramGB > 0 && (rec || 0) <= s.vramGB + 0.01;
  if (lv.image && inv.image) {
    const img = inv.image.catalog.find((c) => gpuFits(c.recVramGB) && (c.minRamGB || 0) <= s.ramGB + 0.01);
    if (img) add({ kind: 'image', id: img.id, name: 'Image generation: ' + img.name, size: img.size, why: 'create images', installed: !!inv.image.installed });
  }
  for (const kind of lv.bundles || []) {
    const b = ((inv.bundles || {})[kind] || []).find((x) => x.available && gpuFits(x.recVramGB));
    if (b) add({ kind: 'bundle', bundleKind: kind, id: b.id, name: { music: 'Music', video: 'Video', model3d: '3D' }[kind] + ' generation: ' + b.name, size: b.size, why: 'create ' + ({ music: 'music', video: 'video', model3d: '3D models' }[kind]), installed: !!b.installed });
  }

  // Expert skills that workflow agents (and the chat agent) use; text only, a few hundred KB.
  if (lv.skills && inv.library && inv.library.length) {
    const n = lv.skills === 'all' ? inv.library.length : Math.min(lv.skills, inv.library.length);
    const top = inv.library.filter((s) => s.rank <= n);
    const missing = top.filter((s) => !s.installed).length;
    add({ kind: 'skills', id: 'skills', count: n, name: n === inv.library.length ? `All ${n} expert skills for agents` : `Expert skills for agents (top ${n} of ${inv.library.length})`, size: missing * 4000, why: 'debugging, testing, coding, writing, research…', installed: missing === 0 });
  }
  const todo = items.filter((i) => !i.installed);
  const total = todo.reduce((n, i) => n + i.size, 0);
  const spare = 5 * GB; // leave room on the drive
  return { level: lv, specs: s, items, todo, total, fitsDisk: total + spare <= s.diskGB * GB };
}

module.exports = { LEVELS, plan, specs };
