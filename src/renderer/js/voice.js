// Records from the microphone until stopped, then returns 16 kHz mono 16-bit WAV bytes for whisper.cpp.
export async function recordVoice(onReady, maxSeconds = 120) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const rec = new MediaRecorder(stream);
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise((resolve) => { rec.onstop = resolve; });
  rec.start();
  const stop = () => { if (rec.state !== 'inactive') rec.stop(); };
  const timer = setTimeout(stop, maxSeconds * 1000);
  onReady(stop);
  await done;
  clearTimeout(timer);
  stream.getTracks().forEach((t) => t.stop());
  const buf = await new Blob(chunks).arrayBuffer();
  const ctx = new OfflineAudioContext(1, 1, 16000);
  const audio = await ctx.decodeAudioData(buf);
  // Resample to 16 kHz mono.
  const off = new OfflineAudioContext(1, Math.ceil(audio.duration * 16000), 16000);
  const src = off.createBufferSource();
  src.buffer = audio; src.connect(off.destination); src.start();
  const out = await off.startRendering();
  return toWav(out.getChannelData(0), 16000);
}

export function toWav(samples, rate) {
  const n = samples.length;
  const view = new DataView(new ArrayBuffer(44 + n * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); w(36, 'data'); view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, samples[i])); view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
  return new Uint8Array(view.buffer);
}

// Streams the microphone as 16 kHz mono Float32 chunks (as bytes) until the returned stop() is called.
export async function startMicStream(onChunk) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const ctx = new AudioContext({ sampleRate: 16000 });
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(4096, 1, 1); // shortcut: deprecated but universal; move to AudioWorklet if Chromium drops it
  proc.onaudioprocess = (e) => { const f = Float32Array.from(e.inputBuffer.getChannelData(0)); onChunk(new Uint8Array(f.buffer)); };
  src.connect(proc); proc.connect(ctx.destination);
  return () => { proc.disconnect(); src.disconnect(); stream.getTracks().forEach((t) => t.stop()); ctx.close(); };
}

// Plays WAV bytes; resolves when playback ends.
export function playWav(bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  const a = new Audio(url);
  return new Promise((resolve) => { const done = () => { URL.revokeObjectURL(url); resolve(); }; a.onended = done; a.onerror = done; a.play().catch(done); });
}
