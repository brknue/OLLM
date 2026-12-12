'use strict';
// End-to-end test of the Workflows section with a real local model: prompt -> requirements
// dialog -> planner designs the graph -> run -> answer back at the human.
// Needs a chat model and an engine installed in OLLM_DATA_DIR. Optional: OLLM_TEST_BACKEND.
// Run: OLLM_DATA_DIR=<dir> OLLM_E2E=test/e2e/flows.e2e.js npx electron .
const path = require('path');
const harness = require('./harness');

const PROMPT = 'Write a Python function that checks whether a number is prime, include a few unit tests, and explain how it works in simple words.';

module.exports = async ({ win, DATA, models, settings }) => {
  const t = harness(win, process.env.OLLM_SHOTS || path.join(DATA, 'shots'));
  const { js, waitFor, shot, clickText, check, sleep } = t;
  win.setSize(1400, 860);
  settings.set({ firstRunDone: true, ...(process.env.OLLM_TEST_BACKEND ? { backend: process.env.OLLM_TEST_BACKEND } : {}) });
  console.log('models:', models.installed().map((m) => m.name).join(', '));
  await sleep(1500);
  if (await js('return !!document.querySelector("dialog.modal")')) await clickText('dialog.modal .btn', 'Skip');

  await js(`await window.ollm['brain:clear'](); await window.ollm['skills:installLibrary']({ count: 25 })`);
  await check('Workflows opens with a tab, prompt box and empty canvas', async () => {
    await clickText('.side-nav button', 'Workflows');
    await waitFor('document.querySelector(".flows .flow-tab") && document.querySelector(".flow-empty") && !document.querySelector(".flow-empty").hidden', 10000, 'workflows view');
  });

  let planS = 0;
  await check('planner checks models, then designs a workflow from the prompt', async () => {
    await js(`const p = document.querySelector('.flow-prompt'); p.value = ${JSON.stringify(PROMPT)}; p.dispatchEvent(new Event('input'));`);
    const t0 = Date.now();
    await clickText('.flow-actions .btn', 'Create workflow');
    // 1. Setup: computer access + speed with time estimates.
    await waitFor('document.querySelector("dialog.modal .flow-speed")', 10000, 'setup dialog');
    const setup = await js(`return { access: [...document.querySelectorAll('dialog .flow-choice strong')].map((x) => x.textContent), speeds: [...document.querySelectorAll('dialog .flow-speed')].map((x) => x.innerText.replace(/\\s+/g, ' ')) }`);
    console.log('    access:', setup.access.join(' | '));
    console.log('    speeds:', setup.speeds.join(' | '));
    if (setup.access.length !== 4 || setup.speeds.length !== 7 || !setup.speeds.every((x) => /~\d/.test(x))) throw new Error('setup dialog incomplete');
    await shot('flows-00-setup');
    await js(`[...document.querySelectorAll('dialog .flow-speed')].find((b) => b.querySelector('.flow-speed-name').textContent.replace(/[^A-Za-z ]/g, '').trim() === ${JSON.stringify(process.env.OLLM_TEST_SPEED || 'Mid')}).click()`);
    await clickText('dialog.modal .btn', 'Continue');
    // 2. A code task on a PC without a code model shows the requirements dialog first.
    await sleep(2500);
    if (await js('return !!document.querySelector("dialog.modal")')) {
      const txt = await js('return document.querySelector("dialog.modal").innerText');
      console.log('    requirements dialog:', txt.replace(/\s+/g, ' ').slice(0, 300));
      await shot('flows-01-requirements');
      await clickText('dialog.modal .btn', 'Build with what I have');
    }
    await waitFor('/Workflow ready|Could not create/.test(document.querySelector(".flow-status").textContent)', 20 * 60000, 'planner');
    planS = Math.round((Date.now() - t0) / 1000);
    const st = await js('return document.querySelector(".flow-status").textContent');
    if (/Could not/.test(st)) throw new Error(st);
    const info = await js(`return { nodes: [...document.querySelectorAll('.fnode')].map((n) => n.dataset.id + ':' + n.querySelector('.fnode-label').textContent), edges: document.querySelectorAll('.fedge').length }`);
    console.log(`    planned in ${planS} s: ${info.nodes.length} steps, ${info.edges} connections: ${info.nodes.join(' | ')}`);
    console.log('    status:', st);
    if (info.nodes.length < 4 || !info.nodes.some((n) => n.startsWith('human:')) || !info.nodes.some((n) => n.startsWith('answer:'))) throw new Error('bad graph');
    const loopInfo = await js(`return { decisions: document.querySelectorAll('.fnode-box.decision').length, loops: document.querySelectorAll('.fedge.loop').length, skills: 0 }`);
    console.log('    If steps:', loopInfo.decisions, 'loop connections:', loopInfo.loops);
    const fl = await js(`const id = (await window.ollm['flows:open']())[0]; return await window.ollm['flows:get'](id)`);
    const withSkills = fl.nodes.filter((n) => n.type === 'agent' && (n.skills || []).length);
    console.log('    agents with skills:', withSkills.map((n) => n.label + ' [' + n.skills.join(', ') + ']').join('; '));
    if (!withSkills.length) throw new Error('no agent got a skill');
    await sleep(500);
    await shot('flows-02-designed');
  });

  await check('clicking an agent shows its role, instructions, ability and model', async () => {
    await js(`const n = [...document.querySelectorAll('.fnode')].find((x) => !['human', 'answer'].includes(x.dataset.id)); const b = n.getBoundingClientRect();
      n.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: b.x + 5, clientY: b.y + 5 })); window.dispatchEvent(new PointerEvent('pointerup', { clientX: b.x + 5, clientY: b.y + 5 }));`);
    await waitFor('document.querySelectorAll(".flow-side select").length >= 2 && document.querySelector(".flow-side textarea")', 5000, 'agent editor');
    await shot('flows-02b-agent');
  });
  await check('the workflow runs and the answer comes back to the human', async () => {
    const before = await js(`return [...document.querySelectorAll('.fnode')].map((n) => n.dataset.id).join(',')`);
    const t0 = Date.now();
    await clickText('.flow-actions .btn', 'Run');
    await waitFor('document.querySelector(".fnode.running")', 60000, 'a step running');
    await sleep(1500);
    await shot('flows-03-running');
    await waitFor('/Done in|failed|Stopped/.test(document.querySelector(".flow-status").textContent)', 30 * 60000, 'run');
    const st = await js('return document.querySelector(".flow-status").textContent');
    console.log(`    ran in ${Math.round((Date.now() - t0) / 1000)} s: ${st}`);
    const r = await js(`return { done: document.querySelectorAll('.fnode.done').length, total: document.querySelectorAll('.fnode').length, answer: document.querySelector('.flow-side .md') ? document.querySelector('.flow-side .md').innerText : '' }`);
    console.log(`    ${r.done}/${r.total} steps done; answer ${r.answer.length} chars: ${r.answer.replace(/\s+/g, ' ').slice(0, 300)}`);
    const after = await js(`return [...document.querySelectorAll('.fnode')].map((n) => n.dataset.id).join(',')`);
    if (after !== before) console.log('    steps changed during the run:', before, '->', after);
    await shot('flows-04-answer');
    const rounds = await js(`return [...document.querySelectorAll('.fnode-time')].map((x) => x.textContent).filter((t) => /round|YES|NO/.test(t))`);
    console.log('    If answers / rounds:', rounds.join(' | ') || 'none');
    if (await js('return document.querySelectorAll(".fnode.error").length')) throw new Error('a step failed');
    if (!/def\s+\w+\s*\(/.test(r.answer)) throw new Error('answer has no Python function');
  });

  await check('the second brain learned from the run (real model extraction)', async () => {
    await waitFor(`await (async () => { const g = await window.ollm['brain:graph'](); return g.stats.nodes > 3 && g.stats.queued === 0; })()`, 6 * 60000, 'brain learning').catch(() => {});
    const g = await js(`return await window.ollm['brain:graph']()`);
    console.log(`    brain: ${g.stats.nodes} nodes, ${g.stats.edges} edges, ${g.communities.length} communities; ` + g.nodes.slice(0, 12).map((n) => n.label + ' (' + n.type + ')').join(', '));
    const recall = await js(`return await window.ollm['brain:recall']('python prime number tests')`);
    console.log('    recall: ' + recall.slice(0, 300).replace(/\n/g, ' | '));
    if (g.stats.nodes < 4 || !recall) throw new Error('nothing learned');
    await clickText('.side-nav button', 'Second brain');
    await sleep(5000);
    await shot('flows-05-brain');
    await clickText('.side-nav button', 'Workflows');
    await sleep(800);
  });

  await check('steps can be deleted with the panel button, the Delete key and the right-click menu', async () => {
    const count = () => js('return document.querySelectorAll(".fnode").length');
    const pick = async () => js(`const n = [...document.querySelectorAll('.fnode')].find((x) => !['human', 'answer'].includes(x.dataset.id)); const b = n.getBoundingClientRect();
      n.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: b.x + 5, clientY: b.y + 5 })); window.dispatchEvent(new PointerEvent('pointerup', { clientX: b.x + 5, clientY: b.y + 5 })); return n.dataset.id;`);
    const n0 = await count();
    await pick(); await sleep(300); await clickText('.flow-side .btn', 'Delete step'); await sleep(500);
    const n1 = await count();
    await pick(); await sleep(300); await js(`document.querySelector('.flow-canvas').dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))`); await sleep(500);
    const n2 = await count();
    await js(`const n = [...document.querySelectorAll('.fnode')].find((x) => !['human', 'answer'].includes(x.dataset.id)); const b = n.getBoundingClientRect(); n.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: b.x + 5, clientY: b.y + 5 }))`);
    await sleep(200); await clickText('.flow-menu button', 'Delete step'); await sleep(500);
    const n3 = await count();
    console.log('    steps:', n0, '->', n1, '->', n2, '->', n3);
    if (!(n1 === n0 - 1 && n2 === n1 - 1 && n3 === n2 - 1)) throw new Error('a delete did not work');
    const saved = await js(`return (await window.ollm.invoke('flows:list')).length`).catch(() => -1);
    void saved;
  });

  await check('a second workflow tab can be opened', async () => {
    await js(`document.querySelector('.flow-tab-add').click()`);
    await waitFor('document.querySelectorAll(".flow-tab").length === 2', 5000, 'second tab');
  });

  const failed = t.results.filter((r) => !r.ok);
  console.log(`FLOWS E2E: ${t.results.length - failed.length}/${t.results.length} passed`);
  return failed.length ? 1 : 0;
};
