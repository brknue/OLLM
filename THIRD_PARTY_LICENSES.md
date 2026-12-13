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
| [vis-network](https://github.com/visjs/vis-network) and vis-data | Apache-2.0 OR MIT | Second brain graph view |
| [Graphify](https://github.com/graphify-labs/graphify) (design reference only, no code copied) | Apache-2.0 | Layout of the Second brain view (graph with a right sidebar: search, node info, communities legend, stats) and its community colour palette follow Graphify's graph.html |
| Skill library (`skills-library/`, 911 skills): 94 adapted from [VoltAgent/awesome-claude-code-subagents](https://github.com/VoltAgent/awesome-claude-code-subagents), 6 from [obra/superpowers](https://github.com/obra/superpowers), and 11 OSINT skills adapted from [Liberty91LTD/cti-skills](https://github.com/Liberty91LTD/cti-skills), [briiirussell/cybersecurity-skills](https://github.com/briiirussell/cybersecurity-skills), [assafkip/investigators-copilot](https://github.com/assafkip/investigators-copilot) (with methods from [Oldcircle/geo-sleuth](https://github.com/Oldcircle/geo-sleuth) and [jamditis/claude-skills-journalism](https://github.com/jamditis/claude-skills-journalism)), and written from the docs of [ShinMegamiBoson/OpenPlanter](https://github.com/ShinMegamiBoson/OpenPlanter), [dannymcc/bluehood](https://github.com/dannymcc/bluehood) and [bilawalsidhu/gods-eye-view](https://github.com/bilawalsidhu/gods-eye-view) , plus 600 more imported in 0.5.0 from [wshobson/agents](https://github.com/wshobson/agents), [alirezarezvani/claude-skills](https://github.com/alirezarezvani/claude-skills), [VoltAgent/awesome-claude-code-subagents](https://github.com/VoltAgent/awesome-claude-code-subagents), [davepoon/buildwithclaude](https://github.com/davepoon/buildwithclaude) (MIT/Apache plugins only), [K-Dense-AI/claude-scientific-skills](https://github.com/K-Dense-AI/claude-scientific-skills), [Jeffallan/claude-skills](https://github.com/Jeffallan/claude-skills) and the collections above; per-skill copyright lines are in `skills-library/NOTICE.md` | MIT or Apache-2.0 (notices below and in `skills-library/NOTICE.md`) | Expert guidance that workflow agents and chat can use; every SKILL.md names its exact source file and commit |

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

## Skill library notices

### VoltAgent/awesome-claude-code-subagents

```
MIT License

Copyright (c) 2025 VoltAgent

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### obra/superpowers

```
MIT License

Copyright (c) 2025 Jesse Vincent

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Liberty91LTD/cti-skills

```
MIT License

Copyright (c) 2026 Liberty91 Ltd

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### briiirussell/cybersecurity-skills

```
MIT License

Copyright (c) 2026 Bri Russell

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### assafkip/investigators-copilot

```
MIT License

Copyright (c) 2026 assafkip

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Oldcircle/geo-sleuth

```
MIT License

Copyright (c) 2026 Oldcircle

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### jamditis/claude-skills-journalism

```
MIT License

Copyright (c) 2025 Joe Amditis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### ShinMegamiBoson/OpenPlanter

```
MIT License

Copyright (c) 2026 OpenPlanter Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### dannymcc/bluehood

```
MIT License

Copyright (c) 2026 Danny McClelland

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### bilawalsidhu/gods-eye-view (source code; God's Eye View is a trademark of Metaversity LLC)

```
MIT License

Copyright (c) 2026 Bilawal Sidhu

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### wshobson/agents

```
MIT License

Copyright (c) 2024 Seth Hobson

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### alirezarezvani/claude-skills

```
MIT License

Copyright (c) 2025 Alireza Rezvani

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### K-Dense-AI/claude-scientific-skills

```
MIT License

Copyright (c) 2025 K-Dense Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Jeffallan/claude-skills

```
MIT License

Copyright (c) 2025 Jeffallan

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### davepoon/buildwithclaude (and the MIT plugin authors named in skills-library/NOTICE.md)

```
MIT License

Copyright (c) 2025 davepoon

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Skills from Apache-2.0 plugins in davepoon/buildwithclaude are used under the Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0); their authors are named in `skills-library/NOTICE.md`.

## Programs and code added in 0.5.0

| Component | License | Use |
|---|---|---|
| [CrispASR](https://github.com/CrispStrobe/CrispASR) 0.8.59 | MIT | Runs Qwen3-ASR, Chatterbox, HTDemucs and Basic Pitch (separate program) |
| [DeepFilterNet](https://github.com/Rikorose/DeepFilterNet) 0.5.6 | MIT or Apache-2.0 | Noise removal (separate program) |
| [rife-ncnn-vulkan](https://github.com/nihui/rife-ncnn-vulkan) 20221029 | MIT | In-between frames (separate program) |
| [OpenMOSS](https://github.com/pwilkin/openmoss) 0.3.0 | Apache-2.0 | MOSS-SoundEffect server (separate program) |
| [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) weights | BSD-3-Clause | Upscaling, run by stable-diffusion.cpp |
| [kiwix-tools](https://github.com/kiwix/kiwix-tools) 3.8.1 | GPL-3.0 | Offline knowledge server (separate, unmodified program) |
| Wikipedia ZIM packs (Kiwix) | CC BY-SA 4.0 | Offline knowledge content |
| [uv](https://github.com/astral-sh/uv) 0.13.15 | MIT or Apache-2.0 | Installs the private Python toolbox |
| python-docx, openpyxl (MIT), ReportLab, SymPy, pandas (BSD), CadQuery (Apache-2.0) | as listed | Python toolbox packages, downloaded from PyPI on request |
| [PptxGenJS](https://github.com/gitbrent/PptxGenJS) 4.0.1 | MIT | PowerPoint files (bundled) |
| `src/main/pyshim/cq_monkey_patch` from [FutureCAD](https://github.com/JohanStackk/FutureCAD) | MIT, Copyright (c) 2026 Jiahao Li and the FutureCAD contributors | CadQuery helpers for FutureCAD programs (adapted) |

Model licenses (Apache-2.0 or MIT, BSD-3-Clause for Real-ESRGAN) are listed per model in `catalog/models.json` and `catalog/aux-models.json`.

## Added in 0.6.0

| Component | License | Use |
|---|---|---|
| [ComfyUI](https://github.com/Comfy-Org/ComfyUI) 0.48.0 portable | GPL-3.0 | Runs the ComfyUI tools (separate, unmodified program; workflows are built from its own installed templates) |
| BiRefNet (Comfy-Org/BiRefNet) | MIT | Background removal |
| Depth Anything 3 Base (Comfy-Org/Depth-Anything-3) | Apache-2.0 | Depth maps |
| SDPose and RT-DETR v4 (Comfy-Org/SDPose) | MIT | Pose skeletons |
| SAM 3.1 (Comfy-Org/sam3.1) | Meta SAM License | Cut out by description (downloaded only when the user installs it) |
| Wan 2.2 Animate 2 (Comfy-Org/Wan-Animate-2) | Apache-2.0 | Motion transfer |

## Added in 0.7.0

| Component | License | Use |
|---|---|---|
| Pixal3D, TRELLIS.2, MoGe (Comfy-Org repackages) | MIT; DINOv3 encoder under the Meta DINOv3 License | Photo to textured 3D model, run in ComfyUI |
| TripoSplat (VAST-AI) | MIT; DINOv3 encoder under the Meta DINOv3 License | Photo to 3D (GLB, splat, video), run in ComfyUI |
| GLiNER2 (fastino), Chronos-3 (Amazon), Granite Embedding Vision R2 (IBM), StarVector 1B | Apache-2.0 | Python models, downloaded on first use |
| gliner2, chronos-forecasting, sentence-transformers, peft, accelerate, pandas, scikit-learn, matplotlib and others (see src/main/pymodels.js) | MIT, BSD or Apache-2.0 | Extra Python packages installed into OLLM's own folder |
| StarVector source (joanrod/star-vector) | Apache-2.0 | StarVector model code |
| 200 more skills | MIT, ISC or Apache-2.0 (per skill, see skills-library/NOTICE.md) | Skill library |
