# Changelog

All notable changes to TypeNova are recorded here, newest first. Every entry corresponds to a commit of this repository and links to it. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions are the ones in `package.json`.

## [0.5.232] - 2026-12-28

### Changed

- Code and Chat pages: at the greatest effort of the model the slider turns into a rainbow from blue to orange, as in Atomic Chat, that flows toward "Smarter" with a breathing glow. It stands still when the system asks for less motion.

### Fixed

- Window of the effort: the slider no longer shows the thin border every input has, and no dark dots lie on its filled part. The dots mark only the levels above the one in use.

## [0.5.231] - 2026-12-28

### Added

- Window of all models: a heart beside a model makes it a favourite. Favourites stand at the very top of the window and of the model menu under the message field, in the order they were marked.

### Changed

- Code and Chat pages: the window of the effort is a slider from "Faster" to "Smarter", as in Atomic Chat, with a dot for each level of the model. It sets the level at once, with the mouse or the arrow keys, Home and End.

## [0.5.230] - 2026-12-28

### Added

- "My team" page: the sessions of teams have a page of their own under Code in the side panel, apart from the sessions of the coder.
- Local models: a folder of downloads of the person's choice and up to ten more folders of models (for example on another disk or those of LM Studio), searched for GGUF files in any layout and shared by every repository. TypeNova only reads the models of those folders and never removes them.
- Local models: the models found on Hugging Face are sorted as suggested (what is gaining attention now), by downloads or by likes, and the choice is kept.
- Settings › AI: "Model providers" and "Local models" open their windows from the settings too.

### Changed

- Code and Chat pages: the effort of the model is drawn as rising bars, as in Claude Code. Its window has one bar for each level the model knows, says what the level is good for, and is walked with the arrow keys.
- "My team" window: Cancel leaves the teams as they were before the window opened, and asks first when something was changed.
- A new icon of the program: a white T over a yellow stroke of a highlighter.

## [0.5.229] - 2026-12-28

### Changed

- Code page: the conversation of a member on the board of a team is signed with its name in bold: above each of its answers and in its state ("Coder waits for your decision", "is thinking", "is writing"), and the conversation is named after the member for screen readers.

## [0.5.228] - 2026-12-28

### Added

- Code page: "My team". A new session works as a coder or as one of the person's teams, chosen with "Coder | My team" before it begins, and the model under the message field is then the default model of the members who have none of their own.
- Code page: the "My team" window (on the Code page, in the menu of a session and in the command palette) makes and edits teams: members with a name, a role, instructions, a model (Claude, another service or a local one, also mixed), effort, context, parameters and permissions (only read, also change files, or everything with commands). Teams are kept on this computer and go with the export of the configuration. Templates: "Idea → Code → Review" and "A lead and three specialists".
- Code page: two flows. "One after another": each member gets what the ones before wrote, and a checking step may send the work back to an earlier step a set number of times. "A lead": one member hands parts of the work to the others, also to several at once.
- Code page: every member works as an agent with its own conversation, model, instructions and tools, and asks for permission as the main agent does; its questions are answered on the board of the team.
- Code page: the board of a team session shows what it does now, the time, the tokens, the cost and the send-backs, the flow with the state of each step, the conversation of any member, and the log of the run, with the activity log one click away.

## [0.5.227] - 2026-12-28

### Added

- Code page: the agent reads PDF files with every provider. A Claude model gets the file itself, another cloud service, Amazon Bedrock or a local model gets the text of each page, also for a file named with `@`. A scanned PDF without text is said to be one.
- Code page: the agent can take a screenshot of one monitor or of all (`take_screenshot`). It asks first, unless the session works without asking, and the question can allow screenshots in the folder for good. A picture larger than 1568 pixels on a side is made smaller before it is sent.

### Fixed

- Chat page: a deleted chat that was open no longer stays in view for a moment before the new chat begins.

## [0.5.226] - 2026-12-28

### Added

- Chat page: a conversation with a model of any provider (Claude, another cloud service or a local model, the same ones as on the Code page), without a folder and without tools. Its button comes before Code in the side panel, and the right panel of the assistant stays as it is.
- Chat page: answers as Markdown with tables and code, the thoughts of the model on request, pictures attached or pasted, dictation, the effort and the parameters of the model, and instructions of a chat that the model keeps to in every answer.
- Chat page: an answer can be copied, asked for again or stopped with Esc, a failed one tried again, and the model changed in the middle of a chat. Only the newest part of a long chat that fits the model is sent.
- Chat page: chats are kept on this computer, listed with a search, and can be renamed, copied as Markdown or deleted. Every request is in the activity log, and a chat answered while another one is in view says so.

### Changed

- Code page: the requests of the agent are asked again by the same code as those of the chat (`ask-model.ts`), with no change in behaviour.

## [0.5.225] - 2026-12-28

### Added

- Code page: local models run by TypeNova itself. The new "Local models" window (in the model menu, the model picker, the card "TypeNova (llama.cpp)" of the providers, and on the Code page when no provider is set) shows the processor, the memory and the graphics cards of the computer, finds GGUF models on Hugging Face (the most downloaded, or by a search), lists the files of a model with their size and quantization, says whether each fits the graphics card, the card and the memory, or only the processor, and suggests one.
- Code page: the llama.cpp engine is downloaded with the first model (the installer stays as it was), in the version that suits the computer (CUDA 12.4 for an NVIDIA card, Vulkan for another card, otherwise the processor), which the person may change; it can be removed again.
- Code page: downloads of the engine and of models show their progress and the time left, can be paused, and go on where they stopped.
- Code page: a local model is loaded by its first request or with "Load", let go with "Unload" or after 15 minutes without use, and has its own settings (context, layers on the graphics card, threads). It answers the agent like any other provider, with tools.

### Security

- The engine archives are checked against SHA-256 sums fixed in the program and the models against the sums Hugging Face gives; a damaged file is thrown away. The engine listens only on 127.0.0.1, its web page is off, and names of models are checked so that no file is written or removed outside the folder of the models.

## [0.5.224] - 2026-12-28

### Added

- Code page: model providers next to Claude. OpenAI, OpenRouter, Mistral, Groq and Amazon Bedrock in the cloud, and Ollama, LM Studio, llama.cpp or any OpenAI-compatible service on this computer, are turned on in the new "Model providers" window (from the model menu, the menu of a session or "Other providers…" when no key is set), each with its address or key and the state of its models. Their models appear in the model menu of a session, and a window with a search lists all of them.
- Code page: Amazon Bedrock signs in with a Bedrock API key, with IAM keys (access key, secret and an optional session token, signed with SigV4) or with a profile of `~/.aws`, in a region of choice, and lists its models and inference profiles.
- Code page: "Parameters" sets the temperature, top P and the frequency and presence penalties of a model of another provider, as far as its service takes them.
- Code page: the activity log (in the menu of a session and in the window of providers) lists every request of the agent to a model with its provider, endpoint, status, tokens, estimated cost, time to the first token and speed, and sums them up. It keeps only numbers and the names of models, never the conversation.

### Security

- Keys of the providers are encrypted in the store of secrets and read by the Rust side for each request; the key of a cloud service goes only to its fixed address. A goal of a session on another provider is checked by the model of that session, so its transcript does not go to a different service.

## [0.5.223] - 2026-12-28

### Added

- Code page: `/goal` and a condition set a goal for the session. After every turn of the agent a separate check, by the cheapest model of the account, reads the transcript and decides whether the condition holds; until it does, the agent is told what is missing and goes on. A note says when the goal is reached or cannot be reached without the person; `/goal` tells how it goes (time, turns, tokens, the last check) and `/goal clear` takes it away.
- Code page: `/loop` repeats a prompt in the session, at a fixed interval written before or after it (`/loop 10m ...`, `... every 2 hours`, `... co 10 minut`) or, without one, at times the agent chooses with a new tool after each round (1 to 60 minutes). The first round runs at once, a round that comes while the agent works waits for it, `/loop` tells how it goes and `/loop stop` ends it. A loop ends by itself after 7 days.
- Code page: a chip in the head of the session shows the goal and the loop, with a menu to see how they go or to end them, and the messages sent by them are marked "Goal" and "Loop". Both end with the program: nothing is sent by itself after a restart.

## [0.5.222] - 2026-12-28

### Added

- Code page: a task of the Tasks page is named in a message with `#` or `/task`. The list offers the open tasks that fit the letters written, the most urgent first, and the agent gets the whole task (project, stage, priority, deadline, tags and note) with the message.
- Code page: the microphone beside the send button dictates the message, on this computer, with the same model as the dictation of the editor. `Ctrl+Alt+M` writes into the message field while the Code page is shown.
- Code page: what takes up the context is shown in a window (a click on the meter in the head of the session, `/context`, or its menu): the rules of the program, the list of skills, the instructions, the tools, the conversation, the free room and the room kept for summing up, with a button that sums the conversation up now.

### Changed

- Code page: several questions of the agent come one at a time, with "1/3" and Previous and Next. The answers stay when going back, and Enter takes the next question.
- Code page: a right click on a session in the list opens its menu where the pointer is, the same one as its button.

## [0.5.221] - 2026-12-28

### Changed

- The window of the agent files edits instructions, skills, commands and the agent files of a project in a window of its own, over it, instead of closing and opening the file in the editor. `Ctrl+S` saves, and closing with changes asks first. A new file that is cancelled before it was saved is not kept.

## [0.5.220] - 2026-12-27

### Added

- The Code page has a fifth way of working, "Fully without asking": the agent changes any file, reads anywhere and runs every command without asking, destructive ones too. It asks only about what would harm the computer itself (folders of the system, whole drives, disks, the copies and registry of the system, shutting down). The former "Without asking" stays as it was.

## [0.5.219] - 2026-12-27

### Fixed

- The person's global agent files (instructions, skills, commands) stay in the data of TypeNova and are no longer copied into the `.claude` folder of a project kept in the repository. The agent of the Code page and Claude opened from TypeNova read them from there in every project. Copies left by earlier versions are taken away unless they were changed in the project or git keeps them.
- The window of the agent files says where the files of a new project are created and that the global ones always stay in TypeNova.

## [0.5.218] - 2026-12-23

### Added

- The address of a link is shown when the pointer is over it, in the preview, the reading and the Write mode.
- The front matter of a note (YAML) is shown as a list of its properties.
- Tags and properties: the tags of the notes (`tags` of the front matter and `#words` in the text) and the other properties are listed with their counts and narrow the notes down; a tag can be renamed in the whole project, with one Undo.
- Find and replace in the project (`Ctrl+Alt+H`): every place is shown before anything changes, files can be left out, whole words and regular expressions are supported, and one Undo takes all of it back.
- Templates of new notes, from a folder of the project, chosen in the window of a new file; a folder can have its own that is used by itself.
- The search of the notes reads the text of PDF files too and opens them at the page.
- Tasks of notes can have an hour (`@2026-12-24 9:30`) and come back (`+1w`, `+3d`, `+1m`, `+1y`); the system tells when they are due while another program is in front.
- Export to DOCX with headings, lists, tables, footnotes, formulas that can be edited, pictures, diagrams and charts.
- The quick note: a shortcut that works in every program (`Ctrl+Alt+Space`, it can be changed) opens a small window; the words go into the note of today or to the sticky notes. The program can stay beside the clock when its window is closed.
- Footnotes (`[^1]`), numbered through the whole note, with the note as the tooltip of its number.

### Fixed

- After a crash the unsaved text of every open document is offered back, not only of the one in use. What is declined stays in the version history.
- The version history keeps 20 versions of each document instead of 20 altogether, shows those of the document in use, and follows a renamed file. A version comes back into its open document as an edit that can be undone.
- A tooltip goes when what it belongs to is gone.
- When a file is moved or renamed, the links in closed notes follow it too, with one Undo for all.
- HTML export and print: diagrams, charts, formulas, callouts and the colours of code look as in the preview. A print has all the pages, white margins, and no messages of the program on it.

## [0.5.217] - 2026-12-22

### Added

- Buttons in the status bar beside the microphone: the slides (for a Markdown document) and the incognito mode. The one of the incognito mode is always there; with nothing chosen yet it opens the settings where it is chosen.

### Fixed

- The shortcut in a tooltip can be read.

## [0.5.216] - 2026-12-22

### Changed

- Deleted notes, files and folders go to the trash of the system (the Recycle Bin), from the tree and from the calendar. Where there is no trash, for example in a network folder, the program asks separately before it deletes for good.

## [0.5.215] - 2026-12-22

### Added

- The calendar of the journal deletes a note: the right button on its day (or Delete), after a question.

### Changed

- The program starts with one terminal on screen, the one used last. A split is no longer restored; the other terminals wait in the list.

## [0.5.214] - 2026-12-22

### Added

- **Dictation**: the microphone in the status bar or `Ctrl+Alt+M` writes what is said, in Polish or in English, at the caret. The model of speech (about 250 MB) is downloaded once, after a question; the sound stays on the computer. The language and the model are in Settings › Writing.

### Fixed

- High contrast: the chosen page at the foot of the side panel can be read, and the bar of the daily goal is empty when nothing is written.
- The bar of a move of agent files has the colour of the marker.

## [0.5.213] - 2026-12-22

### Added

- **Daily notes**: `Ctrl+Alt+D`, the TypeNova menu or the search opens today's note in a folder of the first project (folder, pattern of names and template in Settings › Files and saving); the start page shows the month with the days that have a note.
- **Tasks with a date in notes**: `- [ ] … @2026-12-24` joins the tasks of the start page and the column "From the notes" of the tasks page, with a reminder once a day; the Write mode shows the day as a label.
- **Check the links** (menu of the Files view, search): every link of the project that leads nowhere, with Show and a fix for near names.
- **Slides**: `F5` shows the note as slides over the whole window.
- **Daily goal of words** in Settings › Writing, with its progress in the status bar.
- **Comparing two files** side by side, from the menu of the tree or the search.
- **Own snippets** in Settings › Writing, put in with their word and Tab, the `/` menu or the dialog of snippets.

### Fixed

- A link to `file.md#section` goes to that heading.

## [0.5.212] - 2026-12-21

### Fixed

- A link to another file in the preview, the reading or an embedded note opens that file in a tab; before, the window followed it and the whole program loaded again. A link to a heading (`#the-end`) goes to it in the document.

## [0.5.211] - 2026-12-21

### Fixed

- A right click never opens the browser menu anywhere in the window, also in the Git window; only the program's own menus open.
- The text of a tick box keeps its distance from the box (cloning a repository, the archive of tasks, the dictionary options).

## [0.5.210] - 2026-12-21

### Added

- **Wrap code blocks** (Settings › Writing): a long line of a code block goes on in the next line instead of scrolling sideways, in the preview, the writing mode and the reading. Off by default.

## [0.5.209] - 2026-12-21

### Fixed

- **The Git window no longer stops on a binary or a huge file**: the change of such a file is not read into the window. A binary file shows its sizes before and after; a change larger than 1 MB (or than 3000 lines in a commit) shows a notice with "Show anyway", and then at most 5000 lines are drawn. A commit chosen while "Changes to commit" is shown is shown again.

## [0.5.208] - 2026-12-21

### Added

- **The incognito mode**: Settings › Privacy holds a list of projects and files to hide (added there or from the menu of the file tree). While the mode is on, they are not shown in the file tree, the tabs, the recent files, the start page, the search, the links into a note or the map of links. Nothing is closed or forgotten: turned off from the title bar, the settings or the palette, everything is back as it was. The mode and the list are kept on this computer only.

## [0.5.207] - 2026-12-21

### Added

- **The Git window for reviewing**: it fills nearly the whole screen, its Close button is at the top right, and it has two layouts. **Review** shows the changed files of the chosen commit and the change of each in the middle, and the line of commits with the chosen one's message and details on the right. "Changes to commit" at the top of the line shows the work not yet committed the same way, with a tick for each file and a form to commit the ticked ones (and push them). The layout is remembered.

## [0.5.206] - 2026-12-18

### Changed

- **The README shows every part of the program**, the new ones too (reading as a book, servers, sharing a folder, the Code page, where settings and data are kept), all in the dark look. The pictures are taken in the running program (`npm run docs:shots`).

### Fixed

- **The chat in English**: the selected section is named in English quotation marks.

## [0.5.205] - 2026-12-17

### Changed

- **Reading very large documents is quick**: in the mode Read, the page is drawn as the preview draws, only what is on screen, and the book lays out only a part of the text at a time (a few dozen pages) and moves on when you turn past it. A note of several megabytes opens as a page or a book in a fraction of a second, and turning and going to the end stay quick. The number of all pages is reckoned (marked with ~) until the whole book has been laid out. The search finds the words in the whole text and goes to each.

### Fixed

- **A start that freezes does not happen twice**: when the last start of TypeNova did not finish (for example while it laid out a very large book), the next start goes back to the Split mode and says so; after two such starts it also opens without the last files (their list is kept aside).

## [0.5.204] - 2026-12-17

### Added

- **Share a folder in the network**: on the Servers page, an open folder of this computer becomes an FTP server for the other computers of the Wi-Fi or LAN network until you stop it. One user with a password (at least 8 characters, sealed on this computer), reading only unless writing is allowed; no path leads out of the folder; a few wrong passwords end the connection. The window shows the addresses to give others, the bar tells how many are connected, and the log lists what they fetch and send. It is not encrypted, so it is meant for a network you trust.

### Fixed

- **Servers**: without a connection the tools of the server side and Send are disabled; a port is typed as digits, without arrows.
- **Buttons of one row are the same size**: a main button (like Connect) is as tall and as wide in padding as the others beside it, in every window.

## [0.5.203] - 2026-12-17

### Added

- **Settings › Data and configuration**: the settings, the mottos, the tasks, the sticky notes and the saved servers can each be kept in a file you choose (in a repository, to have them on other computers); a change made to that file elsewhere is taken (the settings at the next start, or at once after a question). Open files and folders, terminals, the places of the panels and passwords always stay in TypeNova's memory. The whole configuration (look, language, settings, open files and folders, panels, tasks, mottos, sticky notes, saved servers) is exported to one file and imported back, without API keys and passwords.
- **Settings › Servers**: the saved servers (connect, change, remove, add), how many transfers run at once, what to do with a file already at the target, and whether the last address is remembered.
- **Servers**: the row ".." at the top of a folder goes up; files dropped on it go to the folder above.
- **The sidebar**: a bar that folds the pages (Start, Tasks, Code…) down.
- **Agent files**: the window has two parts, this repository and global, each with its own button in the settings.

### Changed

- **Terminals and folder aliases are kept in TypeNova's memory**, never in the project folder; a typenova.config.json an earlier version wrote is read once and not written again.
- **The book turns much faster**: a turning leaf copies only the text of its page, and the pages are moved by the graphics card. The sheet keeps a margin from the edges.
- **Every list to choose from has TypeNova's look**, also the ones made in dialogs.
- **Changed files of Git**: the counts of added and removed lines, new and deleted files are in their colours.
- **Margins**: the list of the Git history no longer touches its edges.
- **Tooltips**: coming back to the window (after it was minimized) no longer shows the tooltip of the element that had the focus.

## [0.5.202] - 2026-12-17

### Added

- **Servers (FTP and FTPS)**: a page in the sidebar. The open folders of this computer on the left, the server on the right, transfers and a log below. Files and whole folders go across by dragging, by Send and Fetch, or by a double click; a queue runs two transfers at once with their progress, speed and time left, can be stopped, and a failed transfer goes on from where it stopped. Files already at the target bring one question (replace, finish, skip). Folders of the server are made, renamed and removed (with what they hold, after a question); paths can be typed; lists sort by name, size and time and are used with the keyboard (Enter, Backspace, F2, Delete, F5, Ctrl+A). A file of the server opens in the editor and every save sends it back. Saved servers keep their passwords sealed on this computer, never in the list. Encryption is required by default: a server without it is not given the password, and a certificate this computer does not trust is used only after the person agrees.

## [0.5.201] - 2026-12-17

### Added

- **Reading as a book**: in the mode "Read" a switch Page / Book. A book shows two pages side by side, numbered, turned with the arrows, Page Up/Down, the wheel or a click on a page, with a leaf that turns over (a button turns the animation on or off; without a choice it follows the system's wish for less motion). The whole text is drawn, so Ctrl+F searches all of it: matches are marked and counted, Enter and Shift+Enter walk them, and the book turns to the page of each.

### Changed

- **The accent is the colour chosen in the settings, everywhere**: links, focus rings, active lines and the map no longer have a blue or teal of their own.

## [0.5.200] - 2026-12-17

### Added

- **The mode "Read"** beside Write, Source and Split (and in the command palette): a document as the finished text alone, on the whole width, without the editor. The other modes stay as they were.

### Fixed

- **Code: a session stopped answering** after a message was written while a tool of the service (code execution) was still running: every later request was refused. Such a call left without its result is now taken out of the history, so the session goes on, also one saved in that state.

## [0.5.199] - 2026-12-17

### Changed

- **The skills in `skills/` and the instructions of folders reach the agent only after they are turned on for the project** (a switch in the window "Agent files", which says how many there are). The instructions of the whole project and `.claude` work as before.

## [0.5.198] - 2026-12-17

### Fixed

- **Agent files are only what an agent follows or uses**: instructions (CLAUDE.md, AGENTS.md, also those of folders of the project, and rules), skills, commands, subagents and their settings. The rest of the `.claude` folder (copies of the repository, the settings of other programs, locks) is no longer listed and never moved.

### Added

- **Skills in `skills/` at the top of a project** (each a folder with SKILL.md) are recognised and given to the agent of the Code page, like those in `.claude/skills`; **the instructions of folders** (`app/CLAUDE.md`) are named to the agent, which reads one before it works in that folder. The window "Agent files" lists instructions and skills apart.

## [0.5.197] - 2026-12-17

### Fixed

- **Notebooks: the mouse wheel over the code of a cell scrolls the notebook** again; before, it stopped there.

## [0.5.196] - 2026-12-17

### Changed

- **Agent files: nothing moves without asking.** Choosing where a project keeps its agent files first names the files that would move (and those that stay, as git keeps them); they move only after "Move", with a bar and the name of each file. Cancel puts the choice back.

### Added

- **The agent files a project already has are listed** in the window "Agent files" (instructions, skills, commands and the rest, where each one is and whether git keeps it); a click opens one.

## [0.5.195] - 2026-12-16

### Added

- **Jupyter notebooks open as notebooks**: cells of code and text instead of the source, and code runs with its outputs under the cell (text, figures, tables, errors), one cell (Shift+Enter, Ctrl+Enter, the button beside it) or all of them; a running cell can be interrupted and the kernel started again. Outputs are saved into the `.ipynb` file as Jupyter keeps them; "Source" shows the file as it is.
- **Python for notebooks**: the environments of the project (`.venv` and others) and the Python installed on the computer are found by themselves; with none, TypeNova offers to download the official Python. From the menu of the notebook: a new environment `.venv` with Jupyter in it, and installing packages.

## [0.5.194] - 2026-12-16

### Added

- **Insights on the map of links** ("Insights" above the map, in both of its views): the sections most other notes link to, the notes without any link, the links that lead nowhere and how many separate groups the notes make. Choosing one shows it on the map.
- **A preview in each editor group**: with the editor split, every group showing a Markdown document has its own preview button, so a program can be on one side and the preview of a note on the other. "Open beside" and "Open the preview beside" in the menu of a file in the tree; a tab dropped on the preview opens beside as a preview.
- **Icons of the kind of file on the tabs**, the same as in the tree.
- **Colours for `.env` files** (also `.env.template`, `.env.local` and others): keys, values, references and comments, the comments in green.
- **Choosing the project in the window "Agent files"**.

### Changed

- **Terminal tabs**: a double click renames a terminal also when its tab was not the one in use, and a dragged tab makes the others step aside (gliding, unless the system asks for less motion).
- **The start of a new session on the Code page stands in the middle of the window**, with the message field.
- **Dragging a document's tab** no longer stops halfway over the editor, and the editor groups come back after a restart.
- **Project folders closed in the tree stay closed** after the app is started again; before, every project folder came back open.
- **The map of links opens several times faster**: the notes of the project are read in one go instead of one by one, and the indexing no longer pauses after every few files (2000 notes: about 1 second instead of 8).

## [0.5.193] - 2026-12-16

### Added

- **Agent files** on the Code page, in the settings of AI and in the command palette: your own instructions, skills and commands, which reach every project opened in TypeNova, and for each project the choice whether its agent files (CLAUDE.md, the .claude folder and others) are in the repository or kept outside of it, in TypeNova. Switching moves the files that git does not keep; all of it can be exported to a folder, such as a pen drive, and imported on another computer.

## [0.5.192] - 2026-12-15

### Added

- **"Go on with the last conversation"** beside "Open Claude in the terminal", in the menu of a session and in the command palette: starts the installed `claude` command with the last conversation it has kept for the chosen folder.

## [0.5.191] - 2026-12-14

### Added

- **"Open Claude in the terminal"** on the "Code" page, in the menu of a session and in the command palette: starts the `claude` command installed on this computer in a new terminal in the chosen folder. The person signs in there with their own account, so it works with a subscription too. Without the command a note says how to install it.

## [0.5.190] - 2026-12-14

### Added

- **MCP servers on the "Code" page**: programs on this computer and services on the web that give the agent more tools. Those set up for the project (`.mcp.json`) or by the person are listed, and a new one can be added. The agent asks before it uses such a tool, until it is allowed for good.
- **Hooks**: the commands in `.claude/settings.json` are run when a session begins, a message is sent, before and after a tool, and at the end. A hook can refuse a step or tell the agent something.
- **A copy of the repository for a session** ("Own copy" under the message field): the agent works on a branch of its own, and the files in the chosen folder stay as they are. Deleting the session removes the copy, unless it holds changes that are not committed; the branch stays.

Servers and hooks are programs from outside, so each is off until it is switched on, and off again when its setup changes.

## [0.5.189] - 2026-12-14

### Added

- **The "Code" page: a coding agent for Claude through the API**, with the person's own key. It works in a folder or repository of this computer: it reads and searches the project, changes files, runs commands, and says what it did. It is in the list at the bottom of the files.
  - **Sessions**: as many as wanted, by folder, several at work at once; they come back after a restart and go on where they stopped.
  - **Choices under the message field**, also in the middle of a session: the model, its effort, the size of the context (up to a million tokens), and the way of working: ask about changes, change files, plan only, or without asking.
  - **The person decides**: a change is shown as a difference before it is written, a command before it runs. What cannot be undone, or lies outside the folder, is asked about in every way of working.
  - **Beside the conversation**: the steps the agent has set itself and the files it has changed, each with its difference and a way to undo it. Above it: how full the context is and what the session has cost.
  - **What is written for the project is used**: `CLAUDE.md` (or `AGENTS.md`), rules, skills and commands of the project and of the person. `/` offers commands and skills, `@` files of the project, and pictures can be pasted.
  - A long conversation is summed up by itself when it reaches the chosen size, or with `/compact`.

## [0.5.188] - 2026-12-14

### Added

- **"Add a folder…" in the menu of the files** (the three dots above the tree), beside the button at the bottom of the panel.

## [0.5.187] - 2026-12-14

### Changed

- **Every terminal has its own commands under the arrows up and down**, also after the program was closed, in PowerShell, Git Bash, bash and WSL. A terminal that is already in use begins with the commands the program knows of it; a new one begins empty. cmd forgets them when it ends. With "Remember the screen, the folder and the command history" switched off, the shells share their usual history.
- **One scroll bar in the whole program**: the terminal has the one of the editor, and it stays in view while there is something to scroll to.

### Fixed

- On Windows 10 the cursor of a terminal could stand some rows below the prompt after a change of its width: the screen did not know the version of Windows and broke the lines a second time.
- The list of the notes that link to the one in use could stay empty when the note was edited while the list was being made.
- On a busy computer the editor could take the keyboard back a moment after the way of working was changed.

## [0.5.186] - 2026-12-14

### Added

- **The terminals on the full screen** (the button in the header of the terminal, or F11 in it): one fills the window, two and three stand side by side, four in two rows of two. The button on the bar of a terminal, or a double click on the bar, shows only that one; the button with the grid brings the others back. The arrangement of the panel is kept for afterwards. A click on a document or a page leaves the full screen.
- A shell that takes long to start says so instead of an empty screen.

### Fixed

- **The full screen of the terminal had no height**, so nothing but a strip was seen.
- **A narrow terminal no longer loses a part of what programs print.** When 80 characters do not fit in a line, the letters get smaller (down to 10), so that a list of files keeps the column of the names. The terminal settings can turn this off.
- A change of the size while a shell was starting did not reach it, and several at once could arrive in the wrong order; its lines were then broken for another width.
- With the animations of the system switched off, letters were measured before a change of their size had taken effect, and lines were drawn too wide or too narrow.

## [0.5.185] - 2026-12-14

### Fixed

- **The map of a long document shows all of it.** The names of the headings stand over its whole height, the chapters first; before, only the first 400 headings were taken, which in a huge file lay on each other at the top. A bar of the map is now the mean of the lines it stands for, code has its colour in huge files too, and typing in them does not wait for the map.
- The signs of the scroll arrows are in the middle of their buttons, and a bookmark on the map no longer lies on a name.

## [0.5.184] - 2026-12-14

### Changed

- **The dark look is really dark**: neutral greys without a green tint, a page a step lighter than the window around it, and blue for links, focus and selected text. The colours of code are set for the new background.
- **Write, Source and Split have icons.** In a narrow window only the icons are left.
- **A block of code has a header**: its language at the left, "Run" and "Copy" at the right. The buttons no longer lie on the code.
- **The tree of files shows icons and endings**: folders, notes, code, data, tables, images and the rest are told apart at a glance.
- **A fresher look**: rounded tabs that stand apart, switches on a shared ground, the whole row in use is marked and not only its name, the start page is made of cards, and the light look has neutral greys too.
- **Git history** has its own row at the bottom of the files.
- **The scroll arrows no longer lie on the text**: they have a narrow column of their own at the right edge.

### Added

- **The map of the document** at the right edge is wider and says more: the shape of the text, the names of the headings, bookmarks, highlights and changes. A click goes to the place. In a narrow pane it stays a thin strip.
- **What is still loading** on the start page and in the search is shown by shimmering bars in its place.

### Fixed

- **The first reading of the notes for the search no longer keeps the processor busy.** It uses about a third of the power it did, starts with the notes in use and the short ones, and stops after 400 passages of a huge file (its words are still searched to the end).
- On the start page a note in a folder with a long name widened its column, which then lay on the tasks and the sticky notes.

## [0.5.183] - 2026-12-13

### Added

- **The start page** (Files, "Start"; also when no document is open): the notes used most, the five tasks to take up now, the last three versions of every project kept in Git, sticky notes and a motto.
- **Search in all notes by meaning** (Ctrl+Shift+F, and on the start page). A question in your own words finds the passage that says the same in other words, in every open project. A click shows the text around it, a double click opens the note at that place. A language model that is installed with the program does this on the computer; nothing is sent anywhere, and it works without the internet.
- **Tasks**: projects with stages (Idea, Todo, In progress, Done, or your own), and cards that are dragged between them or moved with Alt and the arrows. A task has a priority (P1, P2, P3), a deadline, tags and a description; "P1" and "#tag" can be written straight into its name.
- **Closed tasks** get their closing date by themselves, stay on the board for three days and then go to the archive, where they can be found and brought back.
- **Sticky notes** lie in a stack; a click spreads them over the window to read, write and throw away.
- **Mottos**: your own list, of which the start page shows one at random.

### Changed

- The installer is larger, because it holds the language model (about 300 MB before compression).

### Fixed

- Ticked boxes in the dialogs looked empty.
- A slow shell could leave the beginning of a command in the history of the terminal.

## [0.5.182] - 2026-12-13

A new interface: one bar, three views, one search, and the document in the middle of it.

### Added

- **Three ways to work with a document, one always on**: Write (the finished look, edited in place), Source and Split, at the top of the window.
- **Formatting next to the text**: a small bar appears over a selection (bold, italic, strikethrough, link, code, highlight, heading, list, ask AI), and "/" in an empty line inserts a table, a table from a CSV file, an image, a code block or a diagram. The permanent bar with the buttons can be turned on in the settings.
- **The margin of the document**: a narrow strip at the right edge with the headings, the bookmarks and the changed places. A click shows them as a list with names.
- **One search** (Ctrl+K) through the headings, the files, the text in the files and every command of the program.
- **The settings have seven sections and a search.**
- **The look**: light, dark or as in the system, one of three marker colours, and high contrast.
- **The changed lines are marked in the Write mode too.**

### Changed

- **The window has one bar.** The tabs, the modes, the search and the assistant are in the title bar. A dot on the tab means unsaved changes.
- **The side panel has three views**: Files, Document (table of contents, bookmarks, highlights, and the notes that link here) and Changes. The map of links opens from Files.
- **The changes speak plainly**: a description, the changed files with ticks, and one button that saves a version and sends it. The earlier versions are below; branches and the whole history are one click away.
- **The map of links** uses one colour and marks the document in use. Colours by level or by file are in its menu.
- **The terminal, the assistant, the dialogs and the help** have the same plain look, and the less common commands moved into menus.
- **Every project folder is a row of the tree**, also when there is only one.

### Removed

- The minimap, the path of the section, the list of open documents and the Save button. Their work is done by the margin, the table of contents, the tabs and Ctrl+S.
- The earlier themes; the new look replaces them.

### Fixed

- A file opened from the command line or the file explorer was not marked in the tree and could be found twice.
- After split editors were joined again the text could keep half of the width.
- The map was stretched after the filters were opened.
- The preview in the split mode did not start at the top of a document.
- Some tooltips were shown in the other language, or only repeated the words of the button.

## [0.5.181] - 2026-12-13

### Added

- **A terminal comes back as it was left.** After the program is started again it shows what was on its screen, its shell opens in the folder it was last in, and the command that was running when the program closed is offered above the screen ("Run again"); nothing runs by itself except an approved startup command. Terminals without a project come back too.
- **A history of the commands run in the terminals**, kept between starts of the program: a button in the terminal heading, its menus and the command palette. A click types the command, the triangle or Ctrl+Enter runs it. It can be searched, limited to one terminal and cleared.
- **A setting "Remember the screen, the folder and the command history"** (on by default). The data stays in the application data of the computer, outside the project; switching it off removes it.
- **One click opens a file only to look at it**: its name is in italics on its tab and the next file looked at takes its place. A double click (in the tree or on the tab), an edit, or "Keep the tab open" in the menu of the tab keeps it.

### Changed

- **Thin separators between the details in the status bar** (line and column, encoding, line ends and the rest).
- **The heading in use in the table of contents is marked by its text alone**, without a box around it.

### Fixed

- **A file could be overwritten with the text of another one.** After a restart with several documents open, the tab bar could mark one document while the editor held another; the marked tab could not be chosen, and a change of its file from outside landed in the other document. The tab, the editor and the file now always agree.
- **Going to another tab while a document is being saved** no longer gives the other document the path of the saved one.
- **A document shown in another editor group** that is changed or closed elsewhere no longer affects the document in use.
- **The status bar of the newsprint theme** has the colour of the theme.

## [0.5.180] - 2026-12-13

### Added

- **The branch in use is shown at the bottom left**, before a separator. It follows the open document's repository and a branch switched anywhere else; a click opens the Git view. A detached HEAD shows the short hash of its commit.
- **A button in the Preview heading shows the file in the file explorer**, beside the full-screen and refresh buttons.

### Changed

- **The views of the side panel are on a vertical bar at the left edge of the window**: files, table of contents, open documents, bookmarks, highlights, Git changes, Git history and the graph. A click on the view that is shown hides the panel, and another one brings it back.
- **The window has one bar at the top instead of two**: the name of the program is on its left and the minimize, maximize and close buttons are on its right. Its empty places move the window, and a double click maximizes it.
- **"Commit and push" and "Pull changes" are on a slim second bar** at the top, with the name of the repository they work on, instead of among the icons of the Project heading.
- **The section path over the editor is plain text**, without a frame around each step.

## [0.5.179] - 2026-12-12

### Changed

- **An empty line in the Writer mode is as high as a line of text** (it was less than half of it), so paragraphs have room between them and nothing moves when the caret enters the line. Between the items of a list the gap is a little smaller.

### Fixed

- **"Copy" and "Run" on a code block work in the Writer mode.** A click opened the Markdown of the block instead, and the button was gone before it could do anything.
- **Code blocks inside a list or a quote have these buttons in the Writer mode too**, and take the code without the marks of the quote and the indentation of the list.

## [0.5.178] - 2026-12-12

### Changed

- **The "more" buttons show three vertical dots** instead of horizontal ones: in the formatting toolbar, the preview, the Project heading and the views of the sidebar.

## [0.5.177] - 2026-12-12

### Added

- **Aliases of the project folders.** "Add alias…" in the context menu of a project folder (or of the heading, when one folder is open) puts a name of your own in italics after the name of the folder: `Notes (work)`. The alias is kept in `typenova.config.json` in that folder; nothing is renamed on disk. The same menu changes and removes it.

## [0.5.176] - 2026-12-07

### Added

- **The size of an image can be written in its description.** `![icon|32](icon.png)` draws the image 32 pixels wide (its height follows), `![icon|100x145](icon.png)` gives both sides, and `![32](icon.png)` needs no description. The preview, the graph preview and the Writer mode all follow it.
- **Embeds of pictures, `![[picture.png]]`**, are shown as images, also with a size (`![[picture.png|40]]`); embeds of audio, video and PDF files become their players. A file that is not beside the note is found anywhere in the project by its name, the one nearest the note first.
- **Notes inside notes.** `![[Note]]` shows another note in a frame, `![[Note#Heading]]` one of its sections, `![[Note#^id]]` one block, `![[#Heading]]` a section of the same note. The title of the frame opens the note there. Print and HTML export show them too.
- **Callouts.** A quote that starts with `[!note]`, `[!tip]`, `[!warning]`, `[!danger]` and the other types is drawn as a coloured box with an icon and a title; `[!tip]-` starts folded and opens on a click, `[!tip]+` can be folded.

### Fixed

- **A small SVG icon was stretched over the whole width of the preview** when the file gave only its viewBox and no size. It is now drawn at the size of its viewBox.
- The spell checker no longer marks the file names inside `![[…]]`.

## [0.5.174] - 2026-12-03

### Changed

- **A fresh look for the section graph and tree.** A dot's size shows how important its heading is (an H1 is the largest, a section with many links grows), and its colour follows the heading level, the file, or one colour, chosen with a new button in the toolbar; the legend shows what the colours mean. Labels keep their size at every zoom and appear by importance, the top headings first. On hover the neighbours' labels no longer cover each other. The tree cards show the level colour and a dot of the same size as in the graph.
- **The graph opens several times faster.** The notes are read many at a time instead of one by one, and every section is drawn at every zoom up to 8000 sections, in a few batches.
- **The tree stays fast in a large project.** Only the cards near the view are drawn and more are drawn as it is panned; the arrow keys still walk the whole tree.

## [0.5.173] - 2026-12-03

### Added

- **A table of the preview opens at full size** (issue #44). An icon above the right end of every table opens it in a window over the whole program, where every column has the room its text needs (a very long cell still wraps) and the header row stays in view while scrolling. Escape, the cross or a click beside the window closes it, and the focus returns to the icon.
- **A long table in the preview scrolls in its own box**, never taller than the preview, so its horizontal scrollbar is in view (it was below the last row, off the screen); its header row stays on top.

### Changed

- **The project tree no longer jumps when files change.** It was cleared and drawn again on every change on disk; now only the folders that changed are brought up to date: new entries are put in their place, removed ones taken out, and every other row stays as it is, with the open folders, the selection, the focus and the scroll position. Expand all, collapse all, the folders opening above the document in use, and renaming, moving or deleting in the tree work the same way.

## [0.5.172] - 2026-11-29

### Fixed

- **Moving the caret in the Writer mode was slow in a long document.** Every move read all the paragraphs again to look for formulas. The blocks are now found only when the text or its structure changes; a move only decides which of them shows its Markdown.
- **Text typed while a document was read again after a branch switch could be lost.** The document is checked for unsaved changes once more when its file has been read.
- End-to-end tests: the editor is focused the way the program does it (typed text could be dropped by the browser), the language label of a Writer code block is looked for where it is now, the Writer's cost is measured in turns with the source mode, a WebView process left by an ended test is ended before the profile is removed, and the windows of the tests stay beside the screens without taking the focus (`E2E_VISIBLE=1` shows them).

### Added

- Pull request checks run the Rust tests and the end-to-end tests of the program on Windows.

## [0.5.171] - 2026-11-29

### Added

- **The last document can be closed.** Instead of a new Untitled.md the window shows the sign and the name of the program with the ways to start (new document, open a file, open a folder), without the preview and the formatting tools. The next start is without a document too. A text put in by a command makes an ordinary Untitled.md.

### Fixed

- **The preview jumped near the end of a document and did not reach it.** The top edges of the panes were aligned, so the last screen of the editor could not bring the preview to its end, and a small step in the editor moved it back by hundreds of pixels. The start and the end of the panes now belong together, and going to the other pane and back ends in the same place.
- **Renaming a folder with a dot in its name left its last letters out of the selection.** The name of a folder is selected whole; of a file everything but the extension, of any usual length (`.xhtml`, `.markdown`, `.tar.gz`); a number after a dot is not taken for one.

## [0.5.170] - 2026-11-28

### Added

- **The order of the project folders can be changed** in a tree with several of them: by dragging the row of a folder (only the folders are shown during the drag, a line marks the place, Escape gives up), with Alt+Up / Alt+Down on the row (with Shift to the very top / bottom) and from its context menu. The order is remembered.

### Fixed

- **The chosen entry of a dropdown did not reach the right edge of the list** (for example the repository in Git history): space for a scrollbar was kept even without one.
- **Dragging or cutting a project folder could move it on disk** into another folder of the tree. A project folder is no longer moved from the tree.

## [0.5.169] - 2026-11-28

### Fixed

- **At the start the window jumped, and could stick out of the screen, before it took its remembered place** (issue #27). It was shown in its default size first and then moved, resized, maximized or made full screen. The main window and the windows of torn-off tabs are now created hidden and shown once, in their final place and mode.

## [0.5.168] - 2026-11-25

### Added

- **Setting "Hide TypeNova's files", on by default.** The project tree, "expand all", image-path completion and the folder choice of a pasted image no longer list the files the program writes itself: `name.md.config.json` beside a document, `typenova.config.json` and the `.typenova` folder. The files stay on disk and keep working; turning the setting off shows them again.

### Changed

- **A document's config file now follows it** when the document is moved (drag and drop, cut and paste), copied, duplicated or deleted in the tree, not only when it is renamed, so hidden sections, bookmarks and highlights are not left behind where the hidden file can no longer be seen. A file already at the new name is never overwritten, and renaming a folder never takes a look-alike file with it.
- The agent instructions require every change to be thought through and verified in the running application.

### Fixed

- **The status bar kept saying "Checking for updates…" after the check had ended.** When the check or download finishes the line shows again what it showed before (a message written in the meantime is left alone).
- **"What's new" did not appear after an update.** It now opens once by itself at the first start in a new version, in the main window only and not on a fresh install (the program tells the two apart by whether it had been closed here before); when another dialog is open at the start it waits for it to close. The shown version is remembered, so it does not repeat.
- **A tooltip could appear over a control the focus had already left** (for example the cross of a dialog that moves the focus to its button when it opens). A tooltip waiting for its delay is now cancelled when its control loses the focus.
- **The Windows build of every pull request failed.** It tried to sign the update files, for which only a release build has the key; the check now builds without them (`src-tauri/tauri.ci.conf.json`).

## [0.5.167] - 2026-11-25

### Fixed

- **A new version was not announced when the program had been started shortly before.** The check at the start was skipped for 12 hours after the last check, so a release made in between was missed until the next day. The check is now made at every start (after a few seconds) and again every 6 hours while the program stays open.

### Changed

- **A check that nobody asked for announces a new version at the corner of the window** ("A new version of TypeNova is available" with an "Update" button, for 45 seconds, also in the status bar), so it does not interrupt the work; the button opens the confirmation. A check made by hand (Help → "Check for updates") still opens the confirmation at once.

## [0.5.166] - 2026-11-25

### Changed

- **"What's new" is a large modal window with the date of every release.** It opens from Help → "What's new" in the style of the settings window, lists the last five versions (the newest marked "Latest") with the day each was released, written in the language of the program, and closes with its button, the cross or Escape. It replaces the small panel that stayed beside the work.
- **The update check shows that it works.** The icon of "Check now" turns and the button waits while a check is made, and a bar runs: at the top of the window for the checks made at the start and from the menu, and under the button in the settings. It is endless while the program asks GitHub and fills while the update is downloaded (the status bar says the percent). A check made by hand is shown for at least a moment even when the answer is at once. With reduced motion the icon does not turn and the bar stands still.

## [0.5.165] - 2026-11-25

### Added

- **The program updates itself from the releases on GitHub.** At the start (when the setting is on, as it is by default; no more often than every 12 hours) and from Help → "Check for updates" TypeNova asks GitHub whether a newer release exists. When there is one it says so, with a short note, and after the person confirms it downloads the installer, checks its signature against the public key built into the program, installs it in place (the settings, shortcuts and pins stay) and starts again. It will not go on while a document has unsaved changes. The check can be turned off in Settings → Updates; it is a plain HTTPS request that carries nothing about the person.
- The releases are signed for the updater (`scripts/build-release.ps1`, `scripts/make-latest-json.mjs`); the installer, its `.sig` and `latest.json` are uploaded to each release.

## [0.5.164] - 2026-11-25

### Changed

- **The graph of the Git window shows where every branch comes from and how far it reaches.** Branches that are stacked on one another (a branch that contains the commits of the branch below it) used to be drawn as one line. Now each branch has its own coloured line that starts at its tip (the newest commit, where its label is) and runs down to the place it left the main line (main or master), where the lines end. The labels of a branch and of its copy on the server have the colour of its line, and their tooltip says what the label marks.

## [0.5.163] - 2026-11-25

### Fixed

- Leaving the maximized mode of the main window returned it to the size of the whole screen instead of the size it had before; the normal size is now kept. A window that was maximized before it ever had a normal size opens at its usual size when restored.

## [0.5.162] - 2026-11-25

### Fixed

- **The window remembers how it was left.** The place and size of the main window and whether it was maximized or in full screen are saved when it closes and restored at the next start (issue 27). A place that is no longer on a screen is dropped, and leaving the maximized mode returns to the last normal size.

## [0.5.161] - 2026-11-25

### Added

- **"What's new" in the Help menu.** A small panel that stays beside the work (it is not a modal window: the editor stays usable while it is open) with the last five versions, each in a few general words. It closes with its own button or with Escape.

## [0.5.160] - 2026-11-25

### Changed

- **The installer updates an installed TypeNova in place.** When an older (or the same) version is installed, the installer no longer asks "Uninstall before installing" and no longer uninstalls and installs again: it replaces the files and keeps everything else as it is. The settings of the program, the shortcuts, the pins to the Start menu and the taskbar and the file associations stay. The files the previous version installed and the new one does not are removed (the installer writes the list of its files, `installed-files.txt`, into the folder of the program). Only a downgrade, or a migration from an installation made with the MSI file, still asks.
- **An uninstall that is still needed runs in the background.** It is silent, it is made as an update (`/UPDATE`), so it leaves the settings, the shortcuts and the pins alone; an MSI installation is removed with `/qn /norestart`.
- The installer is made from a copy of the template of the Tauri bundler (`src-tauri/installer.nsi`) in which the three changes are marked "TypeNova:".

## [0.5.159] - 2026-11-25

### Added

- **The Git window manages the repository.** A row of buttons with icons: **Fetch** (all branches and changes from every remote, removing the branches that are gone), **Pull**, **Push** (with the number of commits to pull and to push) and **Stash**. The right-click menu of a branch has check out (also a double click), new branch from here, merge into the current branch, rebase the current branch onto it, rename and delete (a remote branch can be deleted on the server); a tag can start a branch, be merged or be deleted; a commit can be checked out, start a branch or a tag, be cherry-picked, reverted, or be the target of a soft, mixed or hard reset. Stashes are listed under the branches and can be applied, popped or dropped. What destroys work (a hard reset, a forced delete of an unmerged branch, deleting on the server) asks first.
- **An operation that stops on a conflict is not lost.** A merge, rebase, cherry-pick or revert that stops shows a strip in the window ("A merge is in progress…") with Continue and Abort; the conflicts are resolved in the changes panel.

### Fixed

- The right-click menus of the Git window did not open: the guard that turns off the native menu swallowed them.

## [0.5.158] - 2026-11-23

### Added

- **Tables in the Writer mode are edited in place.** A table is drawn as a table whose cells can be typed in: the cell that has the focus shows its Markdown, the others show the formatting (bold, code, links, formulas). Tab and Enter move between cells (and add a row at the end), and a row of buttons under the table (shown when the pointer or the focus is in it) adds and removes rows and columns or switches to the Markdown of the table. Every change is written back into the document as Markdown, as an ordinary edit that can be undone.

### Changed

- **The Git window opens about three times faster** (on a repository of 113,000 files: from 0.8-1.0 s to 0.3 s until the commits are shown). The four runs of `git` that make the overview go at the same time, the log is read while the overview is, and the folders are asked about their repository at once; each run of `git` costs about 150 ms to start on Windows.
- **The icons of the Project heading give way to the title.** When the left panel is narrow the icons move into the three-dot menu until there is room: the title keeps free space beside it (at least 56 px) and is never crowded by the icons.
- The Writer mode loads what its blocks need (the code highlighter, the table renderer) while the window is idle, and keeps the typeset formulas, so that a block that scrolls out of view and back is drawn at once.

### Fixed

- A display formula (an integral, a sum) in the Writer mode had a scrollbar beside it; nothing in a drawn formula, table or diagram scrolls vertically now.

## [0.5.157] - 2026-11-23

### Added

- **SQLite databases open in TypeNova.** A `.sqlite`, `.sqlite3`, `.db`, `.db3`, `.s3db` or `.sdb` file in the project tree opens in a window with its tables and views on the left (with their row counts) and the rows of the chosen one on the right, a hundred at a time. A line above the rows takes any query that only reads (`SELECT`…); the file is opened read only and anything that writes is refused. `.sql` files open in the editor with SQL highlighting.
- **Git: the window of the history can make and clone repositories.** "Create a repository…" makes one in a folder chosen in the file explorer (branch `main`), "Clone…" asks for the address (https, ssh), the folder and its name, and "Pull" fetches the latest changes; the repository is added to the project tree. The window opens also when the project has no repository yet. The same actions are in a new "Git" menu of the application menu (which also holds the history, the changes panel and commit and push).
- **A button that pulls the latest changes**, next to "Commit and push" (`git pull --ff-only`: never a merge commit, and git's own message when the branches have diverged).
- **"Copy full path"** in the right-click menu of the project tree, for a file and for a folder.
- **The Writer mode draws code blocks and diagrams like the preview.** A fenced block shows the highlight.js colours, the language and the copy button; a `mermaid` block is drawn as its diagram, and a `chart` block as its chart. The Markdown of a block is shown when the caret is in it.

### Changed

- The Git history button moved from the Project heading to the row of views of the left panel ("Git", between Tabs and Graph). "Expand all folders" and "Collapse all folders" are beside Refresh, and the button for the Git changes panel is in the three-dot menu.
- The selected commit in the Git window no longer has a blue bar on its left.

### Fixed

- **Pasting no longer asks for permission.** Reading the clipboard (Paste in the context menu of the editor and of the terminal) made the web view ask whether the page may read it, as a browser does; the program's own window now allows it.
- **Change markers (green, blue, red) in the margin of large files.** The comparison with the committed text gave up when the part between the first and the last change was large (a file of a few thousand lines edited at both ends), and files over 1.5 MB (the committed text over 2 MB) had no markers. It is now Myers' algorithm, fast for any size (200,000 lines with three distant edits in well under a second), and the limits are 20 MB.
- **Adding a folder to the tree opened every folder again.** Each folder shown as a root was set open whenever one was added; now only the added folder (and the one that was the only folder until then) starts open, and the others stay as they were left.

## [0.5.156] - 2026-11-17

### Added

- **A picture that comes from a link can be opened at that link.** For an image loaded from the web (not for a file of the project), the image viewer has a button for it among the controls at the top right, its right-click menu has "Open image link", and so has the right-click menu of the preview.
- **References follow a file that is moved or renamed in the project tree.** Moving `assets/pic.png` to another folder (or renaming it, or moving a whole folder) rewrites the links and images that point at it in the open Markdown documents: `[x](…)`, `![x](…)`, `[id]: …` and `src` / `href` of HTML, relative paths and addresses written with `%20` or `<…>`; code, web addresses and anchors are left alone. A document that is moved itself gets its relative links written again from its new place. The edits are ordinary changes of the open documents (unsaved until saved, and in the undo history), and the message "Updated N references in M documents" has an Undo. It follows the setting that keeps links up to date. Files that are not open are not changed.

### Fixed

- **Opening a link in the browser was not allowed.** The permission for the command that opens an address (`opener:allow-open-url`) was missing in the capabilities of the window, so the host refused it ("opener.open_url not allowed"); only the scope of addresses was there. It is added, and addresses other than http, https, mailto and tel are still refused.
- **"Could not copy the image — SecurityError: Failed to execute toBlob".** The picture was drawn on a canvas, which the web view marks as tainted when it comes from the asset protocol or from the web. The bytes are now read from the file (also for images of the Writer mode, which carry no file name, and for SVG) or fetched by the program (a new command for pictures on the web, https and http only, up to 25 MB), and decoded for the clipboard.

## [0.5.155] - 2026-11-17

### Changed

- The "Tabs" view comes before "Graph" in the row of the left panel, and the number of open documents in it is the same pill as the number of headings in "Outline".
- The "Unsaved" mark is in the status bar at the bottom (next to the status text), not in the strip of tabs, where it made the buttons beside it jump.

### Fixed

- **The spelling count covers the whole document.** A document over 300,000 characters was checked only around what is on screen, and so was the count in the status bar. It is now counted in the background over the whole text (in slices, so that the window keeps answering; every different word is asked about once and the answers are kept), the count is re-made when the typing has paused, and "next error" walks over all of the mistakes. Smaller documents were already checked whole.
- **A tab dragged out of the window left its drag ghost on the screen.** The ghost ("Release to open in a new window") is a window of its own, made on first use; when the tab was released before it existed it appeared afterwards and stayed. It is kept hidden if the drag is over, it is placed at most once per frame (it was asked for at every move of the mouse), and the new window of a torn-off document is brought to the front.

## [0.5.154] - 2026-11-17

### Fixed

- **The Writer mode draws tables, formulas and code blocks.** A table is a real table (the same renderer as the preview, so the cells keep their bold, code and links), a `$$ … $$` formula is drawn by KaTeX as a block, and `$x$` / `$$x$$` inside a line are drawn in the line (not in code, a table or an address; `$5 and $6` stay text). The Markdown of any of them is shown again when the caret or the selection is in it (a click does that). A code block inside a quote no longer shows the `>` marks and its closing fence, a block made by indentation is one block like a fenced one, and a fenced block without a language has no empty line above it.

## [0.5.153] - 2026-11-15

### Fixed

- **Adding a very large folder (100,000 files, 13 GB) froze the window for about 36 seconds ("not responding").** The watcher of changes from outside used `watch` of the file plugin, which has a delay of 2 s by default; with a delay the host walks the whole tree on the thread of the window to learn the identity of every file. It uses `watchImmediate` now (the batching is done by the program), and the window is not blocked any more (measured on a folder of that size: before 36 s, after nothing over 250 ms). The link index and the graph no longer ask the host to join every path, give the window a turn also while they pass files that are not Markdown, and skip Python virtual environments (a folder with `pyvenv.cfg`), `__pycache__` and `site-packages`; events from those folders are ignored by the watcher. (0.5.152 carried an attempt that did not change the delay.)

## [0.5.152] - 2026-11-15

### Fixed

- The link index and the graph join paths locally and skip Python virtual environments (see 0.5.153 for the freeze they did not cure).

## [0.5.151] - 2026-11-15

### Fixed

- Opening or adding a project no longer freezes the window. The Git commands that read the repository (the repository folder, the overview, the history, a commit, a file's diff), the list of shells, the clipboard files and the secret store ran on the thread of the window itself, so every `git` they started stopped the whole interface until it ended; they run on a worker thread now.
- The project tree lists a folder without a call to the host for every entry, and reads the folders that were open at the same time instead of one after another (the same for the check that follows a change on disk).

## [0.5.150] - 2026-11-15

### Fixed

- A window larger than the usable screen area (a small screen or a high display scale: the default height is 896 logical pixels) is made smaller and moved back inside, so its lower part - the status bar and the bottom of a dialog with its "Done" button - is not left under the taskbar.

## [0.5.149] - 2026-11-15

### Fixed

- Reinstalling from the installer's window with "delete app data" left unticked keeps the settings: the uninstaller removed them regardless of the box. They are now removed only when the box is ticked or in a silent uninstall (the fix applies from the next reinstall, because the uninstaller that runs is the one installed earlier).
- The panel-view menu keeps its items aligned to the left, and the view "Table of contents" is named "Outline" in English.

## [0.5.148] - 2026-11-15

### Added

- **Changes from outside are followed.** The project folders (and the folders of open documents outside them) are watched. When files change from outside (a pull, a branch switch, an agent, another editor) the tree of files is refreshed at once, an open document without unsaved changes is brought up to date (as a small edit that is neither unsaved nor in the undo history, so the caret and the scroll position stay where the text allows), and the Git view, the margin markers and the link index read the repository again. Unsaved changes are never overwritten: the person is told, and saving a document whose file changed on disk asks before it overwrites it (auto-save waits instead). A document whose file was deleted stays open and is saved to a new file.
- The project tree follows the document in use: switching to another document opens its folders in the tree and selects and scrolls to its row. The setting "Tree follows the document" turns it off; it is on by default.
- The status bar shows the number of spelling mistakes in the document ("Spelling: N"); a click goes to the next one.
- The context menu of the project tree has "Add folder to workspace…".
- A "Tabs" view next to the other views of the left panel lists only the open documents (name, folder, unsaved mark, a cross that closes the tab); the same button goes back to the project files.
- **Settings → AI assistant → "AI features".** Off hides the AI button, the chat and its splitter, the options, the entries of the context menus and the command palette, and disables the shortcuts. On by default.
- The views of the left panel that do not fit (Tabs, Graph, …) move into a "More panel views" menu instead of a second and third row; the rarely used icons of the Project heading (expand/collapse all, Git history, bookmarks, highlights) are always in its menu.

### Fixed

- The web view's "Reload the site? Changes you made may not be saved" question is gone. The session is stored when the page unloads, and unsaved text is offered back by the recovery.
- Closing the project from the tree asks for confirmation first.
- In Writer mode empty lines between blocks are short gaps, so a list with blank lines between its items is no longer spread out; code blocks and the line of the caret keep their height.
- The file-type badge of a file without an extension showed the drive ("D:"); wide badges such as "PHP" now grow instead of spilling out.
- The checkbox that adds new words to the repository dictionary looks like the other checkboxes of the program.
- A toast that appeared while a modal dialog was open (the image viewer's copy button, for example) was hidden behind the dialog until it was closed. Toasts are popovers now, drawn above dialogs.
- Tables in the preview were squeezed into narrow columns that broke words and dates in the middle (`Dat`/`a`, `202`/`6-`). Cells wrap at word boundaries only and keep a minimum width.
- The Backlinks section of the table of contents could shrink to its heading when the outline was long, so its entries were not visible. It keeps a minimum height now.

### Changed

- Code and tests were tidied: the open-document helpers that several features asked in their own way are one module (`open-documents.ts`), the end-to-end tests share `e2e/helpers.mjs` instead of each declaring its own tree and Git helpers, and unused code was removed.

## [0.5.147] - 2026-11-15

### Added

- **The dictionary in the repository.** When you work in a Git repository, the personal dictionary can be exported to a plain text file in it, `.typenova/dictionary.txt` (one word per line, sorted, with a comment on top, so two people adding words rarely conflict). The personal dictionary window has an "Export to the repository" button (it adds the words that are not in the file yet and leaves the others; the file is then a change you can commit) and a switch that adds each new word to the repository file right away. The words in a repository's file count as known words in the documents of that repository for everyone who opens it, so teammates see no false mistakes for your names and terms. Outside a repository nothing changes: the words stay in TypeNova on this computer and no file is written anywhere.

## [0.5.146] - 2026-11-15

### Added

- **Writer** ("Pisarz"), a mode in which the editor itself shows the rendered Markdown and edits it in place: headings, bold, italic, strikethrough, inline code, links, quotes, lists with dots, task lists with working checkboxes, rules, code blocks (labelled with their language), images, and tables styled as aligned text. The syntax of the element under the caret (`**`, `#`, `[](…)`, the fences) is shown, and hidden again when the caret leaves it; the caret jumps over hidden syntax. It is the same text as in the source mode, so saving, search, undo, bookmarks, the Git markers and the AI chat work as before. The top-bar button (or Ctrl+/) switches it on and off, and the choice is remembered. While it is on the preview pane, the gutters and the minimap are hidden and the text sits in a readable column; Ctrl+click on a link opens it. Only what is on screen is decorated, and in a 28 000-line note a keystroke, a caret move and a scroll step cost no more than in the source mode.

## [0.5.145] - 2026-11-15

### Added

- Git in the interface, without the terminal. A **Git view** in the left panel (the branch icon of the Project heading, or the command palette) shows the repository of the open document: the branch in use with a chooser to switch to a local branch, to track a remote one or to create a new one; the changes split into staged and not staged, with stage and unstage for a file or for all; the commit message (suggested from the staged files) with Commit, which commits only what is staged; and Push (or Publish branch for a branch without an upstream), with ahead and behind counts.
- **Change markers in the margin** of the editor, compared with the committed text: green for added lines, blue for modified lines and a red mark where lines were removed. They follow the typing (also unsaved text) and are computed again shortly after each change; files that are ignored, binary or very large get none.
- Switching branches is guarded: documents with unsaved changes inside the repository stop it (the files on disk would be written over them), and after it the open documents that did not change are read again from disk, so that none shows or saves the text of the branch that was left. Git's own refusals (changes that would be overwritten) are shown as they are. Nothing in the view forces, discards changes or skips hooks.

## [0.5.144] - 2026-11-15

### Fixed

- In a narrow sidebar the icons of the Project heading were cut off. The ones that do not fit now move, last first and in their order, into a menu under a three-dot button (each item with its name), and come back when the sidebar is wide enough. The menu opens under the button, closes with Escape (the focus returns to the button), on a click outside and after choosing an item, and works with the arrow keys.

## [0.5.142] - 2026-11-14

### Added

- The AI chat knows the project. A new "Project" switch (off until turned on) sends, with each question, the passages of the notes that match it, found by a local word search over the sections of the project's Markdown notes; the answer cites them as `[n]` buttons that open the section, and a folded list under the message shows exactly which passages were sent. Nothing goes through our servers: the request is made to the model on the computer or to the provider the person chose, with their own key.
- Two folder tasks, in the chat and in the context menu of a folder: "Summarize folder" and "Find contradictions" (all the notes of the folder and its sub folders, shortened equally when they do not fit, and the answer says so).
- Proposed changes are differences to approve. When the assistant wants to change a note it answers with edit blocks, shown as a card with the changed lines and their surroundings; Apply puts the change into the editor as an undoable edit (the file is saved only when the person saves), Reject drops it. A change whose text is no longer in the file, or occurs several times, is not offered.

## [0.5.141] - 2026-11-14

### Fixed

- The New file dialog of the project tree selected the whole proposed name (`Untitled.md`), so typing a name replaced the extension too. Only the name is selected now (`selectBaseName`, shared with the rename dialog), and the extension stays; the same applies when the dialog selects the field again after an error.

## [0.5.140] - 2026-11-14

### Added

- Commit and push. A button in the project panel (and a command palette entry) commits everything changed in the Git repository of the document in use (new, modified and deleted files, including new files in sub folders; ignored files stay out) and pushes the branch. A dialog first shows the files, the branch and where it is pushed, and a proposed commit message that can be edited. The document in use is saved first; other unsaved documents are named in a warning. A branch without an upstream is pushed to `origin` (or the only remote) and gets one. It never forces and never skips hooks, refuses a detached HEAD or a merge, rebase, cherry-pick or revert in progress, and a failed push keeps the commit and shows git's message.

## [0.5.139] - 2026-11-14

### Fixed

- A light square showed in the corner where the vertical and the horizontal scrollbar of the editor meet. The corner now has the colour of the scrollbar track in the editor, the preview and the project tree, and the horizontal scrollbar has the same thickness as the vertical one.

## [0.5.138] - 2026-11-14

### Added

- Scroll arrows. Every editor and the preview have a small pair of up and down arrows in the lower right corner (clear of the scrollbar, quiet until the pane is pointed at): a click scrolls one page, Shift or Ctrl + click goes to the start or the end of the document. An arrow with nothing behind it is disabled, and both are hidden for a document that fits in the view. Tooltips and accessible names are Polish and English and follow the language; smooth scrolling is off under reduced motion.

## [0.5.137] - 2026-11-14

### Added

- Windows installer that cleans up after itself. Uninstalling removes the installation folder, the Start menu shortcut, the entry in Apps & features, the program's settings, link index and WebView profile, and the registry keys and file-type leftovers (`<class>_backup` values, empty extension keys) of the Markdown and Mermaid associations; the associations go back to the program that had them. An update keeps the settings. The uninstaller removes the data folders with `rd /s /q` without logging each file in its window, and the program deletes its disposable WebView caches (code cache, disk cache, shader caches: thousands of small files) when it ends, so removing it is quick; local storage, IndexedDB and cookies are kept. `e2e/installer-check.ps1` installs the isolated test installer, runs the installed program (`e2e/installed.e2e.mjs`: starts, edits and saves a file), uninstalls it and lists what is left.

## [0.5.136] - 2026-11-14

### Added

- Backlinks. Under the table of contents a "Backlinks" section lists the notes that link to the note in use: the notes in the order of the project, and for each link the line it stands on, shown around the link; a click opens that note at that line. Links are resolved the way the section graph does (a link to a title, to a file, to a section of a file), links in code are not counted, links inside the note itself are left out, and open notes count as they are now, saved or not. The section can be folded (remembered) and is hidden for a note that has no file yet.

## [0.5.135] - 2026-11-14

### Added

- End-to-end tests of the real program (`npm run e2e:build`, `npm run e2e`): editing and saving on disk, quick tab switching, a large CSV in the data view, the file system scope, what is remembered after a restart, and a real shell in the terminal including restarting a terminal and a flood of input. See ARCHITECTURE, "End-to-end tests".
- Debug builds only: folders named in `TYPENOVA_E2E_FOLDERS` are granted to the file system scope at start, for those tests.

## [0.5.134] - 2026-11-14

### Added

- "Terminal + preview" mode: the work area is split in two, the terminals on the left (the Split button then splits downward, so up to four terminals sit one above another) and the preview of the open document on the right, with a divider that can be dragged (or moved with the arrow keys; the share is remembered). The editor is hidden until the mode is left. Turn it on with the button in the terminal header, View > Terminal + preview (50/50), or the command palette; hiding the terminal panel leaves the mode.
- Language suggestions after the fence of a code block: typing ``` lists the languages and typing narrows them (`ba` shows bash, bat); choosing one also writes the closing fence when the block has none. The list includes `mermaid` and `chart` with a starting body.
- A copy button in the viewer of Mermaid diagrams and images (the image, or the SVG code of a diagram).

### Fixed

- The "Run" and "Copy" buttons of a code block scrolled away with a long line of code; they now stay in view (in the Preview pane and in the graph's preview).
- Terminal tabs keep a readable width: when they do not fit (a narrow panel, as in the Terminal + preview mode) the strip scrolls and keeps the active tab in view.
- The editor's minimap (the quick overview on the right) is drawn again when the theme changes; it kept the old theme's dark background.
- In the high-contrast theme the selected Data / Charts tab uses the theme's accent colour.

## [0.5.133] - 2026-11-13

### Added

- Terminals can be dragged like documents: drag a terminal by its tab or by the bar of its screen onto the side of another screen to split there (a coloured zone shows where it will land), onto the middle of a screen to show it in that place (or exchange places when both are shown), or along the tabs to move the tab. Esc cancels the drag.

- A "Run" button on shell script blocks (bash, sh, zsh, powershell, ps1, cmd, bat) in the preview types the code into a terminal and runs it: in the terminal used last when its shell reads that kind of script, otherwise in a new terminal with a fitting shell (Git Bash or WSL for bash, PowerShell, cmd); with no terminal open, one is created. The user sees the code and clicks; nothing runs by itself. Blocks in a language the highlighter does not know now keep their language label.

### Fixed

- Terminals no longer freeze after the computer slept. The terminal commands ran on the main thread and shared one lock, so a shell that stopped reading could stop the whole window; they now run off the main thread, each terminal has its own lock, and a stuck terminal is given up on after 3 seconds with a message on its screen. Ending a terminal never waits for its input.
- A terminal that hung could not be restarted ("this terminal is already running"): starting a terminal now ends and replaces a leftover session with the same id.
- The layout of split terminals was not always saved; it is now saved after every change.
- A safeguard against saving into the wrong file: the editor remembers which tab's text it holds, and a save is refused when that is not the tab marked as in use (the strip then showed one document and the editor another). The tab is matched to the text in the editor and a message asks to save again. The cause of such a mismatch is not known yet.

## [0.5.132] - 2026-11-13

### Fixed

- The Project tree remembers which folders are open and which are closed, between restarts and between projects (each project keeps its own; up to 3,000 folders). Expand all and Collapse all are remembered too. Top-level folders of a multi-folder tree still start open.

## [0.5.131] - 2026-11-13

### Fixed

- The table of contents remembers which sections are folded for every document separately. Before, the folded sections were one shared list that was cut down to the headings of the document shown, so going to another document and back expanded everything. Up to 300 documents are remembered; a document saved under a name keeps what it had folded while untitled.

## [0.5.130]   2026 11-11

### Added

- Data view for CSV, TSV and TXT files. "Data view…" in the file tree's menu (and the command palette) opens a read only dialog with three tabs: Data (the first 500 rows), Summary (rows, columns, missing values and, for each column, its type, statistics and distribution: histogram, top values or date range) and Charts (bar, line, histogram and scatter charts of the whole file, with the columns, aggregate and number of bars chosen on the spot). The file is read in pieces by a worker, so files of hundreds of megabytes work and the window stays responsive; encoding, header and delimiter are detected. CSV and text files from 50 MB open in the data view instead of the editor, which offers an "Editor" button for those who still want the text.
- Charts in Markdown notes. A ```chart block (`file: data/orders.csv`, `type: bar`, `x: country`, `y: amount`, `agg: sum`, optional `top`, `bins`, `by`, `title`) is drawn in the preview from the data file, which is named relative to the note and must lie in the project folder. "Insert into note" in the data view writes the block at the cursor.
- The Preview pane of CSV, TSV and TXT files has two tabs: Data (the rows as a table) and Charts (a chart for every column by its type, with its figures). Plain text without a delimiter shows its lines.
- Chart wizard in the data view: choose what to see, complete a sentence about it ("Show the total of amount for each country"), then insert the chart into the note; the chart is drawn live. Also in the command palette: "Insert a chart from a data file into the note…".
- Demo data in the demo vault: `data/orders.csv` (8,000 orders, semicolons and decimal commas), `data/model-runs.csv` (400 training runs) and `data/sensor-readings.txt` (pipe-delimited text), written by `examples/generate-demo-data.mjs`, and the note `08-Data-Analysis.md` with seven chart blocks over them.
- Capabilities `fs:allow-open` and `fs:allow-read` (reading a file in pieces); the path scope is unchanged.

## [0.5.129] - 2026-11-11

### Added

- Integrated terminal. Ctrl+` (or the terminal button in the status bar, View > Toggle terminal, the command palette) opens a panel under the editor with real shells running in a pseudo terminal (ConPTY on Windows): Windows PowerShell, PowerShell 7, Command Prompt, Git Bash, WSL, bash, zsh, fish, Nushell and any other found on the computer, plus shells you add yourself in Settings. You can have up to 24 terminals at once, each in its own tab; double-click a tab or press F2 to give it a name, right-click it for Properties (shell, project folder, subfolder, startup command), Duplicate, Restart, Stop the process, Close, Close the others and Close all (one question when some of them are in use). A terminal whose shell ended shows its exit code and starts again on Enter. Copy and paste work as in any terminal (Ctrl+C copies a selection, Ctrl+V pastes), the panel can be dragged to any height or enlarged, and the colours follow the theme of the program.
- Terminals can be split like a split editor: the Split button opens a new terminal beside the one in focus, and its menu has Split right (Ctrl+Shift+5), Split down (Ctrl+Shift+6) and Show only the active terminal. The focused terminal is the one that is split, so a split right followed by a split down gives one terminal on the left and two stacked on the right, and so on (up to four on screen). "Show beside" and "Show below" in a tab's menu put an existing terminal there. Every pane has a small bar with its name and status and a button that takes it off the screen without closing it; the splitters between panes are dragged (or moved with the arrow keys) and each shell gets the size of its own pane. The panel can also take the whole window: the full screen button or F11 (Escape leaves it from the tabs, Ctrl+` returns to the normal size).
- The terminals of a project are saved in the project: names, shells, folders and startup commands go to `typenova.config.json` in the project folder (each open folder keeps its own) and come back when the project is opened (their shells start when they are first shown). A config file never names a program, only a shell of this computer by id, and a startup command from a project runs only after you allow it: the program asks once for the commands it does not know and asks again when one changes. Saving can be turned off in Settings.

## [0.5.128] - 2026-11-10

### Changed

- The More (⋯) menu of the formatting toolbar no longer has the "Command palette" item (the palette stays on the search bar and Ctrl+K / Ctrl+Shift+P), and every action in it has an icon: Snippet, Image snippet, Focus, Find, and the ones that move there when the toolbar is narrow (Mermaid, White space, Highlight selection, formatting). The Mermaid toolbar button is an icon like the others.
- Highlights are part of the editor's undo history: marking a passage, removing a highlight and changing its colour, note or group can be taken back with Ctrl+Z and brought again with Ctrl+Y, each as a step of its own (apart from typing). Changes made from the Highlights panel to a highlight of another file are not in the open document's history.

### Fixed

- `[[Section name]]` links were only drawn as edges in the graph; in the preview they stayed plain text and in the editor nothing happened. In the preview they are now links that open the section they lead to; in the editor they are underlined and Ctrl+click (Cmd+click on macOS) follows them. A link with no matching section says so. Links resolve like the graph does (by title, by `file#Section`, preferring the current file); `![[image]]` embeds and links in code are left alone.
- Renaming a heading updates the links the moment the edit settles (the caret leaves the heading, or two seconds pass without typing): the links in the document at once, those in other files through the link index (below). A file that changed on disk in the meantime is read again before it is touched. Following a link to a section of the document it is written in does not look at the project at all.
- In the editor a `[[link]]` shows a tooltip ("Ctrl+click to go to the section", in Polish and English; Cmd on macOS), and while Ctrl (Cmd) is held the pointer over a link turns into a hand.
- Renaming a heading no longer misses the update when the title is erased completely before the new one is typed, or when typing pauses halfway: renames are processed one after another (and merged when the same heading is edited again), so the links end up pointing at the final title.
- Every `[[link]]` can now name its file and its header, `[[06-Monitoring.md#Drift Detection]]`. Typing `[[` offers the project's files, and after the file the sections of that file. In the preview such a link shows only the section's name, and the file is named in the tooltip. A link that names its file opens by reading that one file; one that names only a title is looked up in the index.
- The project has a link index (the files, their sections and what their links name). It is read in the background when a Markdown document is shown, kept on disk between sessions (only files that changed are read again), refreshed on each save, and checked against the disk again when it is older than half a minute. Following a link and renaming a heading use it, so only the files concerned are read, however large the project is. The index is stored in the application data folder, never in the project.
- Renaming a heading rewrites the links to it in the full form, `[[File.md#New title]]`, also those written as `[[Old title]]` (their alias stays). The command "Links: write [[Title]] as [[file#Title]] across the project" does the same for every link that names only a title (a title that several files share is left, and counted); it can be undone.
- When no link is found after a rename, or no section after a click, the message says how many files were searched and the first read error, if any. The demo vault is written with the new links.

## [0.5.127] - 2026-11-10

### Added

- Renaming a heading now updates the `[[Section name]]` links that point at it, automatically: in the open documents (as editor edits) and in the other Markdown files of the project (on disk). A toast reports how many links changed and offers Undo. Links that could mean another section with the same title, links inside code, and titles containing `[ ] | #` are left unchanged (the last two cases are reported). The behaviour can be turned off in Settings ("Update links when a heading is renamed").

## [0.5.126] - 2026-11-10

### Fixed

- In a narrow sidebar the Graph tab was centred in a row of its own while Files and Table of contents were left-aligned. All three tabs now sit in their own rows, left-aligned and the same width.
- After the editor groups were merged back into one, the editor kept the width it had as part of a split and filled only half of the editor area (the rest stayed empty). The remaining group now fills the whole area.

### Changed

- The README describes the editor groups, the Mermaid and formula editors, bookmarks, highlights and the AI assistant (providers, encrypted keys, the list of what is sent), and its screenshots were retaken on the demo vault, including the new ones. A two-minute demo video (`docs/media/typenova-demo.mp4`) and a short animated tour (`typenova-demo.gif`) show the features at work.

## [0.5.125] - 2026-11-10

### Added

- Editor groups: the editor area can be split into up to four groups, side by side or stacked, and each group has its own tab strip and its own editor. The split button at the end of the tab strip, **View → Split the editor right**, the command palette and `Ctrl+\` split off the next tab (or a new empty document) to the right and merge the groups again; a tab's context menu has **Open to the right**, **Open below** and **Merge the groups into one**, and a group's `+` opens a new document in that group.
- Dragging a tab: onto another group's strip it takes a place there; onto the middle of a group's editor it joins that group; onto the left, right, top or bottom edge of a group's editor it opens a new group on that side (a zone shows where it would land). The dividers between groups are dragged, or moved with the arrow keys, and each group's strip has an accent line while it is the one in use. Groups and their sizes are restored with the open documents when the program starts again.
- The group in use is the active document: typing, saving, search, the outline, the breadcrumbs, the statistics and the preview all follow it. A document belongs to exactly one group, so there is one editor state per document: opening a tab that is in another group moves to that group instead of loading it twice. Closing the last tab of a group removes the group.

### Changed

- Theme, wrapping, line numbers and white space are applied to every group. The minimap is shown only while there is a single group, and the Ctrl+hover image preview works over the group in use.
- Dragging a tab out of the strip still opens it in a window of its own (or moves it to another TypeNova window) when it is released above or below the strip over the sidebar, the preview or the toolbar, or outside the window; over the editor groups it is dropped on a strip or a group instead.

## [0.5.124] - 2026-11-09

### Added

- The assistant works with more than one provider: Claude (Anthropic), OpenAI (GPT), Gemini (Google), Ollama (a model on your computer or in your network) and a "Custom API" for any service that speaks the OpenAI protocol (LM Studio, OpenRouter, a company gateway…). In "AI assistant options" you choose the provider on a card; exactly one is on, and only its settings are shown. Each card says what is still missing ("No key", "No address", "Choose a model") or "Ready". A provider has only the fields it needs: a key, an address, a model. The models of OpenAI, Gemini, Ollama and a custom service are asked for from the service itself, and a sensible one (for example `gpt-5`, `gemini-2.5-pro`) is chosen when you have not chosen yet.
- "Check the connection" for every provider. It saves the key you typed, asks the service for its models and says in plain words whether it works or what is wrong (a rejected key, no credit left, the address cannot be reached, a missing path such as `/v1`), and whether the model you chose is on the list. The chat and the "Ask" window use the same words for their errors.
- The chat lists what it sends along with a message: the open document with its full path and a button that opens it, and the selection with the section it lies in, its lines and a button that goes to it. The list is above the message field and is kept under every message sent, so it stays clear which document and passage an answer is about.

### Changed

- The assistant is named neutrally: the top-bar button, the pane title, the command palette and the context menu say "AI Chat" / "Ask AI" instead of a provider's name. Which provider is on still shows in the chat texts and the model chooser.
- Each provider's API key is encrypted (AES-256-GCM) in the program's data folder, the same way on Windows and Linux, and the interface never receives it again: after you confirm with "Done" the key cannot be viewed, only its last characters are shown (with buttons to enter a new key or remove it). Keys are saved when the window is confirmed or closed, or when you press "Check the connection", not while they are typed. A Claude key kept in plain text by an earlier version is encrypted and removed from the settings the first time the program starts. If the files are copied to another computer or user a key cannot be read there and is asked for again.
- The requests are made by the backend, which reads the key itself, instead of the webview, with one adapter per protocol (`src-tauri/src/ai/`). Claude and Gemini are always contacted at their own address, so their keys cannot be sent elsewhere; only OpenAI-compatible services and Ollama take an address from you. The Anthropic SDK dependency and the `connect-src` exception for `api.anthropic.com` in the Content Security Policy are gone.
- The model, the address and the key are kept separately for each provider, so switching provider does not lose the others' settings.

### Fixed

- The dividing line next to the chat pane was not drawn. Its splitter now looks like the other splitters of the window.

## [0.5.123] - 2026-11-09

### Added

- Spell checking for Polish and English. Misspelled words are underlined with a wavy line in Markdown and text documents (not in code files); code, fenced code blocks, inline code, addresses, e-mails, link targets, HTML, formulas, front matter, acronyms in capitals and names like `iPhone` or `TypeNova` are not checked. The word being typed is left alone until the typing pauses.
- Right-clicking a misspelled word shows suggestions (a click replaces the word), "Add to the dictionary" and "Ignore"; `Ctrl+.` opens the same menu for the word at the caret, and `F8` / `Shift+F8` go to the next and previous mistake. The command palette has the same commands and "Spelling: personal dictionary".
- Settings: "Spell checking" (on by default), the languages (Polish and English, Polish, or English; a word is right if it is right in any chosen language) and a personal dictionary window to add and remove words. The personal dictionary is stored only on this computer.
- The dictionaries are the Hunspell dictionaries `pl` and `en_US`, built into the program and read by a spell checker in the backend (`spellbook`, Rust), so nothing is sent anywhere. They keep their own licenses (`src-tauri/dictionaries/README.md`; the Polish one is used under the Mozilla Public License). The program grows by about 5 MB.

## [0.5.122] - 2026-11-09

### Added

- Highlights: mark a passage of a document as important. Select text and press `Ctrl+Shift+H`, use the marker button in the formatting toolbar, the editor's context menu or the Highlights menu. The passage is drawn on a yellowish background in the editor and in the preview (the preview finds it again inside the rendered text, also when it contains Markdown formatting); the high-contrast theme underlines it as well. Highlights follow their text while the document is edited, find it again when the file changed while it was closed, and are kept between sessions.
- A colour (yellow, green, blue, pink, orange), an optional group and an optional note for each highlight, set in the highlight window (the Highlights menu, the context menu or the edit button of the list). A tooltip over a highlight shows its group and note. A highlight that has a note gets a small note icon after it, in the editor and in the preview; the tooltip is then on the icon (the marked text shows none), and a click on the icon opens the highlight window. The window offers the groups already in use as buttons: the eight most used, "+N more" shows all of them in a scrolling area, and typing in the field filters them.
- A Highlights view in the left panel (the marker button in the row of project buttons, the Highlights menu or the command palette): search, a switch between sections per file and per group, go to, edit and delete, and "Copy all as Markdown" (headings per file or group, passages as quotations with their notes). `F4` and `Shift+F4` go to the next and previous highlight, also across files.
- Highlights are saved in the program and in the config file next to a Markdown document, like bookmarks. Renaming a file or folder in the project tree keeps them.

### Changed

- One config file per document: `notes.md.config.json` now holds the hidden sections, the bookmarks and the highlights together. Bookmarks that earlier versions kept in `notes.md.bookmarks.json` are moved into it the first time the document is shown, and the old file is removed. Each part is saved without touching the others, and a file that is not a config file is never overwritten.
- The setting "Config file next to a Markdown document" (before: "Bookmarks file next to a Markdown document") turns the config file off for bookmarks and highlights; hidden sections are always saved in it, because they have no other place.

## [0.5.121] - 2026-11-09

### Added

- Claude assistant, using your own Anthropic API key. The key (masked unless revealed, with a button that pastes it from the clipboard; Ctrl+V also falls back to reading the clipboard when the webview does not deliver the paste) and the model are set in a separate window, "Claude options", opened from Settings ("Claude assistant" section), from the chat pane or from the "Ask Claude" window. The model (Claude Opus 5.5 by default, also Sonnet 5.5, Haiku 5.5 and Fable 5.1) can also be changed directly in the chat pane and in the "Ask Claude" window. Requests go from the program straight to `api.anthropic.com` through the official SDK (`@anthropic-ai/sdk`) and are billed to your account.
- A chat pane at the right edge of the window (the "Claude" button in the top bar, which looks like Preview when active, `Ctrl+Shift+M`, or the command palette) with its own splitter. The open document and the selection are sent as context ("Send to Claude" buttons with check marks switch each off; the selection button shows the number of selected characters and follows the selection), answers stream in as they are written, can be stopped, and code in an answer has buttons to copy it, insert it at the caret or replace the selection.
- "Ask Claude" for the selection (`Ctrl+Shift+A`, the editor's context menu, the command palette): type an instruction or pick a ready-made one (fix mistakes, shorten, expand, simplify, translate), see the proposal as a line-by-line comparison and press Apply; one Undo reverts it. With nothing selected the result is inserted at the caret. Nothing in the document changes before you apply it.

### Security

- The Content Security Policy of the window now also allows connections to `https://api.anthropic.com`, and nothing else on the network. The API key is kept in the program's local data on this computer (not encrypted) and is sent only to that address; conversations are not stored.

## [0.5.120] - 2026-11-09

### Added

- Show white space: a button with a pilcrow icon in the formatting toolbar (before Mermaid; it moves into the three-dot menu when the toolbar is narrow) and a command palette entry show spaces as dots, tabs as arrows and a paragraph mark at the end of every line. The setting is remembered between sessions and applies to all open documents; the marks follow the theme colours and are stronger in the high-contrast theme.

## [0.5.119] - 2026-11-09

### Added

- Bookmarks: mark a place in a file and come back to it later. Click the column left of the line numbers or press `Ctrl+F2` to set or remove a bookmark on a line; `F2` and `Shift+F2` go to the next and previous bookmark, also across files. Bookmarks follow their text while the file is edited, find their line again by its text when the file changed while it was closed, and are kept between sessions.
- Bookmarks have an optional name and an optional note. A bookmark without a name is called "Bookmark #1", "Bookmark #2", and so on (numbers are never reused).
- A Bookmarks view in the left panel, next to the project tree, the table of contents and the graph, with search, go to, edit and delete. It is shown by the bookmark button in the row of project buttons (open folder, add, refresh, Git history) or by the "Bookmarks panel" command; a back button returns to the files.
- A Bookmarks menu with the commands, entries in the editor's context menu and the command palette, and the shortcuts in the keyboard shortcut help.
- Bookmarks file next to a Markdown document: the bookmarks of `notes.md` are also saved in `notes.md.bookmarks.json` in the same folder, in the same way the hidden sections of a document are kept in `notes.md.config.json`. The file holds the names, notes and places of the bookmarks but no folder path, so it can travel with the folder or be committed to a repository. It is read the first time a document is shown (what it says replaces the program's bookmarks of that document) and written whenever the bookmarks change; with no bookmarks left the file is removed. A file that is not a bookmarks file is never overwritten.
- Setting "Bookmarks file next to a Markdown document" in the program settings. It is on by default; when it is off, bookmarks stay only in the program and existing files are left unchanged.
- Renaming a file or folder in the project tree keeps its bookmarks, and renaming a Markdown file renames its bookmarks file along with it.

### Fixed

- The start-up fallback that gives buttons a tooltip from their label no longer replaces a tooltip that was set explicitly, so tooltips that are localized by their owner stay in the interface language.

## [0.5.118] - 2026-11-08

Pull request [#2]. Also contains the work that was tracked internally as 0.5.116 and 0.5.117.

### Added

- Collapsible tree preview for JSON (`.json`, `.geojson`, `.jsonld`) and XML (`.xml`, `.xaml`, `.axaml`, `.xsd`, `.xsl`, `.rss`, `.atom`, `.opml`, `.csproj`, `.resx`, `.plist` and similar), with expand/collapse all, item counts and coloured values. Invalid text keeps the last valid tree and shows the parser message. Trees are capped at 5,000 items. [2e3f1ed]
- `.canvas` (JSON Canvas) boards are rendered as Mermaid flowcharts. [2e3f1ed]
- HTML page preview (`.html`, `.htm`, `.xhtml`) in a sandboxed frame with the page's CSS, images and fonts. Page scripts stay off until enabled with the run button. Pages are served through the new `tnpage` URL scheme (`src-tauri/src/page_server.rs`), so relative links resolve inside the project folder only, for web file types only, and pages cannot reach the network. [2e3f1ed]
- Audio and video player with TypeNova controls: play/pause, seek, volume, playback speed (0.5x–2x), full screen, and keyboard shortcuts (Space, ←/→ skip 5 s, M, F). [2e3f1ed]
- Text encodings and line endings are preserved on save (UTF-8 with or without BOM, UTF-16, Windows-1250/1251/1252, ISO-8859-2/15; CRLF, LF, CR). The status bar shows both and can reopen a file in another encoding. [2e3f1ed]
- About 340 text extensions plus Dockerfile, Makefile and dotfiles open as text; unknown extensions are tried as text and binary content is refused. Syntax highlighting is mapped for formats CodeMirror lists under other names. [2e3f1ed]
- CSV/TSV files are previewed as tables and `.mmd`/`.mermaid` files as diagrams. [2e3f1ed]
- Format document (`Shift+Alt+F`) for JSON, JSON Lines, YAML, XML and Markdown tables; TOML is validated. [2e3f1ed]
- PDF and TIFF viewers, and `![](file)` embedding of audio, video and PDF in Markdown. [2e3f1ed]
- Import of Word (`.docx`) and HTML files as Markdown. [2e3f1ed]
- File associations for Markdown and Mermaid files in the installers; files passed on the command line are opened. [2e3f1ed]
- `examples/file-types/`: reproducible sample files for every supported type with a manifest, generator and tests. [2e3f1ed]
- Dependencies: `yaml`, `smol-toml`, `pdfjs-dist`, `utif`, `mammoth`, `turndown`. [2e3f1ed]

### Changed

- Regression tests for the pure modules `structured-preview`, `media-format`, `file-types`, `text-codec` and `format-document`, and Rust tests for `page_server`. [2e3f1ed]
- The application CSP gained `frame-src` for the `tnpage` scheme; the asset-protocol scope is unchanged. [2e3f1ed]

### Fixed

- The invisible 1×1 sample GIF was replaced with a visible image. [2e3f1ed]
- CI: `examples/file-types/text/server.log` was excluded by `*.log` in `.gitignore`, so the sample tests failed with `ENOENT`; `.gitattributes` now keeps sample files byte-exact. [a6bd190]
- CI: four samples had their CRLF line endings converted to LF by `core.autocrlf`; they are stored as generated. [48602e5]

## [0.5.115] - 2026-11-06

Pull request [#1] (Linux support).

### Added

- Read-only Git history dialog: branches, tags, commit list with graph, commit details and per-file diff, backed by Rust commands that call `git` with validated arguments. [bc6990f]
- Paste files and folders copied in the system file manager into the project tree with Ctrl+V or the context menu; the clipboard is read in Rust and items are copied with collision-safe names. New dependency `clipboard-win`. [bc6990f]
- "Copy image" in the right-click menu of preview images and of the image viewer (Mermaid diagrams copy as SVG code); the image goes to the clipboard as PNG. [c5b82b3]
- Linux packages: PNG icons and `deb`, `rpm` and `appimage` bundle targets next to the Windows installers. [d90a50c]
- `install-and-run.sh`: checks requirements, builds and launches the app on Linux. [e0c14a1]

### Changed

- The find panel no longer highlights or jumps on a single typed character; it jumps to the first match after a short pause from two characters, with softer match colours. [bc6990f]
- The image viewer uses its own context menu; "Copy selection" over an image appears only when text is selected. [c5b82b3]

### Fixed

- Disabled context-menu items look disabled and are no longer highlighted on hover. [c5b82b3]
- CI: restored the missing graph indexing benchmark. [2e5a6bf]

## [0.5.114] - 2026-11-02

### Added

- Math/LaTeX editor: visual formula field, LaTeX source, live preview, symbol palette with matrices, accents and decorations. Dependency `mathlive`. [dc24352]
- Mermaid editor: live pannable preview, templates, flowchart builder, click-to-edit for every diagram type, undo/redo. [dc24352]
- Compact find and replace panel with match counter, case/word/regex toggles and a collapsible replace row. [dc24352]
- Image lightbox in the preview; local images are granted read access on demand instead of asking for a folder. [e7afd44]
- Media viewer for images and Mermaid diagrams with zoom, pan, fit-and-center and full screen. [285d485]
- Editor and preview scroll position is remembered per document, also across restarts. [285d485]
- Project tree with several folders (the plus button adds a folder), working with graph, filters and file operations. [149062f]
- Editor tabs: mouse-wheel scrolling, drag-and-drop reordering, and dragging a tab out of the strip to a new window or to another TypeNova window. New Rust command layer for document windows. [149062f]
- The project tree refreshes itself when files change on disk and has "Refresh" (F5); files dragged from the file explorer open in tabs and folders join the tree. [bf5d5cd]
- Hidden sections: hide a section from the editor, preview, print and export through the outline menu, stored in `<file>.md.config.json` next to the document. [26fd326]
- Ctrl+V with an image on the clipboard opens a dialog (description, file name, folder inside the project) and inserts the Markdown reference. [26fd326]
- Images open from the project tree with a hover thumbnail; Rename (F2), "Show in file explorer", "New folder" and "Show only this section" menu items. [40c6aa9]

### Changed

- Browser features are turned off: devtools (F12), accelerator keys, zoom, status bar and autofill; Ctrl+P no longer prints. [26fd326]
- The app quits when the last editor window closes, so the hidden drag-ghost window cannot keep an invisible instance alive. [bf5d5cd]
- The About dialog reads the version from `package.json`. [049d8d4]
- File names for pasted images are built from the description, with a confirmation before replacing an existing file. [40c6aa9]
- New dialogs use the themed dropdown. [dc24352]

### Fixed

- Tauri's CSP nonce is disabled for `style-src` so production builds render correctly; tests guard the CSP and asset-protocol settings. [e7afd44]
- The preview no longer jumps while scrolling the editor: blocks removed from the virtual window stop caching a height of 0 px. [285d485]
- Tooltips show above modal dialogs. [285d485]
- The tab context menu closes on an outside click, Escape, blur or resize. [bf5d5cd]
- Image path completion filters by prefix after every typed character. [149062f]

## [0.5.113] - 2026-10-22

Initial commit of the application. [303d2af]

### Added

- Local-first desktop Markdown workspace built with TypeScript, Vite, Tauri 2 and CodeMirror 6.
- Editor with tabs, outline and document recovery.
- Worker-based preview with KaTeX math, Mermaid diagrams and Jupyter notebooks.
- Project explorer and section graph (Flat, Tree and Globe views).
- Polish and English interface with themes.
- Windows installers (NSIS and MSI).
- Regression tests for pure modules, a section graph benchmark and a GitHub Actions build workflow.

[#1]: https://github.com/vix95/typenova/pull/1
[#2]: https://github.com/vix95/typenova/pull/2
[2e3f1ed]: https://github.com/vix95/typenova/commit/2e3f1ed
[a6bd190]: https://github.com/vix95/typenova/commit/a6bd190
[48602e5]: https://github.com/vix95/typenova/commit/48602e5
[bc6990f]: https://github.com/vix95/typenova/commit/bc6990f
[c5b82b3]: https://github.com/vix95/typenova/commit/c5b82b3
[d90a50c]: https://github.com/vix95/typenova/commit/d90a50c
[e0c14a1]: https://github.com/vix95/typenova/commit/e0c14a1
[2e5a6bf]: https://github.com/vix95/typenova/commit/2e5a6bf
[dc24352]: https://github.com/vix95/typenova/commit/dc24352
[e7afd44]: https://github.com/vix95/typenova/commit/e7afd44
[285d485]: https://github.com/vix95/typenova/commit/285d485
[149062f]: https://github.com/vix95/typenova/commit/149062f
[bf5d5cd]: https://github.com/vix95/typenova/commit/bf5d5cd
[26fd326]: https://github.com/vix95/typenova/commit/26fd326
[049d8d4]: https://github.com/vix95/typenova/commit/049d8d4
[40c6aa9]: https://github.com/vix95/typenova/commit/40c6aa9
[303d2af]: https://github.com/vix95/typenova/commit/303d2af
