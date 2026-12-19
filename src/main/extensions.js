'use strict';
// Extensions: Model Context Protocol (MCP) servers and Skills.
//
// MCP: OLLM is an MCP client over stdio (JSON-RPC 2.0, newline-delimited). A server is a program
// you add (command + arguments); nothing runs until you enable it. Its tools appear to the agent
// as "mcp__<server>__<tool>" and go through the permission system: each server is "ask" (default),
// "allow" or "deny". Servers run as separate processes without OLLM's privileges or API keys.
//
// Skills: folders with a SKILL.md (YAML-ish front matter: name, description; then instructions),
// the same layout other agent tools use. Enabled skills are listed to the agent, which can load
// one with the use_skill tool. Skills are text only; they never run code by themselves.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { readJson, writeJson } = require('./store');

const PROTOCOL = '2025-06-18';

class McpClient extends EventEmitter {
  constructor(conf, log) { super(); this.conf = conf; this.log = log; this.proc = null; this.nextId = 1; this.pending = new Map(); this.tools = []; this.buf = ''; this.stderr = []; }

  async start() {
    const { command, args = [], env = {}, cwd } = this.conf;
    // Child gets a minimal environment: no OLLM secrets, just PATH and what the user configured.
    const base = {};
    for (const k of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'ProgramFiles', 'ComSpec', 'PATHEXT']) if (process.env[k]) base[k] = process.env[k];
    this.proc = spawn(command, args, { cwd: cwd || undefined, env: { ...base, ...env }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], shell: process.platform === 'win32' && /\.(cmd|bat)$|^(npx|uvx|npm)$/i.test(command) });
    this.proc.stdout.on('data', (d) => this._data(d));
    this.proc.stderr.on('data', (d) => { this.stderr.push(String(d)); if (this.stderr.length > 50) this.stderr.shift(); });
    this.proc.on('exit', (code) => { for (const p of this.pending.values()) p.reject(new Error('MCP server exited (' + code + '): ' + this.stderr.join('').slice(-300))); this.pending.clear(); this.proc = null; this.emit('exit', code); });
    this.proc.on('error', (e) => { for (const p of this.pending.values()) p.reject(e); this.pending.clear(); });
    const init = await this.request('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'OLLM', version: '0.1.0' } }, 60000);
    this.notify('notifications/initialized', {});
    this.serverInfo = init.serverInfo || {};
    const list = await this.request('tools/list', {});
    this.tools = (list.tools || []).filter((t) => t && /^[\w.-]{1,64}$/.test(t.name));
    return this.tools;
  }

  _data(d) {
    this.buf += String(d);
    if (this.buf.length > 20 * 1024 * 1024) { this.stop(); return; }
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (!line) continue;
      let msg; try { msg = JSON.parse(line); } catch { continue; }
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id); this.pending.delete(msg.id); clearTimeout(p.timer);
        if (msg.error) p.reject(new Error('MCP error: ' + (msg.error.message || JSON.stringify(msg.error)))); else p.resolve(msg.result);
      } else if (msg.method && msg.id !== undefined) {
        // Server-to-client requests (sampling, roots, elicitation) are declined: OLLM grants no extra capabilities.
        this._send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Not supported by OLLM' } });
      }
    }
  }

  _send(obj) { if (this.proc) this.proc.stdin.write(JSON.stringify(obj) + '\n'); }
  notify(method, params) { this._send({ jsonrpc: '2.0', method, params }); }
  request(method, params, timeout = 120000) {
    if (!this.proc) return Promise.reject(new Error('MCP server is not running'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('MCP server did not answer in time')); }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      this._send({ jsonrpc: '2.0', id, method, params });
    });
  }
  async callTool(name, args) {
    const r = await this.request('tools/call', { name, arguments: args || {} });
    const text = (r.content || []).map((c) => (c.type === 'text' ? c.text : c.type === 'image' ? '[image]' : c.type === 'resource' ? (c.resource && c.resource.text) || '[resource]' : '')).join('\n');
    if (r.isError) throw new Error(text || 'Tool failed');
    return text;
  }
  stop() { if (this.proc) { try { this.proc.kill(); } catch { /* gone */ } this.proc = null; } }
}

// Curated, well-known MCP servers (official reference servers). Suggested, never installed silently.
const MCP_SUGGESTIONS = [
  { id: 'filesystem', name: 'Filesystem', command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '<folder>'], needs: 'Node.js', note: 'Read and write files in folders you name (official reference server).', url: 'https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem' },
  { id: 'memory', name: 'Knowledge graph memory', command: 'npx', args: ['-y', '@modelcontextprotocol/server-memory'], needs: 'Node.js', note: 'Entities and relations the agent can store and query.', url: 'https://github.com/modelcontextprotocol/servers/tree/main/src/memory' },
  { id: 'sequential-thinking', name: 'Sequential thinking', command: 'npx', args: ['-y', '@modelcontextprotocol/server-sequential-thinking'], needs: 'Node.js', note: 'Structured step-by-step problem solving.', url: 'https://github.com/modelcontextprotocol/servers/tree/main/src/sequentialthinking' },
  { id: 'fetch', name: 'Fetch', command: 'uvx', args: ['mcp-server-fetch'], needs: 'Python uv', note: 'Fetch web pages as Markdown.', url: 'https://github.com/modelcontextprotocol/servers/tree/main/src/fetch' },
  { id: 'git', name: 'Git', command: 'uvx', args: ['mcp-server-git', '--repository', '<folder>'], needs: 'Python uv', note: 'Read and work with a git repository.', url: 'https://github.com/modelcontextprotocol/servers/tree/main/src/git' },
  { id: 'time', name: 'Time', command: 'uvx', args: ['mcp-server-time'], needs: 'Python uv', note: 'Current time and time zone conversion.', url: 'https://github.com/modelcontextprotocol/servers/tree/main/src/time' },  // Popular community and vendor servers (each package checked on npm/PyPI, December 2026). Some need an account key: OLLM asks for it as an environment variable.
  { id: 'playwright', name: 'Playwright browser', command: 'npx', args: ['-y', '@playwright/mcp@latest'], needs: 'Node.js', note: 'Microsoft\'s browser automation: open pages, click, type and read them (Apache-2.0).', url: 'https://github.com/microsoft/playwright-mcp' },
  { id: 'chrome-devtools', name: 'Chrome DevTools', command: 'npx', args: ['-y', 'chrome-devtools-mcp@latest'], needs: 'Node.js + Chrome', note: 'Google\'s server for debugging and profiling web pages in Chrome (Apache-2.0).', url: 'https://github.com/ChromeDevTools/chrome-devtools-mcp' },
  { id: 'context7', name: 'Context7 docs', command: 'npx', args: ['-y', '@upstash/context7-mcp'], needs: 'Node.js, internet', note: 'Up-to-date library documentation and code examples for coding agents (MIT).', url: 'https://github.com/upstash/context7' },
  { id: 'desktop-commander', name: 'Desktop Commander', command: 'npx', args: ['-y', '@wonderwhy-er/desktop-commander'], needs: 'Node.js', note: 'Terminal commands, process control and file editing across the PC (MIT). Give it "ask" permission.', url: 'https://github.com/wonderwhy-er/DesktopCommanderMCP' },
  { id: 'git-hub', name: 'GitHub', command: 'docker', args: ['run', '-i', '--rm', '-e', 'GITHUB_PERSONAL_ACCESS_TOKEN', 'ghcr.io/github/github-mcp-server'], env: ['GITHUB_PERSONAL_ACCESS_TOKEN'], needs: 'Docker + GitHub token', note: 'GitHub\'s official server: issues, pull requests, code search and repositories (MIT).', url: 'https://github.com/github/github-mcp-server' },
  { id: 'brave-search', name: 'Brave Search', command: 'npx', args: ['-y', '@brave/brave-search-mcp-server'], env: ['BRAVE_API_KEY'], needs: 'Node.js + free Brave key', note: 'Web, news and image search with your Brave Search API key (MIT).', url: 'https://github.com/brave/brave-search-mcp-server' },
  { id: 'duckduckgo', name: 'DuckDuckGo search', command: 'uvx', args: ['duckduckgo-mcp-server'], needs: 'Python uv', note: 'Keyless web search and page fetching through DuckDuckGo (MIT).', url: 'https://github.com/nickclyde/duckduckgo-mcp-server' },
  { id: 'wikipedia', name: 'Wikipedia', command: 'uvx', args: ['wikipedia-mcp'], needs: 'Python uv', note: 'Search and read Wikipedia articles and summaries (MIT).', url: 'https://github.com/rudra-ravi/wikipedia-mcp' },
  { id: 'arxiv', name: 'arXiv papers', command: 'uvx', args: ['arxiv-mcp-server'], needs: 'Python uv', note: 'Search, download and read research papers from arXiv (Apache-2.0).', url: 'https://github.com/blazickjp/arxiv-mcp-server' },
  { id: 'markitdown', name: 'MarkItDown', command: 'uvx', args: ['markitdown-mcp'], needs: 'Python uv', note: 'Microsoft\'s converter: PDF, Word, Excel, PowerPoint, images and audio to Markdown (MIT).', url: 'https://github.com/microsoft/markitdown' },
  { id: 'excel', name: 'Excel', command: 'uvx', args: ['excel-mcp-server', 'stdio'], needs: 'Python uv', note: 'Create and edit Excel workbooks: sheets, formulas, charts, pivot tables, no Excel needed (MIT).', url: 'https://github.com/haris-musa/excel-mcp-server' },
  { id: 'word', name: 'Word documents', command: 'uvx', args: ['--from', 'office-word-mcp-server', 'word_mcp_server'], needs: 'Python uv', note: 'Create and edit .docx files: headings, tables, images, styles (MIT).', url: 'https://github.com/GongRzhe/Office-Word-MCP-Server' },
  { id: 'powerpoint', name: 'PowerPoint', command: 'uvx', args: ['--from', 'office-powerpoint-mcp-server', 'ppt_mcp_server'], needs: 'Python uv', note: 'Build .pptx presentations with layouts, charts and images (MIT).', url: 'https://github.com/GongRzhe/Office-PowerPoint-MCP-Server' },
  { id: 'sqlite', name: 'SQLite', command: 'uvx', args: ['mcp-server-sqlite', '--db-path', '<file.db>'], needs: 'Python uv', note: 'Query and analyse a local SQLite database (reference server, MIT).', url: 'https://github.com/modelcontextprotocol/servers-archived/tree/main/src/sqlite' },
  { id: 'postgres', name: 'PostgreSQL (Postgres MCP Pro)', command: 'uvx', args: ['postgres-mcp', '--access-mode=restricted'], env: ['DATABASE_URI'], needs: 'Python uv + database', note: 'Read-only SQL, schema exploration and index tuning for PostgreSQL (MIT).', url: 'https://github.com/crystaldba/postgres-mcp' },
  { id: 'qdrant', name: 'Qdrant memory', command: 'uvx', args: ['mcp-server-qdrant'], env: ['QDRANT_URL', 'COLLECTION_NAME'], needs: 'Python uv + Qdrant', note: 'Store and search memories in a Qdrant vector database, e.g. http://localhost:6333 (Apache-2.0).', url: 'https://github.com/qdrant/mcp-server-qdrant' },
  { id: 'blender', name: 'Blender', command: 'uvx', args: ['blender-mcp'], needs: 'Python uv + Blender add-on', note: 'Let agents model, light and render scenes in Blender through its add-on (MIT).', url: 'https://github.com/ahujasid/blender-mcp' },
  { id: 'kubernetes', name: 'Kubernetes', command: 'npx', args: ['-y', 'mcp-server-kubernetes'], needs: 'Node.js + kubectl', note: 'Inspect and manage Kubernetes clusters from your kubeconfig (MIT).', url: 'https://github.com/Flux159/mcp-server-kubernetes' },
  { id: 'aws-docs', name: 'AWS documentation', command: 'uvx', args: ['awslabs.aws-documentation-mcp-server@latest'], needs: 'Python uv, internet', note: 'Search and read the official AWS documentation (Apache-2.0).', url: 'https://github.com/awslabs/mcp' },
  { id: 'notion', name: 'Notion', command: 'npx', args: ['-y', '@notionhq/notion-mcp-server'], env: ['NOTION_TOKEN'], needs: 'Node.js + Notion token', note: 'Notion\'s official server: search, read and edit pages and databases (MIT).', url: 'https://github.com/makenotion/notion-mcp-server' },
  { id: 'obsidian', name: 'Obsidian', command: 'uvx', args: ['mcp-obsidian'], env: ['OBSIDIAN_API_KEY'], needs: 'Python uv + Local REST API plugin', note: 'Read, search and edit notes in your Obsidian vault.', url: 'https://github.com/MarkusPfundstein/mcp-obsidian' },
  { id: 'zotero', name: 'Zotero', command: 'uvx', args: ['zotero-mcp'], needs: 'Python uv + Zotero', note: 'Search your Zotero library, read annotations and cite papers (MIT).', url: 'https://github.com/54yyyu/zotero-mcp' },
  { id: 'youtube-transcript', name: 'YouTube transcripts', command: 'npx', args: ['-y', '@kimtaeyoon83/mcp-server-youtube-transcript'], needs: 'Node.js, internet', note: 'Fetch the transcript of a YouTube video for summaries (MIT).', url: 'https://github.com/kimtaeyoon83/mcp-server-youtube-transcript' },
  { id: 'video-analyzer', name: 'Video analyzer', command: 'npx', args: ['-y', 'mcp-video-analyzer@latest'], needs: 'Node.js 22.12+, yt-dlp for website links', note: 'Watch a video from a TikTok, YouTube, Instagram, X or Vimeo link or a file: transcript, key frames, on-screen text and details (MIT). Downloading other people\'s videos can break those sites\' terms.', url: 'https://github.com/guimatheus92/mcp-video-analyzer' },
  { id: 'calculator', name: 'Calculator', command: 'uvx', args: ['mcp-server-calculator'], needs: 'Python uv', note: 'Exact arithmetic so models never guess at numbers (MIT).', url: 'https://github.com/githejie/mcp-server-calculator' },
  { id: 'firecrawl', name: 'Firecrawl', command: 'npx', args: ['-y', 'firecrawl-mcp'], env: ['FIRECRAWL_API_KEY'], needs: 'Node.js + Firecrawl key', note: 'Crawl and scrape whole websites into clean Markdown (MIT).', url: 'https://github.com/firecrawl/firecrawl-mcp-server' },
  // More servers added in 0.7.0 (each package checked on npm/PyPI, December 2026; open licenses only).
  { id: 'pandoc', name: 'Pandoc converter', command: 'uvx', args: ['mcp-pandoc'], needs: 'Python uv + Pandoc', note: 'Convert documents between Markdown, Word, PDF, HTML and more, offline (MIT).', url: 'https://github.com/vivekVells/mcp-pandoc' },
  { id: 'duckdb', name: 'DuckDB / MotherDuck', command: 'uvx', args: ['mcp-server-motherduck', '--db-path', ':memory:', '--read-write'], needs: 'Python uv', note: 'Fast SQL over CSV, Parquet and JSON files on this PC with DuckDB (MIT).', url: 'https://github.com/motherduckdb/mcp-server-motherduck' },
  { id: 'jupyter', name: 'Jupyter notebooks', command: 'uvx', args: ['jupyter-mcp-server@latest'], env: ['JUPYTER_URL', 'JUPYTER_TOKEN'], needs: 'Python uv + JupyterLab', note: 'Read, edit and run cells in a running Jupyter notebook (BSD-3-Clause).', url: 'https://github.com/datalayer/jupyter-mcp-server' },
  { id: 'git-advanced', name: 'Git (cyanheads)', command: 'npx', args: ['-y', '@cyanheads/git-mcp-server'], needs: 'Node.js + git', note: 'Full git workflow: branches, commits, diffs, stashes, worktrees and tags (Apache-2.0).', url: 'https://github.com/cyanheads/git-mcp-server' },
  { id: 'mongodb', name: 'MongoDB', command: 'npx', args: ['-y', 'mongodb-mcp-server@latest', '--readOnly'], env: ['MDB_MCP_CONNECTION_STRING'], needs: 'Node.js + MongoDB', note: 'Query and explore MongoDB databases, read-only by default (Apache-2.0).', url: 'https://github.com/mongodb-js/mongodb-mcp-server' },
  { id: 'supabase', name: 'Supabase', command: 'npx', args: ['-y', '@supabase/mcp-server-supabase@latest', '--read-only', '--project-ref=<project-ref>'], env: ['SUPABASE_ACCESS_TOKEN'], needs: 'Node.js + Supabase token', note: 'Supabase\'s official server: tables, SQL, logs and docs for your project (Apache-2.0).', url: 'https://github.com/supabase-community/supabase-mcp' },
  { id: 'azure', name: 'Azure', command: 'npx', args: ['-y', '@azure/mcp@latest', 'server', 'start'], needs: 'Node.js + Azure CLI login', note: 'Microsoft\'s official server for Azure resources, storage, databases and monitoring (MIT).', url: 'https://github.com/microsoft/mcp' },
  { id: 'aws-api', name: 'AWS API', command: 'uvx', args: ['awslabs.aws-api-mcp-server@latest'], needs: 'Python uv + AWS credentials', note: 'Run AWS CLI commands through an agent, with your own AWS credentials (Apache-2.0).', url: 'https://github.com/awslabs/mcp' },
  { id: 'heroku', name: 'Heroku', command: 'npx', args: ['-y', '@heroku/mcp-server'], env: ['HEROKU_API_KEY'], needs: 'Node.js + Heroku key', note: 'Heroku\'s official server: apps, dynos, add-ons and logs (Apache-2.0).', url: 'https://github.com/heroku/heroku-mcp-server' },
  { id: 'shopify-dev', name: 'Shopify Dev', command: 'npx', args: ['-y', '@shopify/dev-mcp@latest'], needs: 'Node.js, internet', note: 'Shopify\'s docs and API schemas for building apps and themes (ISC).', url: 'https://www.npmjs.com/package/@shopify/dev-mcp' },
  { id: 'hubspot', name: 'HubSpot', command: 'npx', args: ['-y', '@hubspot/mcp-server'], env: ['PRIVATE_APP_ACCESS_TOKEN'], needs: 'Node.js + HubSpot token', note: 'HubSpot\'s official server for CRM contacts, companies and deals (MIT).', url: 'https://www.npmjs.com/package/@hubspot/mcp-server' },
  { id: 'figma', name: 'Figma', command: 'npx', args: ['-y', 'figma-developer-mcp', '--stdio'], env: ['FIGMA_API_KEY'], needs: 'Node.js + Figma key', note: 'Give coding agents the layout and styles of a Figma design (MIT).', url: 'https://github.com/GLips/Figma-Context-MCP' },
  { id: 'magic-ui', name: '21st.dev Magic', command: 'npx', args: ['-y', '@21st-dev/magic@latest'], env: ['API_KEY'], needs: 'Node.js + 21st.dev key', note: 'Generate modern UI components from a description (ISC).', url: 'https://github.com/21st-dev/magic-mcp' },
  { id: 'tavily', name: 'Tavily search', command: 'npx', args: ['-y', 'tavily-mcp@latest'], env: ['TAVILY_API_KEY'], needs: 'Node.js + Tavily key', note: 'Search and extract web pages, made for AI agents (MIT).', url: 'https://github.com/tavily-ai/tavily-mcp' },
  { id: 'perplexity', name: 'Perplexity', command: 'npx', args: ['-y', '@perplexity-ai/mcp-server'], env: ['PERPLEXITY_API_KEY'], needs: 'Node.js + Perplexity key', note: 'Perplexity\'s official server: web answers with citations (MIT).', url: 'https://github.com/perplexityai/modelcontextprotocol' },
  { id: 'apify', name: 'Apify', command: 'npx', args: ['-y', '@apify/actors-mcp-server'], env: ['APIFY_TOKEN'], needs: 'Node.js + Apify token', note: 'Run thousands of ready-made scrapers and automations from the Apify store (MIT).', url: 'https://github.com/apify/apify-mcp-server' },
  { id: 'elevenlabs', name: 'ElevenLabs', command: 'uvx', args: ['elevenlabs-mcp'], env: ['ELEVENLABS_API_KEY'], needs: 'Python uv + ElevenLabs key', note: 'ElevenLabs\' official server: voices, sound effects and transcription (MIT).', url: 'https://github.com/elevenlabs/elevenlabs-mcp' },
  { id: 'minimax', name: 'MiniMax', command: 'uvx', args: ['minimax-mcp'], env: ['MINIMAX_API_KEY'], needs: 'Python uv + MiniMax key', note: 'MiniMax\'s official server for speech, images and video generation (MIT).', url: 'https://github.com/MiniMax-AI/MiniMax-MCP' },
  { id: 'atlassian', name: 'Jira and Confluence', command: 'uvx', args: ['mcp-atlassian'], env: ['JIRA_URL', 'JIRA_USERNAME', 'JIRA_API_TOKEN', 'CONFLUENCE_URL'], needs: 'Python uv + Atlassian token', note: 'Search and update Jira issues and Confluence pages (MIT).', url: 'https://github.com/sooperset/mcp-atlassian' },
  { id: 'upstash', name: 'Upstash', command: 'npx', args: ['-y', '@upstash/mcp-server', 'run', '<email>', '<api-key>'], needs: 'Node.js + Upstash account', note: 'Manage Upstash Redis databases in plain language (MIT).', url: 'https://github.com/upstash/mcp-server' },
];

function parseSkill(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  const meta = {};
  if (m) for (const line of m[1].split(/\r?\n/)) { const kv = /^([\w-]+):\s*(.*)$/.exec(line); if (kv) meta[kv[1]] = kv[2].replace(/^["']|["']$/g, '').trim(); }
  return { name: meta.name || null, description: meta.description || '', body: (m ? m[2] : text).trim() };
}

class Extensions {
  constructor({ dir, builtinSkillsDir, libraryDir, libraryIndex, log }) {
    this.dir = dir; this.builtin = builtinSkillsDir; this.libraryDir = libraryDir; this.libraryIndex = libraryIndex || { skills: [] }; this.log = log;
    this.file = path.join(dir, 'extensions.json');
    this.clients = new Map();
  }
  _conf() { return readJson(this.file, { mcp: {}, skills: {} }); }
  _save(c) { writeJson(this.file, c); }

  // ---------- MCP ----------
  listMcp() {
    const c = this._conf();
    return Object.entries(c.mcp).map(([id, s]) => { const cl = this.clients.get(id); return { id, ...s, env: Object.keys(s.env || {}), running: !!(cl && cl.proc), tools: cl ? cl.tools.map((t) => ({ name: t.name, description: t.description })) : [] }; });
  }
  addMcp({ id, command, args, env, cwd, permission }) {
    if (!/^[a-z0-9-]{1,32}$/.test(id || '')) throw new Error('Server id: 1–32 lowercase letters, digits or dashes');
    if (typeof command !== 'string' || !command.trim() || command.length > 500) throw new Error('Enter the command that starts the server');
    if (!Array.isArray(args) || args.some((a) => typeof a !== 'string' || a.length > 2000)) throw new Error('Invalid arguments');
    if (args.some((a) => a === '<folder>')) throw new Error('Replace <folder> with a real folder path');
    const c = this._conf();
    c.mcp[id] = { command: command.trim(), args, env: env && typeof env === 'object' ? env : {}, cwd: cwd || '', permission: ['ask', 'allow', 'deny'].includes(permission) ? permission : 'ask', enabled: false, addedAt: new Date().toISOString() };
    this._save(c);
    this.log.add('extensions', `Added MCP server ${id}: ${command} ${args.join(' ')}`);
  }
  removeMcp(id) { this.stopMcp(id); const c = this._conf(); delete c.mcp[id]; this._save(c); this.log.add('extensions', 'Removed MCP server ' + id); }
  setMcp(id, patch) {
    const c = this._conf();
    if (!c.mcp[id]) throw new Error('Unknown server');
    if (patch.permission && ['ask', 'allow', 'deny'].includes(patch.permission)) c.mcp[id].permission = patch.permission;
    if (typeof patch.enabled === 'boolean') c.mcp[id].enabled = patch.enabled;
    this._save(c);
    if (patch.enabled === false) this.stopMcp(id);
  }
  async startMcp(id) {
    const s = this._conf().mcp[id];
    if (!s) throw new Error('Unknown server');
    this.stopMcp(id);
    const cl = new McpClient(s, this.log);
    this.clients.set(id, cl);
    cl.on('exit', () => this.log.add('extensions', 'MCP server ' + id + ' stopped'));
    try {
      const tools = await cl.start();
      this.log.add('extensions', `Started MCP server ${id} with ${tools.length} tools`);
      this.setMcp(id, { enabled: true });
      return tools.map((t) => ({ name: t.name, description: t.description }));
    } catch (e) { cl.stop(); this.clients.delete(id); throw new Error('Could not start ' + id + ': ' + e.message); }
  }
  stopMcp(id) { const cl = this.clients.get(id); if (cl) { cl.stop(); this.clients.delete(id); } }
  stopAll() { for (const id of [...this.clients.keys()]) this.stopMcp(id); }
  async startEnabled() { for (const [id, s] of Object.entries(this._conf().mcp)) if (s.enabled) await this.startMcp(id).catch((e) => this.log.add('error', e.message)); }

  // Tool schemas for the agent, and the permission level for each.
  mcpTools() {
    const c = this._conf();
    const out = [];
    for (const [id, cl] of this.clients) {
      const perm = (c.mcp[id] || {}).permission || 'ask';
      if (perm === 'deny' || !cl.proc) continue;
      for (const t of cl.tools) out.push({ name: `mcp__${id}__${t.name}`.slice(0, 64), server: id, tool: t.name, permission: perm, schema: { type: 'function', function: { name: `mcp__${id}__${t.name}`.slice(0, 64), description: `[MCP ${id}] ${String(t.description || '').slice(0, 900)}`, parameters: t.inputSchema && t.inputSchema.type === 'object' ? t.inputSchema : { type: 'object', properties: {} } } } });
    }
    return out;
  }
  callMcp(server, tool, args) { const cl = this.clients.get(server); if (!cl) throw new Error('MCP server ' + server + ' is not running'); return cl.callTool(tool, args); }

  // ---------- Skills ----------
  _skillDirs() {
    const out = [];
    for (const [root, source] of [[this.builtin, 'built-in'], [path.join(this.dir, 'skills'), 'installed']]) {
      if (!root || !fs.existsSync(root)) continue;
      for (const e of fs.readdirSync(root, { withFileTypes: true })) if (e.isDirectory() && fs.existsSync(path.join(root, e.name, 'SKILL.md'))) out.push({ dir: path.join(root, e.name), folder: e.name, source });
    }
    return out;
  }
  listSkills() {
    const enabled = this._conf().skills;
    return this._skillDirs().map((s) => {
      const p = parseSkill(fs.readFileSync(path.join(s.dir, 'SKILL.md'), 'utf8'));
      const id = (p.name || s.folder).toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 64);
      return { id, name: p.name || s.folder, description: p.description, source: s.source, dir: s.dir, enabled: enabled[id] !== false };
    });
  }
  getSkill(id) {
    const s = this.listSkills().find((x) => x.id === id && x.enabled);
    if (!s) throw new Error('No enabled skill named ' + id);
    return parseSkill(fs.readFileSync(path.join(s.dir, 'SKILL.md'), 'utf8')).body.slice(0, 40000);
  }
  setSkill(id, enabled) { const c = this._conf(); c.skills[id] = !!enabled; this._save(c); }
  // Copies a skill folder (SKILL.md plus text files, no executables) into OLLM's skills folder.
  installSkill(src) {
    const md = path.join(src, 'SKILL.md');
    if (!fs.existsSync(md)) throw new Error('That folder has no SKILL.md');
    const p = parseSkill(fs.readFileSync(md, 'utf8'));
    const folder = (p.name || path.basename(src)).toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 64);
    const dest = path.join(this.dir, 'skills', folder);
    fs.mkdirSync(dest, { recursive: true });
    let copied = 0, skipped = 0;
    const walk = (from, to, depth) => {
      if (depth > 4) return;
      for (const e of fs.readdirSync(from, { withFileTypes: true })) {
        const a = path.join(from, e.name), b = path.join(to, e.name);
        if (e.isDirectory()) { fs.mkdirSync(b, { recursive: true }); walk(a, b, depth + 1); }
        else if (/\.(md|txt|json|ya?ml|csv)$/i.test(e.name) && fs.statSync(a).size < 2e6) { fs.copyFileSync(a, b); copied++; }
        else skipped++;
      }
    };
    walk(src, dest, 0);
    this.log.add('extensions', `Installed skill ${folder} (${copied} files${skipped ? ', ' + skipped + ' non-text files skipped' : ''})`);
    return { id: folder, copied, skipped };
  }
  // ---------- skill library (711 skills shipped with OLLM, installed on request) ----------
  library() {
    const have = new Set(this.listSkills().map((s) => s.id));
    return this.libraryIndex.skills.map((s) => ({ rank: s.rank, name: s.name, description: s.description, category: s.category, source: s.source, installed: have.has(s.name) }));
  }
  // Installs the top `count` library skills by rank (or the given names); returns how many were new.
  installLibrary({ count, names } = {}) {
    if (!this.libraryDir) throw new Error('No skill library');
    const want = names && names.length ? this.libraryIndex.skills.filter((s) => names.includes(s.name)) : this.libraryIndex.skills.slice(0, Math.max(0, Math.min(5000, Number(count) || 0)));
    const have = new Set(this.listSkills().map((s) => s.id));
    let added = 0;
    for (const s of want) {
      if (have.has(s.name)) continue;
      const dest = path.join(this.dir, 'skills', s.name);
      fs.mkdirSync(dest, { recursive: true });
      fs.copyFileSync(path.join(this.libraryDir, s.name, 'SKILL.md'), path.join(dest, 'SKILL.md'));
      added++;
    }
    if (added) this.log.add('extensions', `Installed ${added} skills from the library`);
    // one-click install from the library also tests the skill it installed
    const checks = names && names.length === 1 ? { [names[0]]: this.checkSkill(names[0]) } : undefined;
    return { added, total: this.listSkills().length, checks };
  }
  // Checks an installed skill the way OLLM will use it: SKILL.md parses, has a name and a description,
  // real guidance text, sane size, and its [links](file) to other files in the folder exist.
  checkSkill(id) {
    const s = this._skillDirs().find((x) => x.folder === id) || this.listSkills().find((x) => x.id === id);
    if (!s) return { ok: false, problems: ['Not installed'], notes: [], words: 0 };
    const text = fs.readFileSync(path.join(s.dir, 'SKILL.md'), 'utf8'), p = parseSkill(text), problems = [], notes = [];
    if (!/^---\r?\n[\s\S]*?\r?\n---/.test(text)) problems.push('no front matter (--- name / description ---)');
    if (!p.name) problems.push('no name');
    if (!p.description || p.description.length < 20) problems.push('description missing or too short to be picked automatically');
    const words = p.body.split(/\s+/).filter(Boolean).length;
    if (words < 30) problems.push('only ' + words + ' words of guidance');
    if (text.length > 200000) problems.push('very large (' + Math.round(text.length / 1024) + ' KB); small models will only see the start');
    // library skills ship as a single SKILL.md, so links to extra files are a note, not a failure
    for (const m of p.body.matchAll(/\]\((?!https?:|#|mailto:)([^)\s]+)\)/g)) if (!fs.existsSync(path.join(s.dir, m[1]))) notes.push('links to ' + m[1] + ', which is not included');
    return { ok: !problems.length, problems, notes, words };
  }
  // The guidance text of an enabled skill, shortened for small models.
  skillGuidance(id, maxChars = 2500) {
    const s = this.listSkills().find((x) => x.id === id && x.enabled);
    if (!s) return '';
    const body = parseSkill(fs.readFileSync(path.join(s.dir, 'SKILL.md'), 'utf8')).body.replace(/<!--[\s\S]*?-->/g, '').trim();
    return body.length > maxChars ? body.slice(0, body.lastIndexOf('\n', maxChars) > maxChars * 0.6 ? body.lastIndexOf('\n', maxChars) : maxChars) + '\n…' : body;
  }

  removeSkill(id) {
    const s = this.listSkills().find((x) => x.id === id);
    if (!s || s.source !== 'installed') throw new Error('Only installed skills can be removed');
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
}

module.exports = { Extensions, McpClient, MCP_SUGGESTIONS, parseSkill };
