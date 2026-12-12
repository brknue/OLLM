'use strict';
// Minimal MCP server over stdio for tests: one tool "echo" and one tool "fail".
const rl = require('readline').createInterface({ input: process.stdin });
const send = (m) => process.stdout.write(JSON.stringify(m) + '\n');
rl.on('line', (line) => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: msg.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'echo', version: '1' } } });
  else if (msg.method === 'tools/list') send({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'echo', description: 'Echo text', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } }, { name: 'fail', description: 'Always fails', inputSchema: { type: 'object', properties: {} } }, { name: 'bad name!', description: 'invalid' }] } });
  else if (msg.method === 'tools/call') {
    if (msg.params.name === 'echo') send({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'echo: ' + msg.params.arguments.text + ' env=' + (process.env.OLLM_SECRET_TEST || 'none') }] } });
    else send({ jsonrpc: '2.0', id: msg.id, result: { isError: true, content: [{ type: 'text', text: 'it failed' }] } });
  }
});
