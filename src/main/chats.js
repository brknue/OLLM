'use strict';
// Conversations. Messages form a tree (parent links), so editing a message or regenerating a
// reply creates a sibling branch instead of losing the old one; `leaf` marks the branch shown.
// One file per conversation plus a small index for the sidebar and global search.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readSecure, writeSecure, readJson, writeJson } = require('./store');

const newId = () => crypto.randomBytes(8).toString('hex');

class Chats {
  constructor(dir) { this.dir = dir; this.indexFile = path.join(dir, 'index.json'); }
  _file(id) { if (!/^[a-f0-9]{16}$/.test(id)) throw new Error('Invalid conversation id'); return path.join(this.dir, id + '.json'); }
  _index() { return readJson(this.indexFile, {}); }
  _setIndex(c) {
    const idx = this._index();
    const last = this.thread(c).filter((m) => m.role === 'user' || m.role === 'assistant').slice(-1)[0];
    idx[c.id] = { id: c.id, title: c.title, created: c.created, updated: c.updated, pinned: !!c.pinned, project: c.project || null, preview: last ? String(last.content || '').slice(0, 120) : '' };
    writeJson(this.indexFile, idx);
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
    while (cur && c.messages[cur] && !guard.has(cur)) { guard.add(cur); out.unshift(c.messages[cur]); cur = c.messages[cur].parent; }
    return out;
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
    let cur = id;
    for (;;) {
      const kids = Object.values(c.messages).filter((x) => x.parent === cur).sort((a, b) => b.time.localeCompare(a.time));
      if (!kids.length) break;
      cur = kids[0].id;
    }
    c.leaf = cur;
    return c;
  }

  remove(id) {
    fs.rmSync(this._file(id), { force: true });
    const idx = this._index(); delete idx[id]; writeJson(this.indexFile, idx);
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
      if (e.title.toLowerCase().includes(q)) { out.push({ id: e.id, title: e.title, snippet: e.preview }); continue; }
      try {
        const c = this.get(e.id);
        const hit = Object.values(c.messages).find((m) => typeof m.content === 'string' && m.content.toLowerCase().includes(q));
        if (hit) { const i = hit.content.toLowerCase().indexOf(q); out.push({ id: e.id, title: e.title, snippet: hit.content.slice(Math.max(0, i - 60), i + 100) }); }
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
