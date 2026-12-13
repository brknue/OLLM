# OLLM for Android

Private AI chat that runs completely on your phone. Your chats never leave it, and after a model is downloaded it works without internet. It is a separate app from OLLM for Windows, macOS and Linux and does not change it.

## Install

1. On your phone, open the [OLLM website](https://brknue.github.io/OLLM/#android) and tap **Download for Android**, or download `OLLM-Android-<version>.apk` from the [releases](https://github.com/brknue/OLLM/releases).
2. Open the downloaded file. Android asks once to allow installing apps from your browser; allow it, then tap **Install**.
3. Open OLLM. It recommends a model for your phone; tap **Download** (Wi-Fi recommended). Then chat.

Needs Android 10 or newer. Optional: compare the file with `SHA256SUMS.txt` from the release.

## Models for phones

The recommendation follows your phone's RAM:

| Phone RAM | Recommended | Download | Also possible |
|---|---|---|---|
| up to 4 GB | Qwen3.5 0.8B | 0.5 GB | |
| 4.5 to 11 GB | Qwen3.5 2B | 1.3 GB | Qwen3.5 4B, Gemma 4 E2B (8 GB RAM and up) |
| 11 GB and up | Qwen3.5 4B | 3.0 GB | Gemma 4 E4B, Gemma 4 E2B |

All are open models (Apache 2.0) from Hugging Face.

## What it does

- Chat with streaming answers, Markdown, readable maths, and reasoning you can open (also after you stop an answer).
- **Think** button: think before answering for hard questions (slower), or answer directly (faster). A guard stops thinking that goes in circles.
- **Incognito chats**: never saved, gone when you leave them or close the app (and after 32 hours).
- Chats saved only in the app (not in cloud backups), search, rename, share, delete.
- Copy, share, read aloud (the phone's own voices, offline), redo, edit and resend; long-press a message for its menu.
- Share text from any app to OLLM to ask about it.
- Light and dark look following the phone, text size following the phone, Back button closes menus first.
- Uses all processor cores, and the graphics chip (WebGPU) when the phone supports it, with an automatic fallback to the processor.

## How it works

The app is a small Android shell (`app/`, Java, no third-party libraries) around a web interface (`web/`) that runs llama.cpp compiled to WebAssembly ([wllama](https://github.com/ngxson/wllama)). The interface is served from the app's own files on a private origin with cross-origin isolation, so the engine can use several threads. Models are stored in the app's private storage and can be deleted in Settings.

## Build

```
cd android/web && npm ci && npm run build
gradle -p android assembleRelease
```

The GitHub workflow `.github/workflows/android.yml` builds the APK, runs it in an Android emulator (a real model answers a question inside the app) and publishes it for tags `android-v*`. The release signing key is kept in GitHub secrets, never in this repository.

## Privacy

No accounts, ads or tracking. The internet permission is used only to download models from Hugging Face; links open in your browser. Chats are excluded from Android cloud backups.
