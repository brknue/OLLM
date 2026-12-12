'use strict';
// Real check of video, 3D and music generation (Windows, large downloads):
// node test/integration/create.int.js <dataDir> video|model3d|music
const path = require('path');
const fs = require('fs');
const { Media } = require('../../src/main/media');
const { DownloadManager } = require('../../src/main/downloader');
const { ActivityLog } = require('../../src/main/store');
const hardware = require('../../src/main/hardware');

const [dataDir, kind] = process.argv.slice(2);
(async () => {
  const log = new ActivityLog(path.join(dataDir, 'activity.jsonl'));
  const downloads = new DownloadManager();
  let last = 0;
  downloads.on('update', (i) => { if (Date.now() - last > 30000 || i.state !== 'running') { last = Date.now(); console.log('[dl]', i.label, i.state, i.size ? Math.round((i.received / i.size) * 100) + '%' : '', i.error || ''); } });
  const hw = await hardware.detect(dataDir);
  const media = new Media({ dir: path.join(dataDir, 'media'), downloads, log, hwRef: () => hw });
  await media.installBundle(kind);
  const outDir = path.join(dataDir, 'images');
  const onProgress = () => {};
  const t0 = Date.now();
  let r;
  if (kind === 'video') r = await media.generateVideo({ prompt: 'A red paper boat floating on a calm blue lake, gentle ripples, sunny day', width: 512, height: 320, frames: 25, steps: 12, seed: 7, outDir }, { onProgress });
  if (kind === 'model3d') {
    const img = fs.readdirSync(outDir).filter((f) => /^image-.*\.png$/.test(f))[0];
    if (!img) throw new Error('Run the image test first (needs a generated picture as input)');
    r = await media.generate3D({ image: 'data:image/png;base64,' + fs.readFileSync(path.join(outDir, img)).toString('base64'), outDir }, { onProgress });
  }
  if (kind === 'music') r = await media.generateMusic({ caption: 'Calm acoustic guitar instrumental, warm and relaxing', instrumental: true, duration: 20, seed: 3, outDir }, { onProgress });
  const size = fs.statSync(r.file).size;
  const head = fs.readFileSync(r.file).subarray(0, 4);
  const valid = { video: () => head.readUInt32BE(0) === 0x1a45dfa3, model3d: () => head.toString() === 'glTF', music: () => head.toString('latin1', 0, 3) === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) }[kind]();
  console.log(`${kind.toUpperCase()}: ${r.file} ${size} bytes in ${Math.round((Date.now() - t0) / 1000)} s, valid format: ${valid}`);
  process.exit(valid && size > 10000 ? 0 : 1);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
