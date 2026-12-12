# Roadmap

Public plan; priorities may change with feedback. Done items move to the changelog.

## Next (0.3)
- Split GGUF files (multi-part downloads), so the largest new models can be added
- Code signing for the Windows installer and notarization for macOS (needed for macOS auto-update)
- Video, music and 3D components for Linux and macOS (currently prebuilt for Windows)
- LoRA fine-tuning on the GPU once llama.cpp ships it (today: full fine-tuning of small models on the CPU)
- Visual diff review before applying agent edits
- 3D preview inside the app (GLB viewer)

## Later
- Speculative decoding with draft models; KV-cache reuse across sessions
- SQLite + vector index for very large knowledge bases; knowledge graph view
- Video understanding (frame sampling with vision models) and subtitles from whisper
- Small-model task classifier as an alternative router
- Distributed inference across your own devices (llama.cpp RPC)
- Extension SDK documentation site with examples

## Not planned
- Telemetry, accounts, subscriptions, ads
- Bundling models in the installer
