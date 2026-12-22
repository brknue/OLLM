'use strict';
// Local inference engine: installs the pinned llama.cpp build for this PC and runs llama-server
// processes on 127.0.0.1 with a random port and a random API key per process, so other programs
// on the machine cannot use the model server. Roles let a chat model and an embedding model run
// side by side; idle servers are stopped to give memory back.

const fs = require('fs');
const path = require('path');
const net = require('net');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { EventEmitter } = require('events');
const MANIFEST = require('../../catalog/engines.json');
const { readMeta } = require('./gguf');

const EXE = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';

function platformKey() { return process.platform + '-' + process.arch; }

function backendsForPlatform() { return Object.keys(MANIFEST.builds[platformKey()] || {}); }

// Some models carry an extra layer that guesses the next words. llama.cpp checks every guess, so answers stay as good and appear about 1.7 times as fast.
function draftArgs(modelPath) {
  try { return readMeta(modelPath).draftLayers ? ['--spec-type', 'draft-mtp', '--spec-draft-n-max', '3'] : []; } catch { return []; } // an unreadable file is reported when the engine loads it
}

function findFile(dir, name, depth = 4) {
  if (depth < 0 || !fs.existsSync(dir)) return null;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isFile() && e.name === name) return p;
  }
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { const f = findFile(path.join(dir, e.name), name, depth - 1); if (f) return f; }
  }
  return null;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

function extract(archive, dest) {
  // bsdtar ships with Windows 10 1803+ and handles .zip; GNU/BSD tar handles .tar.gz elsewhere.
  // On Windows use System32's bsdtar explicitly: a GNU tar earlier in PATH (Git) reads "C:" as a host.
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  fs.mkdirSync(dest, { recursive: true });
  return new Promise((resolve, reject) => execFile(tar, ['-xf', archive, '-C', dest], { windowsHide: true, timeout: 10 * 60000 },
    (err, _o, stderr) => (err ? reject(new Error('Could not unpack ' + path.basename(archive) + ': ' + String(stderr || err.message).trim())) : resolve())));
}

class Engine extends EventEmitter {
  constructor({ dir, downloads, log }) {
    super();
    this.dir = dir;
    this.downloads = downloads;
    this.log = log;
    this.instances = new Map(); // role -> instance
    this.idleTimer = setInterval(() => this._reapIdle(), 30000);
    this.idleTimer.unref();
  }

  buildDir(backend) { return path.join(this.dir, MANIFEST.tag + '-' + backend); }

  serverPath(backend) { return findFile(this.buildDir(backend), EXE); }

  status() {
    const installed = backendsForPlatform().filter((b) => this.serverPath(b));
    const running = [...this.instances.entries()].map(([role, i]) => ({ role, model: i.modelId, port: i.port, backend: i.backend, state: i.state, since: i.startedAt, lastUsed: i.lastUsed, pid: i.proc && i.proc.pid }));
    return { tag: MANIFEST.tag, available: backendsForPlatform(), installed, running, sizes: Object.fromEntries(backendsForPlatform().map((b) => [b, MANIFEST.builds[platformKey()][b].reduce((n, f) => n + f.size, 0)])) };
  }

  // Downloads (verified) and unpacks one backend. Resolves when llama-server is in place.
  async install(backend) {
    const files = (MANIFEST.builds[platformKey()] || {})[backend];
    if (!files) throw new Error('No ' + backend + ' build of llama.cpp for ' + platformKey());
    if (this.serverPath(backend)) return { backend, path: this.serverPath(backend) };
    const tmp = path.join(this.dir, '_downloads');
    for (const f of files) {
      const dest = path.join(tmp, f.name);
      if (!fs.existsSync(dest)) {
        const d = this.downloads.add({ id: 'engine:' + f.name, url: f.url, dest, sha256: f.sha256, size: f.size, label: 'Engine: ' + f.name });
        await new Promise((resolve, reject) => {
          d.once('done', resolve);
          d.on('update', (info) => { if (info.state === 'cancelled') reject(new Error('Engine download cancelled')); });
          d.once('failed', (err) => reject(new Error(err)));
          d.start();
        });
      }
    }
    const target = this.buildDir(backend);
    const staging = target + '.staging';
    fs.rmSync(staging, { recursive: true, force: true });
    for (const f of files) await extract(path.join(tmp, f.name), staging);
    // CUDA runtime DLLs must sit next to llama-server.exe.
    const exe = findFile(staging, EXE);
    if (!exe) throw new Error('llama-server is missing from the downloaded engine');
    const exeDir = path.dirname(exe);
    for (const e of fs.readdirSync(staging)) {
      const p = path.join(staging, e);
      if (fs.statSync(p).isFile() && /\.(dll|so[.\d]*)$/i.test(e) && staging !== exeDir) fs.renameSync(p, path.join(exeDir, e));
    }
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(staging, target);
    for (const f of files) fs.rmSync(path.join(tmp, f.name), { force: true });
    if (process.platform !== 'win32') fs.chmodSync(this.serverPath(backend), 0o755);
    this.log.add('engine', 'Installed llama.cpp ' + MANIFEST.tag + ' (' + backend + ')');
    this.emit('status', this.status());
    return { backend, path: this.serverPath(backend) };
  }

  remove(backend) {
    for (const [role, i] of this.instances) if (i.backend === backend) this.stop(role);
    fs.rmSync(this.buildDir(backend), { recursive: true, force: true });
    this.emit('status', this.status());
  }

  // Returns a running server for role with this model and these settings, starting it if needed.
  // opts: { backend, modelId, modelPath, mmprojPath, ctx, threads, batch, gpuLayers, fitTargetMiB, idleMinutes, embedding }
  async ensure(role, opts) {
    const cur = this.instances.get(role);
    const slots = Math.max(1, Math.min(4, Number(opts.parallel) || 1));
    const sig = JSON.stringify([opts.backend, opts.modelPath, opts.mmprojPath || '', opts.ctx, opts.threads, opts.batch, opts.gpuLayers, opts.fitTargetMiB, !!opts.embedding, opts.pooling || '', !!opts.rerank, opts.loras || [], slots]);
    if (cur && cur.sig === sig && cur.state !== 'stopped') {
      if (cur.ready) await cur.ready;
      cur.lastUsed = Date.now();
      return cur;
    }
    if (cur) await this.stop(role);
    return this._start(role, opts, sig);
  }

  async _start(role, opts, sig) {
    const exe = this.serverPath(opts.backend);
    if (!exe) throw new Error('The ' + opts.backend + ' engine is not installed');
    if (!fs.existsSync(opts.modelPath)) throw new Error('Model file not found: ' + opts.modelPath);
    const port = await freePort();
    const apiKey = crypto.randomBytes(24).toString('hex');
    const slots = Math.max(1, Math.min(4, Number(opts.parallel) || 1));
    const args = ['--host', '127.0.0.1', '--port', String(port), '-m', opts.modelPath, '--no-webui',
      // Each slot gets its own fixed share of the context (no -kvu): with a shared cache, two large parallel
      // workflow agents could starve each other and fail with "Context size has been exceeded".
      '-c', String((opts.ctx || 4096) * slots), '-t', String(opts.threads || 4), '-b', String(opts.batch || 512),
      '-ngl', String(opts.gpuLayers || 'auto'), '--fit-target', String(opts.fitTargetMiB || 1024), '-np', String(slots)];
    if (opts.mmprojPath) args.push('--mmproj', opts.mmprojPath);
    if (opts.embedding) args.push('--embeddings', '--pooling', opts.pooling || 'mean');
    if (opts.rerank) args.push('--reranking');
    // LoRA: load without applying, then set scales over HTTP (FNAME:SCALE is ambiguous with C:\ paths).
    const loras = (opts.loras || []).filter((l) => fs.existsSync(l.path) && !l.path.includes(','));
    if (!loras.length && !opts.embedding && !opts.rerank) args.push(...draftArgs(opts.modelPath));
    if (loras.length) args.push('--lora', loras.map((l) => l.path).join(','), '--lora-init-without-apply');
    // The key goes through the environment, not argv, so it doesn't show in process listings.
    const env = { ...process.env, LLAMA_API_KEY: apiKey, LLAMA_ARG_API_KEY: apiKey };
    const proc = spawn(exe, args, { cwd: path.dirname(exe), env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const inst = { role, proc, port, apiKey, baseUrl: 'http://127.0.0.1:' + port, modelId: opts.modelId, backend: opts.backend, sig, state: 'starting', startedAt: Date.now(), lastUsed: Date.now(), idleMinutes: opts.idleMinutes ?? 10, tail: [] };
    const keep = (buf) => { for (const line of String(buf).split(/\r?\n/)) if (line.trim()) { inst.tail.push(line); if (inst.tail.length > 60) inst.tail.shift(); } };
    proc.stdout.on('data', keep);
    proc.stderr.on('data', keep);
    this.instances.set(role, inst);
    this.emit('status', this.status());
    let exited = null;
    proc.on('exit', (code) => {
      exited = code;
      inst.state = 'stopped';
      if (this.instances.get(role) === inst) this.instances.delete(role);
      this.log.add('engine', `llama-server (${role}) exited with code ${code}`);
      this.emit('status', this.status());
    });
    inst.ready = (async () => {
      const deadline = Date.now() + 5 * 60000;
      while (Date.now() < deadline) {
        if (exited !== null) throw new Error(this._explain(inst.tail, exited));
        try {
          const r = await fetch(inst.baseUrl + '/health', { headers: { Authorization: 'Bearer ' + apiKey }, signal: AbortSignal.timeout(2000) });
          if (r.ok) {
            if (loras.length) {
              const set = await fetch(inst.baseUrl + '/lora-adapters', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey }, body: JSON.stringify(loras.map((l, id) => ({ id, scale: l.scale }))) });
              if (!set.ok) throw new Error('Could not apply the LoRA adapters (HTTP ' + set.status + ')');
            }
            inst.state = 'ready'; this.emit('status', this.status()); return inst;
          }
        } catch { /* not up yet */ }
        await new Promise((r) => setTimeout(r, 400));
      }
      proc.kill();
      throw new Error('The model took too long to load');
    })();
    try {
      await inst.ready;
    } catch (e) {
      this.log.add('engine', 'Start failed: ' + e.message);
      throw e;
    }
    this.log.add('engine', `Loaded ${opts.modelId} (${role}, ${opts.backend}, ctx ${opts.ctx})`);
    return inst;
  }

  _explain(tail, code) {
    const text = tail.join('\n');
    if (/out of memory|failed to allocate|cudaMalloc failed|ErrorOutOfDeviceMemory/i.test(text)) return 'Not enough memory to load this model. Try a smaller model, a shorter context or the Low Resource profile.';
    if (/invalid magic|failed to load model|gguf_init/i.test(text)) return 'The model file could not be read (it may be corrupted or unsupported). Verify or re-download it.';
    if (/cuda|nvcuda|ggml-cuda/i.test(text) && /error|failed/i.test(text)) return 'The GPU engine failed to start (driver problem?). OLLM can use the Vulkan or CPU engine instead.';
    const last = tail.filter((l) => /error|fail/i.test(l)).slice(-2).join(' ').slice(0, 300);
    return 'The engine stopped (code ' + code + ')' + (last ? ': ' + last : '');
  }

  touch(role) { const i = this.instances.get(role); if (i) i.lastUsed = Date.now(); }

  stop(role) {
    const i = this.instances.get(role);
    if (!i) return Promise.resolve();
    this.instances.delete(role);
    return new Promise((resolve) => {
      if (i.proc.exitCode !== null) return resolve();
      const t = setTimeout(() => { try { i.proc.kill('SIGKILL'); } catch { /* ignore */ } resolve(); }, 4000);
      i.proc.once('exit', () => { clearTimeout(t); resolve(); });
      try { i.proc.kill(); } catch { clearTimeout(t); resolve(); }
    }).then(() => this.emit('status', this.status()));
  }

  async stopAll() { await Promise.all([...this.instances.keys()].map((r) => this.stop(r))); }

  _reapIdle() {
    const now = Date.now();
    for (const [role, i] of this.instances) {
      if (i.busy || !i.idleMinutes) continue;
      if (now - i.lastUsed > i.idleMinutes * 60000) { this.log.add('engine', `Unloaded ${i.modelId} after ${i.idleMinutes} idle minutes`); this.stop(role); }
    }
  }
}

module.exports = { Engine, MANIFEST, platformKey, backendsForPlatform, freePort, _test: { findFile, draftArgs } };
