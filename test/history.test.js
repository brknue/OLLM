'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Chats } = require('../src/main/chats');
const { configureVault, readSecure, writeSecure } = require('../src/main/store');
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ollm-history-'));
  t.after(() => { configureVault(null, () => false); fs.rmSync(dir, { recursive: true, force: true }); });
  const chats = new Chats(dir);
  const c = chats.create({title: 'Project', project: 'A'});
  const q = chats.append(c, {role: 'user', content: 'first question'});
  const a = chats.append(c, {role: 'assistant', content: 'first answer'});
  const old = chats.append(c, {role: 'user', content: 'alternative'});
  const current = chats.append(c, {role: 'user', content: 'current'}, a.id);
  chats.save(c);
  return { chats, c, q, a, old, current, dir };
}
test('history search finds actual messages and flags other versions', t => {
  const {chats, current, old, c} = fixture(t);
  assert.equal(chats.search('CURRENT')[0].messageId, current.id);
  assert.equal(chats.search('CURRENT')[0].otherVersion, false);
  assert.equal(chats.search('alternate').length, 0);
  assert.equal(chats.search('alternative')[0].messageId, old.id);
  assert.equal(chats.search('alternative')[0].otherVersion, true);
  assert.equal(chats.get(c.id).leaf, current.id);
  assert.equal(chats.search('Project')[0].id, c.id);
});
test('fork copies the selected path only and stays independent', t => {
  const {chats, c, q, a, current} = fixture(t);
  const branch = chats.get(chats.fork(c.id, a.id));
  assert.deepEqual(Object.keys(branch.messages), [q.id, a.id]);
  assert.equal(branch.project, 'A');
  chats.append(branch, {role:'user', content:'new detail'});
  chats.save(branch);
  assert.equal(chats.get(c.id).leaf, current.id);
  assert.equal(chats.search('new detail')[0].id, branch.id);
  assert.throws(() => chats.fork(c.id, q.id));
  assert.throws(() => chats.fork(c.id, 'missing'));
});
test('deep history and malformed parent cycles terminate without recursion', t => {
  const {chats, c} = fixture(t);
  for (let i=0; i<5000; i++) chats.append(c, {role: 'user', content: 'row'});
  const path = chats.thread(c);
  assert.equal(path.length, 5003);
  assert.equal(chats.switchTo(c, path[2].id).leaf, path.at(-1).id);
  path[2].parent = path.at(-1).id;
  assert.equal(chats.thread(chats.switchTo(c, path[2].id)).length, 5001);
});
test('encrypted chat index and draft round-trip, including legacy plaintext', t => {
  const {chats, c, dir} = fixture(t);
  const file = path.join(dir,'session.json');
  fs.writeFileSync(file, JSON.stringify({draft:'do not expose'}));
  configureVault({isEncryptionAvailable:()=>true, encryptString:s=>Buffer.from(s), decryptString:b=>b.toString()}, () => true);
  chats.save(c);
  writeSecure(file, readSecure(file));
  assert.match(fs.readFileSync(file,'utf8'), /^OLLMENC1:/);
  assert.match(fs.readFileSync(chats.indexFile,'utf8'), /^OLLMENC1:/);
  assert.equal(chats.list()[0].title, 'Project');
  assert.equal(readSecure(file).draft, 'do not expose');
  chats.remove(c.id);
  assert.equal(chats.list().length, 0);
});
