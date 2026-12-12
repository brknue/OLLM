'use strict';
// Model conversion and fine-tuning with llama.cpp tools.
//  - quantize: makes a smaller (or higher-precision) copy of an installed model with llama-quantize
//  - finetune: full fine-tuning on a text file with llama-finetune (llama.cpp's training example:
//    FP32 weights, CPU, small models only). Pipeline: model -> F32 -> train -> Q8_0 -> new model.
// Results are registered as new local models; the originals are never changed.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const AUX = require('../../catalog/aux-models.json');
const { _test: { findFile } } = require('./engine');

const QUANTS = ['Q4_K_M', 'Q5_K_M', 'Q6_K', 'Q8_0', 'F16'];
const EXE = (n) => (process.platform === 'win32' ? n + '.exe' : n);

function run(exe, args, { signal, onLine = () => {} }) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, { cwd: path.dirname(exe), windowsHide: true });
    const tail = [];
    const onData = (b) => { for (const l of String(b).split(/\r|\n/)) if (l.trim()) { tail.push(l); if (tail.length > 30) tail.shift(); onLine(l.trim().slice(0, 200)); } };
    p.stdout.on('data', onData); p.stderr.on('data', onData);
    const kill = () => { try { p.kill(); } catch { /* gone */ } };
    signal && signal.addEventListener('abort', kill, { once: true });
    p.on('error', reject);
    p.on('close', (code) => { signal && signal.removeEventListener('abort', kill); code === 0 ? resolve(tail) : reject(new Error(signal && signal.aborted ? 'Stopped' : (tail.filter((l) => /error|fail|memory/i.test(l)).slice(-2).join(' ') || 'exit code ' + code))); });
  });
}

class Tune {
  constructor({ engine, models, log, media }) { Object.assign(this, { engine, models, log, media }); }

  _quantizeExe() {
    for (const b of this.engine.status().installed) { const f = findFile(this.engine.buildDir(b), EXE('llama-quantize')); if (f) return f; }
    throw new Error('Install an inference engine first (Models > Inference engine)');
  }

  finetuneTool() { return (AUX.tools || []).find((t) => t.id === 'llama-finetune') || null; }
  status() { const t = this.finetuneTool(); return { quants: QUANTS, finetune: { available: !!t, installed: !!(t && findFile(path.join(this.media.dir, 'finetune'), EXE('llama-finetune'))) } }; }

  async installFinetune() {
    const t = this.finetuneTool();
    if (!t) throw new Error('The fine-tuning tool is not published for this version yet');
    if (process.platform !== 'win32') throw new Error('The fine-tuning tool is prebuilt for Windows only for now'); // shortcut: add Linux/macOS builds to tools.yml when needed
    await this.media._installBinary('finetune', [t], EXE('llama-finetune'));
    return this.status();
  }

  async quantize(id, type, { signal, onProgress } = {}) {
    if (!QUANTS.includes(type) && type !== 'F32') throw new Error('Unknown format');
    const m = this.models.get(id);
    if (!m || !fs.existsSync(m.path)) throw new Error('Model not installed');
    const outDir = path.join(this.models.dir, 'derived');
    fs.mkdirSync(outDir, { recursive: true });
    const out = path.join(outDir, `${id}-${type.toLowerCase()}.gguf`);
    await run(this._quantizeExe(), ['--allow-requantize', m.path, out, type, String(Math.max(1, os.cpus().length - 1))], { signal, onLine: onProgress });
    return out;
  }

  async quantizeAndRegister(id, type, opts) {
    const out = await this.quantize(id, type, opts);
    this.log.add('models', `Converted ${id} to ${type}`);
    return this.models.registerDerived(id, out, type);
  }

  // Fine-tunes a small model on a text file. Returns the new model entry.
  async finetune(id, dataFile, { epochs = 2, ctx = 512, signal, onProgress = () => {} } = {}) {
    const exe = findFile(path.join(this.media.dir, 'finetune'), EXE('llama-finetune'));
    if (!exe) throw new Error('Install the fine-tuning tool first');
    const m = this.models.get(id);
    if (!m) throw new Error('Model not installed');
    const st = fs.statSync(dataFile);
    if (st.size < 200 || st.size > 50 * 1024 * 1024) throw new Error('Training text must be between 200 bytes and 50 MB');
    // llama.cpp's docs: ~24 GB for a 1B model in FP32 (about 6x the FP32 weights).
    const paramsEst = (m.size || st.size) / ((/q4|q5|iq4/i.test(m.quant || m.path)) ? 0.6 : /q8/i.test(m.quant || m.path) ? 1.06 : 2);
    const need = paramsEst * 4 * 6;
    if (need > os.totalmem() * 0.85) throw new Error(`Fine-tuning ${m.name} needs about ${Math.ceil(need / 1e9)} GB of memory; this PC has ${Math.round(os.totalmem() / 1e9)} GB. Choose a smaller model (1B or less).`);
    const work = fs.mkdtempSync(path.join(this.models.dir, 'tune-'));
    try {
      onProgress('Converting to FP32 for training');
      const f32 = await this.quantize(id, 'F32', { signal, onProgress });
      fs.renameSync(f32, path.join(work, 'base-f32.gguf'));
      const tuned = path.join(work, 'tuned-f32.gguf');
      onProgress('Training (this can take a long time on the CPU)');
      await run(exe, ['-m', path.join(work, 'base-f32.gguf'), '--file', dataFile, '-c', String(ctx), '-b', String(ctx), '-ub', String(ctx), '-epochs', String(Math.max(1, Math.min(20, epochs))), '-ngl', '0', '-t', String(Math.max(1, os.cpus().length - 1)), '-o', tuned], { signal, onLine: onProgress });
      if (!fs.existsSync(tuned)) throw new Error('Training finished without writing a model');
      onProgress('Converting the result to Q8_0');
      const outDir = path.join(this.models.dir, 'derived');
      fs.mkdirSync(outDir, { recursive: true });
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      const final = path.join(outDir, `${id}-tuned-${stamp}.gguf`);
      await run(this._quantizeExe(), [tuned, final, 'Q8_0'], { signal, onLine: onProgress });
      this.log.add('models', `Fine-tuned ${m.name} on ${path.basename(dataFile)} (${epochs} epochs)`);
      return this.models.registerDerived(id, final, 'fine-tuned ' + stamp);
    } finally { fs.rmSync(work, { recursive: true, force: true }); }
  }
}

module.exports = { Tune, QUANTS };
