'use strict';
// Settings with defaults and validation. Unknown keys from the UI are ignored; each known key
// has a validator, so a compromised renderer can't write arbitrary values.

const { readJson, writeJson } = require('./store');
const { PRESETS, validBase } = require('./providers');

const DEFAULTS = {
  firstRunDone: false,
  theme: 'system',
  profile: 'balanced',
  custom: {},
  backend: null,
  offline: false,
  allowAutoCloud: false,
  memoryEnabled: true,
  brainEnabled: true,
  brainLearnChats: true,
  encryptAtRest: false,
  permissionMode: 'ask',
  customPermissions: {},
  fullAccessConfirmed: false,
  searchProvider: 'duckduckgo',
  searxngUrl: '',
  spendLimit: 0,
  defaultModel: 'auto',
  providers: {},
  workspaces: [],
  maxAgentSteps: 25,
  temperature: 0.7,
  launchAtStartup: false,
  checkUpdatesOnStart: true,
  shortcuts: {},
  personas: [],
  prompts: [],
  localApiEnabled: false,
  wakeWordEnabled: false,
  browserBlockTrackers: true,
  browserHttpsOnly: true,
  browserBlockThirdPartyCookies: true,
  browserHideBanners: true,
  wakePhrase: 'hey computer',
  ttsVoice: 0,
  ttsSpeed: 1,
  localApiPort: 11535,
};

const oneOf = (...v) => (x) => v.includes(x);
const bool = (x) => typeof x === 'boolean';
const VALID = {
  wakeWordEnabled: bool, browserBlockTrackers: bool, browserHttpsOnly: bool, browserBlockThirdPartyCookies: bool, browserHideBanners: bool, wakePhrase: (x) => typeof x === 'string' && /^[A-Za-z' ]{2,60}$/.test(x),
  ttsVoice: (x) => Number.isInteger(x) && x >= 0 && x <= 102, ttsSpeed: (x) => typeof x === 'number' && x >= 0.5 && x <= 2,
  localApiEnabled: bool, localApiPort: (x) => Number.isInteger(x) && x >= 1024 && x <= 65535,
  firstRunDone: bool, offline: bool, allowAutoCloud: bool, memoryEnabled: bool, brainEnabled: bool, brainLearnChats: bool, encryptAtRest: bool, launchAtStartup: bool, checkUpdatesOnStart: bool, fullAccessConfirmed: bool,
  theme: oneOf('system', 'dark', 'light'),
  profile: oneOf('performance', 'balanced', 'quality', 'low', 'battery', 'custom'),
  custom: (x) => x && typeof x === 'object' && !Array.isArray(x),
  backend: (x) => x === null || oneOf('cpu', 'vulkan', 'cuda13', 'cuda12', 'metal')(x),
  permissionMode: oneOf('read', 'ask', 'workspace', 'full', 'custom'),
  customPermissions: (x) => x && typeof x === 'object' && Object.values(x).every((v) => oneOf('allow', 'ask', 'deny')(v)),
  searchProvider: oneOf('duckduckgo', 'wikipedia', 'searxng', 'brave'),
  searxngUrl: (x) => x === '' || (typeof x === 'string' && /^https?:\/\/[^\s]+$/.test(x) && x.length < 300),
  spendLimit: (x) => typeof x === 'number' && x >= 0 && x < 100000,
  defaultModel: (x) => typeof x === 'string' && x.length < 200,
  providers: (x) => x && typeof x === 'object' && Object.entries(x).every(([k, v]) => PRESETS[k.split(':')[0]] && v && typeof v === 'object'
    && (v.base === undefined || v.base === '' || validBase(v.base, true)) && (v.models === undefined || (Array.isArray(v.models) && v.models.every((m) => typeof m === 'string' && m.length < 200)))),
  workspaces: (x) => Array.isArray(x) && x.every((p) => typeof p === 'string'),
  maxAgentSteps: (x) => Number.isInteger(x) && x >= 1 && x <= 200,
  temperature: (x) => typeof x === 'number' && x >= 0 && x <= 2,
  shortcuts: (x) => x && typeof x === 'object' && Object.values(x).every((v) => typeof v === 'string' && v.length < 40),
  personas: (x) => Array.isArray(x) && x.length <= 100 && x.every((p) => p && typeof p.name === 'string' && typeof p.prompt === 'string' && p.prompt.length < 20000),
  prompts: (x) => Array.isArray(x) && x.length <= 500 && x.every((p) => p && typeof p.title === 'string' && typeof p.text === 'string' && p.text.length < 20000),
};

class Settings {
  constructor(file) { this.file = file; this.data = { ...DEFAULTS, ...readJson(file, {}) }; }
  get(k) { return k ? this.data[k] : { ...this.data }; }
  set(patch) {
    const bad = [];
    for (const [k, v] of Object.entries(patch || {})) {
      if (!VALID[k]) continue;
      if (!VALID[k](v)) { bad.push(k); continue; }
      this.data[k] = v;
    }
    writeJson(this.file, this.data);
    if (bad.length) throw new Error('Invalid value for: ' + bad.join(', '));
    return this.get();
  }
}

module.exports = { Settings, DEFAULTS };
