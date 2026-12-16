'use strict';
// A fresh local profile and disconnected providers. Never start a workflow or run a command.
const { once } = require('node:events');
const assert = require('node:assert/strict');
module.exports = async ({ win, settings }) => {
  const wc = win.webContents;
  wc.setBackgroundThrottling(false);
  settings.set({ firstRunDone: true, offline: true, checkUpdatesOnStart: false, memoryEnabled: false, brainEnabled: false });
  const done = once(wc, 'did-finish-load');
  wc.reload(); await done;
  const js = (fn, ...args) => wc.executeJavaScript('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  await js(async () => {
    window.testErrors = [];
    addEventListener('error', e => window.testErrors.push(e.message));
    addEventListener('unhandledrejection', e => window.testErrors.push(String(e.reason)));
    for (let i=0; i<200; i++) {
      if (window.__ollmApp?.tabs.length && document.querySelector('.chat textarea')) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw Error('Cannot open workspace');
  });
  const names = ['chat', 'models', 'settings', 'knowledge', 'code', 'terminal', 'browser', 'images',
    'activity', 'automations', 'flows', 'brain', 'extensions', 'studio'];
  const failures = [];
  for (const [width, height, theme] of [[1280,820,'dark'], [800,600,'light']]) {
    win.setSize(width, height);
    for (const name of names) {
      try {
        const r = await js(async (name,theme) => {
          const app = window.__ollmApp;
          const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
          document.documentElement.dataset.theme = theme;
          const tab = name === 'chat' ? app.tabs.find(t => t.type === name) : app.open(name);
          if (app.active !== tab.id) app.activate(tab.id);
          const root = tab.view.el;
          for (let i=0; i<100 && !root.querySelector('button, input, textarea, select, canvas, webview, .xterm, h1, h2, h3'); i++) await sleep(60);
          await sleep(450);
          const bounds = root.getBoundingClientRect();
          const usable = !!root.querySelector('button, input, textarea, select, canvas, webview, .xterm, h1, h2, h3');
          const overflow = document.documentElement.scrollWidth - innerWidth;
          const errors = window.testErrors.splice(0,20);
          const fatal = !!document.querySelector('.fatal');
          const info = { attached:root.isConnected, usable, visible:bounds.width > 0 && bounds.height > 0,
            overflow, fatal, errors, controls:root.querySelectorAll('button,select,input,textarea').length };
          if (name !== 'chat') await app.closeTab(tab.id);
          return info;
        }, name,theme);
        console.log('VIEW',width,name,JSON.stringify(r));
        if (!r.usable || !r.attached || !r.visible || r.fatal || r.overflow > 1 || r.errors.length) failures.push(name + '/' + width);
      } catch (e) { console.error(name, e.message); failures.push(name + '/' + width); }
    }
  }
  assert.deepEqual(failures, []);
  console.log('WORKSPACE_OK',process.platform,names.length,'views at two sizes');
};
