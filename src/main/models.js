'use strict';
// Model library: the curated catalog (catalog/models.json), installed models, imports of
// your own GGUF files, discovery of models other apps already downloaded (LM Studio, Ollama,
// Hugging Face cache), integrity checks and hardware-aware recommendations.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { readJson, writeJson } = require('./store');
const { readMeta, isGguf } = require('./gguf');
const { hashFile } = require('./downloader');
const hardware = require('./hardware');

const TIERS = ['tiny', 'small', 'medium', 'large'];
const CATALOG_FILE = path.join(__dirname, '..', '..', 'catalog', 'models.json');

function loadCatalog() {
  const list = readJson(CATALOG_FILE, []);
  return Array.isArray(list) ? list.filter((m) => m && m.id && m.repo && m.file) : [];
}

function hfUrl(repo, file) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || /(^|\/)\.\.(\/|$)/.test(file)) throw new Error('Invalid model source');
  return 'https://huggingface.co/' + repo + '/resolve/main/' + file.split('/').map(encodeURIComponent).join('/');
}

// Catalog models live on Hugging Face, or on a GitHub release of their repo when the entry names one.
function sourceUrl({ repo, release }, file) {
  if (!release) return hfUrl(repo, file);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^[\w.-]+$/.test(release) || !/^[\w.-]+$/.test(file)) throw new Error('Invalid model source');
  return `https://github.com/${repo}/releases/download/${release}/${file}`;
}

// Guess what an imported model is good at from its name and metadata.
function inferTasks(name, meta) {
  const n = (name + ' ' + (meta && meta.name || '')).toLowerCase();
  if (/embed|bge|e5-|gte-|minilm|nomic/.test(n)) return ['embedding'];
  const t = ['chat'];
  if (/coder|code|starcoder|devstral|codestral|deepseek-coder/.test(n)) t.push('code');
  if (/math|mathstral|qwq|deepseek-r1|reason|thinking|r1-/.test(n)) t.push('reasoning', 'math');
  if (/vl|vision|llava|gemma-3|minicpm-v|pixtral|moondream/.test(n)) t.push('vision');
  if ((meta && meta.contextLength) >= 65536) t.push('long-context');
  return t;
}

function slug(s) { return String(s).toLowerCase().replace(/\.gguf$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'model'; }

class Models {
  constructor({ dir, downloads, log }) {
    this.dir = dir;
    this.downloads = downloads;
    this.log = log;
    this.regFile = path.join(dir, 'installed.json');
    this.catalogList = loadCatalog();
  }

  catalog() { return this.catalogList; }

  _reg() { return readJson(this.regFile, {}); }
  _save(reg) { writeJson(this.regFile, reg); }

  // Existing installs predate the per-file manifest. Reconstruct it only for the same catalog revision.
  _files(m) {
    if (m.source !== 'catalog') return [{ path: m.path, sha256: m.sha256 }];
    if (m.files?.length) return m.files;
    const c = this.catalogList.find(x => x.id === m.id && x.sha256 === m.sha256);
    const files = c?.parts?.length ? c.parts.map(p => ({ path: path.join(path.dirname(m.path), path.basename(p.file)), sha256: p.sha256 }))
      : [{ path: m.path, sha256: m.sha256 }];
    if (m.mmproj) files.push({ path: m.mmproj, sha256: c?.mmprojSha256 });
    return files;
  }

  installed() {
    const reg = this._reg();
    return Object.values(reg).map((m) => ({ ...m, missing: this._files(m).some(f => !fs.existsSync(f.path)) }));
  }

  get(id) { return this._reg()[id] || null; }

  // Starts downloading a catalog model (and its vision projector). Resolves when installed.
  async install(id) {
    const m = this.catalogList.find((x) => x.id === id);
    if (!m) throw new Error('Unknown model: ' + id);
    if (this.get(id) && !this.installed().find((x) => x.id === id).missing) return this.get(id);
    // Big models come as several GGUF files (model-00001-of-0000N.gguf …); llama.cpp loads the first and finds the rest.
    const files = m.parts && m.parts.length ? m.parts : [{ file: m.file, size: m.size, sha256: m.sha256 }];
    const need = files.reduce((a, f) => a + (f.size || 0), 0) + (m.mmprojSize || 0);
    const folder = path.join(this.dir, id);
    const jobs = files.map((f, i) => ({ url: sourceUrl(m, f.file), dest: path.join(folder, path.basename(f.file)), sha256: f.sha256, size: f.size, label: m.name + (files.length > 1 ? ` (part ${i + 1} of ${files.length})` : '') }));
    if (m.mmproj) jobs.push({ url: sourceUrl(m, m.mmproj), dest: path.join(folder, path.basename(m.mmproj)), sha256: m.mmprojSha256, size: m.mmprojSize, label: m.name + ' (vision)' });
    const pending = [];
    let remaining = 0;
    for (const j of jobs) {
      if (fs.existsSync(j.dest) && fs.statSync(j.dest).size === j.size && j.sha256 &&
          (await hashFile(j.dest)).digest('hex') === j.sha256) continue;
      const part = j.dest + '.part';
      const offset = fs.existsSync(part) ? fs.statSync(part).size : 0;
      remaining += offset <= j.size ? j.size - offset : j.size;
      pending.push(j);
    }
    const st = await fs.promises.statfs(fs.existsSync(this.dir) ? this.dir : os.homedir());
    const free = st.bavail * st.bsize;
    if (remaining && remaining * 1.02 + 512 * 1024 * 1024 > free) throw new Error('Not enough disk space: ' + (remaining / 1e9).toFixed(1) + ' GB left to download, ' + (free / 1e9).toFixed(1) + ' GB free');
    for (const j of pending) {
      const d = this.downloads.add({ id: 'model:' + id + ':' + path.basename(j.dest), ...j });
      await new Promise((resolve, reject) => {
        const onUpdate = (info) => { if (info.state === 'cancelled') { cleanup(); reject(new Error('Download cancelled')); } };
        const cleanup = () => { d.off('update', onUpdate); };
        d.on('update', onUpdate);
        d.once('done', () => { cleanup(); resolve(); });
        d.once('failed', (err) => { cleanup(); reject(new Error(err)); });
        d.start();
      });
    }
    const reg = this._reg();
    reg[id] = {
      id, name: m.name, family: m.family, tasks: m.tasks, tier: m.tier, params: m.params, quant: m.quant, license: m.license, openSource: !!m.openSource,
      files: jobs.map(j => ({ path: j.dest, sha256: j.sha256, size: j.size })),
      path: jobs[0].dest, mmproj: m.mmproj ? jobs[jobs.length - 1].dest : null, size: need, sha256: m.sha256, context: m.context, source: 'catalog', installedAt: new Date().toISOString(),
    };
    this._save(reg);
    this.log.add('models', 'Installed ' + m.name);
    return reg[id];
  }

  remove(id) {
    const reg = this._reg();
    const m = reg[id];
    if (!m) return false;
    // Only delete files OLLM downloaded into its own folder; imported files are just forgotten.
    const own = path.resolve(path.join(this.dir, id));
    if (m.source === 'catalog' && path.resolve(m.path).startsWith(own + path.sep)) fs.rmSync(own, { recursive: true, force: true });
    if (m.source === 'derived' && path.resolve(m.path).startsWith(path.resolve(this.dir) + path.sep)) fs.rmSync(m.path, { force: true });
    delete reg[id];
    this._save(reg);
    this.log.add('models', 'Removed ' + m.name + (m.source === 'catalog' ? ' (files deleted)' : ' (file kept on disk)'));
    return true;
  }

  // Registers a GGUF file you already have. copy=false keeps it where it is.
  import(file, { copy = false, mmproj = null, name = null } = {}) {
    if (!path.isAbsolute(file) || !fs.existsSync(file)) throw new Error('File not found');
    const meta = readMeta(file); // throws on a non-GGUF or corrupt header
    if (meta.isProjector) throw new Error('This is a vision projector (mmproj), not a model. Pick the model file and add the projector with it.');
    if (mmproj && !isGguf(mmproj)) throw new Error('The vision projector is not a GGUF file');
    const base = slug(name || meta.name || path.basename(file));
    const reg = this._reg();
    let id = base, n = 2;
    while (reg[id]) id = base + '-' + n++;
    let dest = file, destProj = mmproj;
    if (copy) {
      const folder = path.join(this.dir, id);
      fs.mkdirSync(folder, { recursive: true });
      dest = path.join(folder, path.basename(file));
      fs.copyFileSync(file, dest);
      if (mmproj) { destProj = path.join(folder, path.basename(mmproj)); fs.copyFileSync(mmproj, destProj); }
    }
    const tasks = inferTasks(path.basename(file), meta);
    if (mmproj && !tasks.includes('vision')) tasks.push('vision');
    reg[id] = { id, name: name || meta.name || path.basename(file), family: meta.arch, tasks, tier: null, params: meta.sizeLabel, quant: null, license: meta.license, openSource: null, path: dest, mmproj: destProj, size: meta.size, sha256: null, context: meta.contextLength, source: copy ? 'catalog' : 'import', installedAt: new Date().toISOString() };
    this._save(reg);
    this.log.add('models', 'Imported ' + reg[id].name + ' from ' + file);
    return reg[id];
  }

  // LoRA adapters (GGUF) attached to a model; llama-server applies enabled ones at the given scale.
  addAdapter(id, file) {
    const reg = this._reg();
    const m = reg[id];
    if (!m) throw new Error('Model not installed');
    if (file.includes(',')) throw new Error('Rename the adapter file or folder so its path has no commas');
    const meta = readMeta(file);
    if (!meta.isAdapter || meta.adapterType !== 'lora') throw new Error('This is not a LoRA adapter in GGUF format (convert it with llama.cpp\'s convert_lora_to_gguf.py)');
    if (meta.arch !== m.family && m.family) throw new Error(`The adapter is for "${meta.arch}" models, but ${m.name} is "${m.family}"`);
    m.adapters = (m.adapters || []).filter((a) => a.path !== file).concat({ name: path.basename(file, '.gguf'), path: file, scale: 1, enabled: true });
    this._save(reg);
    this.log.add('models', `Added LoRA ${path.basename(file)} to ${m.name}`);
    return m.adapters;
  }

  setAdapter(id, adapterPath, { scale, enabled }) {
    const reg = this._reg();
    const a = ((reg[id] || {}).adapters || []).find((x) => x.path === adapterPath);
    if (!a) throw new Error('Adapter not found');
    if (Number.isFinite(scale)) a.scale = Math.max(-2, Math.min(2, scale));
    if (typeof enabled === 'boolean') a.enabled = enabled;
    this._save(reg);
    return reg[id].adapters;
  }

  removeAdapter(id, adapterPath) {
    const reg = this._reg();
    if (!reg[id]) throw new Error('Model not installed');
    reg[id].adapters = (reg[id].adapters || []).filter((x) => x.path !== adapterPath);
    this._save(reg);
    return reg[id].adapters;
  }

  // Registers a model file OLLM produced itself (quantized or fine-tuned copies).
  registerDerived(baseId, file, suffix) {
    const reg = this._reg();
    const base = reg[baseId];
    const meta = readMeta(file);
    const id = slug(baseId + '-' + suffix);
    reg[id] = { ...base, id, name: base.name + ' (' + suffix + ')', path: file, mmproj: base.mmproj, size: meta.size, sha256: null, source: 'derived', derivedFrom: baseId, adapters: [], installedAt: new Date().toISOString() };
    this._save(reg);
    this.log.add('models', 'Created ' + reg[id].name);
    return reg[id];
  }

  // Checks an installed model against its known SHA-256 (catalog models only).
  async verify(id) {
    const m = this.get(id);
    if (!m) throw new Error('Not installed');
    const files = this._files(m);
    for (const f of files) {
      if (!fs.existsSync(f.path)) return { ok: false, reason: 'Missing ' + path.basename(f.path) + '. Install again to repair.' };
      if (f.size && fs.statSync(f.path).size !== f.size) return { ok: false, reason: 'Incomplete ' + path.basename(f.path) };
    }
    const meta = (() => { try { return readMeta(m.path); } catch (e) { return { error: e.message }; } })();
    if (meta.error) return { ok: false, reason: 'Header unreadable: ' + meta.error };
    let checked = 0;
    for (const f of files) {
      if (!f.sha256) continue;
      if ((await hashFile(f.path)).digest('hex') !== f.sha256) return { ok: false, reason: 'Checksum mismatch for ' + path.basename(f.path) + '. Remove and download the model again.' };
      checked++;
    }
    return { ok: true, reason: checked === files.length ? 'All ' + checked + ' file checksums match' : 'Header is valid. Checksums available for ' + checked + ' of ' + files.length + ' files.' };
  }

  // Finds GGUF files other local AI apps already downloaded, so they needn't be downloaded twice.
  discover() {
    const home = os.homedir();
    const roots = [
      path.join(home, '.lmstudio', 'models'), path.join(home, '.cache', 'lm-studio', 'models'),
      path.join(home, '.cache', 'huggingface', 'hub'), path.join(home, 'AppData', 'Local', 'nomic.ai', 'GPT4All'),
      path.join(home, 'jan', 'models'), path.join(home, 'AppData', 'Roaming', 'Jan', 'data', 'models'),
    ];
    const known = new Set(this.installed().map((m) => path.resolve(m.path)));
    const found = [];
    const walk = (dir, depth) => {
      if (depth < 0 || found.length > 200) return;
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p, depth - 1);
        else if (/\.gguf$/i.test(e.name) && !/mmproj/i.test(e.name) && !known.has(path.resolve(p))) {
          try { const st = fs.statSync(p); if (st.size > 10e6) found.push({ path: p, name: e.name, size: st.size, source: dir.includes('lm-studio') || dir.includes('.lmstudio') ? 'LM Studio' : dir.includes('huggingface') ? 'Hugging Face cache' : dir.includes('GPT4All') ? 'GPT4All' : 'Jan' }); } catch { /* ignore */ }
        }
      }
    };
    for (const r of roots) walk(r, 5);
    // Ollama keeps GGUF blobs without extension; its manifests name them.
    const om = path.join(process.env.OLLAMA_MODELS || path.join(home, '.ollama', 'models'));
    const mdir = path.join(om, 'manifests');
    const walkManifests = (dir, depth, parts) => {
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const p = path.join(dir, e.name);
        if (e.isDirectory() && depth > 0) walkManifests(p, depth - 1, [...parts, e.name]);
        else if (e.isFile()) {
          try {
            const man = JSON.parse(fs.readFileSync(p, 'utf8'));
            const layer = (man.layers || []).find((l) => l.mediaType === 'application/vnd.ollama.image.model');
            if (!layer || !/^sha256:[a-f0-9]{64}$/.test(layer.digest)) continue;
            const blob = path.join(om, 'blobs', layer.digest.replace(':', '-'));
            if (fs.existsSync(blob) && !known.has(path.resolve(blob)) && isGguf(blob)) found.push({ path: blob, name: parts.slice(-1)[0] + ':' + e.name, size: layer.size, source: 'Ollama' });
          } catch { /* not a manifest */ }
        }
      }
    };
    walkManifests(mdir, 4, []);
    return found;
  }

  // Catalog models ranked for this PC: those that fit first, starters first, then by task coverage.
  recommend(hw) {
    const t = hardware.tier(hw);
    const ti = TIERS.indexOf(t);
    const ram = hw.ram.totalBytes / 1e9;
    return this.catalogList.map((m) => {
      const fits = (m.minRamGB || 0) <= ram + 0.5 && TIERS.indexOf(m.tier) <= ti;
      const starter = !!(m.starter && m.tier === t) || !!m.starterEmbedding;
      return { ...m, fits, recommended: fits && starter };
    }).sort((a, b) => (b.recommended - a.recommended) || (b.fits - a.fits) || (TIERS.indexOf(b.tier) - TIERS.indexOf(a.tier)));
  }

  // The starter set for first launch: the tier's starter chat model and the starter embedding model.
  starterSet(hw) {
    const t = hardware.tier(hw);
    const chat = this.catalogList.find((m) => m.starter && m.tier === t) || this.catalogList.find((m) => m.starter);
    const emb = this.catalogList.find((m) => m.starterEmbedding);
    return [chat, emb].filter(Boolean);
  }
}

module.exports = { Models, loadCatalog, inferTasks, hfUrl, sourceUrl, TIERS };
