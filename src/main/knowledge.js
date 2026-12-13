'use strict';
// Memory and document retrieval (RAG), stored on this PC only.
// - Memory: short facts you or the agent saved, global or per project. You can list, edit,
//   delete, export and import them; nothing is remembered while memory is off or in a private chat.
// - Knowledge folders: text, Markdown, code and HTML files indexed into chunks.
// Search is hybrid: BM25 keyword scores and, when an embedding model is installed, vector
// similarity, merged with reciprocal-rank fusion. Without an embedding model it falls back to BM25.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readJson, writeJson, readSecure, writeSecure } = require('./store');

const STOP = new Set('a an and are as at be but by for from has have i if in into is it its of on or that the this to was were will with you your what which who how why when where do does can der die das und ist ein eine'.split(' '));

function tokenize(text) {
  return String(text).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').split(/[^\p{L}\p{N}_]+/u).filter((t) => t.length > 1 && !STOP.has(t));
}

// BM25 over an array of documents with .text; returns [{ i, score }] sorted.
function bm25(docs, query, k1 = 1.4, b = 0.75) {
  const q = [...new Set(tokenize(query))];
  if (!q.length || !docs.length) return [];
  const toks = docs.map((d) => d._toks || (d._toks = tokenize(d.text)));
  const avg = toks.reduce((n, t) => n + t.length, 0) / toks.length || 1;
  const df = new Map();
  for (const t of toks) for (const w of new Set(t)) if (q.includes(w)) df.set(w, (df.get(w) || 0) + 1);
  const N = docs.length;
  const out = [];
  toks.forEach((t, i) => {
    let s = 0;
    const tf = new Map();
    for (const w of t) if (df.has(w)) tf.set(w, (tf.get(w) || 0) + 1);
    for (const [w, f] of tf) {
      const idf = Math.log(1 + (N - df.get(w) + 0.5) / (df.get(w) + 0.5));
      s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * t.length) / avg)));
    }
    if (s > 0) out.push({ i, score: s });
  });
  return out.sort((x, y) => y.score - x.score);
}

function cosine(a, b) {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? d / Math.sqrt(na * nb) : 0;
}

// Reciprocal-rank fusion of several ranked lists of indices.
function rrf(lists, k = 60) {
  const s = new Map();
  for (const list of lists) list.forEach((i, rank) => s.set(i, (s.get(i) || 0) + 1 / (k + rank + 1)));
  return [...s.entries()].sort((a, b) => b[1] - a[1]).map(([i]) => i);
}

async function hybrid(items, query, embed, k) {
  const kw = bm25(items, query).slice(0, 50).map((r) => r.i);
  let vec = [];
  if (embed && items.some((x) => x.vec)) {
    try {
      const [qv] = await embed([embed.forQuery ? embed.forQuery(query) : query]);
      if (qv) vec = items.map((x, i) => [i, x.vec ? cosine(qv, x.vec) : -1]).filter(([, s]) => s > 0.3).sort((a, b) => b[1] - a[1]).slice(0, 50).map(([i]) => i);
    } catch { /* embedding engine unavailable: keyword only */ }
  }
  return rrf([kw, vec]).slice(0, k).map((i) => items[i]);
}

class Memory {
  constructor(file) { this.file = file; }
  _all() { return readSecure(this.file, { items: [] }); }
  _save(d) { writeSecure(this.file, d); }
  list(scope) { return this._all().items.filter((m) => !scope || m.scope === scope || m.scope === 'global'); }
  add({ text, scope = 'global', source = 'user' }) {
    text = String(text || '').trim();
    if (!text) throw new Error('Memory text is empty');
    const d = this._all();
    const item = { id: crypto.randomBytes(6).toString('hex'), text: text.slice(0, 2000), scope, source, created: new Date().toISOString() };
    d.items.push(item);
    this._save(d);
    return item;
  }
  update(id, text) {
    const d = this._all();
    const m = d.items.find((x) => x.id === id);
    if (!m) throw new Error('Memory not found');
    m.text = String(text).trim().slice(0, 2000); delete m.vec; m.updated = new Date().toISOString();
    this._save(d);
    return m;
  }
  remove(id) { const d = this._all(); d.items = d.items.filter((x) => x.id !== id); this._save(d); }
  clear() { this._save({ items: [] }); }
  exportJson() { return JSON.stringify({ ollmMemory: 1, items: this._all().items.map(({ vec, ...m }) => m) }, null, 1); }
  importJson(json) {
    const data = JSON.parse(json);
    if (!data || !Array.isArray(data.items)) throw new Error('Not an OLLM memory export');
    const d = this._all();
    const have = new Set(d.items.map((m) => m.text));
    let n = 0;
    for (const m of data.items) {
      if (typeof m.text !== 'string' || have.has(m.text)) continue;
      d.items.push({ id: crypto.randomBytes(6).toString('hex'), text: m.text.slice(0, 2000), scope: typeof m.scope === 'string' ? m.scope : 'global', source: 'import', created: new Date().toISOString() });
      n++;
    }
    this._save(d);
    return n;
  }
  async embedMissing(embed) {
    const d = this._all();
    const todo = d.items.filter((m) => !m.vec);
    if (!todo.length || !embed) return;
    const vecs = await embed(todo.map((m) => m.text));
    todo.forEach((m, i) => { if (vecs[i]) m.vec = vecs[i]; });
    this._save(d);
  }
  async search(query, { scope, embed, k = 6 } = {}) {
    const items = this.list(scope);
    if (items.length <= k) return items;
    return hybrid(items, query, embed, k);
  }
}

const { extractText, DOC_EXT } = require('./documents');
const CODE_EXT = /\.(js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|kt|cs|c|h|cpp|hpp|php|sh|ps1|sql|lua|swift|vue|svelte)$/i;
const TEXT_EXT = /\.(txt|md|markdown|rst|csv|tsv|json|ya?ml|toml|ini|xml|html?|css|js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|kt|cs|c|h|cpp|hpp|php|sh|ps1|sql|lua|swift|vue|svelte)$/i;
const SKIP_DIRS = /^(node_modules|\.git|dist|build|release|out|target|__pycache__|\.venv|venv|\.next|coverage)$/;

function chunk(text, size = 1200, overlap = 150) {
  const out = [];
  const paras = text.split(/\n{2,}/);
  let cur = '';
  for (const p of paras) {
    if ((cur + '\n\n' + p).length > size && cur) { out.push(cur); cur = cur.slice(-overlap) + '\n\n' + p; }
    else cur = cur ? cur + '\n\n' + p : p;
    while (cur.length > size * 1.5) { out.push(cur.slice(0, size)); cur = cur.slice(size - overlap); }
  }
  if (cur.trim()) out.push(cur);
  return out;
}

class KnowledgeBase {
  constructor(dir) { this.dir = dir; }
  _file(id) { if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Invalid knowledge base id'); return path.join(this.dir, id + '.json'); }
  list() {
    if (!fs.existsSync(this.dir)) return [];
    return fs.readdirSync(this.dir).filter((f) => f.endsWith('.json')).map((f) => {
      const d = readJson(path.join(this.dir, f), null);
      return d && { id: d.id, name: d.name, folders: d.folders, files: Object.keys(d.files || {}).length, chunks: (d.chunks || []).length, indexedAt: d.indexedAt };
    }).filter(Boolean);
  }
  create(name, folders) {
    const id = crypto.randomBytes(5).toString('hex');
    writeJson(this._file(id), { id, name: String(name).slice(0, 100), folders, files: {}, chunks: [], indexedAt: null });
    return id;
  }
  remove(id) { fs.rmSync(this._file(id), { force: true }); }

  // Incremental indexing: only changed files are re-read. onProgress(done, total).
  // codeEmbed: a code-search embedding model (CodeRankEmbed), used when most files are source code.
  async index(id, { embed, codeEmbed, onProgress = () => {}, maxFiles = 5000 } = {}) {
    const d = readJson(this._file(id), null);
    if (!d) throw new Error('Knowledge base not found');
    const files = [];
    const walk = (dir, depth) => {
      if (depth > 15 || files.length >= maxFiles) return;
      let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { if (!SKIP_DIRS.test(e.name) && !e.name.startsWith('.')) walk(p, depth + 1); }
        else if (TEXT_EXT.test(e.name) || DOC_EXT.test(e.name)) files.push(p);
      }
    };
    for (const f of d.folders) walk(f, 0);
    const seen = new Set(files);
    d.chunks = d.chunks.filter((c) => seen.has(c.file));
    for (const f of Object.keys(d.files)) if (!seen.has(f)) delete d.files[f];
    let done = 0;
    for (const f of files) {
      done++;
      let st; try { st = fs.statSync(f); } catch { continue; }
      const isDoc = DOC_EXT.test(f);
      if (st.size > (isDoc ? 50e6 : 2e6)) continue;
      const sig = st.mtimeMs + ':' + st.size;
      if (d.files[f] === sig) continue;
      let text;
      try { text = isDoc ? await extractText(fs.readFileSync(f), f) : fs.readFileSync(f, 'utf8'); } catch { continue; } // unreadable or scanned PDF: skip
      if (!text || text.includes('\0')) continue;
      if (/\.html?$/i.test(f)) text = require('./research').htmlToText(text).text;
      d.chunks = d.chunks.filter((c) => c.file !== f);
      chunk(text).forEach((t, i) => d.chunks.push({ file: f, n: i, text: t }));
      d.files[f] = sig;
      if (done % 25 === 0) onProgress(done, files.length);
    }
    const kind = codeEmbed && files.length && files.filter((f) => CODE_EXT.test(f)).length / files.length >= 0.6 ? 'code' : 'text';
    if (d.embedKind && d.embedKind !== kind) for (const c of d.chunks) delete c.vec; // vectors from another model do not mix
    d.embedKind = kind;
    if (kind === 'code') embed = codeEmbed;
    if (embed) {
      const todo = d.chunks.filter((c) => !c.vec);
      for (let i = 0; i < todo.length; i += 32) {
        try {
          const vecs = await embed(todo.slice(i, i + 32).map((c) => c.text.slice(0, 2000)));
          vecs.forEach((v, j) => { if (v) todo[i + j].vec = v.map((x) => Math.round(x * 1e4) / 1e4); });
        } catch { break; } // keyword search still works
        onProgress(files.length, files.length);
      }
    }
    d.indexedAt = new Date().toISOString();
    writeJson(this._file(id), d);
    onProgress(files.length, files.length);
    return { files: Object.keys(d.files).length, chunks: d.chunks.length, embedded: d.chunks.filter((c) => c.vec).length };
  }

  // rerank(query, texts) -> scores: when a reranker model is installed, the best of 3x more
  // candidates are re-ordered by it, which finds the right passage far more often.
  async search(id, query, { embed, codeEmbed, rerank, k = 6 } = {}) {
    const d = readJson(this._file(id), null);
    if (!d) return [];
    const use = d.embedKind === 'code' ? codeEmbed : embed;
    let hits = await hybrid(d.chunks, query, use, rerank ? k * 3 : k);
    if (rerank && hits.length > 1) {
      try { const sc = await rerank(query, hits.map((c) => c.text)); hits = hits.map((c, i) => [c, sc[i] ?? -Infinity]).sort((a, b) => b[1] - a[1]).map(([c]) => c); } catch { /* reranker unavailable: keep fused order */ }
    }
    return hits.slice(0, k).map((c) => ({ file: c.file, n: c.n, text: c.text }));
  }
}

module.exports = { Memory, KnowledgeBase, bm25, tokenize, chunk, rrf, cosine };
