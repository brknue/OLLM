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
