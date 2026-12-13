'use strict';
// Resumable, verified downloads (models, engines, updates).
// - Data goes to "<dest>.part"; a paused or interrupted download resumes with an HTTP Range request.
// - The SHA-256 is computed while streaming (the existing part is re-hashed on resume) and must
//   match the expected digest before the file is renamed into place. A mismatch deletes the part.
// - Only HTTPS hosts on the allow list are contacted, including after redirects.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const ALLOWED_HOSTS = [
  /^huggingface\.co$/, /^(?:[a-z0-9-]+\.)*hf\.co$/, /^cdn-lfs(?:-[a-z0-9]+)?\.huggingface\.co$/, /^cas-bridge\.xethub\.hf\.co$/,
  /^github\.com$/, /^objects\.githubusercontent\.com$/, /^release-assets\.githubusercontent\.com$/,
  /^(master|mirror)\.download\.kiwix\.org$/, // offline knowledge packs (Kiwix)
];

function hostAllowed(url) {
  let u;
  try { u = new URL(url); } catch { return false; }
  return u.protocol === 'https:' && !u.username && !u.password && ALLOWED_HOSTS.some((re) => re.test(u.hostname));
}

function hashFile(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve(h));
  });
}

class Download extends EventEmitter {
  constructor({ id, url, dest, sha256, size, label, fetchFn = fetch }) {
    super();
    if (!hostAllowed(url)) throw new Error('Download host is not allowed: ' + url);
    if (sha256 && !/^[a-f0-9]{64}$/.test(sha256)) throw new Error('Invalid SHA-256 for ' + label);
    Object.assign(this, { id, url, dest, sha256, size: size || 0, label: label || path.basename(dest), fetchFn });
    this.part = dest + '.part';
    this.received = 0;
    this.state = 'queued'; // queued | running | paused | verifying | done | error | cancelled
    this.error = null;
    this.controller = null;
    this.speed = 0;
  }

  info() {
    const { id, label, size, received, state, error, speed, dest } = this;
    return { id, label, size, received, state, error, speed, dest };
  }

  pause() {
    if (this.state !== 'running') return;
    this.state = 'paused';
    this.controller && this.controller.abort();
  }

  cancel() {
    const wasRunning = this.state === 'running';
    this.state = 'cancelled';
    if (wasRunning && this.controller) this.controller.abort();
    else this._cleanup();
    this.emit('update', this.info());
  }

  _cleanup() { try { fs.rmSync(this.part, { force: true }); } catch { /* ignore */ } }

  async start() {
    if (this.state === 'running' || this.state === 'done') return;
    this.state = 'running';
    this.error = null;
    this.emit('update', this.info());
    try {
      fs.mkdirSync(path.dirname(this.dest), { recursive: true });
      const hash = fs.existsSync(this.part) ? await hashFile(this.part) : crypto.createHash('sha256');
      let offset = fs.existsSync(this.part) ? fs.statSync(this.part).size : 0;
      this.controller = new AbortController();
      const res = await this._get(offset);
      if (offset > 0 && res.status === 200) { // server ignored Range: start over
        this.controller.abort();
        this._cleanup();
        return this._restart();
      }
      if (res.status === 416 && this.size && offset >= this.size) {
        // Already complete; fall through to verification.
      } else if (!res.ok) {
        throw new Error('HTTP ' + res.status + ' for ' + this.label);
      } else {
        const len = Number(res.headers.get('content-length') || 0);
        if (len && !this.size) this.size = offset + len;
        this.received = offset;
        await this._pipe(res.body, hash);
      }
      if (this.state !== 'running') return; // paused or cancelled mid-stream
      this.state = 'verifying';
      this.emit('update', this.info());
      if (this.size && fs.statSync(this.part).size !== this.size) throw new Error('Size mismatch for ' + this.label + ' (download incomplete)');
      const digest = hash.digest('hex');
      if (this.sha256 && digest !== this.sha256) {
        this._cleanup();
        throw new Error('Checksum mismatch for ' + this.label + ': the file was corrupted or altered and has been deleted');
      }
      fs.renameSync(this.part, this.dest);
      this.state = 'done';
      this.emit('update', this.info());
      this.emit('done', { digest });
    } catch (e) {
      if (this.state === 'paused') { this.emit('update', this.info()); return; }
      if (this.state === 'cancelled') { this._cleanup(); return; }
      this.state = 'error';
      this.error = e && e.name === 'AbortError' ? 'Download interrupted' : String(e.message || e);
      this.emit('update', this.info());
      this.emit('failed', this.error);
    }
  }

  async _restart() { this.state = 'queued'; return this.start(); }

  async _get(offset) {
    let url = this.url;
    for (let hop = 0; hop < 8; hop++) {
      if (!hostAllowed(url)) throw new Error('Redirected to a host that is not allowed: ' + new URL(url).hostname);
      const headers = { 'User-Agent': 'OLLM' };
      if (offset > 0) headers.Range = 'bytes=' + offset + '-';
      const res = await this.fetchFn(url, { headers, redirect: 'manual', signal: this.controller.signal });
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = res.headers.get('location');
        if (!loc) throw new Error('Redirect without location');
        url = new URL(loc, url).toString();
        continue;
      }
      return res;
    }
    throw new Error('Too many redirects');
  }

  async _pipe(body, hash) {
    const out = fs.createWriteStream(this.part, { flags: 'a' });
    let last = Date.now(), lastBytes = this.received;
    try {
      for await (const chunk of body) {
        if (this.state !== 'running') break;
        hash.update(chunk);
        if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
        this.received += chunk.length;
        const now = Date.now();
        if (now - last > 500) {
          this.speed = Math.round(((this.received - lastBytes) * 1000) / (now - last));
          last = now; lastBytes = this.received;
          this.emit('update', this.info());
        }
      }
    } finally {
      await new Promise((r) => out.end(r));
    }
  }
}

// Keeps all downloads in one place so the UI can list, pause, resume and cancel them.
class DownloadManager extends EventEmitter {
  constructor() { super(); this.items = new Map(); }
  add(opts) {
    const existing = this.items.get(opts.id);
    if (existing && ['running', 'queued', 'verifying'].includes(existing.state)) return existing;
    const d = new Download(opts);
    this.items.set(d.id, d);
    d.on('update', (info) => this.emit('update', info));
    return d;
  }
  get(id) { return this.items.get(id); }
  list() { return [...this.items.values()].map((d) => d.info()); }
  pause(id) { const d = this.items.get(id); d && d.pause(); }
  resume(id) { const d = this.items.get(id); if (d && ['paused', 'error'].includes(d.state)) d.start(); }
  cancel(id) { const d = this.items.get(id); d && d.cancel(); }
  clearFinished() { for (const [id, d] of this.items) if (['done', 'cancelled'].includes(d.state)) this.items.delete(id); }
}

module.exports = { Download, DownloadManager, hostAllowed, hashFile };
