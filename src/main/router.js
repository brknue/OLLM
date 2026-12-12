'use strict';
// Automatic model selection. classify() reads the request (no model call, so it costs nothing
// and works offline); pick() chooses among installed models using task tags, request
// complexity, what fits this PC, and locally measured speed and your thumbs up/down.

const { readJson, writeJson } = require('./store');

const RULES = [
  { task: 'vision', test: (t, a) => a.images > 0 },
  { task: 'code', test: (t) => /```|\b(function|class|def|const|let|var|import|return|async|await|public static)\b|[{};]\s*$|\.(js|ts|py|rs|go|java|cs|cpp|c|rb|php|html|css|sql|sh|ps1)\b|\b(bug|stack ?trace|exception|compile|refactor|regex|unit test|api endpoint|typescript|javascript|python|rust|golang|java|c\+\+|c#|react|node\.?js|sql|powershell|bash|dockerfile|git)\b/im.test(t) },
  { task: 'math', test: (t) => /\b(solve|integral|derivative|equation|prove|theorem|matrix|probability|calculate|compute)\b|[0-9]\s*[\^*/+=-]\s*[0-9x(]|∫|√|∑/i.test(t) },
  { task: 'translation', test: (t) => /\b(translate|translation|übersetze|traduire|traducir|in (english|german|french|spanish|italian|turkish|chinese|japanese))\b/i.test(t) },
  { task: 'research', test: (t) => /\b(research|sources?|cite|citations?|latest|news|today|current(ly)?|compare .* (prices|reviews))\b/i.test(t) },
  { task: 'reasoning', test: (t) => /\b(why|plan|strategy|step by step|analy[sz]e|trade-?offs?|pros and cons|decide|evaluate|reason)\b/i.test(t) },
];

function classify(text, attachments = {}) {
  const t = String(text || '');
  const a = { images: attachments.images || 0, files: attachments.files || 0 };
  let task = 'chat';
  for (const r of RULES) if (r.test(t, a)) { task = r.task; break; }
  if (task === 'chat' && t.length > 12000) task = 'long-context';
  const words = t.split(/\s+/).filter(Boolean).length;
  const complex = words > 120 || a.files > 0 || /\b(detailed|in depth|thorough|comprehensive|architecture|design|implement|full)\b/i.test(t) || ['reasoning', 'math', 'code'].includes(task) && words > 25;
  return { task, complexity: complex ? 'complex' : 'simple' };
}

const TIER_RANK = { tiny: 0, small: 1, medium: 2, large: 3 };
// Tasks that a general chat model can stand in for when no specialist is installed.
const FALLBACK = { code: 'chat', math: 'reasoning', reasoning: 'chat', translation: 'chat', research: 'chat', 'long-context': 'chat', vision: null, embedding: null, chat: null };

class Router {
  constructor(statsFile) { this.statsFile = statsFile; this.stats = readJson(statsFile, {}); }

  record(modelId, { tokensPerSecond, feedback } = {}) {
    const s = this.stats[modelId] || { runs: 0, tps: 0, up: 0, down: 0 };
    if (Number.isFinite(tokensPerSecond) && tokensPerSecond > 0) { s.tps = s.runs ? s.tps * 0.8 + tokensPerSecond * 0.2 : tokensPerSecond; s.runs++; }
    if (feedback === 'up') s.up++;
    if (feedback === 'down') s.down++;
    this.stats[modelId] = s;
    writeJson(this.statsFile, this.stats);
  }

  // models: installed local models (missing ones excluded). Returns { model, reason } or null.
  pick({ task, complexity }, models, { fitsGpu = () => true } = {}) {
    const usable = models.filter((m) => !m.missing && !(m.tasks || []).every((t) => t === 'embedding'));
    let want = task, pool = [];
    while (want) {
      pool = usable.filter((m) => (m.tasks || []).includes(want));
      if (pool.length) break;
      want = FALLBACK[want];
    }
    if (!pool.length) pool = task === 'vision' ? [] : usable;
    if (!pool.length) return null;
    const score = (m) => {
      const s = this.stats[m.id] || {};
      const size = TIER_RANK[m.tier] ?? (m.size > 12e9 ? 3 : m.size > 5e9 ? 2 : m.size > 1.5e9 ? 1 : 0);
      // Simple requests favour small fast models; complex ones the biggest that fits the GPU.
      let v = complexity === 'simple' ? 3 - Math.abs(size - 1) : size * 2 + (fitsGpu(m) ? 2 : -3);
      if ((m.tasks || []).includes(task)) v += 3;
      v += Math.min(2, ((s.up || 0) - (s.down || 0)) * 0.25);
      if (s.tps) v += Math.min(1, s.tps / 60);
      return v;
    };
    const best = pool.slice().sort((a, b) => score(b) - score(a))[0];
    const why = want === task ? `${task} task` : `${task} task, no ${task} model installed so a ${want} model stands in`;
    return { model: best, reason: `${best.name}: ${why}, ${complexity} request` };
  }
}

module.exports = { Router, classify };
