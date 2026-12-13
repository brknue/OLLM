# Project status

Updated: 2026-12-13 · Version: 0.5.1 · Maintained so work can resume without losing context.

## Done and verified

| Area | Evidence |
|---|---|
| Engine (llama.cpp b13171: CUDA 13/12, Vulkan, CPU, fallback, 127.0.0.1 + key, idle unload) | integration tests on CUDA 13, Vulkan and CPU-only; E2E |
| Model library, routing, downloads, hardware profiles | unit tests, benchmarks (Qwen3.5 2B/9B) |
| Chat, agent + permissions, research, memory/RAG, code, terminal, browser | 52 unit tests, 23 E2E checks |
| PDF / Word / Excel / PowerPoint / OpenDocument reading | unit tests (generated documents, zip-bomb guard); real arXiv PDF |
| Model comparison button | E2E (button present); backend used since 0.1 |
| Local OpenAI-compatible API (opt-in) | unit test (keys, Origin refusal, auto routing); E2E against the real engine |
| Speech: Kokoro TTS, voice conversation (VAD + whisper), wake word, denoiser | integration test: Kokoro output transcribed word for word, wake phrase detected, negative case ignored |
| Video (Wan 2.2 TI2V 5B), 3D (TRELLIS.2), images | integration tests produced a valid WebM and a textured GLB |
| Music (ACE-Step 1.5 via CI-built acestep.cpp) | integration test: valid 20 s MP3 in 68 s |
| Automations: workflow builder, scheduler, multi-agent Team | unit tests (ordering, cycles, parallel runs, schedules, scheduler results); E2E (template run, Team answer) |
| LoRA adapters, conversion, fine-tuning | LoRA scale test; Q4_0 → Q8_0; 0.6B fine-tune on CPU with falling loss |
| CrbHub features: tracker blocking, HTTPS-only, cookie stripping, banner hiding, Panic, DNS/website tools | unit tests; live inspection of github.com; E2E Panic |
| Multi-source keyless search with back-off and cache | unit test; live queries |
| Linux AppImage and macOS dmg | CI builds with packaged self-test |
| CI tool builds (acestep.cpp, llama-finetune) from pinned source | `tools-2026.12.1` release with SHA-256 sums |
| Provider protocols (OpenAI + Anthropic) | 8/8 checks against llama-server |
| Auto-update | 0.1.0 updated itself to 0.2.0 in place on this PC |
| 0.5 models (Qwen4 35B-A3B, PaddleOCR-VL, Arctic Text2SQL, FutureCAD, Sweep Next-Edit, Qwen3 Reranker, CodeRankEmbed) | each run live on llama.cpp b13171 CUDA 13 (RTX 5060 8 GB); Qwen4 12.9 tok/s, Arctic 83 tok/s, Sweep 210 tok/s; OCR read a test invoice exactly |
| AI tools (CrispASR: Qwen3-ASR, Chatterbox V3, HTDemucs, Basic Pitch; DeepFilterNet3; Real-ESRGAN; RIFE) | installed and run through the real code paths; TTS → ASR round trip, exact MIDI notes, 4 stems, 4x upscale, in-between frames |
| Python toolbox, CadQuery, Blender, PptxGenJS | live: SymPy/pandas/docx/xlsx/pdf, FutureCAD text → STEP/STL, Blender monkey → GLB, 1-slide deck |
| Focus, Optimize, Pause, Ultra panic, offline Wikipedia | unit tests + live on Windows (priorities lowered and restored, process freeze/resume, power plan and GPU preference undo, Kiwix search/read offline); E2E 29/29 |

## Decisions
- New native capabilities run as separate, pinned, checksummed programs (sd.cpp, trellis.cpp, acestep.cpp, whisper.cpp, llama.cpp tools) or one in-process Apache library (sherpa-onnx). Tools without trustworthy binaries are built by OLLM's own CI from pinned commits.
- Fine-tuning follows llama.cpp's training example: FP32, CPU, small models; LoRA training will follow when llama.cpp ships it.
- Multi-agent collaboration is built on the same engine as workflows (planner → parallel workers → reviewer → writer).
- CrbHub code adapted under Apache-2.0 by the same author (see NOTICE).
- The page creates chat run ids (fixes an event race).

## Known limitations
- MOSS-SoundEffect needs ~7.5 GB of graphics memory; on 8 GB cards OLLM runs its text encoder on the CPU (slow).
- Wan 2.2 A14B, GLM-5.2 and DeepSeek V4 Pro were not run (too large for the test PC); BiRefNet, SAM 2.1, Grounding DINO, Depth Anything 3, DWPose, Video Depth Anything, TRELLIS-alternatives Pixal3D/TripoSR/SkinTokens, StarVector, GLiNER2, Chronos-3, Granite Embedding Vision R2 and Wan Animate are reached through ComfyUI/Wan2GP or not integrated yet (no tested Windows runtime).
- FutureCAD's B-Rep grounding selectors (filletQ/chamferQ/shellQ) need its grounding server and are not included.
- Video, music and 3D components are prebuilt for Windows only.
- Video is slow on 8 GB GPUs (minutes per second of video).
- Fine-tuning is CPU-only and limited to roughly 1B-parameter models; one epoch shifts behaviour but does not reliably teach new facts.
- The 3D bundle includes Meta's DINOv3 encoder (license with use restrictions).
- Installers are not code-signed; macOS builds are not notarized (auto-update on macOS needs signing).
- AMD and Intel GPUs are untested on real hardware (the Vulkan path they use is verified).
- Online providers were verified at the protocol level, not with real cloud keys.

## Next tasks
See ROADMAP.md (split GGUF downloads, signing, cross-platform media tools, GPU LoRA training, diff review, 3D preview).

## Blockers
Code signing needs certificates (owner decision). AMD/Intel GPU testing needs that hardware. Real-key provider tests need the owner's keys.
