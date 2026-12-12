'use strict';
// Real check of voice input and image generation (Windows; downloads ~7 GB for images).
// Speech: Windows' own speech synthesizer says a known sentence into a 16 kHz WAV; whisper must
// transcribe it. Images: generates one 512x512 picture and checks the PNG.
// Run: node test/integration/media.int.js <dataDir> [stt|image|both]
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const { Media } = require('../../src/main/media');
const { DownloadManager } = require('../../src/main/downloader');
const { ActivityLog } = require('../../src/main/store');
const hardware = require('../../src/main/hardware');

const [dataDir, what = 'both'] = process.argv.slice(2);
(async () => {
  const log = new ActivityLog(path.join(dataDir, 'activity.jsonl'));
  const downloads = new DownloadManager();
  let last = 0;
  downloads.on('update', (i) => { if (Date.now() - last > 20000 || i.state !== 'running') { last = Date.now(); console.log('[dl]', i.label, i.state, i.size ? Math.round((i.received / i.size) * 100) + '%' : '', i.error || ''); } });
  const hw = await hardware.detect(dataDir);
  const media = new Media({ dir: path.join(dataDir, 'media'), downloads, log, hwRef: () => hw });
  let ok = true;
  if (what !== 'image') {
    await media.installStt('whisper-base');
    const wav = path.join(dataDir, 'tts.wav');
    const sentence = 'The quick brown fox jumps over the lazy dog.';
    execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono); $s.SetOutputToWaveFile('${wav}', $f); $s.Speak('${sentence}'); $s.Dispose()`]);
    const t0 = Date.now();
    const text = await media.transcribe(fs.readFileSync(wav), { language: 'en' });
    const words = ['quick', 'brown', 'fox', 'lazy', 'dog'].filter((w) => text.toLowerCase().includes(w)).length;
    console.log('STT:', JSON.stringify(text), 'in', Date.now() - t0, 'ms; matched', words, '/ 5 words');
    ok = ok && words >= 4;
  }
  if (what !== 'stt') {
    await media.installImage('z-image-turbo');
    const t0 = Date.now();
    const r = await media.generateImage({ prompt: 'A red bicycle leaning against a white wall, soft daylight, photo', width: 512, height: 512, seed: 42, outDir: path.join(dataDir, 'images') }, { onProgress: () => {} });
    const png = fs.readFileSync(r.file);
    const valid = png.subarray(1, 4).toString() === 'PNG' && png.length > 10000;
    console.log('IMAGE:', r.file, png.length, 'bytes in', Date.now() - t0, 'ms, valid PNG:', valid);
    ok = ok && valid;
  }
  console.log(ok ? 'MEDIA OK' : 'MEDIA FAIL');
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
