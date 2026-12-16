const assert = require('node:assert/strict');
const { MODELS, fits, recommend } = require('./src/models.js');
const GiB = 2 ** 30;
const [small, medium, large] = MODELS;
assert.equal(recommend(4 * GiB), small.id);
assert.equal(recommend(6 * GiB, 3 * GiB), medium.id);
assert.equal(recommend(12 * GiB, 6 * GiB), large.id);
assert.equal(recommend(12 * GiB, 3 * GiB), medium.id);
assert.equal(recommend(8 * GiB, 1 * GiB), small.id);
assert.equal(recommend(12 * GiB, 8 * GiB, true), small.id);
assert.equal(recommend(12 * GiB, 8 * GiB, false, 1e9), small.id);
assert.equal(recommend(12 * GiB, 8 * GiB, false, 2e9), medium.id);
assert.equal(fits(small, 2 * GiB), false);
assert.equal(new Set(MODELS.map(m => m.file)).size, MODELS.length);
for (const m of MODELS) assert.match(m.sha256, /^[0-9a-f]{64}$/);
console.log('Android catalog and recommendation checks passed');

const { planContext } = require('./src/context.js');
const user = content => ({ role: 'user', content });
const answer = content => ({ role: 'assistant', content });
const ending = [user('keep'), answer('yes'), user('next')];
assert.deepEqual(planContext([user('lost'), answer('a'.repeat(5000)), ...ending], 2048).messages, ending);
assert.deepEqual(planContext([answer('a'), user('interrupted'), { error: true }, ...ending], 2048).messages, ending);
for (const symbol of ['x', '字', '🌍']) {
  const plan = planContext([user('First' + symbol.repeat(8000) + 'Last')], 2048);
  assert.ok(plan.shortened);
  assert.match(plan.messages[0].content, /^First.*omitted.*Last$/s);
  assert.doesNotMatch(plan.messages[0].content, /[\ud800-\udfff]/u);
}
assert.deepEqual(planContext(ending, 2048), { messages: ending, shortened: false, omitted: 0 });
console.log('Android context checks passed');

const { arithmeticHint } = require('../../src/shared/dialogue.mjs');
const fact = [user('The observatory project is named ORCHID.'), answer('Understood.')];
const follow = user('What is the observatory project named?');
const gap = [user('Long story'), answer('notes '.repeat(2050))];
assert.deepEqual(planContext([...fact, ...gap, follow], 2048).messages, [...fact, follow]);
assert.deepEqual(planContext([...gap, follow], 2048).messages, [follow]);
const noise = Array.from({length: 8}, (_,i) => [user('other ' + i), answer('note '.repeat(180))]).flat();
assert.deepEqual(planContext([...fact, ...noise, follow],2048).messages.slice(0,2), fact);
assert.equal(planContext([...fact, ...noise, follow],2048).messages.at(-2).content, noise.at(-1).content);
for (const [q, value] of [['0.1+0.2','0.3'], ['Calculate (2-5)*4/9','-4/3'], ['Hesapla 4×5+1','21'], ['Berechne 1÷8','0.125']])
  assert.ok(arithmeticHint(q).endsWith(' ' + value + '.'));
for (const q of ['1/0','1+2 words','2+2; exit()','2026-12-16','4+','(2*3','1'.repeat(200)+'+2'])
  assert.equal(arithmeticHint(q), '');
console.log('Android recall and arithmetic checks passed');
