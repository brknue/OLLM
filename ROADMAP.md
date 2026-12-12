# Roadmap

Public plan; priorities may change with feedback. Done items move to the changelog.

## Next (0.2)
- PDF, Word and Excel reading for attachments and knowledge folders
- Split GGUF files (multi-part downloads), so models like Qwen4-35B-A3B can be added
- Local text-to-speech (Kokoro, Apache 2.0) instead of system voices
- Linux AppImage and macOS dmg builds (code is already cross-platform)
- Code signing for the Windows installer
- Visual diff review before applying agent edits
- Local OpenAI-compatible API endpoint for other apps (opt-in, with key)

## Later
- Scheduled and background tasks; reusable agent templates and multi-agent workflows (planner/worker/reviewer)
- Visual workflow builder
- SQLite + vector index for very large knowledge bases; knowledge graph view
- Speculative decoding with draft models; KV-cache reuse across sessions
- Real-time voice conversation and wake word (explicit opt-in)
- Video understanding (frame sampling with vision models) and subtitles from whisper
- LoRA adapter management; model conversion and quantization helpers
- Small-model task classifier as an alternative router
- Extension SDK documentation site with examples

## Not planned
- Telemetry, accounts, subscriptions, ads
- Bundling models in the installer
