'use strict';
// End-to-end smoke test in the real app. Needs OLLM_TEST_MODEL (a small GGUF) and an installed
// engine in OLLM_DATA_DIR for the chat step. Screenshots go to OLLM_SHOTS (default: <data>/shots).
const path = require('path');
const fs = require('fs');
const harness = require('./harness');

module.exports = async ({ win, DATA, models, settings }) => {
  const t = harness(win, process.env.OLLM_SHOTS || path.join(DATA, 'shots'));
  const { js, waitFor, shot, click, clickText, check, sleep } = t;
  if (process.env.OLLM_TEST_MODEL && !models.installed().some((m) => m.path === process.env.OLLM_TEST_MODEL)) models.import(process.env.OLLM_TEST_MODEL, { name: 'Test model' });
  win.setSize(1280, 820);

  await check('boots and shows the welcome dialog', async () => {
    await waitFor('document.querySelector("dialog.modal h2")', 20000);
    await shot('01-welcome');
    await clickText('dialog.modal .btn', 'Skip for now');
    await waitFor('!document.querySelector("dialog.modal")');
  });
  await check('home screen with prompt box', async () => {
    await waitFor('document.querySelector(".home h1") && document.querySelector(".composer textarea")');
    await shot('02-home');
  });
  for (const section of ['Models', 'Images', 'Code', 'Terminal', 'Browser', 'Knowledge & memory', 'Skills and tools', 'Activity', 'Settings']) {
    await check('opens ' + section, async () => {
      await clickText('.side-nav button', section);
      await waitFor(`[...document.querySelectorAll('.tab.active .tab-title, .tab.active')].some((n) => n.textContent.length > 0)`);
      await sleep(section === 'Models' ? 1500 : 700);
      const err = await js('return document.querySelector(".fatal") ? document.querySelector(".fatal").textContent : ""');
      if (err) throw new Error(err);
      await shot('03-' + section.replace(/\W+/g, '_'));
    });
  }
  await check('models view lists catalog and hardware', async () => {
    await clickText('.side-nav button', 'Models');
    await waitFor('document.body.innerText.includes("Model library") && document.body.innerText.includes("This computer")', 15000);
    const n = await js('return document.querySelectorAll(".card .list-item").length');
    if (n < 10) throw new Error('only ' + n + ' list items');
  });
  await check('terminal runs a command', async () => {
    await clickText('.side-nav button', 'Terminal');
    await waitFor('document.querySelector(".xterm")', 15000);
    await sleep(2500);
    await js(`const ta = document.querySelector('.view .xterm-helper-textarea'); ta.focus();`);
    win.webContents.focus();
    for (const ch of 'echo ollm-e2e-ok\r') { win.webContents.sendInputEvent({ type: 'char', keyCode: ch }); await sleep(15); }
    await waitFor('[...document.querySelectorAll(".xterm-rows")].some((r) => (r.textContent.match(/ollm-e2e-ok/g) || []).length >= 2)', 15000, 'echo output');
    await shot('04-terminal');
  });
  await check('tabs: new, pin, close and reopen', async () => {
    const before = await js('return document.querySelectorAll(".tab").length');
    await click('.tab-new'); await waitFor('document.querySelector(".menu")'); await clickText('.menu-item', 'Chat');
    await waitFor(`document.querySelectorAll(".tab").length === ${before + 1}`);
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'W', modifiers: ['control'] });
    await waitFor(`document.querySelectorAll(".tab").length === ${before}`);
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'T', modifiers: ['control', 'shift'] });
    await waitFor(`document.querySelectorAll(".tab").length === ${before + 1}`);
    const panes = await js('return document.querySelectorAll("#panes > .view").length');
    if (panes !== 1) throw new Error(panes + ' panes visible after closing tabs (expected 1)');
  });
  if (process.env.OLLM_TEST_MODEL) {
    await check('chat with a local model streams an answer', async () => {
      await click('#new-chat');
      await waitFor('document.querySelector(".tab.active") && document.querySelector(".view .home textarea")');
      await js(`const ta = [...document.querySelectorAll('.home textarea')].pop(); ta.value = 'Reply with exactly: hello from ollm /no_think'; ta.dispatchEvent(new Event('input'));`);
      await js(`[...document.querySelectorAll('.home .send')].pop().click();`);
      await waitFor('document.querySelector(".msg-ai .route")', 60000, 'route line');
      await waitFor('[...document.querySelectorAll(".msg-ai .md")].some((n) => n.textContent.trim().length > 0) && !document.querySelector(".status-line")', 120000, 'answer');
      await shot('05-chat');
      await waitFor('[...document.querySelectorAll(".chat-item")].length > 0', 10000, 'chat in sidebar');
    });
    await check('agent mode lists a workspace folder', async () => {
      const ws = path.join(DATA, 'agent-ws');
      fs.mkdirSync(ws, { recursive: true });
      for (const f of ['a.txt', 'b.txt', 'c.txt']) fs.writeFileSync(path.join(ws, f), 'x');
      settings.set({ workspaces: [ws], permissionMode: 'workspace' });
      await click('#new-chat');
      await waitFor('document.querySelector(".view .home textarea")');
      await js(`const v = document.querySelector('#panes .view'); [...v.querySelectorAll('.chip')].find((c) => c.textContent === 'Agent').click(); const ta = v.querySelector('textarea'); ta.value = 'Use the list_dir tool on the path "." and tell me how many entries there are.'; ta.dispatchEvent(new Event('input')); v.querySelector('.send').click();`);
      await waitFor('document.querySelector(".tool") || document.querySelector(".msg .card")', 120000, 'tool call or error');
      await waitFor('!document.querySelector(".status-line") && !document.querySelector(".tab .dot")', 120000, 'run finished');
      await sleep(800);
      await shot('06-agent');
      const st = await js('return [...document.querySelectorAll("#panes > .view details.tool summary")].map((s) => s.textContent)');
      if (!st.length) throw new Error('no tool call was made');
      if (st.some((x) => /running/.test(x))) throw new Error('tool block still says running: ' + st.join(' | '));
      if (st.length !== new Set(st).size && st.length > 1 && st.every((x) => x === st[0])) { /* repeated calls are allowed */ }
    });
  }
  await check('dark and light themes render', async () => {
    await js(`document.documentElement.dataset.theme = 'light';`);
    await clickText('.side-nav button', 'Settings'); await sleep(600); await shot('07-settings-light');
    await js(`document.documentElement.dataset.theme = 'dark';`);
  });
  const failed = t.results.filter((r) => !r.ok);
  fs.writeFileSync(path.join(process.env.OLLM_SHOTS || path.join(DATA, 'shots'), 'results.json'), JSON.stringify(t.results, null, 1));
  console.log(`E2E: ${t.results.length - failed.length}/${t.results.length} passed`);
  return failed.length ? 1 : 0;
};
