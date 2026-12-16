'use strict';
// Deliberately separate from npm test. Only use this fixed public science topic.
// Log counts and publisher hosts, never query text, page text or arbitrary provider messages.
const assert = require('node:assert/strict');
const {Flows} = require('../src/main/flows');
const {Research} = require('../src/main/research');
const {urlKey} = require('../src/main/search-plan');
const instructions = "Execute broad web searches for 'James Webb Space Telescope', science keywords 'infrared'/'spectroscopy'. Extract top 50 relevant URLs focusing on news, public archives and journal articles.";
async function main() {
  const research = new Research({settings:()=>({searchProvider:'duckduckgo'}),log:{add(){}}});
  const fl = new Flows({dir:process.cwd(),research,settings:{get:()=>({offline:false})}});
  for (const name of ['_ddg','_mwmbl','_gdelt','_wikipedia']) {
    const lookup = research[name].bind(research);
    research[name] = async (...args) => {
      try {
        const rows = await lookup(...args);
        console.log('LIVE_PROVIDER',name,rows.length);
        return rows;
      } catch (e) {
        console.log('LIVE_PROVIDER',name,e.message.match(/HTTP \d{3}|human check|temporarily paused/i)?.[0] || 'unavailable');
        throw e;
      }
    };
  }
  const opts = {task:'Find public sources about the James Webb Space Telescope.',ctx:{web:true},
    signal:AbortSignal.timeout(160000), onStep:e=>assert.notEqual(e.state,'error')};
  const from = {type:'search',id:'s',instructions};
  const hit = await fl._step(from,[],opts);
  const links = hit.web.results;
  const hosts = new Set(links.map(r=>new URL(r.url).hostname));
  console.log('LIVE_SEARCH', links.length, 'links', hosts.size, 'hosts');
  assert.ok(links.length && links.length <= 50);
  assert.equal(links.length, new Set(links.map(r=>urlKey(r.url))).size);
  assert.ok(links.some(r=>/webb|jwst/i.test(r.title + ' ' + r.snippet)));
  const result = await fl._step({type:'fetch',id:'pages'},[{from,web:hit.web,text:hit.text}],opts);
  const pages = result.web.read;
  console.log('LIVE_READ',pages.length,pages.map(r=>new URL(r.url).hostname).join(' '));
  assert.ok(pages.length && pages.length <= 8);
  assert.match(result.text,/webb|jwst/i);
  assert.doesNotMatch(result.text,/No link to read in the previous step/i);
  console.log('WEB_RESEARCH_OK');
}
main().catch(e=>{ console.error('WEB_RESEARCH_FAILED',e.name,e.stack?.match(/research-live\.js:\d+/)?.[0]); process.exitCode = 1; });
