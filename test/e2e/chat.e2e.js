'use strict';
// Chat end-to-end test with a real local model (OLLM_TEST_MODEL): Redo, Edit, Read aloud and
// Incognito (no trace on disk, 32-hour wipe). Run with OLLM_E2E=test/e2e/chat.e2e.js.
const fs = require('fs');
const path = require('path');
const harness = require('./harness');

module.exports = async ({ win, DATA, models, assistant, wipeIdleIncognito }) => {
  const t = harness(win, process.env.OLLM_SHOTS || path.join(DATA, 'shots'));
  const { js, waitFor, shot, click, check, sleep } = t;
  if (!process.env.OLLM_TEST_MODEL) throw new Error('Set OLLM_TEST_MODEL to a small GGUF');
  if (!models.installed().some((m) => m.path === process.env.OLLM_TEST_MODEL)) models.import(process.env.OLLM_TEST_MODEL, { name: 'Test model' });
  win.setSize(1280, 820);
  await check('the welcome window sees the installed model and offers nothing to download', async () => {
    await waitFor(`[...document.querySelectorAll('dialog.modal h2')].some((x) => x.textContent === 'Welcome to OLLM')`, 20000, 'welcome');
    await waitFor(`document.querySelector('dialog.modal[open]').textContent.includes('Ready to go')`, 10000, 'ready text');
    await js(`[...document.querySelectorAll('dialog.modal[open] button')].find((b) => b.textContent === 'Start').click()`);
  });
  const V = `[...document.querySelectorAll('#panes > .view')].find((v) => v.offsetParent !== null)`;
  const ask = async (text) => {
    await js(`const v = ${V}; const ta = v.querySelector('textarea'); ta.value = ${JSON.stringify(text)}; ta.dispatchEvent(new Event('input')); v.querySelector('.send').click();`);
    await waitFor(`${V}.querySelector('.status-line') || ${V}.querySelector('.msg .card')`, 30000, 'run started');
    await idle();
  };
  const idle = () => waitFor(`!${V}.querySelector('.status-line') && !document.querySelector('.tab.active .dot')`, 240000, 'run finished');
  const errors = () => js(`return [...${V}.querySelectorAll('.msg .card')].map((c) => c.textContent)`);
  const answers = () => js(`return [...${V}.querySelectorAll('.msg-ai[data-id] .md')].map((n) => n.textContent.trim())`);
  const users = () => js(`return ${V}.querySelectorAll('.msg-user').length`);
  const clickLast = (title) => js(`const b = [...${V}.querySelectorAll('button[title="${title}"]')].pop(); if (!b) throw new Error('no ${title} button'); b.click();`);

  await check('Redo in a normal chat gives a new answer without an error', async () => {
    await click('#new-chat');
    await waitFor(`${V} && ${V}.querySelector('textarea')`);
    await ask('Name one fruit. Reply with one word only. /no_think');
    const first = await answers();
    if (!first.length) throw new Error('no answer');
    await clickLast('Regenerate');
    await waitFor(`${V}.querySelector('.status-line')`, 30000, 'redo started').catch(() => {});
    await idle(); await sleep(1500);
    const errs = await errors();
    if (errs.length) throw new Error(errs.join(' | '));
    if ((await users()) !== 1) throw new Error('the question is shown ' + (await users()) + ' times');
    if (!(await answers()).length) throw new Error('no answer after redo');
    await shot('chat-redo');
  });

  await check('right-click on an answer opens its menu with Redo, Read aloud and Copy', async () => {
    await js(`const m = [...${V}.querySelectorAll('.msg-ai[data-id]')].pop(); const r = m.getBoundingClientRect(); m.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 10 }));`);
    await waitFor(`document.querySelector('.menu') && ['Copy', 'Read aloud', 'Redo this answer'].every((t) => [...document.querySelectorAll('.menu .menu-item')].some((b) => b.textContent.includes(t)))`, 3000, 'message menu');
    await shot('chat-menu');
    await js(`document.querySelector('.menu').remove()`);
  });

  await check('Read aloud starts, shows Stop reading, and stops on a second click', async () => {
    await clickLast('Read aloud');
    await waitFor(`${V}.querySelector('button.on[title="Stop reading"]')`, 15000, 'reading state');
    await clickLast('Stop reading');
    await waitFor(`!${V}.querySelector('button.on[title="Stop reading"]')`, 5000, 'stopped');
    const toasts = await js(`return [...document.querySelectorAll('#toasts .toast.error')].map((x) => x.textContent)`);
    if (toasts.length) throw new Error(toasts.join(' | '));
  });

  await check('Stop keeps what the model wrote and thought so far, also after reopening the chat', async () => {
    await js(`const v = ${V}; const ta = v.querySelector('textarea'); ta.value = 'Write a detailed 800-word story about a lighthouse keeper.'; ta.dispatchEvent(new Event('input')); v.querySelector('.send').click();`);
    await waitFor(`${V}.querySelector('.status-line')`, 30000, 'run started');
    await sleep(6000);
    await js(`${V}.querySelector('.send').click();`); // the send button is the stop button while running
    await idle(); await sleep(1500);
    const last = await js(`const m = [...${V}.querySelectorAll('.msg-ai[data-id]')].pop(); return m ? { text: m.textContent.length, thinking: !!m.querySelector('details.thinking') } : null`);
    if (!last || (!last.thinking && last.text < 20)) throw new Error('nothing kept after Stop: ' + JSON.stringify(last));
    if (!(await js(`return ${V}.textContent.includes('Stopped by you')`))) throw new Error('no Stopped label');
    // Reopen the chat from the sidebar: the stopped answer is still there.
    await js(`[...document.querySelectorAll('.chat-item')][0].click()`); await sleep(1500);
    if (!(await js(`return ${V}.textContent.includes('Stopped by you')`))) throw new Error('stopped answer not saved');
    await shot('chat-stopped');
  });

  const secret = 'zebracornquartz';
  await check('Incognito chat answers, keeps its buttons, and Redo and Edit work', async () => {
    await click('#new-chat');
    await waitFor(`${V} && ${V}.querySelector('textarea')`);
    await js(`[...${V}.querySelectorAll('.chip')].find((c) => c.textContent === 'Incognito').click();`);
    await waitFor(`document.querySelector('.tab.active') && document.querySelector('.tab.active').textContent.includes('Incognito')`, 5000, 'Incognito title');
    await ask(`Repeat this word once: ${secret}. /no_think`);
    if (!(await answers()).length) { await shot('incognito-noanswer'); throw new Error('no Incognito answer: ' + (await js(`return ${V}.querySelector('.messages, .thread, .chat') ? ${V}.innerText.slice(-600) : ${V}.innerText.slice(-600)`))); }
    await clickLast('Regenerate');
    await waitFor(`${V}.querySelector('.status-line')`, 30000).catch(() => {});
    await idle(); await sleep(1000);
    let errs = await errors();
    if (errs.length) throw new Error('redo: ' + errs.join(' | '));
    if ((await users()) !== 1) throw new Error('the question is shown ' + (await users()) + ' times after redo');
    // Edit the question (the modal's textarea, then Send).
    await js(`[...${V}.querySelectorAll('button[title="Edit and resend"]')].pop().click();`);
    await waitFor(`document.querySelector('.modal textarea')`, 5000, 'edit dialog');
    await js(`const ta = document.querySelector('.modal textarea'); ta.value = 'Repeat this word once: ${secret}x. /no_think'; [...document.querySelectorAll('.modal button')].find((b) => b.textContent === 'Send').click();`);
    await waitFor(`${V}.querySelector('.status-line')`, 30000).catch(() => {});
    await idle(); await sleep(1000);
    errs = await errors();
    if (errs.length) throw new Error('edit: ' + errs.join(' | '));
    if ((await users()) !== 1) throw new Error('the question is shown ' + (await users()) + ' times after edit');
    await shot('chat-incognito');
  });

  await check('Incognito leaves no trace in OLLM\'s data folder and is not in the saved session', async () => {
    await sleep(16000); // the session is saved every 15 seconds
    const hits = [];
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); let st; try { st = fs.statSync(p); } catch { continue; } if (st.isDirectory()) { if (!['engines', 'models'].includes(e.name)) walk(p); } else if (st.size < 50e6) { try { if (fs.readFileSync(p).includes(secret)) hits.push(p); } catch { /* locked */ } } } };
    walk(DATA);
    if (hits.length) throw new Error('found in ' + hits.join(', '));
    const sess = fs.readFileSync(path.join(DATA, 'session.json'), 'utf8');
    if (/Incognito/.test(sess)) throw new Error('an Incognito tab was saved in the session');
  });

  await check('after 32 hours without use the Incognito chat is wiped, also on the page', async () => {
    if (!assistant.privateConvs.size) throw new Error('no Incognito chat in memory');
    for (const c of assistant.privateConvs.values()) c.lastUsed = Date.now() - 33 * 3600e3;
    wipeIdleIncognito();
    await waitFor(`!${V}.querySelector('.msg')`, 10000, 'page cleared');
    if (assistant.privateConvs.size) throw new Error('still in memory');
  });

  const failed = t.results.filter((r) => !r.ok);
  console.log(`E2E: ${t.results.length - failed.length}/${t.results.length} passed`);
  return failed.length ? 1 : 0;
};
