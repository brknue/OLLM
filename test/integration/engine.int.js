'use strict';
// Real end-to-end check (downloads ~700 MB): installs the engine for this PC, downloads a tiny
// model with checksum verification, starts llama-server and streams a reply.
// Run: node test/integration/engine.int.js [dataDir] [backend]
const path = require('path');
const os = require('os');
const { Engine } = require('../../src/main/engine');
const { DownloadManager } = require('../../src/main/downloader');
const { ActivityLog } = require('../../src/main/store');
const hardware = require('../../src/main/hardware');

const dataDir = process.argv[2] || path.join(os.tmpdir(), 'ollm-int');
const MODEL = { id: 'qwen3-0.6b-q4', url: 'https://huggingface.co/ggml-org/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q4_0.gguf', sha256: 'da2572f16c06133561ce56accaa822216f2391ef4d37fba427801cd6736417d4', size: 428970080 };

(async () => {
  const log = new ActivityLog(path.join(dataDir, 'activity.jsonl'));
  log.onEntry((e) => console.log('[log]', e.kind, e.detail));
  const downloads = new DownloadManager();
  let lastPct = -1;
  downloads.on('update', (i) => { const p = i.size ? Math.floor((i.received / i.size) * 10) : 0; if (p !== lastPct || i.state !== 'running') { lastPct = p; console.log('[dl]', i.label, i.state, p * 10 + '%', i.error || ''); } });
  const hw = await hardware.detect(dataDir);
  const backend = process.argv[3] || hardware.pickBackend(hw);
  const engine = new Engine({ dir: path.join(dataDir, 'engines'), downloads, log });
  let t = Date.now();
  await engine.install(backend);
  console.log('engine installed in', Date.now() - t, 'ms');
  const modelPath = path.join(dataDir, 'models', 'Qwen3-0.6B-Q4_0.gguf');
  const d = downloads.add({ id: 'model:' + MODEL.id, url: MODEL.url, dest: modelPath, sha256: MODEL.sha256, size: MODEL.size, label: MODEL.id });
  if (!require('fs').existsSync(modelPath)) await new Promise((res, rej) => { d.once('done', res); d.once('failed', (e) => rej(new Error(e))); d.start(); });
  const plan = hardware.plan(hw, 'balanced', MODEL.size);
  t = Date.now();
  const inst = await engine.ensure('chat', { backend, modelId: MODEL.id, modelPath, ...plan });
  console.log('model loaded in', Date.now() - t, 'ms on port', inst.port);
  const noKey = await fetch(inst.baseUrl + '/v1/models');
  console.log('request without key ->', noKey.status, '(expect 401)');
  t = Date.now();
  const r = await fetch(inst.baseUrl + '/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + inst.apiKey },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Answer in one word: what is the capital of France? /no_think' }], max_tokens: 64, stream: false }) });
  const j = await r.json();
  console.log('reply:', JSON.stringify(j.choices[0].message.content), 'timings:', j.timings && Math.round(j.timings.predicted_per_second) + ' tok/s gen,', j.timings && Math.round(j.timings.prompt_per_second) + ' tok/s prompt');
  await engine.stopAll();
  console.log('stopped; instances left:', engine.instances.size);
  process.exit(noKey.status === 401 && String(j.choices[0].message.content).trim().length > 0 ? 0 : 1);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
