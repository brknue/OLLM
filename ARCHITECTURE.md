# Architecture

OLLM is an Electron app. All privileged work happens in the **main process** (Node.js); the **interface** is a sandboxed web page that talks to it only through named IPC calls. Inference runs in **separate local programs** (llama.cpp, whisper.cpp, stable-diffusion.cpp) that OLLM installs, starts and stops.

```
┌──────────────────────────── Interface (sandboxed renderer) ────────────────────────────┐
│ app.js: tabs, split view, sidebar, shortcuts, session restore, approvals, Stop all     │
│ views/: chat · browser(<webview>) · code(CodeMirror) · terminal(xterm) · models ·      │
│         images · knowledge · extensions · activity · settings · welcome                │
└───────────────▲─────────────── window.ollm (preload.js, named calls only) ─────────────┘
                │ IPC (sender checked, arguments validated)
┌───────────────┴───────────────────────── Main process ─────────────────────────────────┐
│ main.js ── IPC handlers, window, CSP, permissions, updates                              │
│ assistant.js ── orchestrator: route → context → compress → stream → tools → record     │
│   router.js (task classification, model choice, learned stats)                          │
│   tools.js (agent tools, permission modes, taint, undo)   extensions.js (MCP, skills)   │
│   providers.js (OpenAI-style + Anthropic streaming, key store, usage/costs)             │
│   knowledge.js (memory, document index, BM25 + embeddings, RRF)   research.js (search,  │
│   safe fetch, Deep Research)   chats.js (conversation trees)                            │
│ flows.js ── agent workflows: planner (JSON schema), repair, If steps + bounded loops,    │
│   dataflow scheduler with parallel slots, speeds + time estimates, access levels       │
│ brain.js ── second brain: learning queue, extraction, merge, communities, recall       │
│ skillmatch.js ── matches the 100-skill library to agent roles and requests             │
│ engine.js ── llama-server processes (127.0.0.1, random port + key, idle unload, fallback)│
│ models.js + gguf.js ── catalog, installs, imports, discovery, verification              │
│ hardware.js ── detection, backend choice, tiers, performance profiles                   │
│ downloader.js ── resumable, SHA-256 verified, allow-listed downloads                    │
│ media.js ── whisper.cpp (speech to text), stable-diffusion.cpp (images)                 │
│ terminal.js (node-pty) · workspace.js (files, git) · settings.js · store.js (atomic,    │
│ encrypted files, redacted activity log)                                                 │
└───────────────┬───────────────────────────────┬─────────────────────────┬──────────────┘
                │ HTTP 127.0.0.1 + key           │ stdio JSON-RPC          │ HTTPS (opt-in)
        llama-server / whisper-cli / sd-cli    MCP servers        Online providers, web, GitHub
```

## A request, step by step

1. The chat view sends `chat:send` with the text, attachments and options (model or Auto, agent, deep research, private, knowledge base, persona).
2. `assistant.js` appends the user message to the conversation tree (`chats.js`) or to an in-memory private conversation.
3. **Routing:** with Auto, `router.classify()` labels the request (code, math, vision, …, simple/complex) without a model call; `router.pick()` chooses among installed models by task tags, size, GPU fit, measured speed and feedback. Online models are never chosen automatically unless the user allows it.
4. **Engine:** for local models `engine.ensure()` starts or reuses `llama-server` with settings from `hardware.plan()` for the active profile. If the GPU backend fails, it falls back to Vulkan, then CPU.
5. **Context:** system prompt + memory hits (`knowledge.js`, hybrid search) + document excerpts + attachments (wrapped as untrusted). If the conversation exceeds ~70% of the context window, older turns are summarised once and the summary is cached in the conversation.
6. **Streaming:** `providers.js` streams tokens and reasoning back as `chat:event` messages.
7. **Agent mode:** tool calls go through `ToolRunner`: permission decision → approval dialog if needed → execution → result appended → next step, up to the step limit.
8. **Recording:** tokens per second feed the router; online usage and cost are tracked; the conversation is saved atomically.

## Key decisions

| Decision | Why |
|---|---|
| Electron + plain JavaScript | Same stack as Crimson and CrbPDF; one language for UI and backend; mature sandboxing. No UI framework keeps the bundle small and the code easy to follow. |
| llama.cpp `llama-server` as the engine | The reference GGUF runtime with CUDA, Vulkan, Metal and CPU builds, OpenAI-compatible API with tool calling, automatic memory fitting (`--fit`), and an MIT license. Running it as a child process isolates crashes and frees all memory when a model unloads. Ollama and LM Studio were evaluated; both wrap the same runtime but add a background service or a closed license. |
| Pinned engine build + SHA-256 | Reproducible behaviour and protection against tampered downloads; updating is a deliberate `scripts/pin-engine.js` step. |
| Engines downloaded at runtime, not bundled | The right build depends on the GPU (CUDA builds are 230–430 MB); the installer stays at ~120 MB. |
| Two wire protocols | OpenAI chat-completions covers the local engine, OpenAI, Gemini, OpenRouter, Mistral, Groq, Hugging Face and custom servers; Anthropic needs its own. |
| JSON files instead of a database | No native module to compile; atomic writes; easy to inspect, back up and encrypt. Indexes stay in memory per use. Fine up to tens of thousands of chunks; a SQLite index is on the roadmap. |
| Heuristic router | Zero latency and works offline; quality comes from task tags in the curated catalog plus local feedback. A small-model classifier is a planned option. |
| Taint-based agent safety | Asking only after untrusted content arrives keeps the agent fast for clean tasks while blocking the main prompt-injection path. |

## Data on disk (`%APPDATA%\OLLM`)

`settings.json`, `hardware.json`, `keys.json` (DPAPI-encrypted values), `conversations/` (one file per chat + index), `memory.json`, `knowledge/` (indexes), `models/` (+ `installed.json`), `engines/`, `media/`, `extensions/` (MCP config, installed skills), `history/` (agent file backups for undo), `usage.json`, `model-stats.json`, `activity.jsonl`, `session.json` (open tabs).

## Extending

See [guides/DEVELOPER_GUIDE.md](guides/DEVELOPER_GUIDE.md): models, providers, tools, skills, MCP servers and views each have one place to change.
