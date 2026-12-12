'use strict';
// Model quality check: for each catalog model (verified download), load it on this PC's engine and
// test what workflows and chat rely on: a plain answer with hidden thinking off, a workflow design
// as structured JSON (must pass repair + validation), an If-step yes/no judgement, translation for
// translation models, and the measured speed. Prints one JSON line per model and a summary table.
// Run: node test/integration/models.int.js <dataDir> <backend> [--delete-after] [modelId ...]
//      (no ids = every chat model in the catalog that fits this PC; extra GGUF paths with path=<file>)
const path = require('path');
const fs = require('fs');
const { Engine } = require('../../src/main/engine');
const { DownloadManager } = require('../../src/main/downloader');
const { Models } = require('../../src/main/models');
const { ActivityLog } = require('../../src/main/store');
const hardware = require('../../src/main/hardware');
const { streamOpenAI } = require('../../src/main/providers');
const flows = require('../../src/main/flows');

const args = process.argv.slice(2);
const dataDir = args[0], backend = args[1] || 'cuda13';
const delAfter = args.includes('--delete-after');
const ids = args.slice(2).filter((a) => !a.startsWith('--'));

const BUILD_SCHEMA = { type: 'object', properties: { title: { type: 'string' }, nodes: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, type: { type: 'string', enum: ['agent', 'decision', 'merge'] }, label: { type: 'string' }, role: { type: 'string' }, instructions: { type: 'string' }, question: { type: 'string' }, cap: { type: 'string', enum: flows.CAPS } }, required: ['id', 'type', 'label'] } }, edges: { type: 'array', items: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, branch: { type: 'string', enum: ['yes', 'no', ''] } }, required: ['from', 'to'] } } }, required: ['title', 'nodes', 'edges'] };
const JUDGE_SCHEMA = { type: 'object', properties: { answer: { type: 'string', enum: ['yes', 'no'] }, reason: { type: 'string' } }, required: ['answer', 'reason'] };
const rf = (name, schema) => ({ type: 'json_schema', json_schema: { name, schema, strict: true } });

(async () => {
  const log = new ActivityLog(path.join(dataDir, 'models-int.jsonl'));
  const downloads = new DownloadManager();
  let last = 0;
  downloads.on('update', (i) => { if (Date.now() - last > 30000 || i.state === 'done') { last = Date.now(); console.error('[dl]', i.label, i.state, i.size ? Math.round((i.received / i.size) * 100) + '%' : ''); } });
  const hw = await hardware.detect(dataDir);
  const engine = new Engine({ dir: path.join(dataDir, 'engines'), downloads, log });
  if (!engine.serverPath(backend)) await engine.install(backend);
  const models = new Models({ dir: path.join(dataDir, 'models'), downloads, log });
  const ramGB = hw.ram.totalBytes / 1e9;
  const list = ids.length ? ids : models.catalog().filter((m) => !(m.tasks || []).every((t) => t === 'embedding') && !/fim/.test(m.id) && m.minRamGB <= ramGB + 0.5).map((m) => m.id);
  const rows = [];
  for (const id of list) {
    const row = { id };
    let imported = null;
    try {
      const pre = models.installed().find((m) => m.id === id && !m.missing);
      let m = pre;
      if (id.startsWith('path=')) { imported = models.import(id.slice(5), { name: path.basename(id.slice(5)) }); m = imported; row.id = m.name; }
      else if (!m) { const t0 = Date.now(); m = await models.install(id); row.downloadS = Math.round((Date.now() - t0) / 1000); }
      row.name = m.name; row.sizeGB = +(m.size / 1e9).toFixed(1);
      const tasks = m.tasks || [];
      const slots = hardware.parallelSlots(hw, m.size);
      const plan = hardware.plan(hw, 'balanced', m.size);
      const t1 = Date.now();
      const inst = await engine.ensure('chat', { backend, modelId: m.id, modelPath: m.path, ...plan, parallel: slots });
      row.loadS = +((Date.now() - t1) / 1000).toFixed(1); row.slots = slots;
      const ask = async (messages, max, extra = {}) => streamOpenAI({ base: inst.baseUrl + '/v1', key: inst.apiKey, model: m.id, messages, params: { max_tokens: max, temperature: 0.2, chat_template_kwargs: { enable_thinking: false }, ...extra }, onDelta: () => {} });
      const text = (r) => String(r.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim() || String(r.reasoning || '').trim();
      // 1. Plain answer, thinking off.
      const a = await ask([{ role: 'user', content: 'What is 17 * 23? Reply with only the number.' }], 40);
      row.answer = /391/.test(text(a)) ? 'ok' : 'wrong: ' + text(a).slice(0, 40);
      row.tps = a.timings ? Math.round(a.timings.predicted_per_second) : null;
      if (tasks.includes('translation') && !tasks.includes('reasoning')) {
        const t = await ask([{ role: 'user', content: 'Translate to German: "The weather is nice today and we are going to the lake."' }], 80);
        row.translation = /Wetter|heute|See/i.test(text(t)) ? 'ok' : 'bad: ' + text(t).slice(0, 60);
      }
      if (!tasks.includes('vision') || tasks.includes('chat')) {
        // 2. Workflow design as structured JSON.
        const t2 = Date.now();
        const b = await ask([{ role: 'system', content: 'You design multi-agent AI workflows.' }, { role: 'user', content: 'Design a workflow (4 to 7 steps) for: "Write a Python script that renames photos by the date they were taken, test it and fix bugs." Use agents (with label, role, instructions, cap) and a "decision" step with a yes/no question whose "yes" branch goes back to a debugger. Edges may have "branch": "yes" or "no". Reply only with JSON {"title","nodes","edges"}.' }], 2500, { response_format: rf('workflow', BUILD_SCHEMA) });
        row.planS = Math.round((Date.now() - t2) / 1000);
        const j = flows.parseJson(text(b)); // the same parser the app uses
        if (!j) { row.workflow = 'invalid JSON'; fs.writeFileSync(path.join(dataDir, 'raw-' + String(row.id).slice(0, 30) + '.txt'), text(b)); }
        else {
          try {
            const wf = flows.repair(j, { online: false }); flows.validate(wf);
            row.workflow = `ok: ${j.nodes.length} steps, ${j.nodes.filter((n) => n.type === 'decision').length} If, ${wf.edges.filter((e) => e.loop).length} loop`;
          } catch (e) { row.workflow = 'repair failed: ' + e.message; }
        }
        // 3. If-step judgement (one yes case, one no case).
        const judge = async (work) => { const r = await ask([{ role: 'system', content: 'You judge a yes/no question about the work below for an automated workflow. Answer strictly from the text.' }, { role: 'user', content: `Question: Did the tester report any bugs or failing tests?\n\nWork to judge:\n${work}\n\nReply as JSON.` }], 200, { response_format: rf('judgement', JUDGE_SCHEMA) }); try { const s = text(r); return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)).answer; } catch { return 'invalid'; } };
        const y = await judge('Tester report: 2 of 5 tests fail. Bug: rename() crashes on photos without EXIF data; Bug: duplicate dates overwrite files.');
        const n = await judge('Tester report: all 5 tests pass. Edge cases (no EXIF, duplicates, unicode names) are handled correctly. No bugs found.');
        row.judge = y === 'yes' && n === 'no' ? 'ok' : `wrong (${y}/${n})`;
      }
    } catch (e) { row.error = e.message.slice(0, 200); }
    await engine.stop('chat').catch(() => {});
    console.log(JSON.stringify(row));
    rows.push(row);
    if (imported) models.remove(imported.id);
    else if (delAfter && row.downloadS !== undefined) { try { models.remove(id); } catch { /* ignore */ } }
  }
  console.log('\n| Model | Size | Speed | Answer | Workflow JSON | If judge | Notes |\n|---|---|---|---|---|---|---|');
  for (const r of rows) console.log(`| ${r.name || r.id} | ${r.sizeGB || '?'} GB | ${r.tps ?? '?'} tok/s | ${r.answer || '-'} | ${r.workflow || '-'} | ${r.judge || '-'} | ${[r.translation && 'translation ' + r.translation, r.error, r.slots > 1 ? r.slots + ' slots' : ''].filter(Boolean).join('; ')} |`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
