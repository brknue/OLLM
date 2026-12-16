# Installing OLLM

Download a build from the [OLLM website](https://brknue.github.io/OLLM/). The desktop release includes a SHA-256 checksum file.

- **macOS on Apple Silicon** — Open the DMG and drag OLLM into Applications. The app is currently unnotarized.
- **Linux x64** — Save the AppImage and use its file properties to allow execution as a program.
- **Android 10+** — See [Android setup](android/README.md).

## Windows requirements

| | Minimum | Recommended |
|---|---|---|
| System | Windows 10 or 11, 64-bit | Windows 11 |
| Memory | 4 GB RAM (tiny models) | 16 GB RAM or more |
| Graphics | none (CPU works) | NVIDIA, AMD or Intel GPU with 6 GB+ video memory |
| Disk | 3 GB free | 20 GB+ free for several models |

GPU support: NVIDIA via CUDA 13 (driver 580 or newer, needed for RTX 50) or CUDA 12 (older cards and drivers); AMD, Intel Arc and integrated graphics via Vulkan; everything else on the CPU. OLLM picks the engine automatically and falls back to Vulkan or CPU if a GPU engine fails.

## Install

1. Download `OLLM-Setup-<version>.exe` from https://github.com/brknue/OLLM/releases/latest.
2. Optional: check the file. In PowerShell: `Get-FileHash .\OLLM-Setup-<version>.exe` and compare with `SHA256SUMS.txt` in the release.
3. Run the installer. Windows SmartScreen may warn because the installer is not code-signed yet: *More info → Run anyway*.
4. Choose the folder (default: your user's programs folder; no administrator rights needed). The installer adds a desktop and Start menu shortcut.
5. On first start OLLM detects your hardware and recommends a starter set: one chat model that fits your PC and a small embedding model for document search. Click *Install starter set* or *Skip for now*.

You can also install from Crimson: open the eye menu, *Apps → OLLM → Download OLLM*.

Silent install (IT/scripted): `OLLM-Setup-<version>.exe /S /D=C:\Path\To\OLLM`

## Where things are stored

- Program: the folder you chose (default `%LOCALAPPDATA%\Programs\OLLM`).
- Your data: `%APPDATA%\OLLM` (models, conversations, memory, settings, logs). *Settings → About → Open data folder*.

## Updating

*Settings → Startup and updates → Check for updates now*. OLLM shows the new version and asks before downloading; the installer is verified before it runs. Your data is kept.

## Repair

Run the installer again over the existing installation; your data is kept. If a model is damaged, use *Models → Verify*, then remove and reinstall it.

## Uninstall

*Windows Settings → Apps → OLLM → Uninstall*. The uninstaller asks whether to delete your data (models, chats, memory, settings); the default keeps it for a later reinstall.
