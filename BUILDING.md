# Building OLLM

## Prerequisites

- Node.js 22 or newer and npm
- Git
- Windows 10/11 for the installer (the app also runs from source on Linux and macOS; see the platform notes)

No compiler is needed: the terminal component ships prebuilt binaries, and inference engines are downloaded at runtime.

## Commands

```bash
npm ci              # install exact dependency versions
npm start           # build the interface and run the app from source
npm run lint        # syntax check of all scripts and catalog validation
npm test            # unit tests (node:test, no network)
npm run dist:win    # Windows installer -> release/OLLM-Setup-<version>.exe
npm run dist:dir    # unpacked app only -> release/win-unpacked/
```

Self-test of a packaged build: `OLLM_SMOKE=1 release/win-unpacked/OLLM.exe` prints one `OLLM_SMOKE {...}` line and exits with 0 when every component loads.

## Tests that need hardware or downloads

```bash
# End-to-end test in the real app (needs an engine and a small GGUF model):
OLLM_DATA_DIR=/tmp/ollm-e2e OLLM_E2E=test/e2e/smoke.e2e.js OLLM_TEST_MODEL=/path/model.gguf npx electron .
# Engine install + download + inference (~700 MB):
node test/integration/engine.int.js /tmp/ollm-int
# Benchmark catalog models on this PC:
node test/integration/benchmark.int.js /tmp/ollm-bench qwen3.5-2b
```

## Updating pinned components

- llama.cpp: `node scripts/pin-engine.js b<build>` rewrites `catalog/engines.json` with the asset URLs and SHA-256 digests GitHub publishes. Run the integration test before committing.
- Models: edit `catalog/models.json`; every entry needs `repo`, `file`, `size` and `sha256` from the Hugging Face API (`https://huggingface.co/api/models/<repo>?blobs=true`). `npm test` checks the shape.

## Releasing

1. Update `version` in `package.json` and add a section to `CHANGELOG.md`.
2. Commit, then tag: `git tag v0.2.0 && git push --tags`.
3. `.github/workflows/release.yml` runs lint, tests, builds the installer, self-tests it, writes `SHA256SUMS.txt` and publishes the release. Tags with a suffix (`v0.2.0-beta.1`) become pre-releases.

## Platform notes

The code is cross-platform (paths, engines for Linux and macOS are pinned in `catalog/engines.json`, shells are detected per OS). Linux and macOS packaging is not set up yet: `electron-builder --linux AppImage` / `--mac dmg` are the next step; voice input and image generation use Windows binaries only for now.
