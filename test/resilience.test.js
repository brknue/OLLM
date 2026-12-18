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
  data = make('{"pa') + 'data: ' + JSON.stringify({choices:[{delta:{},finish_reason:'length'}]}) + '\n\ndata: [DONE]';
  await assert.rejects(read(),/ran out of room/);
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

test('small local models answer simple requests directly and retain complex reasoning', () => {
  const { directReply } = require('../src/main/assistant');
  const small = { family:'Qwen3.5', tier:'tiny' };
  for (const q of ['Hello!', 'What is 2 + 3? Reply with the number only.', 'Which airport did we choose? Just the name.',
    'Berechne (54+2)/7? Nur das Ergebnis.', 'Hesapla 42×4? Sadece sonucu.', 'Translate to German. Translation only.'])
    assert.equal(directReply(small,q), true, q);
  for (const q of ['Prove this theorem. Answer only.', 'Write a Python program', 'Calculate the integral of sin(x)', 'Explain how you got that result.', 'Plan a month of travel.'])
    assert.equal(directReply(small,q), false, q);
  assert.equal(directReply({family:'Other',tier:'tiny'},'2+3'),false);
});

test('failed summary keeps the right branch and a disconnected model leaves a recoverable answer', async t => {
  const { Assistant } = require('../src/main/assistant');
  const dir = temp(t), chats = new Chats(dir), router = new Router(path.join(dir,'speed.json'));
  const model = {id:'test',name:'test',family:'Qwen3.5',tier:'tiny',tasks:['chat']};
  const ai = new Assistant({chats,router,models:{installed:()=>[model]},log:{add(){}},settings:{get:()=>({offline:true})},hwRef:()=>null});
  ai.localServer = async () => ({ctx:2048});
  ai.complete = async () => { throw Error('unavailable'); };
  const chat = chats.create({});
  chats.append(chat,{role:'user',content:'long exchange'});
  chats.append(chat,{role:'assistant',content:'z'.repeat(14000)});
  chats.append(chat,{role:'user',content:'trip location'});
  const head = chat.leaf;
  chats.append(chat,{role:'assistant',content:'wrong branch'});
  chats.append(chat,{role:'assistant',content:'Berlin'},head);
  chats.append(chat,{role:'user',content:'what was our trip location?'});
  const result = await ai.buildMessages(chat,{provider:'local',ctxHint:2048},{isPrivate:true});
  assert.ok(result.messages.some(m=>m.content==='Berlin'));
  assert.ok(!result.messages.some(m=>m.content==='wrong branch'));
  const run = req => new Promise(resolve => {
    const events = [];
    ai.start({model:'local:test',text:'What is 2 + 3? Reply with the number only.',...req}, e => {
      events.push(e);
      if (e.type==='end') resolve(events.at(-2));
    });
  });
  let prompt, thinking;
  ai.call = async (target,msgs,options) => {
    prompt = msgs[0].content; thinking = options.think;
    return {content:'5',toolCalls:[],usage:{output:1}};
  };
  const snapshot = () => fs.readdirSync(dir).sort().map(f => [f,fs.readFileSync(path.join(dir,f),'utf8')]);
  const before = snapshot();
  assert.equal((await run({isPrivate:true,privateId:'test'})).type,'done');
  assert.match(prompt,/result for this expression: 5/);
  assert.equal(thinking,false);
  assert.deepEqual(snapshot(),before);
  ai.call = async () => ({content:' ',toolCalls:[]});
  assert.match((await run({})).error,/empty reply/);
  ai.call = async (target,messages,{onDelta}) => { onDelta({content:'first paragraph'}); throw Error('connection lost'); };
  const part = await run({text:'continue'});
  assert.equal(part.message.interrupted,true);
  assert.equal(chats.thread(chats.get(part.conversation)).at(-1).content,'first paragraph');
});

test('network inactivity releases a stalled download and preserves the resumable prefix',async t => {
  const d = download(t, async (_, {signal}) => new Promise((resolve,reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), {once:true});
  }));
  fs.writeFileSync(d.part,'abc');
  d.idleMs = 25;
  await d.start();
  assert.equal(d.state,'error'); assert.match(d.error,/resume/);
  assert.equal(fs.readFileSync(d.part,'utf8'),'abc');
  d.idleMs = 5000;
  d.fetchFn = async () => new Response('def',{status:206,headers:{'content-range':'bytes 3-5/6'}});
  await d.start(); assert.equal(d.state,'done');
});

test('verify local number-only arithmetic before streaming or saving, without changing explanations', async t=>{
  const {Assistant}=require('../src/main/assistant');
  const dir=temp(t), chats=new Chats(dir), router=new Router(path.join(dir,'speed.json'));
  const model={id:'test',name:'test',family:'Qwen3.5',tier:'tiny',tasks:['chat']};
  const ai=new Assistant({chats,router,models:{installed:()=>[model]},log:{add(){}},settings:{get:()=>({offline:true})},hwRef:()=>null});
  ai.localServer=async()=>({ctx:2048});
  const run=async(text,raw)=> {
    const events=[];
    ai.call=async (_,messages,{onDelta})=>{
      onDelta({content:raw});
      return {content:raw,toolCalls:[],usage:{output:1}};
    };
    await new Promise(resolve=>ai.start({model:'local:test',text}, e=>{events.push(e);if(e.type==='end') resolve();}));
    const done=events.find(e=>e.type==='done');
    assert.ok(done);
    assert.equal(events.filter(e=>e.type==='delta').map(e=>e.content).join(''),done.message.content);
    assert.equal(chats.thread(chats.get(done.conversation)).at(-1).content,done.message.content);
    return done.message;
  };
  for (const [q,wrong,correct] of [
    ['What is 2 + 3? Reply with the number only.','3','5'],
    ['Berechne (54+2)/7? Nur das Ergebnis.','9','8'],
    ['Hesapla 42×4? Sadece sonucu.','48','168'],
    ['Calculate 1/3? Just the result.','0.333','1/3'],
    ['Calculate 0.1+0.2? Number only','3','0.3'],
    ['3-3? Answer only','3','0']
  ]) {
    const result=await run(q,wrong);
    assert.equal(result.content,correct);
    assert.equal(result.stats.arithmetic,'corrected');
  }
  assert.equal((await run('2+3? Number only','5')).stats.arithmetic,'confirmed');
  for(const q of ['Explain how to add 2+3','1/0? Number only','2026-12-16? Answer only','What is 2+3? Translation only.']){
    assert.equal((await run(q,'Other reply')).content,'Other reply');
  }
});

test('long agent runs fit the model memory: old steps are dropped whole, the task and recent steps stay', () => {
  const { fitMessages, promptTokens } = require('../src/main/assistant');
  const msgs = [{ role: 'system', content: 'rules' }, { role: 'user', content: 'the task' }];
  for (let i = 0; i < 40; i++) msgs.push({ role: 'assistant', content: '', tool_calls: [{ id: 'c' + i, function: { name: 'web_search', arguments: '{"q":"x"}' } }] }, { role: 'tool', tool_call_id: 'c' + i, content: 'result ' + i + ' '.repeat(300) });
  const out = fitMessages(msgs, 1500);
  assert.ok(promptTokens(out) <= 1500);
  assert.equal(out[1].content, 'the task');
  assert.match(out[2].content, /left out/);
  assert.equal(out[out.length - 1].tool_call_id, 'c39');
  for (let i = 3; i < out.length; i++) if (out[i].role === 'tool') assert.equal(out[i - 1].role === 'assistant' || out[i - 1].role === 'tool', true); // no orphaned results
});
