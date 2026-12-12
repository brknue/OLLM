# Changelog

All notable changes are listed here. Versions follow [semantic versioning](https://semver.org/).

## [0.1.0] - 2026-12-12

First public release.

### Added
- Local inference with llama.cpp (pinned build b13171): CUDA 13, CUDA 12, Vulkan and CPU builds, chosen automatically from the detected hardware, with fallback to Vulkan/CPU when a GPU engine fails. Servers bind to 127.0.0.1 with a random port and key; idle models unload.
- Hardware detection (CPU, RAM, GPUs with real video memory, disk) and performance profiles: Maximum Performance, Balanced, Maximum Quality, Low Resource, Battery Saver, Custom.
- Model library with 17 Apache-2.0/MIT models (chat, reasoning, code, vision, OCR, translation, embeddings), hardware-fit recommendations, a first-run starter set, resumable SHA-256-verified downloads, verification, benchmarks, GGUF import and discovery of models from LM Studio, Ollama, Jan, GPT4All and the Hugging Face cache.
- Automatic model routing by task and complexity, learning from measured speed and feedback.
- Chat with tabs, split view, branches, edit/regenerate, attachments, pasted images, screenshots, voice input (whisper.cpp), read aloud, private chats, personas, prompt library, export, global search and session restore.
- Agent with file, search, command, web, memory and skill tools; permission modes (Read Only, Ask Before Acting, Workspace Access, Full Computer Access, Custom); approvals with command previews; taint-based prompt-injection defence; undo of file changes; Stop all.
- Deep Research with cited reports; web search via DuckDuckGo, Wikipedia, SearXNG or Brave; SSRF-safe page reading.
- Memory (view, edit, delete, export, import) and knowledge folders with hybrid BM25 + embedding search; optional encryption at rest.
- Code editor (CodeMirror) with explorer, git status/diff/commit and AI helpers; real terminal (PowerShell, Command Prompt, Git Bash, WSL).
- Isolated browser tabs with bookmarks and "Ask about this page".
- MCP client (stdio) with per-server permissions; Skills library with six built-in skills.
- Optional online providers (OpenAI, Anthropic, Gemini, OpenRouter, Mistral, Groq, Hugging Face, custom) with encrypted keys, usage and cost tracking, spending limit and offline mode.
- Image generation with stable-diffusion.cpp (Z-Image-Turbo, FLUX.2 klein 4B).
- Windows installer (NSIS): folder choice, shortcuts, uninstaller that asks before deleting data, verified updates via GitHub Releases.
- Websites menu and GitHub button linking the CRB sites.
