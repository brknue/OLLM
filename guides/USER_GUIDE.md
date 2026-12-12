# OLLM user guide

## First start
OLLM shows what it found on your computer and recommends a starter set. *Install starter set* downloads the engine, one chat model and a small embedding model; progress is shown in **Models**. You can chat as soon as the chat model is installed.

## Chatting
- Type in the box and press **Enter** (Shift+Enter for a new line). **Esc** stops an answer.
- **Model menu:** *Auto* picks the best installed model for each request; the line above each answer shows which one and why. Pick a model to use it for the whole chat. Online models are marked *(online)*.
- **Attach** files (text, code, images) with the clip, drag and drop, or paste images. **Screenshot** shares one still image of a screen or window you pick. **Microphone** records your voice and turns it into text on your computer (install *Voice input* in Models first).
- **Branches:** edit a message or regenerate an answer; the arrows under a message switch between versions.
- **Private:** nothing is saved and memory is not used. Closing the tab forgets the chat.
- **Thumbs up/down** on local answers teach Auto which models work best for you.
- Right-click a chat in the sidebar to pin, rename, export or delete it. **Ctrl+K** searches all chats; press Enter to search the web instead.

## Agent mode
Turn on **Agent** to let the AI use tools: read and change files, run commands, search the web, save memory and load skills. What it may do depends on **Settings → Agent permissions**:
- *Read Only* — reads and searches, changes nothing.
- *Ask Before Acting* (default) — every change, command and web request asks you first.
- *Workspace Access* — may change files inside your workspace folders; commands ask.
- *Full Computer Access* — may act anywhere (confirmed in a Windows dialog). Destructive commands still ask.
- *Custom* — choose per action type.

Approval dialogs show exactly what will happen. After a run that changed files, **Undo these changes** restores them. **Stop all** (top right, Ctrl+Shift+X) ends every AI action immediately.

Add workspace folders in Settings or with **Open folder** in the Code tab.

## Deep research
Turn on **Deep research** and ask a question. OLLM plans searches, reads sources and writes a report with numbered citations, separating confirmed facts, single-source claims, conflicts and open questions. Choose the search provider in Settings (DuckDuckGo needs no key but may be rate-limited; SearXNG or Brave are more reliable).

## Your documents
**Knowledge & memory → Add folders** indexes text, Markdown, code and HTML files. Pick the knowledge base in the chat's documents menu to answer from them with [doc N] citations. *Reindex* picks up changes.

## Memory
Say "remember that…" in agent mode, or add facts in **Knowledge & memory**. Everything is listed there to edit, delete, export or import. Turn memory off with one switch.

## Models
**Models** shows your hardware, the performance profile, the engine and all models. *Verify* checks a file against its published checksum; *Benchmark* measures speed on your PC. *Import GGUF file* adds your own models; *Find models from other apps* reuses files from LM Studio, Ollama, Jan, GPT4All or the Hugging Face cache without copying them.


**Quick setup** (top of Models) downloads everything recommended for your PC in one go. Choose a level: *Ultra low* (smallest), *Low*, *Mid*, *High*, *Ultra high* or *Maximum usage* (everything that fits, including video, music and 3D). Each level shows its chat model, every item and the total size before anything downloads; items you already have are skipped, and *Stop after this item* pauses the queue.

Profiles: *Balanced* for daily use; *Maximum Performance* uses more memory and threads; *Maximum Quality* allows a longer context; *Low Resource* and *Battery Saver* keep the PC responsive (Battery Saver runs on the CPU).

## Code, terminal and browser
- **Code:** open a folder, edit with syntax highlighting, save with Ctrl+S, see git changes and commit. *Ask AI about this file* and *Write message with AI* open a chat with the content attached.
- **Terminal:** PowerShell, Command Prompt, Git Bash or WSL. *Explain output* sends the selection or last lines to a chat; *Suggest command* asks for a command without running it.
- **Browser:** isolated tabs with bookmarks. *Ask about this page* sends the page text to a chat.

## Images
Install *Image generation* in Models (about 5–7 GB), then describe the image in **Images**. The first image loads the model and takes longer.

## Online models (optional)
**Settings → Online providers:** add your API key (stored encrypted), choose model ids (*Fetch list* asks the provider), and test. Set a monthly spending limit and model prices in **Spending**. **Offline mode** blocks everything that would leave your computer.

## Workflows
**Workflows** (sidebar) turns a task into a team of AI agents you can see. Type what you want in the box at the top and click **Create workflow**.

1. OLLM checks which abilities the task needs (for example coding or translation) against your installed models and this PC. If a better model is missing it lists the names and download sizes; *Download all and build* gets them with one click, *Build with what I have* skips this.
2. The planner agent thinks the task through (shown under *What the planner considered*) and draws the workflow: it always starts at **You (prompt)** and ends at **Back to you**, with specialist agents, parallel branches, a reviewer and a final writer in between.
3. Click **Run**. Connections light up as work flows through the agents; each step shows its time and result when you click it, and the final answer appears on the right.

Everything runs on this computer. Tick **Online** to let a workflow also search the web, read web pages and use online models through your API keys (Settings > Online providers). Click a step to edit its name, role, instructions, ability, model or *Repeat for each item*; drag from a step's right dot to another step to connect them; *Add step*, *Tidy up* and *Fit* are above the canvas. Use **+** for another workflow tab; *All workflows* reopens or deletes saved ones.

## Updates
Click **Check for updates** at the bottom of the sidebar (or Settings > Startup and updates). When a newer version exists, OLLM shows what version it is, downloads it only after you click *Download and install*, and restarts into the new version when you click *Restart and install*. Your models, chats and settings are kept. With *Check for updates when OLLM starts* on, the button changes to *Update to x.y.z* by itself when a new release is out.

## Tabs and shortcuts
Right-click a tab to pin, duplicate, open in split view or close. Ctrl+click a tab to show it beside the current one. Drag tabs to reorder. Default shortcuts (change them in Settings): Ctrl+T new chat, Ctrl+W close, Ctrl+Shift+T reopen, Ctrl+Tab next, Ctrl+K search, Ctrl+B sidebar, Ctrl+, settings, Ctrl+` terminal, Ctrl+\ split, Ctrl+M models, Ctrl+Shift+X stop all.

## Websites and GitHub
The **Websites** button lists all CRB sites; **GitHub** opens the GitHub profile.

## Troubleshooting
- *Not enough memory to load this model:* choose a smaller model, the Low Resource profile or a shorter context (Custom profile).
- *The GPU engine failed:* OLLM falls back to Vulkan or CPU automatically; update your graphics driver for best speed.
- *Search asked for a human check:* wait a minute or switch to SearXNG/Brave in Settings.
- Everything OLLM did is in **Activity → Activity log**.
