'use strict';
// Extensions: Model Context Protocol (MCP) servers and Skills.
//
// MCP: OLLM is an MCP client over stdio (JSON-RPC 2.0, newline-delimited). A server is a program
// you add (command + arguments); nothing runs until you enable it. Its tools appear to the agent
// as "mcp__<server>__<tool>" and go through the permission system: each server is "ask" (default),
// "allow" or "deny". Servers run as separate processes without OLLM's privileges or API keys.
//
// Skills: folders with a SKILL.md (YAML-ish front matter: name, description; then instructions),
// the same layout other agent tools use. Enabled skills are listed to the agent, which can load
// one with the use_skill tool. Skills are text only; they never run code by themselves.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { readJson, writeJson } = require('./store');

const PROTOCOL = '2025-06-18';

class McpClient extends EventEmitter {
  constructor(conf, log) { super(); this.conf = conf; this.log = log; this.proc = null; this.nextId = 1; this.pending = new Map(); this.tools = []; this.buf = ''; this.stderr = []; }

  async start() {
    const { command, args = [], env = {}, cwd } = this.conf;
    // Child gets a minimal environment: no OLLM secrets, just PATH and what the user configured.
    const base = {};
    for (const k of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'ProgramFiles', 'ComSpec', 'PATHEXT']) if (process.env[k]) base[k] = process.env[k];
    this.proc = spawn(command, args, { cwd: cwd || undefined, env: { ...base, ...env }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], shell: process.platform === 'win32' && /\.(cmd|bat)$|^(npx|uvx|npm)$/i.test(command) });
    this.proc.stdout.on('data', (d) => this._data(d));
    this.proc.stderr.on('data', (d) => { this.stderr.push(String(d)); if (this.stderr.length > 50) this.stderr.shift(); });
    this.proc.on('exit', (code) => { for (const p of this.pending.values()) p.reject(new Error('MCP server exited (' + code + '): ' + this.stderr.join('').slice(-300))); this.pending.clear(); this.proc = null; this.emit('exit', code); });
    this.proc.on('error', (e) => { for (const p of this.pending.values()) p.reject(e); this.pending.clear(); });
    const init = await this.request('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'OLLM', version: '0.1.0' } }, 60000);
    this.notify('notifications/initialized', {});
    this.serverInfo = init.serverInfo || {};
    const list = await this.request('tools/list', {});
    this.tools = (list.tools || []).filter((t) => t && /^[\w.-]{1,64}$/.test(t.name));
    return this.tools;
  }

  _data(d) {
    this.buf += String(d);
    if (this.buf.length > 20 * 1024 * 1024) { this.stop(); return; }
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (!line) continue;
      let msg; try { msg = JSON.parse(line); } catch { continue; }
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id); this.pending.delete(msg.id); clearTimeout(p.timer);
        if (msg.error) p.reject(new Error('MCP error: ' + (msg.error.message || JSON.stringify(msg.error)))); else p.resolve(msg.result);
      } else if (msg.method && msg.id !== undefined) {
        // Server-to-client requests (sampling, roots, elicitation) are declined: OLLM grants no extra capabilities.
        this._send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Not supported by OLLM' } });
      }
    }
  }

  _send(obj) { if (this.proc) this.proc.stdin.write(JSON.stringify(obj) + '\n'); }
  notify(method, params) { this._send({ jsonrpc: '2.0', method, params }); }
  request(method, params, timeout = 120000) {
    if (!this.proc) return Promise.reject(new Error('MCP server is not running'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('MCP server did not answer in time')); }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      this._send({ jsonrpc: '2.0', id, method, params });
    });
  }
  async callTool(name, args) {
    const r = await this.request('tools/call', { name, arguments: args || {} });
    const text = (r.content || []).map((c) => (c.type === 'text' ? c.text : c.type === 'image' ? '[image]' : c.type === 'resource' ? (c.resource && c.resource.text) || '[resource]' : '')).join('\n');
    if (r.isError) throw new Error(text || 'Tool failed');
    return text;
  }
  stop() { if (this.proc) { try { this.proc.kill(); } catch { /* gone */ } this.proc = null; } }
}

// Curated, well-known MCP servers (official reference servers). Suggested, never installed silently.
const MCP_SUGGESTIONS = [
  { id: 'filesystem', name: 'Filesystem', command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '<folder>'], needs: 'Node.js', note: 'Read and write files in folders you name (official reference server).', url: 'https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem' },
  { id: 'memory', name: 'Knowledge graph memory', command: 'npx', args: ['-y', '@modelcontextprotocol/server-memory'], needs: 'Node.js', note: 'Entities and relations the agent can store and query.', url: 'https://github.com/modelcontextprotocol/servers/tree/main/src/memory' },
  { id: 'sequential-thinking', name: 'Sequential thinking', command: 'npx', args: ['-y', '@modelcontextprotocol/server-sequential-thinking'], needs: 'Node.js', note: 'Structured step-by-step problem solving.', url: 'https://github.com/modelcontextprotocol/servers/tree/main/src/sequentialthinking' },
  { id: 'fetch', name: 'Fetch', command: 'uvx', args: ['mcp-server-fetch'], needs: 'Python uv', note: 'Fetch web pages as Markdown.', url: 'https://github.com/modelcontextprotocol/servers/tree/main/src/fetch' },
  { id: 'git', name: 'Git', command: 'uvx', args: ['mcp-server-git', '--repository', '<folder>'], needs: 'Python uv', note: 'Read and work with a git repository.', url: 'https://github.com/modelcontextprotocol/servers/tree/main/src/git' },
  { id: 'time', name: 'Time', command: 'uvx', args: ['mcp-server-time'], needs: 'Python uv', note: 'Current time and time zone conversion.', url: 'https://github.com/modelcontextprotocol/servers/tree/main/src/time' },
];

function parseSkill(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  const meta = {};
  if (m) for (const line of m[1].split(/\r?\n/)) { const kv = /^([\w-]+):\s*(.*)$/.exec(line); if (kv) meta[kv[1]] = kv[2].replace(/^["']|["']$/g, '').trim(); }
  return { name: meta.name || null, description: meta.description || '', body: (m ? m[2] : text).trim() };
}

class Extensions {
  constructor({ dir, builtinSkillsDir, libraryDir, libraryIndex, log }) {
    this.dir = dir; this.builtin = builtinSkillsDir; this.libraryDir = libraryDir; this.libraryIndex = libraryIndex || { skills: [] }; this.log = log;
    this.file = path.join(dir, 'extensions.json');
    this.clients = new Map();
  }
  _conf() { return readJson(this.file, { mcp: {}, skills: {} }); }
  _save(c) { writeJson(this.file, c); }

  // ---------- MCP ----------
  listMcp() {
    const c = this._conf();
    return Object.entries(c.mcp).map(([id, s]) => { const cl = this.clients.get(id); return { id, ...s, env: Object.keys(s.env || {}), running: !!(cl && cl.proc), tools: cl ? cl.tools.map((t) => ({ name: t.name, description: t.description })) : [] }; });
  }
  addMcp({ id, command, args, env, cwd, permission }) {
    if (!/^[a-z0-9-]{1,32}$/.test(id || '')) throw new Error('Server id: 1–32 lowercase letters, digits or dashes');
    if (typeof command !== 'string' || !command.trim() || command.length > 500) throw new Error('Enter the command that starts the server');
    if (!Array.isArray(args) || args.some((a) => typeof a !== 'string' || a.length > 2000)) throw new Error('Invalid arguments');
    if (args.some((a) => a === '<folder>')) throw new Error('Replace <folder> with a real folder path');
    const c = this._conf();
    c.mcp[id] = { command: command.trim(), args, env: env && typeof env === 'object' ? env : {}, cwd: cwd || '', permission: ['ask', 'allow', 'deny'].includes(permission) ? permission : 'ask', enabled: false, addedAt: new Date().toISOString() };
    this._save(c);
    this.log.add('extensions', `Added MCP server ${id}: ${command} ${args.join(' ')}`);
  }
  removeMcp(id) { this.stopMcp(id); const c = this._conf(); delete c.mcp[id]; this._save(c); this.log.add('extensions', 'Removed MCP server ' + id); }
  setMcp(id, patch) {
    const c = this._conf();
    if (!c.mcp[id]) throw new Error('Unknown server');
    if (patch.permission && ['ask', 'allow', 'deny'].includes(patch.permission)) c.mcp[id].permission = patch.permission;
    if (typeof patch.enabled === 'boolean') c.mcp[id].enabled = patch.enabled;
    this._save(c);
    if (patch.enabled === false) this.stopMcp(id);
  }
  async startMcp(id) {
    const s = this._conf().mcp[id];
    if (!s) throw new Error('Unknown server');
    this.stopMcp(id);
    const cl = new McpClient(s, this.log);
    this.clients.set(id, cl);
    cl.on('exit', () => this.log.add('extensions', 'MCP server ' + id + ' stopped'));
    try {
      const tools = await cl.start();
      this.log.add('extensions', `Started MCP server ${id} with ${tools.length} tools`);
      this.setMcp(id, { enabled: true });
      return tools.map((t) => ({ name: t.name, description: t.description }));
    } catch (e) { cl.stop(); this.clients.delete(id); throw new Error('Could not start ' + id + ': ' + e.message); }
  }
  stopMcp(id) { const cl = this.clients.get(id); if (cl) { cl.stop(); this.clients.delete(id); } }
  stopAll() { for (const id of [...this.clients.keys()]) this.stopMcp(id); }
  async startEnabled() { for (const [id, s] of Object.entries(this._conf().mcp)) if (s.enabled) await this.startMcp(id).catch((e) => this.log.add('error', e.message)); }

  // Tool schemas for the agent, and the permission level for each.
  mcpTools() {
    const c = this._conf();
    const out = [];
    for (const [id, cl] of this.clients) {
      const perm = (c.mcp[id] || {}).permission || 'ask';
      if (perm === 'deny' || !cl.proc) continue;
      for (const t of cl.tools) out.push({ name: `mcp__${id}__${t.name}`.slice(0, 64), server: id, tool: t.name, permission: perm, schema: { type: 'function', function: { name: `mcp__${id}__${t.name}`.slice(0, 64), description: `[MCP ${id}] ${String(t.description || '').slice(0, 900)}`, parameters: t.inputSchema && t.inputSchema.type === 'object' ? t.inputSchema : { type: 'object', properties: {} } } } });
    }
    return out;
  }
  callMcp(server, tool, args) { const cl = this.clients.get(server); if (!cl) throw new Error('MCP server ' + server + ' is not running'); return cl.callTool(tool, args); }

  // ---------- Skills ----------
  _skillDirs() {
    const out = [];
    for (const [root, source] of [[this.builtin, 'built-in'], [path.join(this.dir, 'skills'), 'installed']]) {
      if (!root || !fs.existsSync(root)) continue;
      for (const e of fs.readdirSync(root, { withFileTypes: true })) if (e.isDirectory() && fs.existsSync(path.join(root, e.name, 'SKILL.md'))) out.push({ dir: path.join(root, e.name), folder: e.name, source });
    }
    return out;
  }
  listSkills() {
    const enabled = this._conf().skills;
    return this._skillDirs().map((s) => {
      const p = parseSkill(fs.readFileSync(path.join(s.dir, 'SKILL.md'), 'utf8'));
      const id = (p.name || s.folder).toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 64);
      return { id, name: p.name || s.folder, description: p.description, source: s.source, dir: s.dir, enabled: enabled[id] !== false };
    });
  }
  getSkill(id) {
    const s = this.listSkills().find((x) => x.id === id && x.enabled);
    if (!s) throw new Error('No enabled skill named ' + id);
    return parseSkill(fs.readFileSync(path.join(s.dir, 'SKILL.md'), 'utf8')).body.slice(0, 40000);
  }
  setSkill(id, enabled) { const c = this._conf(); c.skills[id] = !!enabled; this._save(c); }
  // Copies a skill folder (SKILL.md plus text files, no executables) into OLLM's skills folder.
  installSkill(src) {
    const md = path.join(src, 'SKILL.md');
    if (!fs.existsSync(md)) throw new Error('That folder has no SKILL.md');
    const p = parseSkill(fs.readFileSync(md, 'utf8'));
    const folder = (p.name || path.basename(src)).toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 64);
    const dest = path.join(this.dir, 'skills', folder);
    fs.mkdirSync(dest, { recursive: true });
    let copied = 0, skipped = 0;
    const walk = (from, to, depth) => {
      if (depth > 4) return;
      for (const e of fs.readdirSync(from, { withFileTypes: true })) {
        const a = path.join(from, e.name), b = path.join(to, e.name);
        if (e.isDirectory()) { fs.mkdirSync(b, { recursive: true }); walk(a, b, depth + 1); }
        else if (/\.(md|txt|json|ya?ml|csv)$/i.test(e.name) && fs.statSync(a).size < 2e6) { fs.copyFileSync(a, b); copied++; }
        else skipped++;
      }
    };
    walk(src, dest, 0);
    this.log.add('extensions', `Installed skill ${folder} (${copied} files${skipped ? ', ' + skipped + ' non-text files skipped' : ''})`);
    return { id: folder, copied, skipped };
  }
  // ---------- skill library (100 skills shipped with OLLM, installed on request) ----------
  library() {
    const have = new Set(this.listSkills().map((s) => s.id));
    return this.libraryIndex.skills.map((s) => ({ rank: s.rank, name: s.name, description: s.description, category: s.category, source: s.source, installed: have.has(s.name) }));
  }
  // Installs the top `count` library skills by rank (or the given names); returns how many were new.
  installLibrary({ count, names } = {}) {
    if (!this.libraryDir) throw new Error('No skill library');
    const want = names && names.length ? this.libraryIndex.skills.filter((s) => names.includes(s.name)) : this.libraryIndex.skills.slice(0, Math.max(0, Math.min(200, Number(count) || 0)));
    const have = new Set(this.listSkills().map((s) => s.id));
    let added = 0;
    for (const s of want) {
      if (have.has(s.name)) continue;
      const dest = path.join(this.dir, 'skills', s.name);
      fs.mkdirSync(dest, { recursive: true });
      fs.copyFileSync(path.join(this.libraryDir, s.name, 'SKILL.md'), path.join(dest, 'SKILL.md'));
      added++;
    }
    if (added) this.log.add('extensions', `Installed ${added} skills from the library`);
    return { added, total: this.listSkills().length };
  }
  // The guidance text of an enabled skill, shortened for small models.
  skillGuidance(id, maxChars = 2500) {
    const s = this.listSkills().find((x) => x.id === id && x.enabled);
    if (!s) return '';
    const body = parseSkill(fs.readFileSync(path.join(s.dir, 'SKILL.md'), 'utf8')).body.replace(/<!--[\s\S]*?-->/g, '').trim();
    return body.length > maxChars ? body.slice(0, body.lastIndexOf('\n', maxChars) > maxChars * 0.6 ? body.lastIndexOf('\n', maxChars) : maxChars) + '\n…' : body;
  }

  removeSkill(id) {
    const s = this.listSkills().find((x) => x.id === id);
    if (!s || s.source !== 'installed') throw new Error('Only installed skills can be removed');
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
}

module.exports = { Extensions, McpClient, MCP_SUGGESTIONS, parseSkill };
