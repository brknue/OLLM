# Security

## Reporting a vulnerability

Please report security problems privately through [GitHub security advisories](https://github.com/brknue/OLLM/security/advisories/new), not as a public issue. Include the OLLM version, steps to reproduce and the impact. You will get an answer as soon as possible; fixes are released as a new version and noted in the changelog.

Supported versions: the latest release.

## Security architecture

| Layer | Protection |
|---|---|
| Interface | Runs sandboxed with context isolation, no Node.js, a strict Content Security Policy (no inline or remote scripts) and no navigation away from the app. It can only call named functions in `src/preload/preload.js`; every handler in `src/main/main.js` checks that the call comes from the app page and validates its arguments. |
| Model output | Rendered as Markdown and sanitised with DOMPurify (no scripts, styles, forms or frames). Links open in your normal browser. |
| Local model server | `llama-server` listens on 127.0.0.1 only, on a random port, with a random API key per start (passed through the environment, not the command line). Other programs and websites cannot use it. |
| Downloads | Engines, models, voice and image components come only from pinned URLs on an allow list (Hugging Face, GitHub releases), over HTTPS, including after redirects. Each file must match its published SHA-256 before it is used; a mismatch deletes it. |
| Updates | electron-updater checks GitHub Releases on request (or at start, if enabled) and verifies the installer's SHA-512 from `latest.yml`. Nothing is downloaded without asking. |
| API keys | Encrypted with Electron safeStorage (Windows DPAPI, tied to your Windows account) and never sent to the interface, logs or MCP servers. If secure storage is unavailable, keys are not saved. |
| Agent | Every tool call is checked against the permission mode. Paths are resolved (following links) and must lie inside your workspace folders unless full access is on. Credential files (`.ssh`, `.env`, browser login stores, `keys.json`) always ask. Destructive commands (recursive delete, format, registry edits, force push, `curl \| sh`, …) always ask, in every mode. Full Computer Access must be confirmed in a native dialog the page cannot fake. |
| Prompt injection | Web pages, files, command output and MCP results are wrapped as `<untrusted>` data and the model is told never to follow instructions in them. Once untrusted content has entered an agent run, actions that would otherwise be automatic (writing files, running commands, MCP tools set to allow) ask first. |
| Undo | Every file the agent writes is backed up first; the chat offers "Undo these changes", which restores or removes them. |
| Web fetching | Page fetching refuses loopback, private, link-local and carrier-grade NAT addresses (checked after DNS resolution and on every redirect), so pages or prompts cannot make OLLM probe your router, cloud metadata endpoints or local services. Size and time limits apply. |
| Browser tabs | `<webview>` with its own session, no preload, no Node, sandboxed, http(s) only, no permissions except fullscreen. |
| MCP servers | Run as separate processes with a minimal environment (no OLLM secrets). Each server is ask / allow / block. Server-to-client requests (sampling, roots) are refused. |
| Skills | Text only. Installing a skill copies only text files (Markdown, JSON, YAML, CSV, TXT). |
| Logs | The activity log records agent actions, commands, file writes, web and cloud requests, key changes and permission changes. Secret patterns (API keys, bearer tokens, passwords) are removed before writing. |
| Storage | Atomic writes (no half-written files after a crash). Optional encryption at rest for conversations and memory. An encrypted file that cannot be decrypted is never silently replaced. |
| Local API (opt-in) | Off by default. Listens on 127.0.0.1 only, requires a random key stored with OS encryption, compares it in constant time, and refuses any request carrying a browser `Origin` header, so websites cannot use it. |
| Browser tabs (from CrbHub) | Known trackers and ad hosts are blocked, plain http is upgraded to https, third-party cookies are stripped in both directions, cross-site referrers are trimmed, Do-Not-Track and Global Privacy Control are sent. Cookie banners are only hidden, never accepted. |
| Panic | One click stops every AI run and pending approval, the microphone, and image/video jobs; forgets private chats; wipes browser-tab storage, cache and auth; and unloads models. |
| Microphone | Used only while voice input or voice conversation is active in a chat. The wake word is a separate opt-in and runs only while voice conversation is on; audio is processed on the PC and never saved or sent. |
| Generated tools | acestep.cpp and llama-finetune are built from pinned upstream commits by OLLM's public CI and published with SHA-256 sums; nothing is downloaded from personal servers. |
| Packaged app | Development test hooks are disabled in the installed app. |

## Threat model

**In scope:** malicious web pages, documents and command output trying to steer the agent (prompt injection); a compromised or buggy model producing dangerous tool calls; tampered downloads; other local programs or websites trying to use the model server; leaking API keys through logs or the interface; server-side request forgery through page fetching.

**Out of scope / remaining risks:**

- **Malware already running as your user** can read anything you can, including OLLM's data folder. DPAPI protects keys from other Windows accounts and offline disk theft, not from code running as you.
- **Full Computer Access** lets the agent do almost anything you can. Destructive commands still ask, but detection is pattern-based and cannot catch every harmful command. Use Workspace Access for daily work.
- **Prompt injection cannot be fully prevented** with today's models. OLLM limits what injected text can do (confirmation after untrusted content, sandboxing, undo), but a model can still produce wrong or misleading answers.
- **MCP servers and imported models are third-party code/data.** An MCP server runs with your user rights. Only add servers you trust.
- **The installer is not code-signed yet**, so Windows SmartScreen warns. Verify the SHA-256 from the release.
- **DuckDuckGo search** uses its public HTML endpoint, which may rate-limit; OLLM falls back to Wikipedia and never tries to bypass bot checks.
- Model licenses: all catalog models are Apache 2.0 or MIT, but imported models may carry other terms; you are responsible for them.

## For contributors

- Never add telemetry, analytics or hidden network calls.
- New IPC handlers must validate every argument and go through `handle()` in `main.js`.
- New downloads must be pinned with a SHA-256 and use the allow-listed downloader.
- New agent tools need a permission kind and tests in `test/core.test.js`.
