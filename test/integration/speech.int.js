'use strict';
// Real check of local speech (run with Electron's Node: ELECTRON_RUN_AS_NODE=1 npx electron <this> <dataDir>):
// installs Kokoro, VAD, wake word and denoiser (verified downloads), then
//  1. Kokoro reads a sentence and whisper.cpp must transcribe it back (intelligibility),
//  2. "hey computer ..." spoken by Windows triggers the wake word, an unrelated sentence does not,
//  3. the denoiser processes a recording.
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const { Speech, fromWav } = require('../../src/main/speech');
const { Media } = require('../../src/main/media');
const { DownloadManager } = require('../../src/main/downloader');
const { ActivityLog } = require('../../src/main/store');
const hardware = require('../../src/main/hardware');

const dataDir = process.argv[2];
const say = (text, file) => execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; $f=New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono); $s.SetOutputToWaveFile('${file}',$f); $s.Speak('${text}'); $s.Dispose()`]);
(async () => {
  const log = new ActivityLog(path.join(dataDir, 'activity.jsonl'));
  const downloads = new DownloadManager();
  const hw = await hardware.detect(dataDir);
  const media = new Media({ dir: path.join(dataDir, 'media'), downloads, log, hwRef: () => hw });
  await media.installStt('whisper-base');
  const sp = new Speech({ dir: path.join(dataDir, 'speech'), downloads, log, media });
  await sp.install(['kokoro', 'vad', 'kws', 'gtcrn']);
  let ok = true;
  const sentence = 'The weather today is sunny and warm.';
  let t = Date.now();
  const wav = await sp.speak(sentence);
  const ttsMs = Date.now() - t;
  // whisper wants 16 kHz: resample Kokoro's 24 kHz output linearly
  const { samples, sampleRate } = fromWav(wav);
  const n = Math.floor(samples.length * 16000 / sampleRate), r = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = i * sampleRate / 16000, j = Math.floor(x); r[i] = samples[j] + (samples[Math.min(j + 1, samples.length - 1)] - samples[j]) * (x - j); }
  const heard = await media.transcribe(require('../../src/main/speech').toWav(r, 16000), { language: 'en' });
  const words = ['weather', 'today', 'sunny', 'warm'].filter((w) => heard.toLowerCase().includes(w)).length;
  console.log(`TTS: ${ttsMs} ms; whisper heard ${JSON.stringify(heard)}; ${words}/4 words`);
  ok = ok && words >= 3;
  const wakeFile = path.join(dataDir, 'wake.wav'), otherFile = path.join(dataDir, 'other.wav');
  say('Hey computer. Set a timer for ten minutes.', wakeFile);
  say('I went to the market and bought some apples.', otherFile);
  for (const [file, expectWake] of [[wakeFile, true], [otherFile, false]]) {
    const ev = [];
    sp.removeAllListeners('event'); sp.on('event', (e) => ev.push(e));
    sp.startListening({ wake: true, phrase: 'hey computer' });
    const s = fromWav(fs.readFileSync(file)).samples, all = new Float32Array(s.length + 32000); all.set(s, 16000);
    for (let i = 0; i < all.length; i += 1600) sp.feed(all.subarray(i, i + 1600));
    await new Promise((res) => setTimeout(res, 4000));
    sp.stopListening();
    const woke = ev.some((e) => e.type === 'wake'), utt = ev.find((e) => e.type === 'utterance');
    console.log(`WAKE ${expectWake ? 'positive' : 'negative'}: woke=${woke} utterance=${utt ? JSON.stringify(utt.text) : 'none'}`);
    ok = ok && woke === expectWake && (!expectWake || (utt && /timer|ten|10/i.test(utt.text)));
  }
  const clean = sp.denoise(fs.readFileSync(wakeFile));
  console.log('DENOISE:', clean.length, 'bytes');
  console.log(ok ? 'SPEECH OK' : 'SPEECH FAIL');
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
