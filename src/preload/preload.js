'use strict';
// The only bridge between the UI and the main process: named functions, never raw ipcRenderer.
const { contextBridge, ipcRenderer } = require('electron');

const call = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
const EVENTS = new Set(['downloads:update', 'engine:status', 'chat:event', 'chat:incognitoWiped', 'ui:ask', 'ui:openUrl', 'ui:read', 'agent:confirm', 'log:entry', 'terminal:data', 'terminal:exit', 'models:changed', 'kb:progress', 'media:progress', 'toast', 'update:available', 'update:progress', 'speech:event', 'auto:event', 'browser:blocked', 'flows:event', 'brain:changed', 'system:changed']);

const channels = [
  'app:info', 'link:open', 'app:reveal', 'hw:get', 'hw:detect', 'settings:get', 'settings:set',
  'engine:status', 'engine:install', 'engine:remove', 'engine:stop',
  'models:catalog', 'models:installed', 'models:install', 'models:remove', 'models:import', 'models:addDiscovered', 'models:verify', 'models:discover', 'models:benchmark', 'models:stats', 'models:feedback', 'models:starter',
  'downloads:list', 'downloads:pause', 'downloads:resume', 'downloads:cancel', 'downloads:clear',
  'chat:list', 'chat:get', 'chat:delete', 'chat:fork', 'chat:update', 'chat:search', 'chat:export', 'chat:switch', 'chat:siblings', 'chat:send', 'chat:stop', 'chat:stopAll', 'chat:compare', 'chat:forgetPrivate',
  'agent:confirm-reply', 'agent:undo',
  'memory:list', 'memory:add', 'memory:update', 'memory:remove', 'memory:clear', 'memory:export', 'memory:import',
  'kb:list', 'kb:create', 'kb:obsidian', 'kb:week', 'kb:index', 'kb:remove',
  'providers:presets', 'providers:keys', 'providers:setKey', 'providers:removeKey', 'providers:test', 'providers:models', 'usage:report', 'usage:setPrice',
  'research:search',
  'terminal:available', 'terminal:open', 'terminal:write', 'terminal:resize', 'terminal:close',
  'ws:roots', 'ws:add', 'ws:remove', 'ws:list', 'ws:read', 'ws:write', 'ws:create', 'ws:gitStatus', 'ws:gitDiff', 'ws:gitLog', 'ws:gitCommit', 'ws:openExternal',
  'media:status', 'media:installStt', 'media:transcribe', 'media:installImage', 'media:generate', 'media:stop', 'media:bundles', 'media:installBundle', 'media:video', 'media:music', 'media:model3d', 'media:open',
  'screen:sources', 'screen:capture', 'files:pick', 'files:extract',
  'ext:mcpList', 'ext:mcpAdd', 'ext:mcpRemove', 'ext:mcpSet', 'ext:mcpStart', 'ext:mcpStop', 'ext:skills', 'ext:skillSet', 'ext:skillRemove', 'ext:skillInstall',
  'speech:status', 'speech:install', 'speech:speak', 'speech:start', 'speech:stop', 'speech:audio', 'speech:busy', 'speech:sleep', 'speech:denoiseFile',
  'localapi:status', 'localapi:set', 'localapi:regenerate',
  'auto:workflows', 'auto:templates', 'auto:saveWorkflow', 'auto:removeWorkflow', 'auto:runWorkflow', 'auto:stop', 'auto:tasks', 'auto:saveTask', 'auto:removeTask', 'auto:runTask',
  'tune:status', 'tune:installFinetune', 'tune:stop', 'models:quantize', 'models:finetune', 'models:addAdapter', 'models:setAdapter', 'models:removeAdapter',
  'privacy:panic', 'privacy:ultraPanic', 'privacy:reset', 'ui:zoom', 'ui:fullscreen', 'system:status', 'system:focus', 'system:ultra', 'system:optimize', 'system:undoOptimize', 'pause:short', 'pause:long', 'pause:continue', 'pause:discard', 'okb:status', 'okb:install', 'okb:remove', 'okb:search', 'tools:status', 'tools:install', 'tools:stop', 'tools:run', 'tools:reveal', 'int:status', 'int:installPython', 'int:open', 'int:site', 'code:nextEdit', 'comfy:status', 'comfy:install', 'comfy:installFeature', 'comfy:run', 'pym:status', 'pym:install', 'pym:run',
  'log:recent', 'session:save', 'session:load', 'update:check', 'update:download', 'update:install',
  'flows:list', 'flows:get', 'flows:create', 'flows:save', 'flows:remove', 'flows:open', 'flows:setOpen', 'flows:check', 'flows:plan', 'flows:run', 'flows:stop', 'flows:speeds', 'flows:access', 'flows:setAccess', 'skills:library', 'skills:installLibrary', 'brain:graph', 'brain:node', 'brain:remove', 'brain:clear', 'brain:note', 'brain:recall',
];

const api = {};
for (const ch of channels) api[ch] = call(ch);
api.on = (ch, fn) => {
  if (!EVENTS.has(ch)) throw new Error('Unknown event ' + ch);
  const h = (_e, payload) => fn(payload);
  ipcRenderer.on(ch, h);
  return () => ipcRenderer.removeListener(ch, h);
};

contextBridge.exposeInMainWorld('ollm', api);
