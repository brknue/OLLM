// Pure local helpers shared by Electron and Android. Only consider the visible thread.
const stop = new Set(('the and for what that this with where when which could from have please about last you your can was did our ' +
  'der die das den dem und wie ist war von auf mit bitte eine einen unser ' +
  'bir bana için nedir nasıl bizim neydi').split(' '));
function terms(text) {
  return new Set((String(text).normalize('NFKC').toLowerCase().replace(/i\u0307/g, 'i')
    .match(/[\p{L}\p{N}_-]{3,}/gu) || []).filter(w => !stop.has(w)));
}

// Reserve space for the newest exchange and retrieve relevant older pairs from this branch.
// Never inject old text as system instructions or include an assistant without its user.
export function selectTurns(turns, room, size, text) {
  if (!turns.length) return [];
  const last = turns.length - 1;
  const chosen = new Set([last]);
  room -= size(turns[last]);
  if (room <= 0) return [last];
  const query = terms(text(turns[last][0]));
  const candidates = [];
  for (let i = last - 1; i >= 0; i--) {
    const turn = turns[i];
    if (turn.length < 2) continue;
    const cost = size(turn);
    if (cost > room) continue;
    let score = 0;
    for (const [j, m] of turn.entries()) {
      if (m.role === 'tool' || !query.size) continue;
      const body = text(m);
      const words = terms(body.length > 6000 ? body.slice(0, 3000) + ' ' + body.slice(-3000) : body);
      for (const q of query) if (words.has(q)) score += (j ? 1 : 2) * (/\d/.test(q) ? 2 : 1);
    }
    candidates.push({ i, cost, score });
  }
  const take = row => { if (row && row.cost <= room && !chosen.has(row.i)) { chosen.add(row.i); room -= row.cost; } };
  if (candidates[0]?.i === last - 1) take(candidates[0]);
  // One highly relevant distant exchange can rescue a name, figure or constraint.
  let best;
  for (const row of candidates) {
    if (row.cost <= room && !chosen.has(row.i) && row.score > (best?.score || 0)) best = row;
  }
  take(best);
  for (const row of candidates) take(row);
  return [...chosen].sort((a,b) => a - b);
}

export const answerGuide = 'Follow the requested language and format. Otherwise reply in the language of the latest question. Use earlier facts for follow-ups. A later correction supersedes the earlier value. If a necessary detail is missing, say what is missing.';

// Verify simple arithmetic locally, as an extra fact for the model. Do not execute user input.
// Exact rational arithmetic, precedence, bounded length and no implicit unit or locale conversions.
export function arithmeticHint(input) {
  const exact = arithmeticValue(input);
  return exact ? '\nVerified arithmetic result for this expression: ' + exact + '.' : '';
}

export function arithmeticValue(input) {
  if (typeof input !== 'string' || input.length > 180) return '';
  const src = input.trim().replace(/^(?:what is|calculate|compute|wie viel ist|wieviel ist|berechne|hesapla)\s+/iu,'')
    .replace(/[?=]\s*$/,'').replace(/×/g,'*').replace(/÷/g,'/').replace(/−/g,'-');
  if (!/^[\d\s()+*/.-]+$/.test(src) || !/\d\s*[+*/-]|\)\s*[+*/-]/.test(src) || /\d\s+\d/.test(src)) return '';
  if (/^\d{4}-\d\d?-\d\d?$|^\d\d?\/\d\d?\/\d{4}$/.test(src)) return '';
  const tokens = src.match(/\d+(?:\.\d+)?|[^\s]/g) || [];
  let i = 0;
  function atom() {
    const v = tokens[i++];
    if (v === '-' || v === '+') { const [n,d] = atom(); return [v === '-' ? -n : n, d]; }
    if (v === '(') { const result = sum(); if (tokens[i++] !== ')') throw Error(); return result; }
    if (!/^\d+(\.\d+)?$/.test(v)) throw Error();
    return [BigInt(v.replace('.','')), 10n ** BigInt(v.split('.')[1]?.length || 0)];
  }
  function product() {
    let [a,b] = atom();
    while (tokens[i] === '*' || tokens[i] === '/') {
      const div = tokens[i++] === '/';
      const [n,d] = atom();
      if (div && n === 0n) throw Error();
      a *= div ? d : n; b *= div ? n : d;
    }
    return [a,b];
  }
  function sum() {
    let [a,b] = product();
    while (tokens[i] === '+' || tokens[i] === '-') {
      const sign = tokens[i++] === '+' ? 1n : -1n;
      const [n,d] = product();
      a = a*d + sign*n*b; b *= d;
    }
    return [a,b];
  }
  try {
    let [n,d] = sum();
    if (i !== tokens.length || !d) return '';
    if (d < 0n) { n = -n; d = -d; }
    let a = n < 0n ? -n : n, b = d;
    while (b) [a,b] = [b,a%b];
    n /= a; d /= a;
    let exact = n + '/' + d;
    for (let k=0, factor=1n; k<=15; k++,factor*=10n) {
      if (factor%d) continue;
      const digits = ((n<0n?-n:n)*factor/d).toString().padStart(k+1,'0');
      exact = (n<0n?'-':'') + (k ? digits.slice(0,-k)+'.'+digits.slice(-k) : digits);
      break;
    }
    return exact;
  } catch { return ''; }
}
