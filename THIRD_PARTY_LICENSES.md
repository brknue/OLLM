# Third-party licenses

OLLM itself is licensed under the Apache License 2.0 (see LICENSE). It uses the following components, each under its own license. All are compatible with Apache 2.0.

## Bundled with the app

| Component | License | Use |
|---|---|---|
| [Electron](https://github.com/electron/electron) (includes Chromium and Node.js) | MIT (Chromium: BSD-3-Clause and others, listed in the app's `LICENSES.chromium.html`) | App runtime |
| [electron-updater](https://github.com/electron-userland/electron-builder) | MIT | Verified updates |
| [@lydell/node-pty](https://github.com/lydell/node-pty) (fork of Microsoft node-pty) | MIT | Terminal (ConPTY) |
| [xterm.js](https://github.com/xtermjs/xterm.js) and addon-fit | MIT | Terminal view |
| [CodeMirror 6](https://codemirror.net/) and language packages, theme-one-dark | MIT | Code editor |
| [marked](https://github.com/markedjs/marked) | MIT | Markdown rendering |
| [DOMPurify](https://github.com/cure53/DOMPurify) | Apache-2.0 (dual MPL-2.0) | HTML sanitising |
| [pdf.js](https://github.com/mozilla/pdf.js) (pdfjs-dist) | Apache-2.0 | PDF text extraction |
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (sherpa-onnx-node, includes ONNX Runtime, MIT) | Apache-2.0 | Text to speech, voice activity, wake word, denoising |

## Build tools (not shipped)

electron-builder (MIT), esbuild (MIT).

## Downloaded at runtime (on request, SHA-256 verified)

| Component | License | Source |
|---|---|---|
| [llama.cpp](https://github.com/ggml-org/llama.cpp) `llama-server` builds | MIT | GitHub releases (pinned build in `catalog/engines.json`) |
| NVIDIA CUDA runtime DLLs (cudart, cuBLAS) in the CUDA builds | NVIDIA CUDA EULA (redistributable components) | llama.cpp releases |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) | MIT | GitHub releases |
| [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp) | MIT | GitHub releases (images and video) |
| [trellis.cpp](https://github.com/pwilkin/trellis.cpp) | MIT | GitHub releases (3D) |
| [acestep.cpp](https://github.com/ServeurpersoCom/acestep.cpp) | MIT | built from pinned source by OLLM's CI (`tools-*` releases) |
| llama.cpp `llama-finetune` | MIT | built from the pinned llama.cpp build by OLLM's CI |

## Models

Models are not part of OLLM; you download them yourself from Hugging Face. Every model in the built-in catalog is published under **Apache 2.0 or MIT** (open source); see each entry's license link in *Models* and [MODELS.md](MODELS.md). Whisper models are MIT. Image models: Z-Image-Turbo and FLUX.2 klein 4B are Apache 2.0; their text encoders keep their own (Apache 2.0) licenses. Video: Wan 2.2 TI2V 5B and its UMT5 encoder are Apache 2.0. Music: ACE-Step 1.5 is MIT. 3D: TRELLIS.2 code and flow weights are MIT and BiRefNet is MIT, but the DINOv3 image encoder uses Meta's DINOv3 License (use restrictions); OLLM marks this bundle as open weights with restrictions. Speech: Kokoro is Apache 2.0 (its espeak-ng phoneme data is GPL-3.0 and is used as data by the separately downloaded engine), Silero VAD and GTCRN are MIT, the wake-word model is Apache 2.0. Models you import yourself keep their own terms, which may restrict use ("open weights" rather than open source).

## Icons and artwork

The interface icons and the OLLM logo were drawn for this project and are covered by OLLM's Apache 2.0 license.
