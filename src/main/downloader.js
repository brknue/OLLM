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

function hashFile(file, signal) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file, { signal }).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve(h));
  });
}

class Download extends EventEmitter {
  constructor({ id, url, dest, sha256, size, label, fetchFn = fetch, idleMs = 120000 }) {
    super();
    if (!hostAllowed(url)) throw new Error('Download host is not allowed: ' + url);
    if (sha256 && !/^[a-f0-9]{64}$/.test(sha256)) throw new Error('Invalid SHA-256 for ' + label);
    Object.assign(this, { id, url, dest, sha256, size: size || 0, label: label || path.basename(dest), fetchFn });
    this.part = dest + '.part';
    this.idleMs = idleMs;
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
    if (['done','cancelled'].includes(this.state)) return;
    this.state = 'cancelled';
    if (this.active && this.controller) this.controller.abort();
    else this._cleanup();
    this.emit('update', this.info());
  }

  _cleanup() { try { fs.rmSync(this.part, { force: true }); } catch { /* ignore */ } }

  async start() {
    // A very fast Resume must wait for the previous writer to close the partial file.
    if (this.active) {
      if (!['paused', 'error'].includes(this.state)) return this.active;
      await this.active;
      return this.start();
    }
    if (!['queued','paused','error'].includes(this.state)) return;
    this.controller = new AbortController();
    this.state = 'running';
    this.timedOut = false;
    this.active = Promise.resolve().then(() => this._transfer()).finally(() => {
      clearTimeout(this.idleTimer); this.idleTimer = null;
      if (this.state === 'cancelled') this._cleanup();
      this.active = null;
    });
    return this.active;
  }

  async _transfer() {
    if (this.previous) { await this.previous; this.previous = null; }
    const { signal } = this.controller;
    if (signal.aborted) return;
    this.speed = 0;
    this.error = null;
    this.emit('update', this.info());
    try {
      fs.mkdirSync(path.dirname(this.dest), { recursive: true });
      signal.throwIfAborted();
      let offset = fs.existsSync(this.part) ? fs.statSync(this.part).size : 0;
      if (this.size && offset > this.size) { fs.unlinkSync(this.part); offset = 0; }
      this.received = offset;
      let hash = offset ? await hashFile(this.part, signal) : crypto.createHash('sha256');
      signal.throwIfAborted();
      if (!this.size || offset !== this.size) {
        // Time only network inactivity, never rehashing a large partial file.
        this.idleTimer = setTimeout(() => { this.timedOut = true; this.controller.abort(); }, this.idleMs);
        const res = await this._get(offset);
        this.idleTimer.refresh();
        signal.throwIfAborted();
        if (!res.ok) {
          if (res.status === 416 && offset) this._cleanup();
          throw new Error('HTTP ' + res.status + ' for ' + this.label);
        }
        if (offset && res.status === 200) {
          // A full response already contains every byte. Reuse it instead of fetching twice.
          fs.unlinkSync(this.part);
          offset = this.received = 0;
          hash = crypto.createHash('sha256');
        }
        const range = res.headers.get('content-range');
        if (res.status === 206 && range) {
          const m = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec(range);
          if (!m || +m[1] !== offset || +m[2] < offset || (m[3] !== '*' && this.size && +m[3] !== this.size)) {
            throw new Error('Unexpected download range for ' + this.label + '. Try again.');
          }
          if (!this.size && m[3] !== '*') this.size = +m[3];
        }
        const len = Number(res.headers.get('content-length') || 0);
        if (len && !this.size && !res.headers.get('content-encoding')) this.size = offset + len;
        if (!res.body) throw new Error('Empty download for ' + this.label);
        await this._pipe(res.body, hash);
      }
      signal.throwIfAborted();
      if (!this.received) throw new Error('Empty download for ' + this.label);
      this.state = 'verifying';
      this.emit('update', this.info());
      signal.throwIfAborted();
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
      this.controller.abort();
      if (this.state === 'paused') { this.emit('update', this.info()); return; }
      if (this.state === 'cancelled') { this._cleanup(); return; }
      this.state = 'error';
      this.error = this.timedOut ? 'No data received. Check your connection and resume the download.' : e && e.name === 'AbortError' ? 'Download interrupted' : String(e.message || e);
      this.emit('update', this.info());
      this.emit('failed', this.error);
    }
  }

  async _get(offset) {
    let url = this.url;
    for (let hop = 0; hop < 8; hop++) {
      this.controller.signal.throwIfAborted();
      if (!hostAllowed(url)) throw new Error('Redirected to a host that is not allowed: ' + new URL(url).hostname);
      const headers = { 'User-Agent': 'OLLM' };
      if (offset > 0) headers.Range = 'bytes=' + offset + '-';
      const res = await this.fetchFn(url, { headers, redirect: 'manual', signal: this.controller.signal });
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        await res.body?.cancel();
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
    const out = await fs.promises.open(this.part, 'a');
    let last = Date.now(), lastBytes = this.received;
    try {
      for await (const chunk of body) {
        if (this.state !== 'running') break;
        this.controller.signal.throwIfAborted();
        this.idleTimer?.refresh();
        if (this.size && this.received + chunk.length > this.size) throw new Error('Download exceeds expected size for ' + this.label);
        await out.writeFile(chunk);
        hash.update(chunk);
        this.received += chunk.length;
        const now = Date.now();
        if (now - last > 500) {
          this.speed = Math.round(((this.received - lastBytes) * 1000) / (now - last));
          last = now; lastBytes = this.received;
          this.emit('update', this.info());
        }
      }
    } finally {
      await out.close();
    }
  }
}

// Keeps all downloads in one place so the UI can list, pause, resume and cancel them.
class DownloadManager extends EventEmitter {
  constructor() { super(); this.items = new Map(); }
  add(opts) {
    const existing = this.items.get(opts.id);
    if (existing && ['running', 'queued', 'paused', 'verifying'].includes(existing.state)) return existing;
    const pending = existing?.active;
    const d = new Download(opts);
    if (pending) d.previous = pending;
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
