'use strict';
// Workspace folders for the code editor and file explorer. The UI can only touch files inside
// folders you opened with the folder picker; every path is checked after resolving links.
// Git integration runs the git you have installed (status, diff, log, stage, commit).

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { _test: { inside, realish } } = require('./tools');

class Workspace {
  constructor(store) { this.store = store; } // store: { get(): string[], set(list) }

  roots() { return this.store.get().filter((r) => fs.existsSync(r)); }
  addRoot(dir) {
    const real = realish(dir);
    if (!fs.statSync(real).isDirectory()) throw new Error('Not a folder');
    const list = this.store.get().filter((r) => r !== real);
    list.unshift(real);
    this.store.set(list.slice(0, 20));
    return real;
  }
  removeRoot(dir) { this.store.set(this.store.get().filter((r) => r !== dir)); }

  check(p) {
    if (typeof p !== 'string' || !p || p.includes('\0')) throw new Error('Invalid path');
    const real = realish(p);
    if (!this.roots().some((r) => inside(real, realish(r)))) throw new Error('This file is outside your open workspace folders');
    return real;
  }

  list(dir) {
    const d = this.check(dir);
    return fs.readdirSync(d, { withFileTypes: true })
      .filter((e) => e.name !== '.git')
      .map((e) => ({ name: e.name, path: path.join(d, e.name), dir: e.isDirectory() }))
      .sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
  }

  read(file) {
    const f = this.check(file);
    const st = fs.statSync(f);
    if (st.size > 5 * 1024 * 1024) throw new Error('File is larger than 5 MB');
    const buf = fs.readFileSync(f);
    if (buf.subarray(0, 8000).includes(0)) throw new Error('Binary file');
    return { path: f, text: buf.toString('utf8'), mtime: st.mtimeMs };
  }

  write(file, text, expectMtime) {
    const f = this.check(file);
    if (expectMtime && fs.existsSync(f) && Math.abs(fs.statSync(f).mtimeMs - expectMtime) > 1) throw new Error('The file changed on disk since you opened it. Reopen it to avoid overwriting those changes.');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, String(text));
    return { path: f, mtime: fs.statSync(f).mtimeMs };
  }

  create(file, isDir) {
    const f = this.check(file);
    if (fs.existsSync(f)) throw new Error('Already exists');
    if (isDir) fs.mkdirSync(f, { recursive: true }); else { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); }
    return f;
  }

  git(root, args) {
    const r = this.check(root);
    return new Promise((resolve, reject) => execFile('git', args, { cwd: r, windowsHide: true, timeout: 30000, maxBuffer: 16 * 1024 * 1024 },
      (err, out, stderr) => (err ? reject(new Error(String(stderr || err.message).trim().slice(0, 1000))) : resolve(String(out)))));
  }
  async gitStatus(root) {
    try {
      const out = await this.git(root, ['status', '--porcelain=v1', '-b']);
      const lines = out.split('\n').filter(Boolean);
      return { repo: true, branch: (lines[0] || '').replace(/^## /, ''), files: lines.slice(1).map((l) => ({ status: l.slice(0, 2), path: l.slice(3) })) };
    } catch (e) { return { repo: false, error: e.message }; }
  }
  gitDiff(root, file) { return this.git(root, file ? ['diff', 'HEAD', '--', this.check(path.join(root, file))] : ['diff', 'HEAD']); }
  gitLog(root) { return this.git(root, ['log', '--oneline', '-n', '50']); }
  async gitCommit(root, message, files) {
    if (!String(message || '').trim()) throw new Error('Write a commit message');
    const paths = (files && files.length ? files : ['-A']).map((f) => (f === '-A' ? f : this.check(path.join(root, f))));
    await this.git(root, ['add', ...(paths[0] === '-A' ? ['-A'] : ['--', ...paths])]);
    return this.git(root, ['commit', '-m', String(message).slice(0, 5000)]);
  }
}

module.exports = { Workspace };
