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
          if (name === 'models') {
            for (let i=0; i<100 && !root.querySelector('[aria-label="Find models"]'); i++) await sleep(60);
            root.dispatchEvent(new KeyboardEvent('keydown', { bubbles:true, key:'f', ctrlKey:true, cancelable:true }));
            const finder = root.querySelector('[aria-label="Find models"]');
            if (!finder || document.activeElement !== finder) throw Error('Model finder shortcut failed');
            const matches = text => {
              finder.value = text; finder.dispatchEvent(new Event('input',{bubbles:true}));
              return [...finder.closest('.card').querySelectorAll('.list-item')].filter(el => !el.hidden);
            };
            const total = matches('').length;
            if (!total || !matches('qwen').length || matches('zz-nonexistent-98').length) throw Error('Model filtering failed');
            finder.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'Escape',cancelable:true}));
            if (finder.value || matches('').length !== total) throw Error('Model list did not reset');
          }
          if (name === 'chat') {
            const input = root.querySelector('textarea');
            input.value = 'draft before private'; input.dispatchEvent(new Event('input', {bubbles:true}));
            [...root.querySelectorAll('button.chip')].find(b => b.innerText === 'Incognito').click();
            const p = app.tabs.find(t => t.id === app.active);
            if (!p?.view.incognito() || p.view.el.querySelector('textarea').value) throw Error('Leaked draft');
            await app.closeTab(p.id);
            app.activate(tab.id);
            if (input.value !== 'draft before private') throw Error('Lost original draft');
            input.value = ''; input.dispatchEvent(new Event('input', {bubbles:true}));
          }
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
