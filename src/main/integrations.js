'use strict';
// Connections to other free local programs: a private Python toolbox (uv + python-docx,
// ReportLab, openpyxl, SymPy, pandas, optional CadQuery), Blender, LibreOffice, Ollama, ComfyUI,
// Wan2GP and Qdrant. OLLM finds what is installed; agents can then use Python, Blender and
// LibreOffice through permission-checked tools. Nothing here runs in the background.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { _test: { findFile } } = require('./engine');

const UV = { name: 'uv-x86_64-pc-windows-msvc.zip', url: 'https://github.com/astral-sh/uv/releases/download/0.13.15/uv-x86_64-pc-windows-msvc.zip', size: 16060919, sha256: 'acd56d3aa1f34368c52f7f5d3230abdf3e17f43247c396c0096821f5219b5c6c', license: 'MIT OR Apache-2.0' };
const PY_PACKAGES = ['python-docx==1.2.0', 'reportlab==5.1.3', 'openpyxl==3.1.5', 'sympy==1.14.0', 'pandas==3.1.2'];
const CAD_PACKAGES = ['cadquery==2.8.0'];
const SERVICES = [
  { id: 'ollama', name: 'Ollama', url: 'http://127.0.0.1:11434/api/tags', site: 'https://ollama.com', note: 'OLLM can import the models you downloaded with Ollama and run them itself (Models > Find models on this PC).' },
  { id: 'comfyui', name: 'ComfyUI', url: 'http://127.0.0.1:8188/system_stats', open: 'http://127.0.0.1:8188', site: 'https://www.comfy.org', note: 'Node-based image, video and 3D workflows (BiRefNet, SAM 2.1, Grounding DINO, Depth Anything 3, DWPose, Pixal3D, TripoSR run there).' },
  { id: 'wan2gp', name: 'Wan2GP', url: 'http://127.0.0.1:7860/', open: 'http://127.0.0.1:7860', site: 'https://github.com/deepbeepmeep/Wan2GP', note: 'Wan 2.2 video for low-memory GPUs, including Wan2.2 Animate-14B and A14B.' },
  { id: 'qdrant', name: 'Qdrant', url: 'http://127.0.0.1:6333/collections', open: 'http://127.0.0.1:6333/dashboard', site: 'https://qdrant.tech', note: 'Vector database; connect it with the Qdrant MCP server (Skills and tools) for shared long-term memory.' },
];

function run(exe, args, { cwd, env, timeout = 120000, signal, input } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, { cwd, env: env || process.env, windowsHide: true });
    let out = '';
    const add = (b) => { out += b; if (out.length > 200000) out = out.slice(-200000); };
    p.stdout.on('data', add); p.stderr.on('data', add);
    const kill = () => { try { p.kill(); } catch { /* gone */ } };
    const t = setTimeout(() => { kill(); add('\n[stopped after ' + Math.round(timeout / 1000) + ' s]'); }, timeout);
    signal && signal.addEventListener('abort', kill, { once: true });
    p.on('error', (e) => { clearTimeout(t); reject(e); });
    p.on('close', (code) => { clearTimeout(t); signal && signal.removeEventListener('abort', kill); resolve({ code, out }); });
    if (input !== undefined) p.stdin.end(input);
  });
}

function findBlender() {
  const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], path.join(process.env.LOCALAPPDATA || '', 'Programs')].filter(Boolean).map((r) => path.join(r, 'Blender Foundation'));
  for (const r of roots) {
    let dirs = []; try { dirs = fs.readdirSync(r).filter((d) => /^Blender/i.test(d)).sort().reverse(); } catch { continue; }
    for (const d of dirs) { const exe = path.join(r, d, 'blender.exe'); if (fs.existsSync(exe)) return exe; }
  }
  const steam = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Blender\\blender.exe';
  return fs.existsSync(steam) ? steam : null;
}
function findSoffice() {
  for (const r of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean)) { const exe = path.join(r, 'LibreOffice', 'program', 'soffice.com'); if (fs.existsSync(exe)) return exe; }
  return null;
}

class Integrations {
  constructor({ dir, media, log }) { Object.assign(this, { dir, media, log }); this.cache = null; }

  _py() { return path.join(this.dir, 'venv', process.platform === 'win32' ? 'Scripts\\python.exe' : 'bin/python'); }
  _uv() { return findFile(path.join(this.dir, 'uv'), process.platform === 'win32' ? 'uv.exe' : 'uv'); }
  _env() { return { ...process.env, UV_CACHE_DIR: path.join(this.dir, 'cache'), UV_PYTHON_INSTALL_DIR: path.join(this.dir, 'pythons'), UV_NO_PROGRESS: '1' }; }
  pythonReady() { return fs.existsSync(this._py()) && fs.existsSync(path.join(this.dir, 'venv', '.ollm-ready')); }
  cadReady() { return fs.existsSync(path.join(this.dir, 'venv', '.ollm-cad')); }

  // Which helper programs are available to agents (for tool lists): python, blender, libreoffice.
  has(what) {
    if (what === 'python') return this.pythonReady();
    if (what === 'blender') return !!findBlender();
    if (what === 'libreoffice') return !!findSoffice();
    return false;
  }

  async status() {
    const services = await Promise.all(SERVICES.map(async (s) => {
      let up = false; try { up = (await fetch(s.url, { signal: AbortSignal.timeout(1200) })).status < 500; } catch { /* not running */ }
      return { ...s, running: up };
    }));
    return { python: { ready: this.pythonReady(), cad: this.cadReady(), packages: PY_PACKAGES, available: process.platform === 'win32' }, blender: findBlender(), libreoffice: findSoffice(), services };
  }

  // Private Python 3.12 with the document and math libraries; nothing touches a system Python.
  async installPython({ cad = false } = {}) {
    if (process.platform !== 'win32') throw new Error('The Python toolbox is prebuilt for Windows only for now');
    if (!this._uv()) await this.media._installBinary(path.relative(this.media.dir, path.join(this.dir, 'uv')), [UV], 'uv.exe');
    const uv = this._uv(), env = this._env();
    const step = async (args, label, timeout = 15 * 60000) => { const r = await run(uv, args, { env, timeout, cwd: this.dir }); if (r.code !== 0) throw new Error(label + ' failed: ' + r.out.trim().split('\n').slice(-2).join(' ')); };
    if (!fs.existsSync(this._py())) {
      await step(['python', 'install', '3.12'], 'Installing Python');
      await step(['venv', '--python', '3.12', path.join(this.dir, 'venv')], 'Creating the Python environment');
    }
    await step(['pip', 'install', '--python', this._py(), ...PY_PACKAGES, ...(cad ? CAD_PACKAGES : [])], 'Installing Python packages', 30 * 60000);
    fs.writeFileSync(path.join(this.dir, 'venv', '.ollm-ready'), PY_PACKAGES.join('\n'));
    if (cad) {
      // FutureCAD's CadQuery helpers (extrude_bidir, revolve_bidir), adapted under MIT (see the files).
      const dest = path.join(this.dir, 'venv', 'Lib', 'site-packages', 'cq_monkey_patch');
      fs.cpSync(path.join(__dirname, 'pyshim', 'cq_monkey_patch').replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep), dest, { recursive: true });
      fs.writeFileSync(path.join(this.dir, 'venv', '.ollm-cad'), CAD_PACKAGES.join('\n'));
    }
    this.log.add('tools', 'Python toolbox ready' + (cad ? ' (with CadQuery)' : ''));
    return this.status();
  }

  async runPython(code, { cwd, signal, timeout = 120000 } = {}) {
    if (!this.pythonReady()) throw new Error('The Python toolbox is not installed (AI tools > Connections)');
    const file = path.join(os.tmpdir(), 'ollm-py-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.py');
    fs.writeFileSync(file, String(code));
    try { const r = await run(this._py(), ['-I', file], { cwd: cwd || os.homedir(), signal, timeout, env: { ...process.env, PYTHONIOENCODING: 'utf-8', MPLBACKEND: 'Agg' } }); return `exit code ${r.code}\n${r.out.slice(-20000)}`; }
    finally { fs.rmSync(file, { force: true }); }
  }

  // Runs CadQuery code from FutureCAD (or any CadQuery program defining `model`) and exports STEP and STL.
  async buildCad(code, outBase, { signal } = {}) {
    if (!this.cadReady()) throw new Error('CadQuery is not installed (AI tools > Python toolbox > Add CadQuery)');
    const src = String(code).replace(/^```\w*\n?|```\s*$/gm, '');
    const tail = `\nimport cadquery as _cq\n_m = model.val() if hasattr(model, 'val') else model\n_cq.exporters.export(model, r'${outBase}.step')\n_cq.exporters.export(model, r'${outBase}.stl')\nprint('OLLM_CAD_OK')\n`;
    const out = await this.runPython(src + tail, { cwd: path.dirname(outBase), signal, timeout: 180000 });
    if (!/OLLM_CAD_OK/.test(out)) throw new Error('The CAD program did not run: ' + out.trim().split('\n').slice(-3).join(' '));
    return { step: outBase + '.step', stl: outBase + '.stl' };
  }

  async blender(script, { cwd, signal, timeout = 300000 } = {}) {
    const exe = findBlender();
    if (!exe) throw new Error('Blender is not installed (get it free from blender.org)');
    const file = path.join(os.tmpdir(), 'ollm-blender-' + Date.now() + '.py');
    fs.writeFileSync(file, String(script));
    try { const r = await run(exe, ['-b', '--factory-startup', '--python', file], { cwd: cwd || os.homedir(), signal, timeout }); return `exit code ${r.code}\n${r.out.slice(-20000)}`; }
    finally { fs.rmSync(file, { force: true }); }
  }

  async convertDocument(input, format, outDir, { signal } = {}) {
    const exe = findSoffice();
    if (!exe) throw new Error('LibreOffice is not installed (get it free from libreoffice.org)');
    if (!/^(pdf|docx|odt|xlsx|ods|pptx|odp|html|txt|csv|png)$/.test(format)) throw new Error('Unsupported format');
    const r = await run(exe, ['--headless', '--norestore', '--convert-to', format, '--outdir', outDir, input], { signal, timeout: 180000 });
    const out = path.join(outDir, path.basename(input).replace(/\.[^.]+$/, '') + '.' + format);
    if (r.code !== 0 || !fs.existsSync(out)) throw new Error('Conversion failed: ' + r.out.trim().split('\n').slice(-1)[0]);
    return out;
  }
}

// Builds a .pptx from a simple slide list with PptxGenJS (bundled, MIT).
async function makePresentation(file, { title, slides = [] }) {
  const PptxGenJS = require('pptxgenjs');
  const pres = new PptxGenJS();
  pres.layout = 'LAYOUT_WIDE';
  if (title) { const s = pres.addSlide(); s.addText(String(title).slice(0, 200), { x: 0.6, y: 2.6, w: 12, h: 1.4, fontSize: 40, bold: true, align: 'center' }); }
  for (const sl of slides.slice(0, 100)) {
    const s = pres.addSlide();
    if (sl.title) s.addText(String(sl.title).slice(0, 200), { x: 0.5, y: 0.3, w: 12.3, h: 0.9, fontSize: 28, bold: true });
    const bullets = (Array.isArray(sl.bullets) ? sl.bullets : String(sl.text || '').split('\n')).filter(Boolean).slice(0, 14);
    if (bullets.length) s.addText(bullets.map((b) => ({ text: String(b).slice(0, 400), options: { bullet: true } })), { x: 0.7, y: 1.4, w: 11.9, h: 5.6, fontSize: 18, valign: 'top' });
    if (sl.notes) s.addNotes(String(sl.notes).slice(0, 4000));
  }
  await pres.writeFile({ fileName: file });
  return file;
}

module.exports = { Integrations, makePresentation, findBlender, findSoffice, PY_PACKAGES, UV, SERVICES };
