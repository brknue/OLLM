'use strict';
// Media components that run as separate local programs, installed on demand:
//  - speech to text: whisper.cpp (whisper-cli) with a Whisper model
//  - image generation: stable-diffusion.cpp (sd-cli) with an Apache-2.0 image model
// Binaries and model files come from catalog/aux-models.json (pinned, SHA-256 verified).
// Text to speech uses the operating system's own voices in the UI (offline on Windows).

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const AUX = require('../../catalog/aux-models.json');
const hardware = require('./hardware');
const { _test: { findFile } } = require('./engine');

function tarExe() { return process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar'; }
function extract(archive, dest) {
  fs.mkdirSync(dest, { recursive: true });
  return new Promise((res, rej) => execFile(tarExe(), ['-xf', archive, '-C', dest], { windowsHide: true, timeout: 600000 }, (e, _o, se) => (e ? rej(new Error('Could not unpack: ' + String(se || e.message).trim())) : res())));
}

function whisperAssets() {
  if (process.platform !== 'win32') return null; // shortcut: Windows builds only; Linux/macOS users build whisper.cpp themselves (see BUILDING.md)
  const name = process.arch === 'arm64' ? 'whisper-bin-win-cpu-arm64.zip' : 'whisper-blas-bin-x64.zip';
  return AUX.whisperCppRelease.assets.filter((a) => a.name === name);
}

function sdAssets(hw) {
  const list = AUX.stableDiffusionCppRelease.assets;
  if (process.platform === 'darwin' && process.arch === 'arm64') return list.filter((a) => /Darwin.*arm64/.test(a.name));
  if (process.platform !== 'win32' || process.arch !== 'x64') return null;
  const backend = hardware.pickBackend(hw);
  // The CUDA 12 build lacks kernels for RTX 50 (compute 12.x); Vulkan covers it.
  const g = hardware.bestGpu(hw);
  const useCuda = backend === 'cuda12' || (backend === 'cuda13' && g && g.computeCap && g.computeCap < 12);
  const pick = useCuda ? ['bin-win-cuda12-x64.zip', 'cudart-sd-bin-win-cu12-x64.zip'] : backend === 'cpu' ? ['bin-win-cpu-x64.zip'] : ['bin-win-vulkan-x64.zip'];
  return pick.map((suffix) => list.find((a) => a.name.endsWith(suffix)));
}

class Media {
  constructor({ dir, downloads, log, hwRef }) { Object.assign(this, { dir, downloads, log, hwRef }); }

  async _get(id, url, dest, sha256, size, label) {
    if (fs.existsSync(dest)) return dest;
    const d = this.downloads.add({ id, url, dest, sha256, size, label });
    await new Promise((resolve, reject) => {
      d.once('done', resolve);
      d.once('failed', (e) => reject(new Error(e)));
      d.on('update', (i) => { if (i.state === 'cancelled') reject(new Error('Download cancelled')); });
      d.start();
    });
    return dest;
  }

  async _installBinary(key, assets, exeName) {
    const target = path.join(this.dir, key);
    const found = findFile(target, exeName);
    if (found) return found;
    if (!assets || assets.some((a) => !a)) throw new Error('No prebuilt ' + key + ' for this system');
    const tmp = path.join(this.dir, '_downloads');
    for (const a of assets) await this._get('media:' + a.name, a.url, path.join(tmp, a.name), a.sha256, a.size, a.name);
    const staging = target + '.staging';
    fs.rmSync(staging, { recursive: true, force: true });
    for (const a of assets) await extract(path.join(tmp, a.name), staging);
    const exe = findFile(staging, exeName);
    if (!exe) throw new Error(exeName + ' is missing from the download');
    for (const e of fs.readdirSync(staging)) { // runtime DLLs next to the exe
      const p = path.join(staging, e);
      if (fs.statSync(p).isFile() && /\.dll$/i.test(e) && path.dirname(exe) !== staging) fs.renameSync(p, path.join(path.dirname(exe), e));
    }
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(staging, target);
    for (const a of assets) fs.rmSync(path.join(tmp, a.name), { force: true });
    this.log.add('media', 'Installed ' + key);
    return findFile(target, exeName);
  }

  status() {
    const hasW = !!findFile(path.join(this.dir, 'whisper'), process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli');
    const wModels = AUX.whisperModels.filter((m) => fs.existsSync(path.join(this.dir, 'whisper-models', m.file))).map((m) => m.id);
    const hasSd = !!findFile(path.join(this.dir, 'sd'), process.platform === 'win32' ? 'sd-cli.exe' : 'sd-cli');
    const imgModels = AUX.imageModels.filter((m) => Object.values(m.components).every((c) => fs.existsSync(path.join(this.dir, 'image-models', m.id, path.basename(c.file))))).map((m) => m.id);
    return {
      stt: { installed: hasW && wModels.length > 0, binary: hasW, models: wModels, catalog: AUX.whisperModels.map(({ id, name, size, notes, license }) => ({ id, name, size, notes, license })) },
      image: { installed: hasSd && imgModels.length > 0, binary: hasSd, models: imgModels, catalog: AUX.imageModels.map((m) => ({ id: m.id, name: m.name, license: m.license, notes: m.notes, size: Object.values(m.components).reduce((n, c) => n + c.size, 0), minRamGB: m.minRamGB, recVramGB: m.recVramGB })) },
    };
  }

  async installStt(modelId = 'whisper-base') {
    const m = AUX.whisperModels.find((x) => x.id === modelId);
    if (!m) throw new Error('Unknown speech model');
    await this._installBinary('whisper', whisperAssets(), process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli');
    await this._get('media:' + m.file, m.url, path.join(this.dir, 'whisper-models', m.file), m.sha256, m.size, m.name);
    return this.status().stt;
  }

  // wav: 16 kHz mono 16-bit PCM WAV bytes (the UI records and converts). Returns the text.
  async transcribe(wav, { language = 'auto', modelId } = {}) {
    const exe = findFile(path.join(this.dir, 'whisper'), process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli');
    const st = this.status().stt;
    const m = AUX.whisperModels.find((x) => x.id === (modelId && st.models.includes(modelId) ? modelId : st.models[0]));
    if (!exe || !m) throw new Error('Voice input is not installed. Install it in Models > Voice and images.');
    if (!Buffer.isBuffer(wav) || wav.length < 44 || wav.toString('latin1', 0, 4) !== 'RIFF' || wav.length > 100 * 1024 * 1024) throw new Error('Invalid recording');
    if (!/^(auto|[a-z]{2})$/.test(language)) language = 'auto';
    const tmp = path.join(os.tmpdir(), 'ollm-rec-' + crypto.randomBytes(4).toString('hex'));
    fs.writeFileSync(tmp + '.wav', wav);
    try {
      const threads = Math.max(1, Math.min(8, (this.hwRef().cpu.physical || 4) - 1));
      await new Promise((res, rej) => execFile(exe, ['-m', path.join(this.dir, 'whisper-models', m.file), '-f', tmp + '.wav', '-l', language, '-t', String(threads), '-otxt', '-of', tmp, '-np', '-nt'],
        { cwd: path.dirname(exe), windowsHide: true, timeout: 10 * 60000 }, (e, _o, se) => (e ? rej(new Error('Transcription failed: ' + String(se || e.message).trim().split('\n').slice(-1)[0])) : res())));
      return fs.readFileSync(tmp + '.txt', 'utf8').trim();
    } finally { for (const ext of ['.wav', '.txt']) fs.rmSync(tmp + ext, { force: true }); }
  }

  async installImage(modelId = 'z-image-turbo') {
    const m = AUX.imageModels.find((x) => x.id === modelId);
    if (!m) throw new Error('Unknown image model');
    await this._installBinary('sd', sdAssets(this.hwRef()), process.platform === 'win32' ? 'sd-cli.exe' : 'sd-cli');
    for (const [role, c] of Object.entries(m.components)) await this._get('media:' + m.id + ':' + role, c.url, path.join(this.dir, 'image-models', m.id, path.basename(c.file)), c.sha256, c.size, m.name + ' (' + role + ')');
    return this.status().image;
  }

  // Generates one PNG. Returns { file, dataUrl, ms }. onProgress(text).
  generateImage({ prompt, modelId, width = 1024, height = 1024, steps, seed = -1, outDir }, { signal, onProgress = () => {} } = {}) {
    const st = this.status().image;
    const m = AUX.imageModels.find((x) => x.id === (modelId && st.models.includes(modelId) ? modelId : st.models[0]));
    const exe = findFile(path.join(this.dir, 'sd'), process.platform === 'win32' ? 'sd-cli.exe' : 'sd-cli');
    if (!exe || !m) return Promise.reject(new Error('Image generation is not installed. Install it in Models > Voice and images.'));
    prompt = String(prompt || '').trim().slice(0, 2000);
    if (!prompt) return Promise.reject(new Error('Describe the image'));
    const dims = (n) => Math.max(256, Math.min(2048, Math.round(Number(n) / 64) * 64 || 1024));
    const defSteps = Number((/--steps (\d+)/.exec(m.cli) || [])[1]) || 8;
    const cfg = (/--cfg-scale ([\d.]+)/.exec(m.cli) || [])[1] || '1.0';
    fs.mkdirSync(outDir, { recursive: true });
    const file = path.join(outDir, 'image-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png');
    const f = (role) => path.join(this.dir, 'image-models', m.id, path.basename(m.components[role].file));
    const args = ['--diffusion-model', f('diffusion_model'), '--vae', f('vae'), '--llm', f('llm'), '-p', prompt, '--cfg-scale', cfg,
      '--steps', String(Math.max(1, Math.min(50, steps || defSteps))), '-W', String(dims(width)), '-H', String(dims(height)), '-s', String(Number.isInteger(seed) ? seed : -1), '-o', file, '--diffusion-fa'];
    if (os.totalmem() < 24e9) args.push('--offload-to-cpu');
    this.log.add('media', 'Generating image: ' + prompt.slice(0, 120));
    const t0 = Date.now();
    return new Promise((resolve, reject) => {
      const p = spawn(exe, args, { cwd: path.dirname(exe), windowsHide: true });
      const tail = [];
      const onData = (b) => { const s = String(b); for (const l of s.split(/\r|\n/)) if (l.trim()) { tail.push(l); if (tail.length > 40) tail.shift(); if (/step|sampling|decod|load/i.test(l)) onProgress(l.trim().slice(0, 160)); } };
      p.stdout.on('data', onData); p.stderr.on('data', onData);
      const abort = () => { try { p.kill(); } catch { /* gone */ } };
      signal && signal.addEventListener('abort', abort, { once: true });
      p.on('error', reject);
      p.on('close', (code) => {
        signal && signal.removeEventListener('abort', abort);
        if (code === 0 && fs.existsSync(file)) return resolve({ file, dataUrl: 'data:image/png;base64,' + fs.readFileSync(file).toString('base64'), ms: Date.now() - t0, model: m.name });
        reject(new Error(signal && signal.aborted ? 'Stopped' : 'Image generation failed: ' + (tail.filter((l) => /error|fail|out of memory/i.test(l)).slice(-2).join(' ') || 'exit code ' + code)));
      });
    });
  }
}

module.exports = { Media };
