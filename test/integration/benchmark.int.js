'use strict';
// Benchmark: installs catalog models through the model manager (verified download), then
// measures load time, prompt and generation speed on this PC for each performance profile.
// Run: node test/integration/benchmark.int.js <dataDir> <modelId> [modelId...]
const path = require('path');
const fs = require('fs');
const { Engine } = require('../../src/main/engine');
const { DownloadManager } = require('../../src/main/downloader');
const { Models } = require('../../src/main/models');
const { ActivityLog } = require('../../src/main/store');
const hardware = require('../../src/main/hardware');

const [dataDir, ...ids] = process.argv.slice(2);
(async () => {
  const log = new ActivityLog(path.join(dataDir, 'activity.jsonl'));
  const downloads = new DownloadManager();
  let last = 0;
  downloads.on('update', (i) => { if (Date.now() - last > 15000 || i.state !== 'running') { last = Date.now(); console.log('[dl]', i.label, i.state, i.size ? Math.round((i.received / i.size) * 100) + '%' : '', i.error || ''); } });
  const hw = await hardware.detect(dataDir);
  const backend = hardware.pickBackend(hw);
  const engine = new Engine({ dir: path.join(dataDir, 'engines'), downloads, log });
  await engine.install(backend);
  const models = new Models({ dir: path.join(dataDir, 'models'), downloads, log });
  const rows = [];
  for (const id of ids) {
    const t0 = Date.now();
    const m = await models.install(id);
    console.log('installed', id, 'in', Math.round((Date.now() - t0) / 1000), 's');
    const v = await models.verify(id);
    console.log('verify:', v.reason);
    for (const profile of ['balanced', 'performance', 'low', 'battery']) {
      const plan = hardware.plan(hw, profile, m.size);
      const t1 = Date.now();
      const inst = await engine.ensure('chat', { backend, modelId: id, modelPath: m.path, mmprojPath: process.env.WITH_MMPROJ ? m.mmproj : null, ...plan });
      const loadMs = Date.now() - t1;
      const body = { messages: [{ role: 'user', content: 'Explain how a hash table works, including collisions and resizing.' }], max_tokens: 200, temperature: 0, chat_template_kwargs: { enable_thinking: false } };
      const r = await fetch(inst.baseUrl + '/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + inst.apiKey }, body: JSON.stringify(body) });
      const j = await r.json();
      const row = { model: m.name, profile, backend: profile === 'battery' ? backend + ' (CPU only)' : backend, loadS: +(loadMs / 1000).toFixed(1), promptTps: Math.round(j.timings.prompt_per_second), genTps: Math.round(j.timings.predicted_per_second), ctx: plan.ctx, threads: plan.threads };
      rows.push(row);
      console.log(JSON.stringify(row));
      await engine.stopAll();
    }
  }
  fs.writeFileSync(path.join(dataDir, 'benchmark.json'), JSON.stringify({ at: new Date().toISOString(), cpu: hw.cpu.model.trim(), ram: hw.ram.totalBytes, gpus: hw.gpus.map((g) => g.name + ' ' + Math.round(g.vramBytes / 2 ** 30) + ' GB'), rows }, null, 1));
  console.log('DONE');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
