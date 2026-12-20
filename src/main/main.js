'use strict';
// OLLM main process. Owns every privileged operation; the UI runs sandboxed with context
// isolation and can only call the validated IPC handlers registered below (see preload.js).

const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, session, Menu, desktopCapturer, nativeTheme, Notification, screen, globalShortcut, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');

const { ensureDir, readJson, writeJson, ActivityLog, configureVault, readSecure, writeSecure } = require('./store');
const weekly = require('./weekly');
const hardware = require('./hardware');
const { Engine } = require('./engine');
const { DownloadManager } = require('./downloader');
const { Models } = require('./models');
const { Router } = require('./router');
const { KeyStore, Usage, PRESETS, streamOpenAI, streamAnthropic } = require('./providers');
const { Memory, KnowledgeBase } = require('./knowledge');
const { Research } = require('./research');
const { Chats } = require('./chats');
const { Assistant } = require('./assistant');
const { Terminals } = require('./terminal');
const { Workspace } = require('./workspace');
const { Settings } = require('./settings');
const { Media } = require('./media');
const { MODES, undoRun } = require('./tools');
const { Extensions, MCP_SUGGESTIONS } = require('./extensions');
const links = require('../shared/links');
const { extractText, DOC_EXT } = require('./documents');
const { LocalApi } = require('./localapi');
const { Speech } = require('./speech');
const { Automation, TEMPLATES } = require('./automation');
const { Tune } = require('./tune');
const { protectSession, BANNER_CSS } = require('./crbtools');
const { SystemControl, markOwnFolder } = require('./system');
const { contextMenuTemplate } = require('./contextmenu');
const pausegate = require('./pausegate');

// Development test runs use their own profile, so they can run next to an installed OLLM.
if (process.env.OLLM_E2E && !app.isPackaged) app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'ollm-e2e-profile-')));
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.enableSandbox();
app.setAppUserModelId('io.github.brknue.ollm');

// Development E2E runs get a throwaway data folder unless one is given, so they never touch a real install's data.
const DATA = process.env.OLLM_DATA_DIR || (process.env.OLLM_E2E && !app.isPackaged ? fs.mkdtempSync(path.join(os.tmpdir(), 'ollm-e2e-')) : app.getPath('userData'));
const P = (...x) => path.join(DATA, ...x);
ensureDir(DATA);

const log = new ActivityLog(P('activity.jsonl'));
const settings = new Settings(P('settings.json'));
configureVault(safeStorage, () => settings.get('encryptAtRest'));
const downloads = new DownloadManager();
const engine = new Engine({ dir: P('engines'), downloads, log });
const models = new Models({ dir: P('models'), downloads, log });
const router = new Router(P('model-stats.json'));
const keys = new KeyStore(P('keys.json'), safeStorage);
const usage = new Usage(P('usage.json'));
const memory = new Memory(P('memory.json'));
const kb = new KnowledgeBase(P('knowledge'));
const { MediaTools } = require('./mediatools');
const research = new Research({ settings: () => settings.get(), keys, log });
const chats = new Chats(P('conversations'));
const terminals = new Terminals(log);
const workspace = new Workspace({ get: () => settings.get('workspaces'), set: (list) => settings.set({ workspaces: list }) });
let hw = readJson(P('hardware.json'), null);
const media = new Media({ dir: P('media'), downloads, log, hwRef: () => hw });
const mediaTools = new MediaTools({ dir: path.join(P('media'), 'tools'), media, log });
media.tools = mediaTools;
const { Integrations } = require('./integrations');
const integrations = new Integrations({ dir: P('python'), media, log });
const { Comfy } = require('./comfy');
const comfy = new Comfy({ dir: P('comfyui'), media, log });
const { PcControl } = require('./pccontrol');
// Screenshots for Control PC: the primary screen, scaled so its long side is at most 1280 pixels.
const pc = new PcControl({ log, capture: async () => {
  const d = screen.getPrimaryDisplay();
  const sw = Math.round(d.size.width * d.scaleFactor), sh = Math.round(d.size.height * d.scaleFactor);
  const k = Math.min(1, 1280 / Math.max(sw, sh));
  const w = Math.round(sw * k), hh = Math.round(sh * k);
  const src = (await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: w, height: hh } }))[0];
  if (!src) throw new Error('No screen to capture');
  const img = src.thumbnail;
  return { dataUrl: 'data:image/jpeg;base64,' + img.toJPEG(80).toString('base64'), width: img.getSize().width, height: img.getSize().height, screenWidth: sw, screenHeight: sh };
} });
let controlChatOk = false;
const { PyModels } = require('./pymodels');
const pymodels = new PyModels({ dataDir: DATA, comfy, keys, log, offline: () => settings.get('offline') });
const speech = new Speech({ dir: P('speech'), downloads, log, media });
const tune = new Tune({ engine, models, log, media });
const system = new SystemControl({ dir: DATA, log, packaged: app.isPackaged });
const { OfflineKb } = require('./offlinekb');
const offlineKb = new OfflineKb({ dir: P('offline-kb'), downloads, log });
research.offlineKb = offlineKb;
const extensions = new Extensions({ dir: P('extensions'), builtinSkillsDir: path.join(__dirname, '..', '..', 'skills'), libraryDir: path.join(__dirname, '..', '..', 'skills-library'), libraryIndex: require('../../catalog/skills-library.json'), log });

let win = null;
const pendingConfirms = new Map();

function send(channel, payload) { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }

// Agent actions that need approval are shown in the UI; the run waits for the answer.
function confirm(req) {
  return new Promise((resolve) => {
    const id = crypto.randomBytes(6).toString('hex');
    pendingConfirms.set(id, { resolve, runId: req.runId });
    send('agent:confirm', { id, ...req });
    if (win && !win.isFocused()) win.flashFrame(true);
  });
}

const assistant = new Assistant({ extensions, settings, engine, models, router, keys, usage, memory, kb, research, chats, log, hwRef: () => hw, detectHw: () => detectHardware(), historyDir: P('history'), confirm });

const { Flows } = require('./flows');
const flows = new Flows({ dir: DATA, assistant, research, settings, keys, models, extensions, log, hwRef: () => hw,
  // Full access for a workflow is confirmed in a native dialog the web page cannot fake or skip.
  confirmFull: async () => {
    const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancel', 'Allow full access'], defaultId: 0, cancelId: 0, title: 'Full access for this workflow',
      message: 'Let this workflow\'s agents use your whole computer without asking?',
      detail: 'They may read and change files anywhere, run commands, install packages and use tools such as git and GitHub. Clearly destructive commands (formatting a drive, deleting folders recursively) still ask first, and Stop ends every action.' });
    return r.response === 1;
  },
  confirmSleep: async () => {
    if (process.env.OLLM_E2E && !app.isPackaged) return true; // development end-to-end tests only; the installed app always asks
    const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancel', 'Turn on Sleep mode'], defaultId: 0, cancelId: 0, title: 'Sleep mode for this workflow',
      message: 'Let this workflow run fully on its own, with no questions and no confirmations?',
      detail: 'Its agents may create, change and delete files and repositories anywhere, run any command, install software, use git and GitHub, and search the web, without asking. Only commands that wipe a disk, break Windows or shut the PC down, and credentials files, are refused. Web pages it reads could try to mislead it, so use it for tasks you trust. Every action is logged in Activity, file changes can be undone, and Stop or Panic ends everything. The PC stays awake while it runs.' });
    if (r.response === 1) log.add('security', 'Sleep mode turned on for a workflow');
    return r.response === 1;
  },
  confirmUnrestricted: () => confirmUnrestricted('workflow'),
  keepAwake: () => { const { powerSaveBlocker } = require('electron'); const id = powerSaveBlocker.start('prevent-app-suspension'); log.add('automation', 'Keeping the PC awake for a Sleep-mode workflow'); return () => { if (powerSaveBlocker.isStarted(id)) powerSaveBlocker.stop(id); }; },
  onLearn: (item) => brain.learn(item) });
// Second brain: learns from finished chats and workflow runs in the background, when nothing else runs.
const { Brain } = require('./brain');
const flowsLib = require('./flows');
const brain = new Brain({ dir: DATA, assistant, models, settings, log,
  busy: () => assistant.runs.size > 0 || flows.aborts.size > 0,
  pickModel: (modelId) => {
    const installed = models.installed();
    const e = (modelId && installed.find((m) => m.id === modelId && !m.missing)) || flowsLib.speedModel('fast', installed, hw);
    return e ? { provider: 'local', model: e.id, entry: e, reason: 'second brain' } : null;
  },
  onChange: () => send('brain:changed') });
assistant.brain = brain;
assistant.integrations = integrations;
assistant.pc = pc;
const controlRuns = new Set();
assistant.onControl = (runId) => {
  if (controlRuns.has(runId)) return;
  controlRuns.add(runId);
  if (win && !win.isDestroyed() && !win.isMinimized()) win.minimize();
  try { globalShortcut.register('Control+Alt+X', () => { assistant.stopAll(); log.add('security', 'Control PC stopped with Ctrl+Alt+X'); }); } catch { /* taken */ }
};
assistant.cadDir = P('studio');
// Development test runs keep agent files in their own temp data folder, never in the user's Documents.
assistant.agentDir = process.env.OLLM_E2E && !app.isPackaged ? path.join(DATA, 'documents') : path.join(app.getPath('documents'), 'OLLM');
markOwnFolder(assistant.agentDir);
flows.brain = brain;
const automation = new Automation({ dir: DATA, assistant, research, extensions, chats, log, notify: (title, body) => { if (Notification.isSupported()) new Notification({ title, body }).show(); send('models:changed'); } });
assistant.automation = automation;

// Restrictionless mode removes every OLLM limit, so turning it on is confirmed in a native dialog
// (once per app session for chat; every time for a workflow).
let unrestrictedChatOk = false;
// Downloads kept by "Clear OLLM" when asked: models, engines, ComfyUI and its models, Python runtimes, voices, offline Wikipedia.
const KEEP_ON_RESET = ['models', 'engines', 'comfyui', 'pyml', 'pyml-models', 'python', 'speech', 'offline-kb'];
// Incognito: chats live only in memory and are forgotten after 32 hours without use (checked every
// 10 minutes and right after the PC wakes up). Closing the tab or OLLM, a restart or a crash ends the
// process, so nothing is left. The model engine is restarted when idle so no text stays in its memory.
const INCOGNITO_IDLE_MS = 32 * 3600 * 1000;
function clearIncognitoMemory() {
  if (assistant.runs.size) return;
  engine.stop('chat').catch(() => {});
}
function wipeIdleIncognito() {
  const gone = assistant.wipeIdleIncognito(INCOGNITO_IDLE_MS);
  for (const key of gone) send('chat:incognitoWiped', { privateId: key });
  if (gone.length) clearIncognitoMemory();
}
setInterval(wipeIdleIncognito, 10 * 60000).unref();
async function confirmUnrestricted(where) {
  if (process.env.OLLM_E2E && !app.isPackaged) return true; // development end-to-end tests only
  const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancel', 'Remove all limits'], defaultId: 0, cancelId: 0, noLink: true, title: 'Restrictionless mode',
    message: where === 'chat' ? 'Let the AI in this chat act with no limits?' : 'Let this workflow run with no limits at all?',
    detail: 'OLLM will not ask and will not block anything: files anywhere (including password and key files), any command (including formatting disks, changing boot settings and shutting down), installs, git and the web. A mistake or a web page that misleads the AI could delete your data or break Windows. Everything is logged in Activity and file edits can be undone; Stop or Panic ends it. The AI models keep their own built-in rules.' });
  if (r.response === 1) log.add('security', 'Restrictionless mode turned on (' + where + ')');
  return r.response === 1;
}

// Key for the local API: kept in the OS-encrypted key store when available, otherwise per session.
let sessionApiKey = null;
function localApiKey(regenerate) {
  if (!regenerate) { const k = keys.available() ? keys.get('localapi') : sessionApiKey; if (k) return k; }
  const k = 'ollm-' + crypto.randomBytes(24).toString('hex');
  if (keys.available()) keys.set('localapi', k); else sessionApiKey = k;
  return k;
}
const localApi = new LocalApi({ assistant, models, router, log, getKey: () => localApiKey(false) });

downloads.on('update', (info) => send('downloads:update', info));
speech.on('event', (e) => send('speech:event', e));
engine.on('status', (s) => send('engine:status', s));
log.onEntry((e) => send('log:entry', e));
terminals.on('data', (id, data) => send('terminal:data', { id, data }));
terminals.on('exit', (id, code) => send('terminal:exit', { id, code }));

function trusted(event) {
  const url = event.senderFrame && event.senderFrame.url;
  return win && event.sender === win.webContents && typeof url === 'string' && url.startsWith('file://');
}
function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    // A final status poll can arrive after the renderer has closed.
    if (!win || win.isDestroyed() || event.sender.isDestroyed() || !event.senderFrame) return;
    if (!trusted(event)) throw new Error('Blocked IPC from an untrusted page');
    try { return await fn(...args); } catch (e) { throw new Error(String((e && e.message) || e).slice(0, 2000)); }
  });
}
const str = (v, max = 100000) => { if (typeof v !== 'string' || v.length > max) throw new Error('Invalid argument'); return v; };

async function detectHardware() {
  hw = await hardware.detect(DATA);
  writeJson(P('hardware.json'), hw);
  log.add('hardware', `${hw.cpu.model.trim()}, ${(hw.ram.totalBytes / 2 ** 30).toFixed(1)} GB RAM, ${hw.gpus.map((g) => g.name).join(', ') || 'no GPU'}`);
  return hw;
}

function hwSummary() {
  if (!hw) return null;
  const s = settings.get();
  return { ...hw, tier: hardware.tier(hw), backend: s.backend || hardware.pickBackend(hw), autoBackend: hardware.pickBackend(hw), profiles: Object.fromEntries(Object.entries(hardware.PROFILES).map(([k, v]) => [k, v.label])), plan: hardware.plan(hw, s.profile, 5e9, s.custom) };
}

function registerIpc() {
  handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, arch: process.arch, dataDir: DATA, packaged: app.isPackaged, electron: process.versions.electron, links: links.LINKS, sites: links.SITES }));
  handle('link:open', (url) => { if (!links.isExternalAllowed(str(url, 4000))) throw new Error('Only http and https links can be opened'); return shell.openExternal(url); });
  handle('app:reveal', (what) => { const map = { data: DATA, models: P('models'), images: P('images'), logs: DATA }; if (!map[what]) throw new Error('Unknown folder'); ensureDir(map[what]); return shell.openPath(map[what]); });

  handle('hw:get', () => hwSummary());
  handle('hw:detect', async () => { await detectHardware(); return hwSummary(); });

  handle('settings:get', () => ({ ...settings.get(), keysAvailable: keys.available(), modes: Object.fromEntries(Object.entries(MODES).map(([k, v]) => [k, v.label])) }));
  handle('settings:set', async (patch) => {
    if (!patch || typeof patch !== 'object') throw new Error('Invalid settings');
    // Full Computer Access is confirmed in a native dialog the web page cannot fake or skip.
    if (patch.permissionMode === 'full' && settings.get('permissionMode') !== 'full') {
      const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancel', 'Allow full access'], defaultId: 0, cancelId: 0, title: 'Full Computer Access',
        message: 'Let the agent read and change files anywhere and run commands without asking?',
        detail: 'Destructive commands and writes outside your workspace still ask first, and the Stop button ends every action. You can turn this off at any time in Settings.' });
      if (r.response !== 1) { delete patch.permissionMode; } else { patch.fullAccessConfirmed = true; log.add('security', 'Full Computer Access turned on'); }
    }
    if (patch.permissionMode && patch.permissionMode !== 'full' && settings.get('permissionMode') === 'full') log.add('security', 'Full Computer Access turned off');
    const out = settings.set(patch);
    if ('launchAtStartup' in patch && app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!patch.launchAtStartup });
    if ('theme' in patch) nativeTheme.themeSource = out.theme;
    if ('encryptAtRest' in patch) reencryptAll();
    return out;
  });

  handle('engine:status', () => engine.status());
  handle('engine:install', (backend) => engine.install(str(backend, 20)));
  handle('engine:remove', (backend) => engine.remove(str(backend, 20)));
  handle('engine:stop', () => engine.stopAll());

  handle('models:catalog', () => (hw ? models.recommend(hw) : models.catalog()));
  handle('models:installed', () => models.installed());
  handle('models:install', (id) => { models.install(str(id, 100)).then(() => send('models:changed'), (e) => { send('models:changed'); send('toast', { error: 'Model install failed: ' + e.message }); }); return true; });
  handle('models:remove', async (id) => { await engine.stopAll(); return models.remove(str(id, 100)); });
  handle('models:import', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Import a GGUF model', properties: ['openFile'], filters: [{ name: 'GGUF models', extensions: ['gguf'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    let mmproj = null;
    const ask = await dialog.showMessageBox(win, { type: 'question', buttons: ['No', 'Yes, pick it'], defaultId: 0, message: 'Does this model have a vision projector (mmproj) file?' });
    if (ask.response === 1) { const p = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'GGUF', extensions: ['gguf'] }] }); if (!p.canceled) mmproj = p.filePaths[0]; }
    return models.import(r.filePaths[0], { mmproj });
  });
  handle('models:addDiscovered', (file) => {
    const found = models.discover().find((f) => f.path === file);
    if (!found) throw new Error('That file was not found by discovery');
    return models.import(found.path, { name: found.name.replace(/\.gguf$/i, '') });
  });
  handle('models:verify', (id) => models.verify(str(id, 100)));
  handle('models:discover', () => models.discover());
  handle('models:benchmark', (id) => assistant.benchmark(str(id, 100)));
  handle('models:stats', () => router.stats);
  handle('models:feedback', (id, f) => { router.record(str(id, 100), { feedback: f === 'up' ? 'up' : 'down' }); return true; });
  handle('models:starter', () => (hw ? models.starterSet(hw) : []));

  handle('downloads:list', () => downloads.list());
  handle('downloads:pause', (id) => downloads.pause(str(id, 300)));
  handle('downloads:resume', (id) => downloads.resume(str(id, 300)));
  handle('downloads:cancel', (id) => downloads.cancel(str(id, 300)));
  handle('downloads:clear', () => downloads.clearFinished());

  handle('chat:list', () => chats.list());
  handle('chat:get', (id) => { const c = chats.get(str(id, 40)); return { ...c, thread: chats.thread(c) }; });
  const requireIdle = id => {
    if ([...assistant.runs.values()].some(r => r.convId === id))
      throw new Error('Stop the current answer before changing this chat.');
  };
  handle('chat:fork', (id, messageId) => chats.fork(str(id, 40), str(messageId, 40)));
  handle('chat:delete', (id) => { requireIdle(id); chats.remove(str(id, 40)); return true; });
  handle('chat:update', (id, patch) => { requireIdle(id); return chats.update(str(id, 40), patch || {}); });
  handle('chat:search', (q) => chats.search(str(q, 500)));
  handle('chat:export', async (id) => {
    const md = chats.exportMarkdown(str(id, 40));
    const r = await dialog.showSaveDialog(win, { defaultPath: 'conversation.md', filters: [{ name: 'Markdown', extensions: ['md'] }] });
    if (r.canceled) return false;
    fs.writeFileSync(r.filePath, md);
    return true;
  });
  handle('chat:switch', (id, msgId) => { requireIdle(id); const c = chats.switchTo(chats.get(str(id, 40)), str(msgId, 40)); chats.save(c); return { ...c, thread: chats.thread(c) }; });
  handle('chat:siblings', (id, msgId) => chats.siblings(chats.get(str(id, 40)), str(msgId, 40)));
  handle('chat:send', async (req) => {
    if (!req || typeof req !== 'object') throw new Error('Invalid request');
    if (req.control && !controlChatOk) {
      if (process.env.OLLM_E2E && !app.isPackaged) controlChatOk = true;
      else {
        const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancel', 'Let the AI control my PC'], defaultId: 0, cancelId: 0, noLink: true, title: 'Control PC',
          message: 'Let the AI see your screen and use your mouse and keyboard?',
          detail: 'While it works, OLLM minimizes itself and the AI takes screenshots, clicks, types and presses keys in any program. Do not touch the mouse meanwhile. Stop it any time with Ctrl+Alt+X (works everywhere), Stop all or Panic. Text on websites could try to mislead it, so use it for tasks you watch.' });
        controlChatOk = r.response === 1;
        if (controlChatOk) log.add('security', 'Control PC turned on for chats');
      }
      if (!controlChatOk) throw new Error('Control PC was not confirmed');
    }
    if (req.unrestricted && !unrestrictedChatOk) { unrestrictedChatOk = await confirmUnrestricted('chat'); if (!unrestrictedChatOk) throw new Error('Restrictionless mode was not confirmed'); }
    if (req.convId && !req.isPrivate) requireIdle(req.convId);
    return assistant.start({
      runId: /^[a-f0-9]{12}$/.test(String(req.runId || '')) && !assistant.runs.has(req.runId) ? req.runId : null,
      convId: req.convId ? str(req.convId, 40) : null, text: str(req.text || '', 400000), attachments: Array.isArray(req.attachments) ? req.attachments : [], model: req.model ? str(req.model, 300) : null,
      agent: !!req.agent, isPrivate: !!req.isPrivate, privateId: req.privateId ? str(String(req.privateId), 40) : null, knowledgeId: req.knowledgeId ? str(req.knowledgeId, 20) : null, persona: req.persona ? str(req.persona, 200) : null,
      research: req.research === 'deep' ? 'deep' : null, team: !!req.team, web: !!req.web, sleep: !!req.sleep, unrestricted: !!req.unrestricted && unrestrictedChatOk, control: !!req.control && controlChatOk, regenerateOf: req.regenerateOf ? str(req.regenerateOf, 40) : null, editOf: req.editOf ? str(req.editOf, 40) : null,
    }, (ev) => {
      send('chat:event', ev);
      // After a Control PC run, OLLM comes back and the global stop key is released.
      if (ev.type === 'end' && controlRuns.delete(ev.runId)) { if (!controlRuns.size) { try { globalShortcut.unregister('Control+Alt+X'); } catch { /* not set */ } } if (win && !win.isDestroyed()) { win.restore(); win.focus(); } }
    });
  });
  handle('chat:stop', (runId) => assistant.stop(str(runId, 40)));
  handle('chat:stopAll', () => { assistant.stopAll(); for (const [id, p] of pendingConfirms) { p.resolve(false); pendingConfirms.delete(id); } return true; });
  handle('chat:forgetPrivate', (id) => { const ok = assistant.forgetIncognito(str(String(id), 40)); clearIncognitoMemory(); return ok; });
  handle('chat:compare', (text, ids) => assistant.compare(str(text, 100000), Array.isArray(ids) ? ids.map((x) => str(x, 100)) : [], (ev) => send('chat:event', { runId: 'compare', ...ev })));
  handle('agent:confirm-reply', (id, ok) => { const p = pendingConfirms.get(str(id, 40)); if (!p) return false; pendingConfirms.delete(id); p.resolve(ok === true); log.add('agent', 'User ' + (ok === true ? 'approved' : 'declined') + ' an action'); return true; });
  handle('agent:undo', (runId) => { const n = undoRun(P('history'), str(runId, 60)); log.add('agent', `Undid ${n} file changes (run ${runId})`); return n; });

  handle('memory:list', () => memory.list().map(({ vec, ...m }) => m));
  handle('memory:add', (text, scope) => memory.add({ text: str(text, 2000), scope: scope ? str(scope, 100) : 'global' }));
  handle('memory:update', (id, text) => memory.update(str(id, 20), str(text, 2000)));
  handle('memory:remove', (id) => memory.remove(str(id, 20)));
  handle('memory:clear', async () => { const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancel', 'Delete all memory'], defaultId: 0, cancelId: 0, message: 'Delete everything OLLM remembers? This cannot be undone.' }); if (r.response !== 1) return false; memory.clear(); log.add('memory', 'All memory deleted'); return true; });
  handle('memory:export', async () => { const r = await dialog.showSaveDialog(win, { defaultPath: 'ollm-memory.json' }); if (r.canceled) return false; fs.writeFileSync(r.filePath, memory.exportJson()); return true; });
  handle('memory:import', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] }); if (r.canceled) return 0; return memory.importJson(fs.readFileSync(r.filePaths[0], 'utf8')); });

  handle('kb:list', () => kb.list());
  handle('kb:create', async (name) => {
    const r = await dialog.showOpenDialog(win, { title: 'Choose folders to index', properties: ['openDirectory', 'multiSelections'] });
    if (r.canceled || !r.filePaths.length) return null;
    const id = kb.create(str(name || path.basename(r.filePaths[0]), 100), r.filePaths);
    indexKb(id);
    return id;
  });
  // Find Obsidian vaults (folders with .obsidian) and let the user pick one; reuses the vault already indexed.
  async function pickVault() {
    const known = kb.list().find((k) => /^Obsidian: /.test(k.name) && k.folders.length === 1 && fs.existsSync(path.join(k.folders[0], '.obsidian')));
    if (known) return known.folders[0];
    const home = os.homedir(), roots = [home, path.join(home, 'Documents'), ...fs.readdirSync(home).filter((d) => /^OneDrive/i.test(d)).map((d) => path.join(home, d))];
    const vaults = new Set();
    const look = (dir, depth) => {
      let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      if (list.some((e) => e.isDirectory() && e.name === '.obsidian')) { vaults.add(dir); return; }
      if (depth < 3) for (const e of list) if (e.isDirectory() && !/^(\.|node_modules$|AppData$)/.test(e.name)) look(path.join(dir, e.name), depth + 1);
    };
    for (const r of roots) look(r, 0);
    let pick = [...vaults].slice(0, 6);
    if (!pick.length) {
      const r = await dialog.showOpenDialog(win, { title: 'No vault found — choose your Obsidian vault folder', properties: ['openDirectory'] });
      if (r.canceled || !r.filePaths.length) return null;
      pick = [r.filePaths[0]];
    } else if (pick.length > 1) {
      const r = await dialog.showMessageBox(win, { type: 'question', message: 'Which Obsidian vault should OLLM use?', buttons: [...pick.map((v) => path.basename(v)), 'Cancel'], cancelId: pick.length, noLink: true });
      if (r.response >= pick.length) return null;
      pick = [pick[r.response]];
    }
    return pick[0];
  }
  // "Ask my vault": index the vault as a knowledge base.
  handle('kb:obsidian', async () => {
    const vault = await pickVault();
    if (!vault) return null;
    const existing = kb.list().find((k) => k.folders.length === 1 && path.resolve(k.folders[0]) === path.resolve(vault));
    const id = existing ? existing.id : kb.create('Obsidian: ' + path.basename(vault), [vault]);
    indexKb(id);
    return id;
  });
  // "Summarise my week": this week's daily notes -> summary in the week note, with a local model only.
  handle('kb:week', async () => {
    const vault = await pickVault();
    if (!vault) return null;
    const c = weekly.collect(vault, new Date());
    if (!c.daily.length) throw new Error('No daily notes (YYYY-MM-DD.md) for ' + c.label + ' in ' + path.basename(vault));
    const msgs = weekly.messages(c);
    const target = assistant.resolveTarget('auto', msgs[1].content, { private: true });
    const summary = await assistant.complete(target, msgs);
    const file = weekly.write(vault, c, summary);
    log.add('knowledge', 'Weekly summary written to ' + path.basename(file));
    return { file, week: c.label, days: c.daily.length };
  });
  handle('kb:index', (id) => { indexKb(str(id, 20)); return true; });
  handle('kb:remove', (id) => kb.remove(str(id, 20)));

  handle('providers:presets', () => Object.fromEntries(Object.entries(PRESETS).map(([k, v]) => [k, { name: v.name, base: v.base, keyUrl: v.keyUrl }])));
  handle('providers:keys', () => keys.summary());
  handle('providers:setKey', (id, key) => { if (!PRESETS[id] && id !== 'brave') throw new Error('Unknown provider'); keys.set(id, str(key, 600)); log.add('security', 'Saved API key for ' + id); return keys.summary(); });
  handle('providers:removeKey', (id) => { keys.remove(str(id, 40)); log.add('security', 'Removed API key for ' + id); return keys.summary(); });
  handle('providers:test', async (id, model) => {
    if (settings.get('offline')) throw new Error('Offline mode is on');
    const preset = PRESETS[str(id, 40)];
    if (!preset) throw new Error('Unknown provider');
    const conf = settings.get('providers')[id] || {};
    const base = conf.base || preset.base;
    const key = keys.get(id);
    const fn = preset.kind === 'anthropic' ? streamAnthropic : streamOpenAI;
    const t0 = Date.now();
    const r = await fn({ base, key, model: str(model, 200), messages: [{ role: 'user', content: 'Reply with the single word: ok' }], params: { max_tokens: 16 }, signal: AbortSignal.timeout(30000), onDelta: () => {} });
    usage.add(id, model, r.usage, usage.estimate(id, model, r.usage, r.cost));
    return { ok: true, reply: r.content.slice(0, 100), ms: Date.now() - t0 };
  });
  handle('providers:models', async (id) => {
    if (settings.get('offline')) throw new Error('Offline mode is on');
    const preset = PRESETS[str(id, 40)];
    const conf = settings.get('providers')[id] || {};
    const base = (conf.base || preset.base).replace(/\/$/, '');
    const key = keys.get(id);
    const headers = preset.kind === 'anthropic' ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' } : key ? { Authorization: 'Bearer ' + key } : {};
    const r = await fetch(base + '/models', { headers, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('HTTP ' + r.status + (r.status === 401 ? ' (check the API key)' : ''));
    const j = await r.json();
    return (j.data || j.models || []).map((m) => m.id || m.name).filter(Boolean).slice(0, 500);
  });
  handle('usage:report', () => usage.report());
  handle('usage:setPrice', (p, m, i, o) => usage.setPrice(str(p, 40), str(m, 200), Number(i), Number(o)));

  handle('research:search', (q) => research.search(str(q, 500)));

  handle('terminal:available', () => terminals.available());
  handle('terminal:open', (shellId, cwd, cols, rows) => terminals.open(shellId ? str(shellId, 20) : null, cwd ? str(cwd, 1000) : null, cols, rows));
  handle('terminal:write', (id, data) => terminals.write(Number(id), str(data, 1e6)));
  handle('terminal:resize', (id, c, r) => terminals.resize(Number(id), c, r));
  handle('terminal:close', (id) => terminals.close(Number(id)));

  handle('ws:roots', () => workspace.roots());
  handle('ws:add', async () => { const r = await dialog.showOpenDialog(win, { title: 'Open a workspace folder', properties: ['openDirectory', 'createDirectory'] }); if (r.canceled || !r.filePaths[0]) return null; const root = workspace.addRoot(r.filePaths[0]); log.add('workspace', 'Opened ' + root); return root; });
  handle('ws:remove', (dir) => workspace.removeRoot(str(dir, 1000)));
  handle('ws:list', (dir) => workspace.list(str(dir, 2000)));
  handle('ws:read', (f) => workspace.read(str(f, 2000)));
  handle('ws:write', (f, text, mtime) => workspace.write(str(f, 2000), str(text, 20 * 1024 * 1024), Number(mtime) || 0));
  handle('ws:create', (f, isDir) => workspace.create(str(f, 2000), !!isDir));
  handle('ws:gitStatus', (root) => workspace.gitStatus(str(root, 2000)));
  handle('ws:gitDiff', (root, file) => workspace.gitDiff(str(root, 2000), file ? str(file, 2000) : null));
  handle('ws:gitLog', (root) => workspace.gitLog(str(root, 2000)));
  handle('ws:gitCommit', (root, msg, files) => workspace.gitCommit(str(root, 2000), str(msg, 5000), Array.isArray(files) ? files.map((f) => str(f, 2000)) : null));
  handle('ws:openExternal', (f) => shell.openPath(workspace.check(str(f, 2000))));

  handle('media:status', () => media.status());
  handle('media:installStt', (id) => media.installStt(id ? str(id, 50) : undefined));
  handle('media:transcribe', (bytes, lang) => media.transcribe(Buffer.from(bytes), { language: lang ? str(lang, 5) : 'auto' }));
  handle('media:installImage', (id) => media.installImage(id ? str(id, 50) : undefined));
  let imageAbort = null;
  handle('media:generate', async (opts) => {
    imageAbort = new AbortController();
    try { return await media.generateImage({ ...(opts || {}), outDir: P('images') }, { signal: imageAbort.signal, onProgress: (t) => send('media:progress', t) }); } finally { imageAbort = null; }
  });
  handle('media:stop', () => { if (imageAbort) imageAbort.abort(); return true; });
  handle('media:bundles', () => media.bundleStatus());
  handle('media:installBundle', (kind, id) => media.installBundle(str(kind, 20), id ? str(id, 60) : undefined));
  // Video, music and 3D: the result file stays in OLLM's media folder; previews get the bytes.
  const createRun = async (fn, opts, withBytes) => {
    imageAbort = new AbortController();
    try {
      const r = await fn.call(media, { ...(opts || {}), outDir: P('images') }, { signal: imageAbort.signal, onProgress: (t) => send('media:progress', t) });
      return withBytes ? { ...r, bytes: new Uint8Array(fs.readFileSync(r.file)) } : r;
    } finally { imageAbort = null; }
  };
  handle('media:video', (opts) => createRun(media.generateVideo, opts, true));
  handle('media:music', (opts) => createRun(media.generateMusic, opts, true));
  handle('media:model3d', (opts) => createRun(media.generate3D, opts, false));
  handle('media:open', (file) => {
    const f = path.resolve(str(file, 2000));
    if (path.dirname(f) !== path.resolve(P('images'))) throw new Error('Only files OLLM created can be opened here');
    return shell.openPath(f);
  });

  // Screen sharing: the UI lists screens/windows; capture happens only after the user picks one.
  handle('screen:sources', async () => (await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } })).map((s) => ({ id: s.id, name: s.name, thumb: s.thumbnail.toDataURL() })));
  handle('screen:capture', async (id, incognito) => {
    const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 1920, height: 1080 } });
    const s = sources.find((x) => x.id === str(id, 200));
    if (!s) throw new Error('That screen or window is no longer available');
    if (!incognito) log.add('security', 'Captured a screenshot of "' + s.name + '" for the chat');
    return s.thumbnail.toDataURL();
  });

  // Dropped or pasted documents: the page sends the bytes (never a path); text comes back.
  handle('files:extract', async (name, bytes) => {
    name = str(name, 300);
    if (!DOC_EXT.test(name)) throw new Error('Unsupported document type');
    if (!(bytes instanceof Uint8Array) || bytes.length > 50 * 1024 * 1024) throw new Error('Document missing or larger than 50 MB');
    return { type: 'file', name, text: await extractText(Buffer.from(bytes), name) };
  });
  handle('files:pick', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Attach files', properties: ['openFile', 'multiSelections'] });
    if (r.canceled) return [];
    return Promise.all(r.filePaths.slice(0, 10).map(readAttachment));
  });

  handle('ext:mcpList', () => ({ servers: extensions.listMcp(), suggestions: MCP_SUGGESTIONS }));
  handle('ext:mcpAdd', (conf) => extensions.addMcp(conf || {}));
  handle('ext:mcpRemove', (id) => extensions.removeMcp(str(id, 40)));
  handle('ext:mcpSet', (id, patch) => extensions.setMcp(str(id, 40), patch || {}));
  handle('ext:mcpStart', (id) => extensions.startMcp(str(id, 40)));
  handle('ext:mcpStop', (id) => { extensions.stopMcp(str(id, 40)); extensions.setMcp(id, { enabled: false }); });
  handle('ext:skills', () => extensions.listSkills());
  handle('ext:skillSet', (id, on) => extensions.setSkill(str(id, 80), !!on));
  handle('ext:skillRemove', (id) => extensions.removeSkill(str(id, 80)));
  handle('ext:skillInstall', async () => { const r = await dialog.showOpenDialog(win, { title: 'Choose a skill folder (with SKILL.md)', properties: ['openDirectory'] }); if (r.canceled || !r.filePaths[0]) return null; return extensions.installSkill(r.filePaths[0]); });
  handle('localapi:status', () => ({ ...localApi.status(), enabled: settings.get('localApiEnabled'), port: settings.get('localApiPort'), key: localApiKey(false) }));
  handle('localapi:set', async (enabled, port) => {
    port = Number(port) || settings.get('localApiPort');
    settings.set({ localApiEnabled: !!enabled, localApiPort: port });
    localApi.stop();
    if (enabled) { if (settings.get('offline')) log.add('localapi', 'Local API runs on this PC only; offline mode does not block it'); await localApi.start(port); }
    return localApi.status();
  });
  handle('localapi:regenerate', () => { const k = localApiKey(true); log.add('security', 'Local API key regenerated'); return k; });
  handle('speech:status', () => speech.status());
  handle('speech:install', (ids) => speech.install((Array.isArray(ids) ? ids : []).map((x) => str(x, 20))));
  handle('speech:speak', async (text) => new Uint8Array(await speech.speak(str(text, 20000), { voice: settings.get('ttsVoice'), speed: settings.get('ttsSpeed') })));
  handle('speech:start', (wake) => {
    // The wake word listens continuously, so it needs its own explicit opt-in in Settings.
    if (wake && !settings.get('wakeWordEnabled')) throw new Error('Turn on the wake word in Settings first');
    return speech.startListening({ wake: !!wake, phrase: settings.get('wakePhrase') });
  });
  handle('speech:stop', () => speech.stopListening());
  handle('speech:audio', (chunk) => { if (chunk instanceof Uint8Array && chunk.length <= 64000) speech.feed(chunk); });
  handle('speech:busy', (b) => speech.setBusy(!!b));
  handle('speech:sleep', () => speech.sleep());
  handle('speech:denoiseFile', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Remove noise from a recording', properties: ['openFile'], filters: [{ name: 'WAV audio (16-bit)', extensions: ['wav'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const out = r.filePaths[0].replace(/\.wav$/i, '') + '-clean.wav';
    fs.writeFileSync(out, speech.denoise(fs.readFileSync(r.filePaths[0])));
    log.add('speech', 'Removed noise: ' + out);
    shell.showItemInFolder(out);
    return out;
  });
  let autoAbort = null;
  // Agent workflows (Workflows section)
  handle('flows:list', () => flows.list());
  handle('flows:get', (id) => flows.get(str(id, 20)));
  handle('flows:create', (name) => flows.create(str(String(name || ''), 80)));
  handle('flows:save', (f) => flows.save(f));
  handle('flows:remove', (id) => flows.remove(str(id, 20)));
  handle('flows:open', () => flows.openTabs());
  handle('flows:setOpen', (ids) => flows.setOpen(Array.isArray(ids) ? ids.map((x) => str(x, 20)) : []));
  handle('flows:check', async (prompt) => { if (!hw) await detectHardware(); return flows.check(str(String(prompt || ''), 20000), hw); });
  handle('flows:plan', (id) => flows.plan(str(id, 20), { onStep: (e) => send('flows:event', { id, ...e }) }));
  handle('flows:run', async (id, input) => { if (!hw) await detectHardware(); return flows.run(str(id, 20), str(String(input || ''), 20000), { onStep: (e) => send('flows:event', { id, ...e }) }); });
  handle('flows:stop', (id) => flows.stop(str(id, 20)));
  handle('brain:graph', () => brain.graph());
  handle('brain:node', (id) => brain.node(str(id, 40)));
  handle('brain:remove', (id) => brain.remove(str(id, 40)));
  handle('brain:clear', () => { brain.clear(); log.add('brain', 'Second brain cleared'); return true; });
  handle('brain:note', (title, text) => brain.addNote(str(String(title || ''), 200), str(String(text || ''), 20000)));
  handle('brain:recall', (q) => brain.recall(str(String(q || ''), 2000)));
  handle('flows:speeds', async (steps) => { if (!hw) await detectHardware(); return flows.speeds(hw, Number.isInteger(steps) && steps > 0 && steps < 100 ? steps : undefined); });
  handle('flows:access', () => flows.access());
  handle('flows:setAccess', (id, level) => flows.setAccess(str(id, 20), str(level, 20)));
  handle('skills:library', () => extensions.library());
  handle('skills:installLibrary', (opts) => extensions.installLibrary({ count: opts && Number(opts.count), names: opts && Array.isArray(opts.names) ? opts.names.map((x) => str(x, 64)) : undefined }));
  handle('auto:workflows', () => automation.listWorkflows());
  handle('auto:templates', () => TEMPLATES);
  handle('auto:saveWorkflow', (wf) => automation.saveWorkflow(wf));
  handle('auto:removeWorkflow', (id) => automation.removeWorkflow(str(id, 20)));
  handle('auto:runWorkflow', async (id, input) => {
    autoAbort = new AbortController();
    try { return await automation.runWorkflow(str(id, 20), str(String(input || ''), 100000), { signal: autoAbort.signal, onStep: (e) => send('auto:event', e) }); } finally { autoAbort = null; }
  });
  handle('auto:stop', () => { if (autoAbort) autoAbort.abort(); return true; });
  handle('auto:tasks', () => automation.listTasks());
  handle('auto:saveTask', (t) => automation.saveTask(t));
  handle('auto:removeTask', (id) => automation.removeTask(str(id, 20)));
  handle('auto:runTask', (id) => automation.runTask(str(id, 20)));
  let tuneAbort = null;
  const tuneRun = async (fn) => { tuneAbort = new AbortController(); try { return await fn({ signal: tuneAbort.signal, onProgress: (t) => send('media:progress', t) }); } finally { tuneAbort = null; send('models:changed'); } };
  handle('tune:status', () => tune.status());
  handle('tune:installFinetune', () => tune.installFinetune());
  handle('tune:stop', () => { if (tuneAbort) tuneAbort.abort(); return true; });
  handle('models:quantize', (id, type) => tuneRun((o) => tune.quantizeAndRegister(str(id, 100), str(type, 10), o)));
  handle('models:finetune', async (id, epochs) => {
    const r = await dialog.showOpenDialog(win, { title: 'Choose the training text (plain text or Markdown)', properties: ['openFile'], filters: [{ name: 'Text', extensions: ['txt', 'md'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    return tuneRun((o) => tune.finetune(str(id, 100), r.filePaths[0], { ...o, epochs: Number(epochs) || 2 }));
  });
  handle('models:addAdapter', async (id) => {
    const r = await dialog.showOpenDialog(win, { title: 'Choose a LoRA adapter (GGUF)', properties: ['openFile'], filters: [{ name: 'GGUF', extensions: ['gguf'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    await engine.stopAll();
    return models.addAdapter(str(id, 100), r.filePaths[0]);
  });
  handle('models:setAdapter', async (id, p, patch) => { await engine.stopAll(); return models.setAdapter(str(id, 100), str(p, 2000), patch || {}); });
  handle('models:removeAdapter', async (id, p) => { await engine.stopAll(); return models.removeAdapter(str(id, 100), str(p, 2000)); });
  // Panic (from CrbHub): stop every AI action, the microphone and the engine, forget private
  // chats and wipe everything browser tabs stored.
  handle('privacy:panic', async () => {
    assistant.stopAll();
    for (const [id, p] of pendingConfirms) { p.resolve(false); pendingConfirms.delete(id); }
    speech.stopListening();
    assistant.privateConvs.clear();
    unrestrictedChatOk = false;
    controlChatOk = false;
    if (imageAbort) imageAbort.abort();
    if (toolAbort) toolAbort.abort();
    comfy.stop();
    const b = session.fromPartition('persist:browser');
    await Promise.all([b.clearStorageData(), b.clearCache(), b.clearAuthCache(), b.clearHostResolverCache()]);
    await engine.stopAll();
    log.add('security', 'Panic: AI stopped, microphone off, private chats forgotten, browser data wiped, models unloaded');
    return true;
  });
  // ---------- AI tools (audio and image) ----------
  // Input files are chosen in native dialogs here, so the page never names arbitrary paths.
  let toolAbort = null;
  const pickFile = async (title, filters) => { const r = await dialog.showOpenDialog(win, { title, properties: ['openFile'], filters }); return r.canceled ? null : r.filePaths[0]; };
  const AUDIO = [{ name: 'Audio', extensions: ['wav', 'mp3', 'flac', 'ogg', 'm4a'] }], WAV = [{ name: 'WAV audio', extensions: ['wav'] }], IMG = [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }];
  handle('tools:status', () => mediaTools.status());
  handle('tools:install', (id) => mediaTools.install(str(id, 40)));
  handle('tools:stop', () => { if (toolAbort) toolAbort.abort(); return true; });
  handle('tools:run', async (task, opts = {}) => {
    task = str(task, 20); opts = opts && typeof opts === 'object' ? opts : {};
    const outDir = P('studio');
    toolAbort = new AbortController();
    const signal = toolAbort.signal;
    let r;
    if (task === 'speak') r = await mediaTools.speak(str(String(opts.text || ''), 3000), { language: opts.language ? str(opts.language, 5) : '', outDir, signal });
    else if (task === 'sfx') r = await mediaTools.soundEffect(str(String(opts.prompt || ''), 500), { seconds: Number(opts.seconds) || 5, outDir, signal });
    else if (task === 'separate' || task === 'midi') { const f = await pickFile(task === 'midi' ? 'Audio to turn into MIDI notes' : 'Song to split into stems', AUDIO); if (!f) return null; r = task === 'midi' ? await mediaTools.toMidi(f, { outDir, signal }) : await mediaTools.separate(f, { outDir, signal }); }
    else if (task === 'denoise') { const f = await pickFile('Recording to clean', WAV); if (!f) return null; r = await mediaTools.denoise(f, { outDir, signal }); }
    else if (task === 'upscale') { const f = await pickFile('Image to upscale 4x', IMG); if (!f) return null; r = await mediaTools.upscale(f, { anime: !!opts.anime, outDir, signal }); }
    else if (task === 'interpolate') { const a = await pickFile('First image', IMG); if (!a) return null; const b = await pickFile('Second image', IMG); if (!b) return null; r = await mediaTools.interpolate(a, b, { count: Number(opts.count) || 3, outDir, signal }); }
    else throw new Error('Unknown tool');
    log.add('media', 'AI tool finished: ' + task);
    return r;
  });
  // ComfyUI tools: BiRefNet, Depth Anything 3 (image and video), SDPose, SAM 3.1.
  handle('comfy:status', () => comfy.status());
  handle('comfy:install', () => comfy.install());
  handle('comfy:installFeature', (id) => comfy.installFeature(str(id, 30)));
  handle('comfy:run', async (id, opts = {}) => {
    id = str(id, 30); opts = opts && typeof opts === 'object' ? opts : {};
    const VID = [{ name: 'Video', extensions: ['mp4', 'webm', 'mov', 'mkv'] }];
    const isVideo = id === 'video-depth';
    const f = await pickFile(isVideo ? 'Video for the depth map' : id === 'animate' ? 'Photo of the person to animate' : 'Photo to use', isVideo ? VID : IMG);
    if (!f) return null;
    let video = null;
    if (id === 'animate') { video = await pickFile('Video with the motion to copy', VID); if (!video) return null; }
    toolAbort = new AbortController();
    return comfy.run(id, f, { text: opts.text ? str(String(opts.text), 500) : '', video }, { outDir: P('studio'), signal: toolAbort.signal });
  });
  // Python AI models: GLiNER2, Chronos-3, Granite Embedding Vision R2, StarVector.
  handle('pym:status', () => pymodels.status());
  handle('pym:install', () => pymodels.install());
  handle('pym:run', async (task, opts = {}) => {
    task = str(task, 20); opts = opts && typeof opts === 'object' ? opts : {};
    toolAbort = new AbortController();
    const signal = toolAbort.signal;
    if (task === 'entities') return pymodels.run('entities', { text: str(String(opts.text || ''), 20000), labels: Array.isArray(opts.labels) ? opts.labels.slice(0, 30).map((x) => str(String(x), 60)) : [] }, { signal });
    if (task === 'forecast') return pymodels.run('forecast', { series: Array.isArray(opts.series) ? opts.series.slice(-4096).map(Number).filter(Number.isFinite) : [], horizon: Number(opts.horizon) || 12 }, { signal });
    if (task === 'visual_search') { const r = await dialog.showOpenDialog(win, { title: 'Folder of images or scanned pages', properties: ['openDirectory'] }); if (r.canceled) return null; return pymodels.run('visual_search', { folder: r.filePaths[0], query: str(String(opts.query || ''), 500) }, { signal }); }
    if (task === 'svg') { const f = await pickFile('Logo or icon to turn into SVG', IMG); if (!f) return null; fs.mkdirSync(P('studio'), { recursive: true }); return pymodels.run('svg', { image: f, out: path.join(P('studio'), 'vector-' + new Date().toISOString().replace(/[:.]/g, '-') + '.svg') }, { signal }); }
    throw new Error('Unknown model task');
  });
  handle('tools:reveal', (file) => { const f = path.resolve(str(file, 2000)); if (!f.startsWith(path.resolve(P('studio')))) throw new Error('Not an AI tools output'); shell.showItemInFolder(f); return true; });

  // Code editor: Sweep Next-Edit predicts the next change of the window around the cursor.
  handle('code:nextEdit', async (req) => {
    const entry = models.installed().find((m) => !m.missing && (m.tasks || []).includes('next-edit'));
    if (!entry) throw new Error('Install Sweep Next-Edit 1.5B in Models first');
    const r = req && typeof req === 'object' ? req : {};
    const file = str(String(r.path || 'file.txt'), 200).replace(/[\r\n]/g, '');
    const prompt = [`<|file_sep|>original/${file}`, str(String(r.original || ''), 20000), `<|file_sep|>current/${file}`, str(String(r.current || ''), 20000), `<|file_sep|>updated/${file}`].join('\n');
    const inst = await assistant.localServer(entry, 'next-edit');
    inst.busy = true;
    try {
      const res = await fetch(inst.baseUrl + '/completion', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + inst.apiKey }, body: JSON.stringify({ prompt, n_predict: 768, temperature: 0, stop: ['<|file_sep|>', '</s>'] }) });
      if (!res.ok) throw new Error('Next edit failed: HTTP ' + res.status);
      return { updated: String((await res.json()).content || '').replace(/^\n/, '') };
    } finally { inst.busy = false; inst.lastUsed = Date.now(); }
  });

  // ---------- Connections to other local programs ----------
  handle('int:status', () => integrations.status());
  handle('int:installPython', (cad) => integrations.installPython({ cad: !!cad }));
  handle('int:open', (id) => { const s = require('./integrations').SERVICES.find((x) => x.id === str(id, 20)); if (!s) throw new Error('Unknown program'); return shell.openExternal(s.open || s.site); });
  handle('int:site', (id) => { const s = require('./integrations').SERVICES.find((x) => x.id === str(id, 20)); const sites = { blender: 'https://www.blender.org/download/', libreoffice: 'https://www.libreoffice.org/download/' }; const u = s ? s.site : sites[str(id, 20)]; if (!u) throw new Error('Unknown program'); return shell.openExternal(u); });

  // ---------- Offline knowledge base ----------
  handle('okb:status', () => offlineKb.status());
  handle('okb:install', (id) => offlineKb.install(str(id, 40)));
  handle('okb:remove', (id) => offlineKb.remove(str(id, 40)));
  handle('okb:search', (q) => offlineKb.search(str(q, 300)));

  // ---------- Focus mode, PC optimization ----------
  handle('system:status', () => ({ ...system.status(), paused: pausegate.isPaused(), resumable: readJson(P('pause.json'), null) }));
  handle('system:focus', async (on) => { const r = on ? await system.focusOn() : await system.focusOff(); send('system:changed'); return r; });
  // Ultra focus: OLLM fills the screen, other screens go black, every other program is frozen
  // (Windows, drivers and the AI apps keep running). Ctrl+Alt+F or the button turns it off.
  let ultraOverlays = [];
  const ultraExit = async () => {
    for (const w of ultraOverlays) if (!w.isDestroyed()) w.close();
    ultraOverlays = [];
    try { globalShortcut.unregister('Control+Alt+F'); } catch { /* not registered */ }
    if (win && !win.isDestroyed()) { win.setFullScreen(false); win.setAlwaysOnTop(false); }
    const r = await system.ultraOff();
    send('system:changed');
    return r;
  };
  handle('system:ultra', async (on) => {
    if (!on) return ultraExit();
    if (!(process.env.OLLM_E2E && !app.isPackaged)) {
      const c = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancel', 'Start Ultra focus'], defaultId: 1, cancelId: 0, noLink: true, title: 'Ultra focus',
        message: 'Use this PC only for AI until you turn Ultra focus off?',
        detail: 'OLLM fills the screen and every other program is frozen: games, browsers, chat apps and the rest stop using the processor and memory bandwidth, but nothing is closed and nothing is lost. Windows, your drivers, Codex, ChatGPT, Claude and Claude Code keep running. Turn it off with the Exit Ultra focus button or Ctrl+Alt+F, and everything continues where it was. If OLLM closes unexpectedly, the programs are unfrozen automatically.' });
      if (c.response !== 1) return { ...system.status(), ultra: false };
    }
    const r = await system.ultraOn();
    win.setFullScreen(true);
    const here = screen.getDisplayMatching(win.getBounds());
    for (const d of screen.getAllDisplays()) {
      if (d.id === here.id) continue;
      const o = new BrowserWindow({ ...d.bounds, frame: false, backgroundColor: '#000000', focusable: false, skipTaskbar: true, show: false, webPreferences: { sandbox: true } });
      o.setFullScreen(true); o.showInactive(); ultraOverlays.push(o);
    }
    try { globalShortcut.register('Control+Alt+F', () => { ultraExit().catch(() => {}); }); } catch { /* shortcut taken */ }
    send('system:changed');
    return r;
  });
  handle('system:optimize', async () => { await Promise.all([...engine.instances].filter(([, i]) => !i.busy).map(([role]) => engine.stop(role))); return system.optimize(); });
  handle('system:undoOptimize', () => system.undoOptimize());

  // ---------- Pause ----------
  // Short pause: new AI work waits, running helper programs are frozen (no CPU/GPU time) and idle
  // models are unloaded, so games run smoothly. Continue picks up exactly where it stopped.
  handle('pause:short', async (on) => {
    if (on) {
      pausegate.pause();
      speech.stopListening();
      await Promise.all([...engine.instances].filter(([, i]) => !i.busy).map(([role]) => engine.stop(role)));
      const n = await system.suspendChildren(false).catch((e) => { log.add('error', 'Pause: ' + e.message); return 0; });
      log.add('system', `Short pause: AI work paused, ${n} helper programs frozen, idle models unloaded`);
    } else {
      await system.suspendChildren(true).catch((e) => log.add('error', 'Continue: ' + e.message));
      pausegate.resume();
      log.add('system', 'Continued after a short pause');
    }
    send('system:changed');
    return { paused: pausegate.isPaused() };
  });
  // Long pause: saves the finished work of every running workflow and the chats still answering
  // (within a minute), stops everything and closes OLLM so the PC can be turned off.
  handle('pause:long', async () => {
    const t0 = Date.now();
    const chatsRunning = [...assistant.runs.values()].filter((r) => r.req && !r.req.isPrivate && !r.internal.permissionMode && r.convId).map((r) => ({ convId: r.convId, model: r.req.model, agent: !!r.req.agent, web: !!r.req.web, sleep: !!r.req.sleep, knowledgeId: r.req.knowledgeId, persona: r.req.persona }));
    const state = { at: new Date().toISOString(), flows: flows.snapshot(), chats: chatsRunning };
    writeJson(P('pause.json'), state);
    if (pausegate.isPaused()) { await system.suspendChildren(true).catch(() => {}); pausegate.resume(); }
    assistant.stopAll();
    for (const id of [...flows.aborts.keys()]) flows.stop(id);
    if (imageAbort) imageAbort.abort();
    await Promise.race([engine.stopAll(), new Promise((r) => setTimeout(r, 20000))]);
    await system.focusOff().catch(() => {});
    log.add('system', `Long pause: saved ${state.flows.length} workflows and ${state.chats.length} chats in ${((Date.now() - t0) / 1000).toFixed(1)} s; OLLM closes so the PC can be turned off`);
    setTimeout(() => app.quit(), 1500);
    return { flows: state.flows.length, chats: state.chats.length, seconds: (Date.now() - t0) / 1000 };
  });
  handle('pause:continue', async () => {
    const state = readJson(P('pause.json'), null);
    if (!state) return { flows: 0, chats: 0 };
    const jobs = [];
    for (const f of state.flows || []) if (flows.get(f.id)) jobs.push(flows.run(f.id, f.input, { resume: f, onStep: (e) => send('flows:event', { id: f.id, ...e }) }).then((r) => send('flows:event', { id: f.id, state: 'finished', result: r.result }), (e) => send('flows:event', { id: f.id, state: 'failed', error: e.message })));
    for (const c of state.chats || []) jobs.push(new Promise((resolve) => assistant.start({ convId: c.convId, resumePending: true, model: c.model, agent: c.agent, web: c.web, sleep: c.sleep, knowledgeId: c.knowledgeId, persona: c.persona }, (ev) => { send('chat:event', ev); if (ev.type === 'end') resolve(); })));
    log.add('system', `Continuing after a long pause: ${(state.flows || []).length} workflows, ${(state.chats || []).length} chats`);
    // The saved state is deleted once everything it was needed for has run.
    Promise.allSettled(jobs).then(() => { fs.rmSync(P('pause.json'), { force: true }); log.add('system', 'Long-pause data used and deleted'); });
    return { flows: (state.flows || []).length, chats: (state.chats || []).length };
  });
  handle('pause:discard', () => { fs.rmSync(P('pause.json'), { force: true }); log.add('system', 'Long-pause data deleted'); return true; });

  // ---------- Ultra panic ----------
  // Wipes OLLM completely: every model, chat, key and setting, the app itself and its shortcuts,
  // after three separate confirmations in native dialogs the page cannot fake or skip.
  handle('privacy:ultraPanic', async () => {
    const asks = [
      ['Ultra panic (1 of 3)', 'Delete everything OLLM has stored on this PC?', 'All models, chats, memories, knowledge bases, skills, keys, settings and logs will be deleted, and so are the folders OLLM created (Documents\\OLLM, where agents save their files). Your other folders are kept.', 'Continue'],
      ['Ultra panic (2 of 3)', 'OLLM will also uninstall itself.', 'The app, its shortcuts and its update cache are removed. Only the installer you downloaded stays, so you can start again from scratch.', 'Yes, remove OLLM'],
      ['Ultra panic (3 of 3)', 'Last chance: this cannot be undone.', 'Click "Wipe everything now" to erase every trace of OLLM from this PC.', 'Wipe everything now'],
    ];
    for (const [title, message, detail, ok] of asks) {
      const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancel', ok], defaultId: 0, cancelId: 0, noLink: true, title, message, detail });
      if (r.response !== 1) return false;
    }
    quitting = true;
    assistant.stopAll(); speech.stopListening(); terminals.closeAll(); extensions.stopAll(); localApi.stop();
    for (const id of [...flows.aborts.keys()]) flows.stop(id);
    if (imageAbort) imageAbort.abort();
    await system.focusOff().catch(() => {}); await system.undoOptimize().catch(() => {});
    await Promise.race([engine.stopAll(), new Promise((r) => setTimeout(r, 8000))]);
    const b = session.fromPartition('persist:browser');
    await Promise.all([b.clearStorageData(), b.clearCache(), session.defaultSession.clearStorageData(), session.defaultSession.clearCache()]).catch(() => {});
    if (keys.available()) for (const k of Object.keys(keys.summary() || {})) { try { keys.remove(k); } catch { /* ignore */ } }
    await system.ultraWipe({ extra: [assistant.agentDir] });
    setTimeout(() => app.exit(0), 300);
    return true;
  });
  // Clear OLLM: back to a first start (optionally keeping downloads), after two native confirmations.
  handle('privacy:reset', async () => {
    const a = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancel', 'Continue'], defaultId: 0, cancelId: 0, noLink: true, title: 'Clear OLLM (1 of 2)',
      message: 'Reset OLLM to how it was when you first opened it?', detail: 'Chats, workflows, memories, knowledge bases, skills, saved keys, settings and logs are deleted, and setup starts again. Files in your own folders are kept.',
      checkboxLabel: 'Keep downloaded models and AI tools (no need to download them again)', checkboxChecked: false });
    if (a.response !== 1) return false;
    const b = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancel', 'Clear OLLM now'], defaultId: 0, cancelId: 0, noLink: true, title: 'Clear OLLM (2 of 2)',
      message: 'This cannot be undone.', detail: a.checkboxChecked ? 'Downloaded models and AI tools are kept. Everything else OLLM stored is deleted, then OLLM restarts.' : 'Everything OLLM stored is deleted, including all downloaded models and AI tools, then OLLM restarts.' });
    if (b.response !== 1) return false;
    quitting = true;
    assistant.stopAll(); speech.stopListening(); terminals.closeAll(); extensions.stopAll(); localApi.stop();
    for (const id of [...flows.aborts.keys()]) flows.stop(id);
    if (imageAbort) imageAbort.abort();
    await system.ultraOff().catch(() => {}); await system.focusOff().catch(() => {}); await system.undoOptimize().catch(() => {});
    await Promise.race([engine.stopAll(), new Promise((r) => setTimeout(r, 8000))]);
    if (!a.checkboxChecked && keys.available()) for (const k of Object.keys(keys.summary() || {})) { try { keys.remove(k); } catch { /* ignore */ } }
    log.add('security', 'Clear OLLM' + (a.checkboxChecked ? ' (keeping downloads)' : ''));
    await system.resetData({ keep: a.checkboxChecked ? KEEP_ON_RESET : [], relaunch: [process.execPath, process.argv.slice(1), process.cwd()] });
    setTimeout(() => app.exit(0), 300);
    return true;
  });
  handle('ui:zoom', (d) => { const wc = win.webContents; const z = Number(d) === 0 ? 0 : Math.max(-3, Math.min(4, wc.getZoomLevel() + Math.sign(Number(d) || 0) * 0.5)); wc.setZoomLevel(z); return z; });
  handle('ui:fullscreen', () => { win.setFullScreen(!win.isFullScreen()); return win.isFullScreen(); });
  handle('log:recent', (n) => log.recent(Math.min(1000, Number(n) || 300)));
  handle('session:save', (state) => { const s = JSON.stringify(state || {}); if (s.length > 2e6) throw new Error('Session too large'); writeSecure(P('session.json'), state); return true; });
  handle('session:load', () => readSecure(P('session.json'), null));
  handle('update:check', () => checkUpdates());
  handle('update:download', () => downloadUpdate());
  // Silent install, then start OLLM again (no setup wizard during updates).
  handle('update:install', () => { if (!updater || !updateReady) throw new Error('No update downloaded'); updater.quitAndInstall(true, true); });
}

// Attachments: text files are read as text, PDF/Office files as extracted text, images as data URLs. Size-limited.
async function readAttachment(file) {
  const st = fs.statSync(file);
  const name = path.basename(file);
  if (/\.(png|jpe?g|gif|webp|bmp)$/i.test(name)) {
    if (st.size > 15 * 1024 * 1024) throw new Error(name + ' is larger than 15 MB');
    const ext = name.split('.').pop().toLowerCase().replace('jpg', 'jpeg');
    return { type: 'image', name, dataUrl: `data:image/${ext};base64,` + fs.readFileSync(file).toString('base64') };
  }
  if (/\.(mp4|webm|mov|mkv|m4v|avi)$/i.test(name)) {
    if (st.size > 400 * 1024 * 1024) throw new Error(name + ' is larger than 400 MB');
    return { type: 'video', name, bytes: new Uint8Array(fs.readFileSync(file)) };
  }
  if (DOC_EXT.test(name)) {
    if (st.size > 50 * 1024 * 1024) throw new Error(name + ' is larger than 50 MB');
    return { type: 'file', name, text: await extractText(fs.readFileSync(file), name) };
  }
  if (st.size > 8 * 1024 * 1024) throw new Error(name + ' is larger than 8 MB');
  const buf = fs.readFileSync(file);
  if (buf.subarray(0, 8000).includes(0)) throw new Error(name + ' is not a text, PDF or Office file');
  return { type: 'file', name, text: buf.toString('utf8') };
}

function indexKb(id) {
  kb.index(id, { embed: assistant.embedder(), codeEmbed: assistant.embedder('code'), onProgress: (done, total) => send('kb:progress', { id, done, total }) })
    .then((r) => { send('kb:progress', { id, done: 1, total: 1, result: r }); log.add('knowledge', `Indexed ${r.files} files, ${r.chunks} chunks (${r.embedded} with embeddings)`); })
    .catch((e) => send('toast', { error: 'Indexing failed: ' + e.message }));
}

function reencryptAll() {
  // Include tab drafts and the title/preview index in the same encryption policy as messages.
  const tabs = readSecure(P('session.json'), null);
  if (tabs) writeSecure(P('session.json'), tabs);
  const index = chats._index();
  writeSecure(chats.indexFile, index);
  for (const c of chats.list()) { try { chats.save(chats.get(c.id)); } catch { /* skip unreadable */ } }
  try { const m = memory._all(); memory._save(m); } catch { /* ignore */ }
  log.add('security', 'Encryption at rest ' + (settings.get('encryptAtRest') ? 'enabled' : 'disabled'));
}

// ---------- updates ----------
// Asks GitHub Releases for a newer version (electron-updater). Nothing is downloaded until the user
// clicks Download in the update dialog; the installer is checked (SHA-512) before it runs.
let updater = null;     // configured electron-updater instance
let updateReady = null; // version downloaded and ready to install
let downloading = null;
function getUpdater() {
  if (updater) return updater;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = false; // never download without asking
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on('download-progress', (p) => send('update:progress', { percent: Math.round(p.percent), transferred: p.transferred, total: p.total, speed: p.bytesPerSecond }));
  return (updater = autoUpdater);
}
async function checkUpdates() {
  const current = app.getVersion();
  if (!app.isPackaged) return { available: false, current, message: 'Updates are checked in the installed app only.' };
  if (settings.get('offline')) return { available: false, current, message: 'Offline mode is on. Turn it off in Settings to check for updates.' };
  const r = await getUpdater().checkForUpdates();
  const latest = r && r.updateInfo && r.updateInfo.version;
  if (!latest || latest === current) return { available: false, current };
  return { available: true, current, version: latest, downloaded: updateReady === latest, date: r.updateInfo.releaseDate || null };
}
async function downloadUpdate() {
  if (!app.isPackaged) throw new Error('Updates work in the installed app only.');
  if (downloading) return downloading;
  downloading = (async () => {
    const u = getUpdater();
    const r = await u.checkForUpdates();
    const version = r && r.updateInfo && r.updateInfo.version;
    if (!version || version === app.getVersion()) throw new Error('OLLM is already up to date.');
    await u.downloadUpdate();
    updateReady = version;
    log.add('update', 'Downloaded OLLM ' + version);
    return { downloaded: true, version };
  })().finally(() => { downloading = null; });
  return downloading;
}

// ---------- window ----------
function createWindow() {
  const state = readJson(P('window.json'), { width: 1280, height: 820 });
  win = new BrowserWindow({
    width: state.width, height: state.height, x: state.x, y: state.y, minWidth: 760, minHeight: 520,
    title: 'OLLM', backgroundColor: nativeTheme.shouldUseDarkColors ? '#111214' : '#ffffff', show: false,
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, '..', 'preload', 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: true, spellcheck: true },
  });
  if (state.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); if (links.isExternalAllowed(url)) shell.openExternal(url); } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (links.isExternalAllowed(url)) shell.openExternal(url); return { action: 'deny' }; });
  // Browser tabs (<webview>): no preload, no Node, own session, sandboxed, http(s) only.
  win.webContents.on('will-attach-webview', (e, prefs, params) => {
    delete prefs.preload; delete prefs.preloadURL;
    Object.assign(prefs, { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, allowRunningInsecureContent: false, partition: 'persist:browser' });
    if (!/^https?:\/\//.test(params.src || '') && params.src !== 'about:blank') e.preventDefault();
  });
  const saveState = () => { if (!win || win.isDestroyed()) return; const b = win.getNormalBounds(); writeJson(P('window.json'), { ...b, maximized: win.isMaximized() }); };
  win.on('close', saveState);
  attachContextMenu(win.webContents, false);
  win.webContents.on('render-process-gone', (_e, d) => { log.add('error', 'Interface crashed (' + d.reason + '), reloading'); if (d.reason !== 'clean-exit') setTimeout(() => win && !win.isDestroyed() && win.reload(), 500); });
}

// Right-click menus for text fields, selections, links and images (with spelling suggestions), in the app
// and in browser tabs. Lists with their own menus (tabs, chats, messages, workflow steps) cancel this one.
function attachContextMenu(wc, browser) {
  wc.on('context-menu', (_e, p) => {
    const h = wc.navigationHistory;
    const t = contextMenuTemplate(p, { browser, canBack: browser && h.canGoBack(), canForward: browser && h.canGoForward() }, {
      spell: (s) => wc.replaceMisspelling(s), addWord: (w) => wc.session.addWordToSpellCheckerDictionary(w),
      openLink: (u) => (browser ? send('ui:openUrl', u) : links.isExternalAllowed(u) && shell.openExternal(u)), copyText: (x) => clipboard.writeText(x),
      copyImage: () => wc.copyImageAt(p.x, p.y), saveImage: (src) => saveImageAs(src).catch((e) => send('toast', { error: 'Could not save the image: ' + e.message })),
      ask: (q) => send('ui:ask', q), search: (q) => send('ui:openUrl', q), read: (q) => send('ui:read', q), back: () => h.goBack(), forward: () => h.goForward(), reload: () => wc.reload(),
    });
    if (t.length) Menu.buildFromTemplate(t).popup({ window: win });
  });
}
async function saveImageAs(src) {
  let buf, ext = 'png';
  const m = /^data:image\/(\w+);base64,(.*)$/s.exec(src);
  if (m) { buf = Buffer.from(m[2], 'base64'); ext = m[1].replace('jpeg', 'jpg'); }
  else if (/^https?:\/\//.test(src)) { const r = await fetch(src); if (!r.ok) throw new Error('HTTP ' + r.status); buf = Buffer.from(await r.arrayBuffer()); ext = (/\.(png|jpe?g|gif|webp|svg)(\?|$)/i.exec(src) || [, 'png'])[1].toLowerCase(); }
  else if (/^file:\/\//.test(src)) { const f = decodeURIComponent(new URL(src).pathname).replace(/^\/([A-Za-z]:)/, '$1'); buf = fs.readFileSync(f); ext = path.extname(f).slice(1) || 'png'; }
  else throw new Error('This image cannot be saved');
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('pictures'), 'image.' + ext), filters: [{ name: 'Image', extensions: [ext] }] });
  if (!r.canceled && r.filePath) { fs.writeFileSync(r.filePath, buf); send('toast', { message: 'Saved ' + path.basename(r.filePath) }); }
}

function hardenSessions() {
  const csp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: data:; connect-src 'self'; font-src 'self' data:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'";
  session.defaultSession.webRequest.onHeadersReceived((d, cb) => {
    if (d.url.startsWith('file://')) return cb({ responseHeaders: { ...d.responseHeaders, 'Content-Security-Policy': [csp] } });
    cb({ responseHeaders: d.responseHeaders });
  });
  // Only the microphone (voice input) may be granted to the app page; browser tabs get nothing by default.
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => cb(perm === 'media' && wc === (win && win.webContents) && (details.mediaTypes || []).every((t) => t === 'audio')));
  const browser = session.fromPartition('persist:browser');
  browser.setPermissionRequestHandler((_wc, perm, cb) => cb(['fullscreen', 'clipboard-sanitized-write'].includes(perm)));
  browser.on('will-download', (_e, item) => { log.add('browser', 'Download: ' + item.getFilename()); });
  // Tracker blocking, HTTPS-only, third-party cookie stripping (from CrbHub).
  protectSession(browser, () => ({ blockTrackers: settings.get('browserBlockTrackers'), httpsOnly: settings.get('browserHttpsOnly'), blockThirdPartyCookies: settings.get('browserBlockThirdPartyCookies') }),
    (id, n, host) => send('browser:blocked', { id, n, host }));
  app.on('web-contents-created', (_e, wc) => {
    if (wc.getType() !== 'webview') return;
    attachContextMenu(wc, true);
    wc.on('dom-ready', () => { if (settings.get('browserHideBanners')) wc.insertCSS(BANNER_CSS, { cssOrigin: 'user' }).catch(() => {}); });
  });
}

app.whenReady().then(async () => {
  // Packaged-build self test (CI): checks that every component loads, prints one line and exits.
  if (process.env.OLLM_SMOKE === '1') {
    const ok = { speech: speech.status().available, pty: terminals.available().ok, ui: fs.existsSync(path.join(__dirname, '..', '..', 'dist', 'app.js')), models: models.catalog().length, engines: engine.status().available.length, keys: keys.available() };
    console.log('OLLM_SMOKE ' + JSON.stringify(ok));
    app.exit(ok.speech && ok.pty && ok.ui && ok.models > 0 && ok.engines > 0 ? 0 : 1);
    return;
  }
  Menu.setApplicationMenu(null);
  require('electron').powerMonitor.on('resume', wipeIdleIncognito); // a PC asleep for over 32 hours wakes up wiped
  // Voice recordings and image inputs are temp files deleted after use; remove any a crash left behind.
  try { for (const f of fs.readdirSync(os.tmpdir())) if (/^ollm-(rec|init|vid)-/.test(f)) fs.rmSync(path.join(os.tmpdir(), f), { force: true, recursive: true }); } catch { /* ignore */ }
  nativeTheme.themeSource = settings.get('theme');
  hardenSessions();
  registerIpc();
  createWindow();
  if (!hw) detectHardware().catch((e) => log.add('error', 'Hardware detection failed: ' + e.message));
  if (system.status().ultra) system.ultraOff().catch(() => {}); // OLLM closed during Ultra focus: unfreeze everything
  if (system.status().focus) system.focusOff().catch(() => {}); // OLLM closed while Focus mode was on: restore every program's priority
  extensions.startEnabled();
  if (settings.get('localApiEnabled')) localApi.start(settings.get('localApiPort')).catch((e) => log.add('error', 'Local API: ' + e.message));
  // End-to-end tests drive the real window (development builds only; never in the installed app).
  if (process.env.OLLM_E2E && !app.isPackaged) win.webContents.once('did-finish-load', () => require(path.resolve(process.env.OLLM_E2E))({ win, app, DATA, models, engine, settings, assistant, wipeIdleIncognito }).then((code) => app.exit(code || 0), (e) => { console.error('E2E FAILED', e); app.exit(1); }));
  if (settings.get('checkUpdatesOnStart') && app.isPackaged && !settings.get('offline')) setTimeout(() => checkUpdates().then((r) => r.available && send('update:available', r)).catch(() => {}), 15000);
});

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
let quitting = false;
app.on('before-quit', (e) => {
  if (quitting) return;
  e.preventDefault();
  quitting = true;
  assistant.stopAll();
  terminals.closeAll();
  extensions.stopAll();
  if (pausegate.isPaused()) { pausegate.resume(); system.suspendChildren(true).catch(() => {}); }
  offlineKb.stop();
  comfy.stop();
  system.focusOff().catch(() => {});
  localApi.stop();
  speech.stopListening();
  Promise.all([engine.stopAll(), system.status().ultra ? system.ultraOff().catch(() => {}) : null]).finally(() => app.quit());
});
app.on('window-all-closed', () => app.quit());

module.exports = { readAttachment };
