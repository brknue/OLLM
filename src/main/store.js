'use strict';
// Small persistence helpers shared by every main-process module.
// - JSON files are written atomically (temp file + rename) so a crash never leaves half a file.
// - The activity log is JSON lines with secrets redacted before anything touches disk.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code && e.code !== 'ENOENT') throw e;
    if (e.code !== 'ENOENT' && fs.existsSync(file)) {
      // Keep the unreadable file for inspection instead of silently overwriting it later.
      try { fs.renameSync(file, file + '.corrupt-' + Date.now()); } catch { /* ignore */ }
    }
    return typeof fallback === 'function' ? fallback() : fallback;
  }
}

function writeJson(file, data) {
  atomicWrite(file, JSON.stringify(data, null, 1));
}

function atomicWrite(file, contents) {
  ensureDir(path.dirname(file));
  const tmp = file + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  try {
    fs.writeFileSync(tmp, contents, { flag: 'wx', mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch (e) {
    if (e.code !== 'EEXIST') { try { fs.rmSync(tmp, { force: true }); } catch { /* report original failure */ } }
    throw e;
  }
}

// Patterns for values that must never be written to logs or shown in error messages.
const SECRET_PATTERNS = [
  /sk-ant-[A-Za-z0-9_-]{10,}/g,
  /sk-(?:proj-|or-v1-)?[A-Za-z0-9_-]{16,}/g,
  /gsk_[A-Za-z0-9]{16,}/g,
  /hf_[A-Za-z0-9]{16,}/g,
  /AIza[0-9A-Za-z_-]{20,}/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /xox[abpr]-[A-Za-z0-9-]{10,}/g,
  /(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi,
  /((?:api[_-]?key|token|password|secret)["']?\s*[:=]\s*["']?)[^\s"',]{6,}/gi,
];

function redact(text) {
  let s = String(text);
  for (const re of SECRET_PATTERNS) {
    s = s.replace(re, (m, prefix) => (typeof prefix === 'string' && m.startsWith(prefix) ? prefix + '[redacted]' : '[redacted]'));
  }
  return s;
}

class ActivityLog {
  constructor(file, max = 2000) {
    this.file = file;
    this.max = max;
    this.listeners = new Set();
  }
  add(kind, detail, extra = {}) {
    const entry = { t: new Date().toISOString(), kind: String(kind), detail: redact(detail).slice(0, 4000), ...extra };
    try {
      ensureDir(path.dirname(this.file));
      fs.appendFileSync(this.file, JSON.stringify(entry) + '\n');
    } catch { /* logging must never break the app */ }
    for (const fn of this.listeners) { try { fn(entry); } catch { /* ignore */ } }
    return entry;
  }
  recent(n = 300) {
    try {
      const lines = fs.readFileSync(this.file, 'utf8').trim().split('\n');
      if (lines.length > this.max * 2) fs.writeFileSync(this.file, lines.slice(-this.max).join('\n') + '\n');
      return lines.slice(-n).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    } catch { return []; }
  }
  onEntry(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
}

// Optional encryption at rest for conversations and memory, using the OS key store (DPAPI on
// Windows). Encrypted files start with a marker, so reading works whether or not the setting is on.
const ENC = 'OLLMENC1:';
const vault = { safe: null, enabled: () => false };
function configureVault(safeStorage, enabledFn) { vault.safe = safeStorage; vault.enabled = enabledFn; }
function readSecure(file, fallback) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return typeof fallback === 'function' ? fallback() : fallback; }
  if (raw.startsWith(ENC)) {
    // Never fall back to empty data here: a later save would overwrite the encrypted file.
    if (!vault.safe) throw new Error('Encrypted data cannot be opened yet');
    try { raw = vault.safe.decryptString(Buffer.from(raw.slice(ENC.length), 'base64')); } catch { throw new Error('Could not decrypt ' + path.basename(file) + ' (was it encrypted under another Windows account?)'); }
  }
  try {
    return JSON.parse(raw);
  } catch (e) {
    if (e.code !== 'ENOENT' && fs.existsSync(file)) { try { fs.renameSync(file, file + '.unreadable-' + Date.now()); } catch { /* ignore */ } }
    return typeof fallback === 'function' ? fallback() : fallback;
  }
}
function writeSecure(file, data) {
  const json = JSON.stringify(data);
  const useEnc = vault.enabled();
  if (useEnc && !vault.safe?.isEncryptionAvailable()) throw new Error('Encryption is unavailable. Unlock the system keychain and try saving again.');
  atomicWrite(file, useEnc ? ENC + vault.safe.encryptString(json).toString('base64') : json);
}

module.exports = { ensureDir, readJson, writeJson, redact, ActivityLog, configureVault, readSecure, writeSecure };
