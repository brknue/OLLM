'use strict';
// Helpers for end-to-end tests that run inside the real Electron app (OLLM_E2E=<test file>).
const fs = require('fs');
const path = require('path');

module.exports = (win, shotsDir) => {
  fs.mkdirSync(shotsDir, { recursive: true });
  const js = (code) => win.webContents.executeJavaScript(`(async () => { ${code} })()`);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (expr, timeout = 15000, label = expr) => {
    const t = Date.now();
    while (Date.now() - t < timeout) { if (await js(`return !!(${expr})`).catch(() => false)) return true; await sleep(150); }
    throw new Error('Timed out waiting for: ' + label);
  };
  const shot = async (name) => { win.webContents.invalidate(); await sleep(250); const img = await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); fs.writeFileSync(path.join(shotsDir, name + '.png'), img.toPNG()); };
  const click = (sel) => js(`const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('missing ' + ${JSON.stringify(sel)}); e.click();`);
  const clickText = (sel, text) => js(`const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((n) => n.textContent.trim().includes(${JSON.stringify(text)})); if (!e) throw new Error('no ' + ${JSON.stringify(sel)} + ' with text ' + ${JSON.stringify(text)}); e.click();`);
  const results = [];
  const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); console.log('PASS', name); } catch (e) { results.push({ name, ok: false, error: e.message }); console.log('FAIL', name, '-', e.message); await shot('FAIL-' + name.replace(/\W+/g, '_')).catch(() => {}); } };
  return { js, sleep, waitFor, shot, click, clickText, check, results };
};
