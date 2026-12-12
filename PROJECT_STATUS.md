# Project status

Updated: 2026-12-12 · Version: 0.1.0 · Maintained so work can resume without losing context.

## Done and verified

| Area | State | Evidence |
|---|---|---|
| Engine manager (llama.cpp b13171, CUDA 13/12, Vulkan, CPU, fallback, 127.0.0.1 + key, idle unload) | done | engine integration test, E2E chat, benchmarks |
| Verified resumable downloader | done | unit tests (resume, checksum, redirects) |
| Hardware detection, tiers, 6 profiles | done | unit tests, real detection on RTX 5060 PC |
| Model catalog (17 models, Apache/MIT), install/remove/verify/benchmark/import/discovery | done | starters re-verified against HF API; Qwen3.5 2B and 9B installed and benchmarked |
| Automatic routing with learned stats | done | unit tests, E2E (Auto) |
| Chat (tabs, branches, attachments, screenshots, private, personas, prompts, export, search, session restore) | done | E2E, manual screenshot review |
| Agent tools + permission modes + taint defence + undo + Stop all | done | unit tests, E2E agent run |
| Research (search providers, SSRF-safe fetch, Deep Research) | done | unit tests, live search + fetch |
| Memory and knowledge folders (hybrid search), encryption at rest | done | unit tests |
| Code editor + git, terminal (ConPTY), browser tabs | done | E2E (terminal command), screenshots |
| MCP client + skills library | done | unit tests with a real stdio MCP server |
| Online providers, encrypted keys, usage/cost, spending limit, offline mode | done (protocol) | unit tests; not tested with real keys |
| Voice input (whisper.cpp) | done | integration test: perfect transcription in 0.9 s |
| Image generation (stable-diffusion.cpp, Z-Image-Turbo / FLUX.2 klein) | done | integration test: correct 512×512 image in 48.5 s (first load) |
| Windows installer, uninstaller, updater config, packaged self-test | done | silent install/uninstall test, `OLLM_SMOKE` |
| Docs, website (docs/), CI, release, CodeQL, Dependabot, templates | done | CI green on Windows + Ubuntu; release v0.1.0 built, self-tested and published by Actions; 47 links checked |
| Crimson integration (Apps → OLLM: verified download with progress, install, start; OLLM in Homepage menus) | done | Crimson 1.7.0 released; live download of OLLM 0.1.0 verified in the Crimson window |
| CRB site navigation (OLLM button on all 19 pages with the shared nav + intro menu) | done | live pages checked, desktop and mobile |

## Decisions (see ARCHITECTURE.md for reasons)
- Electron + plain JS; llama.cpp `llama-server` as child process; engines downloaded per GPU at runtime and pinned by SHA-256.
- JSON files with atomic writes instead of a database.
- Heuristic router; online models never chosen automatically unless allowed.
- Agent asks before acting after untrusted content enters a run.
- Vision projector loaded only when images are present (+67% speed measured).
- Website in `docs/` (GitHub Pages) using the shared CRB stylesheet, intro and navigation.
- Guides in `guides/` (not `docs/`, which is the website).

## Known limitations
- PDF, Word and Excel files are not read yet (text, code and images only).
- Text-to-speech uses system voices; no local TTS model yet.
- Split (multi-file) GGUF models are not supported, so the newest 30B+ models in split form are not in the catalog.
- Installer not code-signed (SmartScreen warning).
- Linux/macOS: runs from source in principle, no installers; voice/image binaries are Windows-only.
- DuckDuckGo keyless search can be rate-limited (falls back to Wikipedia).
- Video, music and 3D generation are not included: no llama.cpp-style local runtime fits consumer PCs yet (see MODELS.md).
- Router is rule-based; quality depends on catalog task tags.

## Next tasks (ordered)
1. PDF/Office text extraction for attachments and knowledge folders.
2. Split-GGUF downloads; add Qwen4-35B-A3B.
3. Kokoro TTS integration.
4. Linux AppImage / macOS dmg in CI.
5. Visual diff review for agent edits; local API endpoint (opt-in).
6. Code signing.

## Open housekeeping
- Dependabot PRs #1–#3 (GitHub Actions version bumps) are open for review.

## Blockers
None for the codebase. Code signing needs a certificate (owner decision). Testing on AMD/Intel GPUs needs that hardware.
