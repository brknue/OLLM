# Contributing to OLLM

Thanks for helping. OLLM is Apache 2.0 licensed; by contributing you agree your contribution is licensed the same way.

## Ground rules

- **Privacy first.** No telemetry, analytics, ads or hidden network requests. Anything that goes online must be visible to the user and blocked by offline mode.
- **Security first.** Read [SECURITY.md](SECURITY.md). New IPC handlers validate their arguments; new downloads are pinned with SHA-256; new agent tools get a permission kind and tests.
- **Small dependencies.** Prefer the platform and existing code. A new dependency needs a reason and an Apache-2.0-compatible license (add it to THIRD_PARTY_LICENSES.md).
- **Honest features.** Don't add buttons for things that don't work yet.

## Workflow

1. Open an issue first for larger changes.
2. Fork, create a branch, make the change.
3. `npm run lint && npm test` must pass. Try the change in the app (`npm start`); for interface changes add screenshots to the pull request.
4. Keep commits focused with clear messages.

## Coding standards

- Plain JavaScript (CommonJS in the main process, ES modules bundled by esbuild in the interface). No framework in the interface.
- Two-space indentation, single quotes, semicolons.
- One module per concern in `src/main/`. Comments explain *why*, not what.
- Interface text: short, plain English, no emojis as interface elements.

## Where to start

- Add a model: [guides/DEVELOPER_GUIDE.md#adding-a-model](guides/DEVELOPER_GUIDE.md#adding-a-model)
- Add a skill: [guides/DEVELOPER_GUIDE.md#skills](guides/DEVELOPER_GUIDE.md#skills)
- Add an agent tool or provider: [guides/DEVELOPER_GUIDE.md](guides/DEVELOPER_GUIDE.md)
- Issues labelled `good first issue`.
