'use strict';
// Speech with sherpa-onnx (Apache-2.0), in-process and offline:
//  - text to speech: Kokoro (Apache-2.0), multilingual voices
//  - voice conversation: voice-activity detection (Silero VAD) cuts speech into utterances,
//    which whisper.cpp transcribes (media.js)
//  - wake word: an on-device keyword spotter, only while the user has switched it on
//  - noise removal: GTCRN speech denoiser for recordings
// Models come from catalog/aux-models.json (pinned, SHA-256 verified) and load on first use.

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { EventEmitter } = require('events');
const AUX = require('../../catalog/aux-models.json');

let sherpa = null, sherpaError = null;
try { sherpa = require('sherpa-onnx-node'); } catch (e) { sherpaError = e.message; }

const SR = 16000;

// WAV <-> Float32 (mono, 16-bit PCM).
function toWav(samples, rate) {
  const n = samples.length, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, samples[i])); b.writeInt16LE(Math.round(v < 0 ? v * 0x8000 : v * 0x7fff), 44 + i * 2); }
  return b;
}
function fromWav(buf) {
  if (buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') throw new Error('Not a WAV file');
  let p = 12, fmt = null;
  while (p + 8 <= buf.length) {
    const id = buf.toString('latin1', p, p + 4), size = buf.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = { channels: buf.readUInt16LE(p + 10), rate: buf.readUInt32LE(p + 12), bits: buf.readUInt16LE(p + 22) };
    if (id === 'data') {
      if (!fmt || fmt.bits !== 16) throw new Error('Only 16-bit PCM WAV is supported');
      const frames = Math.floor(size / 2 / fmt.channels), out = new Float32Array(frames);
      for (let i = 0; i < frames; i++) out[i] = buf.readInt16LE(p + 8 + i * 2 * fmt.channels) / 32768;
      return { samples: out, sampleRate: fmt.rate };
    }
    p += 8 + size + (size % 2);
  }
  throw new Error('WAV has no audio data');
}

// Wake phrase -> keyword-spotter tokens: per word '▁' + greedy longest matches in the model's
// BPE vocabulary (matches the model's own keywords.txt for its examples).
function tokenizeKeyword(phrase, vocab) {
  const words = String(phrase).toUpperCase().replace(/[^A-Z' ]/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 6) throw new Error('Use a wake phrase of 1 to 6 words (letters only)');
  const out = [];
  for (const w of words) {
    let rest = w, first = true;
    while (rest) {
      let found = null;
      for (let len = rest.length; len > 0; len--) {
        const t = (first ? '▁' : '') + rest.slice(0, len);
        if (vocab.has(t)) { found = t; rest = rest.slice(len); break; }
      }
      if (!found) throw new Error('Cannot spell "' + w + '" with this wake-word model');
      out.push(found); first = false;
    }
  }
  return out.join(' ');
}

function tarExe() { return process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar'; }

class Speech extends EventEmitter {
  constructor({ dir, downloads, log, media }) {
    super();
    Object.assign(this, { dir, downloads, log, media });
    this.tts = null; this.vad = null; this.kws = null; this.kwsStream = null; this.denoiser = null;
    this.session = null; // { wake, awake, phrase }
  }

  _comp(id) { const c = AUX.speech.find((x) => x.id === id); if (!c) throw new Error('Unknown speech component ' + id); return c; }
  _path(c) { return path.join(this.dir, c.unpackDir || c.file); }
  installed(id) { return fs.existsSync(this._path(this._comp(id))); }

  status() {
    return { available: !!sherpa, error: sherpaError, components: AUX.speech.map((c) => ({ id: c.id, name: c.name, size: c.size, license: c.license, installed: fs.existsSync(this._path(c)) })), session: this.session && { wake: this.session.wake, awake: this.session.awake, phrase: this.session.phrase } };
  }

  async install(ids) {
    for (const id of ids) {
      const c = this._comp(id);
      if (fs.existsSync(this._path(c))) continue;
      const dest = path.join(this.dir, c.file);
      const d = this.downloads.add({ id: 'speech:' + c.id, url: c.url, dest, sha256: c.sha256, size: c.size, label: c.name });
      await new Promise((res, rej) => { d.once('done', res); d.once('failed', (e) => rej(new Error(e))); d.on('update', (i) => { if (i.state === 'cancelled') rej(new Error('Download cancelled')); }); d.start(); });
      if (c.unpackDir) {
        await new Promise((res, rej) => execFile(tarExe(), ['-xf', dest, '-C', this.dir], { windowsHide: true, timeout: 600000 }, (e, _o, se) => (e ? rej(new Error('Could not unpack: ' + String(se || e.message))) : res())));
        fs.rmSync(dest, { force: true });
      }
      this.log.add('speech', 'Installed ' + c.name);
    }
    return this.status();
  }

  _need(id) { if (!sherpa) throw new Error('Speech engine could not load: ' + sherpaError); if (!this.installed(id)) throw new Error(this._comp(id).name + ' is not installed. Install it in Models > Voice and images.'); }

  // Text to speech. Returns WAV bytes.
  async speak(text, { voice = 0, speed = 1 } = {}) {
    this._need('kokoro');
    if (!this.tts) {
      const d = this._path(this._comp('kokoro'));
      this.tts = new sherpa.OfflineTts({ model: { kokoro: { model: path.join(d, 'model.int8.onnx'), voices: path.join(d, 'voices.bin'), tokens: path.join(d, 'tokens.txt'), lexicon: path.join(d, 'lexicon-us-en.txt') + ',' + path.join(d, 'lexicon-zh.txt') } }, numThreads: 2, maxNumSentences: 1 });
    }
    const clean = String(text || '').replace(/```[\s\S]*?```/g, ' ').replace(/[#*_`>|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 4000);
    if (!clean) throw new Error('Nothing to read');
    const sid = Math.max(0, Math.min(102, Number(voice) | 0));
    const audio = await this.tts.generateAsync({ text: clean, sid, speed: Math.max(0.5, Math.min(2, Number(speed) || 1)), enableExternalBuffer: false }); // Electron forbids external buffers
    return toWav(audio.samples, audio.sampleRate);
  }

  // Noise removal for a recording (WAV in, WAV out).
  denoise(wav) {
    this._need('gtcrn');
    if (!this.denoiser) this.denoiser = new sherpa.OfflineSpeechDenoiser({ model: { gtcrn: { model: this._path(this._comp('gtcrn')) } }, numThreads: 2 });
    const { samples, sampleRate } = fromWav(Buffer.from(wav));
    const out = this.denoiser.run({ samples, sampleRate, enableExternalBuffer: false });
    return toWav(out.samples, out.sampleRate);
  }

  // Live listening (voice conversation and wake word). The page sends 16 kHz Float32 chunks.
  startListening({ wake = false, phrase = 'hey computer' } = {}) {
    this._need('vad');
    if (!this.vad) this.vad = new sherpa.Vad({ sileroVad: { model: this._path(this._comp('vad')), threshold: 0.5, minSilenceDuration: 0.6, minSpeechDuration: 0.25, maxSpeechDuration: 30, windowSize: 512 }, sampleRate: SR, numThreads: 1 }, 60);
    this.vad.reset();
    if (wake) {
      this._need('kws');
      const d = this._path(this._comp('kws'));
      const vocab = new Set(fs.readFileSync(path.join(d, 'tokens.txt'), 'utf8').split(/\r?\n/).map((l) => l.split(' ')[0]).filter(Boolean));
      const kwFile = path.join(this.dir, 'wake-keywords.txt');
      fs.writeFileSync(kwFile, tokenizeKeyword(phrase, vocab) + ' @' + phrase.toUpperCase().replace(/\s+/g, '_') + '\n');
      const m = (n) => path.join(d, `${n}-epoch-12-avg-2-chunk-16-left-64.int8.onnx`);
      this.kws = new sherpa.KeywordSpotter({ featConfig: { sampleRate: SR, featureDim: 80 }, modelConfig: { transducer: { encoder: m('encoder'), decoder: m('decoder'), joiner: m('joiner') }, tokens: path.join(d, 'tokens.txt'), numThreads: 1, provider: 'cpu' }, keywordsFile: kwFile, keywordsThreshold: 0.2, keywordsScore: 1.5 });
      this.kwsStream = this.kws.createStream();
    }
    this.session = { wake, awake: !wake, phrase, busy: false };
    this.log.add('speech', wake ? `Listening for the wake phrase "${phrase}"` : 'Voice conversation started');
    return this.status().session;
  }

  stopListening() {
    if (this.session) this.log.add('speech', 'Microphone listening stopped');
    this.session = null; this.kwsStream = null;
  }

  // While OLLM is speaking, audio is ignored so it doesn't hear itself.
  setBusy(b) { if (this.session) { this.session.busy = !!b; if (!b && this.vad) this.vad.reset(); } }
  sleep() { if (this.session && this.session.wake) this.session.awake = false; }

  feed(chunk) {
    const s = this.session;
    if (!s || s.busy) return;
    const samples = chunk instanceof Float32Array ? chunk : new Float32Array(chunk.buffer, chunk.byteOffset, Math.floor(chunk.byteLength / 4));
    if (!s.awake) {
      this.kwsStream.acceptWaveform({ samples, sampleRate: SR });
      while (this.kws.isReady(this.kwsStream)) {
        this.kws.decode(this.kwsStream);
        const r = this.kws.getResult(this.kwsStream);
        if (r && r.keyword) { this.kws.reset(this.kwsStream); s.awake = true; this.vad.reset(); this.log.add('speech', 'Wake phrase heard'); this.emit('event', { type: 'wake' }); }
      }
      return;
    }
    this.vad.acceptWaveform(samples);
    while (!this.vad.isEmpty()) {
      const seg = this.vad.front(false);
      this.vad.pop();
      const copy = Float32Array.from(seg.samples);
      this.emit('event', { type: 'speech-end' });
      this.media.transcribe(toWav(copy, SR), { language: 'auto' })
        .then((text) => { if (text && text.replace(/[^\p{L}\p{N}]/gu, '').length > 1) this.emit('event', { type: 'utterance', text }); })
        .catch((e) => this.emit('event', { type: 'error', error: e.message }));
    }
  }
}

module.exports = { Speech, tokenizeKeyword, toWav, fromWav };
