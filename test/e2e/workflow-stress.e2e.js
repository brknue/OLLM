'use strict';
// Manual stress test: a 13-step research workflow (4 parallel web researchers with tools, Mid speed,
// Restrictionless) on a real local model. Run with OLLM_DATA_DIR (with engines) and OLLM_TEST_MODEL.
const fs = require('fs');
const path = require('path');
const harness = require('./harness');

module.exports = async ({ win, DATA, models }) => {
  const { js, check, results } = harness(win, path.join(DATA, 'shots'));
  if (process.env.OLLM_TEST_MODEL && !models.installed().some((m) => m.path === process.env.OLLM_TEST_MODEL)) models.import(process.env.OLLM_TEST_MODEL, { name: 'Test model' });
  const topic = process.env.OLLM_STRESS_TOPIC || 'The solar power industry in Germany: market size, the biggest companies, recent news, laws and subsidies, and public opinion';
  const agent = (id, label, cap, instructions) => ({ id, type: 'agent', label, role: label, cap, tools: true, instructions });
  const nodes = [
    { id: 'human', type: 'human_in', label: 'You' },
    agent('plan', 'Research strategist', 'reasoning', 'Plan the research: list the questions and search terms each researcher should use.'),
    agent('r1', 'Market researcher', 'research', 'Search the web for market size, growth and the biggest companies. Use several searches and read the best pages.'),
    agent('r2', 'News researcher', 'research', 'Search the web for news from the last two years. Use several searches and read the best pages.'),
    agent('r3', 'Policy researcher', 'research', 'Search the web for laws, subsidies and regulation. Use several searches and read the best pages.'),
    agent('r4', 'Opinion researcher', 'research', 'Search the web for surveys and public opinion. Use several searches and read the best pages.'),
    agent('ev', 'Evidence collector', 'research', 'Collect the key facts from all researchers with their source links.'),
    agent('syn', 'Analyst', 'reasoning', 'Analyse the evidence and find the main conclusions.'),
    agent('fc', 'Fact checker', 'reasoning', 'Check the conclusions against the sources and correct anything unsupported.'),
    agent('draft', 'Writer', 'writing', 'Write the full report in Markdown.'),
    agent('qa', 'Editor', 'reasoning', 'Check the report for gaps and errors and return the corrected full report.'),
    agent('out', 'Publisher', 'code', 'Save the final report as solar-report.md in the default folder with write_file, then return the report.'),
    { id: 'answer', type: 'human_out', label: 'Back to you' },
  ];
  const edges = [['human', 'plan'], ['plan', 'r1'], ['plan', 'r2'], ['plan', 'r3'], ['plan', 'r4'], ['r1', 'ev'], ['r2', 'ev'], ['r3', 'ev'], ['r4', 'ev'], ['ev', 'syn'], ['syn', 'fc'], ['fc', 'draft'], ['draft', 'qa'], ['qa', 'out'], ['out', 'answer']].map(([from, to]) => ({ from, to }));
  const wc = win.webContents;
  for (const ev of ['did-start-navigation', 'did-navigate', 'did-finish-load', 'render-process-gone', 'unresponsive', 'crashed']) wc.on(ev, (...a) => console.log('WINDOW', ev, JSON.stringify(a.slice(1)).slice(0, 300)));
  wc.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) console.log('CONSOLE', String(e.message).slice(0, 300)); });
  await check('a 13-step web research workflow runs to the end on a local model', async () => {
    const t0 = Date.now();
    const id = await js(`const f = await window.ollm['flows:create']('Stress test');
      await window.ollm['flows:save']({ ...f, prompt: ${JSON.stringify(topic)}, speed: ${JSON.stringify(process.env.OLLM_STRESS_SPEED || 'mid')}, online: true, nodes: ${JSON.stringify(nodes)}, edges: ${JSON.stringify(edges)} });
      await window.ollm['flows:setAccess'](f.id, 'unrestricted');
      window.__stress = null; window.ollm['flows:run'](f.id, ${JSON.stringify(topic)}).then((o) => { window.__stress = { ok: true, result: o.result, skipped: o.skipped }; }, (e) => { window.__stress = { ok: false, error: e.message }; });
      return f.id;`);
    // Follow the run through the saved last run, so a reloaded window does not lose it.
    let r = null;
    while (!r && Date.now() - t0 < 3 * 3600e3) {
      await new Promise((res) => setTimeout(res, 15000));
      r = await js('return window.__stress').catch(() => null);
      if (!r) { const f = await js(`return await window.ollm['flows:get'](${JSON.stringify(id)})`).catch(() => null); if (f && f.lastRun && f.lastRun.at) { const ans = (f.lastRun.steps || {}).answer; r = { ok: !!(ans && ans.state === 'done'), result: ans && ans.result, error: JSON.stringify(Object.values(f.lastRun.steps || {}).filter((x) => x.error).map((x) => x.node + ': ' + x.error)).slice(0, 600), fromLastRun: true }; } }
    }
    if (!r) r = { ok: false, error: 'timed out' };
    const mins = ((Date.now() - t0) / 60000).toFixed(1);
    fs.writeFileSync(path.join(DATA, 'stress-result.json'), JSON.stringify({ mins, ...r }, null, 2));
    console.log('STRESS', mins, 'min', r.ok ? 'ok, ' + String(r.result).length + ' chars, skipped ' + JSON.stringify(r.skipped) : 'FAILED: ' + r.error);
    if (!r.ok) throw new Error(r.error);
  });
  const log = fs.existsSync(path.join(DATA, 'activity.jsonl')) ? fs.readFileSync(path.join(DATA, 'activity.jsonl'), 'utf8').split('\n').filter((l) => /"kind":"(error|automation|engine)"/.test(l)) : [];
  console.log('LOG\n' + log.slice(-40).join('\n'));
  return results.every((x) => x.ok) ? 0 : 1;
};
