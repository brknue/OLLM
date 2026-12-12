'use strict';
// Sleep mode with a real model. Chat: an ambiguous request must not be answered with a question.
// Workflow: agents must create and delete files on their own in a temporary folder.
// Run: OLLM_DATA_DIR=<dir with a model + engine> OLLM_E2E=test/e2e/sleep.e2e.js npx electron .
const path = require('path');
const fs = require('fs');
const os = require('os');
const harness = require('./harness');

module.exports = async ({ win, DATA, settings }) => {
  const t = harness(win, process.env.OLLM_SHOTS || path.join(DATA, 'shots'));
  const { js, waitFor, shot, clickText, check, sleep } = t;
  win.setSize(1400, 860);
  settings.set({ firstRunDone: true, ...(process.env.OLLM_TEST_BACKEND ? { backend: process.env.OLLM_TEST_BACKEND } : {}) });
  await sleep(1500);
  if (await js('return !!document.querySelector("dialog.modal")')) await clickText('dialog.modal .btn', 'Skip');

  await check('chat Sleep mode answers an unclear request without asking back', async () => {
    await clickText('button', 'New chat');
    await waitFor('[...document.querySelectorAll(".composer .chip")].some((b) => b.textContent.includes("Sleep"))', 10000, 'chat composer');
    await js(`[...document.querySelectorAll('.view:not([hidden]) .composer .chip, .composer .chip')].filter((b) => b.offsetParent).find((b) => b.textContent.includes('Sleep')).click()`);
    await js(`const ta = [...document.querySelectorAll('.composer textarea')].find((x) => x.offsetParent); ta.value = 'Make me a packing list for my trip.'; ta.dispatchEvent(new Event('input'));`);
    await js(`[...document.querySelectorAll('.composer .send')].find((x) => x.offsetParent).click()`);
    await sleep(3000);
    await waitFor('document.querySelector(".msg-ai") && ![...document.querySelectorAll(".composer .send")].some((b) => b.offsetParent && /Stop/.test(b.title))', 15 * 60000, 'answer');
    const a = await js(`const mds = [...document.querySelectorAll('.msg-ai .md')].filter((x) => x.closest('.view') && !x.closest('.view').hidden && x.offsetParent !== null || true).map((x) => x.textContent).filter((x) => x.length > 100); return mds.pop() || ''`);
    console.log('    automatic "I am away" reply used: ' + await js(`return [...document.querySelectorAll('.msg-user')].some((m) => /Sleep mode: I am away/.test(m.textContent))`));
    console.log('    model / steps: ' + await js(`return [...document.querySelectorAll('.msg-ai')].map((m) => (m.innerText.split('\\n')[0] || '').slice(0, 40)).join(' | ')`));
    console.log('    answer (' + a.length + ' chars): ' + a.replace(/\s+/g, ' ').slice(0, 260) + ' … ' + a.replace(/\s+/g, ' ').slice(-200));
    await shot('sleep-01-chat');
    const lastLine = a.trim().split('\n').filter(Boolean).pop() || '';
    if (a.length < 200) throw new Error('too short');
    if (/\?\s*$/.test(lastLine) && !/assum/i.test(a)) throw new Error('ended with a question instead of deciding');
    console.log('    lists assumptions: ' + /assum/i.test(a));
  });

  if (process.env.OLLM_ONLY_CHAT) { console.log('SLEEP E2E: chat only'); return t.results.some((r) => !r.ok) ? 1 : 0; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ollm-sleep-'));
  fs.writeFileSync(path.join(dir, 'draft.txt'), 'old draft, delete me');
  await check('workflow Sleep mode creates and deletes files on its own', async () => {
    await clickText('.side-nav button', 'Workflows');
    await waitFor('document.querySelector(".flow-prompt")', 10000);
    const task = `In the folder ${dir} : create hello.py that prints "Hello from OLLM", create README.md that explains how to run it, and delete the old file draft.txt in that folder. Do it directly with your tools; do not ask.`;
    const id = await js(`const id = (await window.ollm['flows:open']())[0]; await window.ollm['flows:save']({ id, prompt: ${JSON.stringify(task)}, speed: 'rabbit' }); const f = await window.ollm['flows:setAccess'](id, 'sleep'); return f.access === 'sleep' ? id : null`);
    if (!id) throw new Error('sleep mode not set');
    await js(`document.querySelector('.flow-tab').click()`); await sleep(800);
    await js(`const p = document.querySelector('.flow-prompt'); p.value = ${JSON.stringify(task)}; p.dispatchEvent(new Event('input'));`);
    // Design directly (the setup dialog is covered by the workflow test).
    await js(`await window.ollm['flows:plan'](${JSON.stringify(id)})`);
    await js(`document.querySelectorAll('.flow-tab')[0].click()`); await sleep(1000);
    const chip = await js(`return document.querySelector('.flow-chip.sleep').textContent`);
    console.log('    ' + chip + ' · ' + await js(`return document.querySelector('.flow-status').textContent`));
    await shot('sleep-02-designed');
    const t0 = Date.now();
    await js(`await window.ollm['flows:run'](${JSON.stringify(id)}, ${JSON.stringify(task)})`).catch((e) => console.log('    run error: ' + e.message));
    console.log(`    ran in ${Math.round((Date.now() - t0) / 1000)} s; folder now: ${fs.readdirSync(dir).join(', ')}`);
    await shot('sleep-03-ran');
    const hello = path.join(dir, 'hello.py');
    if (!fs.existsSync(hello)) throw new Error('hello.py was not created');
    if (fs.existsSync(path.join(dir, 'draft.txt'))) throw new Error('draft.txt was not deleted');
    console.log('    hello.py: ' + fs.readFileSync(hello, 'utf8').trim().slice(0, 120));
  });

  const failed = t.results.filter((r) => !r.ok);
  console.log(`SLEEP E2E: ${t.results.length - failed.length}/${t.results.length} passed`);
  return failed.length ? 1 : 0;
};
