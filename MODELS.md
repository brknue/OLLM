# OLLM model research (verified 2026-12-12)

Everything below was checked against live sources on 2026-12-12: the Hugging Face API (`/api/models/<repo>?blobs=true` for file names, sizes and `lfs.sha256`; `cardData.license` for licenses), model cards (`/raw/main/README.md`), LICENSE files, and the GitHub releases API. Benchmark numbers are **vendor-reported** figures copied from the linked model cards. They are not independent leaderboard results, and different vendors use different harnesses, so compare them within one card rather than across cards.

Machine-readable output:
- `catalog.json`: 17 GGUF entries for `llama-server`.
- `aux-models.json`: whisper.cpp models and Windows binaries, stable-diffusion.cpp Windows binaries, two Apache-2.0 image-model bundles, and two TTS options.

## Licensing at a glance

| Bucket | Meaning | Models in the catalog |
|---|---|---|
| **Open source (OSI license)** `openSource: true` | Apache-2.0 / MIT, with no field-of-use restrictions | Qwen3.5 0.8B/2B/4B/9B, Qwen3.6-35B-A3B, Qwen3.8-27B, Qwen2.5-Coder-1.5B, Qwen3-Embedding-0.6B (Apache-2.0); **Gemma 4 E4B/12B and EmbeddingGemma 2 (Apache-2.0)**; Hy-MT3 1.8B/7B (Apache-2.0 per LICENSE.txt, which adds no restrictions); GLM-OCR, Ornith 1.5 (MIT); nomic-embed v1.5 (Apache-2.0) |
| **Open weights with restrictions** `openSource: false` | Custom licenses with use, size or region limits | None in the catalog. Rejected for this reason: Qwen3.8-Flash-Next (`qwen-community-1.0`), LiquidAI LFM2.5 (`lfm1.0`), Gemma 3 / EmbeddingGemma-300m (`gemma`), Llama 3.x (`llama`), Qwen-Image-2.1 (`qwen-research`), FLUX.2-dev / FLUX.3 Klein (BFL non-commercial / "flux-kommunity"), LTX-2.5 (community license), MiniMax-H3-Image, Hunyuan3D-2.1 (`tencent-hunyuan-community`), YuE2 (CC-BY-NC) |

Notes on specific licenses:
- **Gemma 4 is Apache-2.0.** This is a change from Gemma 1–3, which used the restrictive Gemma Terms. The model cards declare `license: apache-2.0`, and https://ai.google.dev/gemma/docs/gemma_4_license is the Apache 2.0 text. The older `google/embeddinggemma-300m` is still under the `gemma` license, so the catalog uses EmbeddingGemma **2** instead.
- **Ornith 1.5** (ornith-ai) declares `license: mit` in its card metadata, but the repo has **no LICENSE file**: the card's `license_link` points to a file that returns 404. It is a fine-tune of Apache-2.0 Qwen3.5/3.6. I set it to MIT as declared. Keep an eye on it, or swap in the Qwen base model if you need a LICENSE file on record.
- **Tencent Hy-MT3**: `LICENSE.txt` says "licensed under Apache-2.0 … does not impose any additional restrictions". That differs from older Tencent Hunyuan licenses, which excluded the EU, UK and South Korea.

## Starters (one per tier)

| Tier | Target PC | Starter | File | Why |
|---|---|---|---|---|
| tiny | ~4 GB RAM, no GPU | **Qwen3.5 2B** Q4_K_M | 1.28 GB | Best quality in the size class: MMLU-Pro 66.5, IFEval 78.6 (thinking), 201 languages |
| small | 8 GB RAM / ≤4 GB VRAM | **Qwen3.5 4B** Q4_K_M + mmproj | 3.03 GB + 0.37 GB | MMLU-Pro 79.1, GPQA-D 76.2, MMMU 77.6, OCRBench 85.0; native vision |
| medium | 16 GB RAM / 6–8 GB VRAM | **Qwen3.5 9B** Q4_K_M + mmproj | 5.63 GB + 0.92 GB | MMLU-Pro 82.5, GPQA-D 81.7, IFEval 91.5, MMMU 78.4, 262K native context |
| large | 32 GB+ RAM / 12 GB+ VRAM | **Qwen3.6 35B-A3B** Q4_K_M + mmproj | 20.5 GB + 0.61 GB | MoE with 3B active, so it stays fast with experts on CPU (`--n-cpu-moe`); MMLU-Pro 85.2, GPQA 86.0, SWE-bench Verified 73.4 |
| embedding | any | **Qwen3-Embedding-0.6B** Q8_0 | 0.64 GB | MTEB multilingual 64.33; official Qwen GGUF |

`context` in catalog.json is a **recommended default `-c` for that tier**, not the model's maximum. Native maximums are much larger: 262K for Qwen3.5/3.6/3.8, 128K for Gemma 4 E4B and 256K for Gemma 4 12B. Allocating them would exhaust RAM because the KV cache grows with context. `minRamGB`/`recVramGB` are my estimates: file + mmproj + KV cache at the default context + OS headroom. They are not vendor figures.

---

## Chat (general)

Sources: [Qwen3.5-9B card](https://huggingface.co/Qwen/Qwen3.5-9B) (its table covers 9B and 4B), [Qwen3.5-0.8B card](https://huggingface.co/Qwen/Qwen3.5-0.8B) (covers 2B and 0.8B), [Gemma 4 card](https://huggingface.co/google/gemma-4-E4B-it), [Qwen3.6-35B-A3B card](https://huggingface.co/Qwen/Qwen3.6-35B-A3B), [Qwen3.8-27B card](https://huggingface.co/Qwen/Qwen3.8-27B), [Inkling 2 Mini card](https://huggingface.co/thinkingmachines/Inkling-2-Mini), [Qwen4-35B-A3B card](https://huggingface.co/Qwen/Qwen4-35B-A3B).

| Model | License | Q4 file | MMLU-Pro | GPQA-D | IFEval | Verdict |
|---|---|---|---|---|---|---|
| Qwen3.5-0.8B | Apache-2.0 | 0.53 GB | 42.3 (thinking) | 11.9 | 44.0 | **Chosen** as the <1 GB router/simple-task model |
| Qwen3.5-2B | Apache-2.0 | 1.28 GB | 66.5 | 51.6 | 78.6 | **Chosen**, tiny starter |
| Qwen3.5-4B | Apache-2.0 | 3.03 GB | 79.1 | 76.2 | 89.8 | **Chosen**, small starter |
| Gemma 4 E4B | Apache-2.0 | 4.98 GB | 69.4 | 58.6 | – | **Chosen** as the multilingual alternative (MMMLU 76.6); weaker than Qwen3.5-4B and larger on disk because of per-layer embeddings |
| Qwen3.5-9B | Apache-2.0 | 5.63 GB | 82.5 | 81.7 | 91.5 | **Chosen**, medium starter |
| Gemma 4 12B | Apache-2.0 | 7.12 GB | 77.2 | 78.8 | – | **Chosen** as the medium alternative (LCB v6 72.0, MMMLU 83.4) |
| GPT-OSS-20B | Apache-2.0 | 12.1 GB (MXFP4) | 74.8 | 71.5 | 88.2 | Rejected: twice the size of Qwen3.5-9B and behind it on every row of Qwen's comparison table |
| Qwen3.6-35B-A3B (MoE) | Apache-2.0 | 20.5 GB | 85.2 | 86.0 | – | **Chosen**, large starter |
| Qwen3.8-27B (dense) | Apache-2.0 | 19.4 GB | – | 89.2 | – | **Chosen** as the large reasoning model (see Reasoning) |
| Gemma 4 26B-A4B (MoE) | Apache-2.0 | 14.6 GB (Q4_0, ggml-org) | 82.6 | 82.3 | – | Rejected: behind Qwen3.6-35B-A3B everywhere, and SWE-bench Verified is only 17.4 vs 73.4 (Qwen3.6 card) |
| Qwen4-35B-A3B (MoE, 2026-12-03) | Apache-2.0 | **33 GB, split into 3 files** | (image-only benchmark chart) | | | **Deferred.** It adds 20B n-gram embedding params, so Q4_K_M totals ~33 GB. Every GGUF repo (ggml-org, unsloth) ships it as multi-part files, and the catalog schema has a single `file`. Add it once the app supports split GGUFs and 48 GB RAM machines |
| Inkling 2 Mini (26B, Thinking Machines) | Apache-2.0 | ggml-org has only Q8_0/BF16 | MMMU-Pro 74.9, LongBench v2 66.9 | | | Deferred: no Q4_K_M in ggml-org, and the card warns non-English output is weaker. Worth revisiting for long context |
| Qwen3.8-Flash-Next (180B) | qwen-community-1.0 | – | | | | Rejected: restrictive license and too large |
| LFM2.5-1.2B / 24B-A2B | lfm1.0 (custom) | | | | | Rejected: not OSI |

## Kimi (Moonshot AI)

| Model | Size | License | Local on a PC? |
|---|---|---|---|
| Kimi K3 / K3.1-Pro (2026) | ~2.8T parameters (MoE) | Modified MIT ("other") | No: even 1-bit quantizations need hundreds of GB. Available in OLLM through the **Moonshot (Kimi)** online provider with your key |
| Kimi K2.5 / K2.6 / K2.7-Code | ~1T parameters (MoE) | Modified MIT | No, same reason |
| **Kimi Linear 48B-A3B Instruct** | 48B total, 3B active | **MIT** | **Yes: chosen.** llama.cpp supports the `kimi-linear` architecture; `bartowski/moonshotai_Kimi-Linear-48B-A3B-Instruct-GGUF` Q3_K_M (22.7 GB) fits 32 GB RAM + 8 GB VRAM, with experts spread across GPU and CPU by `--fit` |
| Kimi-VL-A3B-Thinking-2506 | 16B (3B active) | MIT | Yes (vision); not added because Qwen3.5 4B/9B already cover vision with smaller downloads |
| Kimi-Dev-72B | 72B dense (Qwen2 base) | MIT | Too slow on consumer hardware |

## Reasoning

All current Qwen3.5+/Gemma 4 models are hybrid "thinking" models, so a separate reasoning model only pays off at the top end.
- **Chosen: Qwen3.8-27B** (`ggml-org/Qwen3.8-27B-GGUF`, 19.4 GB). GPQA-D 89.2, LiveCodeBench v6 90.3, SWE-bench Pro 61.7, Terminal-Bench 2.1 73.0 ([card](https://huggingface.co/Qwen/Qwen3.8-27B)). It is dense, so it needs ~24 GB VRAM to be fast. On 12 GB it works with partial offload but slowly, which is why the large starter is the MoE model instead.
- On medium PCs, Qwen3.5-9B in thinking mode is the reasoning model (HMMT Feb-25 83.2, GPQA-D 81.7).
- Rejected: DeepSeek-R1 distills (2025, superseded), and GPT-OSS-20B (see above).

## Math

No distinct math model is worth shipping. The dedicated GGUF math models on HF are Qwen2.5-Math, Mathstral and InternLM2-Math, all from 2024, and current general thinking models far exceed them. Qwen3.5-4B scores HMMT Feb-25 74.0 and Qwen3.5-9B scores 83.2. Qwen3.6-35B-A3B scores AIME26 92.7 and HMMT Feb-26 83.6 ([cards](https://huggingface.co/Qwen/Qwen3.6-35B-A3B)). The catalog tags the Qwen3.5/3.6/3.8 entries with `math` instead.

## Code

| Model | License | File | Benchmarks (card) | Verdict |
|---|---|---|---|---|
| Qwen2.5-Coder-1.5B **base** | Apache-2.0 | 1.65 GB Q8_0 (ggml-org) | – | **Chosen** for FIM autocomplete. It is still ggml-org's reference model for llama.vscode/llama.vim, and newer small models are instruct/thinking models without FIM training. Note that Qwen2.5-Coder-**3B** uses the restrictive `qwen-research` license |
| Ornith-1.5-9B | MIT (see license note) | 5.78 GB | SWE-bench Verified 70.6 (base Qwen3.5-9B: 53.2), SWE-bench Pro 47.5, Terminal-Bench 2.1 46.2, GPQA-D 86.4 ([card](https://huggingface.co/ornith-ai/Ornith-1.5-9B)) | **Chosen**, medium coding |
| Ornith-1.5-35B-A3B | MIT (see license note) | 21.7 GB | MoE coding fine-tune of Qwen3.6-35B-A3B | **Chosen**, large coding |
| Qwen3-Coder-30B-A3B | Apache-2.0 | 18.0 GB (Q4_K_M, ggml-org) | July 2025 | Rejected: superseded by Qwen3.6-35B-A3B (SWE-bench Verified 73.4) and Ornith 1.5 |
| Qwen3-Coder-Next (80B-A3B) | Apache-2.0 | ~45 GB at Q4 (estimate from 80B params) | | Rejected: too large for 32 GB |
| Devstral-Small-2-24B | Apache-2.0 | ~14 GB | | Rejected: dense 24B, and slower on 12 GB VRAM than a 3B-active MoE |
| Community "Tiel-Coder", "KAT-Coder" etc. | mixed | | | Rejected: unknown provenance and uncensored merges |

## Vision (VLM)

Qwen3.5 and Gemma 4 are natively multimodal, so the chat starters double as vision models. They need `--mmproj`, and the catalog includes the mmproj file.
- Small: **Qwen3.5-4B + mmproj Q8_0** (ggml-org). MMMU 77.6, MMMU-Pro 66.3, OCRBench 85.0, VideoMMMU 74.1.
- Medium: **Qwen3.5-9B + mmproj BF16** (lmstudio-community; ggml-org has no 9B repo). MMMU 78.4, OCRBench 89.2. Alternative: **Gemma 4 12B** with a 175 MB mmproj (MMMU-Pro 69.1, MATH-Vision 79.7).
- Large: Qwen3.6-35B-A3B and Qwen3.8-27B, each with an mmproj Q8_0.
- Rejected: Qwen3-VL-8B (Oct 2025, superseded by Qwen3.5's native vision) and Qwen2.5-VL (2025).
- mmproj caution: unsloth names every projector `mmproj-F32.gguf`, so store each model in its own folder. Always pair an mmproj with the model it was built for. All catalog pairs come from the same repo.

## OCR

- **Chosen: GLM-OCR (0.9B, MIT)**, `ggml-org/GLM-OCR-GGUF` (Q8_0 0.95 GB + mmproj 0.48 GB). The card claims OmniDocBench v1.5 94.62, #1 overall ([card](https://huggingface.co/zai-org/GLM-OCR)). Its full layout pipeline also uses PP-DocLayoutV3 (Apache-2.0), which is not part of the GGUF.
- Alternatives seen on HF: MiniCPM-OCR 1.0, surya-ocr 2.5, dots.ocr and DeepSeek-OCR (all with GGUFs). I did not verify their licenses or llama.cpp support for this report. Qwen3.5-9B (OCRBench 89.2) covers general screenshot/photo OCR.

## Embeddings

| Model | License | File | MTEB | Verdict |
|---|---|---|---|---|
| Qwen3-Embedding-0.6B | Apache-2.0 | 0.64 GB Q8_0 (official Qwen) | Multilingual 64.33, Eng v2 70.70, 1024-dim, 32K ([card](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B)) | **starterEmbedding**. Use `--embedding --pooling last` and an instruction prefix on queries |
| EmbeddingGemma 2 | Apache-2.0 | 0.31 GB Q8_0 (ggml-org) | Multilingual v2 61.36, code 78.68, 768-dim, 8K ([card](https://huggingface.co/google/embeddinggemma-2)) | **Chosen** as the smaller/code alternative. An optional mmproj (0.55 GB) enables image/audio embeddings |
| nomic-embed-text-v1.5 | Apache-2.0 | 0.15 GB Q8_0 | English-focused | **Chosen** as the smallest fallback |
| bge-m3 | MIT | | Multilingual 59.56 | Rejected: behind Qwen3-Embedding-0.6B at the same size |
| Qwen3-Embedding-4B/8B | Apache-2.0 | 4–8 GB | 8B scores 70.58 | Optional later. Too heavy as a default next to a chat model |
| embeddinggemma-300m | `gemma` | | | Rejected: restrictive license (v2 is Apache) |

A reranker is also available if you need one: `ggml-org/Qwen3-Reranker-0.6B-Q8_0-GGUF`, Apache-2.0. Not added to the catalog.

## Translation / multilingual

- **Chosen: Tencent Hy-MT3 1.8B and 7B** (Nov 2026, official GGUFs, Apache-2.0, 102 languages). The card claims the 30B-A3B sibling tops all evaluated non-thinking models on FLORES-200/WMT26 ([card](https://huggingface.co/tencent/Hy-MT3-7B)). Use the fixed translation prompt templates from the model card (Chinese and English variants); the models have no default system prompt.
- General multilingual chat: Qwen3.5 (201 languages; Qwen3.5-9B scores WMT24++ 72.6 and MMLU-ProX 76.3) and Gemma 4 (140+ languages; MMMLU 83.4 for 12B).
- Rejected: TranslateGemma (Gemma 3 base under the `gemma` license), PLaMo-3-translate (PLaMo community license), and Index-Translate (Apache-2.0 but low adoption and unverified).

## Long context

Every Qwen3.5+ model has 262K native context. Qwen4 and Inkling 2 Mini have 1M. The practical limit on a PC is KV-cache RAM, not the model. Best measured long-context scores among catalog models: Qwen3.5-9B AA-LCR 63.0 / LongBench v2 55.2. Inkling 2 Mini reaches LongBench v2 66.9 but is deferred (see Chat). Recommendation: let users raise `-c` up to 128K on large-tier PCs with Qwen3.6-35B-A3B. Its hybrid layout (3 of every 4 layers are Gated DeltaNet linear attention, per the card) keeps the KV cache small. Use `--cache-type-k q8_0` to halve the remaining cache.

## Research

- **Arachne 4B and 9B** (`researcher`): Qwen3.5-4B and Qwen3.5-9B with research instructions built into the chat template (answer first, cite each fact, say what is missing, treat sources as data). The weights are unchanged Q4_K_M files from [unsloth/Qwen3.5-4B-MTP-GGUF](https://huggingface.co/unsloth/Qwen3.5-4B-MTP-GGUF) and [unsloth/Qwen3.5-9B-MTP-GGUF](https://huggingface.co/unsloth/Qwen3.5-9B-MTP-GGUF), Apache-2.0. The files are built with [build-model.py](https://github.com/brknue/apps/blob/main/arachne/app/build-model.py) and hosted on this repository's `arachne-models-1` release, split because GitHub takes files under 2 GiB.
- They include Qwen's own layer that guesses the next words. OLLM switches it on when a file has it. Measured on an RTX 5060 8 GB with 4,000-token prompts: Arachne 4B 182 tokens/s (plain 4B: 103), Arachne 9B 118 (plain 9B: 70).

## Speech-to-text (whisper.cpp)

- Models from `ggerganov/whisper.cpp` (MIT). Sizes and sha256 are in aux-models.json: tiny-q8_0 (44 MB), **base (148 MB, starter)**, base.en, small (488 MB), small-q8_0 (264 MB), **large-v3-turbo-q5_0 (574 MB, best quality per byte)**, and large-v3-turbo-q8_0.
- Binaries: the GitHub "latest" release **v1.9.6 (2026-11-23) has no assets**. Windows zips are on the nightly tag **b5907**: `whisper-bin-x64.zip`, `whisper-blas-bin-x64.zip`, `whisper-bin-win-cuda-12.4.0-x64.zip`, `whisper-bin-win-cuda-11.8.0-x64.zip`, `whisper-bin-Win32.zip` and `whisper-blas-bin-Win32.zip`, plus ARM64 builds. All have GitHub sha256 digests. No Windows Vulkan zip is published.
- Alternatives: **Qwen3-ASR 0.6B/1.7B** (Apache-2.0) ships as official `ggml-org/Qwen3-ASR-*-GGUF` for llama.cpp audio input. That could remove the whisper dependency later, but it is untested here. NVIDIA Parakeet TDT 0.6B v3 is CC-BY-4.0 (attribution required, not OSI-code-style) and needs a different runtime.

## Text-to-speech (local, Windows)

| Option | License | Download | Notes |
|---|---|---|---|
| **Kokoro-82M** | Weights Apache-2.0 ([hexgrad/Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M)); [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) runtime MIT | `onnx-community/Kokoro-82M-v1.0-ONNX`: `onnx/model_quantized.onnx` (92 MB) + `voices/*.bin` (sha256 from HF in aux-models.json); or GitHub `model-files-v1.0` (`kokoro-v1.0.int8.onnx`, `voices-v1.0.bin`, no digests published) | **Recommended.** Best quality for its size, real-time on CPU via ONNX Runtime (Node: `onnxruntime-node`). Phonemization needs espeak-ng, which is **GPL-3.0**. Run it as a separate process/DLL, or use the misaki G2P library (license not re-verified here) |
| **Piper** | Engine MIT ([rhasspy/piper](https://github.com/rhasspy/piper), **archived**; last release `2023.11.14-2` with `piper_windows_amd64.zip`); successor [OHF-Voice/piper1-gpl](https://github.com/OHF-Voice/piper1-gpl) is **GPL-3.0**. Voices: [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices) repo is MIT, but **each voice's dataset license differs** | Engine zip from GitHub (no digest); voices from HF with sha256 | Fastest and smallest, with many languages. Check each voice's MODEL_CARD: `en_US-lessac-medium` uses the Blizzard-2013 dataset license (research terms). Prefer voices trained on CC0/CC-BY data for redistribution |
| Qwen3-TTS 1.7B | Apache-2.0 ([Qwen/Qwen3-TTS-12Hz-1.7B-Base](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-Base)); GGUF at `ggml-org/Qwen3-TTS-12Hz-1.7B-Base-GGUF` | HF | Higher quality and voice cloning, but heavier, and I did not verify runtime support in released llama.cpp binaries. Watch this one |
| VoxCPM2 | Apache-2.0; `ggml-org/VoxCPM2-GGUF` | HF | Same status as Qwen3-TTS |
| Chatterbox | MIT | HF | PyTorch only. Poor fit for a native Windows bundle |

## Image generation (stable-diffusion.cpp, MIT)

Binaries: latest release `master-1226-8dfbec8` (2026-12-11). Windows assets: `sd-master-8dfbec8-bin-win-cpu-x64.zip`, `…-win-vulkan-x64.zip` (recommended default), `…-win-cuda12-x64.zip` + `cudart-sd-bin-win-cu12-x64.zip`, and `…-win-rocm-10.1.0-x64.zip`. All have sha256 digests (aux-models.json). Tags roll with every master build, so pin the tag in the app.

| Model | License | sd.cpp | Verdict |
|---|---|---|---|
| **Z-Image-Turbo (6B)** | Apache-2.0 | Yes. Docs say it runs on 4 GB VRAM. Components: `leejet/Z-Image-Turbo-GGUF` Q4_K (3.86 GB) + FLUX VAE (`Comfy-Org/z_image_turbo` `ae.safetensors`, ungated) + Qwen3-4B-Instruct-2507 Q4_K_M as `--llm`; 8 steps | **Chosen** (default) |
| **FLUX.2 [klein] 4B** | Apache-2.0 | Yes. `leejet/FLUX.2-klein-4B-GGUF` Q4_0 (2.46 GB) + FLUX.2 VAE (`Comfy-Org/flux2-klein-4B`, ungated) + Qwen3-4B Q4_K_M; 4 steps; also does reference editing | **Chosen** (smaller and faster, with editing) |
| FLUX.1-schnell (12B) | Apache-2.0 | Yes | Rejected: much larger, and the BFL repo is gated (click-through). Superseded by the two above |
| FLUX.2 klein 9B / FLUX.2-dev / FLUX.3 Image Klein | Non-commercial / "flux-kommunity" | Yes | Rejected: license |
| Qwen-Image 2.1 / Turbo | `qwen-research` | Yes | Rejected: license |
| MiniMax-H3-Image, Ideogram 4.x | Custom community licenses | Yes | Rejected: license |
| SD-Turbo / SDXL-Turbo | Stability AI community license (not OSI) | Yes | Rejected: license |

## Video generation (shipped in 0.2)

- **Chosen: Wan 2.2 TI2V 5B** (Apache-2.0) via stable-diffusion.cpp's `vid_gen` mode: `QuantStack/Wan2.2-TI2V-5B-GGUF` Q4_K_M (3.4 GB) + UMT5-XXL encoder `city96/umt5-xxl-encoder-gguf` Q4_K_M (3.7 GB) + Wan 2.2 VAE (`Comfy-Org/Wan-2.2`, 1.4 GB), all SHA-256 pinned. Text-to-video and image-to-video.
- Measured on an RTX 5060 (8 GB): 25 frames at 512×320, 12 steps in 7.7 minutes (with `--offload-to-cpu --vae-tiling`). It works on 8 GB but is slow; expect minutes per second of video.
- Rejected: Wan 2.2 A14B (needs 24 GB+), LTX-2.x (community license with restrictions).

## Music generation (shipped in 0.2)

- **Chosen: ACE-Step 1.5** (MIT) via [acestep.cpp](https://github.com/ServeurpersoCom/acestep.cpp) (MIT, C++/GGML). acestep.cpp publishes no trustworthy Windows binaries, so OLLM's CI builds it from a pinned commit (Vulkan + portable CPU) and publishes it with SHA-256 sums.
- Models from `Serveurperso/ACE-Step-1.5-GGUF`: LM 1.7B Q8_0, Qwen3-Embedding-0.6B text encoder, DiT turbo Q4_K_M, VAE (4.5 GB total).
- Rejected: YuE2 (CC-BY-NC-4.0).

## 3D generation (shipped in 0.2)

- **Chosen: TRELLIS.2** via [trellis.cpp](https://github.com/pwilkin/trellis.cpp) (MIT, prebuilt Vulkan build with published digests) and `ilintar/trellis2-gguf` Q4 weights at 512 resolution (5.1 GB). Output: UV-textured GLB.
- Licensing: TRELLIS.2 code and flow weights are MIT, BiRefNet (background removal) is MIT, but the **DINOv3** image encoder uses Meta's DINOv3 License with use restrictions, so OLLM labels this bundle "open weights with restrictions".
- Measured: a textured GLB from a 512×512 picture in 109 s on an RTX 5060.

## Speech (shipped in 0.2)

- Text to speech: **Kokoro 82M** int8 multilingual (Apache-2.0) via sherpa-onnx (Apache-2.0, in-process), from sherpa-onnx's `tts-models` release (SHA-256 published). Verified: whisper transcribed Kokoro's output word for word.
- Voice activity: Silero VAD (MIT). Wake word: sherpa-onnx zipformer keyword spotter (gigaspeech, 3.3M, Apache-2.0); hash from the release's `checksum.txt`. Denoising: GTCRN (MIT).

---

## Verification status / caveats

- All 17 catalog entries: `repo`, `file`, `size`, `sha256` (and the mmproj equivalents) were pulled from the HF API by script. The script asserted that each file exists and that `size == lfs.size`. Nothing was hand-typed.
- I did **not** download or run any model. llama.cpp compatibility is inferred from the publisher: ggml-org, Qwen, Tencent and Ornith all document llama.cpp usage, and Qwen3.5/3.6/3.8 need a recent `llama-server` build (2026).
- Old GitHub assets (Piper 2023 zip, kokoro-onnx files) have **no published digest**, so their `sha256` is `null` in aux-models.json.
- Benchmarks are vendor-reported, and Ornith's numbers come from its own harness.
- The Ornith LICENSE file is missing from both the model and GGUF repos (see the license notes).
