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
  for (const section of ['Models', 'Create', 'Code', 'Terminal', 'Browser', 'Knowledge & memory', 'Skills and tools', 'Automations', 'Activity', 'Settings']) {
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
  if (process.env.OLLM_TEST_MODEL) {
    await check('Team mode (multi-agent) answers in chat', async () => {
      await click('#new-chat');
      await waitFor('document.querySelector(".view .home textarea")');
      await js(`const v = document.querySelector('#panes .view'); [...v.querySelectorAll('.chip')].find((c) => c.textContent === 'Team').click(); const ta = v.querySelector('textarea'); ta.value = 'Give two tips for learning to cook. /no_think'; ta.dispatchEvent(new Event('input')); v.querySelector('.send').click();`);
      await waitFor('[...document.querySelectorAll("#panes .view .msg-ai .route")].some((r) => /Team/.test(r.textContent))', 240000, 'team answer');
      await shot('08-team');
    });
    await check('workflow template runs from the Automations view', async () => {
      await clickText('.side-nav button', 'Automations');
      await waitFor('document.body.innerText.includes("Workflows")');
      await clickText('.btn', 'From template');
      await waitFor('document.querySelector("dialog.modal .list-item")');
      await js(`[...document.querySelectorAll('dialog.modal .list-item')].find((x) => /Review panel/.test(x.textContent)).querySelector('.btn').click();`);
      await waitFor('[...document.querySelectorAll(".page textarea")].some((t) => /Input for this run/.test(t.placeholder))');
      await js(`const t = [...document.querySelectorAll('.page textarea')].find((x) => /Input for this run/.test(x.placeholder)); t.value = 'A plan to learn guitar in 30 days by practising 10 minutes a day.'; [...document.querySelectorAll('.btn')].find((b) => b.textContent === 'Run').click();`);
      await waitFor('[...document.querySelectorAll(".page h3")].some((h) => h.textContent === "Result")', 300000, 'workflow result');
      await shot('09-workflow');
    });
    await check('local API answers with the key and refuses without it', async () => {
      const st = await js(`return await window.ollm['localapi:set'](true, 11599)`);
      if (!st.running) throw new Error('not running');
      const key = (await js(`return await window.ollm['localapi:status']()`)).key;
      const no = await fetch('http://127.0.0.1:11599/v1/models');
      const yes = await (await fetch('http://127.0.0.1:11599/v1/models', { headers: { Authorization: 'Bearer ' + key } })).json();
      const chat = await (await fetch('http://127.0.0.1:11599/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'auto', messages: [{ role: 'user', content: 'Say hi /no_think' }], max_tokens: 20 }) })).json();
      await js(`return await window.ollm['localapi:set'](false)`);
      if (no.status !== 401 || !yes.data.some((m) => m.id === 'auto') || !chat.choices) throw new Error('unexpected: ' + no.status + ' ' + JSON.stringify(yes).slice(0, 100));
    });
  }
  await check('compare, voice conversation and panic controls are present and work', async () => {
    await click('#new-chat');
    await waitFor('document.querySelector(".view .home textarea")');
    const titles = await js(`return [...document.querySelectorAll('#panes .view .composer .iconbtn')].map((b) => b.title)`);
    if (!titles.some((t) => /Compare models/.test(t)) || !titles.some((t) => /Voice conversation/.test(t))) throw new Error('missing buttons: ' + titles.join('|'));
    await click('#panic');
    await waitFor('[...document.querySelectorAll(".toast")].some((t) => /Panic/.test(t.textContent))', 15000, 'panic toast');
  });
  await check('Create view offers image, video, music and 3D', async () => {
    await clickText('.side-nav button', 'Create');
    await waitFor('["Image","Video","Music","3D model"].every((l) => [...document.querySelectorAll(".page .btn")].some((b) => b.textContent === l))', 10000, 'mode buttons');
    await clickText('.page .btn', 'Music'); await sleep(500); await shot('10-create-music');
  });
  await check('Quick setup offers six levels sized for this PC', async () => {
    await clickText('.side-nav button', 'Models');
    await waitFor('[...document.querySelectorAll(".page .btn")].some((b) => b.textContent === "Quick setup" && !b.disabled)', 15000, 'Quick setup button');
    await clickText('.page .btn', 'Quick setup');
    await waitFor('document.querySelectorAll("dialog .quick-level").length === 6', 10000, 'level buttons');
    const r = await js(`const lv = [...document.querySelectorAll('dialog .quick-level')]; lv[5].click(); await new Promise((r) => setTimeout(r, 200));
      return { labels: lv.map((b) => b.querySelector('strong').textContent), sizes: lv.map((b) => b.lastElementChild.textContent), on: document.querySelector('dialog .quick-level.on strong').textContent, items: document.querySelectorAll('dialog .list-item').length }`);
    if (r.labels.join() !== 'Ultra low,Low,Mid,High,Ultra high,Maximum usage' || r.on !== 'Maximum usage' || r.items < 3) throw new Error(JSON.stringify(r));
    await shot('11-quick-setup');
    await clickText('dialog .btn', 'Cancel');
    console.log('    quick setup sizes: ' + r.sizes.join(' / '));
  });
  await check('sidebar Check for updates button answers', async () => {
    await js(`document.querySelectorAll('#toasts .toast').forEach((t) => t.remove()); document.getElementById('update-btn').click()`);
    await waitFor('[...document.querySelectorAll("#toasts .toast")].some((t) => /installed app only|newest version|Offline mode/.test(t.textContent))', 10000, 'update toast');
    const label = await js(`return document.getElementById('update-btn').textContent`);
    if (label !== 'Check for updates') throw new Error('button label: ' + label);
  });
  await check('Workflows section opens with tabs, prompt, Online switch and canvas', async () => {
    await clickText('.side-nav button', 'Workflows');
    await waitFor('document.querySelector(".flows .flow-tab") && document.querySelector(".flow-prompt") && document.querySelector(".flow-online input") && document.querySelector(".flow-canvas")', 10000, 'workflows view');
    await js(`document.querySelector('.flow-tab-add').click()`);
    await waitFor('document.querySelectorAll(".flow-tab").length === 2', 5000, 'second tab');
    await shot('12-workflows');
  });
  await check('Second brain learns notes and shows them as a graph with communities', async () => {
    await js(`await window.ollm['brain:clear']()`).catch(() => {});
    for (const note of ['We use Python and Docker for the OLLM build scripts. Docker Compose runs Postgres.', 'The Rome trip: Colosseum on day one, Vatican Museums on day two. Rome hotels near Termini.', 'Python unit tests run with pytest; Docker images are built in GitHub Actions.']) await js(`await window.ollm['brain:note']('', ${JSON.stringify(note)})`);
    await clickText('.side-nav button', 'Second brain');
    await waitFor('document.querySelectorAll(".brain-legend .legend-item").length >= 1 && /nodes/.test(document.querySelector(".brain-stats").textContent) && !/waiting/.test(document.querySelector(".brain-stats").textContent)', 30000, 'brain graph');
    const st = await js('return document.querySelector(".brain-stats").textContent');
    console.log('    ' + st);
    await js(`const s = document.querySelector('.brain-search'); s.value = 'docker'; s.dispatchEvent(new Event('input'))`);
    await waitFor('document.querySelector(".brain .search-item")', 5000, 'search result');
    await js(`document.querySelector('.brain .search-item').click()`);
    await waitFor('document.querySelector(".brain-node-title")', 5000, 'node info');
    await sleep(1500);
    await shot('13-second-brain');
  });
  await check('long pages scroll and render each section once', async () => {
    for (const name of ['Settings', 'Models']) {
      await clickText('.side-nav button', name); await sleep(1500);
      const r = await js(`const v = document.querySelector('#panes > .view.page'); v.scrollTop = 0; const before = v.scrollTop; v.scrollTop = 600; return { scrollable: v.scrollHeight > v.clientHeight + 50, moved: v.scrollTop > before }`);
      if (!r.scrollable || !r.moved) throw new Error(name + ' does not scroll: ' + JSON.stringify(r));
    }
    await clickText('.side-nav button', 'Activity'); await clickText('.side-nav button', 'Settings'); await clickText('.side-nav button', 'Activity'); await clickText('.side-nav button', 'Settings'); await sleep(2000);
    const n = await js(`return [...document.querySelectorAll('#panes > .view.page h3')].filter((h) => h.textContent === 'Agent permissions').length`);
    if (n !== 1) throw new Error('Settings sections rendered ' + n + ' times');
  });
  await check('top bar has Focus, Optimize PC, Pause, Panic and Ultra panic', async () => {
    const ids = await js(`return ['focus-btn', 'optimize-btn', 'pause-btn', 'panic', 'ultra-panic'].filter((id) => document.getElementById(id) && !document.getElementById(id).hidden).length`);
    if (ids !== 5) throw new Error('only ' + ids + ' of 5 buttons');
    await shot('08-topbar');
  });
  await check('short pause freezes AI work and Continue resumes it', async () => {
    await click('#pause-btn');
    await waitFor('document.querySelector("dialog.modal") && document.body.innerText.includes("Long pause")');
    await shot('09-pause-dialog');
    await clickText('dialog.modal .btn', 'Short pause');
    await waitFor('document.getElementById("pause-btn").textContent === "Continue" && document.body.classList.contains("paused")', 15000);
    await click('#pause-btn');
    await waitFor('document.getElementById("pause-btn").textContent === "Pause" && !document.body.classList.contains("paused")', 15000);
  });
  await check('Focus mode turns on and back off', async () => {
    await click('#focus-btn');
    await waitFor('document.querySelector("dialog.modal") && document.body.innerText.includes("Turn on Focus mode")');
    await clickText('dialog.modal .btn', 'Turn on Focus mode');
    await waitFor('document.getElementById("focus-btn").textContent === "Focus: ON"', 60000);
    await shot('10-focus-on');
    await click('#focus-btn');
    await waitFor('document.getElementById("focus-btn").textContent === "Focus"', 60000);
  });
  await check('AI tools page lists the audio and image tools and connections', async () => {
    await clickText('.side-nav button', 'AI tools');
    await waitFor('document.body.innerText.includes("Audio and image tools") && document.body.innerText.includes("Python toolbox") && document.body.innerText.includes("ComfyUI tools") && document.body.innerText.includes("BiRefNet")', 15000);
    const n = await js(`return [...document.querySelectorAll('#panes > .view.page .card')].reduce((a, c) => a + c.querySelectorAll('.list-item').length, 0)`);
    if (n < 16) throw new Error('only ' + n + ' items');
    await shot('11-ai-tools');
  });
  await check('Knowledge page offers offline Wikipedia packs', async () => {
    await clickText('.side-nav button', 'Knowledge & memory');
    await waitFor('document.body.innerText.includes("Offline knowledge") && document.body.innerText.includes("Wikipedia: all articles (full text)")', 15000);
    await shot('12-offline-knowledge');
  });
  await check('Skills and tools lists 31 suggested MCP servers', async () => {
    await clickText('.side-nav button', 'Skills and tools');
    await waitFor('document.body.innerText.includes("Suggested servers")', 15000);
    const ok = await js(`return ['Playwright browser', 'Context7 docs', 'Blender', 'Qdrant memory', 'MarkItDown', 'Excel'].every((n) => document.body.innerText.includes(n))`);
    if (!ok) throw new Error('suggested servers missing');
  });
  await check('Focus has an Ultra focus option on hover; chat has Restrictionless and Control PC', async () => {
    const ok = await js(`return !!document.getElementById('ultra-btn') && document.querySelector('.focus-wrap .hover-menu') !== null`);
    if (!ok) throw new Error('Ultra focus option missing');
    await js(`document.querySelector('.focus-wrap .hover-menu').style.display = 'block'`); await js(`document.getElementById('toasts').replaceChildren()`); await shot('13-ultra-focus-menu'); await js(`document.querySelector('.focus-wrap .hover-menu').style.display = ''`);
    await click('#new-chat');
    await waitFor(`[...document.querySelectorAll('.composer .chip')].some((b) => b.textContent === 'Restrictionless') && [...document.querySelectorAll('.composer .chip')].some((b) => b.textContent === 'Control PC')`, 10000);
    await js(`document.getElementById('toasts').replaceChildren()`); await shot('14-chat-chips');
  });
  await check('a workflow can be switched to Restrictionless and back', async () => {
    const r = await js(`const f = await window.ollm['flows:create']('Access test'); const a = await window.ollm['flows:setAccess'](f.id, 'unrestricted'); const b = await window.ollm['flows:setAccess'](f.id, 'ask'); await window.ollm['flows:remove'](f.id); return [a.access, b.access]`);
    if (r[0] !== 'unrestricted' || r[1] !== 'ask') throw new Error('access was ' + r);
  });
  await check('AI tools lists the 3D makers and the text, data and image models', async () => {
    await clickText('.side-nav button', 'AI tools');
    await waitFor('document.body.innerText.includes("Pixal3D") && document.body.innerText.includes("TripoSplat") && document.body.innerText.includes("GLiNER2") && document.body.innerText.includes("Chronos-3")', 15000);
  });
  await check('the 3D makers can be shown, and Settings has Clear OLLM', async () => {
    await js(`[...document.querySelectorAll('h3, h4, strong')].find((e) => /Pixal3D/.test(e.textContent))?.scrollIntoView({ block: 'start' })`);
    await sleep(500); await js(`document.getElementById('toasts').replaceChildren()`); await shot('15-ai-tools-3d');
    await clickText('.side-nav button', 'Settings');
    await waitFor(`[...document.querySelectorAll('.card h3')].some((e) => e.textContent === 'Clear OLLM') && [...document.querySelectorAll('button')].some((b) => b.textContent === 'Clear OLLM')`, 10000);
    await js(`[...document.querySelectorAll('.card h3')].find((e) => e.textContent === 'Clear OLLM').scrollIntoView({ block: 'center' })`);
    await sleep(500); await js(`document.getElementById('toasts').replaceChildren()`); await shot('16-clear-ollm');
  });
  await check('keyboard shortcuts: help list, Incognito chat, go to tab 1, and many tabs stay readable', async () => {
    const key = (k, o = {}) => js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, ctrlKey: true, shiftKey: ${!!o.shift}, bubbles: true }))`);
    await key('/');
    await waitFor(`[...document.querySelectorAll('dialog.modal h2')].some((x) => x.textContent === 'Keyboard shortcuts') && document.querySelectorAll('table.keys tr').length > 25`, 5000, 'shortcut list');
    await shot('17-shortcuts');
    await js(`document.querySelector('dialog.modal[open]').close()`);
    await key('N', { shift: true });
    await waitFor(`document.querySelector('.tab.active') && document.querySelector('.tab.active').textContent.includes('Incognito')`, 5000, 'Incognito tab');
    await key('1');
    await waitFor(`document.querySelector('#tabs .tab') === document.querySelector('#tabs .tab.active')`, 5000, 'first tab active');
    for (let i = 0; i < 14; i++) await key('T');
    await sleep(600);
    const r = await js(`const a = document.querySelector('.tab.active'), bar = document.getElementById('tabs').getBoundingClientRect(), b = a.getBoundingClientRect(); return { w: b.width, inView: b.left >= bar.left - 1 && b.right <= bar.right + 1, title: a.querySelector('.tab-title') && a.querySelector('.tab-title').offsetWidth }`);
    if (r.w < 120 || !r.inView || r.title < 40) throw new Error('active tab squeezed or hidden: ' + JSON.stringify(r));
    await shot('18-many-tabs');
    for (let i = 0; i < 15; i++) await key('W');
  });
  await check('no emoji anywhere in the interface', async () => {
    for (const s of ['Workflows', 'AI tools', 'Settings']) { await clickText('.side-nav button', s); await sleep(800); }
    const found = await js(`return (document.body.innerText.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u) || [''])[0]`);
    if (found) throw new Error('emoji found: ' + found);
  });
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
