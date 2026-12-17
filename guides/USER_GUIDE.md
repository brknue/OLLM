# OLLM user guide

## First start
OLLM shows what it found on your computer and recommends a starter set. *Install starter set* downloads the engine, one chat model and a small embedding model; progress is shown in **Models**. You can chat as soon as the chat model is installed.

## Chatting

Auto recognizes English, German and Turkish requests and uses the previous task for short follow-ups. For images, choose a local vision model or an image-capable online model explicitly. If a conversation grows too long, OLLM prioritizes recent exchanges and earlier turns matching the question on the current branch. Repeat important constraints when precision matters. For simple arithmetic, the app provides a checked result to the model. The model still writes the final answer.

Starting Incognito from a chat with a draft or an attachment opens a separate private tab. Close that tab to return to the original draft. If a response ends unexpectedly, an incomplete label lets you know to use **Redo**.
- Type in the box and press **Enter** (Shift+Enter for a new line). **Esc** stops an answer.
- **Model menu:** *Auto* picks the best installed model for each request; the line above each answer shows which one and why. Pick a model to use it for the whole chat. Online models are marked *(online)*.
- **Attach** files (text, code, images) with the clip, drag and drop, or paste images. **Screenshot** shares one still image of a screen or window you pick. **Microphone** records your voice and turns it into text on your computer (install *Voice input* in Models first).
- **Branches:** edit a message or regenerate an answer; the arrows under a message switch between versions.
- **Incognito:** nothing about the chat is saved on this PC: no history, no log lines, no memory, no second brain, no undo copies of files, and the tab is not restored. Only models on this PC are used. The chat is forgotten when you close the tab or OLLM, when the PC restarts, shuts down or crashes, when you turn Incognito off, and after 32 hours without use. Copy, Read aloud, Redo and Edit work as usual.
- **Thumbs up/down** on local answers teach Auto which models work best for you.
- Right-click a chat in the sidebar to pin, rename, export or delete it. **Ctrl+K** searches saved chats. Enter opens the first matching conversation. To send a query to the web, choose the separate web result while online.
- **Ctrl+F** or **Cmd+F** searches the active chat. Pick a result to jump to it. A result marked *Other version* in saved chat search opens the matching branch.
- Right-click an answer and choose **Branch from here** to start a separate conversation with the history up to that answer. **Quote in reply** inserts the message at your cursor.
- Regular open tabs restore unsent text from the last saved session. Attachments are excluded from drafts. If a chat ends with an unanswered question, choose **Answer last message** after reopening it.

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
Turn on **Deep research** in chat and ask a question. OLLM searches for the topic, opens pages, extracts notes and checks for gaps. The report lists sources it used separately from extra results. If the final summary fails, OLLM shows the source notes it could extract. Check important claims against the linked pages.

In **Settings → Web search**, choose **Automatic** to search without a key. Queries can go to DuckDuckGo, Mwmbl and Wikipedia. Depending on the topic, OLLM can also use GDELT for news, arXiv for papers, Stack Overflow for programming and GitHub for repositories. Keep private information out of online queries, including in Incognito chats. Select **Wikipedia only**, a **SearXNG** instance you trust or **Brave Search** with your own API key to limit the online search provider. Large requests and follow-up queries can use several API calls.

For an existing workflow, enable **Online** and run it again. A search step works best with a short topic such as *James Webb Space Telescope infrared spectroscopy*. Ask for a specific number of links, up to 50. Connect a reader to the search step to open pages. OLLM tries up to 16 links to read up to eight pages per reader. Select the step to see the progress and results. The number of useful results depends on indexing, access and provider limits.

## Your documents
**Knowledge & memory → Add folders** indexes text, Markdown, code and HTML files. Pick the knowledge base in the chat's documents menu to answer from them with [doc N] citations. *Reindex* picks up changes.

## Memory
Say "remember that…" in agent mode, or add facts in **Knowledge & memory**. Everything is listed there to edit, delete, export or import. Turn memory off with one switch.

## Models
**Models** shows your hardware, the performance profile, the engine and all models. Press **Ctrl+F** or **Cmd+F** and search for a model name, task or license. Try `vision fits` or `installed`. Escape clears the filter. *Verify* checks all parts of a catalog model, including its vision file. For a missing part, select *Repair* in the library. Verified files are reused. If a download stalls for two minutes, check your connection and resume to keep the progress already saved. *Benchmark* measures speed on your PC. *Import GGUF file* adds your own models; *Find models from other apps* reuses files from LM Studio, Ollama, Jan, GPT4All or the Hugging Face cache without copying them.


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

1. **Choose two things first.** *Computer access*: No access (agents only think and write), Read only, Ask before acting, or Full access (agents may change files, run commands and use tools like git and GitHub without asking; you confirm this in a separate Windows dialog; clearly destructive commands still ask). *Speed*: Rabbit (about a minute), Ultra fast, Fast, Mid, Slow, Ultra slow or Snail (up to about 5 hours), each showing the model it uses, the estimated time on your PC and what it does. Slower levels use more agents and longer answers, let every agent write several drafts and merge the best, review and revise their own work up to three times, give the final writer extra reviews, allow more fix rounds, have the planner review its design and turn on deep thinking. If only a slow model is installed, a level trims its extras so it stays within its time.
2. **Models and skills.** OLLM checks which abilities the task needs against your installed models and PC. If something is missing it lists the names and sizes; *Download all and build* gets them with one click.
3. **The planner designs the team**: specialists in parallel branches, checks such as *Bugs found?* whose **yes** branch sends the work back to a debugger and then to the tester again (up to a few rounds), and a final writer. Every workflow starts at **You (prompt)** and ends at **Back to you**.
4. **Run.** Steps start as soon as their inputs are ready, several at once when your PC has room. Connections light up as work flows; If steps show their answer, loops show the round, and the answer appears on the right.

Edit anything: click a step to change its role, instructions, skills, ability, model, *Repeat for each item* or *Uses the computer*; click an If step to change its question and maximum rounds. Drag from a step's right dot to connect it (from an If step you choose yes or no; a branch back to an earlier step makes a loop). Right-click a step to delete or duplicate it or add an If check after it; select a step or connection and press Delete. The Access and Speed buttons above the canvas change those choices later. Tick **Online** to allow web search, web pages and online models through your API keys.

## Sleep mode
**Sleep** (a chip under the chat box) makes the AI work without you: it never asks questions, looks things up on the web itself, decides on your behalf and lists its assumptions at the end. Anything that would need your permission is skipped instead of asking.

**Sleep mode** (button above the workflow canvas, or the last card under *Computer access*) runs a workflow fully on its own: agents may create, change and delete files and repositories anywhere, run commands, install software, use git and GitHub and search the web, all without asking. You confirm it once in a Windows dialog. The PC stays awake until the workflow is finished. Even in Sleep mode OLLM refuses commands that would wipe a disk, break Windows or shut the PC down, and never touches credentials files. Everything the agents did is listed in **Activity**; file changes can be undone there; **Stop** or **Panic** ends everything. Web pages the agents read could try to mislead them, so use Sleep mode for tasks you trust.

## Focus, Optimize, Pause and Ultra panic
The buttons at the top right control the whole PC:
- **Focus** gives OLLM all of your PC's power. Every other program drops to the lowest CPU priority (it keeps running; nothing is closed), while OLLM, Codex, ChatGPT, Claude and Claude Code run at high priority and Windows uses its maximum performance power plan. Click again and everything is restored exactly. If OLLM closes while Focus is on, priorities are restored at the next start.
- **Optimize PC** switches to the maximum performance power plan, makes OLLM use your fast graphics card, unloads idle models, deletes temporary files older than a day and shows what slows your PC down. *Undo* restores the power plan and graphics setting.
- **Pause → Short pause** freezes all AI work instantly and frees graphics memory, for gaming. **Continue** picks up exactly where it stopped. **Pause → Long pause** saves the progress of running workflows and chats in under a minute and closes OLLM so you can turn off the PC; next time OLLM offers to continue (finished workflow steps are not run again) and deletes the saved data once used.
- **Panic** stops all AI, turns off the microphone, forgets Incognito chats and wipes browser data.
- **Ultra panic** deletes everything OLLM stored (models, chats, memory, knowledge, skills, keys, settings, logs) and the folders it created (Documents\OLLM), uninstalls OLLM and removes its shortcuts. It asks three times in Windows dialogs. Files your agents created in your own folders are kept, and so is the installer you downloaded.

## Ultra focus, Restrictionless and Control PC
- **Ultra focus** (hover the Focus button): the PC is used only for AI. OLLM fills the screen, other screens go black and every other program is frozen until you turn it off with *Exit Ultra focus* or Ctrl+Alt+F. Frozen programs keep their windows and data. Windows, drivers, Codex, ChatGPT, Claude and Claude Code keep running.
- **Restrictionless** (a chip in chat, a button above the workflow canvas): OLLM stops asking and stops blocking anything for that chat or workflow, after a Windows confirmation. Only for tasks you fully trust.
- **Control PC** (a chip in chat): the AI looks at your screen and uses the mouse and keyboard. OLLM minimizes itself while it works; Ctrl+Alt+X stops it from anywhere.
- **Videos in chat**: drop or attach a video; OLLM takes frames and transcribes the sound, then a vision model explains it.

## AI tools
**AI tools** (sidebar) installs and runs extra models as small separate programs: Qwen3-ASR (voice input; used automatically instead of Whisper once installed), Chatterbox Multilingual V3 (speak text in 23 languages), Demucs (split a song into vocals, drums, bass and other), Basic Pitch (audio to a MIDI file), DeepFilterNet3 (noise removal), Real-ESRGAN (4x upscaling, also for anime), RIFE (in-between frames from two images) and MOSS-SoundEffect V2 (sound effects from a description). Results go to the `studio` folder in OLLM's data folder.

The **ComfyUI tools** card adds image and video models that run inside ComfyUI: background removal (BiRefNet), depth maps for photos and videos (Depth Anything 3), pose skeletons (SDPose), cutting out anything you name (SAM 3.1) and motion transfer (Wan 2.2 Animate: a person in a photo copies the motion of a video). Click *Install ComfyUI* once (2 GB download), then *Install* for each tool. OLLM runs its own private, offline copy of ComfyUI only while a tool works.

The **Connections** card finds other free programs: install the private **Python toolbox** (Word, PDF, Excel, SymPy, pandas, optional CadQuery) with one click; OLLM detects **Blender** and **LibreOffice**, and shows whether **Ollama**, **ComfyUI**, **Wan2GP** and **Qdrant** are running. Agents can then run Python, Blender scripts and document conversions, and make PowerPoint files, always under your permission mode.

## Automatic model choice
OLLM picks the best installed model for each request: images with "read the text" go to PaddleOCR-VL, SQL questions to Arctic Text2SQL, CAD requests to FutureCAD (and, with CadQuery installed, the part is built into STEP and STL files), code to a coding model, and so on. Knowledge bases re-rank their results with Qwen3 Reranker and index code folders with CodeRankEmbed when those are installed. In the code editor, **Next edit** (Alt+]) asks Sweep Next-Edit to predict your next change. Models load when needed and unload after a few idle minutes. GLM-5.2 and DeepSeek V4 Pro are listed for future hardware (256 GB and 384 GB of RAM).

## Offline knowledge
**Knowledge & memory → Offline knowledge** downloads compressed Wikipedia packs (from 0.3 GB for the top articles to 53 GB for all of English Wikipedia). Search can use installed packs without an internet connection. Deep research and online workflow steps require web access.

## Clear OLLM
Settings > Clear OLLM resets OLLM to how it was the first time you opened it. It asks twice. In the first question you can tick "Keep downloaded models and AI tools" so you do not have to download them again. Files in your own folders, and in Documents\OLLM, are kept. Ultra panic, in contrast, deletes everything including Documents\OLLM and uninstalls OLLM.

## Workflow errors
When a workflow step fails, the **error-fixing agent** looks at why, retries the step once with a fix and saves a short lesson on that step. Later runs follow the lesson. Click a step to see or clear its lessons.

## Second brain
**Second brain** (sidebar) is a map of everything OLLM has learned from your work. After each chat answer and workflow run it notes the project and the concepts, tools, people and facts involved, connects them with what it already knew and groups related knowledge into coloured communities. Private chats are never added. When you ask something later, the relevant part of the map is given to the model, so answers build on earlier work.

Search for a node, click it to see what it is, which chats and workflows it came from and what it is linked to; tick communities on or off; *Add note* teaches it something directly; *Forget this* and *Clear* remove knowledge. Switch off *Learn from my chats and workflows* or *Use it when answering* at the top of the sidebar. Everything stays in `brain.json` in OLLM's data folder.

## Updates
Click **Check for updates** at the bottom of the sidebar (or Settings > Startup and updates). When a newer version exists, OLLM shows what version it is, downloads it only after you click *Download and install*, and restarts into the new version when you click *Restart and install*. Your models, chats and settings are kept. With *Check for updates when OLLM starts* on, the button changes to *Update to x.y.z* by itself when a new release is out.

## Tabs, right-click menus and shortcuts
Right-click a tab to pin, duplicate, open in split view or close. Ctrl+click a tab to show it beside the current one. Drag tabs to reorder; with many tabs, scroll the tab bar with the mouse wheel.

**Right-click** works almost everywhere: in text fields (undo, cut, copy, paste, paste as plain text, select all, and spelling suggestions for underlined words), on selected text (copy, *Ask OLLM about this*, search the web, read aloud), on links (open, copy address), on images (copy, save), on chat messages (copy, read aloud, redo, edit) and in browser tabs (back, forward, reload).

**Shortcuts** (press Ctrl+/ or F1 for the full list; change them in Settings): Ctrl+T new chat, Ctrl+Shift+N new Incognito chat, Ctrl+Shift+B new browser tab, Ctrl+W close, Ctrl+Shift+T reopen, Ctrl+Tab and Ctrl+Shift+Tab switch, Ctrl+1 to Ctrl+8 go to a tab and Ctrl+9 to the last one, Ctrl+K search, Ctrl+L go to the message box, Ctrl+Shift+C copy the last answer, Ctrl+Shift+R redo it, Ctrl+Shift+S read it aloud, Ctrl+B sidebar, Ctrl+, settings, Ctrl+M models, Ctrl+Shift+W workflows, Ctrl+Shift+A AI tools, Ctrl+Shift+K knowledge, Ctrl+` terminal, Ctrl+\ split view, Ctrl+= / Ctrl+- / Ctrl+0 zoom, F11 full screen, Ctrl+Shift+X stop all, Ctrl+Shift+P panic. In the terminal, keys like Ctrl+L and Ctrl+Shift+C belong to the shell.

## Websites and GitHub
The **Websites** button lists all CRB sites; **GitHub** opens the GitHub profile.

## Troubleshooting
- *Not enough memory to load this model:* choose a smaller model, the Low Resource profile or a shorter context (Custom profile).
- *The GPU engine failed:* OLLM falls back to Vulkan or CPU automatically; update your graphics driver for best speed.
- **No matching links** means the available sources returned no useful links. Try a short, specific topic or choose another provider in Settings. A failed search does not show that the information is absent from the web.
- **No pages could be read** means the reader could not get page text. Check the original links yourself before relying on snippets. Automatic search pauses DuckDuckGo for ten minutes after a human check and tries other sources.
- Everything OLLM did is in **Activity → Activity log**.
