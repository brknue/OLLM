'use strict';
// Integrated terminal: real pseudo-terminals (ConPTY on Windows) via node-pty, one per tab.
// Shells are detected on this PC; the renderer can only pick from that list, never pass a path.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

let pty = null;
let ptyError = null;
try { pty = require('@lydell/node-pty'); } catch (e) { ptyError = e.message; }

function detectShells() {
  const out = [];
  const add = (id, name, file, args = []) => { if (file && fs.existsSync(file)) out.push({ id, name, file, args }); };
  if (process.platform === 'win32') {
    const sys = process.env.SystemRoot || 'C:\\Windows';
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    add('powershell', 'Windows PowerShell', path.join(sys, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoLogo']);
    add('pwsh', 'PowerShell 7', path.join(pf, 'PowerShell', '7', 'pwsh.exe'), ['-NoLogo']);
    add('cmd', 'Command Prompt', path.join(sys, 'System32', 'cmd.exe'));
    add('gitbash', 'Git Bash', path.join(pf, 'Git', 'bin', 'bash.exe'), ['--login', '-i']);
    add('wsl', 'WSL', path.join(sys, 'System32', 'wsl.exe'));
  } else {
    add('bash', 'Bash', '/bin/bash', ['-l']);
    add('zsh', 'Zsh', '/bin/zsh', ['-l']);
    add('sh', 'sh', '/bin/sh');
  }
  return out;
}

class Terminals extends EventEmitter {
  constructor(log) { super(); this.log = log; this.sessions = new Map(); this.next = 1; this.shells = detectShells(); }

  available() { return { ok: !!pty, error: ptyError, shells: this.shells.map(({ id, name }) => ({ id, name })) }; }

  open(shellId, cwd, cols = 100, rows = 30, env = {}) {
    if (!pty) throw new Error('The terminal component could not load: ' + ptyError);
    const shell = this.shells.find((s) => s.id === shellId) || this.shells[0];
    if (!shell) throw new Error('No shell found on this system');
    const dir = cwd && fs.existsSync(cwd) && fs.statSync(cwd).isDirectory() ? cwd : os.homedir();
    const extra = {};
    for (const [k, v] of Object.entries(env || {})) if (/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(k) && typeof v === 'string' && v.length < 4096) extra[k] = v;
    const p = pty.spawn(shell.file, shell.args, { name: 'xterm-256color', cols: clamp(cols, 20, 500), rows: clamp(rows, 5, 200), cwd: dir, env: { ...process.env, ...extra } });
    const id = this.next++;
    this.sessions.set(id, { p, shell: shell.id, cwd: dir });
    p.onData((data) => this.emit('data', id, data));
    p.onExit(({ exitCode }) => { this.sessions.delete(id); this.emit('exit', id, exitCode); });
    this.log.add('terminal', `Opened ${shell.name} in ${dir}`);
    return { id, shell: shell.name, cwd: dir };
  }

  write(id, data) { const s = this.sessions.get(id); if (s && typeof data === 'string' && data.length < 1e6) s.p.write(data); }
  resize(id, cols, rows) { const s = this.sessions.get(id); if (s) try { s.p.resize(clamp(cols, 20, 500), clamp(rows, 5, 200)); } catch { /* exited */ } }
  close(id) { const s = this.sessions.get(id); if (s) { try { s.p.kill(); } catch { /* gone */ } this.sessions.delete(id); } }
  closeAll() { for (const id of [...this.sessions.keys()]) this.close(id); }
  list() { return [...this.sessions.entries()].map(([id, s]) => ({ id, shell: s.shell, cwd: s.cwd, pid: s.p.pid })); }
}

function clamp(n, lo, hi) { n = Number(n) | 0; return Math.max(lo, Math.min(hi, n)); }

module.exports = { Terminals, detectShells };
