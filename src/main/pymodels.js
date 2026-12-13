'use strict';
// Python AI models that have no native Windows program: GLiNER2 (find names, places, dates and
// more in text), Chronos-3 (forecast a series of numbers), Granite Embedding Vision R2 (search
// images and scanned pages by meaning) and StarVector 1B (image to SVG). They run with the Python
// and GPU PyTorch that come with OLLM's private ComfyUI, plus a few extra packages installed into
// OLLM's own folder (ComfyUI itself is never changed). Models are pinned to exact revisions.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

// Exact versions, installed without their dependencies (ComfyUI already has PyTorch, transformers, numpy).
const PACKAGES = ['gliner2==2.2.0', 'chronos-forecasting==3.0.0', 'sentence-transformers==6.3.0', 'peft==0.22.0', 'accelerate==1.16.0', 'pandas==3.1.2', 'scikit-learn==1.10.0', 'joblib==1.6.0', 'threadpoolctl==3.8.0',
  'python-dateutil==4.0.0', 'tzdata==2026.6', 'six==1.17.0', 'cloudpickle==3.1.3', 'narwhals==2.31.0', 'omegaconf==2.3.0', 'antlr4-python3-runtime==4.9.3', 'fairscale==0.4.13', 'matplotlib==3.11.2', 'pyparsing==3.3.3',
  'cycler==0.12.1', 'kiwisolver==1.5.1', 'fonttools==4.69.1', 'beautifulsoup4==4.15.0', 'svgpathtools==1.8.0', 'svgwrite==1.4.3',
  'https://github.com/joanrod/star-vector/archive/0e083c1911760aa31bc576ca7f337a7f8ee605ec.zip'];
// Hugging Face repo and pinned revision per task (must match pyshim/ollm_models.py).
const REPOS = { entities: ['fastino/gliner2-base-v1', 'f9634218e53580c56edf0de97ca1a7d3f1c2354e'], forecast: ['amazon/chronos-3-small', '807c03969daac1d7048aa2af2b7dadcee11d4747'], visual_search: ['ibm-granite/granite-embedding-748m-vision-r2', '7998c8b63ecc66aa266005eff1bba8b920c1b2d5'], svg: ['starvector/starvector-1b-im2svg', '380ab95d25a8e9ab1dc825debe238b4953ae13b9'] };
const MODELS = [
  { id: 'entities', name: 'GLiNER2 (find names, places, dates and more in text)', license: 'apache-2.0', sizeGB: 0.8, notes: 'Pulls any kinds of things you name (people, companies, prices, products, ...) out of a text.' },
  { id: 'forecast', name: 'Chronos-3 Small (forecast numbers)', license: 'apache-2.0', sizeGB: 0.2, notes: 'Amazon\'s time-series model: paste a series of numbers and it predicts the next ones with a likely range.' },
  { id: 'visual_search', name: 'Granite Embedding Vision R2 (search images and scans)', license: 'apache-2.0', sizeGB: 1.6, notes: 'IBM\'s model finds the images or scanned pages in a folder that match what you describe.' },
  { id: 'svg', name: 'StarVector 1B (image to SVG)', license: 'apache-2.0 (needs BigCode StarCoder access)', sizeGB: 5.2, needsHfToken: true, notes: 'Turns a logo or icon into an editable SVG. It loads part of BigCode\'s StarCoder, which Hugging Face only gives to signed-in users who accept the BigCode license: accept it on huggingface.co/bigcode/starcoderbase-1b and save a Hugging Face token in Settings > Online providers.' },
];

class PyModels {
  constructor({ dataDir, comfy, keys, log, offline }) { Object.assign(this, { dataDir, comfy, keys, log, offline }); this.busy = null; }
  pkgDir() { return path.join(this.dataDir, 'pyml'); }
  ready() { return this.comfy.installed() && fs.existsSync(path.join(this.pkgDir(), '.ollm-ready')); }
  status() { return { comfyInstalled: this.comfy.installed(), ready: this.ready(), busy: this.busy, hfToken: !!(this.keys.available() && this.keys.get('huggingface')), models: MODELS }; }

  _py(args, { env, timeout = 30 * 60000, signal } = {}) {
    return new Promise((resolve, reject) => {
      const p = spawn(this.comfy.python(), args, { cwd: this.dataDir, windowsHide: true, env: { ...process.env, ...env } });
      let out = '';
      const add = (b) => { out += b; if (out.length > 100000) out = out.slice(-100000); };
      p.stdout.on('data', add); p.stderr.on('data', add);
      const kill = () => { try { p.kill(); } catch { /* gone */ } };
      const t = setTimeout(kill, timeout);
      signal && signal.addEventListener('abort', kill, { once: true });
      p.on('error', reject);
      p.on('close', (code) => { clearTimeout(t); resolve({ code, out }); });
    });
  }

  async install() {
    if (!this.comfy.installed()) throw new Error('Install ComfyUI first (AI tools > ComfyUI tools): these models use its Python');
    fs.mkdirSync(this.pkgDir(), { recursive: true });
    const r = await this._py(['-m', 'pip', 'install', '--no-deps', '--disable-pip-version-check', '--target', this.pkgDir(), ...PACKAGES]);
    if (r.code !== 0) throw new Error('Installing the Python packages failed: ' + r.out.trim().split('\n').slice(-2).join(' '));
    // StarVector imports cairosvg only to draw previews; OLLM does not need that native library.
    fs.writeFileSync(path.join(this.pkgDir(), 'cairosvg.py'), '# Placeholder for OLLM: StarVector only needs cairosvg to draw previews.\ndef svg2png(*args, **kwargs):\n    raise RuntimeError("SVG rasterizing is not available in OLLM")\n');
    fs.writeFileSync(path.join(this.pkgDir(), '.ollm-ready'), PACKAGES.join('\n'));
    this.log.add('tools', 'Python AI models runtime ready');
    return this.status();
  }

  // task: entities | forecast | visual_search | svg. args: task-specific. Returns the result object.
  async run(task, args, { signal } = {}) {
    if (!MODELS.some((m) => m.id === task)) throw new Error('Unknown model task');
    if (!this.ready()) throw new Error('Install the Python AI models first (AI tools)');
    if (this.busy) throw new Error('Another Python model is still running');
    const env = { HF_HOME: path.join(this.dataDir, 'pyml-models'), PYTHONIOENCODING: 'utf-8', TRANSFORMERS_NO_ADVISORY_WARNINGS: '1' };
    // Once a model is downloaded it loads from disk without contacting Hugging Face (works fully offline).
    const [repo, rev] = REPOS[task];
    if (fs.existsSync(path.join(env.HF_HOME, 'hub', 'models--' + repo.replace('/', '--'), 'snapshots', rev))) { env.HF_HUB_OFFLINE = '1'; env.TRANSFORMERS_OFFLINE = '1'; }
    else if (this.offline && this.offline()) throw new Error('This model is not downloaded yet and Offline mode is on');
    if (task === 'svg') {
      const tok = this.keys.available() && this.keys.get('huggingface');
      if (!tok) throw new Error('StarVector needs a Hugging Face token with access to bigcode/starcoderbase-1b (Settings > Online providers)');
      env.HF_TOKEN = tok;
    }
    const id = crypto.randomBytes(4).toString('hex');
    const inp = path.join(os.tmpdir(), `ollm-pym-${id}-in.json`), out = path.join(os.tmpdir(), `ollm-pym-${id}-out.json`);
    fs.writeFileSync(inp, JSON.stringify(args || {}));
    const script = path.join(__dirname, 'pyshim', 'ollm_models.py').replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
    this.busy = task;
    try {
      const r = await this._py([script, this.pkgDir(), task, inp, out], { env, signal });
      if (!fs.existsSync(out)) throw new Error('The model did not answer: ' + r.out.trim().split('\n').slice(-2).join(' '));
      const j = JSON.parse(fs.readFileSync(out, 'utf8'));
      if (!j.ok) throw new Error(j.error);
      this.log.add('tools', 'Python model finished: ' + task);
      return j.result;
    } finally { this.busy = null; fs.rmSync(inp, { force: true }); fs.rmSync(out, { force: true }); }
  }
}

module.exports = { PyModels, MODELS, PACKAGES };
