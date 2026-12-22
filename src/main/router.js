'use strict';
// Automatic model selection. classify() reads the request (no model call, so it costs nothing
// and works offline); pick() chooses among installed models using task tags, request
// complexity, what fits this PC, and locally measured speed and your thumbs up/down.

const { readJson, writeJson } = require('./store');

// Word boundaries in JS miss letters such as Ü and ç. Match complete words in all three languages.
const word = pattern => new RegExp('(?:^|[^\\p{L}\\p{N}_])(?:' + pattern + ')(?![\\p{L}\\p{N}_])', 'iu');
const translate = word('translate|translation|übersetz(?:e|en|ung)?|çevir(?:i|ir misin|in|ebilir misin)?|tercüme|traduire|traducir');
const readText = word('text (?:auslesen|erkennen|extrahieren)|lies den text|metni (?:oku|çıkar)|yazıyı oku');
const language = word('in (?:english|german|french|spanish|italian|turkish|chinese|japanese)|auf (?:deutsch|englisch|türkisch)|türkçesi|almancası|ingilizcesi');
const math = word('berechne[n]?|rechne|gleichung(?:en)?|wahrscheinlichkeit|ableitung|mathematik|hesapla|denklem(?:i|leri)?|türev|olasılık|matematik');
const coding = word('fehler beheben|programmiere[n]?|quellcode|hata ayıkla(?:ma)?|kod yaz|kodu düzelt|debug(?:ging)?|write code');
const research = word('heute|aktuell(?:e|en|er|es)?|neueste[n]?|quellen?|recherchiere|bugün|güncel|kaynaklar?|araştır|son haberler');
const reason = word('warum|wieso|analysiere[n]?|schritt für schritt|vor- und nachteile|neden|niçin|adım adım|analiz et');
const followUp = /^(?:and |what about|why\??$|explain (?:that|it)|try again|continue|more details|shorter|make it|fix (?:it|that)|weiter|nochmal|kürzer|und |mach (?:das|es)|devam|peki |tekrar|daha kısa|bunu )/iu;
const RULES = [
  { task: 'ocr', test: (t,a) => a.images > 0 && readText.test(t) },
  { task: 'ocr', test: (t, a) => a.images > 0 && /\b(ocr|extract (the |all )?text|read (the |this )?(text|document|receipt|invoice|scan|page)|transcribe (this|the) (image|document|scan|page)|digiti[sz]e|text from (this|the) (image|picture|scan))\b/i.test(t) },
  { task: 'vision', test: (t, a) => a.images > 0 },
  { task: 'translation', test: (t) => translate.test(t) },
  { task: 'sql', test: (t) => /\b(text[- ]to[- ]sql|write (a |an |the )?(sql|query)|sql (query|statement)|(postgres|mysql|sqlite|sql server|bigquery|snowflake) query|select\s+[\w*,\s]+\s+from\s+\w+|query (the|my|this) (database|table|db))\b/i.test(t) },
  { task: 'cad', test: (t) => /\b(cad|cadquery|build123d|openscad|3d[- ]print(ed|able)?|stl file|step file|parametric (part|model|design)|mechanical (part|design)|(design|model) (a|an) (bracket|gear|enclosure|mount|hinge|flange))\b/i.test(t) },
  { task: 'code', test: (t) => /```|\b(function\s+\w+\s*\(|def\s+\w+\s*\(|class\s+\w+\s*[:{(]|(?:let|var|const)\s+[\w$]+\s*(?:=|:)|import\s+[\w.*{}, ]+\s+from\s+|public static)|[{}]\s*$|\.(js|ts|py|rs|go|java|cs|cpp|c|rb|php|html|css|sql|sh|ps1)\b|\b(bug|stack ?trace|exception|compile|refactor|regex|unit test|api endpoint|typescript|javascript|python|rust|golang|java|c\+\+|c#|react|node\.?js|sql|powershell|bash|dockerfile|git)\b/im.test(t) || coding.test(t) },
  { task: 'math', test: (t) => /\b(solve|integral|derivative|equation|prove|theorem|matrix|probability|calculate|compute)\b|[0-9]\s*[\^*/+=-]\s*[0-9x(]|∫|√|∑|\d\s*[×÷−]\s*\d/i.test(t) || math.test(t) },
  { task: 'translation', test: (t) => language.test(t) },
  { task: 'research', test: (t) => /\b(research|sources?|cite|citations?|latest|news|today|current(ly)?|compare .* (prices|reviews))\b/i.test(t) || research.test(t) },
  { task: 'reasoning', test: (t) => /\b(why|plan|strategy|step by step|analy[sz]e|trade-?offs?|pros and cons|decide|evaluate|reason)\b/i.test(t) || reason.test(t) },
];

function classify(text, attachments = {}) {
  const t = String(text || '').normalize('NFKC').toLowerCase().replace(/i\u0307/g, 'i').trim();
  const a = { images: attachments.images || 0, files: attachments.files || 0 };
  let task = 'chat';
  for (const r of RULES) if (r.test(t, a)) { task = r.task; break; }
  if (task === 'chat' && t.length > 12000) task = 'long-context';
  if (task === 'chat' && t.length <= 120 && attachments.previousText && followUp.test(t)) {
    task = classify(attachments.previousText).task;
  }
  const words = t.split(/\s+/).filter(Boolean).length;
  const complex = words > 120 || a.files > 0 || /\b(detailed|in depth|thorough|comprehensive|architecture|design|implement|full)\b/i.test(t) || ['reasoning', 'math', 'code'].includes(task) && words > 25;
  return { task, complexity: complex ? 'complex' : 'simple' };
}

// Models that only serve other features (embeddings, reranking, next-edit completion), never chat.
const SPECIAL = new Set(['embedding', 'code-embedding', 'rerank', 'next-edit']);
const specialOnly = (m) => (m.tasks || []).length > 0 && m.tasks.every((t) => SPECIAL.has(t));

const TIER_RANK = { tiny: 0, small: 1, medium: 2, large: 3 };
// Tasks that a general chat model can stand in for when no specialist is installed.
const FALLBACK = { ocr: 'vision', sql: 'code', cad: 'code', code: 'chat', math: 'reasoning', reasoning: 'chat', translation: 'chat', researcher: 'chat', 'long-context': 'chat', vision: null, embedding: null, chat: null };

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
    const usable = models.filter((m) => !m.missing && !specialOnly(m));
    const tag = task === 'research' ? 'researcher' : task; // research requests go to models tagged researcher
    let want = tag, pool = [];
    while (want) {
      pool = usable.filter((m) => (m.tasks || []).includes(want));
      if (pool.length) break;
      want = FALLBACK[want];
    }
    if (!pool.length) pool = ['vision', 'ocr'].includes(task) ? [] : usable;
    if (!pool.length) return null;
    const score = (m) => {
      const s = this.stats[m.id] || {};
      const size = TIER_RANK[m.tier] ?? (m.size > 12e9 ? 3 : m.size > 5e9 ? 2 : m.size > 1.5e9 ? 1 : 0);
      // Simple requests favour small fast models; complex ones the biggest that fits the GPU.
      let v = complexity === 'simple' ? 3 - Math.abs(size - 1) : size * 2 + (fitsGpu(m) ? 2 : -3);
      if ((m.tasks || []).includes(tag)) v += 3;
      v += Math.min(2, ((s.up || 0) - (s.down || 0)) * 0.25);
      if (s.tps) v += Math.min(1, s.tps / 60);
      return v;
    };
    const best = pool.slice().sort((a, b) => score(b) - score(a))[0];
    const why = want === tag ? `${task} task` : `${task} task, no ${task} model installed so a ${want} model stands in`;
    return { model: best, reason: `${best.name}: ${why}, ${complexity} request` };
  }
}

module.exports = { Router, classify, specialOnly };
