import { selectTurns } from '../../../src/shared/dialogue.mjs';

// Estimate a conservative prompt budget while leaving room for the system prompt and reply.
// Never start with an orphaned answer or silently drop a long question's instructions.
export function planContext(history, nCtx) {
  const turns = [];
  for (const m of history) {
    if (m.error || !m.content) continue;
    if (m.role === 'user') turns.push([{ role: 'user', content: m.content }]);
    else if (m.role === 'assistant' && turns.length && turns.at(-1).length === 1)
      turns.at(-1).push({ role: 'assistant', content: m.content });
  }
  let remaining = Math.max(128, Math.floor(nCtx * 0.56) - 160);
  const messages = [];
  let shortened = false, included = 0;
  // English prose usually needs fewer tokens per character than CJK or emoji.
  const cost = text => Math.ceil((text.length + 2 * (text.match(/[^\x00-\x7f]/g) || []).length) / 3);
  const measure = turn => turn.reduce((sum, m) => sum + 12 + cost(m.content), 0);
  for (const i of selectTurns(turns, remaining, measure, m => m.content)) {
    const turn = turns[i];
    const size = measure(turn);
    if (size > remaining) {
      if (messages.length) break;
      const chars = Array.from(turn[0].content);
      const n = Math.max(12, Math.floor(chars.length * (remaining - 40) / (size * 2)));
      const gap = '\n[… middle omitted …]\n';
      let left = n, right = n;
      while (left > 1 && cost(chars.slice(0, left).join('') + gap + chars.slice(-right).join('')) + 12 > remaining) {
        left = right = Math.floor(left * 0.8);
      }
      messages.push({ role: 'user', content: chars.slice(0, left).join('') + gap + chars.slice(-right).join('') });
      shortened = true; included++; break;
    }
    remaining -= size;
    messages.push(...turn);
    included++;
  }
  return { messages, shortened, omitted: turns.length - included };
}
