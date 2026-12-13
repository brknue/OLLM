# Testing and benchmarks

Last full run: 2026-12-12, on Windows 11 (10.0.26300), AMD Ryzen 7 8700F (8 cores), 32 GB RAM, NVIDIA GeForce RTX 5060 8 GB (driver 617.42).

## Automated tests

| Suite | Command | Result |
|---|---|---|
| Syntax and catalog checks | `npm run lint` | ok (all main, preload, script and test files; all catalogs parse) |
| Unit tests | `npm test` | **101 / 101 pass** |
| End-to-end (real app window) | `OLLM_E2E=test/e2e/smoke.e2e.js npx electron .` | **33 / 33 pass** (includes Workflows, Second brain, Quick setup, updates, Pause, Focus, AI tools, offline knowledge, MCP list) |
| Model quality | `node test/integration/models.int.js <dataDir> cuda13 --delete-after` | all 14 catalog chat models that fit this PC; see below |
| Workflows end-to-end (real model) | `OLLM_DATA_DIR=<dir with a model> OLLM_E2E=test/e2e/flows.e2e.js npx electron .` | **5 / 5 pass** with Qwen3.5 9B on CUDA (RTX 5060): planner designed 10 steps in 83 s, all ran in 242 s, the answer came back with working Python code and tests. Online agents with API keys were not tested live (no keys); web search, loops and the offline guard are covered by unit tests with a stub search |
| Engine integration (real download + GPU inference) | `node test/integration/engine.int.js` | pass |
| Voice input (Windows speech synthesizer → whisper.cpp) | `node test/integration/media.int.js <dir> stt` | pass: "The quick brown fox jumps over the lazy dog." transcribed exactly in 0.9 s (CPU) |
| Image generation (stable-diffusion.cpp, Z-Image-Turbo Q4_K, Vulkan) | `node test/integration/media.int.js <dir> image` | pass: 512×512 image matching the prompt in 48.5 s including first model load; 6.7 GB download verified |
| Packaged app self-test | `OLLM_SMOKE=1 <packaged app>` | pass on Windows, Linux (AppImage, CI) and macOS (dmg, CI): speech engine, terminal, UI, catalog, engines |
| Engines on this PC | `node test/integration/engine.int.js <dir> vulkan\|cpu` | Vulkan 158 tok/s, CPU-only 132 tok/s (Qwen3 0.6B), CUDA 13 262 tok/s |
| Provider protocols | `node test/integration/providers.int.js` | 8/8: OpenAI and Anthropic protocols against llama-server — streaming, usage, tool calls, tool-result round trip, wrong-key error |
| Speech | `ELECTRON_RUN_AS_NODE=1 npx electron test/integration/speech.int.js` | Kokoro speech transcribed back word for word by whisper; wake phrase detected, unrelated sentence ignored; denoiser runs |
| Video | `node test/integration/create.int.js <dir> video` | Wan 2.2 TI2V 5B: valid WebM (25 frames, 512×320) in 7.7 min on RTX 5060 |
| Music | `node test/integration/create.int.js <dir> music` | ACE-Step 1.5 (CI-built acestep.cpp): valid 20 s MP3 instrumental in 68 s |
| 3D | `node test/integration/create.int.js <dir> model3d` | TRELLIS.2: valid textured GLB (6.2 MB) in 109 s |
| Conversion and fine-tuning | `node test/integration/tune.int.js <dir> <model> finetune` | Q4_0 → Q8_0 in 3 s; fine-tune of Qwen3 0.6B (1 epoch, CPU) in 69 s, loss 0.36 → 0.28, output measurably shifted toward the training text |
| LoRA | adapter test | scale 0 reproduces the base model exactly, scale 1 changes the output |
| Installer | silent install, run, uninstall (see below) | pass |
| Update 0.1.0 → 0.2.0 | installed 0.1.0, Settings > Check for updates > Download and install | pass: verified download, installed in place (uninstall entry 0.2.0), app restarted; found that pages could not scroll and that the update opened the setup wizard (both fixed in 0.2.1) |
| Dependency audit | `npm audit --omit=dev` | 0 vulnerabilities |

### Unit tests cover
- **Downloads:** SHA-256 verification, deletion on mismatch, resume after an interrupted connection (HTTP Range), servers that ignore Range, redirects only to allowed hosts, host allow list (no http, no look-alike domains, no credentials).
- **GGUF:** metadata extraction with a 50,000-entry vocabulary skipped, rejection of non-GGUF and truncated files.
- **Routing:** task classification; specialist preference; fallback to general models; never routing to embedding models; no vision model → no pick.
- **Agent permissions:** read-only denies writes; workspace mode allows inside, denies outside and `../` traversal; ask mode asks and a declined action does nothing; full access still asks for destructive commands; credential files ask; prompt-injection defence (writes ask after a file was read); undo restores edits and removes created files; unique-match edits; invalid/unknown tool calls rejected; untrusted wrapper cannot be closed by content.
- **Research safety:** HTML to text; loopback, private, link-local, CGNAT and IPv4-mapped addresses blocked; non-http schemes blocked.
- **Knowledge:** BM25 ranking, rank fusion, chunking, memory add/search/update/export/import/delete (no duplicate imports), incremental folder indexing skipping `node_modules`.
- **Conversations:** branches, switching, search, export, invalid ids.
- **Settings:** validation, unknown keys ignored, remote http provider URLs rejected, localhost allowed.
- **Providers:** SSE parser (split chunks, multi-line data, comments), OpenAI → Anthropic conversion (images, tool calls, tool results), key store refuses to save without OS encryption and never writes plaintext.
- **Storage:** atomic writes, quarantine of corrupt JSON, encrypted files never replaced when they cannot be decrypted, secret redaction.
- **Hardware:** backend choice for RTX 50 / older NVIDIA / AMD / Intel / CPU, tiers, plans leave a core free, small RAM caps context, battery mode uses no GPU, custom values validated.
- **Extensions:** real MCP stdio server (fixture): start, tool list (invalid names dropped), calls, error results, OLLM environment not leaked to servers, ask/allow/deny through the agent; skills parse, load via tool, disable, install copies text files only.
- **Catalogs and links:** every model, engine and whisper file pinned with SHA-256 on allowed hosts; links only to verified CRB sites and GitHub; the non-existent root site is not linked.

### End-to-end test covers
Boot and welcome dialog; home screen; opening Models, Images, Code, Terminal, Browser, Knowledge & memory, Skills and tools, Activity and Settings without errors; model catalog and hardware shown; a real PowerShell command in the terminal; tabs (new, close with Ctrl+W, reopen with Ctrl+Shift+T, exactly one pane visible); a streamed answer from a local model with route line and sidebar entry; agent mode listing a real workspace folder with the tool block finishing; light and dark themes. Screenshots of every step were reviewed.

### Installer test (this PC)
`OLLM-Setup-0.1.0.exe /S /D=%LOCALAPPDATA%\OLLM-installtest`: exit 0, `OLLM.exe` present, desktop shortcut (OneDrive Desktop) and Start menu shortcut created, uninstall entry registered in HKCU, installed app self-test passed. Uninstall `/S`: exit 0, program, shortcuts and registry entry removed, user data kept (the default answer to "delete your data?" is No).

## Bugs found and fixed in 0.2 testing
11. Chat events that arrived before the run id was known were dropped (new chats lost their id; Team answers did not show) → the page now creates the run id.
12. Electron forbids external buffers, so sherpa-onnx audio failed inside the app → request copies (`enableExternalBuffer: false`).
13. `--lora-scaled FNAME:SCALE` is ambiguous with Windows drive letters → adapters load with `--lora` and scales are set over HTTP.
14. CI tool builds would have used the runner's CPU features (crash risk on other CPUs) → portable builds with runtime CPU variants.
15. pdf.js 6 moved `destroy()` to the loading task → fixed.
16. Unknown model names on the local API returned 500 → 400.

## Bugs found and fixed during testing
1. Engine archives failed to unpack when Git's GNU `tar` came first in PATH (it reads `C:` as a host) → always use Windows' own `System32\tar.exe`.
2. GGUF reader crashed when a skipped array jumped past its read window → clamp the buffer window.
3. DuckDuckGo's HTML endpoint answered with a bot check → switched to the lite endpoint with automatic Wikipedia fallback; OLLM never tries to bypass bot checks.
4. HTML-to-text kept attribute junk when attributes contained `>` → quote-aware tag stripping.
5. Closing the active tab left its view on screen next to the new one → remove the view element on close (E2E now asserts one pane).
6. Agent tool blocks stayed on "running" and could appear twice → the DOM helper silently ignored `dataset` (read-only property); fixed in `h()`, which also repaired download progress bars and message trimming.
7. Encrypted files that could not be decrypted would have been replaced by empty data on the next save → reading now fails loudly and keeps the file.
8. The vision projector was always loaded, wasting video memory → load it only when the conversation has images (see benchmarks: +67% generation speed for Qwen3.5 9B).
9. An inline `onclick` in the interface would have been blocked by the app's own CSP → moved to script.
10. A renderer IPC call could read any file path for dropped files → removed; dropped files are read in the page with FileReader.

## Sleep mode (0.4.0, `test/e2e/sleep.e2e.js`, Qwen3.5 9B on CUDA)

- **Chat:** "Make me a packing list for my trip." with Sleep on: no question back; the AI searched the web and answered in 4 steps with a 3,200-character list and an "Assumptions" section. Earlier attempts found and fixed three problems: Auto picked the 2B model, which asked five questions (Sleep mode now routes to a stronger model and repeats the instruction after the user's message, and an answer that still asks gets one automatic "I am away" reply); the AI wasted steps on file tools it may not use (chat Sleep mode now offers only allowed tools); the keyless web search returned mostly Wikipedia hits (unchanged; SearXNG or Brave Search in Settings gives better results).
- **Workflow:** in a temporary folder the agents created `hello.py` and `README.md` and deleted `draft.txt`, with no questions or confirmations (22-28 s at Rabbit). The Windows confirmation is auto-accepted only in development test runs.
- **Hard limits (unit tests):** disk formatting/partitioning, boot configuration, deleting a whole drive or Windows/Program Files/Users, shutdown and credentials files are refused even in Sleep mode; deleting repositories and folders, force-pushing, `gh repo delete` and installs are allowed.

## Speed levels (0.3.1, RTX 5060 + Qwen3.5 9B / 2B, a game running on the GPU)

Real runs of the prime-checker workflow: **Rabbit 44 s** (10 s planning, 34 s running, 7 steps) and **Fast 11 min** (36 s planning, 10.6 min running, 9 agents with two self-reviews each); both passed all 7 checks. The estimate formula was calibrated on the Fast run. Estimated on this PC: Rabbit ~25 s, Ultra fast ~3 min, Fast ~8 min, Mid ~25 min, Slow ~1.2 h, Ultra slow ~2.7 h, Snail ~3.9 h (Snail trims to one draft per agent to stay under its 5-hour cap). Slow to Snail were not run to completion.

## Model quality check (0.3, `test/integration/models.int.js`, RTX 5060 8 GB, 32 GB RAM, CUDA 13)

Every catalog chat model that fits this PC was downloaded (SHA-256 verified), loaded and asked: a plain question with hidden thinking off (17 × 23), a workflow design as structured JSON that must pass OLLM's repair and validation, and two If-step judgements (a bug report must be "yes", a clean report "no"). Speeds are generation speed on a short answer **while a game (Roblox) and other apps were using the GPU**, so they are lower than on an idle PC; Kimi reached 30 tok/s on an idle GPU in the 0.2.2 benchmark.

| Model | Size | Plain answer | Workflow JSON | If judge | Speed (GPU busy) |
|---|---|---|---|---|---|
| Qwen3.5 0.8B | 0.5 GB | wrong (501) | invalid | ok | 150 tok/s |
| Qwen3.5 2B | 1.3 GB | ok | ok, 6 steps, 2 If steps, loops | ok | 113 tok/s |
| Qwen3.5 4B | 3.4 GB | ok | ok, 7 steps, 2 If steps, loop | ok | 64 tok/s |
| Gemma 4 E4B | 5.0 GB | ok | ok, 5 steps, If step, loop | ok | 47 tok/s |
| Qwen3.5 9B | 6.5 GB | ok | ok, 6 steps | ok | 27 tok/s (50 on long answers) |
| Ornith 1.5 9B (coding) | 5.8 GB | ok | ok, 5 steps | ok | 48 tok/s |
| Gemma 4 12B | 7.3 GB | ok | ok, 6 steps, If step, loop | ok | 13 tok/s (partly on CPU) |
| Hy-MT3 1.8B (translation) | 1.3 GB | ok, translation ok | ok | **wrong** | 48 tok/s |
| Hy-MT3 7B (translation) | 5.1 GB | ok, translation ok | ok, If step, loop | ok | 16 tok/s |
| GLM-OCR (reads images) | 1.4 GB | ok | not tested (image model) | not tested | 185 tok/s |
| Qwen3.6 35B-A3B | 21.2 GB | ok | ok, 5 steps, If step, loop | ok | 4 tok/s* |
| Ornith 1.5 35B-A3B (coding) | 21.7 GB | ok | ok, 7 steps, If step, loop | ok | 5 tok/s |
| Qwen3.8 27B | 20 GB | ok | ok, 6 steps, If step, loop | ok | 3 tok/s |
| Kimi Linear 48B-A3B | 22.7 GB | ok | ok (after the fixes below) | ok | 15 tok/s |

What the check changed in OLLM:
- General agents, planners and If judges now use only chat/reasoning/code models: translation-only and image-only models (Hy-MT3 1.8B judged both reports "yes") act only as specialists. Qwen3.5 0.8B is never chosen by a speed level when a bigger model is installed.
- *Split GPU/CPU models (here the 20-22 GB ones) now run with one slot: extra parallel slots took GPU memory from their layers (Qwen3.6 35B-A3B was tested with 3 slots before this fix).
- llama.cpp enforces the JSON schema for Qwen and Gemma (tested: an out-of-schema value is replaced), but not for Kimi Linear, which sometimes wrote broken JSON (a stray `{"`, `source`/`target` or `id`/`next` connections, unescaped backslashes). The parser now tolerates these and recovers steps one by one, so Kimi's own designs are used.
- Parallel slots measured with Qwen3.5 9B (3 requests): 1 slot 12.4 s, 2 slots 8.5 s (1.4× faster), 3 slots 29 s (model pushed off the GPU). OLLM now picks 2 on this PC.

## Benchmarks (OLLM benchmark, 200-token answer, CUDA 13 engine)

| Model | Profile | Load | Prompt tok/s | Generation tok/s |
|---|---|---:|---:|---:|
| Qwen3 0.6B Q4_0 | Balanced | 2.1 s | 1026 | 262 |
| Qwen3.5 2B Q4_K_M | Balanced | 1.7 s | 565 | 222 |
| Qwen3.5 2B | Maximum Performance | 1.6 s | 578 | 222 |
| Qwen3.5 2B | Low Resource | 1.6 s | 627 | 222 |
| Qwen3.5 2B | Battery Saver (CPU only, 3 threads) | 1.7 s | 115 | 36 |
| Qwen3.5 9B Q4_K_M (text) | Balanced | 3.3 s | 371 | 70 |
| Qwen3.5 9B (text) | Maximum Performance | 3.3 s | 390 | 70 |
| Qwen3.5 9B (text) | Low Resource (keeps 2 GB VRAM free) | 4.5 s | 277 | 57 |
| Qwen3.5 9B (text) | Battery Saver (CPU only) | 2.5 s | 27 | 9 |
| Qwen3.5 9B + vision projector | Balanced | 6.6 s | 184 | 42 |
| Qwen3.5 9B + vision projector | Maximum Performance | 4.1 s | 235 | 57 |

Downloads through OLLM's verified downloader on this connection: Qwen3.5 9B (6.6 GB incl. projector) in 177 s, including SHA-256 verification. The packaged app's interface bundle is 1.16 MB; the installer is 123 MB.

## Not verified (no hardware or not run)
- AMD and Intel GPUs themselves: the Vulkan engine (their path) and the CPU-only engine were both verified on this PC, but not on that hardware. CPU-only PCs with little RAM, Windows 10, ARM64 Windows.
- Linux and macOS beyond the packaged self-test in CI (no desktop testing on those systems); video, music and 3D components are Windows-only.
- FLUX.2 klein 4B image model (Z-Image-Turbo was tested), larger Whisper models (base was tested).
- Online providers with real cloud keys (no keys available). Both wire protocols were verified end to end against a real server (llama-server); the connection test in Settings checks a real key.
- Auto-update from one published version to the next (needs two releases).
- Very large knowledge bases (tens of thousands of files) and multi-hour agent runs.
- Memory usage over long sessions was observed only informally.
