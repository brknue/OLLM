# OLLM for Android changelog

## [1.2.0] - 2026-12-16

- Recover relevant earlier exchanges when a long reply fills the context window. Keep follow-ups in the language you ask for and check simple arithmetic on the device.
- Keep partial text on errors and offer a retry when a model returns an empty answer. Prevent conflicting model operations and accidental deletion during generation.
- Recover from invalid settings, warn when preferences cannot be saved and keep chats available after failed edits.
- Test recall after an offline restart on Android.

## [1.1.0] - 2026-12-16

- Edit or redo a saved conversation without losing the original. Long-press an answer to branch from that point.
- Pin chats and restore unsent drafts from the drawer. Incognito stays in memory only.
- Search across saved chats or use More → Find in chat to jump to a specific message.
- Save the question before the model loads. Retry a failed answer, including after an interruption.
- Keep whole exchanges in context. Show when older turns or the middle of a very long prompt had to be left out.

## [1.0.0] - 2026-12-16

Private text chat that runs on your Android phone. Download **OLLM-Android-1.0.0.apk**, open the file and follow the Android installation prompts. Choose a model over Wi-Fi the first time you open OLLM.

- Android 10 or later with an up-to-date Android System WebView. A 64-bit phone with at least 4 GB of RAM is recommended.
- Model suggestions account for total and available RAM, memory pressure and available storage. The smallest model downloads about 533 MB.
- Model files are checked against SHA-256 before use. The inference engine is bundled for offline use.
- Streaming replies, optional thinking, Markdown, edit, redo, copy, share and read aloud with the phone's speech engine.
- Searchable local chat history, Incognito chats, light and dark themes, large touch targets and Android Back support.

The desktop installers and update channel remain separate. Use the [OLLM website](https://brknue.github.io/OLLM/#android) for platform downloads.
