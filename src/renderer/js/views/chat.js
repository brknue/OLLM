// Chat tab: conversation, streaming answers, agent tool calls, branches, attachments, voice and screen input.
import { api, h, icon, iconBtn, btn, toast, modal, guard, markdown, cleanErr, select } from '../ui.js';
import { setRunning, popMenu } from '../app.js';
import { recordVoice, startMicStream, toWav } from '../voice.js';
import { readAloud, stopReading } from '../reader.js';

const SUGGESTIONS = [
  'Explain how vector databases work, simply',
  'Write a Python script that renames photos by date',
  'Plan a 3-day trip to Lisbon on a budget',
  'Review this code for bugs',
];

export function create(tab, app) {
  const el = h('section.chat');
  const s = { convId: tab.state.convId || null, model: tab.state.model || 'auto', agent: !!tab.state.agent, research: false, isPrivate: !!tab.state.isPrivate, knowledgeId: tab.state.knowledgeId || '', persona: tab.state.persona || '', attachments: [], runId: null, thread: [], privateId: 'p' + tab.id + '-' + Date.now() };
  let revision = 0, loading = false, disposed = false;
  let live = null; // { el, content, reasoning, status, tools }

  const scroll = h('div.chat-scroll');
  const messages = h('div.messages');
  scroll.append(messages);
  const textarea = h('textarea', { rows: 1, placeholder: 'Ask anything, or describe a task', 'aria-label': 'Message' });
  const attachBox = h('div.attachments');
  const sendBtn = h('button.send', { type: 'button', title: 'Send (Enter)', 'aria-label': 'Send', onclick: () => (s.runId ? stop() : send()) }, icon('send', 16));
  const modelSel = h('select', { 'aria-label': 'Model', title: 'Model: Auto picks the best installed model for each request' });
  const kbSel = h('select', { 'aria-label': 'Knowledge base', title: 'Answer from your documents' });
  const personaSel = h('select', { 'aria-label': 'Persona', title: 'Personality / system prompt' });
  const chip = (label, key, title) => { const b = h('button.chip' + (s[key] ? '.on' : ''), { type: 'button', title, 'aria-pressed': String(!!s[key]), onclick: () => { if (key === 'isPrivate' && (s.runId || loading)) { toast('Wait for the chat or stop the answer first.'); return; }
    if (key === 'isPrivate' && !s.isPrivate && (s.convId || textarea.value || s.attachments.length || s.thread.length)) {
      stopTalk(); stopReading();
      app.open('chat', { isPrivate: true, model: s.model.startsWith('local:') ? s.model : 'auto' });
      toast('Incognito opened in a new tab. Your chat and draft are still in the previous tab.');
      return;
    }
    s[key] = !s[key]; b.classList.toggle('on', s[key]); b.setAttribute('aria-pressed', String(s[key])); if (s[key] && ['agent', 'research', 'team'].includes(key)) for (const [k, c] of [['agent', agentChip], ['research', researchChip], ['team', teamChip]]) if (k !== key) { s[k] = false; c.classList.remove('on'); c.setAttribute('aria-pressed', 'false'); } if (key === 'isPrivate') onPrivate(); } }, label); return b; };
  const agentChip = chip('Agent', 'agent', 'Let the AI use tools: files, commands and the web, under your permission settings');
  const researchChip = chip('Deep research', 'research', 'Search the web in several steps and write a cited report');
  const privateChip = chip('Incognito', 'isPrivate', 'Incognito: nothing is saved on this PC (no history, logs, memory or undo copies) and only local models are used. Forgotten when you close the tab or OLLM, when the PC restarts or crashes, and after 32 hours without use.');
  const sleepChip = chip('Sleep', 'sleep', 'Sleep mode: the AI never asks you questions; it looks things up on the web itself and decides on its own, listing its assumptions. Actions that would need your permission are skipped.');
  const freeChip = chip('Restrictionless', 'unrestricted', 'Restrictionless: the AI gets every tool with no OLLM limits (no questions, no blocks, files and commands anywhere). Confirmed once in a Windows dialog.');
  const controlChip = chip('Control PC', 'control', 'Control PC: the AI sees your screen and uses your mouse and keyboard to do the task (confirmed once in a Windows dialog). Stop with Ctrl+Alt+X.');
  const teamChip = chip('Team', 'team', 'Multi-agent: a planner splits the task, specialists work in parallel, a reviewer checks, a writer combines');
  const micBtn = iconBtn('mic', 'Voice input', () => voice());
  const talkBtn = iconBtn('volume', 'Voice conversation: talk and listen hands-free', () => toggleTalk());
  const composer = h('div.composer',
    attachBox, textarea,
    h('div.composer-row',
      h('div.composer-tools', iconBtn('paperclip', 'Attach files', () => attach()), micBtn, talkBtn, iconBtn('monitor', 'Share a screenshot', () => shareScreen()), iconBtn('grid', 'Compare models: ask several installed models the same question', () => compare()),
        modelSel, kbSel, personaSel, agentChip, researchChip, teamChip, sleepChip, freeChip, controlChip, privateChip), sendBtn));
  const composerWrap = h('div.composer-wrap', composer);
  const home = h('div.home', h('h1', 'OLLM'), composerWrap, h('div.suggest', SUGGESTIONS.map((t) => h('button', { type: 'button', onclick: () => { textarea.value = t; autosize(); textarea.focus(); } }, t))),
    h('p.privacy-note', 'Runs on this computer. Online models are only used when you pick one.'));
  el.append(home);

  function showConversation() {
    if (home.parentNode) { home.remove(); el.append(scroll, composerWrap); }
  }
  function showHome() { scroll.remove(); composerWrap.remove(); home.insertBefore(composerWrap, home.children[1]); el.append(home); }

  // ---------- options ----------
  async function fillSelectors() {
    const [installed, settings, kbs] = await Promise.all([api['models:installed']().catch(() => []), api['settings:get'](), api['kb:list']().catch(() => [])]);
    modelSel.replaceChildren(h('option', { value: 'auto' }, 'Auto'));
    const local = installed.filter((m) => !m.missing && !(m.tasks || []).every((t) => ['embedding', 'code-embedding', 'rerank', 'next-edit'].includes(t)));
    if (local.length) modelSel.append(h('optgroup', { label: 'On this computer' }, local.map((m) => h('option', { value: 'local:' + m.id }, m.name))));
    for (const [id, p] of Object.entries(settings.providers || {})) {
      if (!p.enabled || !(p.models || []).length) continue;
      modelSel.append(h('optgroup', { label: 'Online: ' + id }, p.models.map((m) => h('option', { value: id + ':' + m }, m + ' (online)'))));
    }
    if (s.isPrivate && s.model !== 'auto' && !s.model.startsWith('local:')) s.model = 'auto';
    if (![...modelSel.options].some(o => o.value === s.model)) {
      modelSel.append(h('option', { value:s.model, disabled:true }, 'Unavailable · ' + s.model.split(':').slice(1).join(':')));
    }
    modelSel.value = s.model;
    kbSel.replaceChildren(h('option', { value: '' }, 'No documents'), ...kbs.map((k) => h('option', { value: k.id }, k.name)));
    kbSel.value = s.knowledgeId; kbSel.hidden = !kbs.length;
    personaSel.replaceChildren(h('option', { value: '' }, 'Default'), ...(settings.personas || []).map((p) => h('option', { value: p.name }, p.name)));
    personaSel.value = s.persona; personaSel.hidden = !(settings.personas || []).length;
  }
  modelSel.addEventListener('change', () => { if (s.isPrivate && modelSel.value !== 'auto' && !modelSel.value.startsWith('local:')) {
    modelSel.value = s.model; toast('Incognito only uses local models.'); return;
  } s.model = modelSel.value; if (!s.model.startsWith('local:') && s.model !== 'auto') toast('This model is online: your messages and attachments in this chat will be sent to that provider.'); app.saveSession(); });
  kbSel.addEventListener('change', () => { s.knowledgeId = kbSel.value; app.saveSession(); });
  personaSel.addEventListener('change', () => { s.persona = personaSel.value; app.saveSession(); });
  function onPrivate() {
    revision++;
    stopTalk(); stopReading();
    if (s.isPrivate) tab.state.convId = null;
    if (s.isPrivate && s.convId) { toast('Incognito starts a new chat'); s.convId = null; s.thread = []; messages.replaceChildren(); showHome(); }
    else if (!s.isPrivate) wipeIncognito('Incognito chat deleted'); // leaving Incognito forgets it
    if (s.isPrivate && s.model !== 'auto' && !s.model.startsWith('local:')) { s.model = 'auto'; modelSel.value = 'auto'; }
    app.setTitle(tab, s.isPrivate ? 'Incognito chat' : 'New chat');
  }
  // Forgets the Incognito chat everywhere (main process and this page) and starts a fresh one.
  function wipeIncognito(note) {
    revision++;
    if (s.runId) { stop(); finish(); }
    live = null;
    api['chat:forgetPrivate'](s.privateId).catch(() => {});
    s.privateId = 'p' + tab.id + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    s.thread = []; messages.replaceChildren(); textarea.value = ''; s.attachments = []; renderAttachments(); showHome();
    if (note) toast(note);
  }

  // ---------- rendering ----------
  function renderUser(m, siblings) {
    const atts = (m.attachments || []).map((a) => a.type === 'image' ? h('span.att', h('img', { src: a.dataUrl, alt: a.name })) : h('span.att', icon('file', 14), a.name));
    const branch = branchNav(m, siblings);
    return h('div.msg.msg-user', { dataset: { id: m.id } }, h('div', { style: { maxWidth: '85%', display: 'grid', justifyItems: 'end' } },
      atts.length ? h('div', atts) : null, h('div.bubble', m.content),
      h('div.msg-meta', branch, h('span.msg-actions', iconBtn('copy', 'Copy', () => { navigator.clipboard.writeText(m.content); toast('Copied'); }), iconBtn('edit', 'Edit and resend', () => editMessage(m))))));
  }
  function branchNav(m, siblings) {
    if (!siblings || siblings.length < 2) return null;
    const i = siblings.indexOf(m.id);
    const go = d => { const id = siblings[i + d]; if (id) reveal({ messageId: id, otherVersion: true }); };
    return h('span.row', iconBtn('arrowLeft', 'Previous version', () => go(-1)), h('span', `${i + 1} / ${siblings.length}`), iconBtn('arrowRight', 'Next version', () => go(1)));
  }
  function renderAssistant(m, siblings) {
    const wrap = h('div.msg.msg-ai', { dataset: { id: m.id } });
    if (m.route || m.model) wrap.append(h('div.route' + (m.provider && m.provider !== 'local' ? '.online' : ''), icon(m.provider && m.provider !== 'local' ? 'globe' : 'cpu', 13), (m.model || '') + (m.provider && m.provider !== 'local' ? ' (online)' : '')));
    if (m.reasoning) wrap.append(h('details.thinking', h('summary', 'Reasoning'), h('div.thinking-body', m.reasoning)));
    if (m.content) wrap.append(markdown(m.content));
    for (const tc of m.toolCalls || []) wrap.append(toolBlock(tc.name, tc.arguments, m._results && m._results[tc.id], tc.id));
    const st = m.stats || {};
    const meta = [st.tps ? st.tps + ' tok/s' : null, st.usage ? `${st.usage.input || 0} in / ${st.usage.output || 0} out tokens` : null, Number.isFinite(st.cost) && st.cost !== null ? '$' + st.cost.toFixed(4) : null].filter(Boolean).join(' · ');
    if (m.interrupted) wrap.append(h('p.muted.small', { role: 'status' }, 'Connection interrupted. This answer is incomplete. Use Redo to try again.'));
    else if (m.stopped) wrap.append(h('p.muted.small', 'Stopped by you. This is what the model wrote' + (m.reasoning ? ' and thought (open Reasoning)' : '') + ' up to then.'));
    if (!m.toolCalls || m.content || m.stopped) wrap.append(h('div.msg-meta', branchNav(m, siblings), meta ? h('span', meta) : null, h('span.msg-actions',
      iconBtn('copy', 'Copy', () => { navigator.clipboard.writeText(m.content || ''); toast('Copied'); }),
      readBtn(m.content),
      iconBtn('refresh', 'Regenerate', () => regenerate(m)),
      m.provider === 'local' && m.modelId && !s.isPrivate ? iconBtn('thumbUp', 'Good answer (helps automatic model choice)', () => guard(() => api['models:feedback'](m.modelId, 'up'), 'Thanks: noted for model routing')) : null,
      m.provider === 'local' && m.modelId && !s.isPrivate ? iconBtn('thumbDown', 'Bad answer', () => guard(() => api['models:feedback'](m.modelId, 'down'), 'Noted for model routing')) : null)));
    return wrap;
  }
  function toolBlock(name, args, result, id) {
    let a = args; try { a = JSON.stringify(JSON.parse(args), null, 1); } catch { /* raw */ }
    const d = h('details.tool' + (result && !result.ok ? '.bad' : ''), { dataset: id ? { toolId: id, args: args || '' } : {} }, h('summary', icon(name === 'run_command' ? 'terminal' : /web|fetch/.test(name) ? 'globe' : 'file', 14), h('span', name.replace(/_/g, ' ')), h('span.muted.small', result ? (result.ok ? 'done' : 'failed') : 'running')), h('pre', a), result ? h('pre', result.preview) : null);
    return d;
  }
  // Build sibling groups from the single snapshot already returned by chat:get.
  // This used to reread and decrypt the full conversation for every row.
  function renderThread(c, jump, preserve = false) {
    const { thread } = c;
    const pos = scroll.scrollTop, nearBottom = scroll.scrollHeight - pos - scroll.clientHeight < 120;
    s.thread = thread;
    const results = Object.create(null), groups = new Map(), rows = document.createDocumentFragment();
    for (const m of Object.values(c.messages)) {
      const key = m.parent + ':' + m.role;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(m);
    }
    for (const m of thread) if (m.role === 'tool') results[m.toolCallId] = { ok: !String(m.content).startsWith('Error:'), preview: String(m.content).slice(0, 2000) };
    for (const m of thread) {
      const siblings = groups.get(m.parent + ':' + m.role);
      const ids = siblings?.length > 1 ? siblings.sort((a,b) => a.time.localeCompare(b.time)).map(x => x.id) : null;
      if (m.role === 'user') rows.append(renderUser(m, ids));
      else if (m.role === 'assistant') { m._results = results; rows.append(renderAssistant(m, ids)); }
    }
    const last = thread.at(-1);
    if (last?.role === 'user') rows.append(btn('Answer last message', () => retry(last), { small: true }));
    messages.replaceChildren(rows);
    if (thread.length) showConversation();
    if (jump && highlight(jump)) return;
    scroll.scrollTop = preserve && !nearBottom ? pos : scroll.scrollHeight;
  }
  function highlight(id) {
    const row = [...messages.children].find(n => n.dataset.id === id);
    if (!row) return false;
    row.scrollIntoView({ block: 'center' });
    row.classList.add('found');
    setTimeout(() => row.classList.remove('found'), 2600);
    return true;
  }
  function reveal(hit) {
    if (highlight(hit.messageId)) return;
    if (s.runId) { toast('Stop the answer before changing versions.'); return; }
    if (!s.isPrivate && s.convId) load(s.convId, hit);
  }
  async function load(convId, hit) {
    if (s.isPrivate || s.runId) return;
    const token = ++revision;
    loading = true;
    const c = await guard(() => hit?.otherVersion
      ? api['chat:switch'](convId, hit.messageId) : api['chat:get'](convId));
    if (disposed || token !== revision) return;
    loading = false;
    if (!c) { if (!s.thread.length) s.convId = tab.state.convId = null; return; }
    s.convId = tab.state.convId = convId;
    app.setTitle(tab, c.title);
    renderThread(c, hit?.messageId);
    app.refreshChats();
    app.saveSession();
  }
  function findChat() {
    const input = h('input.input', { type: 'search', placeholder: 'Find in chat', 'aria-label': 'Find in chat' });
    const results = h('div.search-results', { 'aria-live': 'polite' });
    modal('Find in chat', close => {
      const fill = () => {
        const q = input.value.toLowerCase().trim();
        results.replaceChildren();
        if (!q) return;
        for (const m of s.thread) {
          if (!['user','assistant'].includes(m.role)) continue;
          const i = m.content?.toLowerCase().indexOf(q) ?? -1;
          if (i < 0) continue;
          const excerpt = m.content.slice(Math.max(0, i - 42), i + 120);
          results.append(h('button.result', { type: 'button', onclick: () => { close(); highlight(m.id); } },
            h('strong', m.role === 'user' ? 'You' : m.model || 'OLLM'), h('span.muted', excerpt)));
        }
        if (!results.childElementCount) results.append(h('p.muted', 'No matching messages.'));
      };
      input.addEventListener('input', fill);
      input.addEventListener('keydown', e => {
        if (e.isComposing) return;
        if (e.key === 'Enter') results.querySelector('button')?.click();
        if (e.key === 'ArrowDown') { e.preventDefault(); results.querySelector('button')?.focus(); }
      });
      return h('div', input, results);
    }, []);
  }

  // ---------- sending ----------
  function autosize() { textarea.style.height = 'auto'; textarea.style.height = Math.min(textarea.scrollHeight, innerHeight * 0.4) + 'px'; }
  textarea.addEventListener('input', () => { autosize(); if (!s.isPrivate) app.saveSession(); });
  textarea.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!s.runId) send(); } });
  textarea.addEventListener('paste', (e) => { for (const it of e.clipboardData.items) if (it.type.startsWith('image/')) { e.preventDefault(); readFile(it.getAsFile()); } });
  composer.addEventListener('dragover', (e) => { e.preventDefault(); composer.classList.add('drag'); });
  composer.addEventListener('dragleave', () => composer.classList.remove('drag'));
  composer.addEventListener('drop', (e) => { e.preventDefault(); composer.classList.remove('drag'); for (const f of e.dataTransfer.files) readFile(f); });

  // Video: OLLM "watches" it by taking evenly spaced frames and transcribing its sound; a vision
  // model then explains it. Everything happens on this PC.
  const VIDEO_RE = /\.(mp4|webm|mov|mkv|m4v|avi)$/i;
  const fmtT = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  async function watchVideo(blob, name) {
    toast('Watching ' + name + '…');
    const url = URL.createObjectURL(blob);
    try {
      const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = url;
      await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('OLLM cannot read this video format (try MP4 or WebM)')); });
      const dur = v.duration || 0;
      const n = Math.max(4, Math.min(8, Math.round(dur / 6) || 4));
      const frames = [];
      for (let i = 0; i < n; i++) {
        const t = dur * (i + 0.5) / n;
        await new Promise((res) => { v.onseeked = res; v.currentTime = t; });
        const scale = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
        const c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        frames.push({ type: 'image', name: `${name} at ${fmtT(t)}`, dataUrl: c.toDataURL('image/jpeg', 0.85), t });
      }
      let transcript = '';
      try {
        const stt = await api['media:status']();
        if (stt && stt.stt && stt.stt.installed && dur <= 1800) {
          const ac = new AudioContext();
          const buf = await ac.decodeAudioData(await blob.arrayBuffer());
          ac.close();
          const off = new OfflineAudioContext(1, Math.ceil(buf.duration * 16000), 16000);
          const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
          const pcm = (await off.startRendering()).getChannelData(0);
          transcript = await api['media:transcribe'](toWav(pcm, 16000), 'auto');
        }
      } catch { /* no sound track, or no voice model: frames only */ }
      for (const f of frames) addAttachment({ type: 'image', name: f.name, dataUrl: f.dataUrl });
      addAttachment({ type: 'file', name: name + ' (video notes)', text: `Video "${name}", ${fmtT(dur)} long. The ${n} attached images are frames from it, in order, taken at ${frames.map((f) => fmtT(f.t)).join(', ')}.\n${transcript ? 'Transcript of its sound:\n' + transcript : 'No speech was transcribed (no sound, or no voice-input model installed).'}` });
      if (!textarea.value.trim()) { textarea.value = 'Watch this video and explain what happens, scene by scene with timestamps, what is said, and what it means. End with a short summary others can read quickly.'; autosize(); }
      toast(`Watched ${name}: ${n} frames${transcript ? ' and its speech' : ''}`);
    } catch (e) { toast(cleanErr(e), 'error'); } finally { URL.revokeObjectURL(url); }
  }

  function readFile(file) {
    if (!file) return;
    if ((file.type || '').startsWith('video/') || VIDEO_RE.test(file.name || '')) return watchVideo(file, file.name || 'video');
    const r = new FileReader();
    if (file.type.startsWith('image/')) {
      if (file.size > 15e6) return toast(file.name + ' is larger than 15 MB', 'error');
      r.onload = () => addAttachment({ type: 'image', name: file.name || 'image.png', dataUrl: r.result });
      r.readAsDataURL(file);
    } else if (/\.(pdf|docx|xlsx|pptx|odt|ods|odp)$/i.test(file.name)) {
      if (file.size > 50e6) return toast(file.name + ' is larger than 50 MB', 'error');
      r.onload = async () => { const a = await guard(() => api['files:extract'](file.name, new Uint8Array(r.result))); if (a) addAttachment(a); };
      r.readAsArrayBuffer(file);
    } else {
      if (file.size > 8e6) return toast(file.name + ' is larger than 8 MB', 'error');
      r.onload = () => { const t = String(r.result); if (t.includes('\u0000')) return toast(file.name + ' is not a text, PDF or Office file', 'error'); addAttachment({ type: 'file', name: file.name, text: t }); };
      r.readAsText(file);
    }
  }
  function addAttachment(a) {
    if (s.attachments.length >= 10) return toast('Up to 10 attachments', 'error');
    s.attachments.push(a);
    renderAttachments();
  }
  function renderAttachments() {
    attachBox.replaceChildren(...s.attachments.map((a, i) => h('span.att', a.type === 'image' ? h('img', { src: a.dataUrl, alt: '', style: { maxHeight: '40px' } }) : icon('file', 14), a.name,
      h('button.linkbtn', { type: 'button', 'aria-label': 'Remove attachment', onclick: () => { s.attachments.splice(i, 1); renderAttachments(); } }, 'remove'))));
  }
  async function attach() { const files = await guard(() => api['files:pick']()); for (const f of files || []) { if (f.type === 'video') watchVideo(new Blob([f.bytes]), f.name); else addAttachment(f); } }
  async function shareScreen() {
    const sources = await guard(() => api['screen:sources']());
    if (!sources) return;
    const id = await modal('Share a screenshot', (close) => h('div', h('p.muted', 'Pick a screen or window. One still image is attached to your message; nothing is recorded.'),
      h('div.gallery', sources.map((src) => h('figure', { role: 'button', tabIndex: 0, style: { cursor: 'pointer' }, onclick: () => close(src.id), onkeydown: (e) => { if (e.key === 'Enter') close(src.id); } }, h('img', { src: src.thumb, alt: '' }), h('figcaption', src.name))))), [{ label: 'Cancel', value: null }]);
    if (!id) return;
    const url = await guard(() => api['screen:capture'](id, !!s.isPrivate));
    if (url) addAttachment({ type: 'image', name: 'screenshot.png', dataUrl: url });
  }

  async function compare() {
    const text = textarea.value.trim();
    if (!text) return toast('Type the question to compare first', 'error');
    const models = (await api['models:installed']()).filter((m) => !m.missing && !(m.tasks || []).every((t) => ['embedding', 'code-embedding', 'rerank', 'next-edit'].includes(t)));
    if (models.length < 2) return toast('Install at least two chat models to compare them', 'error');
    const boxes = models.map((m, i) => h('input', { type: 'checkbox', value: m.id, checked: i < 3 }));
    const ok = await modal('Compare models', h('div', h('p.muted', 'Up to 4 models answer one after another on this computer.'), ...models.map((m, i) => h('label.toggle', boxes[i], h('span', m.name)))), [{ label: 'Cancel', value: null }, { label: 'Compare', value: true, primary: true }]);
    if (!ok) return;
    const ids = boxes.filter((b) => b.checked).map((b) => b.value).slice(0, 4);
    if (!ids.length) return;
    const grid = h('div.compare', ids.map(() => h('div.card', h('p.muted', 'Waiting…'))));
    modal('Comparison', h('div', h('p', h('strong', 'Question: '), text), grid), [{ label: 'Close', value: true }]);
    const res = await guard(() => api['chat:compare'](text, ids));
    if (!res) return;
    grid.replaceChildren(...res.map((r) => h('div.card', h('div.card-head', h('h3', r.model), r.tps ? h('span.badge', r.tps + ' tok/s') : null, r.ms ? h('span.badge', (r.ms / 1000).toFixed(1) + ' s') : null), r.error ? h('p', { style: { color: 'var(--danger)' } }, r.error) : markdown(r.content))));
  }

  async function voice() {
    if (micBtn.classList.contains('on')) { micBtn._stop && micBtn._stop(); return; }
    const st = await api['media:status']();
    if (!st.stt.installed) return toast('Voice input needs the speech model. Install it in Models > Voice and images.', 'error');
    micBtn.classList.add('on'); micBtn.title = 'Stop recording';
    try {
      const wav = await recordVoice((stopFn) => { micBtn._stop = stopFn; });
      micBtn.classList.remove('on'); micBtn.title = 'Transcribing…';
      const text = await api['media:transcribe'](wav);
      textarea.value = (textarea.value ? textarea.value + ' ' : '') + text; autosize(); textarea.focus();
    } catch (e) { toast(cleanErr(e), 'error'); } finally { micBtn.classList.remove('on'); micBtn.title = 'Voice input'; }
  }

  // Read aloud (see reader.js): Kokoro for English when installed, else a Windows voice for the text's language.
  function speak(text, button) { return readAloud(text, { button, onError: (e) => toast(cleanErr(e), 'error') }); }
  function readBtn(text) { const b = iconBtn('volume', 'Read aloud', () => speak(text, b)); return b; }

  // Voice conversation: speech is detected and transcribed on this PC, answers are read aloud.
  // With the wake word switched on in Settings, each turn starts with the wake phrase.
  let talk = null;
  async function toggleTalk() {
    if (talk) { stopTalk(); return; }
    const st = await api['speech:status']();
    if (!st.available || !st.components.find((c) => c.id === 'vad' && c.installed)) return toast('Voice conversation needs the voice activity model. Install it in Models > Voice and images.', 'error');
    const settings = await api['settings:get']();
    try {
      const sess = await api['speech:start'](!!settings.wakeWordEnabled);
      const stopMic = await startMicStream((chunk) => api['speech:audio'](chunk).catch(() => {}));
      const off = api.on('speech:event', onSpeech);
      talk = { stopMic, off, wake: sess.wake };
      talkBtn.classList.add('on');
      toast(sess.wake ? `Listening for "${settings.wakePhrase}"` : 'Listening: just talk');
    } catch (e) { toast(cleanErr(e), 'error'); stopTalk(); }
  }
  function stopTalk() {
    if (!talk) { talkBtn.classList.remove('on'); return; }
    talk.stopMic(); talk.off(); api['speech:stop'](); stopReading();
    talk = null; talkBtn.classList.remove('on');
  }
  function onSpeech(e) {
    if (e.type === 'wake') toast('Yes? Listening');
    if (e.type === 'error') toast(e.error, 'error');
    if (e.type === 'utterance' && !s.runId) { api['speech:busy'](true); send({ text: e.text }); }
  }

  function startLive(route) {
    live = { el: h('div.msg.msg-ai'), content: '', reasoning: '', status: h('div.status-line', h('span.dot'), h('span', 'Thinking')), body: h('div'), think: null, tools: {} };
    if (route) live.el.append(h('div.route' + (route.online ? '.online' : ''), icon(route.online ? 'globe' : 'cpu', 13), route.model + (route.online ? ' (online)' : ''), h('span.muted', '· ' + route.reason)));
    live.el.append(live.body, live.status);
    messages.append(live.el);
  }
  let paint = null;
  function repaint() {
    if (paint) return;
    paint = requestAnimationFrame(() => {
      paint = null;
      if (!live) return;
      const nearBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 120;
      if (live.reasoning) {
        if (!live.think) { live.think = h('details.thinking', { open: true }, h('summary', 'Reasoning'), h('div.thinking-body')); live.body.before(live.think); }
        live.think.querySelector('.thinking-body').textContent = live.reasoning;
      }
      live.body.replaceChildren(markdown(live.content.replace(/<think>[\s\S]*?(<\/think>|$)/g, '')));
      if (nearBottom) scroll.scrollTop = scroll.scrollHeight;
    });
  }

  const findTool = (id) => [...messages.querySelectorAll('details.tool')].find((n) => n.dataset.toolId === id);
  // Incognito keeps the visible thread in memory (for Redo and Edit): a message replaces everything after its parent.
  function trackMessage(m, isUser) {
    if (!m || !m.id) return;
    if (s.thread.some((x) => x.id === m.id) && !isUser) return;
    const at = m.parent ? s.thread.findIndex((x) => x.id === m.parent) : -1;
    s.thread = (m.parent && at >= 0 ? s.thread.slice(0, at + 1) : m.parent ? s.thread : []).filter((x) => x.id !== m.id).concat(m);
  }
  let unsub = null;
  function onEvent(ev) {
    if (ev.runId !== s.runId) return;
    switch (ev.type) {
      case 'conversation': if (!s.isPrivate && ev.id !== 'private') { const isNew = !s.convId; s.convId = tab.state.convId = ev.id; if (isNew) { app.setTitle(tab, ev.title); app.refreshChats(); } } break;
      case 'user':
        messages.querySelector('.pending-user')?.remove();
        if (![...messages.children].some(n => n.dataset.id === ev.message.id))
          messages.append(renderUser(ev.message, ev.siblings));
        trackMessage(ev.message, true);
        break;
      case 'route': if (live) live.el.remove(); startLive(ev); break;
      case 'status': if (live) live.status.lastChild.textContent = ev.text; else { startLive(null); live.status.lastChild.textContent = ev.text; } break;
      case 'delta': if (!live) startLive(null); if (ev.content) live.content += ev.content; if (ev.reasoning) live.reasoning += ev.reasoning; repaint(); break;
      case 'message': {
        // An agent step finished: freeze it and start a fresh live block for the next step.
        trackMessage(ev.message);
        if (live) { const route = live.el.querySelector('.route'); live.el.replaceWith(renderAssistant(ev.message, null)); if (ev.message.toolCalls) { live = null; startLive(null); if (route) live.el.prepend(route); } else live = null; }
        break;
      }
      case 'tool': if (findTool(ev.id)) break; if (!live) startLive(null); live.body.before(toolBlock(ev.name, ev.arguments, null, ev.id)); break;
      case 'tool-output': break;
      case 'tool-result': { const old = findTool(ev.id); if (old) old.replaceWith(toolBlock(ev.name, old.dataset.args, { ok: ev.ok, preview: ev.preview }, ev.id)); break; }
      case 'sources': messages.append(h('div.route', icon('book', 13), 'Using ' + ev.sources.length + ' excerpts from your documents')); break;
      case 'error': {
        if (talk) api['speech:busy'](false);
        if (live) live.el.remove();
        live = null;
        const last = s.thread.at(-1);
        messages.append(h('div.msg', h('div.card', { style: { borderColor: 'var(--danger)' } },
          h('strong', ev.error === 'Stopped' ? '' : 'Something went wrong. '), ev.error,
          last?.role === 'user' ? btn('Try again', () => retry(last), { small: true }) : null)));
        break;
      }
      case 'done':
        if (talk) { const say = ev.message && ev.message.content; (say ? speak(say) : Promise.resolve()).then(() => { api['speech:busy'](false); if (talk && talk.wake) api['speech:sleep'](); }); }
        // Incognito answers are not reloaded from disk, so the finished answer is drawn here with its buttons.
        if (s.isPrivate && ev.message) {
          trackMessage(ev.message);
          const shown = [...messages.children].some((n) => n.dataset && n.dataset.id === ev.message.id); // already drawn by its 'message' event
          if (!shown) { const done = renderAssistant(ev.message, null); if (live) live.el.replaceWith(done); else messages.append(done); } else if (live) live.el.remove();
        }
        else if (live && live.content) { live.status.remove(); } else if (live) live.el.remove();
        live = null;
        const footer = h('div');
        if (ev.note) footer.append(h('p.muted', ev.note));
        if (ev.undoRun) footer.append(h('div.row', h('span.muted.small', 'The agent changed files.'), btn('Undo these changes', async (e) => { const button = e.currentTarget; button.disabled = true; const n = await guard(() => api['agent:undo'](ev.undoRun)); if (n != null) toast('Restored ' + n + ' file changes'); else button.disabled = false; }, { small: true, icon: 'undo' })));
        if (footer.childElementCount) messages.append(footer);
        if (s.convId && !s.isPrivate) {
          const token = revision;
          api['chat:get'](s.convId).then(c => {
            if (disposed || token !== revision || c.id !== s.convId || s.isPrivate) return;
            renderThread(c, null, true);
            if (footer.childElementCount) messages.append(footer);
          }).catch(e => toast(cleanErr(e), 'error'));
        }
        break;
      case 'end': finish(); break;
    }
  }

  function finish() {
    s.runId = null; setRunning(tab.id, false);
    sendBtn.replaceChildren(icon('send', 16)); sendBtn.title = 'Send (Enter)';
    sendBtn.setAttribute('aria-label', 'Send'); app.refreshChats();
  }
  async function send(opts = {}) {
    if (s.runId || loading || disposed) return;
    const text = opts.text ?? textarea.value.trim();
    if (!text && !s.attachments.length && !opts.regenerateOf) return;
    revision++;
    showConversation();
    if (!opts.regenerateOf) messages.append(h('div.msg.msg-user.pending-user', h('div.bubble', text)));
    const fromComposer = opts.text == null && !opts.regenerateOf;
    const atts = fromComposer ? s.attachments : (opts.attachments || []);
    if (fromComposer) {
      s.attachments = []; renderAttachments(); textarea.value = ''; autosize(); app.saveSession();
    }
    if (!unsub) unsub = api.on('chat:event', onEvent);
    // The page picks the run id, so events that arrive before the reply are not dropped.
    s.runId = [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const requested = s.runId;
    setRunning(tab.id, true);
    sendBtn.replaceChildren(icon('stop', 14)); sendBtn.title = 'Stop (Esc)';
    sendBtn.setAttribute('aria-label', 'Stop');
    try {
      const r = await api['chat:send']({ runId: s.runId, convId: s.isPrivate ? null : s.convId, text, attachments: atts, model: s.model, agent: s.agent, research: s.research ? 'deep' : null, team: s.team, sleep: !!s.sleep, unrestricted: !!s.unrestricted, control: !!s.control, isPrivate: s.isPrivate, privateId: s.privateId, knowledgeId: s.knowledgeId || null, persona: s.persona || null, regenerateOf: opts.regenerateOf, editOf: opts.editOf });
      // A fast failure can emit 'end' before this promise resolves.
      if (s.runId === requested) s.runId = r.runId;
    } catch (e) {
      if (s.runId !== requested || disposed) return;
      finish();
      messages.querySelector('.pending-user')?.remove();
      if (fromComposer) {
        textarea.value = [text, textarea.value].filter(Boolean).join('\n');
        s.attachments.unshift(...atts); renderAttachments(); autosize(); app.saveSession();
      }
      if (!s.thread.length) showHome();
      else if (!s.isPrivate && s.convId) load(s.convId);
      else if (s.isPrivate) renderThread({thread: s.thread, messages: {}});
      toast(cleanErr(e), 'error');
    }
  }
  function stop() { if (s.runId) api['chat:stop'](s.runId); }
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (s.runId) stop(); stopReading(); } });
  function retry(u) {
    if (s.runId || loading || !s.thread.includes(u)) return;
    trimAfter(u.id);
    send({ text: u.content, regenerateOf: u.id });
  }
  function regenerate(m) {
    const i = s.thread.findIndex(x => x.id === m.id);
    const u = i > 0 && s.thread.slice(0, i).reverse().find(x => x.role === 'user' && !x.auto);
    if (u) retry(u);
  }
  async function editMessage(m) {
    if (s.runId || loading) return;
    const ta = h('textarea.input', { rows: 6, value: m.content });
    const ok = await modal('Edit message', ta, [{ label: 'Cancel', value: null }, { label: 'Send', value: true, primary: true }]);
    if (!ok || s.runId || !ta.value.trim() || !s.thread.includes(m)) return;
    trimAfter(m.id, true);
    send({ text: ta.value, editOf: m.id, attachments: m.attachments });
  }
  // Right-click on a message (without selected text, which gets the normal Copy menu).
  messages.addEventListener('contextmenu', (e) => {
    if ((getSelection().toString() || '').trim() || e.target.closest('a, img, pre, textarea, input')) return;
    const node = e.target.closest('.msg[data-id]');
    const m = node && s.thread.find((x) => x.id === node.dataset.id);
    if (!m) return;
    e.preventDefault();
    const text = m.content || '';
    popMenu(e, [
      { label: 'Copy', icon: 'copy', run: () => { navigator.clipboard.writeText(text); toast('Copied'); } },
      m.role === 'assistant' && text ? { label: isReadingNow(node) ? 'Stop reading' : 'Read aloud', icon: 'volume', run: () => { const b = node.querySelector('button[title="Read aloud"], button[title="Stop reading"]'); speak(text, b); } } : null,
      text ? { label: 'Quote in reply', icon: 'chat', run: () => {
        const quote = text.split('\n').map(l => '> ' + l).join('\n') + '\n\n';
        textarea.setRangeText(quote, textarea.selectionStart, textarea.selectionEnd, 'end');
        autosize(); textarea.focus(); app.saveSession();
      } } : null,
      !s.isPrivate && s.convId && m.role === 'assistant' && !m.toolCalls?.length ? { label: 'Branch from here', icon: 'plus', run: async () => {
        const id = await guard(() => api['chat:fork'](s.convId, m.id));
        if (id) { app.open('chat', { convId: id, model: s.model }); app.refreshChats(); }
      } } : null,
      { label: 'Find in chat', icon: 'search', run: findChat },
      m.role === 'assistant' ? { label: 'Redo this answer', icon: 'refresh', run: () => regenerate(m) } : null,
      m.role === 'user' ? { label: 'Edit and resend', icon: 'edit', run: () => editMessage(m) } : null,
      m.role === 'user' ? { label: 'Use as new message', icon: 'chat', run: () => { textarea.value = text; autosize(); textarea.focus(); } } : null,
    ]);
  });
  function isReadingNow(node) { return !!node.querySelector('button.on[title="Stop reading"]'); }
  function trimAfter(id, inclusive) { const nodes = [...messages.children]; const i = nodes.findIndex((n) => n.dataset && n.dataset.id === id); if (i >= 0) nodes.slice(inclusive ? i : i + 1).forEach((n) => n.remove()); }

  fillSelectors();
  window.addEventListener('ollm-models', fillSelectors);
  window.addEventListener('ollm-settings', fillSelectors);
  if (!s.isPrivate && tab.state.draft) { textarea.value = tab.state.draft; delete tab.state.draft; }
  if (s.convId) load(s.convId, tab.state.hit);
  delete tab.state.hit;
  if (s.isPrivate) app.setTitle(tab, 'Incognito chat');
  // After 32 hours without use, OLLM forgets the Incognito chat; the page clears it too.
  const unsubWipe = api.on('chat:incognitoWiped', (ev) => { if (s.isPrivate && ev && ev.privateId === s.privateId) wipeIncognito('Incognito chat deleted after 32 hours without use'); });

  return {
    el,
    state: () => ({ convId: s.convId, draft: !s.isPrivate && textarea.value ? textarea.value : undefined, model: s.model, agent: s.agent, knowledgeId: s.knowledgeId, persona: s.persona }),
    isEmpty: () => !loading && !s.isPrivate && !textarea.value && !s.attachments.length && !s.convId && !s.runId && !s.thread.length && !messages.children.length,
    load, reveal, findChat,
    onShow: () => { fillSelectors(); autosize(); setTimeout(() => textarea.focus(), 0); },
    focus: (st) => { if (st && st.prompt) { textarea.value = st.prompt; autosize(); } textarea.focus(); },
    setPrompt: (text, attachments = []) => { textarea.value = text; for (const a of attachments) addAttachment(a); autosize(); textarea.focus(); },
    sendNow: (text, attachments = []) => { for (const a of attachments) addAttachment(a); send({ text }); },
    incognito: () => !!s.isPrivate,
    copyLast: () => { const m = [...s.thread].reverse().find((x) => x.role === 'assistant' && x.content); if (m) { navigator.clipboard.writeText(m.content); toast('Copied the last answer'); } },
    redoLast: () => { if (s.runId) return; const m = [...s.thread].reverse().find((x) => x.role === 'assistant'); if (m) regenerate(m); },
    readLast: () => { const m = [...s.thread].reverse().find((x) => x.role === 'assistant' && x.content); if (!m) return; const node = [...messages.querySelectorAll('.msg[data-id]')].find((n) => n.dataset.id === m.id); speak(m.content, node && node.querySelector('button[title="Read aloud"], button[title="Stop reading"]')); },
    dispose: () => { disposed = true; revision++; stopTalk(); stopReading(); unsubWipe(); if (s.runId) stop(); if (unsub) unsub(); if (s.isPrivate) api['chat:forgetPrivate'](s.privateId); window.removeEventListener('ollm-models', fillSelectors); window.removeEventListener('ollm-settings', fillSelectors); },
  };
}

export { select };
