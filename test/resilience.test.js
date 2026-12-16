'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Router, classify } = require('../src/main/router');
const { Chats } = require('../src/main/chats');
const { configureVault, writeSecure } = require('../src/main/store');
const { readSSE, streamOpenAI } = require('../src/main/providers');
const { Download } = require('../src/main/downloader');
const { arithmeticHint, selectTurns } = require('../src/shared/dialogue.mjs');

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ollm-test-'));
  t.after(() => fs.rmSync(dir, { recursive:true, force:true }));
  return dir;
}

test('multilingual routing handles accents, explicit translation, ordinary prose and follow-ups', () => {
  for (const [q, expected] of [['Bunu Almancaya çevir','translation'], ['Übersetze bitte ins Türkische','translation'],
    ['Berechne die Wahrscheinlichkeit','math'], ['Denklemi çöz','math'], ['Let me know your favorite color','chat'],
    ['Which class is my train ticket?','chat'], ['Please translate this Python error to German','translation'],
    ['Warum ist das so?','reasoning'], ['Hata ayıklama yap','code'], ['Wie spät ist es heute?','research'],
    ['let value = 5','code'], ['İNGİLİZCESİ','translation']]) assert.equal(classify(q).task, expected, q);
  assert.equal(classify('Make it shorter', {previousText:'Debug the Python script'}).task, 'code');
  assert.equal(classify('Hello again', {previousText:'Fix this Python script'}).task, 'chat');
  assert.equal(classify('Lies den Text', { images:1 }).task, 'ocr');
});

test('OCR cannot silently choose a text-only model', t => {
  const router = new Router(path.join(temp(t),'stats'));
  const models = [{id:'text', tasks:['chat']}];
  assert.equal(router.pick({task:'ocr'}, models), null);
  models.push({id:'eye', tasks:['vision']});
  assert.equal(router.pick({task:'ocr'}, models).model.id, 'eye');
});

test('chat files survive a broken, invalid or missing index and an unrelated damaged chat', t => {
  const dir = temp(t), chats = new Chats(dir), chat = chats.create({title:'Keep this'});
  chats.append(chat,{role:'user', content:'safe'});
  chat.pinned = true; chats.save(chat);
  fs.writeFileSync(path.join(dir,'1234567890abcdef.json'),'{');
  fs.writeFileSync(path.join(dir,'1234567890abcdef.json.bak'),JSON.stringify({...chat,id:'1234567890abcdef'}));
  for (const value of ['{','null','[]','{"bad":42}',null]) {
    if (value) fs.writeFileSync(chats.indexFile,value);
    else fs.unlinkSync(chats.indexFile);
    const list = new Chats(dir).list();
    assert.equal(list.length,1);
    assert.deepEqual([list[0].id,list[0].preview,list[0].pinned],[chat.id,'safe',true]);
    assert.equal(JSON.parse(fs.readFileSync(chats.indexFile,'utf8'))[chat.id].title,'Keep this');
  }
});

test('a locked vault never falls back to writing clear text', t => {
  const name = path.join(temp(t),'protected.json');
  fs.writeFileSync(name,'kept');
  configureVault({ isEncryptionAvailable:() => false }, () => true);
  t.after(() => configureVault(null, () => false));
  assert.throws(() => writeSecure(name,{secret:'hidden'}), /Encryption/);
  assert.equal(fs.readFileSync(name,'utf8'),'kept');
});

test('byte-split UTF-8, CR, CRLF and an unterminated final event are lossless', async () => {
  async function* body() {
    for (const b of Buffer.from('event: text\r\ndata: Türkçe 🌍\r\ndata: two\r\rdata: last')) yield Uint8Array.of(b);
  }
  const seen = [];
  await readSSE(body(),(e,d) => seen.push([e,d]));
  assert.deepEqual(seen,[['text','Türkçe 🌍\ntwo'],['message','last']]);
  await assert.rejects(readSSE(body(),()=>{},AbortSignal.abort()),{name:'AbortError'});
});

test('truncated, malformed or invalid tool requests never reach execution', async t => {
  const make = argumentsText => 'data: ' + JSON.stringify({choices:[{delta:{tool_calls:[{index:0, function:{name:'example',arguments:argumentsText}}]}}]}) + '\n\n';
  let data = make('{}');
  t.mock.method(globalThis,'fetch',async () => new Response(data));
  const read = () => streamOpenAI({base:'https://example.invalid',messages:[],model:'example',onDelta:()=>{}});
  await assert.rejects(read(),/connection ended/);
  data = make('{') + 'data: [DONE]';
  await assert.rejects(read(),/Invalid tool call/);
  data = 'data: {';
  await assert.rejects(read(),/Unreadable/);
  data = make('{}') + 'data: [DONE]';
  assert.equal((await read()).toolCalls[0].name,'example');
});

function download(t, fetchFn) {
  const bytes = Buffer.from('abcdef');
  return new Download({id:'test', url:'https://huggingface.co/example',dest:path.join(temp(t),'test.gguf'),size:bytes.length,
    sha256:crypto.createHash('sha256').update(bytes).digest('hex'),fetchFn});
}

test('a full partial file is verified offline, an oversized one starts over', async t => {
  for (const part of ['abcdef','abcdefextra']) {
    let calls = 0;
    const d = download(t, async () => { calls++; return new Response('abcdef'); });
    fs.writeFileSync(d.part,part);
    await d.start();
    assert.equal(d.state,'done');
    assert.equal(calls,part.length === 6 ? 0 : 1);
    assert.equal(fs.readFileSync(d.dest,'utf8'),'abcdef');
  }
});

test('an incorrect range cannot corrupt the saved prefix', async t => {
  const d = download(t,async () => new Response('abc',{status:206,headers:{'content-range':'bytes 0-2/6'}}));
  fs.writeFileSync(d.part,'abc');
  await d.start();
  assert.equal(d.state,'error');
  assert.match(d.error,/range/);
  assert.equal(fs.readFileSync(d.part,'utf8'),'abc');
});

test('cancellation during verification cannot publish the file',async t => {
  const d = download(t,async () => new Response('abcdef'));
  d.on('update',({state})=>{ if (state === 'verifying') d.cancel(); });
  await d.start();
  assert.equal(d.state,'cancelled');
  assert.ok(!fs.existsSync(d.dest) && !fs.existsSync(d.part));
});

test('rapid pause and resume never overlap writers',async t => {
  let count = 0;
  const d = download(t, async () => { count++; return new Response('abcdef'); });
  const first = d.start(); d.pause();
  await Promise.all([first,d.start(),d.start()]);
  assert.equal(d.state,'done'); assert.equal(count,1);
});

test('disk errors become recoverable download failures',async t => {
  const d = download(t,async () => new Response('abcdef'));
  const original = fs.promises.open;
  const mock = t.mock.method(fs.promises,'open',async (file,...args) => {
    if (file === d.part) throw Error('disk full');
    return original(file,...args);
  });
  await d.start(); mock.mock.restore();
  assert.equal(d.state,'error'); assert.match(d.error,/disk full/);
  await d.start(); assert.equal(d.state,'done');
});

test('arithmetic is exact and bounded and old context remains in complete pairs', () => {
  assert.match(arithmeticHint('0.1+0.2'),/ 0\.3\.$/);
  assert.match(arithmeticHint('7/(2+1)'),/ 7\/3\.$/);
  assert.equal(arithmeticHint('1/0'),'');
  assert.equal(arithmeticHint('1+2 do something else'),'');
  const turns = [['observatory','ORCHID'],['very long', 'x'.repeat(1000)],['recent','latest'],['which observatory?']];
  assert.deepEqual(selectTurns(turns,80,t => t.join('').length, m=>m),[0,2,3]);
});
