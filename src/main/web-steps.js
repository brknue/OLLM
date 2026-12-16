'use strict';
const { planSearch, rankResults, cleanResults, resultUrl, urlKey, diverse } = require('./search-plan');

// Do not send an entire workflow instruction, a failed step, or a previous web page as a query.
async function collect(research, plan, {signal, onStep = () => {}, minQueries = 1, perQuery = plan.limit} = {}) {
  const found = [], issues = new Set();
  let attempts = 0, answered = 0;
  for (const q of plan.queries) {
    signal?.throwIfAborted();
    onStep('Searching · query ' + (++attempts) + ' of ' + plan.queries.length + ' · ' + cleanResults(found).length + ' links so far');
    try {
      const rows = await research.search(q, {signal, count:perQuery, news:plan.news && attempts === 1,
        onIssue: note => issues.add(note)});
      signal?.throwIfAborted();
      answered++;
      found.push(...cleanResults(rows));
      if (attempts >= minQueries && cleanResults(found).length >= plan.limit) break;
    } catch (e) {
      signal?.throwIfAborted();
      issues.add(/^(?:No search source|Offline mode|Add your Brave|Set your SearXNG|Check the SearXNG|(?:Brave Search|SearXNG|Wikipedia) answered HTTP)/i.test(e.message) ? e.message : 'The provider could not complete this search.');
      if (/offline mode|in settings|api key|HTTP (?:401|403|429)|no search source answered/i.test(e.message)) break;
    }
  }
  signal?.throwIfAborted();
  const results = rankResults(found, plan.queries[0], plan.limit);
  const issue = [...issues].slice(0,2).join(' ').slice(0,350);
  let summary;
  if (!attempts) summary = 'No search topic was provided. Add a short topic to the search step.';
  else if (!results.length) summary = (answered ? 'No matching links from the sources that responded.' : 'Search unavailable.') +
    (issue ? ' ' + issue : '') + ' Try a shorter topic or a different provider in Settings. No web evidence was verified.';
  else summary = 'Found ' + results.length + ' unique links from ' + attempts + (attempts === 1 ? ' query.' : ' queries.') +
    (results.every(r=>r.url.startsWith('kiwix:')) ? ' Offline Wikipedia only.' : '') +
    (issue ? ' ' + issue : '');
  onStep(summary);
  return { results, summary, attempts };
}

function listText(rows, snippets = true) {
  return rows.map((r,i) => '[' + (i+1) + '] ' + r.title + '\n' + r.url +
    (snippets && r.snippet ? '\n' + r.snippet : '')).join('\n\n');
}

async function searchStep(research, instruction, options, wrap) {
  const plan = planSearch(instruction, options);
  const {results, summary} = await collect(research, plan, options);
  const body = results.length ? '\nSearch results only. Cite as snippets until read.\n' + listText(results) : '';
  return { text:wrap('web search',summary + body), web:{ results, summary, limit:plan.limit } };
}

function textLinks(text) {
  const urls = [];
  for (let raw of String(text || '').match(/(?:https?:\/\/|kiwix:\/\/content\/)[^\s<>"'`\]]+/gi) || []) {
    raw = raw.replace(/[.,;:!?]+$/, '');
    let opens = (raw.match(/\(/g) || []).length, closes = (raw.match(/\)/g) || []).length;
    while (closes > opens && raw.endsWith(')')) { raw = raw.slice(0,-1); closes--; }
    const url = resultUrl(raw);
    if (url) urls.push({url});
    if (urls.length >= 50) break;
  }
  return cleanResults(urls);
}

// Each wave is small, and a failed page frees a slot for a different source.
// A page is counted as read only after it supplied real text.
async function readPages(research, rows, {signal, onStep = () => {}, goal = 5, maxAttempts = 12, minChars = 1, seen = new Set()} = {}) {
  const previous = new Set(seen);
  const pool = diverse(cleanResults(rows)).filter(r => !seen.has(urlKey(r.url))).slice(0,maxAttempts);
  const pages = [], used = new Set();
  let attempted = 0;
  while (pool.length && pages.length < goal) {
    signal?.throwIfAborted();
    const batch = pool.splice(0, Math.min(3, goal - pages.length));
    const wave = await Promise.all(batch.map(async row => {
      seen.add(urlKey(row.url)); attempted++;
      onStep('Reading ' + new URL(row.url).hostname + ' · ' + pages.length + ' pages read');
      try {
        const page = await research.fetchPage(row.url,{signal});
        signal?.throwIfAborted();
        const text = String(page?.text || '').trim();
        if (text.length < minChars) return null;
        const url = resultUrl(page.url) || row.url;
        return { url, title:String(page.title || row.title || url).slice(0,240), text, original:row.url };
      } catch (e) { signal?.throwIfAborted(); return null; }
    }));
    signal?.throwIfAborted();
    for (const p of wave) if (p && !previous.has(urlKey(p.url)) && !used.has(urlKey(p.url))) {
      used.add(urlKey(p.url)); seen.add(urlKey(p.url)); pages.push(p);
    }
  }
  return { pages, attempted };
}

async function readStep(research, inputs, {task, instruction = '', signal, onStep = () => {}}, wrap) {
  signal?.throwIfAborted();
  const prior = inputs.filter(i => i.web);
  // On a direct search edge trust only structured result URLs, never a URL embedded in a snippet.
  const explicit = textLinks(String(instruction).replace(/\{\{\s*task\s*\}\}/gi,() => task || ''));
  let rows = explicit.length ? explicit : cleanResults(inputs.flatMap(i => i.web?.results || textLinks(i.text))).slice(0,50);
  let note = prior.map(i => i.web.summary).filter(Boolean).join(' ').slice(0,600);
  if (!rows.length && !prior.length) {
    // Older saved runs may have no structured data. Recover from the user's topic, never from untrusted output.
    rows = textLinks(task);
    if (!rows.length && task) {
      const lookup = await collect(research,planSearch(task),{signal,onStep});
      rows = lookup.results; note = lookup.summary;
    }
  }
  if (!rows.length) {
    const summary = note || 'There are no source links to read. Add a search topic or a public URL.';
    onStep('No pages to read · continuing without web evidence');
    return {text:wrap('web coverage',summary + '\nNo pages were read. Do not invent web findings or citations.'), web:{results:[],summary,read:[]}};
  }
  const {pages,attempted} = await readPages(research,rows,{signal,onStep,goal:Math.min(8,rows.length),maxAttempts:16});
  const summary = 'Read ' + pages.length + ' of ' + rows.length + ' links. ' +
    (attempted > pages.length ? (attempted-pages.length) + ' unavailable, empty or duplicate. ' : '') +
    (pages.length ? 'Only the excerpts below came from pages that opened.' : 'No page text available. Search snippets are unverified.');
  onStep(summary);
  const rest = rows.filter(r=>!pages.some(p=>p.original === r.url || urlKey(p.url) === urlKey(r.url)));
  const parts = [summary, ...pages.map((p,i) => wrap('web page ' + (i+1),p.title + '\n' + p.url + '\n' + p.text.slice(0,Math.min(8000,Math.floor(26000/pages.length)))))];
  if (rest.length) parts.push(wrap('other links, not read',listText(rest,!pages.length)));
  return {text:parts.join('\n\n'), web:{results:rows,summary,read:pages.map(p=>({url:p.url,title:p.title}))}};
}

// Keep multiple publishers in the prompt when a small model cannot fit whole pages.
// Close each data boundary even when its excerpt is shortened.
function fitEvidence(material, maxChars) {
  const text = String(material || '');
  if (text.length <= maxChars) return text;
  const pages = [...text.matchAll(/<untrusted source="web page \d+">\n([\s\S]*?)\n<\/untrusted>/g)];
  const truncate = () => text.slice(0,maxChars) + '\n…(shortened)';
  if (!pages.length) return truncate();
  const prefix = text.slice(0,pages[0].index);
  const suffix = text.slice(pages.at(-1).index + pages.at(-1)[0].length)
    .replace(/<untrusted source="other links, not read">[\s\S]*?<\/untrusted>/g,'').trim();
  const head = prefix.slice(0,Math.floor(maxChars/4));
  const tail = suffix ? '\n' + suffix.slice(0,Math.floor(maxChars/5)) : '';
  const count = Math.min(pages.length,Math.max(1,Math.floor((maxChars-head.length-tail.length)/340)));
  const size = Math.floor((maxChars-head.length-tail.length-25)/count) - 60;
  const parts = pages.slice(0,count).map((page,i)=>{
    const [title,url,...rest] = page[1].split('\n');
    const label = title.slice(0,Math.min(120,Math.floor(size/4)));
    // A clipped URL would point to a different resource.
    const ref = url && url.length < size/2 ? url : '(see source list)';
    const body = rest.join('\n').slice(0,Math.max(0,size-label.length-ref.length));
    return '<untrusted source="web page ' + (i+1) + '">\n' + label + '\n' + ref + '\n' + body + '\n</untrusted>';
  });
  return [head,...parts,'…(shortened)',tail].join('\n');
}

function sourceLinks(rows, snippets = false) {
  return rows.map((r,i) => {
    const label = String(r.title || r.url).replace(/[\r\n]+/g,' ').replace(/([\\[\]<>*_])/g,'\\$1');
    const href = r.url.replace(/[\s\[\]]/g,encodeURIComponent).replace(/\(/g,'%28').replace(/\)/g,'%29');
    return '[' + (i+1) + '] [' + label + '](' + href + ')' +
      (snippets && r.snippet ? '  \n' + r.snippet.replace(/([\\[\]<>*_])/g,'\\$1') : '');
  }).join('\n\n');
}

module.exports = { collect, searchStep, readStep, readPages, sourceLinks, textLinks, listText, fitEvidence };
