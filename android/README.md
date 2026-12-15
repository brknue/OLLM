# OLLM for Android

Private AI chat that runs completely on your phone. Your chats never leave it, and after a model is downloaded it works without internet. It is a separate app from OLLM for Windows, macOS and Linux and does not change it.

## Install

1. On your phone, open the [OLLM website](https://brknue.github.io/OLLM/#android) and tap **Download for Android**, or download `OLLM-Android-<version>.apk` from the [releases](https://github.com/brknue/OLLM/releases).
2. Open the downloaded file. Android asks once to allow installing apps from your browser; allow it, then tap **Install**.
3. Open OLLM. It recommends a model for your phone; tap **Download** (Wi-Fi recommended). Then chat.

Needs Android 10 or newer. Optional: compare the file with `SHA256SUMS.txt` from the release.

## Models for phones

OLLM starts with total RAM and scales down for memory pressure, limited free RAM or storage. The table shows starting points in GiB. Keep Android System WebView updated. Models larger than 4 GiB also need multi-thread support.

| Phone RAM | Recommended | Download | Also possible |
|---|---|---|---|
| 3 to under 4.5 GiB | Qwen3.5 0.8B | 0.5 GB | |
| 4.5 to under 11 GiB | Qwen3.5 2B | 1.3 GB | Qwen3.5 4B, Gemma 4 E2B (8 GB RAM and up) |
| 11 GiB and up | Qwen3.5 4B | 3.0 GB | Gemma 4 E4B, Gemma 4 E2B |

All are open models (Apache 2.0) from Hugging Face.

## What it does

- Chat with streaming answers, Markdown, readable maths, and reasoning you can open (also after you stop an answer).
- **Think** button: think before answering for hard questions (slower), or answer directly (faster). A guard stops thinking that goes in circles.
- **Incognito chats**: never saved, gone when you leave them or close the app (and after 32 hours).
- Chats saved only in the app (not in cloud backups), search, rename, share, delete.
- Copy, share, read aloud (the phone’s speech engine), redo, edit and resend; long-press a message for its menu.
- Share text from any app to OLLM to ask about it.
- Light and dark look following the phone, text size following the phone, Back button closes menus first.
- Uses WebGPU when available, with a CPU fallback. Many Android WebViews run the CPU engine on one thread.

## How it works

The app is a small Android shell (`app/`, Java, no third-party libraries) around a web interface (`web/`) that runs llama.cpp compiled to WebAssembly ([wllama](https://github.com/ngxson/wllama)). The interface is served from the app's own files on a private origin with isolation headers. The WebView decides whether multiple threads are available. Models are stored in the app's private storage and can be deleted in Settings.

## Build

```
(cd android/web && npm ci && node test.cjs && npm run build)
gradle -p android assembleRelease
```

The Android workflow tests a fresh model download, then restarts the app in airplane mode and expects a correct answer from the cache. Local and branch builds use a test signature. Do not distribute those builds.

### Signing a release offline

Keep the original signing key and a secure recovery backup. The private key never goes into Git. The Windows signing helper requires PowerShell 7.5+ and the same Windows account that created the protected key. Never initialize another key for an update.

1. Update the version in the Android Gradle project and changelog. Wait for the Android workflow on main to pass.
2. Run `android/ci/Sign-Payload.ps1 -KeyPath <protected-key> -Digest <ANDROID_PAYLOAD_SHA256>` on that Windows account. The output contains only public signature data.
3. Put the output fields `certificate` and `block` in `.github/android-signature.json`, along with the source commit SHA in `source`, workflow ID in `run`, test APK SHA-256 in `apk` and version string in `version`. Commit only that file directly after the tested revision.
4. The publishing workflow checks the source, artifact hash, Android signature, pinned certificate, package, version and alignment before creating a separate Android release. It leaves the desktop updater on its desktop release.

## Privacy

No accounts, ads or tracking. The internet permission is used only to download models from Hugging Face; links open in your browser. Chats are excluded from Android cloud backups.
