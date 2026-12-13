// Top-bar PC controls: Focus mode, Optimize PC, Pause (short/long) and Ultra panic.
import { api, h, toast, modal, guard } from './ui.js';

const $ = (id) => document.getElementById(id);
let st = { focus: false, paused: false, optimized: false };

function render() {
  const f = $('focus-btn'), p = $('pause-btn'), u = $('ultra-btn');
  document.body.classList.toggle('ultra', !!st.ultra);
  u.textContent = st.ultra ? 'Exit Ultra focus' : 'Ultra focus';
  f.classList.toggle('on', !!st.focus);
  f.textContent = st.ultra ? 'Exit Ultra focus' : st.focus ? 'Focus: ON' : 'Focus';
  f.setAttribute('aria-pressed', String(!!st.focus));
  p.classList.toggle('on', !!st.paused);
  p.textContent = st.paused ? 'Continue' : 'Pause';
  document.body.classList.toggle('paused', !!st.paused);
}

async function refresh() { st = await api['system:status']().catch(() => st); render(); return st; }

async function toggleUltra() {
  const r = await guard(() => api['system:ultra'](!st.ultra));
  if (!r) return;
  await refresh();
  if (st.ultra) toast(`Ultra focus on: ${r.frozen || 0} programs frozen. Ctrl+Alt+F or Exit Ultra focus turns it off.`);
  else if (r.ultra === false) toast('Ultra focus off: everything is back to normal');
}

async function toggleFocus() {
  if (st.ultra) return toggleUltra();
  if (!st.focus) {
    const ok = await modal('Focus mode', h('div',
      h('p', 'Give OLLM all of your PC\'s power. Every other program drops to the lowest CPU priority (it keeps running, so nothing is lost or closed). OLLM, Codex, ChatGPT, Claude and Claude Code run at high priority, and Windows switches to its maximum performance power plan.'),
      h('p.muted.small', 'Turn Focus mode off to put every program back exactly as it was. If OLLM closes while Focus mode is on, priorities are restored the next time it starts.')),
    [{ label: 'Cancel', value: false }, { label: 'Turn on Focus mode', value: true, primary: true }]);
    if (!ok) return;
  }
  const r = await guard(() => api['system:focus'](!st.focus));
  if (!r) return;
  await refresh();
  toast(st.focus ? `Focus mode on: ${r.lowered || 0} other programs slowed down, ${r.raised || 0} AI programs sped up` : 'Focus mode off: everything is back to normal');
}

async function optimize() {
  const ok = await modal('Optimize PC', h('div',
    h('p', 'OLLM will switch Windows to the maximum performance power plan, make OLLM use your fast graphics card, unload idle models, delete temporary files older than a day, and show what slows your PC down.'),
    h('p.muted.small', 'Nothing is uninstalled and no system files are changed. "Undo" restores the power plan and graphics setting.')),
  [{ label: 'Cancel', value: false }, { label: 'Optimize now', value: true, primary: true }]);
  if (!ok) return;
  toast('Optimizing…');
  const r = await guard(() => api['system:optimize']());
  if (!r) return;
  const again = await modal('PC optimized', h('ul', r.report.map((x) => h('li', x))), [{ label: 'Undo', value: 'undo' }, { label: 'Done', value: true, primary: true }]);
  if (again === 'undo') { await guard(() => api['system:undoOptimize']()); toast('Optimization undone'); }
  refresh();
}

async function pauseMenu() {
  if (st.paused) {
    await guard(() => api['pause:short'](false));
    await refresh();
    toast('Continuing: OLLM picks up where it stopped');
    return;
  }
  const choice = await modal('Pause OLLM', h('div',
    h('p', h('strong', 'Short pause'), ' — for gaming or anything that needs your PC right now. All AI work freezes instantly, idle models leave your graphics memory, and nothing is lost. Click Continue to pick up exactly where it stopped.'),
    h('p', h('strong', 'Long pause'), ' — to turn off your PC. OLLM saves the progress of running workflows and chats (in under a minute) and closes. When you start OLLM again it offers to continue, and deletes the saved data once it has been used.')),
  [{ label: 'Cancel', value: false }, { label: 'Long pause', value: 'long' }, { label: 'Short pause', value: 'short', primary: true }]);
  if (choice === 'short') {
    await guard(() => api['pause:short'](true));
    await refresh();
    toast('Paused. Click Continue in the top bar when you are done.');
  } else if (choice === 'long') {
    const r = await guard(() => api['pause:long']());
    if (r) toast(`Saved ${r.flows} workflows and ${r.chats} chats in ${r.seconds.toFixed(1)} s. OLLM is closing; you can turn off your PC.`);
  }
}

async function offerResume() {
  const s = await refresh();
  const r = s.resumable;
  if (!r) return;
  const n = (r.flows || []).length, c = (r.chats || []).length;
  const v = await modal('Continue where you left off?', h('p', `Before the long pause (${new Date(r.at).toLocaleString()}) ${n} workflow${n === 1 ? '' : 's'} and ${c} chat${c === 1 ? '' : 's'} were still running. Finished steps are kept, so only the remaining work runs.`),
    [{ label: 'Discard', value: 'discard' }, { label: 'Later', value: false }, { label: 'Continue', value: 'go', primary: true }]);
  if (v === 'go') { const x = await guard(() => api['pause:continue']()); if (x) toast(`Continuing ${x.flows} workflows and ${x.chats} chats`); }
  else if (v === 'discard') { await api['pause:discard'](); toast('Saved pause data deleted'); }
}

async function ultraPanic() {
  // The three confirmations happen in native Windows dialogs (main process).
  const ok = await guard(() => api['privacy:ultraPanic']());
  if (ok) toast('Wiping OLLM…');
}

export function setupSystemControls() {
  $('focus-btn').addEventListener('click', toggleFocus);
  $('ultra-btn').addEventListener('click', toggleUltra);
  $('optimize-btn').addEventListener('click', optimize);
  $('pause-btn').addEventListener('click', pauseMenu);
  $('ultra-panic').addEventListener('click', ultraPanic);
  api.on('system:changed', refresh);
  offerResume();
}
