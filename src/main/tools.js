'use strict';
// Agent tools and the permission system that guards them.
//
// Every tool call is classified (fs_read, fs_write, command, web, memory) and checked against the
// active permission mode. Paths must resolve (after following links) inside a workspace folder the
// user picked, unless the mode allows "outside". Prompt-injection defence: once untrusted content
// (web pages, file contents) has entered a run, actions that would be auto-allowed are downgraded
// to "ask", and destructive commands always ask, in every mode. Every file write is backed up
// first so a run can be undone.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { searchStep } = require('./web-steps');
const { spawn, execFile } = require('child_process');

const MODES = {
  read: { label: 'Read Only', skill: 'allow', fs_read: 'allow', fs_write: 'deny', command: 'deny', web: 'allow', memory: 'allow', outside: 'deny' },
  ask: { label: 'Ask Before Acting', skill: 'allow', fs_read: 'allow', fs_write: 'ask', command: 'ask', web: 'ask', memory: 'ask', outside: 'deny' },
  workspace: { label: 'Workspace Access', skill: 'allow', fs_read: 'allow', fs_write: 'allow', command: 'ask', web: 'allow', memory: 'allow', outside: 'deny' },
  full: { label: 'Full Computer Access', skill: 'allow', fs_read: 'allow', fs_write: 'allow', command: 'allow', web: 'allow', memory: 'allow', outside: 'allow' },
  // Workflow Sleep mode: fully autonomous while the user is away. Nothing asks; see decide() for the
  // few things that are still refused (disk wiping, breaking Windows, shutdown, credential files).
  sleep: { label: 'Sleep mode', skill: 'allow', fs_read: 'allow', fs_write: 'allow', command: 'allow', web: 'allow', memory: 'allow', outside: 'allow', sleep: true },
  // Restrictionless: the user removed every OLLM permission limit (confirmed in a native dialog).
  // Nothing asks and nothing is blocked, including credentials files and disk or system commands.
  unrestricted: { label: 'Restrictionless', skill: 'allow', fs_read: 'allow', fs_write: 'allow', command: 'allow', web: 'allow', memory: 'allow', outside: 'allow', sleep: true, unrestricted: true },
};
const LEVELS = ['allow', 'ask', 'deny'];

function policyFor(mode, custom) {
  if (mode === 'custom') {
    const p = { label: 'Custom', skill: 'allow' };
    for (const k of ['fs_read', 'fs_write', 'command', 'web', 'memory', 'outside']) p[k] = LEVELS.includes(custom && custom[k]) ? custom[k] : 'ask';
    if (p.outside === 'ask') p.outside = 'deny'; // outside access is either granted or not
    return p;
  }
  return { ...(MODES[mode] || MODES.ask) };
}

const DESTRUCTIVE = [
  /\brm\s+(-[a-z]*[rf][a-z]*\s+)+/i, /\bdel\s+(\/[sqf]\s*)+/i, /\brmdir\b|\brd\s+\/s/i, /Remove-Item\b.*-Recurse/i, /\bformat(-volume)?\s+[a-z]:?/i,
  /\bdiskpart\b/i, /\bmkfs\b/i, /\bdd\s+if=/i, /\bshutdown\b|\bStop-Computer\b|\bRestart-Computer\b/i, /\breg\s+(delete|add)\b/i,
  /Remove-ItemProperty|Set-ItemProperty\s+.*HKLM/i, /\bgit\s+(push\s+.*(--force|-f\b)|reset\s+--hard|clean\s+-[a-z]*f)/i, /\bnpm\s+publish\b/i,
  /\bcurl\b.*\|\s*(sh|bash|iex)|Invoke-Expression|\biex\s*\(|\bIEX\b/i, /\bchmod\s+-R\s+777\b/i, /\bcipher\s+\/w/i, /\bvssadmin\s+delete/i,
  /\bbcdedit\b/i, /\btakeown\b|\bicacls\b.*\/grant/i, /\bSet-ExecutionPolicy\b/i, /\bnet\s+user\b/i, /:\(\)\s*\{.*\};\s*:/,
];
function isDestructive(cmd) { return DESTRUCTIVE.some((re) => re.test(String(cmd))); }
// Even Sleep mode never runs these: they wipe disks, break Windows or end the run by shutting down.
const CATASTROPHIC = [
  /\bformat(\.com)?\s+[a-z]:/i, /\bFormat-Volume\b/i, /\b(Clear-Disk|Initialize-Disk|Remove-Partition)\b/i, /\bdiskpart\b/i, /\bmkfs\b/i, /\bdd\s+if=/i,
  /\bbcdedit\b/i, /\bvssadmin\s+delete/i, /\bwbadmin\s+delete/i, /\bcipher\s+\/w/i, /:\(\)\s*\{.*\};\s*:/, /\bshutdown\b|\bStop-Computer\b|\bRestart-Computer\b/i,
  /\breg(\.exe)?\s+delete\s+(HKLM|HKEY_LOCAL_MACHINE)/i, /Remove-Item\s+.*(HKLM:|Registry::HKEY_LOCAL_MACHINE)/i,
  // Deleting a whole drive, the Windows or Program Files folders, all user profiles or the user's home.
  /\b(rm|del|erase|rmdir|rd|Remove-Item|ri)\b[^\n|;&]*?\s["']?([a-z]:\\?\*?|[a-z]:\\(windows|program files( \(x86\))?|programdata|users)\\?\*?|\/|\/\*|~|~\/\*|\$env:(systemroot|windir|userprofile|programfiles)\\?\*?|%(systemroot|windir|userprofile)%\\?\*?)["']?(\s|$)/i,
  /\btakeown\b[^\n]*\\windows/i,
];
function isCatastrophic(cmd) { return CATASTROPHIC.some((re) => re.test(String(cmd))); }

const TOOL_DEFS = [
  { name: 'list_dir', kind: 'fs_read', description: 'List files and folders in a directory.', parameters: { path: { type: 'string', description: 'Directory path, absolute or relative to the workspace' } }, required: ['path'] },
  { name: 'read_file', kind: 'fs_read', description: 'Read a text file. Returns up to 2000 lines starting at offset.', parameters: { path: { type: 'string' }, offset: { type: 'integer', description: 'First line, 1-based' } }, required: ['path'] },
  { name: 'search_files', kind: 'fs_read', description: 'Search text files in the workspace for a string (case-insensitive). Returns matching lines.', parameters: { query: { type: 'string' }, path: { type: 'string', description: 'Folder to search, default the workspace' } }, required: ['query'] },
  { name: 'write_file', kind: 'fs_write', description: 'Create or overwrite a text file with the given content. Parent folders are created.', parameters: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] },
  { name: 'edit_file', kind: 'fs_write', description: 'Replace one exact occurrence of old_text with new_text in a file.', parameters: { path: { type: 'string' }, old_text: { type: 'string' }, new_text: { type: 'string' } }, required: ['path', 'old_text', 'new_text'] },
  { name: 'make_dir', kind: 'fs_write', description: 'Create a folder (and its parents).', parameters: { path: { type: 'string' } }, required: ['path'] },
  { name: 'run_command', kind: 'command', description: 'Run a shell command (PowerShell on Windows, bash elsewhere) and return its output. Times out after 120 seconds.', parameters: { command: { type: 'string' }, cwd: { type: 'string', description: 'Working directory, default the workspace' } }, required: ['command'] },
  { name: 'web_search', kind: 'web', description: 'Search public web indexes using a short topic query. Returns candidate URLs and snippets, not verified pages. Optional count up to 50.', parameters: { query: { type: 'string' }, count: { type:'integer', minimum:1, maximum:50 } }, required: ['query'] },
  { name: 'fetch_url', kind: 'web', description: 'Fetch a web page and return its readable text.', parameters: { url: { type: 'string' } }, required: ['url'] },
  { name: 'hash_file', kind: 'fs_read', description: 'Compute SHA-256, SHA-1 and MD5 of a file (to verify downloads).', parameters: { path: { type: 'string' } }, required: ['path'] },
  { name: 'dns_lookup', kind: 'web', description: 'Read the public DNS records (A, AAAA, MX, TXT, NS, CNAME, SOA, CAA) of a domain.', parameters: { host: { type: 'string' } }, required: ['host'] },
  { name: 'inspect_website', kind: 'web', description: 'Security check of a public website: security headers grade, cookie flags, technologies, TLS certificate and expiry.', parameters: { url: { type: 'string' } }, required: ['url'] },
  { name: 'use_skill', kind: 'skill', description: 'Load the full instructions of one of the enabled skills listed in the system prompt.', parameters: { name: { type: 'string' } }, required: ['name'] },
  { name: 'remember', kind: 'memory', description: 'Save a short fact about the user or project to long-term memory.', parameters: { text: { type: 'string' } }, required: ['text'] },
  // Helper programs (only offered when installed; see Integrations.has).
  { name: 'run_python', kind: 'command', needs: 'python', description: 'Run a Python 3.12 script in OLLM\'s private Python toolbox (python-docx, reportlab, openpyxl, sympy, pandas; cadquery when installed). Use it for exact math, data analysis, and making Word, PDF and Excel files. Print the results. Times out after 120 seconds.', parameters: { code: { type: 'string' }, cwd: { type: 'string', description: 'Working folder, default the workspace' } }, required: ['code'] },
  { name: 'blender_script', kind: 'command', needs: 'blender', description: 'Run a Blender Python (bpy) script in the background with the installed Blender, e.g. to build, convert or render 3D scenes. Save outputs with absolute paths. Times out after 5 minutes.', parameters: { code: { type: 'string' }, cwd: { type: 'string' } }, required: ['code'] },
  { name: 'convert_document', kind: 'fs_write', needs: 'libreoffice', description: 'Convert a document with LibreOffice (e.g. docx to pdf, xlsx to csv, pptx to pdf). The result is saved next to the input.', parameters: { path: { type: 'string' }, format: { type: 'string', description: 'pdf, docx, odt, xlsx, ods, pptx, odp, html, txt, csv or png' } }, required: ['path', 'format'] },
  // Control PC (only offered while "Control PC" is on in a chat).
  { name: 'screen_view', kind: 'control', needs: 'pc', description: 'Take a screenshot of the main screen and look at it. Do this first and after each action to see the result. Coordinates for clicks refer to the latest screenshot.', parameters: {}, required: [] },
  { name: 'mouse_click', kind: 'control', needs: 'pc', description: 'Click at a point of the latest screenshot.', parameters: { x: { type: 'integer' }, y: { type: 'integer' }, button: { type: 'string', description: 'left (default), right or middle' }, double: { type: 'boolean' } }, required: ['x', 'y'] },
  { name: 'type_text', kind: 'control', needs: 'pc', description: 'Type text into the focused window (click into the field first).', parameters: { text: { type: 'string' } }, required: ['text'] },
  { name: 'press_keys', kind: 'control', needs: 'pc', description: 'Press a key or shortcut, e.g. enter, tab, esc, ctrl+s, alt+tab, ctrl+shift+t.', parameters: { keys: { type: 'string' } }, required: ['keys'] },
  { name: 'scroll', kind: 'control', needs: 'pc', description: 'Scroll at a point of the latest screenshot; negative amount scrolls down.', parameters: { x: { type: 'integer' }, y: { type: 'integer' }, amount: { type: 'integer' } }, required: ['x', 'y', 'amount'] },
  { name: 'make_presentation', kind: 'fs_write', description: 'Create a PowerPoint (.pptx) file from a title and a list of slides, each with a title, bullets and optional speaker notes.', parameters: { path: { type: 'string', description: 'Output .pptx path' }, title: { type: 'string' }, slides: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, bullets: { type: 'array', items: { type: 'string' } }, notes: { type: 'string' } } } } }, required: ['path', 'slides'] },
];

function toolSchemas(names) {
  return TOOL_DEFS.filter((t) => !names || names.includes(t.name)).map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: { type: 'object', properties: t.parameters, required: t.required } },
  }));
}

function realish(p) {
  // Resolve links for the longest existing prefix so new files under a linked folder are caught too.
  let cur = path.resolve(p), rest = [];
  while (!fs.existsSync(cur)) { const parent = path.dirname(cur); if (parent === cur) break; rest.unshift(path.basename(cur)); cur = parent; }
  try { cur = fs.realpathSync.native(cur); } catch { /* keep */ }
  return path.join(cur, ...rest);
}

function inside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

const SENSITIVE = [/[\\/]\.ssh([\\/]|$)/i, /[\\/]\.aws([\\/]|$)/i, /[\\/]\.gnupg([\\/]|$)/i, /\.env(\.|$)/i, /id_(rsa|ed25519|ecdsa)/i, /[\\/]AppData[\\/](Local|Roaming)[\\/](Google|Microsoft|Mozilla|BraveSoftware)[\\/].*(Login Data|Cookies|key4\.db|logins\.json)/i, /\.kdbx$/i, /[\\/]OLLM[\\/]keys\.json$/i];

class ToolRunner {
  // ctx: { workspaces: [abs paths], policy, confirm(req) -> Promise<bool>, research, memory, log, historyDir, onOutput(text), signal }
  constructor(ctx) {
    this.ctx = ctx;
    this.tainted = false;
    this.runId = Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex');
    this.changes = []; // { path, backup|null } for undo
    this.procs = new Set();
  }

  resolvePath(p) {
    const ws = this.ctx.workspaces || [];
    if (typeof p !== 'string' || !p || p.includes('\0')) throw new Error('Invalid path');
    // Relative paths without a workspace land in the agent folder (Documents\OLLM), never in OLLM's program folder.
    const abs = path.isAbsolute(p) ? p : path.join(ws[0] || this.ctx.defaultDir || require('os').homedir(), p);
    const real = realish(abs);
    const ok = ws.some((w) => inside(real, realish(w)));
    return { abs: real, insideWorkspace: ok };
  }

  // Decide allow / ask / deny for one call. Returns { decision, reason }.
  decide(def, args) {
    const pol = this.ctx.policy;
    if (pol.unrestricted) { if (def.kind === 'fs_read' || def.kind === 'fs_write') this.resolvePath(args.path || (this.ctx.workspaces || [])[0] || this.ctx.defaultDir || '.'); return { decision: 'allow', reason: 'Restrictionless mode' }; }
    let decision = pol[def.kind] || 'ask';
    let reason = pol.label + ' mode';
    if (def.kind === 'fs_read' || def.kind === 'fs_write') {
      const { abs, insideWorkspace } = this.resolvePath(args.path || (this.ctx.workspaces || [])[0] || '.');
      if (!insideWorkspace) {
        if (pol.outside !== 'allow') return { decision: 'deny', reason: 'Path is outside the workspace folders (' + abs + ')' };
        if (def.kind === 'fs_write' && decision === 'allow') { decision = 'ask'; reason = 'writes outside the workspace always ask'; }
      }
      if (SENSITIVE.some((re) => re.test(abs))) { decision = decision === 'deny' ? 'deny' : 'ask'; reason = 'this looks like a credentials file'; if (pol.sleep || pol.noAsk) return { decision: 'deny', reason: 'Sleep mode never touches credentials files' }; }
    }
    if (def.kind === 'command' && decision !== 'deny') {
      if (args.command !== undefined && isDestructive(args.command)) { decision = 'ask'; reason = 'potentially destructive command'; }
      if (args.code !== undefined && isDestructive(String(args.code).replace(/\n/g, ' '))) { decision = 'ask'; reason = 'the script may delete or change things'; }
      const cwd = args.cwd ? this.resolvePath(args.cwd) : null;
      if (cwd && !cwd.insideWorkspace && pol.outside !== 'allow') return { decision: 'deny', reason: 'Working folder is outside the workspace' };
    }
    if (this.tainted && decision === 'allow' && ['fs_write', 'command'].includes(def.kind)) {
      decision = 'ask'; reason = 'untrusted web or file content is in this conversation, so actions ask first';
    }
    if (def.kind === 'fs_write' && !(this.ctx.workspaces || []).length && pol.outside !== 'allow') return { decision: 'deny', reason: 'No workspace folder is open' };
    // Sleep mode: nobody is there to answer, so nothing asks.
    if (pol.sleep) {
      if (def.kind === 'command' && isCatastrophic(args.command !== undefined ? args.command : String(args.code || ''))) return { decision: 'deny', reason: 'Sleep mode never runs commands that wipe disks, break Windows or shut the PC down' };
      if (decision === 'ask') { decision = 'allow'; reason = 'Sleep mode (allowed without asking)'; }
    } else if (pol.noAsk && decision === 'ask') return { decision: 'deny', reason: 'Sleep mode in chat: actions that need permission are skipped; give the result in your answer instead' };
    return { decision, reason };
  }

  preview(name, args) {
    switch (name) {
      case 'write_file': return `Write ${String(args.content || '').length} characters to ${args.path}\n\n${String(args.content || '').slice(0, 1500)}`;
      case 'edit_file': return `Edit ${args.path}\n\n- ${String(args.old_text || '').slice(0, 700)}\n+ ${String(args.new_text || '').slice(0, 700)}`;
      case 'run_command': return `Run in ${args.cwd || (this.ctx.workspaces || [])[0] || 'home folder'}:\n\n${args.command}`;
      case 'mouse_click': return `Click at ${args.x},${args.y} on the screen`;
      case 'type_text': return `Type into the focused window:\n\n${String(args.text || '').slice(0, 1500)}`;
      case 'press_keys': return `Press ${args.keys}`;
      case 'run_python': case 'blender_script': return `${name === 'run_python' ? 'Python' : 'Blender'} script in ${args.cwd || (this.ctx.workspaces || [])[0] || 'home folder'}:\n\n${String(args.code || '').slice(0, 3000)}`;
      default: return name + ' ' + JSON.stringify(args).slice(0, 1000);
    }
  }

  async call(name, rawArgs) {
    if (String(name).startsWith('mcp__')) return this._mcp(name, rawArgs);
    const def = TOOL_DEFS.find((t) => t.name === name);
    if (!def) return { error: 'Unknown tool: ' + name };
    let args;
    try { args = typeof rawArgs === 'string' ? JSON.parse(rawArgs || '{}') : rawArgs || {}; } catch { return { error: 'Tool arguments were not valid JSON' }; }
    for (const r of def.required) if (args[r] === undefined || args[r] === null) return { error: 'Missing argument: ' + r };
    if (this.ctx.signal && this.ctx.signal.aborted) return { error: 'Stopped by the user' };
    let d;
    try { d = this.decide(def, args); } catch (e) { return { error: e.message }; }
    this.ctx.log.add('agent', `${name} -> ${d.decision} (${d.reason})`, { tool: name });
    if (d.decision === 'deny') return { error: 'Not permitted: ' + d.reason + '. Change the permission mode to allow it.' };
    if (d.decision === 'ask') {
      const ok = await this.ctx.confirm({ tool: name, kind: def.kind, reason: d.reason, preview: this.preview(name, args), destructive: def.kind === 'command' && isDestructive(args.command !== undefined ? args.command : String(args.code || '')) });
      if (!ok) { this.ctx.log.add('agent', name + ' declined by the user'); return { error: 'The user declined this action.' }; }
    }
    try {
      const result = await this['_' + name](args);
      return { result };
    } catch (e) {
      return { error: String(e.message || e).slice(0, 2000) };
    }
  }

  _list_dir({ path: p }) {
    const { abs } = this.resolvePath(p);
    const entries = fs.readdirSync(abs, { withFileTypes: true }).slice(0, 500);
    this.tainted = true;
    return entries.map((e) => (e.isDirectory() ? e.name + '/' : e.name)).join('\n') || '(empty)';
  }

  _read_file({ path: p, offset = 1 }) {
    const { abs } = this.resolvePath(p);
    const st = fs.statSync(abs);
    if (st.size > 20 * 1024 * 1024) throw new Error('File is larger than 20 MB');
    const buf = fs.readFileSync(abs);
    if (buf.subarray(0, 8000).includes(0)) throw new Error('This is a binary file');
    const lines = buf.toString('utf8').split(/\r?\n/);
    const start = Math.max(1, offset | 0);
    const slice = lines.slice(start - 1, start - 1 + 2000);
    this.tainted = true;
    return wrapUntrusted('file ' + abs, slice.map((l, i) => `${start + i}\t${l}`).join('\n') + (lines.length > start + 1999 ? `\n… ${lines.length - start - 1999} more lines` : ''));
  }

  _search_files({ query, path: p }) {
    const { abs } = this.resolvePath(p || (this.ctx.workspaces || [])[0] || '.');
    const q = String(query).toLowerCase();
    const out = [];
    const walk = (dir, depth) => {
      if (depth > 12 || out.length >= 200) return;
      let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (out.length >= 200) return;
        if (/^(node_modules|\.git|dist|build|release|__pycache__|\.venv|venv)$/.test(e.name)) continue;
        const f = path.join(dir, e.name);
        if (e.isDirectory()) walk(f, depth + 1);
        else {
          try {
            if (fs.statSync(f).size > 2e6) continue;
            const text = fs.readFileSync(f, 'utf8');
            if (text.includes('\0')) continue;
            text.split(/\r?\n/).forEach((l, i) => { if (out.length < 200 && l.toLowerCase().includes(q)) out.push(`${path.relative(abs, f)}:${i + 1}: ${l.trim().slice(0, 200)}`); });
          } catch { /* unreadable */ }
        }
      }
    };
    walk(abs, 0);
    this.tainted = true;
    return wrapUntrusted('search results', out.join('\n') || 'No matches');
  }

  _backup(abs) {
    if (!this.ctx.historyDir) { this.changes.push({ path: abs, backup: null }); return; } // Incognito: no copies on disk, so no undo
    const dir = path.join(this.ctx.historyDir, this.runId);
    fs.mkdirSync(dir, { recursive: true });
    let backup = null;
    if (fs.existsSync(abs)) { backup = path.join(dir, crypto.createHash('sha1').update(abs).digest('hex') + '-' + this.changes.length); fs.copyFileSync(abs, backup); }
    this.changes.push({ path: abs, backup });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(this.changes, null, 1));
  }

  _write_file({ path: p, content }) {
    const { abs } = this.resolvePath(p);
    if (String(content).length > 10 * 1024 * 1024) throw new Error('Content larger than 10 MB');
    this._backup(abs);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, String(content));
    this.ctx.log.add('file', 'Wrote ' + abs);
    return 'Wrote ' + abs;
  }

  _edit_file({ path: p, old_text, new_text }) {
    const { abs } = this.resolvePath(p);
    const text = fs.readFileSync(abs, 'utf8');
    const n = text.split(old_text).length - 1;
    if (n === 0) throw new Error('old_text was not found in the file');
    if (n > 1) throw new Error('old_text occurs ' + n + ' times; include more context so it is unique');
    this._backup(abs);
    fs.writeFileSync(abs, text.replace(old_text, () => new_text));
    this.ctx.log.add('file', 'Edited ' + abs);
    return 'Edited ' + abs;
  }

  _make_dir({ path: p }) {
    const { abs } = this.resolvePath(p);
    fs.mkdirSync(abs, { recursive: true });
    return 'Created ' + abs;
  }

  async _screen_view() {
    if (!this.ctx.pc) throw new Error('Control PC is off');
    if (this.ctx.onControl) this.ctx.onControl();
    const s = await this.ctx.pc.screenshot();
    this.tainted = true;
    return { text: `Screenshot taken (${s.width}x${s.height}); it is attached in the next message. Use its pixel coordinates for clicks.`, image: s.dataUrl };
  }
  async _mouse_click({ x, y, button, double }) { if (!this.ctx.pc) throw new Error('Control PC is off'); if (this.ctx.onControl) this.ctx.onControl(); return this.ctx.pc.click(x, y, { button: ['left', 'right', 'middle'].includes(button) ? button : 'left', double: !!double }); }
  async _type_text({ text }) { if (!this.ctx.pc) throw new Error('Control PC is off'); if (this.ctx.onControl) this.ctx.onControl(); return this.ctx.pc.type(text); }
  async _press_keys({ keys }) { if (!this.ctx.pc) throw new Error('Control PC is off'); if (this.ctx.onControl) this.ctx.onControl(); return this.ctx.pc.keys(keys); }
  async _scroll({ x, y, amount }) { if (!this.ctx.pc) throw new Error('Control PC is off'); return this.ctx.pc.scroll(x, y, amount); }

  async _run_python({ code, cwd }) {
    if (!this.ctx.integrations) throw new Error('The Python toolbox is not available');
    const dir = cwd ? this.resolvePath(cwd).abs : (this.ctx.workspaces || [])[0] || this.ctx.defaultDir || require('os').homedir();
    this.ctx.log.add('command', 'Python script (' + String(code).length + ' characters)', { cwd: dir });
    const out = await this.ctx.integrations.runPython(code, { cwd: dir, signal: this.ctx.signal });
    this.tainted = true;
    return wrapUntrusted('python output', out);
  }

  async _blender_script({ code, cwd }) {
    if (!this.ctx.integrations) throw new Error('Blender is not available');
    const dir = cwd ? this.resolvePath(cwd).abs : (this.ctx.workspaces || [])[0] || this.ctx.defaultDir || require('os').homedir();
    this.ctx.log.add('command', 'Blender script (' + String(code).length + ' characters)', { cwd: dir });
    const out = await this.ctx.integrations.blender(code, { cwd: dir, signal: this.ctx.signal });
    this.tainted = true;
    return wrapUntrusted('blender output', out);
  }

  async _convert_document({ path: p, format }) {
    if (!this.ctx.integrations) throw new Error('LibreOffice is not available');
    const { abs } = this.resolvePath(p);
    const out = await this.ctx.integrations.convertDocument(abs, String(format).toLowerCase(), path.dirname(abs), { signal: this.ctx.signal });
    this.ctx.log.add('file', 'Converted ' + abs + ' to ' + out);
    return 'Created ' + out;
  }

  async _make_presentation({ path: p, title, slides }) {
    let { abs } = this.resolvePath(p);
    if (!/\.pptx$/i.test(abs)) abs += '.pptx';
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    await require('./integrations').makePresentation(abs, { title, slides: Array.isArray(slides) ? slides : [] });
    this.ctx.log.add('file', 'Created presentation ' + abs);
    return 'Created ' + abs + ' (' + (Array.isArray(slides) ? slides.length : 0) + ' slides)';
  }

  _run_command({ command, cwd }) {
    const dir = cwd ? this.resolvePath(cwd).abs : (this.ctx.workspaces || [])[0] || this.ctx.defaultDir || require('os').homedir();
    const win = process.platform === 'win32';
    const [exe, args] = win ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command]] : ['/bin/bash', ['-lc', command]];
    this.ctx.log.add('command', command, { cwd: dir });
    return new Promise((resolve, reject) => {
      const child = spawn(exe, args, { cwd: dir, windowsHide: true, env: process.env });
      this.procs.add(child);
      let out = '';
      const add = (b) => { const s = String(b); out += s; if (out.length > 200000) out = out.slice(-200000); this.ctx.onOutput && this.ctx.onOutput(s); };
      child.stdout.on('data', add);
      child.stderr.on('data', add);
      const timer = setTimeout(() => { killTree(child); add('\n[stopped after 120 s]'); }, 120000);
      const onAbort = () => { killTree(child); add('\n[stopped by the user]'); };
      this.ctx.signal && this.ctx.signal.addEventListener('abort', onAbort, { once: true });
      child.on('error', (e) => { clearTimeout(timer); this.procs.delete(child); reject(e); });
      child.on('close', (code) => {
        clearTimeout(timer);
        this.procs.delete(child);
        this.ctx.signal && this.ctx.signal.removeEventListener('abort', onAbort);
        this.tainted = true;
        resolve(wrapUntrusted('command output', `exit code ${code}\n${out.slice(-20000)}`));
      });
    });
  }

  async _web_search({ query, count }) {
    const step = await searchStep(this.ctx.research, String(query || ''), { signal:this.ctx.signal, count }, wrapUntrusted);
    this.tainted = true;
    return step.text;
  }

  async _fetch_url({ url }) {
    const page = await this.ctx.research.fetchPage(String(url), { signal: this.ctx.signal });
    this.tainted = true;
    return wrapUntrusted('web page ' + page.url, `Title: ${page.title}\n\n${page.text.slice(0, 30000)}`);
  }

  async _hash_file({ path: p }) {
    const { abs } = this.resolvePath(p);
    const algos = ['sha256', 'sha1', 'md5'].map((a) => crypto.createHash(a));
    await new Promise((res, rej) => fs.createReadStream(abs).on('data', (d) => algos.forEach((h) => h.update(d))).on('error', rej).on('end', res));
    return `${abs}\nSHA-256 ${algos[0].digest('hex')}\nSHA-1   ${algos[1].digest('hex')}\nMD5     ${algos[2].digest('hex')}`;
  }

  async _dns_lookup({ host }) {
    const r = await require('./crbtools').dnsLookup(host);
    this.tainted = true;
    return wrapUntrusted('DNS ' + r.host, Object.entries(r.records).filter(([, v]) => v.length).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n') || 'No records');
  }

  async _inspect_website({ url }) {
    const r = await require('./crbtools').inspectWebsite(String(url));
    this.tainted = true;
    return wrapUntrusted('website check ' + url, JSON.stringify(r, null, 1).slice(0, 12000));
  }

  _use_skill({ name }) {
    if (!this.ctx.extensions) throw new Error('Skills are not available');
    return this.ctx.extensions.getSkill(String(name).toLowerCase());
  }

  // MCP tools: permission per server (ask by default); a tainted run asks even for "allow".
  async _mcp(name, rawArgs) {
    const t = this.ctx.extensions && this.ctx.extensions.mcpTools().find((x) => x.name === name);
    if (!t) return { error: 'Unknown or stopped MCP tool: ' + name };
    let args;
    try { args = typeof rawArgs === 'string' ? JSON.parse(rawArgs || '{}') : rawArgs || {}; } catch { return { error: 'Tool arguments were not valid JSON' }; }
    if (this.ctx.signal && this.ctx.signal.aborted) return { error: 'Stopped by the user' };
    let decision = t.permission, reason = 'MCP server ' + t.server + ' is set to ' + t.permission;
    if (decision === 'allow' && this.tainted) { decision = 'ask'; reason = 'untrusted content is in this conversation, so actions ask first'; }
    if (this.ctx.policy.unrestricted) { decision = 'allow'; reason = 'Restrictionless mode'; }
    if (decision === 'ask' && this.ctx.policy.sleep) { decision = 'allow'; reason = 'Sleep mode (allowed without asking)'; }
    if (decision === 'ask' && this.ctx.policy.noAsk) { decision = 'deny'; reason = 'Sleep mode: you are away, so actions that need your permission are skipped'; }
    this.ctx.log.add('agent', `${name} -> ${decision} (${reason})`, { tool: name });
    if (decision === 'ask' && !(await this.ctx.confirm({ tool: name, kind: 'mcp', reason, preview: `MCP server "${t.server}", tool "${t.tool}"\n\n${JSON.stringify(args, null, 1).slice(0, 2000)}`, destructive: false }))) return { error: 'The user declined this action.' };
    try {
      const text = await this.ctx.extensions.callMcp(t.server, t.tool, args);
      this.tainted = true;
      return { result: wrapUntrusted('MCP ' + t.server + '/' + t.tool, String(text).slice(0, 60000)) };
    } catch (e) { return { error: String(e.message || e).slice(0, 2000) }; }
  }

  _remember({ text }) {
    if (!this.ctx.memory) return 'Not saved: this is an Incognito chat, so nothing is remembered.';
    const m = this.ctx.memory.add({ text: String(text).slice(0, 1000), source: 'agent' });
    return 'Saved to memory (id ' + m.id + ')';
  }

  stopAll() { for (const p of this.procs) killTree(p); }

  // Restores every file this run changed (newest first); files the run created are deleted.
  undo() {
    const done = [];
    for (const c of this.changes.slice().reverse()) {
      try {
        if (c.backup) fs.copyFileSync(c.backup, c.path); else fs.rmSync(c.path, { force: true });
        done.push(c.path);
      } catch (e) { done.push(c.path + ' (failed: ' + e.message + ')'); }
    }
    this.ctx.log.add('agent', 'Undid ' + done.length + ' file changes of run ' + this.runId);
    this.changes = [];
    return done;
  }
}

function wrapUntrusted(source, text) {
  // Delimits tool output so the model can tell data from instructions (see the system prompt).
  return `<untrusted source="${String(source).replace(/"/g, "'").slice(0, 200)}">\n${String(text).replace(/<\/?untrusted[^>]*>/gi, '')}\n</untrusted>`;
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32') execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else { try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* gone */ } } }
}

// Undo a past run from its manifest on disk (after a restart).
function undoRun(historyDir, runId) {
  if (!/^[a-z0-9-]+$/.test(runId)) throw new Error('Invalid run id');
  const changes = JSON.parse(fs.readFileSync(path.join(historyDir, runId, 'manifest.json'), 'utf8'));
  for (const c of changes.slice().reverse()) {
    if (c.backup && !inside(path.resolve(c.backup), path.resolve(historyDir))) continue;
    if (c.backup) fs.copyFileSync(c.backup, c.path); else fs.rmSync(c.path, { force: true });
  }
  return changes.length;
}

module.exports = { ToolRunner, MODES, policyFor, toolSchemas, isDestructive, isCatastrophic, wrapUntrusted, undoRun, TOOL_DEFS, killTree, _test: { inside, realish } };
