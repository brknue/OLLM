'use strict';
// Protocol check of the online-provider clients against a real server: llama-server implements
// both the OpenAI chat-completions API and the Anthropic Messages API, so OLLM's streamOpenAI and
// streamAnthropic are exercised end to end (streaming, usage, tool calls) without cloud keys.
// node test/integration/providers.int.js <dataDir> <textModel.gguf> <toolModel.gguf>
const path = require('path');
const { Engine } = require('../../src/main/engine');
const { DownloadManager } = require('../../src/main/downloader');
const { ActivityLog } = require('../../src/main/store');
const { streamOpenAI, streamAnthropic } = require('../../src/main/providers');
const hardware = require('../../src/main/hardware');

const [dataDir, model, toolModel] = process.argv.slice(2);
const tools = [{ type: 'function', function: { name: 'get_weather', description: 'Get the weather for a city', parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] } } }];
(async () => {
  const log = new ActivityLog(path.join(dataDir, 'activity.jsonl'));
  const hw = await hardware.detect(dataDir);
  const engine = new Engine({ dir: path.join(dataDir, 'engines'), downloads: new DownloadManager(), log });
  const inst = await engine.ensure('chat', { backend: hardware.pickBackend(hw), modelId: 't', modelPath: model, ...hardware.plan(hw, 'balanced', 5e8) });
  const toolInst = await engine.ensure('tools', { backend: hardware.pickBackend(hw), modelId: 'tools', modelPath: toolModel || model, ...hardware.plan(hw, 'balanced', 2e9) });
  let ok = true;
  const check = (name, cond, detail) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : '')); ok = ok && cond; };
  let deltas = 0;
  const o = await streamOpenAI({ base: inst.baseUrl + '/v1', key: inst.apiKey, model: 't', messages: [{ role: 'user', content: 'Reply with one word: hello /no_think' }], params: { max_tokens: 600 }, onDelta: () => deltas++ });
  check('OpenAI protocol: streamed text', o.content.trim().length > 0 && deltas >= 1, JSON.stringify(o.content.trim().slice(0, 40)) + `, ${deltas} chunks, reasoning ${o.reasoning.length} chars`);
  check('OpenAI protocol: usage reported', o.usage && o.usage.input > 0 && o.usage.output > 0, JSON.stringify(o.usage));
  const t = await streamOpenAI({ base: toolInst.baseUrl + '/v1', key: toolInst.apiKey, model: 't', messages: [{ role: 'user', content: 'What is the weather in Paris? Use the tool. /no_think' }], tools, params: { max_tokens: 2000 }, onDelta: () => {} });
  const call = t.toolCalls[0];
  check('OpenAI protocol: tool call parsed', call && call.name === 'get_weather' && /paris/i.test(call.arguments), call && `${call.name}(${call.arguments})`);
  if (call) {
    const t2 = await streamOpenAI({ base: toolInst.baseUrl + '/v1', key: toolInst.apiKey, model: 't', params: { max_tokens: 2000 }, onDelta: () => {}, messages: [
      { role: 'user', content: 'What is the weather in Paris? Use the tool. /no_think' },
      { role: 'assistant', content: '', tool_calls: [{ id: call.id, type: 'function', function: { name: call.name, arguments: call.arguments } }] },
      { role: 'tool', tool_call_id: call.id, content: '{"city":"Paris","temp_c":21,"sky":"sunny"}' }] });
    check('OpenAI protocol: tool result round trip', /21|sunny/i.test(t2.content), JSON.stringify(t2.content.trim().slice(0, 100)));
  }
  let ad = 0;
  const a = await streamAnthropic({ base: inst.baseUrl + '/v1', key: inst.apiKey, model: 't', messages: [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: 'Reply with one word: hello /no_think' }], params: { max_tokens: 3000 }, onDelta: () => ad++ });
  check('Anthropic protocol: streamed text', a.content.trim().length > 0 && ad >= 1, JSON.stringify(a.content.trim().slice(0, 40)) + `, ${ad} chunks, reasoning ${a.reasoning.length} chars`);
  check('Anthropic protocol: usage reported', a.usage && a.usage.output > 0, JSON.stringify(a.usage));
  const at = await streamAnthropic({ base: toolInst.baseUrl + '/v1', key: toolInst.apiKey, model: 't', messages: [{ role: 'user', content: 'What is the weather in Paris? Use the tool. /no_think' }], tools, params: { max_tokens: 2000 }, onDelta: () => {} });
  check('Anthropic protocol: tool call parsed', at.toolCalls[0] && at.toolCalls[0].name === 'get_weather', at.toolCalls[0] && `${at.toolCalls[0].name}(${at.toolCalls[0].arguments})`);
  let bad = null;
  try { await streamOpenAI({ base: inst.baseUrl + '/v1', key: 'wrong-key', model: 't', messages: [{ role: 'user', content: 'x' }], onDelta: () => {} }); } catch (e) { bad = e.message; }
  check('Wrong API key gives a clear error', /401/.test(bad || '') && /check the API key/.test(bad), bad);
  await engine.stopAll();
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
