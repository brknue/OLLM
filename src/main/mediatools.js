'use strict';
// Native media tools (0.5.0): Qwen3-ASR speech to text, Chatterbox Multilingual V3 voice, Demucs
// stem splitting and Basic Pitch audio-to-MIDI (all run by CrispASR), DeepFilterNet3 noise
// removal, Real-ESRGAN upscaling (run by stable-diffusion.cpp), RIFE in-between frames and
// MOSS-SoundEffect V2. Every program and model file is pinned and SHA-256 verified
// (catalog/aux-models.json > mediaTools) and runs as a separate local program, one job at a time.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const AUX = require('../../catalog/aux-models.json');
const { freePort, _test: { findFile } } = require('./engine');

const MT = AUX.mediaTools;

function run(exe, args, { cwd, signal, timeoutMin = 60 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, { cwd: cwd || path.dirname(exe), windowsHide: true });
    const out = [];
    const keep = (b) => { for (const l of String(b).split(/\r?\n/)) if (l.trim()) { out.push(l); if (out.length > 400) out.shift(); } };
    p.stdout.on('data', keep); p.stderr.on('data', keep);
    const kill = () => { try { p.kill(); } catch { /* gone */ } };
    const t = setTimeout(kill, timeoutMin * 60000);
    signal && signal.addEventListener('abort', kill, { once: true });
    p.on('error', reject);
    p.on('close', (code) => {
      clearTimeout(t); signal && signal.removeEventListener('abort', kill);
      if (code === 0) resolve(out);
      else reject(new Error(signal && signal.aborted ? 'Stopped' : (out.filter((l) => /error|fail|cannot|out of memory/i.test(l)).slice(-2).join(' ') || 'exit code ' + code)));
    });
  });
}

class MediaTools {
  // media: the Media instance (downloads, sd.cpp install)
  constructor({ dir, media, log }) { Object.assign(this, { dir, media, log }); this.busy = null; }

  _tool(id) { const t = MT.tools.find((x) => x.id === id); if (!t) throw new Error('Unknown tool'); return t; }
  _file(t, name) { return path.join(this.dir, 'models', t.id, path.basename(new URL(t.files[name].url).pathname)); }
  _exe(program) {
    if (program === 'sd') return findFile(path.join(this.media.dir, 'sd'), process.platform === 'win32' ? 'sd-cli.exe' : 'sd-cli');
    return findFile(path.join(this.dir, program), MT.programs[program].exe);
  }
  installed(id) { const t = this._tool(id); return !!this._exe(t.program) && Object.keys(t.files).every((n) => fs.existsSync(this._file(t, n))); }

  status() {
    return { available: process.platform === 'win32', busy: this.busy, tools: MT.tools.map((t) => ({ id: t.id, name: t.name, task: t.task, notes: t.notes, license: t.license, recVramGB: t.recVramGB || 0, size: Object.values(t.files).reduce((n, f) => n + f.size, 0) + (this._exe(t.program) ? 0 : (MT.programs[t.program] || { size: 0 }).size || 0), installed: this.installed(t.id) })) };
  }

  async install(id) {
    if (process.platform !== 'win32') throw new Error('These tools are prebuilt for Windows only for now');
    const t = this._tool(id);
    if (!this._exe(t.program)) {
      if (t.program === 'sd') await this.media.installImageBinary();
      else {
        const p = MT.programs[t.program];
        if (p.single) {
          const dest = path.join(this.dir, t.program, p.exe);
          await this.media._get('tools:' + t.program, p.url, dest, p.sha256, p.size, p.name);
        } else await this.media._installBinary(path.relative(this.media.dir, path.join(this.dir, t.program)), [p], p.exe);
      }
    }
    for (const [name, f] of Object.entries(t.files)) await this.media._get('tools:' + t.id + ':' + name, f.url, this._file(t, name), f.sha256, f.size, t.name + (Object.keys(t.files).length > 1 ? ' (' + name + ')' : ''));
    this.log.add('media', 'Installed ' + t.name);
    return this.status();
  }

  async _job(label, fn) {
    if (this.busy) throw new Error('Another tool is still running (' + this.busy + ')');
    this.busy = label;
    try { return await fn(); } finally { this.busy = null; }
  }
  _need(id) { if (!this.installed(id)) throw new Error(this._tool(id).name + ' is not installed (Models > AI tools)'); return this._tool(id); }
  _out(outDir, base, ext) { fs.mkdirSync(outDir, { recursive: true }); return path.join(outDir, `${base}-${new Date().toISOString().replace(/[:.]/g, '-')}.${ext}`); }

  // Best installed speech-to-text tool (larger first), or null.
  sttTool() { return ['qwen3-asr-1.7b', 'qwen3-asr-0.6b'].find((id) => this.installed(id)) || null; }

  async transcribe(wavFile, { language = 'auto', signal } = {}) {
    const id = this.sttTool();
    if (!id) throw new Error('Qwen3-ASR is not installed');
    const t = this._tool(id);
    const base = wavFile.replace(/\.wav$/i, '') + '-text';
    const args = ['--backend', 'qwen3', '-m', this._file(t, 'model'), '-f', wavFile, '-np', '-otxt', '-of', base];
    if (/^[a-z]{2}$/.test(language)) args.push('-l', language);
    try {
      await run(this._exe('crispasr'), args, { cwd: path.dirname(this._file(t, 'model')), signal });
      return fs.readFileSync(base + '.txt', 'utf8').trim();
    } finally { fs.rmSync(base + '.txt', { force: true }); }
  }

  speak(text, { language, outDir, signal } = {}) {
    return this._job('voice', async () => {
      const t = this._need('chatterbox-v3');
      text = String(text || '').trim().slice(0, 3000);
      if (!text) throw new Error('Write the text to speak');
      const file = this._out(outDir, 'speech', 'wav');
      const args = ['--backend', 'chatterbox', '-m', this._file(t, 't3'), '--tts', text, '--tts-output', file];
      if (/^[a-z]{2}$/.test(language || '')) args.push('-l', language);
      // The S3Gen half is found next to the T3 file, so the program runs in the model folder.
      await run(this._exe('crispasr'), args, { cwd: path.dirname(this._file(t, 't3')), signal });
      if (!fs.existsSync(file)) throw new Error('No audio was created');
      return { file };
    });
  }

  separate(input, { outDir, signal } = {}) {
    return this._job('stem splitter', async () => {
      const t = this._need('htdemucs');
      const dir = this._out(outDir, 'stems', 'd').replace(/\.d$/, '');
      fs.mkdirSync(dir, { recursive: true });
      await run(this._exe('crispasr'), ['--separate', '-m', this._file(t, 'model'), '-f', input, '--sep-output-dir', dir], { signal });
      const files = fs.readdirSync(dir).filter((f) => /\.wav$/i.test(f)).map((f) => path.join(dir, f));
      if (!files.length) throw new Error('No stems were created');
      return { dir, files };
    });
  }

  toMidi(input, { outDir, signal } = {}) {
    return this._job('audio to MIDI', async () => {
      const t = this._need('basic-pitch');
      const base = this._out(outDir, 'notes', 'x').replace(/\.x$/, '');
      const out = await run(this._exe('crispasr'), ['--piano', '--backend', 'basic-pitch', '-m', this._file(t, 'model'), '-f', input, '--piano-format', 'midi', '-of', base], { signal });
      const file = base + '.mid';
      if (!fs.existsSync(file)) throw new Error('No MIDI file was created');
      const n = Number((/(\d+) notes/.exec(out.join('\n')) || [])[1]) || 0;
      return { file, notes: n };
    });
  }

  denoise(input, { outDir, signal } = {}) {
    return this._job('noise removal', async () => {
      this._need('deepfilternet3');
      const dir = this._out(outDir, 'clean', 'd').replace(/\.d$/, '');
      fs.mkdirSync(dir, { recursive: true });
      await run(this._exe('deepfilter'), ['-o', dir, input], { signal });
      const f = fs.readdirSync(dir).find((x) => /\.wav$/i.test(x));
      if (!f) throw new Error('No cleaned audio was created (DeepFilterNet reads WAV files)');
      return { file: path.join(dir, f) };
    });
  }

  upscale(input, { anime = false, outDir, signal } = {}) {
    return this._job('upscaler', async () => {
      const t = this._need(anime ? 'realesrgan-anime' : 'realesrgan-x4plus');
      const file = this._out(outDir, 'upscaled', 'png');
      await run(this._exe('sd'), ['-M', 'upscale', '--upscale-model', this._file(t, 'model'), '-i', input, '-o', file], { signal });
      if (!fs.existsSync(file)) throw new Error('No image was created');
      return { file };
    });
  }

  // Frames between two images: count in-betweens at even time steps (RIFE v4.6).
  interpolate(a, b, { count = 3, outDir, signal } = {}) {
    return this._job('in-between frames', async () => {
      this._need('rife');
      const exe = this._exe('rife');
      const dir = this._out(outDir, 'frames', 'd').replace(/\.d$/, '');
      fs.mkdirSync(dir, { recursive: true });
      const n = Math.max(1, Math.min(15, Number(count) || 3));
      fs.copyFileSync(a, path.join(dir, 'frame-00.png'));
      for (let i = 1; i <= n; i++) await run(exe, ['-0', a, '-1', b, '-o', path.join(dir, `frame-${String(i).padStart(2, '0')}.png`), '-m', 'rife-v4.6', '-s', String(i / (n + 1))], { signal, timeoutMin: 10 });
      fs.copyFileSync(b, path.join(dir, `frame-${String(n + 1).padStart(2, '0')}.png`));
      return { dir, files: fs.readdirSync(dir).map((f) => path.join(dir, f)) };
    });
  }

  // MOSS-SoundEffect runs as its own local server for one request, then exits (frees the GPU).
  soundEffect(prompt, { seconds = 5, outDir, signal } = {}) {
    return this._job('sound effects', async () => {
      const t = this._need('moss-sfx');
      prompt = String(prompt || '').trim().slice(0, 500);
      if (!prompt) throw new Error('Describe the sound');
      const port = await freePort();
      // Below ~11 GB of graphics memory the text encoder runs on the CPU so the sound model fits on the GPU.
      const hw = this.media.hwRef && this.media.hwRef();
      const g = hw && hw.gpus ? require('./hardware').bestGpu(hw) : null;
      const lowVram = !g || !g.vramBytes || g.vramBytes < 11e9;
      const p = spawn(this._exe('moss'), ['--model', this._file(t, 'model'), '--host', '127.0.0.1', '--port', String(port), ...(lowVram ? ['--n-gpu-layers', '0'] : [])], { cwd: path.dirname(this._exe('moss')), windowsHide: true, stdio: 'ignore' });
      const stop = () => { try { p.kill(); } catch { /* gone */ } };
      signal && signal.addEventListener('abort', stop, { once: true });
      try {
        let up = false;
        for (let i = 0; i < 600 && !up && p.exitCode === null; i++) { try { up = (await fetch(`http://127.0.0.1:${port}/v1/models`, { signal: AbortSignal.timeout(1000) })).ok; } catch { await new Promise((r) => setTimeout(r, 500)); } }
        if (!up) throw new Error('The sound-effect engine did not start');
        const r = await fetch(`http://127.0.0.1:${port}/sfx`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, seconds: Math.max(1, Math.min(10, Number(seconds) || 5)) }), signal: signal || AbortSignal.timeout(30 * 60000) });
        if (!r.ok) throw new Error('Sound effect failed: HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200));
        const file = this._out(outDir, 'sound', 'wav');
        fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
        return { file };
      } finally { stop(); }
    });
  }
}

// WAV bytes from the recorder -> temp file path (caller deletes).
function tempWav(bytes) {
  const f = path.join(os.tmpdir(), 'ollm-rec-' + crypto.randomBytes(4).toString('hex') + '.wav');
  fs.writeFileSync(f, bytes);
  return f;
}

module.exports = { MediaTools, tempWav, MT };
