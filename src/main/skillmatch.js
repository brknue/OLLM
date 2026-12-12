'use strict';
// Picks the skills that fit a piece of text (an agent's role and job, or a chat request) by
// word overlap with each skill's name and description. No model call, so it is instant and works
// offline. Used to give workflow agents expert guidance and to keep agent prompts short.

const STOP = new Set('the and for with that this from into your you are can will use when need any all its their them then than have has not but what which who how why also only each every over under about after before more most such very just like make made using used'.split(' '));
const SYN = {
  tester: ['qa', 'test', 'testing', 'automator'], test: ['qa', 'tester', 'automator'], tests: ['test', 'qa'], qa: ['test', 'tester'],
  coder: ['developer', 'programming', 'code'], programmer: ['developer', 'code'], implementer: ['developer'], implementation: ['developer'], engineer: ['developer', 'engineer'],
  debug: ['debugger', 'bug', 'error'], debugger: ['debug', 'bug'], bug: ['debugger', 'error', 'detective'], bugs: ['debugger', 'error'], fix: ['debugger', 'refactoring'],
  writer: ['technical', 'writer', 'documentation', 'content'], editor: ['editor', 'content', 'quality'], docs: ['documentation'], explain: ['technical', 'writer'],
  research: ['researcher', 'research', 'analyst', 'search'], researcher: ['research', 'analyst', 'search'], review: ['reviewer', 'review'], reviewer: ['review', 'code'], critic: ['reviewer', 'review', 'auditor'],
  plan: ['writing', 'plans', 'project', 'manager'], planner: ['plans', 'project', 'architect'], architect: ['architect', 'design'], design: ['designer', 'architect'],
  security: ['security', 'auditor', 'penetration'], data: ['data', 'analyst'], analysis: ['analyst', 'analysis'], market: ['market', 'researcher'], idea: ['brainstorming', 'validator'],
  js: ['javascript'], node: ['node', 'javascript'], ts: ['typescript'], py: ['python'], web: ['frontend', 'fullstack'], website: ['frontend', 'fullstack'], ui: ['ui', 'designer', 'frontend'],
};
// Common workflow roles and the skills that suit them best.
const ROLE = {
  tester: ['qa-expert', 'test-automator'], test: ['test-automator', 'qa-expert'], qa: ['qa-expert'], verifier: ['verification-before-completion', 'qa-expert'], validator: ['qa-expert', 'verification-before-completion'],
  critic: ['code-reviewer', 'architect-reviewer'], reviewer: ['code-reviewer', 'requesting-code-review'], review: ['code-reviewer'], auditor: ['security-auditor', 'code-reviewer'],
  planner: ['writing-plans', 'project-manager'], plan: ['writing-plans'], architect: ['architect-reviewer', 'api-designer'], brainstorm: ['brainstorming'], ideas: ['brainstorming'],
  debugger: ['debugger', 'systematic-debugging'], debug: ['systematic-debugging', 'debugger'], fixer: ['debugger'],
  writer: ['technical-writer', 'content-quality-editor'], editor: ['content-quality-editor', 'technical-writer'], researcher: ['research-analyst', 'search-specialist'],
};
const stem = (w) => w.replace(/(ings|ing|ers|er|ies|es|s)$/, (m) => (m === 'ies' ? 'y' : '')) || w;
function words(text) {
  const out = new Set();
  for (const raw of String(text || '').toLowerCase().match(/[a-z][a-z0-9+#]{1,}/g) || []) {
    if (STOP.has(raw)) continue;
    out.add(raw); out.add(stem(raw));
    for (const s of SYN[raw] || []) out.add(s);
  }
  return out;
}
// skills: [{ id, name, description }]. Returns the best n with a minimum score.
function match(skills, text, n = 2, min = 2) {
  const q = words(text);
  if (!q.size) return [];
  const literal = new Set((String(text || '').toLowerCase().match(/[a-z][a-z0-9+#]{1,}/g) || []).flatMap((w) => [w, stem(w)]));
  const scored = skills.map((s) => {
    const nameW = String(s.name || s.id).toLowerCase().split(/[^a-z0-9+#]+/).filter(Boolean);
    let hits = 0, lit = 0;
    for (const w of nameW) { if (q.has(w) || q.has(stem(w))) hits++; if (literal.has(w) || literal.has(stem(w))) lit++; }
    // Whole-name matches beat partial ones; words the text really contains (python, debugger) count extra.
    let score = 4 * (hits / nameW.length) + 2 * lit;
    for (const [k, prefs] of Object.entries(ROLE)) if (literal.has(k) && prefs.includes(s.name || s.id)) score += 6 - prefs.indexOf(s.name || s.id);
    for (const w of words(s.description)) if (q.has(w)) score += 0.5;
    return { s, score };
  }).filter((x) => x.score >= min).sort((a, b) => b.score - a.score);
  return scored.slice(0, n).map((x) => x.s);
}

module.exports = { match, words };
