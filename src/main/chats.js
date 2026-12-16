'use strict';
// Conversations. Messages form a tree (parent links), so editing a message or regenerating a
// reply creates a sibling branch instead of losing the old one; `leaf` marks the branch shown.
// One file per conversation plus a small index for the sidebar and global search.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readSecure, writeSecure } = require('./store');

const newId = () => crypto.randomBytes(8).toString('hex');

class Chats {
  constructor(dir) { this.dir = dir; this.indexFile = path.join(dir, 'index.json'); }
  _file(id) { if (!/^[a-f0-9]{16}$/.test(id)) throw new Error('Invalid conversation id'); return path.join(this.dir, id + '.json'); }
  _index() {
    const idx = readSecure(this.indexFile, null);
    if (idx && typeof idx === 'object' && !Array.isArray(idx) &&
        Object.entries(idx).every(([id,c]) => /^[a-f0-9]{16}$/.test(id) && c?.id === id && typeof c.title === 'string')) return idx;
    // The sidebar is a cache. Recover only exact live filenames, never backups or symlinks.
    const rebuilt = {};
    if (!fs.existsSync(this.dir)) return rebuilt;
    for (const f of fs.readdirSync(this.dir, { withFileTypes: true })) {
      if (!f.isFile() || !/^[a-f0-9]{16}\.json$/.test(f.name)) continue;
      const id = f.name.slice(0,16);
      const c = readSecure(this._file(id), null);
      if (c?.id === id && typeof c.title === 'string' && c.messages && typeof c.messages === 'object') rebuilt[id] = this._entry(c);
    }
    if (Object.keys(rebuilt).length) writeSecure(this.indexFile, rebuilt);
    return rebuilt;
  }

  _entry(c) {
    const last = this.thread(c).filter((m) => m.role === 'user' || m.role === 'assistant').slice(-1)[0];
    return { id: c.id, title: c.title, created: c.created, updated: c.updated, pinned: !!c.pinned, project: c.project || null, preview: last ? String(last.content || '').slice(0, 120) : '' };
  }
  _setIndex(c) {
    const idx = this._index();
    idx[c.id] = this._entry(c);
    writeSecure(this.indexFile, idx);
  }

  list() { return Object.values(this._index()).sort((a, b) => (b.pinned - a.pinned) || String(b.updated).localeCompare(String(a.updated))); }

  create({ title = 'New chat', project = null } = {}) {
    const now = new Date().toISOString();
    const c = { id: newId(), title, created: now, updated: now, project, pinned: false, messages: {}, leaf: null, system: '' };
    this.save(c);
    return c;
  }

  get(id) { const c = readSecure(this._file(id), null); if (!c) throw new Error('Conversation not found'); return c; }

  save(c) { c.updated = new Date().toISOString(); writeSecure(this._file(c.id), c); this._setIndex(c); }

  // Messages on the current branch, oldest first.
  thread(c, leaf = c.leaf) {
    const out = [];
    let cur = leaf;
    const guard = new Set();
    while (cur && c.messages[cur] && !guard.has(cur)) { guard.add(cur); out.push(c.messages[cur]); cur = c.messages[cur].parent; }
    return out.reverse();
  }

  // A fork snapshots the selected path. Keep attachment and tool/result pairs together.
  fork(id, messageId) {
    const source = this.get(id);
    const selected = source.messages[messageId];
    if (!selected || selected.role !== 'assistant' || selected.toolCalls?.length)
      throw new Error('Choose a completed answer to branch from.');
    const now = new Date().toISOString();
    const c = { id: newId(), created: now, title: ('Branch · ' + source.title.replace(/^Branch · /, '')).slice(0, 200),
      project: source.project, pinned: false, system: source.system, leaf: messageId,
      messages: Object.fromEntries(this.thread(source, messageId).map(m => [m.id, m])) };
    this.save(c);
    return c.id;
  }

  append(c, msg, parent = c.leaf) {
    const m = { id: newId(), parent: parent || null, time: new Date().toISOString(), ...msg };
    c.messages[m.id] = m;
    c.leaf = m.id;
    return m;
  }

  siblings(c, id) {
    const m = c.messages[id];
    if (!m) return [];
    return Object.values(c.messages).filter((x) => x.parent === m.parent && x.role === m.role).sort((a, b) => a.time.localeCompare(b.time)).map((x) => x.id);
  }

  // Shows another branch: follows the newest descendants from the chosen message to a leaf.
  switchTo(c, id) {
    if (!c.messages[id]) throw new Error('Message not found');
    const next = new Map(), seen = new Set();
    for (const m of Object.values(c.messages)) {
      if (!next.has(m.parent) || m.time >= next.get(m.parent).time) next.set(m.parent, m);
    }
    let cur = id;
    while (next.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      cur = next.get(cur).id;
    }
    c.leaf = cur;
    return c;
  }

  remove(id) {
    fs.rmSync(this._file(id), { force: true });
    const idx = this._index(); delete idx[id]; writeSecure(this.indexFile, idx);
  }

  update(id, patch) {
    const c = this.get(id);
    if (typeof patch.title === 'string') c.title = patch.title.slice(0, 200) || 'Untitled';
    if (typeof patch.pinned === 'boolean') c.pinned = patch.pinned;
    if (patch.project === null || typeof patch.project === 'string') c.project = patch.project;
    if (typeof patch.system === 'string') c.system = patch.system.slice(0, 20000);
    this.save(c);
    return c;
  }

  // Full-text search across all conversations (titles and message text).
  search(q, limit = 50) {
    q = String(q || '').toLowerCase().trim();
    if (!q) return [];
    const out = [];
    for (const e of this.list()) {
      if (out.length >= limit) break;
      // Prefer a visible message. Other versions are labeled before switching branches.
      try {
        const c = this.get(e.id);
        const matches = m => (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string' && m.content.toLowerCase().includes(q);
        const visible = this.thread(c).reverse().find(matches);
        const hit = visible || Object.values(c.messages).reverse().find(matches);
        if (hit) {
          const i = hit.content.toLowerCase().indexOf(q);
          out.push({ id: e.id, title: e.title, messageId: hit.id, otherVersion: !visible,
            snippet: hit.content.slice(Math.max(0, i - 60), i + 100) });
        } else if (e.title.toLowerCase().includes(q)) out.push({ id: e.id, title: e.title, snippet: e.preview });
      } catch { /* unreadable file */ }
    }
    return out;
  }

  exportMarkdown(id) {
    const c = this.get(id);
    return `# ${c.title}\n\n` + this.thread(c).filter((m) => m.role !== 'tool').map((m) => `**${m.role === 'user' ? 'You' : 'OLLM' + (m.model ? ' (' + m.model + ')' : '')}**\n\n${m.content || ''}`).join('\n\n---\n\n');
  }
}

module.exports = { Chats };
