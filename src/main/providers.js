'use strict';
// Model providers. The local engine and most online services speak the OpenAI chat-completions
// protocol; Anthropic has its own. stream() hides the difference and returns one result shape:
// { content, reasoning, toolCalls: [{ id, name, arguments }], usage: { input, output }, timings, cost }.
// API keys are encrypted with the OS key store (DPAPI on Windows) and never reach the UI.

const { readJson, writeJson, redact } = require('./store');

const PRESETS = {
  openai: { name: 'OpenAI', kind: 'openai', base: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys' },
  anthropic: { name: 'Anthropic', kind: 'anthropic', base: 'https://api.anthropic.com/v1', keyUrl: 'https://console.anthropic.com/settings/keys' },
  gemini: { name: 'Google Gemini', kind: 'openai', base: 'https://generativelanguage.googleapis.com/v1beta/openai', keyUrl: 'https://aistudio.google.com/apikey' },
  openrouter: { name: 'OpenRouter', kind: 'openai', base: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/keys' },
  moonshot: { name: 'Moonshot (Kimi)', kind: 'openai', base: 'https://api.moonshot.ai/v1', keyUrl: 'https://platform.moonshot.ai/console/api-keys' },
  mistral: { name: 'Mistral', kind: 'openai', base: 'https://api.mistral.ai/v1', keyUrl: 'https://console.mistral.ai/api-keys' },
  groq: { name: 'Groq', kind: 'openai', base: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys' },
  huggingface: { name: 'Hugging Face', kind: 'openai', base: 'https://router.huggingface.co/v1', keyUrl: 'https://huggingface.co/settings/tokens' },
  custom: { name: 'Custom (OpenAI-compatible)', kind: 'openai', base: '', keyUrl: '' },
};

function validBase(url, allowHttpLocal) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.username || u.password) return false;
  if (u.protocol === 'https:') return true;
  // Plain HTTP only for servers on this machine (e.g. a self-hosted LocalAI or vLLM).
  return allowHttpLocal && u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
}

class KeyStore {
  constructor(file, safeStorage) { this.file = file; this.safe = safeStorage; }
  available() { return !!(this.safe && this.safe.isEncryptionAvailable()); }
  _all() { return readJson(this.file, {}); }
  set(provider, key) {
    if (!this.available()) throw new Error('Secure key storage is not available on this system, so the key was not saved.');
    key = String(key || '').trim();
    if (key.length < 8 || key.length > 512 || /\s/.test(key)) throw new Error('That does not look like an API key');
    const all = this._all();
    all[provider] = { enc: this.safe.encryptString(key).toString('base64'), hint: key.slice(-4), savedAt: new Date().toISOString() };
    writeJson(this.file, all);
  }
  get(provider) {
    const e = this._all()[provider];
    if (!e) return null;
    try { return this.safe.decryptString(Buffer.from(e.enc, 'base64')); } catch { return null; }
  }
  remove(provider) { const all = this._all(); delete all[provider]; writeJson(this.file, all); }
  summary() { return Object.fromEntries(Object.entries(this._all()).map(([k, v]) => [k, { hint: v.hint, savedAt: v.savedAt }])); }
}

// Reads a server-sent-events body and calls onEvent(eventName, dataString) per event.
async function readSSE(body, onEvent, signal) {
  const decoder = new TextDecoder();
  let buf = '', event = 'message', data = [];
  function line(s) {
    if (!s) {
      if (data.length) onEvent(event, data.join('\n'));
      event = 'message'; data = []; return;
    }
    if (s.startsWith(':')) return;
    const c = s.indexOf(':');
    const field = c < 0 ? s : s.slice(0, c);
    const value = c < 0 ? '' : s.slice(c + 1).replace(/^ /, '');
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
  }
  for await (const chunk of body) {
    signal?.throwIfAborted();
    buf += decoder.decode(chunk, { stream: true });
    // CRLF can straddle two chunks. Keep a trailing CR for the next chunk.
    const tail = buf.endsWith('\r');
    const lines = (tail ? buf.slice(0,-1) : buf).split(/\r\n|\r|\n/);
    buf = lines.pop() + (tail ? '\r' : '');
    if (buf.length > 8 * 1024 * 1024) throw new Error('The provider sent an oversized event.');
    for (const s of lines) { signal?.throwIfAborted(); line(s); }
  }
  signal?.throwIfAborted();
  const last = (buf + decoder.decode()).replace(/\r$/, '');
  if (last) line(last);
  line('');
}

function checkedCalls(calls, finished) {
  if (calls.length && !finished) throw new Error('The connection ended before a tool request finished. No action was taken.');
  for (const c of calls) {
    try {
      const args = JSON.parse(c.arguments || '{}');
      if (!c.name || !args || typeof args !== 'object' || Array.isArray(args)) throw Error();
    } catch { throw new Error('Invalid tool call arguments. No action was taken.'); }
  }
  return calls;
}

async function failText(res) {
  let t = '';
  try { t = await res.text(); } catch { /* ignore */ }
  let msg = t;
  try { const j = JSON.parse(t); msg = (j.error && (j.error.message || j.error)) || j.message || t; } catch { /* not JSON */ }
  const hint = res.status === 401 || res.status === 403 ? ' (check the API key)' : res.status === 429 ? ' (rate limit or quota reached)' : '';
  return redact(`HTTP ${res.status}${hint}: ${String(msg).slice(0, 400)}`);
}

// OpenAI-style chat completion with streaming. onDelta({ content?, reasoning? }).
async function streamOpenAI({ base, key, model, messages, tools, params, signal, onDelta, extraHeaders }) {
  const body = { model, messages, stream: true, stream_options: { include_usage: true }, ...params };
  if (tools && tools.length) body.tools = tools;
  const res = await fetch(base.replace(/\/$/, '') + '/chat/completions', {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}), ...extraHeaders },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await failText(res));
  const out = { content: '', reasoning: '', toolCalls: [], usage: null, timings: null, cost: null };
  const calls = [];
  let finished = false, truncated = false;
  await readSSE(res.body, (_e, data) => {
    if (data.trim() === '[DONE]') { finished = true; return; }
    if (!data.trim()) return;
    let j; try { j = JSON.parse(data); } catch { throw new Error('Unreadable response from the model. Try again.'); }
    if (j.error) throw new Error(redact(j.error.message || JSON.stringify(j.error)));
    const finish = j.choices?.[0]?.finish_reason;
    if (finish) { finished = true; truncated = !['stop','tool_calls','function_call'].includes(finish); }
    const d = j.choices && j.choices[0] && j.choices[0].delta;
    if (d) {
      if (d.content) { out.content += d.content; onDelta({ content: d.content }); }
      const r = d.reasoning_content || d.reasoning;
      if (r) { out.reasoning += r; onDelta({ reasoning: r }); }
      for (const tc of d.tool_calls || []) {
        const k = tc.index ?? calls.length;
        calls[k] = calls[k] || { id: '', name: '', arguments: '' };
        if (tc.id) calls[k].id = tc.id;
        if (tc.function && tc.function.name) calls[k].name += tc.function.name;
        if (tc.function && tc.function.arguments) calls[k].arguments += tc.function.arguments;
      }
    }
    if (j.usage) out.usage = { input: j.usage.prompt_tokens || 0, output: j.usage.completion_tokens || 0 };
    if (j.usage && Number.isFinite(j.usage.cost)) out.cost = j.usage.cost; // OpenRouter reports real cost
    if (j.timings) out.timings = j.timings;
  }, signal);
  // A tool request cut off by the answer length limit is not a broken connection: say so, so callers can retry with more room.
  if (truncated && calls.filter(Boolean).length) throw new Error('The answer ran out of room before a tool request finished. No action was taken.');
  out.toolCalls = checkedCalls(calls.filter(Boolean).map((c, i) => ({ id: c.id || 'call_' + i, name: c.name, arguments: c.arguments })), finished && !truncated);
  return out;
}

// Converts OpenAI-style messages to Anthropic's format.
function toAnthropic(messages) {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const out = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    if (m.role === 'tool') { out.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: String(m.content) }] }); continue; }
    const content = [];
    if (typeof m.content === 'string') { if (m.content) content.push({ type: 'text', text: m.content }); }
    else for (const p of m.content || []) {
      if (p.type === 'text') content.push({ type: 'text', text: p.text });
      else if (p.type === 'image_url') {
        const mm = /^data:(image\/[a-z+]+);base64,(.*)$/s.exec(p.image_url.url || '');
        if (mm) content.push({ type: 'image', source: { type: 'base64', media_type: mm[1], data: mm[2] } });
      }
    }
    for (const tc of m.tool_calls || []) {
      let input = {}; try { input = JSON.parse(tc.function.arguments || '{}'); } catch { /* keep empty */ }
      content.push({ type: 'tool_use', id: tc.id, name: tc.function.name, input });
    }
    // Anthropic requires alternating roles: merge consecutive same-role messages.
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.content.push(...content); else out.push({ role: m.role, content });
  }
  return { system, messages: out };
}

async function streamAnthropic({ base, key, model, messages, tools, params, signal, onDelta }) {
  const { system, messages: msgs } = toAnthropic(messages);
  const body = { model, messages: msgs, max_tokens: (params && params.max_tokens) || 4096, stream: true };
  if (system) body.system = system;
  if (params && Number.isFinite(params.temperature)) body.temperature = params.temperature;
  if (tools && tools.length) body.tools = tools.map((t) => ({ name: t.function.name, description: t.function.description, input_schema: t.function.parameters }));
  const res = await fetch(base.replace(/\/$/, '') + '/messages', {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await failText(res));
  const out = { content: '', reasoning: '', toolCalls: [], usage: { input: 0, output: 0 }, timings: null, cost: null };
  const blocks = [];
  let finished = false;
  await readSSE(res.body, (event, data) => {
    let j; try { j = JSON.parse(data); } catch { throw new Error('Unreadable response from the model. Try again.'); }
    if (j.type === 'message_delta' && j.delta?.stop_reason === 'tool_use') finished = true;
    if (event === 'error' || j.type === 'error') throw new Error(redact((j.error && j.error.message) || 'Anthropic error'));
    if (j.type === 'message_start' && j.message && j.message.usage) out.usage.input = j.message.usage.input_tokens || 0;
    if (j.type === 'content_block_start') blocks[j.index] = { ...j.content_block, json: '' };
    if (j.type === 'content_block_delta') {
      const d = j.delta;
      if (d.type === 'text_delta') { out.content += d.text; onDelta({ content: d.text }); }
      if (d.type === 'thinking_delta') { out.reasoning += d.thinking; onDelta({ reasoning: d.thinking }); }
      if (d.type === 'input_json_delta' && blocks[j.index]) blocks[j.index].json += d.partial_json;
    }
    if (j.type === 'message_delta' && j.usage) out.usage.output = j.usage.output_tokens || 0;
  }, signal);
  out.toolCalls = checkedCalls(blocks.filter((b) => b && b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, arguments: b.json || JSON.stringify(b.input || {}) })), finished);
  return out;
}

// Usage and cost tracking with a monthly spending limit.
class Usage {
  constructor(file) { this.file = file; }
  _all() { return readJson(this.file, { months: {}, prices: {} }); }
  month() { return new Date().toISOString().slice(0, 7); }
  prices() { return this._all().prices; }
  setPrice(provider, model, input, output) {
    const a = this._all();
    if (!(input >= 0 && output >= 0 && input < 10000 && output < 10000)) throw new Error('Prices must be numbers per million tokens');
    a.prices[provider + '/' + model] = { input, output };
    writeJson(this.file, a);
  }
  estimate(provider, model, usage, reportedCost) {
    if (Number.isFinite(reportedCost)) return reportedCost;
    const p = this._all().prices[provider + '/' + model];
    if (!p || !usage) return null;
    return (usage.input * p.input + usage.output * p.output) / 1e6;
  }
  add(provider, model, usage, cost) {
    if (provider === 'local' || !usage) return;
    const a = this._all();
    const m = (a.months[this.month()] = a.months[this.month()] || {});
    const k = provider + '/' + model;
    const e = (m[k] = m[k] || { requests: 0, input: 0, output: 0, cost: 0, costUnknown: 0 });
    e.requests++; e.input += usage.input || 0; e.output += usage.output || 0;
    if (Number.isFinite(cost)) e.cost += cost; else e.costUnknown++;
    writeJson(this.file, a);
  }
  monthTotal() { return Object.values(this._all().months[this.month()] || {}).reduce((n, e) => n + e.cost, 0); }
  report() { const a = this._all(); return { month: this.month(), entries: a.months[this.month()] || {}, total: this.monthTotal(), prices: a.prices }; }
}

module.exports = { PRESETS, KeyStore, Usage, streamOpenAI, streamAnthropic, readSSE, toAnthropic, validBase };
