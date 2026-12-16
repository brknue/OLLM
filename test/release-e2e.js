'use strict';
// This is loaded by the development-only OLLM_E2E hook with an isolated, temporary profile.
const assert = require('node:assert/strict');
const path = require('node:path');
const { once } = require('node:events');
const { Chats } = require('../src/main/chats');
module.exports = async ({ win, models, settings, DATA, engine }) => {
  const wc = win.webContents;
  wc.setBackgroundThrottling(false);
  const js = (fn, ...args) => wc.executeJavaScript('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  const reload = async () => {
    const done = once(wc, 'did-finish-load');
    wc.reload();
    await done;
    await js(async () => {
      for (let i=0; i<200; i++) {
        if (window.__ollmApp?.tabs.length && document.querySelector('.chat textarea')) return;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      throw Error('Chat did not mount: ' + document.querySelector('.fatal')?.innerText);
    });
  };
  const chats = new Chats(path.join(DATA, 'conversations'));
  const backend = process.platform === 'darwin' && process.arch === 'arm64' ? 'metal' : 'cpu';
  settings.set({ firstRunDone: true, memoryEnabled: false, brainEnabled: false, checkUpdatesOnStart: false, backend });
  const c = chats.create({title:'History test'});
  for (let i=0; i<60; i++) {
    chats.append(c, {role:'user', content:'Question ' + i});
    chats.append(c, {role:'assistant', content:'Answer ' + i});
  }
  chats.save(c);
  await reload();
  const result = await js(async id => {
    const app = window.__ollmApp;
    const wait = async (test, what) => {
      for (let i=0; i<250; i++) {
        const value = test();
        if (value) return value;
        await new Promise(resolve => setTimeout(resolve, 40));
      }
      throw Error('Missing ' + what);
    };
    const field = () => document.querySelector('.chat textarea[aria-label="Message"]');
    const type = (input, value) => { input.value = value; input.dispatchEvent(new Event('input',{bubbles:true})); };
    const key = (el, key, ctrlKey=false) => el.dispatchEvent(new KeyboardEvent('keydown', { bubbles:true, key, ctrlKey, cancelable:true }));
    const menu = (row, action) => {
      getSelection().removeAllRanges();
      row.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true,cancelable:true}));
      const button = [...document.querySelectorAll('.menu-item')].find(x => x.innerText.trim() === action);
      if (!button) throw Error('Missing menu item ' + action);
      button.click();
    };
    app.openChat(id);
    await wait(() => document.querySelectorAll('.messages .msg').length === 120, 'long thread');
    key(field(), 'f', true);
    const search = await wait(() => document.querySelector('dialog input[type=search]'), 'Find');
    type(search, 'Answer 23'); key(search, 'Enter');
    const row = await wait(() => document.querySelector('.msg.found'), 'current hit');
    if (!row.innerText.includes('Answer 23')) throw Error('wrong message');
    menu(row, 'Quote in reply');
    if (!field().value.includes('> Answer 23')) throw Error('quote failed');
    type(field(), 'draft to restore');
    menu(row, 'Branch from here');
    await wait(() => document.querySelectorAll('.messages .msg').length === 48, 'branch');
    key(field(), 'k', true);
    const global = await wait(() => document.querySelector('dialog input[type=search]'), 'Global search');
    type(global, 'Answer 53');
    await wait(() => document.querySelector('dialog button.result strong'), 'local match');
    key(global, 'Enter');
    await wait(() => [...document.querySelectorAll('.msg.found')].some(x => x.innerText.includes('Answer 53')), 'history hit');
    if (field().value !== 'draft to restore') throw Error('lost draft');
    const normal = app.tabs.find(t => t.id === app.active);
    [...normal.view.el.querySelectorAll('button.chip')].find(b => b.textContent === 'Incognito').click();
    const priv = app.tabs.find(t => t.id === app.active);
    if (!priv.view.incognito() || field().value !== '') throw Error('Normal draft crossed into Incognito');
    type(field(), 'secret-canary');
    app.saveSession();
    await new Promise(resolve => setTimeout(resolve, 800));
    const saved = await window.ollm['session:load']();
    if (JSON.stringify(saved).includes('secret-canary')) throw Error('private data saved');
    await app.closeTab(priv.id);
    app.openChat(id);
    await new Promise(resolve => setTimeout(resolve, 700));
    return { tabs:app.tabs.length, closed:app.closed.length, overflow: document.documentElement.scrollWidth - innerWidth };
  }, c.id);
  console.log('History checks', result);
  assert.equal(result.closed, 0);
  assert.equal(result.overflow, 0);
  assert.equal(chats.list().length, 2);
  assert.equal(chats.thread(chats.get(c.id)).length, 120);
  await reload();
  assert.equal(await js(() => document.querySelector('.chat textarea[aria-label="Message"]').value), 'draft to restore');
  // Exercise an actual routing failure without reaching a provider.
  const failure = await js(async () => {
    const app = window.__ollmApp;
    const tab = app.open('chat',{model:'local:unavailable-fixture'});
    tab.view.setPrompt('Keep this question if loading fails');
    tab.view.el.querySelector('.send').click();
    for(let i=0; i<150; i++) {
      if (tab.view.el.innerText.includes('Try again') && !app.running.has(tab.id)) break;
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    return { recovered: tab.view.el.innerText.includes('Try again'), idle: !app.running.has(tab.id),
      route: !!tab.view.el.querySelector('.route'), id:tab.state.convId };
  });
  assert.equal(failure.recovered, true);
  assert.equal(failure.idle, true);
  assert.equal(failure.route, false);
  assert.equal(chats.thread(chats.get(failure.id))[0].content,'Keep this question if loading fails');
  console.log('OLLM_HISTORY_OK', process.platform, process.arch);
  const model = 'qwen3.5-0.8b';
  console.log('Installing verified model and engine', model, backend);
  await engine.install(backend);
  await models.install(model);
  const verified = await models.verify(model);
  assert.ok(verified.ok, verified.reason);
  settings.set({offline: true});
  try {
    const answer = await js(async model => {
      const app = window.__ollmApp;
      const tab = app.open('chat',{model:'local:' + model});
      tab.view.setPrompt('What is 2 + 3? Reply with the number only.');
      tab.view.el.querySelector('.send').click();
      for (let i=0; i<1800; i++) {
        await new Promise(resolve => setTimeout(resolve, 100));
        if (!app.running.has(tab.id)) break;
      }
      return {id:tab.state.convId, busy: app.running.has(tab.id), ui:tab.view.el.querySelector('.messages')?.innerText.slice(-450)};
    }, model);
    console.log('OLLM local answer', answer);
    assert.ok(!answer.busy);
    const turn = chats.thread(chats.get(answer.id)).at(-1);
    assert.equal(turn.role, 'assistant');
    assert.match(turn.content, /\b5\b|five/i);
    assert.match(turn.stats?.arithmetic || '', /^(confirmed|corrected)$/);
    console.log('OLLM_SIMPLE_METRICS', JSON.stringify(turn.stats));
    assert.ok(turn.stats?.usage?.output > 0 && turn.stats.usage.output < 80, 'Unexpectedly long number-only answer');
    // A real model must recover a fact when one intervening answer cannot fit its context.
    const recall = chats.create({title:'Offline recall'});
    chats.append(recall,{role:'user',content:'The observatory project is named ORCHID.'});
    chats.append(recall,{role:'assistant',content:'Understood.'});
    chats.append(recall,{role:'user',content:'Describe a long walk.'});
    chats.append(recall,{role:'assistant',content:'A green field, then a tree. '.repeat(4500)});
    chats.save(recall);
    await js(async (id, model) => {
      const app = window.__ollmApp;
      const tab = app.open('chat', { convId:id, model:'local:' + model });
      for (let i=0; i<200 && tab.view.el.querySelectorAll('.msg').length < 4; i++) await new Promise(resolve => setTimeout(resolve,50));
      if (tab.view.el.querySelectorAll('.msg').length < 4) throw Error('Failed to restore long chat');
      tab.view.setPrompt('What is the observatory project named? Reply with the single name only.');
      tab.view.el.querySelector('.send').click();
      for (let i=0; i<1800; i++) {
        await new Promise(resolve => setTimeout(resolve,100));
        if (!app.running.has(tab.id)) return;
      }
      throw Error('Recall timed out');
    }, recall.id, model);
    const last = chats.thread(chats.get(recall.id)).at(-1);
    assert.equal(last.role,'assistant');
    assert.match(last.content.slice(0,200),/\borchid\b/i);
    console.log('OLLM_RECALL_METRICS', JSON.stringify(last.stats));
    console.log('OLLM_RECALL_OK', process.platform, process.arch);
    console.log('OLLM_LOCAL_OK', process.platform, process.arch);
  } finally { await engine.stopAll(); }
};
