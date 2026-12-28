<p align="center">
  <img src="docs/screenshots/typenova-icon-4096.png" alt="TypeNova icon" width="128" height="128">
</p>

<h1 align="center">TypeNova</h1>

<p align="center">A desktop Markdown editor that shows you how your notes fit together, one heading at a time.</p>

![TypeNova: the files on the left and a note in the Write mode, with its headings in the margin](docs/screenshots/typenova-interface.png)

I write a lot of long Markdown documents: design notes, study material, project handbooks. Editors are fine at that part. What they're bad at is helping me find my way around a 2,000-line file, and the graph views in most note-taking tools only connect whole files, which pushes you into splitting everything into tiny notes just to see a picture.

TypeNova takes the other route. Every heading is a node. A document can be as long as it needs to be, and you can still see its structure and the links between its sections.

Everything runs locally. There's no account, no sync service and no telemetry. The AI assistant is optional and does nothing until you give it your own key or point it at a model on your own machine. Your `.md` files are the only source of truth.

## What you get

**An editor you can live in.** Write in the finished look, in the Markdown source, or in both side by side; one switch at the top changes between them. Select some text and the formatting appears next to it; type `/` in an empty line to insert a table, an image, a code block or a diagram. A narrow margin shows where the headings, bookmarks and changes are. `Ctrl+K` finds headings, files, text in files and every command. There's Polish and English spell checking with a personal dictionary, and a light, a dark and a high-contrast look. The interface comes in English and Polish.

**Editor groups.** Split the editor into up to four groups, side by side or stacked, and give each its own tabs (`Ctrl+\`, or **Open to the right** / **Open below** in a tab's menu). Drag a tab onto another group's tab strip to move it, onto a group to join it, or onto an edge of a group to open a new group on that side; a zone shows where it will land. The group you work in decides what the outline, the preview and the status bar show, and the layout of saved files comes back when you restart.

![Two editor groups side by side, each with its own tabs](docs/screenshots/typenova-editor-groups.png)

**A live preview that handles the usual hard parts.** Tables, task lists, KaTeX math, Mermaid diagrams and highlighted code blocks with a copy button. Rendering happens in web workers, so typing stays smooth in big documents. Local images work too, including ones that live outside the opened folder.

![Live preview with a Mermaid diagram and a rendered formula](docs/screenshots/typenova-live-preview.png)

**Wrapped code blocks.** With Settings › Writing › Wrap code blocks on, a long line of a code block goes on in the next line instead of scrolling sideways, in the preview, the writing mode and the reading.

![A code block whose long command wraps in the preview](docs/screenshots/typenova-wrap-code.png)

**Your own snippets.** Settings › Writing keeps the pieces of text you write again and again, each with a name and a short word: type `;meet` and press Tab, pick it in the `/` menu, or in the dialog of snippets. `{date}` puts in today's date and `{cursor}` the place of the caret.

![Settings › Writing: the daily goal of words and three snippets of your own](docs/screenshots/typenova-snippets.png)

**Dictation.** Press the microphone in the status bar (or `Ctrl+Alt+M`) and speak, in Polish or in English: after each pause your words come to the caret, with their capitals and commas. The first time the program asks to download a model of speech ([Whisper small](https://huggingface.co/onnx-community/whisper-small), about 250 MB); from then on it works without the internet, and the sound never leaves your computer.

![A sentence that was just dictated into a note, with the microphone on in the status bar](docs/screenshots/typenova-dictation.png)

**A daily goal of words.** Set it in Settings › Writing and the status bar counts the words you write today in every document, with a thin bar for the progress. A click shows the time spent writing and how many days in a row you reached the goal.

![The status bar with 312 of 500 words, and the details of the day above it](docs/screenshots/typenova-writing-goal.png)

**Slides from a note.** `F5`, or the button in the status bar, shows the open note as slides over the whole window: a line `---` divides them (or every heading starts one), code, formulas, diagrams and pictures look as in the preview, and the arrows go between them.

![A slide with a heading and three points, its number and the progress at the foot](docs/screenshots/typenova-slides.png)

**Links that keep working.** A link to another file opens it in a tab, and `file.md#section` goes straight to that heading. **Check the links…** in the menu of the Files view lists every link of the project that leads nowhere (a missing file, section, picture or `[[link]]`); **Show** opens the place, and a near name is put right with one click.

![The broken links of a note: a misspelt file name with a fix, a missing section and a missing picture](docs/screenshots/typenova-broken-links.png)

**Tags and properties.** Begin a note with a few properties between `---` lines, or write `#words` in the text: **Tags and properties…** in the menu of the Files view lists them all, several at once narrow the notes down, and a tag can be renamed in the whole project in one go.

![The tags and properties of the notes, with the notes that have the chosen ones](docs/screenshots/typenova-tags.png)

**Find and replace in the project.** `Ctrl+Alt+H` shows every place that would change, file by file, before anything does. Leave out the files you want to keep, use whole words or regular expressions, and take all of it back with one Undo.

![Every place that would change, with the old word struck through and the new one beside it](docs/screenshots/typenova-replace.png)

**Templates.** Keep the notes you start from in a folder of the project; the window of a new file offers them, fills in the title, the date and the hour, and a folder can always use its own.

![The window of a new file with a template chosen for the folder](docs/screenshots/typenova-templates.png)

**The quick note.** `Ctrl+Alt+Space` works in every program: a small window opens, and what you write goes into the note of today or to the sticky notes. TypeNova can stay beside the clock when you close its window.

![The small window of the quick note](docs/screenshots/typenova-quick-note.png)

**Footnotes.** `[^1]` in the text and `[^1]: …` anywhere below: they are numbered in order, a pointer over the number shows the note, and a click goes there and back.

![A paragraph with footnotes, and the notes at the end](docs/screenshots/typenova-footnotes.png)

**Out of the program whole.** A note is printed, saved as one HTML file or as a DOCX document with its diagrams, charts, formulas and pictures; in the DOCX the headings, tables, footnotes and formulas stay editable.

**Two files side by side.** Right-click a file, choose **Choose for comparing**, then **Compare with …** on another one (or compare the open document with any file from the search): the two stand side by side, the changes are marked and **Next** goes from one to the next.

![Two versions of a note side by side, with a changed line marked](docs/screenshots/typenova-compare.png)

**Images, notes and callouts inside a note.** Give an image a size in its description (`![icon|32](icon.png)`, or `\|` inside a table), embed a picture by its name (`![[picture.png|40]]`), show another note or one of its sections in place (`![[Note#Heading]]`), and turn a quote into a coloured box with `> [!tip] Title`.

**Read it like a book.** The mode **Read** shows a note as the finished text alone, without the editor, as one page to scroll or as a book of two numbered pages turned with the arrows, the wheel or a click (with a turning leaf, if you want one). It stays quick on notes of several megabytes, and `Ctrl+F` searches the whole text and turns to the page of each match.

![A note read as a book: two numbered pages side by side](docs/screenshots/typenova-read-book.png)

![The search of the book: the match is marked on its page](docs/screenshots/typenova-read-search.png)

**Diagrams and formulas without memorising the syntax.** The Mermaid editor offers templates, a flowchart builder for nodes and links, and a live preview you can zoom, pan and click to edit an element. The formula editor has a palette of structures, matrices, accents, Greek letters, operators and relations, ready-made formulas and matrix tools, and keeps the LaTeX code and the rendered result in step in both directions. Both put their result into the document with `Ctrl+Enter`.

![The Mermaid editor: code, flowchart builder and live preview](docs/screenshots/typenova-mermaid-editor.png)

![The formula editor: symbol palette, LaTeX code and rendered formula](docs/screenshots/typenova-math-editor.png)

**Bookmarks and highlights.** `Ctrl+F2` bookmarks a line, and each bookmark can have a name and a note; they're listed in the Document view of the side panel and `F2` / `Shift+F2` walk through them. `Ctrl+Shift+H` highlights the selected passage in one of five colours; each highlight can have a note and a group, shows in the preview too, and the list of all highlights shows them by file or by group and copies them all as Markdown. By default they are saved in a `.config.json` file next to the document, so they travel with it; you can switch that off in Settings.

![The Document view: the table of contents, the bookmarks and highlights, and the notes that link here](docs/screenshots/typenova-bookmarks.png)

![The list of all highlights next to the note they are in](docs/screenshots/typenova-highlights.png)

**A chat with any model.** The **Chat** page, just above Code in the side panel, is a plain conversation with the model you choose: Claude, another cloud provider, or a local model on your computer, the same ones the Code page uses. Answers come as Markdown with tables and code, and you can attach pictures, dictate, set the parameters of the model and give a chat its own instructions. Copy an answer, ask for it again, try again after a failure or stop it with Esc, and switch the model in the middle of a chat. Chats are kept on your computer, listed with a search, and can be renamed, copied as Markdown or deleted. The chat has no access to your files.

![The Chat page: an answer with a table and a block of code, the thoughts of the model opened, and the earlier chats on the left](docs/screenshots/typenova-chat.png)

**A coding agent in your project.** The **Code** page works with Claude through the API, with your own key, or with another provider of models: choose a folder or a repository, say what to do, and watch it read, change files and run commands. You see every change as a difference and every command before it happens, and decide how much it may do by itself. Keep as many sessions as you like, switch the model, its effort and the size of the context at any time, and let it use the instructions, skills and commands your project already has (`CLAUDE.md`, `.claude/`). The effort shows as rising bars on its button, as in Claude Code, and its window is a slider from "Faster" to "Smarter", as in Atomic Chat, with a dot for each level the model knows and what the level is good for (drag it or use the arrow keys). At the greatest level the slider turns into a rainbow that flows and glows. A heart beside a model in the window of all models makes it a favourite: favourites stand at the very top of that window and of the model menu. Add tools with MCP servers, run your own hooks, and give a session its own copy of the repository, so that several can work at once.

![The Code page: the agent read the note and asks before it changes it, showing the difference](docs/screenshots/typenova-code.png)

Name a task of the Tasks page with `#` (or `/task`): the list offers the open tasks that fit what you type, the most urgent first, and the agent gets the whole task with your message. The microphone beside the send button dictates the message on your computer, like the dictation of the editor.

![The Code page: writing # offers the open tasks of the Tasks page over the message field](docs/screenshots/typenova-code-task.png)

When the agent has several questions, they come one at a time, with "1/3", Previous and Next, and your answers stay when you go back. A right click on a session opens its menu.

The agent reads pictures and PDF files of the project, with every provider: a Claude model gets the file itself, another service or a local model gets the text of the PDF. It can also take a screenshot, of one monitor or of all, to see what a program looks like: it asks first, unless the session works without asking, and "Always allow screenshots in this folder" spares the question next time. A large screenshot is made smaller before it is sent.

**My team.** Instead of one coder, work can go to a team of agents you put together yourself, on a page of its own: **My team**, under Code in the side panel, keeps the sessions of your teams apart from those of the coder. Choose one of your teams on a new session there. In the **My team** window (on the My team page, in the menu of a session, or in the command palette) each member has a name, a role, its own instructions, a model (Claude, another service or a local one, mixed in one team, or the default model of the session), an effort, a context and parameters, and what it may do: only read and search, also change files, or everything with commands. The questions for permission are the same as the main agent's. The flow is either **one after another** (each member gets what the ones before wrote, and a checking step can send the work back a set number of times) or **a lead**, who hands parts of the work to the others, also to several at once. Two templates get you started: "Idea → Code → Review" and "A lead and three specialists". Beside the conversation the board of the team shows what it does now, the time, the tokens and the cost, the flow with the state of every step, the conversation of any member with its questions, and the log of the run. **Cancel** in the window leaves the teams as they were before it opened.

![The My team page: a team at work, its coder waits for permission on the board, beside the flow and the summary](docs/screenshots/typenova-code-team.png)

![The Code page: the second of three questions of the agent, with Previous and Next](docs/screenshots/typenova-code-questions.png)

A click on the meter in the head of a session (or `/context`) shows what takes up the context: the rules, the skills, your instructions, the tools, the conversation, the room left and the room kept for summing up, and sums the conversation up when you ask.

![The window of the context: a bar and a row for each part, with the number of tokens and the share](docs/screenshots/typenova-code-context.png)

`/goal` and a condition set a goal: the agent works toward it, and after every turn a separate, cheaper check reads the transcript and says whether it holds. Until it does, the agent is told what is missing and goes on; it stops when the goal is reached, when it cannot be reached without you, or when you stop it. `/loop` repeats a prompt: at a fixed interval (`/loop 10m check the tests`, or `... every 2 hours`), or, without one, at times the agent chooses after each round. A chip in the head of the session shows the goal and the loop, with a menu to see how they go or to end them (also `/goal clear` and `/loop stop`). Both belong to the session and end with the program, so nothing is sent by itself after a restart.

![The Code page: a goal reached after a second turn, and a loop with the time of its next round in the head of the session](docs/screenshots/typenova-code-goal.png)

**Model providers** (in the model menu, in Settings › AI, or "Other providers…" when no key is set) turn on other services next to Claude: OpenAI, OpenRouter, Mistral, Groq and Amazon Bedrock in the cloud, and Ollama, LM Studio, llama.cpp or any OpenAI-compatible service on your own computer. Their models appear in the model menu of a session, and a window with a search lists all of them when a service offers hundreds. Bedrock signs in with a Bedrock API key, with IAM keys (signed with SigV4) or with a profile of `~/.aws`. For these models **Parameters** sets the temperature, top P and the penalties, and the web search of the Claude service is left out. Keys are encrypted and go only to the fixed address of their service, and a local model sends the conversation nowhere. The **activity log** (in the menu of a session) lists every request of the agent: the provider, the model, the status, the tokens, the estimated cost, the time to the first token and the speed. It keeps only numbers and the names of models, never the conversation.

![The Code page: an answer of a local model in Ollama, and the model menu with the models of Claude and of Ollama together](docs/screenshots/typenova-code-providers.png)

**Local models** (in the model menu, the model picker, Settings › AI, the card "TypeNova (llama.cpp)" in Model providers, or on the Code page when no provider is set) run models on your computer without any other program. The window shows what the computer has (processor, memory, graphics cards), finds GGUF models on Hugging Face (sorted as Hugging Face recommends now, by downloads or by likes, or by a search), lists the files of a model with their size and quantization, says whether each fits the graphics card, the card and the memory, or only the processor, and suggests one. The engine, llama.cpp, is not in the installer: it is downloaded with the first model, in the version that suits the computer (CUDA for an NVIDIA card, Vulkan for another card, otherwise the processor), and checked against fixed SHA-256 sums. Models are checked against the sums of Hugging Face, and a paused download goes on where it stopped. A model is loaded by the first request to it or with **Load**, let go with **Unload** or after 15 minutes without use, and has its own context, layers on the graphics card and threads. The engine listens only on 127.0.0.1, and the conversation never leaves the computer. Models belong to the whole computer, not to a repository: they are downloaded to one folder (the data folder of the program, or one you choose), and up to ten more folders of your own, for example on another disk or those of LM Studio, are searched for GGUF files in any layout. TypeNova only reads the models of those folders and never removes them.

![The window of local models: the models found on Hugging Face sorted by downloads, and the files of a model with the one suggested for this computer](docs/screenshots/typenova-code-local-models.png)

**An AI assistant you control.** It's off until you set it up. Pick one provider in the assistant options: Claude, OpenAI, Gemini, a model running in Ollama on your computer, or any service that speaks the OpenAI protocol (LM Studio, OpenRouter, a company gateway). **Check the connection** lists the models the service offers and says plainly what's wrong if it doesn't work. API keys are encrypted on disk (AES-256-GCM, the same way on Windows and Linux), requests are made by the Rust side so the interface never holds a key, and once saved a key is shown only by its last characters.

![The assistant options: the list of providers, the model and the connection check](docs/screenshots/typenova-ai-options.png)

The chat (`Ctrl+Shift+M`) works on the document you have open and on your selection, and it lists exactly what is sent with each message: the document with its full path, and the selected passage with its section and lines, each with a button that takes you there. **Ask AI** (`Ctrl+Shift+A`) proposes a rewrite of the selection as a comparison and changes the text only after you accept it. The answer in the screenshot below is an illustrative example.

![The AI chat next to a document, listing the file and the selected section that are sent](docs/screenshots/typenova-ai-chat.png)

**More than Markdown.** Markdown (`md`, `markdown`, `mdx`, `rmd`, `qmd`, ...) gets the full treatment. About 340 text and code formats open in the editor with syntax highlighting, and unknown extensions are tried as text. Files keep their encoding (UTF-8, UTF-16, Windows-1250, ISO-8859-2 and more) and line endings (CRLF/LF) when saved; the status bar shows both. CSV/TSV files preview as tables, Mermaid files (`.mmd`) as diagrams, and **Format document** (`Shift+Alt+F`) tidies JSON, JSON Lines, YAML, XML and Markdown tables. Pictures (including TIFF), PDF, audio and video open in built-in viewers, and Word and HTML files can be imported as Markdown.

**Web pages.** HTML files get a page preview with the CSS, images and fonts they link to; page scripts run only after you turn them on, in an isolated frame. Sample files for every supported type live in [`examples/file-types`](examples/file-types/README.md).

**A map made of sections.** A section starts at a heading and runs to the next heading of the same or higher level. Sections are linked to their parents, children and neighbours, and also by `[[Section name]]` links you write yourself. You can look at the result three ways:

- a flat canvas for the whole picture,
- a tree for the hierarchy,
- a 3D globe when the project gets large.


**Data from CSV and text files.** Open a CSV, TSV or TXT file in the data view (file tree menu, "Data view…") for a table, a profile of every column and statistical charts — also for files of hundreds of megabytes, which are read in the background and never loaded into the editor. Put a chart into a note with a ```chart block (`file`, `type`, `x`, `y`, `agg`) or with "Insert into note".

**Several projects in one tree.** Add as many folders as you need, drag them into the order you like, and give any of them an alias: right-click the folder and choose **Add alias…**, and the tree shows it in italics after the name, as in `Notes` *`(work)`*. The alias is saved in `typenova.config.json` in that folder; nothing is renamed on disk, and the same menu changes or removes it.

**A start page that knows what you use.** The notes you open most, the five tasks to take up now, where every project stopped (its last three versions), sticky notes and a motto of your own. It's one click away, and it's what you see when no document is open.

![The start page: the notes used most, the tasks to take up, the last versions and the sticky notes](docs/screenshots/typenova-start.png)

**A journal, and tasks in your notes.** `Ctrl+Alt+D` opens today's note (made from your template, in a folder of the first project). The start page shows the month with a dot under every day that has a note; a click opens the day, and the right button moves its note to the trash of the system. A task anywhere in a note with a date, `- [ ] Send the report @2026-12-24`, joins the tasks to take up and the column **From the notes** of the tasks page, and the program reminds you when one is due. Add an hour (`9:30`) to be told when it comes, also while another program is in front, and `+1w` (or `d`, `m`, `y`) for a task that comes back: ticking it writes the next one.

![The start page with the journal of the month and three dated tasks from a note](docs/screenshots/typenova-journal.png)

**Search by meaning.** `Ctrl+Shift+F` looks through the notes of every open project, in your own words: "why did the site stop working" finds the note about the expired certificate. A click shows the passage with the text around it, a double click takes you there. The language model ([multilingual-e5-base](https://huggingface.co/intfloat/multilingual-e5-base), MIT) comes with the program and runs on your computer, also without the internet. The text of the PDF files in your folders is searched too, and a result opens the PDF at its page.

![Search by meaning: the results with their sources, and the text around the chosen one](docs/screenshots/typenova-note-search.png)

**Tasks on a board.** Make projects such as Work and Home, give them stages, and drag the cards between them. Tasks have priorities, deadlines and tags. A closed task keeps its date, stays for three days and moves to the archive.

![The board of tasks with four stages](docs/screenshots/typenova-tasks.png)

**Versions without the jargon.** The Changes view lists what you changed. Describe it, and one button saves a version and sends it to the others. Branches, the whole history and the rest of Git are one click further for those who want them.

![The Changes view: a description, the changed files and the earlier versions](docs/screenshots/typenova-changes.png)

**A Git window for reviewing.** The whole history fills nearly the screen and has two layouts: branches, commits and the chosen one side by side, or **Review**, with the changed files of a commit and their changes in the middle and the line of commits with the chosen one's message on the right. "Changes to commit" shows the work not yet committed the same way; tick the files, describe them, and commit (and push) from there.

![The Git window in the Review layout: the changes of a commit in the middle, the commits on the right](docs/screenshots/typenova-git-review.png)

![Reviewing the work and committing the ticked files](docs/screenshots/typenova-git-commit.png)

**A terminal inside the editor.** Press Ctrl+` for a panel under the editor with real shells — PowerShell, Command Prompt, Git Bash, WSL, bash and any other you add. Keep several terminals open at once and give each a name; TypeNova remembers the terminals of each project (in its own data, never in the project folder), they come back when you open it, and a startup command taken over from an old project file runs only after you allow it. After a restart a terminal shows its last screen, opens in its last folder, offers the command that was interrupted, and keeps a searchable history of commands.

**Servers over FTP and FTPS.** The **Servers** page shows the open folders of this computer on one side and a server on the other. Files and whole folders go across by dragging, by Send and Fetch or by a double click, in a queue with progress, speed and the time left; a failed transfer goes on from where it stopped. Make, rename and remove folders on the server, open a file of the server in the editor (every save sends it back), and keep your servers saved, with their passwords sealed on this computer. Encryption is required by default.

![The Servers page: this computer on the left, the server on the right, and the transfers below](docs/screenshots/typenova-servers.png)

**Share a folder in your network.** One click makes an open folder an FTP server for the other computers of your Wi-Fi or LAN, with a user and a password, reading only unless you allow writing, until you stop it.

![Sharing a folder: the addresses other computers connect to](docs/screenshots/typenova-share-running.png)

**Your settings and data where you want them.** Settings, tasks, mottos, sticky notes and saved servers live in TypeNova on this computer, or each in a file you choose, for example in a repository you share between computers. The whole configuration (look, language, settings, open files and folders) can be exported to one file and imported on another computer, without API keys and passwords.

![Settings › Data and configuration: where each part is kept, and the export of the whole configuration](docs/screenshots/typenova-settings-data.png)

**The incognito mode.** Choose projects and files in Settings › Privacy; while the mode is on (one click in the status bar), they are not shown anywhere: the file tree, the tabs, the recent files, the start page, the search and the map. Nothing is closed, and everything is back when the mode is off.

![Settings › Privacy: the incognito mode and the hidden projects and files](docs/screenshots/typenova-incognito.png)

**Links work, and follow the headings.** Every link names its file and its header, `[[06-Monitoring.md#Drift Detection]]` (type `[[` and pick the file, then the section; the preview shows just the section and names the file in a tooltip). Click it in the preview (or Ctrl+click it in the editor) to jump to that section. Rename a heading and the `[[links]]` that point at it are rewritten for you — in the open documents and in the other Markdown files of the project — with a toast that offers Undo. It can be turned off in Settings.
Select a node and the section is rendered in a side panel next to a list of related sections. When you've found what you wanted, one click opens the editor at that exact heading.

![Tree of sections with a rendered section on the right](docs/screenshots/typenova-graph-tree.png)

**Filters that keep large projects usable.** Search by text, or switch whole files and folders on and off to focus on part of a project.

![Map of links with the filters open](docs/screenshots/typenova-graph-filters.png)

## Try it on the demo vault

The repository ships with a small, interlinked project in [`examples/demo-vault`](examples/demo-vault): a handbook on machine-learning systems with math, diagrams, code and cross-references. It's the vault used in the screenshots in this README. Open that folder in TypeNova and the graph fills up straight away. Its `data/` folder holds sample CSV and text files, and the note `08-Data-Analysis.md` draws charts from them.

## Getting started

You need [Node.js](https://nodejs.org/), a Rust toolchain and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your platform. TypeNova is developed on Windows, tested on Windows, Debian and Ubuntu.

```bash
git clone https://github.com/vix95/typenova.git
cd typenova
npm install
npm run tauri:dev   # the first run fetches the language model of the search (about 300 MB)
```

To build an installer:

```bash
npm run tauri:build
```

On Windows this produces an NSIS setup and an MSI under `src-tauri/target/release/bundle/`. The installers are not code-signed yet, so SmartScreen will warn you.

### Linux

Tauri needs WebKitGTK 4.1 and a few system libraries. On Ubuntu or Debian:

```bash
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file \
  libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev libasound2-dev
```

Package names for Fedora, Arch and other distributions are in the [Tauri prerequisites](https://tauri.app/start/prerequisites/#linux). Install Rust with [rustup](https://rustup.rs); distribution-packaged Rust is often too old.

Alternatively, `install-and-run.sh` does the checks for you. It verifies Node.js and Rust, offers to install Rust with rustup and the system libraries with `apt`, `dnf` or `pacman` (asking before each step) and runs `npm install`.

To install TypeNova for everyday use, build the packages and install one of them. `npm run tauri:build` (or the script with `--build-installer`) produces `.deb`, `.rpm` and `.AppImage` packages under `src-tauri/target/release/bundle/`. On Ubuntu or Debian:

```bash
./install-and-run.sh --build-installer
sudo apt install ./src-tauri/target/release/bundle/deb/TypeNova_*_amd64.deb
```

The package installs the `.desktop` entry and the icons, so TypeNova shows up in the application menu and with its own icon in the taskbar or dock.

Running the script without options starts the app in development mode (`npm run tauri:dev`). This is meant for working on TypeNova only.

```bash
./install-and-run.sh  # development: install dependencies and run with tauri dev
```

Other useful commands:

| Command | What it does |
| --- | --- |
| `npm run dev` | Frontend only, in the browser (no filesystem access) |
| `npm test` | Unit and structure tests |
| `npm run model:fetch` | Gets the language model of the search (the builds do it by themselves) |
| `npm run build` | Type-check and production bundle |

## How it's put together

TypeNova is a Tauri 2 app. The Rust side is small: file access, dialogs and a narrowly scoped asset protocol for local images. The rest is TypeScript bundled with Vite.

`src/main.ts` is only a composition root that wires modules together in an explicit order. The features live in modules for the editor, documents, preview, outline, layout, project tree and graph UI. The graph model is shared by the three renderers, so adding a view doesn't mean adding another data pipeline. Tests guard the module layout and the security-relevant parts of the Tauri configuration.

File content is always treated as data and never executed. More detail is in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Status

TypeNova is under active development and still pre-1.0, so things change between releases. Keep a backup of anything important. Version notes are in [`docs/CHANGELOG.md`](docs/CHANGELOG.md).

Things I want to do next:

- incremental file watching and a persistent, rebuildable index
- better handling of duplicate headings and unresolved links
- keyboard-accessible graph navigation and a proper accessibility pass
- signed installers and reproducible release builds

## Contributing

Bug reports, ideas and pull requests are welcome. If you're sending code, please read [`RULES.md`](RULES.md) first: it describes the architecture constraints and the testing expectations for this repository. For anything bigger than a small fix, opening an issue first saves everyone time.

## License

[MIT](LICENSE) © Paweł Labuda
