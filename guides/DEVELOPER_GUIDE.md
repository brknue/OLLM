# OLLM developer guide

Start with [ARCHITECTURE.md](../ARCHITECTURE.md) for the big picture and [BUILDING.md](../BUILDING.md) for commands. This guide shows where to change things.

## Project layout

```
src/main/        main process (Node.js): one module per concern
src/preload/     the only bridge to the interface (named IPC calls)
src/shared/      code used by both sides (verified links)
src/renderer/    interface: index.html, styles.css, js/app.js, js/views/*
catalog/         models.json, engines.json, aux-models.json (pinned, with SHA-256)
skills/          built-in skills (SKILL.md folders)
scripts/         build, checks, icon, engine pinning
test/            unit tests, e2e harness, integration tests, fixtures
docs/            website (GitHub Pages)
```

## Adding an IPC call

1. Main: `handle('area:action', (arg) => ...)` in `registerIpc()` in `src/main/main.js`. Validate every argument (`str()` for strings, explicit checks for objects).
2. Preload: add `'area:action'` to `channels` in `src/preload/preload.js`.
3. Interface: `await api['area:action'](arg)`; wrap with `guard()` to show errors as toasts.

Events from main to the interface use `send(channel, payload)` and must be added to `EVENTS` in the preload.

## Adding a model

Add an entry to `catalog/models.json`:

```json
{ "id": "my-model-7b", "name": "My Model 7B", "family": "MyFamily", "tasks": ["chat", "code"],
  "tier": "medium", "params": "7B", "repo": "owner/My-Model-7B-GGUF", "file": "my-model-7b-Q4_K_M.gguf",
  "mmproj": null, "size": 4683073536, "sha256": "<64 hex from the HF API>", "quant": "Q4_K_M",
  "context": 16384, "minRamGB": 8, "recVramGB": 6, "license": "apache-2.0",
  "licenseUrl": "https://huggingface.co/owner/My-Model-7B", "openSource": true, "notes": "Why it is in the catalog." }
```

- `size` and `sha256` must come from `https://huggingface.co/api/models/<repo>?blobs=true` (`siblings[].size`, `siblings[].lfs.sha256`).
- `tasks` drive routing: `chat`, `reasoning`, `math`, `code`, `vision`, `translation`, `long-context`, `tools`, `embedding`.
- `tier` is the smallest hardware tier it suits (`tiny`, `small`, `medium`, `large`). `starter: true` marks the tier's default.
- Vision models need `mmproj`, `mmprojSize`, `mmprojSha256`.
- Only add models whose license you have checked; set `openSource` honestly (OSI licenses only).
- `npm test` validates the catalog shape.

## Adding an online provider

If it speaks the OpenAI chat-completions protocol, add a preset in `PRESETS` in `src/main/providers.js` (`kind: 'openai'`, `base`, `keyUrl`). It then appears in Settings with key storage, model selection, testing and usage tracking. For a different protocol, write a `streamX()` function returning the common result shape (`content`, `reasoning`, `toolCalls`, `usage`) and select it in `Assistant.call()`.

## Adding an agent tool

1. Add a definition to `TOOL_DEFS` in `src/main/tools.js` with a `kind` (`fs_read`, `fs_write`, `command`, `web`, `memory`, `skill`) so the permission system applies.
2. Implement `_<name>(args)` on `ToolRunner`. Resolve paths with `this.resolvePath()`, back up files before writing with `this._backup()`, set `this.tainted = true` and wrap output with `wrapUntrusted()` when it contains outside content.
3. If the kind is new, add it to every mode in `MODES`, to `policyFor()` and to the Custom permission UI in `views/settings.js`.
4. Add tests in `test/core.test.js` for allowed, denied and asked cases.

## Skills

A skill is a folder with a `SKILL.md`:

```markdown
---
name: my-skill
description: One sentence telling the agent when to use it.
---
# Instructions
Step-by-step guidance for the agent...
```

Built-in skills live in `skills/`; users install their own in *Skills and tools*. Enabled skills are listed in the agent's system prompt; the agent loads one with the `use_skill` tool. Skills are text only.

## MCP servers

`src/main/extensions.js` implements an MCP client over stdio (JSON-RPC, newline-delimited): `initialize` → `notifications/initialized` → `tools/list` → `tools/call`. Tools are exposed to the agent as `mcp__<server>__<tool>` with the server's permission (ask/allow/deny). To suggest a server in the UI, add it to `MCP_SUGGESTIONS`. `test/fixtures/mcp-echo.js` is a minimal server for tests.

## Adding a view

1. Create `src/renderer/js/views/<name>.js` exporting `create(tab, app)` that returns `{ el, state?, onShow?, onHide?, dispose?, canClose? }`.
2. Register it in `VIEWS` in `src/renderer/js/app.js` (set `single: true` for one-per-window views) and add a sidebar button in `index.html`.
3. Build DOM with `h()` from `ui.js`: strings become text nodes, never HTML. Use `markdown()` only for model output; it sanitises.

## Updating the engine

`node scripts/pin-engine.js b<build>` pins a llama.cpp release (assets and digests from the GitHub API). Check new flags with `llama-server --help`, run `node test/integration/engine.int.js`, then commit `catalog/engines.json`.

## Tests

- `npm test` — unit tests for downloads (resume, checksum, redirects), GGUF parsing, routing, permissions and prompt-injection defence, undo, research safety, memory and RAG, conversation branches, settings validation, providers, key storage, hardware plans, MCP and skills.
- `test/e2e/smoke.e2e.js` — drives the real app window (development builds only).
- `test/integration/*.int.js` — real downloads and inference on your hardware.
