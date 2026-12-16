'use strict';
// A search node can contain an old planner's entire instruction. Only send short topic queries.
// No model is needed for workflows, and retries never use the previous step's error as a query.
const space = value => String(value ?? '').replace(/\s+/g,' ').trim();
const unique = items => [...new Map(items.filter(Boolean).map(s => [s.toLowerCase(),s])).values()];
const quoted = /(?:^|[\s(:,/])["“‘']([^"”’'\n]{2,100})["”’'](?=$|[\s.,!?;:/)])/gu;
const wide = /\b(?:broad|comprehensive|in[- ]depth|extensive|across the web|multiple sources|umfassend\w*|ausführlich\w*|kapsamlı|detaylı)\b/iu;
const news = /\b(?:news|headlines|current events|nachrichten|presse|haberler|haber)\b/iu;
const start = /^(?:please\s+)?(?:use (?:the )?(?:web|internet) to\s+)?(?:(?:execute|perform|conduct|run|do|carry out|make)\s+)?(?:(?:a|an|the|broad|multiple|comprehensive|extensive|relevant|targeted|detailed|in-depth|online|public|web|internet)\s+)*(?:search(?:es)?|find|look up|collect|gather|research|investigate|recherchiere|suche|finde)\b(?:\s+(?:the web|the internet|online|im internet|im web|for|on|about|into|nach|zum thema|über|all|relevant|credible|reliable|public|web|sources?|articles?|links?|results?|information|evidence|details|data|urls?|top \d+|keywords?:))*(?:\s*[:–-])?\s*/iu;
const tail = /(?:[.;!?]\s+|,\s*|\s+(?:and|then|und)\s+)(?:(?:then|and|please|und|dann)\s+)?(?:extract|collect|gather|summari[sz]e|provide|return|include|exclude|prioriti[sz]e|focus(?:ing)? on|write|give me|list|rank|output|report|cite|verify|use only|find (?:the |up to )?\d+|lies|erstelle|fasse|gib|liste|extrahiere|özetle)\b.*/iu;
const directives = /^(?:(?:read|open|fetch|summari[sz]e|analy[sz]e|extract|collect|return|list|review|verify|check|visit|browse|use)\b.*(?:links?|results?|pages?|urls?|sources?|previous step|search step|steps? above|websites?)|(?:the )?(?:task|topic|subject|query|user request|user['’]s (?:request|question|topic|prompt)|web|web search|research|search|search results?))[\s.!:?]*$/iu;

function requestedCount(text, fallback = 8) {
  const match = /(?:\b(?:top|first|up to|at least|maximum of|max|best|find|list|collect|extract|bis zu|erste[n]?|en fazla)\s+)?\b(\d{1,3})\s+(?:(?:relevant|unique|distinct|different|public|reliable|credible|web|search|news|best|beste[n]?|verschiedene[n]?|farklı)\s+){0,4}(?:urls?|links?|sources?|results?|articles?|websites?|pages?|quellen|ergebnisse|treffer|kaynak|sonuç)(?![\p{L}\d])/iu.exec(text);
  if (!match && fallback === 0) return 0;
  return Math.max(1, Math.min(50, Math.trunc(Number(match?.[1] || fallback) || 8)));
}
function topicOf(raw) {
  const text = space(raw).replace(/^(?:[-*•]\s+|\d{1,2}[.)]\s+|(?:query|search query|suchanfrage)\s*:\s*)/iu,'');
  if (!text || directives.test(text) || /^(\(?no web results|no link to read|web search was not possible|search (?:failed|unavailable)|none[.!]?|<untrusted|error fixer note|here are .*queries)/i.test(text)) return '';
  const trimmed = text.replace(tail, '').replace(start, '')
    .replace(/^(?:(?:the |up to |top )*\d+\s+(?:(?:relevant|different|reliable|unique|web)\s+)*(?:urls?|links?|sources?|results?|pages?|articles?)\s+(?:on|for|about)\s+)/i,'')
    .replace(/\s+(?:hakkında\s+)?(?:internette |webde )?(?:araştır|ara|kaynak bul)[.!?]*$/iu,'')
    .replace(/(?:[,;]\s*(?:including|using|with|related|additional|location|other|and|plus)\b.*(?:keywords?|filters?|terms?|hash)\b.*)$/iu,'')
    .replace(/[\s,;?!]+$/,'').replace(/\.$/,'').trim();
  if (!trimmed || directives.test(trimmed) ||
      /^(?:(?:up to |top )?\d+\s+)?(?:(?:relevant|credible|different|reliable|unique|web|search|public|news)\s+)*(?:urls?|links?|sources?|results?|pages?|articles?)(?:\s+(?:for|on|about) (?:the )?(?:task|topic|subject))?$/i.test(trimmed)) return '';
  return trimmed.split(/\s+/).slice(0,22).join(' ').slice(0,220).trim();
}

function planSearch(instructions, { task = '', count } = {}) {
  const raw = String(instructions || task || '').split(/\n\s*Error fixer note\b/i,1)[0].replace(/\{\{\s*task\s*\}\}/gi, () => task).slice(0,4000);
  const limit = requestedCount(raw, count ?? requestedCount(task,wide.test(raw) ? 20 : 8));
  let main = topicOf(raw);
  const terms = [...raw.matchAll(quoted)].map(m => space(m[1])).filter(t => !directives.test(t));
  const isInstruction = start.test(space(raw)) || tail.test(space(raw)) || /\bkeywords?\b/i.test(raw);
  const operators = /(?:^|\s)(?:\w+:|-\S)|\bOR\b/.test(main);
  if (!operators && terms.length && isInstruction && (terms.length > 1 || !main || main.startsWith("'") || main.startsWith('“'))) main = terms[0];
  if (!main && task && task !== raw) main = topicOf(task);
  if (!main) return { queries:[], limit, news:false };
  const exact = main.replace(/^["'“‘]([^"”’']+)["'”’]$/u,'$1');
  const useNews = news.test(raw || task);
  const queries = [main];
  // Retain explicit operators (site:, filetype:, exclusions, quoted phrases) on literal searches.
  const constrained = operators || main.includes('"');
  if (!operators && (!constrained || isInstruction)) {
    if (exact !== main) queries.push(exact);
    if (isInstruction && terms.length > 1) {
      for (const t of terms.slice(1,4)) if (!exact.toLowerCase().includes(t.toLowerCase())) queries.push(exact + ' ' + t);
    }
    const compact = exact.replace(/^(?:what (?:is|are)|how (?:does|do)|tell me about|information about|was ist|was sind|wie funktioniert)\s+/iu,'')
      .replace(/\b(?:please|could|would|should|about|from|with|what|that|this|into|their|the|and|can|you|for|which|your|some|find|search|show|give|information|latest|sources|der|die|das|und|für|über|bitte|von|wie|hakkında|için|bir)\b/giu, ' ');
    const short = space(compact).split(' ').slice(0,7).join(' ');
    if (short.length >= 3 && short !== exact) queries.push(short);
    if (useNews && !news.test(exact)) queries.push(exact + ' news');
    if ((wide.test(raw) || limit > 12) && !constrained && exact.split(' ').length <= 6 && exact.includes(' ')) queries.push('"' + exact + '"');
  }
  return { queries:unique(queries).slice(0,5), limit, news:useNews };
}

function resultUrl(value) {
  const raw = String(value || '').trim();
  if (!raw || raw.length > 2048 || /[\u0000-\u001f<>"\\]/.test(raw)) return '';
  if (/^kiwix:\/\/content\/[^\s]+$/i.test(raw)) return raw;
  try {
    const u = new URL(raw);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) return '';
    return u.href;
  } catch { return ''; }
}
function urlKey(raw) {
  if (raw.startsWith('kiwix:')) return raw;
  const u = new URL(raw);
  u.hash = '';
  for (const key of [...u.searchParams.keys()]) if (/^(?:utm_.+|fbclid|gclid|msclkid|mc_cid|mc_eid)$/i.test(key)) u.searchParams.delete(key);
  u.searchParams.sort();
  return u.host.replace(/^www\./,'') + u.pathname.replace(/\/$/,'') + u.search;
}
function cleanResults(items) {
  const list = [], seen = new Set();
  if (!Array.isArray(items)) return list;
  for (const item of items) {
    const url = resultUrl(item?.url);
    if (!url || seen.has(urlKey(url))) continue;
    seen.add(urlKey(url));
    list.push({url, title:space(item.title || url).slice(0,240), snippet:space(item.snippet).slice(0,420)});
  }
  return list;
}
// Spread the first reading pass across publishers. Keep other pages as fallbacks.
function diverse(items) {
  const hosts = new Set(), first = [], rest = [];
  for (const r of items) {
    const host = new URL(r.url).hostname.replace(/^www\./,'');
    (hosts.has(host) ? rest : first).push(r);
    hosts.add(host);
  }
  return [...first,...rest];
}

function rankResults(items, topic, count) {
  const terms = [...new Set(space(topic).toLowerCase().match(/[\p{L}\d]{3,}/gu) || [])].slice(0,12);
  const ranked = cleanResults(items).map((r,i) => {
    const title = r.title.toLowerCase(), body = r.snippet.toLowerCase();
    const score = terms.reduce((n,t) => n + (title.includes(t) ? 2 : body.includes(t) ? 1 : 0), 0);
    return {r,score:score + 1/(i+1)};
  }).sort((a,b) => b.score - a.score).map(x => x.r);
  return diverse(ranked).slice(0,count);
}

module.exports = { planSearch, topicOf, requestedCount, resultUrl, urlKey, cleanResults, diverse, rankResults };
