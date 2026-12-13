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
      stt: { installed: (hasW && wModels.length > 0) || !!(this.tools && this.tools.sttTool()), engine: this.tools && this.tools.sttTool() ? 'Qwen3-ASR' : 'Whisper', binary: hasW, models: wModels, catalog: AUX.whisperModels.map(({ id, name, size, notes, license }) => ({ id, name, size, notes, license })) },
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
    // Automatic choice: Qwen3-ASR (more accurate, 30 languages) when installed, otherwise Whisper.
    if (!modelId && this.tools && this.tools.sttTool() && Buffer.isBuffer(wav) && wav.toString('latin1', 0, 4) === 'RIFF' && wav.length <= 100 * 1024 * 1024) {
      const f = require('./mediatools').tempWav(wav);
      try { return await this.tools.transcribe(f, { language }); } catch (e) { this.log.add('media', 'Qwen3-ASR failed (' + e.message + '); using Whisper'); } finally { fs.rmSync(f, { force: true }); }
    }
    const exe = findFile(path.join(this.dir, 'whisper'), process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli');
    const st = this.status().stt;
    const m = AUX.whisperModels.find((x) => x.id === (modelId && st.models.includes(modelId) ? modelId : st.models[0]));
    if (!exe || !m) throw new Error('Voice input is not installed. Install it in Models > Voice and images (or Qwen3-ASR in AI tools).');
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

  installImageBinary() { return this._installBinary('sd', sdAssets(this.hwRef()), process.platform === 'win32' ? 'sd-cli.exe' : 'sd-cli'); }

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
      '--steps', String(Math.max(1, Math.min(50, steps || defSteps))), '-W', String(dims(width)), '-H', String(dims(height)), '-s', String(Number.isInteger(seed) ? seed : -1), '-o', file, '--attn-type', 'off,diffusion=flash'];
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

// ---------- video, music and 3D ----------
// A bundle = optional binaries (installed once per kind) + model files in their own folder.
const KINDS = {
  video: { list: () => AUX.videoModels, dir: 'video-models', exe: null },
  model3d: { list: () => AUX.models3d, dir: '3d-models', exe: process.platform === 'win32' ? 'trellis-cli.exe' : 'trellis-cli', bin: 'trellis' },
  music: { list: () => AUX.musicModels, dir: 'music-models', exe: process.platform === 'win32' ? 'ace-lm.exe' : 'ace-lm', bin: 'acestep' },
};

function run(exe, args, { cwd, signal, onLine = () => {}, timeoutMin = 120 }) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, { cwd, windowsHide: true });
    const tail = [];
    const onData = (b) => { for (const l of String(b).split(/\r|\n/)) if (l.trim()) { tail.push(l); if (tail.length > 40) tail.shift(); onLine(l.trim().slice(0, 160)); } };
    p.stdout.on('data', onData); p.stderr.on('data', onData);
    const kill = () => { try { p.kill(); } catch { /* gone */ } };
    const t = setTimeout(kill, timeoutMin * 60000);
    signal && signal.addEventListener('abort', kill, { once: true });
    p.on('error', reject);
    p.on('close', (code) => {
      clearTimeout(t); signal && signal.removeEventListener('abort', kill);
      if (code === 0) resolve(tail);
      else reject(new Error(signal && signal.aborted ? 'Stopped' : (tail.filter((l) => /error|fail|out of memory|not found/i.test(l)).slice(-2).join(' ') || 'exit code ' + code)));
    });
  });
}

Object.assign(Media.prototype, {
  _bundle(kind, id) {
    const k = KINDS[kind];
    const m = k.list().find((x) => x.id === id) || k.list()[0];
    if (!m) throw new Error('Unknown model');
    const files = m.components || m.files;
    const folder = path.join(this.dir, k.dir, m.id);
    const fileOf = (name) => path.join(folder, path.basename(files[name].file));
    const exe = k.exe ? findFile(path.join(this.dir, k.bin), k.exe) : findFile(path.join(this.dir, 'sd'), process.platform === 'win32' ? 'sd-cli.exe' : 'sd-cli');
    const ready = !!exe && Object.keys(files).every((n) => fs.existsSync(fileOf(n)));
    return { k, m, files, folder, fileOf, exe, ready };
  },

  bundleStatus() {
    const out = {};
    for (const kind of Object.keys(KINDS)) out[kind] = KINDS[kind].list().map((m) => { const b = this._bundle(kind, m.id); return { id: m.id, name: m.name, notes: m.notes, license: m.license, openSource: m.openSource, recVramGB: m.recVramGB, size: Object.values(b.files).reduce((n, f) => n + f.size, 0), installed: b.ready, available: kind === 'video' || (m.binaries && (m.binaries.vulkan || []).length > 0) }; });
    return out;
  },

  async installBundle(kind, id) {
    if (!KINDS[kind]) throw new Error('Unknown kind');
    if (process.platform !== 'win32') throw new Error('Video, music and 3D components are prebuilt for Windows only for now'); // shortcut: add Linux/macOS assets when upstream publishes them
    const b = this._bundle(kind, id);
    if (kind === 'video') await this._installBinary('sd', sdAssets(this.hwRef()), 'sd-cli.exe');
    else {
      const assets = (b.m.binaries && b.m.binaries.vulkan) || [];
      if (!assets.length) throw new Error('The program for ' + b.m.name + ' is not published yet');
      await this._installBinary(b.k.bin, assets, b.k.exe);
    }
    for (const [name, f] of Object.entries(b.files)) await this._get('media:' + b.m.id + ':' + name, f.url, b.fileOf(name), f.sha256, f.size, b.m.name + ' (' + name + ')');
    this.log.add('media', 'Installed ' + b.m.name);
    return this.bundleStatus();
  },

  // Text (or image) to video. Returns { file, ms, model }.
  async generateVideo({ prompt, image, width, height, frames, steps, seed = -1, outDir, modelId }, { signal, onProgress } = {}) {
    // The chosen model if installed, otherwise the first installed one (TI2V 5B or A14B).
    const ids = AUX.videoModels.map((m) => m.id).filter((id) => this._bundle('video', id).ready);
    // Automatic choice: the bigger A14B for text-to-video when installed; TI2V 5B for a start image.
    const auto = !image && ids.includes('wan2.2-t2v-a14b') ? 'wan2.2-t2v-a14b' : ids.find((id) => id !== 'wan2.2-t2v-a14b') || ids[0];
    const b = this._bundle('video', ids.includes(modelId) ? modelId : auto);
    if (!b.ready) throw new Error('Video generation is not installed. Install it in Models > Voice and images.');
    prompt = String(prompt || '').trim().slice(0, 2000);
    if (!prompt) throw new Error('Describe the video');
    const d = b.m.defaults;
    const dim = (n, def) => Math.max(256, Math.min(1280, Math.round((Number(n) || def) / 32) * 32));
    const nf = Math.max(5, Math.min(121, Number(frames) || d.frames)); const f4 = nf - ((nf - 1) % 4); // Wan needs 4n+1 frames
    fs.mkdirSync(outDir, { recursive: true });
    const file = path.join(outDir, 'video-' + new Date().toISOString().replace(/[:.]/g, '-') + '.webm');
    const args = ['-M', 'vid_gen', '--diffusion-model', b.fileOf('diffusion_model'), '--t5xxl', b.fileOf('t5xxl'), '--vae', b.fileOf('vae'), '-p', prompt,
      '--cfg-scale', String(d.cfg), '--sampling-method', 'euler', '--steps', String(Math.max(4, Math.min(50, Number(steps) || d.steps))), '--flow-shift', String(d.flowShift),
      '-W', String(dim(width, d.width)), '-H', String(dim(height, d.height)), '--video-frames', String(f4), '--fps', String(d.fps), '-s', String(Number.isInteger(seed) ? seed : -1),
      '-o', file, '--offload-to-cpu', '--vae-tiling', '--attn-type', 'off,diffusion=flash'];
    // Wan 2.2 A14B: a second (high-noise) expert handles the first steps.
    if (b.files.high_noise_diffusion_model) args.push('--high-noise-diffusion-model', b.fileOf('high_noise_diffusion_model'), '--high-noise-steps', String(d.highNoiseSteps || 8));
    let tmp = null;
    if (image) {
      const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/s.exec(String(image));
      if (!m) throw new Error('The start image must be PNG, JPEG or WebP');
      tmp = path.join(os.tmpdir(), 'ollm-init-' + crypto.randomBytes(4).toString('hex') + '.' + m[1].replace('jpeg', 'jpg'));
      fs.writeFileSync(tmp, Buffer.from(m[2], 'base64'));
      args.push('-i', tmp);
    }
    this.log.add('media', 'Generating video: ' + prompt.slice(0, 120));
    const t0 = Date.now();
    try { await run(b.exe, args, { cwd: path.dirname(b.exe), signal, onLine: (l) => /step|sampling|decod|load|frame/i.test(l) && onProgress && onProgress(l) }); }
    finally { if (tmp) fs.rmSync(tmp, { force: true }); }
    if (!fs.existsSync(file)) throw new Error('The video was not created');
    return { file, ms: Date.now() - t0, model: b.m.name };
  },

  // Image to textured 3D model (GLB).
  async generate3D({ image, seed = 42, outDir }, { signal, onProgress } = {}) {
    const b = this._bundle('model3d');
    if (!b.ready) throw new Error('3D generation is not installed. Install it in Models > Voice and images.');
    const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/s.exec(String(image || ''));
    if (!m) throw new Error('Pick a PNG, JPEG or WebP image of one object');
    fs.mkdirSync(outDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const src = path.join(outDir, `model-${stamp}-source.${m[1].replace('jpeg', 'jpg')}`);
    fs.writeFileSync(src, Buffer.from(m[2], 'base64'));
    const file = path.join(outDir, `model-${stamp}.glb`);
    this.log.add('media', 'Generating 3D model from ' + path.basename(src));
    const t0 = Date.now();
    await run(b.exe, [src, file, '--models', b.folder, '--res', '512', '--seed', String(Number.isInteger(seed) ? seed : 42)], { cwd: path.dirname(b.exe), signal, onLine: (l) => onProgress && onProgress(l) });
    if (!fs.existsSync(file)) throw new Error('The 3D model was not created');
    return { file, ms: Date.now() - t0, model: b.m.name };
  },

  // Song from a description and optional lyrics (ace-lm writes lyrics/codes, ace-synth renders audio).
  async generateMusic({ caption, lyrics = '', duration = 0, instrumental = false, seed = -1, outDir }, { signal, onProgress } = {}) {
    const b = this._bundle('music');
    if (!b.ready) throw new Error('Music generation is not installed. Install it in Models > Voice and images.');
    caption = String(caption || '').trim().slice(0, 1000);
    if (!caption) throw new Error('Describe the music');
    fs.mkdirSync(outDir, { recursive: true });
    const base = path.join(outDir, 'song-' + new Date().toISOString().replace(/[:.]/g, '-'));
    const req = { caption, lyrics: instrumental ? '[Instrumental]' : String(lyrics || '').slice(0, 8000), duration: Math.max(0, Math.min(240, Number(duration) || 0)), seed: Number.isInteger(seed) ? seed : -1, output_format: 'mp3' };
    fs.writeFileSync(base + '.json', JSON.stringify(req));
    this.log.add('media', 'Generating music: ' + caption.slice(0, 120));
    const t0 = Date.now();
    const opts = { cwd: path.dirname(b.exe), signal, onLine: (l) => onProgress && onProgress(l) };
    await run(b.exe, ['--models', b.folder, '--request', base + '.json'], opts);
    await run(path.join(path.dirname(b.exe), path.basename(b.exe).replace('ace-lm', 'ace-synth')), ['--models', b.folder, '--request', base + '0.json'], opts);
    const file = base + '00.mp3';
    if (!fs.existsSync(file)) throw new Error('The song was not created');
    let song = {}; try { song = JSON.parse(fs.readFileSync(base + '0.json', 'utf8')); } catch { /* metadata optional */ }
    return { file, ms: Date.now() - t0, model: b.m.name, lyrics: song.lyrics || '', bpm: song.bpm, duration: song.duration };
  },
});

module.exports = { Media };
