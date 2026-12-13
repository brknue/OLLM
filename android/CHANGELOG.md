# OLLM for Android changelog

## [1.0.0] - 2026-12-14

First release of OLLM for Android: private AI chat that runs completely on the phone.

- Runs llama.cpp on the phone (wllama 4, WebAssembly) with all processor cores, and the graphics chip when supported; works offline after the model download.
- Model recommendation by the phone's real RAM: Qwen3.5 0.8B, 2B or 4B, plus Gemma 4 E2B and E4B. Downloads resume after interruptions; models can be deleted to free space.
- Chat with streaming answers, Markdown, readable maths, reasoning shown on request and kept after Stop, Think button, loop guard for thinking, recommended sampling per model.
- Incognito chats, saved chats with search, rename, share and delete; copy, share, read aloud with the phone's voices, redo, edit and resend; long-press menus; share text from other apps to OLLM.
- Material-style layout: 48 dp touch targets, message box at the bottom, drawer for chats, bottom sheets, Back closes menus first, light and dark following the phone, text size following the phone, edge to edge with the keyboard and system bars respected.
