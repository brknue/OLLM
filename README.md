# OLLM

An open-source, privacy-first AI workspace for Windows, Linux and macOS. OLLM runs language models on your own computer, picks the right model for each request, and adds agents, web research, coding tools, a terminal, voice input and image generation, all in one desktop app. Online AI services are optional and only used when you choose them.

**Website:** https://brknue.github.io/OLLM/ · **Download:** [Windows](https://github.com/brknue/OLLM/releases/download/v1.3.0/OLLM-Setup-1.3.0.exe) · [Linux x64](https://github.com/brknue/OLLM/releases/download/v1.3.0/OLLM-1.3.0-x86_64.AppImage) · [macOS Apple Silicon](https://github.com/brknue/OLLM/releases/download/v1.3.0/OLLM-1.3.0-arm64.dmg) · **License:** Apache 2.0

## OLLM for Android

[Download the Android 1.2.0 APK](https://github.com/brknue/OLLM/releases/download/android-v1.2.0/OLLM-Android-1.2.0.apk) · [Setup and source](android/README.md) · [SHA-256](https://github.com/brknue/OLLM/releases/download/android-v1.2.0/SHA256SUMS.txt)

Android 10 or later with an up-to-date System WebView. OLLM recommends a model based on memory and available storage. Download it once over Wi-Fi to chat offline. The APK is a separate text chat app. The desktop workspace includes additional tools for coding, research and automation.

## What it does

| Area | Desktop features |
|---|---|
| Local models | Runs GGUF models with llama.cpp (pinned build, SHA-256 verified). CUDA 13 / CUDA 12 for NVIDIA, Vulkan for AMD, Intel and others, CPU everywhere. Falls back automatically when a GPU engine fails. |
| Model library | 27 curated, openly licensed models (Apache 2.0 / MIT) for chat, reasoning, code, vision, OCR, translation and embeddings, plus voice and image models. Search by task or hardware fit, resume downloads, verify every catalog part and repair missing files. Import your own GGUF or find models LM Studio, Ollama, Jan, GPT4All and the Hugging Face cache already downloaded. |
| Hardware tuning | Detects CPU, RAM, GPU and real video memory, picks the engine and a starter model, and offers profiles: Maximum Performance, Balanced, Maximum Quality, Low Resource, Battery Saver, Custom. Leaves a core and video memory free; unloads idle models. |
| Automatic routing | Classifies each request (chat, code, math, reasoning, vision, translation, research, long context) and picks the best installed model, learning from measured speed and your thumbs up/down. Manual choice is always available. |
| Chat | Relevant earlier turns from the active branch, local arithmetic checks, restorable text drafts, Ctrl+F in chat, Ctrl+K across history, quotes and independent branches (edit or regenerate without losing the old answer), attachments, pasted images, screenshots, voice input, read aloud, Incognito chats that are never saved, personas and a prompt library, Markdown export. |
| Agent | Reads and edits files, runs commands, searches the web and saves memory under a permission system: Read Only, Ask Before Acting, Workspace Access, Full Computer Access (confirmed in a native dialog), Custom. Every file change can be undone; Stop all ends everything. |
| Research | Turn a question into focused searches. Automatic search uses DuckDuckGo, Mwmbl, Wikipedia and topic-specific sources. Choose Brave, SearXNG or Wikipedia in Settings to use one provider. Deep research separates cited sources from unread links. |
| Knowledge and memory | Index folders of documents and code for answers with citations (hybrid keyword + embedding search). Long-term memory you can view, edit, delete, export and import. Optional encryption at rest. |
| Code and terminal | CodeMirror editor with explorer, git status, diff and commit, AI review and commit messages. Real terminal (ConPTY) with PowerShell, Command Prompt, Git Bash and WSL, plus "explain output" and "suggest command". |
| Browser | Isolated browser tabs with tracker and ad blocking, HTTPS-only, third-party cookie stripping (from CrbHub), bookmarks and "Ask about this page". A Panic button stops everything and wipes browser data. |
| Extensions | Model Context Protocol (MCP) servers over stdio with per-server permissions, and SKILL.md skills: six built in plus the 911-skill library, and 52 recommended MCP servers (Playwright, Context7, GitHub, Blender, Qdrant, Excel, Word, PowerPoint, MarkItDown and more). |
| Online providers | Optional: OpenAI, Anthropic, Google Gemini, OpenRouter, Mistral, Groq, Hugging Face and any OpenAI-compatible server. Keys encrypted with Windows data protection, usage and cost tracking, a monthly spending limit, and an offline mode that blocks all network use. |
| Create | Images (Z-Image-Turbo, FLUX.2 klein), video (Wan 2.2 TI2V 5B and A14B), music (ACE-Step 1.5) and 3D models (TRELLIS.2), all generated on your PC. |
| AI tools | Qwen3-ASR voice input, Chatterbox Multilingual V3 voice, Demucs stem splitting, Basic Pitch audio-to-MIDI, DeepFilterNet3 noise removal, Real-ESRGAN 4x upscaling, RIFE in-between frames, MOSS sound effects and, through a private ComfyUI, BiRefNet background removal, Depth Anything 3 (photo and video depth), SDPose, SAM 3.1 and Wan 2.2 Animate, plus connections to Blender, LibreOffice, a private Python toolbox (Word, PDF, Excel, SymPy, pandas, CadQuery), Ollama, ComfyUI, Wan2GP and Qdrant. |
| PC controls | **Focus** gives OLLM (and Codex, ChatGPT, Claude) the whole PC, **Optimize PC**, **Pause** (short for gaming, long to switch the PC off and continue later), **Panic** and a triple-confirmed **Ultra panic** that removes every trace of OLLM, plus **Clear OLLM** in Settings to start fresh. |
| Agents | Restrictionless mode, Control PC (screen, mouse and keyboard), video understanding in chat, and an error-fixing agent in workflows. |
| Offline knowledge | Compressed Wikipedia packs (0.3 to 53 GB) so search and research keep working with no internet. |
| Voice | Speech to text (whisper.cpp), natural read-aloud voices (Kokoro), hands-free voice conversation, an opt-in wake word, and noise removal for recordings. |
| Documents | Reads PDF, Word, Excel, PowerPoint and OpenDocument files in chats, knowledge folders and web research. |
| Workflows | Describe a task; a planner agent designs a team of AI agents on a node canvas that starts with your prompt and ends back with you. If steps branch and loop back (tester → "bugs found?" → debugger → tester), independent agents run at the same time when your PC has room, and each agent gets matching expert skills. Before building you choose the computer access (none, read only, ask, full) and the speed, from Rabbit to Snail, with estimated times for your PC. |
| Sleep mode | For when you are away. In chat the AI never asks questions and researches on its own; a workflow in Sleep mode runs fully autonomously (files, repos, commands, installs, git/GitHub, web) without confirmations, keeps the PC awake, logs everything, and still refuses disk-wiping, Windows-breaking and shutdown commands. |
| Second brain | A knowledge graph that grows with every chat and workflow run (never Incognito chats): projects, concepts, tools, people and facts, linked and grouped into communities, shown in a Graphify-style graph view. Chat and workflows recall from it, so answers build on everything done before. |
| Skills | 911 expert skills (debugging, testing, code review, languages, security, data, writing, research, product, OSINT investigations…) adapted from MIT-licensed collections; Quick setup installs the most useful ones for your level. |
| Automations | Visual step builder, scheduled tasks and a multi-agent Team mode (planner, specialists, reviewer, writer). |
| Model tools | LoRA adapters, conversion to other quantizations, fine-tuning of small models, side-by-side model comparison, and an opt-in local OpenAI-compatible API. |

Linux (AppImage) and macOS (dmg) builds are published too. What it does not do yet is listed honestly in [PROJECT_STATUS.md](PROJECT_STATUS.md) and [ROADMAP.md](ROADMAP.md).

## Install

1. Download `OLLM-Setup-<version>.exe` from the [latest release](https://github.com/brknue/OLLM/releases/latest).
2. Run it. Windows may warn because the installer is not code-signed yet: choose *More info → Run anyway*. You can check the file against `SHA256SUMS.txt` in the release.
3. On first start OLLM shows what it detected and recommends a starter set (about 2–8 GB, depending on your PC). Nothing is downloaded until you click Install.

Details, requirements and uninstalling: [INSTALLATION.md](INSTALLATION.md).

## Privacy

- No telemetry, no accounts, no ads, no background services. OLLM only goes online when you download a model, search the web, use an online model you picked, or check for updates.
- The model server listens on 127.0.0.1 only, on a random port, with a random key per start.
- Offline mode blocks every network request except to your own computer.
- See [SECURITY.md](SECURITY.md) for the threat model and protections.

## Build from source

```bash
git clone https://github.com/brknue/OLLM.git
cd OLLM
npm ci
npm start          # run from source
npm test           # unit tests
npm run dist:win   # installer in release/
```

More in [BUILDING.md](BUILDING.md) and [guides/DEVELOPER_GUIDE.md](guides/DEVELOPER_GUIDE.md).

## Documentation

[User guide](guides/USER_GUIDE.md) · [Architecture](ARCHITECTURE.md) · [Models research](MODELS.md) · [Security](SECURITY.md) · [Testing and benchmarks](TESTING.md) · [Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md) · [Third-party licenses](THIRD_PARTY_LICENSES.md)

## More from CRB

[All projects](https://brknue.github.io/Claude/) · [Apps](https://brknue.github.io/apps/) · [Crimson](https://brknue.github.io/apps/crimson/) · [CrbHub](https://brknue.github.io/crbhub/) · [GitHub profile](https://github.com/brknue)

OLLM is independent and is not affiliated with OpenAI, Anthropic, Google, Meta, Alibaba (Qwen) or any model provider. Model names belong to their owners; each model keeps its own license.
