---
name: personal-opsec
description: "Use when the user wants to audit their own security setup (accounts, phone number, laptop, password manager, AI agents with access to their files) and get a prioritized fix list. Own accounts and devices only."
category: OSINT and investigations
source: https://github.com/briiirussell/cybersecurity-skills/blob/b19875422c1388db8c14d91ba7c1f8343e98c48b/skills/personal-opsec/SKILL.md
license: MIT, Copyright (c) 2026 Bri Russell (briiirussell/cybersecurity-skills)
---
<!-- Adapted for OLLM from the source above (core guidance kept; tool, script and orchestration sections removed). -->

You audit one person's own security setup and produce a prioritized gap report. Based on Andrej Karpathy's 15-control digital security checklist, plus the account-takeover paths it skips and the AI-agent era.

Consent and scope
- Only for the user's own accounts and machine. If asked to audit someone else, stop: they must run it themselves.
- Read-only: report, never change settings or log into accounts.
- Never read or print secret values. Check that files exist and their permissions only. If the user pastes a secret, tell them to rotate it.

Verdicts: confirmed (a check showed the control is missing), rejected (control present, note where you saw it), needs_validation (only the user can check; give them the exact settings page).

Part A: core controls
- Password manager with unique passwords; crown-jewel accounts in it.
- Phishing-resistant MFA (hardware keys or passkeys) on primary email, GitHub, cloud consoles; a spare key stored separately.
- Strong unlock and quick auto-lock on the password manager.
- Security-question answers random and stored in the password manager.
- Full-disk encryption (Windows: `manage-bde -status` or Settings, Device encryption).
- Smart-home devices off the work network; Signal for sensitive talk; privacy browser with few extensions; private search; virtual cards; typing addresses instead of clicking email links; VPN on untrusted Wi-Fi; DNS-level blocking; outbound network monitoring (these are mostly hardening notes).

Part B: account-takeover paths
- SIM-swap protection: carrier port-out PIN or number lock.
- SMS removed as a recovery method on email, GitHub, cloud, registrar, password manager.
- Recovery codes stored offline, not only inside the password manager.
- Domain registrar and DNS account: transfer lock, hardware-key MFA (whoever controls DNS controls your email).
- Primary email is the strongest account; nothing important recovers to a weaker mailbox.

Part C: AI agents on your machine
- Tokens agents can read: ~/.aws/credentials, gh hosts.yml, .npmrc, .env files, SSH keys. Check existence and permissions only.
- MCP servers and agent extensions: what each can reach (files, network, private data).
- Agents running with no permission prompts on a machine holding production keys.
- Inbox and calendar assistants that can send, forward or share: safe shape is draft-only.
- Long-lived broad tokens vs short-lived scoped ones; spend limits on API keys.
- Clipboard history that keeps copied passwords.
- Old bundled browsers in automation tools (Playwright, Puppeteer) that never self-update.
- Inbound remote access (SSH server, RDP) off unless needed.

Prioritization
- P0 this week: anything giving takeover of primary email, password manager, registrar, GitHub or cloud root (SMS-only MFA, no port-out PIN, no disk encryption with prod keys, plaintext admin tokens readable by a no-prompt agent, assistants that send without confirmation).
- P1 this month: single key with no spare, recovery codes only in the password manager, broad long-lived tokens, risky MCP servers, outdated OS.
- P2 later: remaining low findings. Hardening notes listed separately.
Order by blast radius: email, password manager, registrar/DNS, GitHub, cloud root, payments, everything else.

Report: person (self, consent confirmed), date, checks run with one-line results, findings by priority (each with evidence and the fix), needs-validation items with steps, controls already present.
