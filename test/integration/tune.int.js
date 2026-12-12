'use strict';
// Real check of model conversion (and fine-tuning when the tool is installed):
// node test/integration/tune.int.js <dataDir> <modelFile.gguf> [finetune]
const path = require('path');
const fs = require('fs');
const { Engine } = require('../../src/main/engine');
const { Models } = require('../../src/main/models');
const { Media } = require('../../src/main/media');
const { Tune } = require('../../src/main/tune');
const { DownloadManager } = require('../../src/main/downloader');
const { ActivityLog } = require('../../src/main/store');
const hardware = require('../../src/main/hardware');

const [dataDir, modelFile, mode] = process.argv.slice(2);
(async () => {
  const log = new ActivityLog(path.join(dataDir, 'activity.jsonl'));
  const downloads = new DownloadManager();
  const hw = await hardware.detect(dataDir);
  const engine = new Engine({ dir: path.join(dataDir, 'engines'), downloads, log });
  const models = new Models({ dir: path.join(dataDir, 'tune-models'), downloads, log });
  const media = new Media({ dir: path.join(dataDir, 'media'), downloads, log, hwRef: () => hw });
  const tune = new Tune({ engine, models, log, media });
  const base = models.installed().find((m) => m.path === modelFile) || models.import(modelFile, { name: 'tune-base' });
  const ask = async (entry) => {
    const backend = hardware.pickBackend(hw);
    const inst = await engine.ensure('chat', { backend, modelId: entry.id, modelPath: entry.path, ...hardware.plan(hw, 'balanced', entry.size) });
    const r = await fetch(inst.baseUrl + '/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + inst.apiKey }, body: JSON.stringify({ messages: [{ role: 'user', content: 'Say hello in one word. /no_think' }], max_tokens: 20 }) });
    const j = await r.json(); await engine.stopAll();
    return j.choices[0].message.content;
  };
  let t = Date.now();
  const q = await tune.quantizeAndRegister(base.id, 'Q8_0', { onProgress: () => {} });
  console.log(`QUANTIZE: ${q.name} ${fs.statSync(q.path).size} bytes in ${Date.now() - t} ms; reply: ${JSON.stringify(await ask(q))}`);
  if (mode === 'finetune') {
    await tune.installFinetune();
    const data = path.join(dataDir, 'train.txt');
    fs.writeFileSync(data, Array.from({ length: 60 }, (_, i) => `The secret code word of OLLM is PELICAN-${i % 3}. OLLM runs AI on your own computer and keeps your data private.`).join('\n'));
    t = Date.now();
    const ft = await tune.finetune(base.id, data, { epochs: 1, ctx: 256, onProgress: (l) => /epoch|loss|train/i.test(l) && console.log('  ', l.slice(0, 120)) });
    console.log(`FINETUNE: ${ft.name} in ${Math.round((Date.now() - t) / 1000)} s; reply: ${JSON.stringify(await ask(ft))}`);
  }
  process.exit(0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
