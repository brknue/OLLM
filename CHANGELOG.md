# Changelog

All notable changes are listed here. Versions follow [semantic versioning](https://semver.org/).

## [1.5.0] - 2026-12-22

### Arachne, a researcher you can download

- Models → Model library has two new models tagged `researcher`: Arachne 4B (3.2 GB, also reads photos) and Arachne 9B (5.9 GB, made for questions that need several steps). Both are Qwen3.5 with built-in research instructions: answer first, cite every source, say what is missing.
- Research requests now go to a model tagged `researcher` when one is installed.
- Models with an extra layer that guesses the next words, such as Arachne, write faster. Measured on an RTX 5060: 182 instead of 103 tokens per second with Arachne 4B, 118 instead of 70 with Arachne 9B.

### Summarise my week

- Knowledge → "Summarise my week" reads this week's daily notes (YYYY-MM-DD.md) from your Obsidian vault and writes a summary (done, lessons, open tasks, patterns) into the week note (YYYY-Www.md, created in 06 Journal/Weekly if missing). Uses a local model only; running it again replaces the summary.

## [1.4.0] - 2026-12-19

### Ask your Obsidian vault, checked skills

- Knowledge → "Ask my Obsidian vault" finds your Obsidian vaults and indexes one, so a local model answers from your own notes.
- Installing a skill from the library now checks it right away and reports problems (and notes, such as reference files the library does not ship).

## [1.3.1] - 2026-12-18

### Workflows no longer fail on long research steps

- Parallel workflow steps each get their own fixed share of the model's memory, so two big research steps can no longer starve each other ("Context size has been exceeded").
- OLLM learns the real size of prompts from the engine and keeps every request inside the model's memory. In long agent steps it leaves out the oldest tool steps (and says so) when shortening long texts is not enough.
- When a model's thinking uses up the answer room, OLLM now asks again without thinking in every step, not only once per run. A cut-off tool request is reported as such instead of as a broken connection.
- Tested: a 13-step web research workflow (4 parallel researchers, Mid, Restrictionless) on Qwen3.5 9B with 8192 tokens of context ran to the end in 22 minutes with no errors and no skipped steps (before: failed every time). 20 reasoning test prompts: 20/20 correct.

## [1.3.0] - 2026-12-16

### More reliable web research

- Run an existing workflow again. OLLM turns long search instructions into short queries and can return up to 50 distinct links when requested.
- Automatic search uses DuckDuckGo, Mwmbl and Wikipedia, with GDELT for news and additional sources for technical topics. Use Settings to choose a single provider. Brave and SearXNG support multiple result pages.
- A workflow reader tries other links when pages fail. It can read up to eight pages from sixteen attempts and shows which results came from search snippets. When no page opens, the workflow reports the gap and continues.
- Deep research separates pages used in the report from additional links. Smaller models get excerpts from multiple publishers. Private chats have a separate search cache.
- For a number-only request, OLLM now checks basic arithmetic before the answer appears. The check handles parentheses, fractions and decimals locally.
- Fixed incomplete results after a smaller search, lost links in short answers and retries that sent error messages to search providers.

## [1.2.1] - 2026-12-16

- Get faster answers to simple arithmetic and short, answer-only questions on small local Qwen models. Detailed requests and tool use keep their usual reasoning settings.
- A stalled download now offers a resume after two minutes without data. OLLM keeps the partial file.
- This update includes the 1.2 improvements to multilingual Auto routing, long-chat recall, history recovery and model verification. In Models, press Ctrl+F or Cmd+F to search by task, license or hardware fit.

## [1.2.0] - 2026-12-16

### Better answers
- Auto understands more German and Turkish requests and uses the previous task for short follow-ups. Explicit translation requests take priority over code keywords. Text-only models no longer accept image requests silently.
- Long chats keep relevant earlier exchanges from the active branch, including names and decisions. A failed summary can fall back to those exchanges. Simple arithmetic gets an exact local check.
- Partial answers are marked as incomplete. Empty replies offer a retry. Tool requests with missing or malformed data are rejected.

### Everyday use and recovery
- Use Ctrl+F or Cmd+F in Models to filter by name, task, license, fits or installed. Escape restores the catalog.
- Model downloads recover from interruptions and disk errors. Verify checks every catalog part and vision file. Repair restores missing files while reusing verified parts.
- A damaged chat index can be rebuilt from intact chat files. Encryption stays required when the keychain is locked.
- Incognito keeps normal drafts and attachments in their own tab. Tab closing, editor saves, model imports and file undo handle overlapping actions more reliably.

## [1.1.0] - 2026-12-16

### Keep your place
- **Find in chat** with Ctrl+F or Cmd+F. Ctrl+K searches saved chats, opens the matching message and labels hits from other versions. Web search requires an explicit click.
- Right-click an answer to **Branch from here**. Continue in a separate chat while preserving the original. Quote either side of a conversation into a draft.
- Restore unsent text in regular open chat tabs. Incognito tabs stay out of saved sessions and the closed-tab list. Drafts and the conversation index respect the encryption setting.
- Retry an unanswered message after a restart or model failure. Edits retain their original attachments, and retrying an older answer leaves the next draft intact.

### Reliability
- Long chats load their messages and version history from one snapshot. Fixed issues with fast errors, duplicate tabs, Incognito editing, and undo actions disappearing after an answer.
- Keyboard focus reveals message buttons. Search highlights the selected message without changing the layout.
- Tested the desktop interface and local inference in isolated Windows, macOS and Linux profiles. Android updates have a [separate release page](https://github.com/brknue/OLLM/releases/tag/android-v1.1.0).

## [1.0.0] - 2026-12-13

The first stable release: everything from 0.1 to 0.9, checked once more screen by screen.

### Added
- **Right-click menus** almost everywhere: text fields (undo, cut, copy, paste, paste as plain text, select all, spelling suggestions and "Add to dictionary"), selected text (copy, Ask OLLM about this, search the web, read aloud), links (open, copy address), images (copy, save as), chat messages (copy, read aloud, redo, edit) and browser tabs (back, forward, reload). Menus work with the keyboard (arrows, Home, End, Esc).
- **Smoother interface**: short, calm animations (100 to 180 ms) when buttons are pressed and when menus, dialogs, messages and notifications appear. Colours are unchanged, and Windows' "reduce animations" setting turns them off.
- **More keyboard shortcuts** (Ctrl+/ or F1 shows them all): new Incognito chat, new browser tab, go to tab 1 to 9, go to the message box, copy, redo or read the last answer, Workflows, AI tools, Knowledge, zoom in, out and reset, full screen. Shortcuts with symbols also work on keyboards that need Shift for them (for example German ones), and in the terminal the shell keeps its own keys.

### Fixed
- With many tabs open, the active tab was squeezed to an icon and a lone close button; it now always shows its title and stays in view, and the tab bar scrolls with the mouse wheel.
- Focus mode, Ultra focus and Pause logged a false "PowerShell exited 1" error when a program closed while they were restoring it.
- The workflow speed button showed "Speed: Fast · ?" before a model was chosen.
- Leftover "Private chat" wording now says Incognito.
- A dependency of the PowerPoint tool listed an image library with a known denial-of-service flaw (never loaded by OLLM); it is now pinned to the fixed version, so the shipped app has no known vulnerable packages.

## [0.9.0] - 2026-12-13

### Added
- **Incognito chats** (replace Private): nothing about the chat is written on this PC (no history, log lines, memory, second brain, undo copies, saved tab or screenshot log), only local models are used, and the chat is forgotten when the tab or OLLM closes, on restart, shutdown or crash, when Incognito is turned off, and after 32 hours without use (also checked when the PC wakes up). The model engine is restarted afterwards so no text stays in its memory. Redo, Edit, Copy and Read aloud now work in Incognito.
- **Reasoning after Stop**: when you stop an answer, what the model wrote and thought so far is kept and saved, marked "Stopped by you".

### Fixed
- **Thinking loops and overthinking.** Local models now use their makers' recommended sampling (for Qwen3.5 and Qwen4: top-k 20 and a presence penalty against repetition), and a loop guard stops thinking that repeats itself, keeps doubting a decided answer, or runs far too long for the question. The model then answers from its own notes. On 20 test prompts with Qwen3.5 9B: 20/20 correct instead of 19/20, 41% less time, 38% less thinking; "If I have 3 apples and eat one, how many do I have?" took 108 s and never answered before, now 14 s.
- A model that spent all its room thinking and gave no answer now answers again without thinking instead of showing an empty reply.
- **Redo** failed with "Cannot read properties of undefined (reading 'id')" on the first message of a chat, and answered the wrong message later in a chat.
- **Read aloud** can be stopped (click again or Esc), no longer overlaps, starts speaking at once, reads long answers fully (sentence by sentence; Windows voices no longer stop after about 15 seconds), skips links, code and formatting, and picks a voice for the text's language (Kokoro for English, otherwise a matching Windows voice).
- Leftover temporary voice recordings from a crash are deleted at the next start.

## [0.8.1] - 2026-12-13

### Fixed
- **Workflows keep going when one step fails.** Before, a single step that still failed after the error fixer stopped the whole workflow, including the steps running next to it. Now that step is skipped with a note the next steps can see, and the result says what is missing. The workflow still stops when more than a third of its steps fail or the same error repeats (a real problem, such as no model).
- Answers keep at least about a third of the model's context free, so long research steps are not cut off mid-answer.
- A workflow started before OLLM had detected the PC's hardware (first start, or after Clear OLLM) failed every step with "Cannot read properties of null".
- Development test runs no longer write into the user's Documents\OLLM folder.

### Tested
- A 13-step research workflow (4 parallel web researchers with tools, Mid speed, Restrictionless) on Qwen3.5 9B with an 8192-token context ran to the end in 37 minutes with no errors (`test/e2e/workflow-stress.e2e.js`).

## [0.8.0] - 2026-12-13

### Added
- **Clear OLLM** (Settings): resets OLLM to how it was at its first start, after two confirmations. You can keep downloaded models and AI tools so they need no new download. Files in your own folders are kept.
- **Ultra panic** now also deletes the folders OLLM created outside its data folder (Documents\OLLM, where agents save files). OLLM marks the folders it creates, so a folder of yours with the same name is never deleted.
- **Website**: the newest version comes first with its notes and screenshots, and every older version is listed with its notes and downloads.

### Fixed
- Big workflow steps (and long chats) no longer stop with "Context size has been exceeded": OLLM limits each answer to the room left in the model's context and shortens the longest inputs when a prompt does not fit.
- Ultra panic's cleanup now also stops ComfyUI and other helper programs running from OLLM's data folder, so their files can be deleted.

## [0.7.2] - 2026-12-13

### Fixed
- Switching a workflow to Restrictionless failed with "Invalid argument" (the access name was longer than the app allowed).

## [0.7.1] - 2026-12-13

### Added
- **Video analyzer** MCP server suggestion: an agent can watch a TikTok, YouTube, Instagram, X or Vimeo link (transcript, key frames, on-screen text). Together with the Playwright browser server, an agent can search a site, open videos and links, and analyse them.

## [0.7.0] - 2026-12-13

### Added
- **Restrictionless mode** in chat and workflows: removes every OLLM permission limit (no questions, no blocks, including credentials files and disk or system commands) after a Windows confirmation. The AI models keep their own built-in rules.
- **Ultra focus** (hover the Focus button): OLLM fills the screen, other screens go black and every other program is frozen (not closed, nothing lost) while Windows, drivers, Codex, ChatGPT, Claude and Claude Code keep running. Ctrl+Alt+F or Exit Ultra focus brings everything back; a watchdog unfreezes everything if OLLM ever closes unexpectedly.
- **Error-fixing agent** in workflows: when a step fails, it finds the cause, retries the step once with a fix, and saves the lesson on the step so later runs avoid the error (shown and clearable in the step editor).
- **3D model makers** (ComfyUI tools): Pixal3D + TRELLIS.2 (photo to textured GLB) and TripoSplat from the TripoSR team (GLB, Gaussian splat and turntable video).
- **Text, data and image models**: GLiNER2 (find names, places, dates and more), Chronos-3 (forecasting), Granite Embedding Vision R2 (search images and scans by meaning) and StarVector 1B (image to SVG, needs a Hugging Face token with BigCode access). They use the Python and GPU PyTorch of OLLM's ComfyUI and work offline once downloaded.
- **Videos in chat**: attach or drop a video and OLLM watches it (evenly spaced frames plus a transcript of its sound) so a vision model explains it scene by scene with timestamps.
- **Control PC** in chat: the AI sees your screen and uses the mouse and keyboard to do a task (confirmed once; Ctrl+Alt+X stops it anywhere).
- **200 more skills** (911 in total) from the official skill collections of Anthropic, OpenAI, Hugging Face, Google, Cloudflare, Microsoft, Stripe, Sentry, Expo, Vercel and others, plus marketingskills and pm-skills.
- **20 more MCP servers** (51 suggested), including Supabase, MongoDB, DuckDB, Pandoc, Jupyter, Azure, AWS, Figma, Perplexity and Jira/Confluence.

### Fixed
- Workflow steps no longer fail when a model writes an invalid tool call (it is told and retries), when web search finds nothing (that is a result, not an error) or when DuckDuckGo blocks automated searches.
- Agents without a workspace now save files to Documents\OLLM instead of OLLM's program folder.
- Removed every emoji from the interface.

## [0.6.0] - 2026-12-13

### Added
- **ComfyUI tools** (AI tools page). OLLM installs its own private ComfyUI 0.48.0 portable, starts it only while a tool runs (127.0.0.1, offline, no API nodes) and closes it after 10 idle minutes. Tools, each tested on an RTX 5060 8 GB:
  - **BiRefNet** background removal (MIT).
  - **Depth Anything 3 Base** depth maps for photos and videos (Apache-2.0).
  - **SDPose** whole-body pose skeletons with an RT-DETR person finder (MIT).
  - **SAM 3.1**: cut out anything you name, e.g. "dog" (Meta SAM License: free, commercial use allowed, with usage rules; marked "Own license").
  - **Wan 2.2 Animate** motion transfer (Apache-2.0, 25 GB, best with 12 GB graphics memory), built from ComfyUI's own template.

## [0.5.1] - 2026-12-13

### Fixed
- MOSS-SoundEffect: the AI tools page now says it needs a 12 GB graphics card (on 8 GB cards it was far too slow), and on cards under 11 GB its text encoder runs on the CPU so it can start at all.

## [0.5.0] - 2026-12-13

### Added
- **New models with automatic routing**: Qwen4 35B-A3B (tested: 12.9 tokens/s on an 8 GB GPU), PaddleOCR-VL 1.8 (OCR), Arctic Text2SQL R1 7B (SQL), FutureCAD 7B (text to CAD, builds STEP/STL with CadQuery), Sweep Next-Edit 1.5B (code editor *Next edit*), Qwen3 Reranker 0.6B (knowledge-base re-ranking), CodeRankEmbed (code search), Wan 2.2 T2V A14B (video), and GLM-5.2 and DeepSeek V4 Pro for future hardware. Large models can now be split across several files.
- **AI tools** page: Qwen3-ASR 1.7B/0.6B (voice input, chosen automatically), Chatterbox Multilingual V3, Demucs HTDemucs, Basic Pitch, DeepFilterNet3, Real-ESRGAN x4plus and Anime 6B, RIFE and MOSS-SoundEffect V2, each a pinned, checksummed local program.
- **Connections**: private Python toolbox (python-docx, ReportLab, openpyxl, SymPy, pandas, optional CadQuery), Blender and LibreOffice for agents (new `run_python`, `blender_script`, `convert_document` and `make_presentation` tools, the last using PptxGenJS), and status for Ollama, ComfyUI, Wan2GP and Qdrant.
- **Focus mode**, **Optimize PC**, **Pause** (short and long, with continue after restart) and **Ultra panic** (three confirmations) in the top bar.
- **Offline knowledge**: compressed Wikipedia packs served by Kiwix; search and research use them offline.
- **600 more skills** (711 in total) from wshobson/agents, alirezarezvani/claude-skills, VoltAgent, davepoon/buildwithclaude (MIT/Apache plugins only), K-Dense scientific skills and others, all pinned to a commit and scanned for unsafe content; Quick setup's levels now install 12 to 711.
- **24 more recommended MCP servers** (31 in total), each checked on npm or PyPI.

### Fixed
- Qwen3 Embedding now uses the pooling it was trained with (last token), which improves search quality.

## [0.4.1] - 2026-12-13

### Added
- **11 OSINT and investigation skills** in the skill library (now 111 skills), in a new "OSINT and investigations" category:
  - **openplanter-public-records**: cross-reference campaign finance, contracts, lobbying, corporate registries, sanctions and offshore leaks, based on [OpenPlanter](https://github.com/ShinMegamiBoson/OpenPlanter).
  - **gods-eye-view-geoint**: geospatial OSINT from public live feeds (flights, ships, satellites, earthquakes, fires, recent satellite imagery), based on [God's Eye View](https://github.com/bilawalsidhu/gods-eye-view).
  - **bluehood-bluetooth-privacy**: what your own Bluetooth devices reveal and how to set up the [Bluehood](https://github.com/dannymcc/bluehood) scanner responsibly.
  - From MIT-licensed skill collections found on GitHub: osint-methodology, source-assessment and domain-investigation and competing-hypotheses ([Liberty91LTD/cti-skills](https://github.com/Liberty91LTD/cti-skills)), osint-recon and personal-opsec ([briiirussell/cybersecurity-skills](https://github.com/briiirussell/cybersecurity-skills)), verification and photo-geolocation ([assafkip/investigators-copilot](https://github.com/assafkip/investigators-copilot)).
  - All are adapted to work with OLLM's own web search and page fetching (paid-API and script steps removed), keep their sources' ethics rules, and name the exact upstream commit. Quick setup's Maximum level now installs all 111.

## [0.4.0] - 2026-12-13

### Added
- **Sleep mode** for when you are away.
  - **Chat:** the AI never asks you questions or waits for confirmation. It looks things up on the web itself, decides on your behalf and ends with the assumptions it made. Actions that would need your permission are skipped, so chat gains no extra powers.
  - **Workflows:** fully autonomous. Every agent may create, change and delete files and repositories anywhere, run any command, install software, use git and GitHub, and search the web, without asking. Turning it on is confirmed in a Windows dialog; the toolbar shows it while it is on, the PC is kept awake until the run finishes, every action is logged in Activity, file changes can be undone and Stop/Panic ends everything. Still refused even in Sleep mode: commands that wipe a disk, break Windows or shut the PC down (formatting or partitioning drives, boot configuration, deleting a whole drive or the Windows/Program Files/Users folders), and credentials files.
- Workflow agents never ask questions in any mode; they state what they assumed.

## [0.3.1] - 2026-12-12

### Changed
- **Speed levels are much further apart, because slower levels really do more.** From Rabbit (about a minute) to Snail (up to about 5 hours): more agents, longer answers, 2-3 independent drafts per agent merged into the best version, up to 3 self-review rounds per agent (a strict critique, then a revision, stopping early when nothing is left to fix), extra reviews for the final writer, more fix rounds per If step, a design review by the planner, hidden thinking for reasoning models and a longer context. Each level has a time cap (Rabbit 1.5 min … Snail 5 h): it uses the most capable model that fits the cap and, when only a slow model is installed, trims its extras until it fits. The setup dialog lists what each level does.
- New workflows start at **Fast** (Mid now does drafts and reviews and takes longer).

## [0.3.0] - 2026-12-12

### Added
- **If steps and fix loops in Workflows.** An If step asks a yes/no question about its input ("did the tester report bugs?"); its branches can go back to an earlier step, e.g. tester → bugs found? → debugger → tester, up to a set number of rounds, then continue. The planner designs such check-and-fix loops itself; you can add them with *Add step* or right-click → *Add an If check after it*. Loops are drawn as purple arcs, yes/no branches in green and red.
- **Parallel agents.** Steps start as soon as their inputs are ready; agents that wait for no one run at the same time on parallel slots of the local model when this PC has room (measured on an RTX 5060 + 9B model: 2 slots, 1.4× faster; 3 slots would push the model off the GPU, so OLLM picks 2).
- **Choose before building:** how much of the computer the agents may use (No access, Read only, Ask before acting, Full access confirmed in a native dialog; agents marked *Uses the computer* then work with files, the terminal and tools like git) and the speed: Rabbit, Ultra fast, Fast, Mid, Slow, Ultra slow, Snail, each with the model it uses and the estimated time on this PC.
- **100 expert skills** shipped with OLLM (94 adapted from VoltAgent/awesome-claude-code-subagents, 6 from obra/superpowers, both MIT). Workflow agents get the skills that match their role; Quick setup installs the top 12 to 100 by level; chat agents list only the relevant ones.
- **Second brain:** a local knowledge graph that learns from every chat answer and workflow run in the background (private chats excluded, can be turned off), merges what it already knows, groups knowledge into communities and is recalled before chat and workflow answers. Graph view in the layout of Graphify (search, node info, communities legend with hulls, stats), notes, forget, clear.
- Planner and If-step judges use structured JSON output (llama.cpp grammar), so local models produce valid workflows.

### Fixed
- Steps could not be deleted with the Delete key; Delete, right-click → *Delete step* and the panel button now all work, and deleting keeps the flow connected.
- Translation-only and image-only models are no longer picked as general agents or judges.
- End-to-end screenshots now capture the live window even when it is in the background.

## [0.2.5] - 2026-12-12

### Added
- **Workflows**: a new section where you describe a task and a planner agent designs a multi-agent workflow for it, shown on a node canvas (pan, zoom, drag, connect). Every workflow starts with your prompt and ends back with you. The planner first analyses the task (goal, deliverable, subtasks, every agent that could help, risks and checks), then builds the graph: specialist agents with their own instructions and abilities, parallel branches, merges, "repeat for each item" loops, a reviewer and a final writer. Runs fully offline on local models; with **Online** ticked it may also use web search, reading web pages and online agents through your API keys. Before planning it checks which abilities the task needs against your installed models and PC, lists missing models with their size, and downloads them with one click only if you agree. One tab per workflow; all workflows are saved.

## [0.2.4] - 2026-12-12

### Added
- **Check for updates** button in the sidebar, visible everywhere. It shows "Update to x.y.z" when a newer release exists (also after the optional start-up check), then asks before downloading, shows download progress, and offers *Restart and install*. Models, chats and settings are kept.

### Fixed
- The start-up update message pointed to the wrong place in Settings, download progress was never shown, and each check added another progress listener.

## [0.2.3] - 2026-12-12

### Added
- **Quick setup** in Models: one button that downloads the recommended models for this computer. Pick a level (Ultra low, Low, Mid, High, Ultra high, Maximum usage); OLLM chooses the chat model, file-search model, voice, image, music, video and 3D components that fit your RAM, GPU and disk, and shows every item and the total size before downloading.

### Fixed
- Development end-to-end test runs now use a temporary data folder unless `OLLM_DATA_DIR` is set, so they never touch an installed copy's data.

## [0.2.2] - 2026-12-12

### Added
- **Kimi Linear 48B-A3B** (Moonshot AI, MIT) in the model library: the strongest open-source Kimi that runs on a PC (48B mixture-of-experts with 3B active parameters, hybrid linear attention for long context), Q3_K_M, about 23 GB.
- **Moonshot (Kimi)** as an optional online provider, for the flagship Kimi K3 / K3.1-Pro models with your own key.

## [0.2.1] - 2026-12-12

### Fixed
- Long pages (Settings, Models, Knowledge, Activity, Create, Automations) could not scroll.
- Opening a page twice quickly could show its sections twice.
- Updates now install silently and restart OLLM, instead of opening the setup wizard.

### Verified
- Updating an installed 0.1.0 to 0.2.0 through Settings > Check for updates works (download verified, installed in place, app restarted).

## [0.2.0] - 2026-12-12

### Added
- **Video generation** (Wan 2.2 TI2V 5B via stable-diffusion.cpp): text-to-video and image-to-video, saved as WebM.
- **Music generation** (ACE-Step 1.5 via acestep.cpp, built from source by OLLM's CI): songs with vocals or instrumentals from a description and optional lyrics.
- **3D model generation** (TRELLIS.2 via trellis.cpp): textured GLB models from one picture.
- **Create studio** replaces Images: image, video, music and 3D in one place.
- **Local text to speech** (Kokoro via sherpa-onnx), **hands-free voice conversation** (voice activity detection + whisper), an **opt-in wake word**, and **noise removal** for recordings.
- **PDF, Word, Excel, PowerPoint and OpenDocument** reading for attachments, knowledge folders and PDFs found on the web.
- **Automations:** a visual workflow builder (AI steps, web search, page reading, skills, agents; parallel steps), templates, and **scheduled tasks** whose results arrive as conversations.
- **Multi-agent Team mode** in chat: planner, parallel specialists, reviewer and writer.
- **LoRA adapters** (attach, scale, toggle), **model conversion** (llama-quantize) and **fine-tuning** of small models (llama-finetune).
- **Local API:** an opt-in OpenAI-compatible endpoint on 127.0.0.1 with a key, including "auto" routing and embeddings.
- **Model comparison** button in chat.
- **From CrbHub:** tracker and ad blocking, HTTPS-only and third-party cookie stripping for browser tabs, cookie-banner hiding, a **Panic** button, and DNS and website-security tools for the agent.
- **Better keyless search:** DuckDuckGo plus Wikipedia, Stack Overflow, arXiv and GitHub, merged and cached; DuckDuckGo pauses for 10 minutes after a bot check instead of failing.
- **Linux (AppImage) and macOS (dmg) builds**, self-tested in CI.

### Fixed
- Chat events that arrived before the run id was known were dropped, so new chats could lose their conversation id and Team answers did not appear.

## [0.1.0] - 2026-12-12

First public release.

### Added
- Local inference with llama.cpp (pinned build b13171): CUDA 13, CUDA 12, Vulkan and CPU builds, chosen automatically from the detected hardware, with fallback to Vulkan/CPU when a GPU engine fails. Servers bind to 127.0.0.1 with a random port and key; idle models unload.
- Hardware detection (CPU, RAM, GPUs with real video memory, disk) and performance profiles: Maximum Performance, Balanced, Maximum Quality, Low Resource, Battery Saver, Custom.
- Model library with 17 Apache-2.0/MIT models (chat, reasoning, code, vision, OCR, translation, embeddings), hardware-fit recommendations, a first-run starter set, resumable SHA-256-verified downloads, verification, benchmarks, GGUF import and discovery of models from LM Studio, Ollama, Jan, GPT4All and the Hugging Face cache.
- Automatic model routing by task and complexity, learning from measured speed and feedback.
- Chat with tabs, split view, branches, edit/regenerate, attachments, pasted images, screenshots, voice input (whisper.cpp), read aloud, private chats, personas, prompt library, export, global search and session restore.
- Agent with file, search, command, web, memory and skill tools; permission modes (Read Only, Ask Before Acting, Workspace Access, Full Computer Access, Custom); approvals with command previews; taint-based prompt-injection defence; undo of file changes; Stop all.
- Deep Research with cited reports; web search via DuckDuckGo, Wikipedia, SearXNG or Brave; SSRF-safe page reading.
- Memory (view, edit, delete, export, import) and knowledge folders with hybrid BM25 + embedding search; optional encryption at rest.
- Code editor (CodeMirror) with explorer, git status/diff/commit and AI helpers; real terminal (PowerShell, Command Prompt, Git Bash, WSL).
- Isolated browser tabs with bookmarks and "Ask about this page".
- MCP client (stdio) with per-server permissions; Skills library with six built-in skills.
- Optional online providers (OpenAI, Anthropic, Gemini, OpenRouter, Mistral, Groq, Hugging Face, custom) with encrypted keys, usage and cost tracking, spending limit and offline mode.
- Image generation with stable-diffusion.cpp (Z-Image-Turbo, FLUX.2 klein 4B).
- Windows installer (NSIS): folder choice, shortcuts, uninstaller that asks before deleting data, verified updates via GitHub Releases.
- Websites menu and GitHub button linking the CRB sites.
