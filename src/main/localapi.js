'use strict';
// Opt-in local API: an OpenAI-compatible endpoint on 127.0.0.1 so other programs on this PC can
// use OLLM's models (including "auto" routing). Every request needs the key shown in Settings.
// Requests are forwarded to the managed llama-server; nothing goes online.

const http = require('http');
const crypto = require('crypto');
const { classify } = require('./router');

const MAX_BODY = 20 * 1024 * 1024;

function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

class LocalApi {
  // deps: { assistant, models, router, log, getKey() }
  constructor(deps) { Object.assign(this, deps); this.server = null; this.port = null; }

  status() { return { running: !!this.server, port: this.port, url: this.server ? `http://127.0.0.1:${this.port}/v1` : null }; }

  start(port) {
    if (this.server) return Promise.resolve(this.status());
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Port must be between 1024 and 65535');
    const server = http.createServer((req, res) => this._handle(req, res).catch((e) => this._json(res, 500, { error: { message: String(e.message || e) } })));
    return new Promise((resolve, reject) => {
      server.once('error', (e) => reject(new Error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use` : e.message)));
      server.listen(port, '127.0.0.1', () => { this.server = server; this.port = port; this.log.add('localapi', `Local API started on 127.0.0.1:${port}`); resolve(this.status()); });
    });
  }

  stop() {
    if (!this.server) return;
    this.server.close(); this.server = null; this.log.add('localapi', 'Local API stopped');
  }

  _json(res, code, obj) {
    if (res.headersSent) { res.end(); return; }
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(obj));
  }

  _body(req) {
    return new Promise((resolve, reject) => {
      const chunks = []; let n = 0;
      req.on('data', (c) => { n += c.length; if (n > MAX_BODY) { reject(new Error('Request too large')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new Error('Body is not valid JSON')); } });
      req.on('error', reject);
    });
  }

  _entry(model, messages) {
    const installed = this.models.installed().filter((m) => !m.missing);
    const id = String(model || 'auto').replace(/^local:/, '');
    if (id === 'auto') {
      const last = [...(messages || [])].reverse().find((m) => m.role === 'user');
      const text = last ? (typeof last.content === 'string' ? last.content : (last.content || []).map((p) => p.text || '').join(' ')) : '';
      const images = last && Array.isArray(last.content) ? last.content.filter((p) => p.type === 'image_url').length : 0;
      const pick = this.router.pick(classify(text, { images }), installed);
      if (!pick) throw new Error('No suitable model is installed in OLLM');
      return pick.model;
    }
    const e = installed.find((m) => m.id === id || m.name === id);
    if (!e) throw new Error('Unknown model "' + id + '". GET /v1/models lists the installed ones.');
    return e;
  }

  async _handle(req, res) {
    // Browsers send an Origin header; websites must not use the API even if they guess the key.
    if (req.headers.origin) return this._json(res, 403, { error: { message: 'Requests from web pages are not allowed' } });
    const auth = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!auth || !safeEqual(auth, this.getKey())) return this._json(res, 401, { error: { message: 'Missing or wrong API key (see OLLM Settings > Local API)' } });
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/v1/models') {
      const data = [{ id: 'auto', object: 'model', owned_by: 'ollm' }, ...this.models.installed().filter((m) => !m.missing).map((m) => ({ id: m.id, object: 'model', owned_by: 'ollm', name: m.name, tasks: m.tasks }))];
      return this._json(res, 200, { object: 'list', data });
    }
    if (req.method !== 'POST' || !['/v1/chat/completions', '/v1/embeddings'].includes(url.pathname)) return this._json(res, 404, { error: { message: 'Not found' } });
    const body = await this._body(req);
    if (url.pathname === '/v1/embeddings') {
      const embed = this.assistant.embedder();
      if (!embed) return this._json(res, 400, { error: { message: 'No embedding model is installed' } });
      const input = Array.isArray(body.input) ? body.input.map(String) : [String(body.input || '')];
      const vecs = await embed(input.slice(0, 256));
      return this._json(res, 200, { object: 'list', data: vecs.map((v, i) => ({ object: 'embedding', index: i, embedding: v })), model: 'ollm-embedding' });
    }
    if (!Array.isArray(body.messages) || !body.messages.length) return this._json(res, 400, { error: { message: 'messages is required' } });
    let entry;
    try { entry = this._entry(body.model, body.messages); } catch (e) { return this._json(res, 400, { error: { message: e.message } }); }
    const needVision = body.messages.some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url'));
    const inst = await this.assistant.localServer(entry, 'chat', needVision);
    this.log.add('localapi', `${entry.name}: chat request (${body.messages.length} messages${body.stream ? ', streaming' : ''})`);
    inst.busy = true;
    try {
      const upstream = await fetch(inst.baseUrl + '/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + inst.apiKey }, body: JSON.stringify({ ...body, model: entry.id }) });
      res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'application/json' });
      for await (const chunk of upstream.body) res.write(chunk);
      res.end();
    } finally { inst.busy = false; inst.lastUsed = Date.now(); }
  }
}

module.exports = { LocalApi, safeEqual };
