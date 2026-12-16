// The model engine: wllama (llama.cpp compiled to WebAssembly) running inside the app, fully offline
// once a model is downloaded. Downloads go to the app's private storage (OPFS) and can be resumed.
import { Wllama, ModelManager } from '@wllama/wllama';
import { sha256 } from '@noble/hashes/sha256';
import { MODELS, urlOf, sampling } from './models.js';

const WASM = { default: new URL('./wllama.wasm', location.href).href };
const COMPAT = { wasm: new URL('./compat.wasm', location.href).href };
const manager = new ModelManager({ allowOffline: true });
let w = null, loaded = null, loading = null;

export const info = () => ({
  isolated: !!self.crossOriginIsolated,
  threads: w ? (w.isMultithread() ? 'many' : 'one') : null,
  webgpu: !!navigator.gpu,
});

// ---------- downloads ----------
export async function downloaded() {
  const list = await manager.getModels().catch(() => []);
  return new Map(list.filter((m) => m.validate() === 'valid' && MODELS.some(item =>
    urlOf(item) === m.url && localStorage.getItem('verified:' + item.id) === item.sha256)).map((m) => [m.url, m]));
}
export async function download(m, { onProgress, signal }) {
  const est = await navigator.storage.estimate().catch(() => null);
  if (est && est.quota && est.quota - est.usage < m.size * 1.05) throw new Error(`Not enough free space: ${m.name} needs ${(m.size / 1e9).toFixed(1)} GB.`);
  if (navigator.storage.persist) navigator.storage.persist().catch(() => {}); // keep models when Android is low on space
  const model = await manager.downloadModel(urlOf(m), { progressCallback: ({ loaded: l, total }) => onProgress && onProgress(l, total || m.size), signal, retries: 2, connections: 1 });
  // Stream from OPFS, keeping the heap bounded even on small phones.
  localStorage.removeItem('verified:' + m.id);
  const hash = sha256.create();
  const [file] = await model.open();
  if (file?.size === m.size) {
    for (let i = 0; i < file.size; i += 4 * 1024 * 1024) {
      signal?.throwIfAborted();
      const chunk = await file.slice(i, i + 4 * 1024 * 1024).arrayBuffer();
      hash.update(new Uint8Array(chunk));
      onProgress?.(i + chunk.byteLength, m.size, true);
    }
  }
  if (file?.size !== m.size || Array.from(hash.digest(), b => b.toString(16).padStart(2, '0')).join('') !== m.sha256) {
    await model.remove().catch(() => {});
    throw new Error('The file did not match the model checksum. Please retry.');
  }
  localStorage.setItem('verified:' + m.id, m.sha256);
  return model;
}
export async function remove(m) {
  if (loaded && loaded.id === m.id) await unload();
  const got = (await downloaded()).get(urlOf(m));
  if (got) await got.remove();
  localStorage.removeItem('verified:' + m.id);
}
export async function removeAll() { await unload(); await manager.clear(); for (const m of MODELS) localStorage.removeItem('verified:' + m.id); }

// ---------- loading ----------
export async function unload() { if (w) { const x = w; w = null; loaded = null; await x.exit().catch(() => {}); } }
export function isLoaded(m) { return !!(loaded && loaded.id === m.id); }
export async function load(m, { nCtx = 4096, gpu = 'auto', onStatus = () => {} } = {}) {
  const key = m.id + ':' + nCtx + ':' + gpu;
  if (loaded && loaded.key === key) return;
  if (loading) await loading.catch(() => {});
  if (loaded && loaded.key === key) return;
  loading = (async () => {
    await unload();
    const model = (await downloaded()).get(urlOf(m));
    if (!model) throw new Error(m.name + ' is not downloaded yet.');
    const useGpu = gpu === 'on' || (gpu === 'auto' && !!navigator.gpu);
    const tryLoad = async (layers) => {
      const x = new Wllama(WASM, { allowOffline: true, suppressNativeLog: true, logger: { debug() {}, log() {}, warn() {}, error: console.error } });
      x.setCompat(COMPAT);
      try { await x.loadModel(model, { n_ctx: nCtx, n_gpu_layers: layers, flash_attn: true, cache_type_k: 'q8_0', cache_type_v: 'q8_0', jinja: true, warmup: false }); }
      catch (err) { await x.exit().catch(() => {}); throw err; }
      return x;
    };
    onStatus('Loading ' + m.name);
    try { w = await tryLoad(useGpu ? 999 : 0); }
    catch (e) {
      if (!useGpu || /cancelled|aborted/i.test(e.message)) throw e;
      onStatus('The graphics chip could not run it; using the processor');
      w = await tryLoad(0); // some phone GPUs fail with WebGPU: the CPU always works
    }
    loaded = { id: m.id, key, model: m };
  })();
  try { await loading; } finally { loading = null; }
}

// ---------- chatting ----------
// Thinking that repeats itself: a recent passage said three times, a sentence four times, or an answer
// that was decided but keeps being doubted (same guard as OLLM for Windows).
export function looping(t) {
  if (t.length < 1500) return false;
  const tail = t.slice(-160).trim();
  if (tail.length > 60) { let n = 0, i = -1; while ((i = t.indexOf(tail, i + 1)) !== -1) if (++n >= 3) return true; }
  const seen = new Map();
  for (const x of t.slice(-6000).split(/(?<=[.!?\n])\s+/).map((s) => s.trim().toLowerCase()).filter((s) => s.length > 25)) { const c = (seen.get(x) || 0) + 1; if (c >= 4) return true; seen.set(x, c); }
  const decided = (t.match(/\b(final (answer|decision)|i'?ll (go|stick) with|(going|proceeding|go) with|it is\.|answer is|ready\.|decision:)/gi) || []).length;
  const doubts = (t.match(/\bwait\b|\bhold on\b|\bactually,/gi) || []).length;
  return decided >= 4 && doubts >= 6;
}
// Splits streamed text into thinking (<think>...</think>) and answer.
export function split(text) {
  const t = String(text || '');
  const open = t.indexOf('<think>');
  if (open < 0) return { reasoning: '', content: t.trim() };
  const close = t.indexOf('</think>', open);
  if (close < 0) return { reasoning: t.slice(open + 7), content: t.slice(0, open).trim() };
  return { reasoning: t.slice(open + 7, close), content: (t.slice(0, open) + t.slice(close + 8)).trim() };
}

const SYSTEM = (date) => `You are OLLM, a helpful assistant running privately on the user's phone, fully offline. Today is ${date}. Answer accurately and concisely; use Markdown. When you are unsure, say so; never invent facts. Think only as much as the question needs: answer simple questions directly; for hard ones, work step by step and check the result once. Never repeat the same thought.`;

import { answerGuide, arithmeticHint } from '../../../src/shared/dialogue.mjs';
import { planContext } from './context.js';

// Streams an answer. onDelta({ content, reasoning }) gets the whole text so far. Resolves with
// { content, reasoning, stopped, cut, tps }. The thinking guard cuts runaway thinking and answers from the notes.
export async function chat(history, { model, think, nCtx, signal, onContext = () => {}, onDelta = () => {} }) {
  if (!w || !loaded) throw new Error('No model is loaded.');
  signal?.throwIfAborted();
  const question = history.at(-1)?.content || '';
  const guide = answerGuide + arithmeticHint(question);
  const plan = planContext(history, Math.max(768, nCtx - 200));
  onContext({ shortened: plan.shortened, omitted: plan.omitted });
  const messages = [{ role: 'system', content: SYSTEM(new Date().toDateString()) + '\n' + guide }, ...plan.messages];
  const lastUser = history.filter((m) => m.role === 'user').pop();
  const budget = Math.min(Math.floor(nCtx * 0.45) * 3, lastUser && lastUser.content.length < 300 ? 8000 : 14000);
  const run = async (msgs, thinking, extra = '') => {
    signal?.throwIfAborted();
    const inner = new AbortController();
    const relay = () => inner.abort();
    if (signal) signal.addEventListener('abort', relay, { once: true });
    let text = '', cut = null, t0 = performance.now(), n = 0, viaField = false;
    try {
      const it = await w.createChatCompletion({ messages: msgs, stream: true, abortSignal: inner.signal, max_tokens: Math.floor(nCtx * 0.4), chat_template_kwargs: { enable_thinking: !!thinking }, ...sampling(model, thinking) });
      for await (const chunk of it) {
        if (signal?.aborted) break;
        const d = chunk.choices && chunk.choices[0] && chunk.choices[0].delta;
        if (!d) continue;
        // Thinking arrives either inside <think> tags in the text or as a separate reasoning field.
        if (d.reasoning_content) { if (!viaField) { text += '<think>'; viaField = true; } text += d.reasoning_content; }
        if (d.content) { if (viaField && !text.includes('</think>')) text += '</think>'; text += d.content; }
        n++;
        const s = split(text);
        if (thinking && !cut && !s.content && (s.reasoning.length > budget || (s.reasoning.length % 800 < 40 && looping(s.reasoning)))) { cut = s.reasoning.length > budget ? 'long' : 'loop'; inner.abort(); break; }
        onDelta({ content: s.content, reasoning: extra + s.reasoning });
      }
    } catch (e) {
      if (!(inner.signal.aborted)) throw e;
    } finally { if (signal) signal.removeEventListener('abort', relay); }
    const s = split(text);
    return { ...s, reasoning: extra + s.reasoning, cut, tps: n / Math.max(0.001, (performance.now() - t0) / 1000) };
  };
  let r = await run(messages, think);
  if (signal && signal.aborted) return { ...r, stopped: true };
  if (r.cut) {
    // Answer again without thinking, from the end of its own notes.
    const why = r.cut === 'loop' ? '\n\n[OLLM: the thinking started going in circles, so it was stopped and the model answers from its notes.]\n' : '\n\n[OLLM: the thinking ran too long for this question, so it was stopped and the model answers from its notes.]\n';
    const notes = r.reasoning.slice(-Math.min(1500, Math.floor(nCtx * 0.04))).trim();
    const msgs = messages.map((x) => ({ ...x }));
    msgs[msgs.length - 1].content += '\n\n(Your own notes so far, cut short: "...' + notes + '"\nUse them and give your final answer now.)';
    onDelta({ content: '', reasoning: r.reasoning + why });
    const again = await run(msgs, false, r.reasoning + why);
    return { ...again, stopped: !!(signal && signal.aborted), cut: r.cut };
  }
  if (!r.content && r.reasoning && !(signal && signal.aborted)) {
    // All the room went into thinking: answer directly.
    const again = await run(messages, false, r.reasoning + '\n\n[OLLM: no answer after thinking, so the model answers directly.]\n');
    return { ...again, stopped: !!(signal && signal.aborted) };
  }
  return { ...r, stopped: false };
}
