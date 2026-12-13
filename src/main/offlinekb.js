'use strict';
// Offline knowledge base: compressed Wikipedia packs (ZIM files from the Kiwix project) served on
// 127.0.0.1 by kiwix-serve, so search and reading keep working with no internet. Packs and the
// server program are pinned and SHA-256 verified. Results use kiwix:// links that only this
// module can open.

const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { freePort, _test: { findFile } } = require('./engine');

const TOOLS = { name: 'kiwix-tools_win-x86_64-3.8.1.zip', url: 'https://master.download.kiwix.org/release/kiwix-tools/kiwix-tools_win-x86_64-3.8.1.zip', size: 18301924, sha256: 'fcd01ed2b93e9a68632c7863c83b9f66bf64406a66357be1df7b8b75596f3e45', license: 'GPL-3.0 (separate program)' };
const Z = 'https://mirror.download.kiwix.org/zim/wikipedia/';
const PACKS = [
  { id: 'wikipedia-top-mini', name: 'Wikipedia: top 50,000 articles (intro only)', file: 'wikipedia_en_top_mini_2026-09.zim', size: 296858160, sha256: '9e75b5f03b4ff61864772d811bd9715c9cdc27a429229abb779aaa3cc3aa8e05', note: 'Smallest. The most-read articles, first section each.' },
  { id: 'wikipedia-top-nopic', name: 'Wikipedia: top 50,000 articles (full text)', file: 'wikipedia_en_top_nopic_2026-09.zim', size: 2745850723, sha256: '8369b95b6b2179051b56ebed0d43fd3646020d03367eb03d7fc34d84090c501b', note: 'Full articles without pictures.' },
  { id: 'wikipedia-all-mini', name: 'Wikipedia: all 6.9 million articles (intro only)', file: 'wikipedia_en_all_mini_2026-09.zim', size: 14386799064, sha256: '350d8956ee3d7abe2839c464c3a983f93d6934a16c7f04b10715b49439dfd349', note: 'Every article, first section each.' },
  { id: 'wikipedia-all-nopic', name: 'Wikipedia: all articles (full text)', file: 'wikipedia_en_all_nopic_2026-06.zim', size: 52690706555, sha256: '441a56d9e05b2d98f8ae9acb7986a513ed47904d73852c92dc6b7d50baa122e5', note: 'All of English Wikipedia without pictures.' },
].map((p) => ({ ...p, url: Z + p.file, license: 'CC BY-SA 4.0 (Wikipedia content), packaged by Kiwix' }));

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));
const strip = (html) => decode(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<\/(p|div|h\d|li|tr|br)>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();

// kiwix-serve's search page lists results as <a href="/content/BOOK/PATH">Title</a> with a <cite> snippet.
function parseResults(html, base) {
  const out = [];
  const re = /<a href="(\/content\/[^"]+)">\s*([\s\S]*?)\s*<\/a>[\s\S]*?(?:<cite>([\s\S]*?)<\/cite>)?/g;
  let m;
  while ((m = re.exec(html))) out.push({ title: strip(m[2]) + ' (offline Wikipedia)', url: 'kiwix:/' + decodeURI(m[1]), snippet: strip(m[3] || '').slice(0, 300) });
  void base;
  return out;
}

class OfflineKb {
  constructor({ dir, downloads, log }) {
    Object.assign(this, { dir, downloads, log });
    this.proc = null; this.port = 0; this.starting = null;
  }
  _zims() { try { return fs.readdirSync(path.join(this.dir, 'packs')).filter((f) => f.endsWith('.zim')); } catch { return []; } }
  exe() { return findFile(path.join(this.dir, 'kiwix'), 'kiwix-serve.exe'); }
  status() {
    const have = new Set(this._zims());
    return { available: process.platform === 'win32', serverInstalled: !!this.exe(), running: !!this.proc, packs: PACKS.map((p) => ({ ...p, installed: have.has(p.file) })), ready: have.size > 0 && !!this.exe() };
  }
  ready() { return this._zims().length > 0 && !!this.exe(); }

  _get(id, url, dest, sha256, size, label) {
    if (fs.existsSync(dest)) return Promise.resolve(dest);
    const d = this.downloads.add({ id, url, dest, sha256, size, label });
    return new Promise((resolve, reject) => {
      d.once('done', () => resolve(dest)); d.once('failed', (e) => reject(new Error(e)));
      d.on('update', (i) => { if (i.state === 'cancelled') reject(new Error('Download cancelled')); });
      d.start();
    });
  }

  async install(packId) {
    if (process.platform !== 'win32') throw new Error('The offline knowledge base is prebuilt for Windows only');
    const pack = PACKS.find((p) => p.id === packId);
    if (!pack) throw new Error('Unknown knowledge pack');
    if (!this.exe()) {
      const zip = await this._get('kiwix:tools', TOOLS.url, path.join(this.dir, '_downloads', TOOLS.name), TOOLS.sha256, TOOLS.size, 'Kiwix offline reader');
      const dest = path.join(this.dir, 'kiwix');
      fs.mkdirSync(dest, { recursive: true });
      await new Promise((res, rej) => execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', dest], { windowsHide: true }, (e) => (e ? rej(new Error('Could not unpack Kiwix: ' + e.message)) : res())));
      fs.rmSync(zip, { force: true });
    }
    await this._get('kiwix:' + pack.id, pack.url, path.join(this.dir, 'packs', pack.file), pack.sha256, pack.size, pack.name);
    await this.stop();
    this.log.add('knowledge', 'Installed offline knowledge pack: ' + pack.name);
    return this.status();
  }

  async remove(packId) {
    const pack = PACKS.find((p) => p.id === packId);
    if (!pack) throw new Error('Unknown knowledge pack');
    await this.stop();
    fs.rmSync(path.join(this.dir, 'packs', pack.file), { force: true });
    return this.status();
  }

  async _ensure() {
    if (this.proc) return this.port;
    if (this.starting) return this.starting;
    this.starting = (async () => {
      const exe = this.exe(), zims = this._zims();
      if (!exe || !zims.length) throw new Error('No offline knowledge pack installed (Knowledge > Offline knowledge)');
      const port = await freePort();
      const p = spawn(exe, ['--address=127.0.0.1', '--port=' + port, ...zims.map((z) => path.join(this.dir, 'packs', z))], { windowsHide: true, stdio: 'ignore' });
      p.on('exit', () => { if (this.proc === p) { this.proc = null; this.port = 0; } });
      for (let i = 0; i < 60; i++) {
        try { const r = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1000) }); if (r.ok) break; } catch { /* starting */ }
        await new Promise((r) => setTimeout(r, 250));
      }
      this.proc = p; this.port = port;
      return port;
    })().finally(() => { this.starting = null; });
    return this.starting;
  }

  stop() { if (this.proc) { try { this.proc.kill(); } catch { /* ignore */ } this.proc = null; this.port = 0; } return Promise.resolve(); }

  async search(q, { count = 8, signal } = {}) {
    const port = await this._ensure();
    const u = new URL(`http://127.0.0.1:${port}/search`);
    u.searchParams.set('pattern', String(q).slice(0, 300)); u.searchParams.set('pageLength', String(count));
    const res = await fetch(u, { signal: signal || AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error('Offline search failed (HTTP ' + res.status + ')');
    return parseResults(await res.text()).slice(0, count);
  }

  async read(url, { signal } = {}) {
    const m = /^kiwix:\/(\/content\/.+)$/.exec(String(url));
    if (!m) throw new Error('Not an offline knowledge link');
    const port = await this._ensure();
    const res = await fetch(`http://127.0.0.1:${port}${encodeURI(m[1])}`, { signal: signal || AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error('Offline article not found');
    const html = await res.text();
    return { url, title: strip((/<title>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || ''), text: strip((/<body[^>]*>([\s\S]*)<\/body>/i.exec(html) || [])[1] || html) };
  }
}

module.exports = { OfflineKb, PACKS, TOOLS, parseResults, strip };
