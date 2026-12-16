# NoteShelf

NoteShelf is a sidebar for Obsidian that shows your folders as collection cards,
in a style inspired by Apple Notes. Pick a collection to see its notes, search
across your vault, and keep important notes pinned at the top.

NoteShelf mostly changes how you get around. Your notes stay ordinary Markdown
files in your vault, Obsidian's editor does all the editing, and the File
Explorer keeps working next to it. Boards turn one note into a Kanban board,
and an optional, local AI connection lets an assistant move tasks on those
boards.

## Features

- **Collections.** Every folder in your vault appears as a card with its note
  count. Folders inside folders open with one click and a breadcrumb leads back.
- **Library lists.** All notes, Pinned, Recently edited and Recently created,
  all built from your actual files.
- **Note list.** Titles, the first line of each note, the date, and markers for
  pinned notes and notes with attachments. Notes are grouped into Today,
  Yesterday, Previous 7 days and so on, like Apple Notes.
- **Search.** Finds notes by title, contents, tag (`#tag`) or folder name, ranks
  the best matches first, and highlights what matched. Search the whole vault or
  just the selected collection.
- **Pinning.** Pinned notes stay at the top of their collection and in the
  Pinned list. Pins follow notes when you rename or move them.
- **Folder and note actions.** Create, rename, move and delete from right-click
  menus. Give each collection its own accent color. Items other plugins add to
  folder and file menus, such as Shard Icons' **Change icon…**, appear there too.
- **Keyboard friendly.** Move through cards, lists and search results with the
  arrow keys.
- **Boards.** One Markdown note becomes a Kanban board: its `##` headings are
  the stages and its checkboxes are the tasks. Drag cards, open a task in a
  popup or in the editor, label and filter tasks, and switch back to plain
  Markdown at any time.
- **AI access over MCP (optional, desktop).** Let an assistant such as Claude
  read a board and move tasks to the next stage. Off by default, local
  only, token protected, and every change can be undone.
- **Fits your setup.** Uses your theme's colors and fonts in light and dark mode,
  with card or list layouts, a compact mode for narrow sidebars, and reduced
  motion support.

## Screenshots

These were taken in Obsidian 1.15 with the default theme and a sample vault.

| Collections (light)                                                    | Search (dark)                                                  |
| ---------------------------------------------------------------------- | -------------------------------------------------------------- |
| ![Collection cards and a note list](screenshots/collections-light.png) | ![Search results with highlights](screenshots/search-dark.png) |

## Installation

NoteShelf requires Obsidian 1.13.0 or later. On older versions of Obsidian,
version 1.0.2 of NoteShelf stays available.

### From Community plugins

1. Open **Settings → Community plugins** and turn off Restricted mode if needed.
2. Select **Browse**, search for **NoteShelf**, and select **Install**.
3. Select **Enable**.

### Manually

1. Download `main.js`, `manifest.json` and `styles.css` from the latest release
   on the NoteShelf GitHub page.
2. Create the folder `<your vault>/.obsidian/plugins/noteshelf/` and put the three
   files in it.
3. Restart Obsidian, then enable **NoteShelf** under **Settings → Community
   plugins**.

## Opening NoteShelf

NoteShelf opens in the left sidebar the first time you enable it. To open it
again later, do any of the following:

- Select the NoteShelf icon (a row of books) in the ribbon.
- Run **NoteShelf: Open** from the command palette.
- Right-click a folder in the File Explorer and choose **Show in NoteShelf**.

NoteShelf never opens a second copy of itself. If it is already open, these
bring it to the front.

### Using NoteShelf instead of the File Explorer

NoteShelf does not hide anything by itself. If you want it to be your main way
to navigate:

- Drag the NoteShelf tab to the first position in the left sidebar, or
- Close the Files tab in the sidebar. Run **Files: Show file explorer** from the
  command palette whenever you want it back.

Keep the Files core plugin turned on if you use **Reveal in file explorer**.

## Collections

The **Collections** section shows the folders at the current level.

- **Select** a card to list its notes below.
- **Open subfolders** with the arrow on a card that has them (it shows
  "2 folders", for example). The breadcrumb above the cards takes you back.
- **Create** a collection with the folder button in the header. Inside a
  collection, it creates a subfolder.
- **Right-click** a card for more: new note, new subfolder, rename, move, change
  accent color, refresh and delete.

Collections are your real folders. Renaming or moving one renames or moves the
folder in your vault, and Obsidian updates links according to your **Files and
links** settings.

Deleting a collection always asks first when the folder contains anything. The
folder goes to the trash you chose in **Settings → Files and links**, so you can
restore it.

The number on a card counts the Markdown notes directly in that folder. Turn on
**Include notes from subfolders** to count and list nested notes too.

## Navigating notes

- **Select a note** to open it in the editor. Hold Ctrl (Cmd on macOS) to open
  it in a new tab.
- **Right-click a note** to open it in a new tab, pin or unpin it, rename it,
  move it, reveal it in the File Explorer, or delete it.
- The note open in the editor is highlighted in the list.
- **Library** lists:
  - **All notes**: every Markdown note in the vault, including notes at the top
    level of the vault.
  - **Pinned**: the notes you pinned.
  - **Recently edited** and **Recently created**: your most recent notes, 20 by
    default.

Use the sort button above the list to sort by date edited, date created or
title. Notes created with the new note button start as `Untitled.md` in the
selected collection.

## Search

Type in the search field at the top. Results update as you type.

- Plain words match note titles, contents, tags and folder names. Every word
  must appear somewhere in the note.
- Start a word with `#` to match tags, for example `#recipes soup`.
- Title matches rank above content matches, and exact titles rank first.
- When a collection is selected, choose **All notes** or **In "collection name"**
  below the field to set the scope.
- Press Escape to clear the search.

The first search reads your notes once to build the search index, and later
searches use it. If you turn off **Search note contents**, only titles, tags and
folder names are searched.

## Boards

A board is **one Markdown note**. Its `##` headings are the stages (columns),
and the checkboxes under each heading are its tasks (cards):

```markdown
---
noteshelf-board: true
---

## To do

- [ ] Fix login #bug #frontend
      Users cannot sign in after the update.
- [ ] Write docs

## In progress

- [ ] Build API #backend

## Done

- [x] Set up CI
```

- **Stages** are the level-2 headings, in order.
- **Tasks** are the `- [ ]` checkboxes directly under a heading. Lines indented
  under a task are its **notes**, and `#tags` in its text are its **labels**.
- Tasks in the last stage are ticked (`- [x]`). Moving a task into the last
  stage ticks it, and moving it out clears the tick.
- Anything else in the note, such as an introduction or links, is kept as it is.
  NoteShelf changes only the lines of the task or heading you change.

**Creating a board.** Run **NoteShelf: Create board**, or right-click a
collection (or a folder in the File Explorer) and choose **New board**. This
creates a new, empty note called _Board_ in that folder, with the default
stages, and opens it. Other notes in the folder are not touched and do not
become tasks. To turn an existing note into a board, open it as a board and
choose **Turn into a board**, which adds `noteshelf-board: true` to its
properties.

**Board and Markdown.** Board notes open as boards. Use the **Open as Markdown**
button (page icon) on the board, or **NoteShelf: Switch between board and
Markdown**, to see and edit the plain text; run the command again to go back.
A tab you switched to Markdown stays in Markdown. Turn off **Open board notes as
boards** to always open them in the editor.

**Opening a task.** Click a card, or press Enter, to open the task:

- **In a popup** (the default): edit its text, stage, done state, labels and
  notes, delete it, or choose **Open in editor**.
- **In the editor**: the board note opens in a new tab with the cursor on the
  task's line.

Choose the default under **Settings → NoteShelf → Boards → Open tasks in**.
Hold Ctrl (Cmd on macOS) while clicking to use the other one. The card menu
always offers both.

**Working with cards.**

- Drag a card to another stage, or onto another card to place it before that
  card.
- Right-click a card to open it, mark it done, move it to a stage, change its
  labels or delete it.
- The **+** in a column header adds a task to that stage. Type `#labels` in the
  text if you like.
- The **…** in a column header renames the stage, moves it left or right, or
  deletes it. Only empty stages can be deleted. **Add stage** adds one at the
  end.

**Labels.** Labels are ordinary Obsidian tags, so they also work in search and
the tag pane.

- The bar above the columns lists every label on the board with its task count.
  Click labels there, or on a card, to show only tasks with any of them, and
  **All** to clear the filter. A label also matches its nested tags: `#bug`
  shows `#bug/critical`. The filter is remembered with the board's tab.
- To label a task, right-click it and tick a label, choose **Edit labels…**,
  press **L** on a focused card, or use the popup.
- New tasks created while the board is filtered get the filter's labels.
- The same labels decide which tasks an AI may work on; see
  [Choosing which tasks AI works on](#choosing-which-tasks-ai-works-on).

**Live updates.** Edits made in the Markdown editor, by sync or by another
plugin show up on the board right away. Renaming or moving the note keeps the
board open, and its settings (AI sharing and labels) follow it.

Keyboard keys on a board:

| Key                         | Action                                            |
| --------------------------- | ------------------------------------------------- |
| Up / Down arrow             | Move between cards in a stage.                    |
| Left / Right arrow          | Move to the nearest card in the next stage.       |
| Alt + Left / Right arrow    | Move the focused card to the previous/next stage. |
| Enter                       | Open the task (Ctrl/Cmd + Enter: the other way).  |
| Space                       | Mark the task done or not done.                   |
| L                           | Edit the task's labels.                           |
| Delete                      | Delete the task, after confirmation.              |
| Shift + F10 or the Menu key | Open the card's context menu.                     |

## AI access over MCP

NoteShelf can let an AI assistant work with your boards through the
[Model Context Protocol](https://modelcontextprotocol.io) (MCP). Any MCP client
can connect, including Claude Code and Claude Desktop. This is **off by
default** and only available in the **desktop app**. Boards work on every
device without it.

### Network use

When you turn on **Allow AI clients to work with boards**, NoteShelf runs a
small HTTP server inside Obsidian, at `http://127.0.0.1:27185/mcp` by default.

- It listens on `127.0.0.1` (this computer) only. Other devices on your
  network cannot reach it.
- It makes no outgoing requests. The AI client connects to it.
- It stops when you turn the setting off, disable NoteShelf or quit Obsidian.

### Security model

- **Token.** Every request must carry the vault's access token
  (`Authorization: Bearer …`). NoteShelf creates a random 256-bit token the
  first time you turn AI access on. **Regenerate** disconnects every client.
  The token is stored in `.obsidian/plugins/noteshelf/data.json`; treat that
  file and the client setup as secrets. NoteShelf never puts the token on the
  clipboard; it shows the setup for you to copy.
- **Web pages are refused.** Requests that come from a browser page (they carry
  an `Origin` header) or that use a host name other than `127.0.0.1` or
  `localhost` are rejected, which blocks DNS rebinding attacks.
- **Only shared boards.** An AI client sees a board only after you turn on
  **Share this board with AI** for it, in the AI context panel or under
  **Settings → NoteShelf → Your boards**. New boards are not shared. Other
  notes in your vault are never reachable.
- **Only labelled tasks (optional).** Set **AI may work on tasks labelled** for
  a board to decide which tasks an AI may pick up. See
  [Choosing which tasks AI works on](#choosing-which-tasks-ai-works-on).
- **No deletes or rewrites.** There is no tool to delete a task, edit its text
  or touch any other note. An AI can change a task's stage, add a task and add a
  note under a task.
- **Ask first (optional).** Turn on **Ask before applying AI changes** to
  confirm each change in Obsidian before it is made.
- **Undo.** Every change appears in the AI context panel with an **Undo**
  button. Undo refuses to overwrite work: a move is not undone if the task was
  moved again, an added task is not removed if its notes were edited, and an
  added note is not removed if it was changed.

### Choosing which tasks AI works on

Each board has a setting **AI may work on tasks labelled**, in the AI context
panel and under **Settings → NoteShelf → Your boards**. Enter one or more labels
(tags), separated by commas, for example `#ai, #ready`.

- **Empty (default):** an AI can work on every task on a shared board.
- **With labels:** an AI only sees tasks that have at least one of the labels in
  their text. Other tasks are left out of `list_projects`, `get_board` and the
  board context, and `get_task`, `move_task` and `add_task_note` refuse them.
- Matching ignores case and includes nested tags, so `#ai` also allows
  `#ai/backend`.
- Tasks the AI creates get the first label, so it can keep working on them.
- On the board, cards the AI may work on show a small bot icon.

To hand a task to the AI, add the label to it, for example
`- [ ] Fix login #ai`. To take it back, remove the label. The change applies at once, even mid-session.

### What an AI client can do

| Tool            | Purpose                                                            |
| --------------- | ------------------------------------------------------------------ |
| `list_projects` | Shared boards, their stages, AI labels and task counts.            |
| `get_board`     | The stages of one board and its tasks, with ids, labels and notes. |
| `get_task`      | One task: its text, labels, stage, done state and notes.           |
| `move_task`     | Move a task to a named stage, or to the next or previous stage.    |
| `create_task`   | Add a checkbox task to a board, in a given stage.                  |
| `add_task_note` | Add a dated comment or progress note under a task.                 |

Boards are identified by the path of their note, and tasks by an id from
`get_board`. A task's id changes when its text changes.

Resources: `noteshelf://project/{project}/board` (the board as JSON),
`noteshelf://project/{project}/context` (a Markdown overview of the board) and
`noteshelf://activity` (recent AI changes). `{project}` is the URL-encoded path
of the board note.

### Setting up a client

1. Open **Settings → NoteShelf → AI access over MCP** and turn on **Allow AI
   clients to work with boards**.
2. Open a board and turn on **Share this board with AI** in the AI context
   panel (bot icon on the board, or **NoteShelf: Open AI context panel**).
3. Choose **Connect a client** (in settings, or in the AI context panel). A
   dialog shows the setup for each kind of client. Click a box to select it and
   press Ctrl/Cmd+C to copy it. Each setup contains your token.

**Claude Code.** Run the command from the **Claude Code** box in a terminal. It
looks like this:

```bash
claude mcp add --transport http noteshelf http://127.0.0.1:27185/mcp \
  --header "Authorization: Bearer YOUR_TOKEN"
```

**Claude Desktop and other clients that start local servers.** Merge the
configuration from the second box into the client's configuration file (for Claude
Desktop, `claude_desktop_config.json`). It uses the
[`mcp-remote`](https://www.npmjs.com/package/mcp-remote) bridge, which needs
Node.js:

```json
{
  "mcpServers": {
    "noteshelf": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "http://127.0.0.1:27185/mcp",
        "--header",
        "Authorization:${NOTESHELF_AUTH}"
      ],
      "env": { "NOTESHELF_AUTH": "Bearer YOUR_TOKEN" }
    }
  }
}
```

**Clients that accept a URL and headers.** Use the configuration from the third
box.

Obsidian must be running with the vault open for the client to connect. Then
ask, for example, “List my NoteShelf projects and move _Fix login_ to the next
stage.”

### AI context panel

The panel in the right sidebar shows the project of the board you used last,
what an AI client can see of it, the connection status (with the client name
and the time of the last request), and the log of AI changes with **Undo**. The
log is kept until Obsidian restarts. When AI access is on, opening a board also
adds the panel to the right sidebar.

## Settings

Open **Settings → NoteShelf**. Every NoteShelf setting also appears in Obsidian's
settings search.

**Appearance**

| Setting             | What it does                                         |
| ------------------- | ---------------------------------------------------- |
| Collection layout   | Cards, or a simple list.                             |
| Compact layout      | Smaller cards and tighter rows for narrow sidebars.  |
| Show counts         | Note counts on cards and lists.                      |
| Show note previews  | A line of text under each note title.                |
| Show icons          | Icons on cards, lists and notes.                     |
| Group notes by date | Today, Yesterday, Previous 7 days and so on.         |
| Accent color        | NoteShelf yellow, or your theme's accent color.      |
| Animations          | Follow your system setting, or always reduce motion. |

**Navigation**

| Setting                       | What it does                                                                   |
| ----------------------------- | ------------------------------------------------------------------------------ |
| Default section               | What to show at startup: the last used place, a list, or a default collection. |
| Recent notes limit            | How many notes the Recently lists show (5–100).                                |
| Sort notes by                 | Date edited, date created or title.                                            |
| Include notes from subfolders | Show nested notes when a collection is selected.                               |

**Behavior**

| Setting                               | What it does                                              |
| ------------------------------------- | --------------------------------------------------------- |
| Open notes in                         | The current tab, or a new tab.                            |
| Confirm before deleting empty folders | Folders with content always ask, whatever this is set to. |
| Show pinned                           | The Pinned list, and pinned notes first in collections.   |
| Show recently edited / created        | Show or hide those lists.                                 |

**Search**: turn content search on or off, and choose the default scope.

**Boards**

| Setting                    | What it does                                                                    |
| -------------------------- | ------------------------------------------------------------------------------- |
| Open tasks in              | Clicking a card opens a popup (default) or the editor at the task's line.       |
| Open board notes as boards | Show board notes as boards when you open them.                                  |
| Default stages             | Stages for new boards, separated by commas.                                     |
| Your boards                | Every board note, with its AI labels, sharing with AI, and a button to open it. |

**AI access over MCP** (desktop only)

| Setting                              | What it does                                                       |
| ------------------------------------ | ------------------------------------------------------------------ |
| Allow AI clients to work with boards | Runs the local MCP server. Off by default.                         |
| Port                                 | The local port, 27185 by default.                                  |
| Ask before applying AI changes       | Confirm each AI change in Obsidian first.                          |
| Connect a client                     | Show the setup for Claude Code, a stdio bridge, or an HTTP client. |
| Regenerate access token              | Create a new token, which disconnects every client.                |

**Maintenance**: refresh navigation, rebuild the search index, or reset all
settings. Resetting keeps your pinned notes, collection colors, boards and
access token.

The view options button (sliders icon) in the NoteShelf header changes the most
common display settings without opening Settings.

## Keyboard commands

These commands appear in the command palette. Assign hotkeys to them under
**Settings → Hotkeys**. NoteShelf does not set any hotkeys by default.

| Command                                       | Action                                                             |
| --------------------------------------------- | ------------------------------------------------------------------ |
| NoteShelf: Open                               | Show the NoteShelf sidebar.                                        |
| NoteShelf: Search notes                       | Show NoteShelf and focus the search field.                         |
| NoteShelf: Create note in selected collection | New note in the selected collection.                               |
| NoteShelf: Create collection                  | New folder at the current level.                                   |
| NoteShelf: Show collection of current note    | Select the folder of the note you are editing.                     |
| NoteShelf: Refresh navigation                 | Re-read folders and notes.                                         |
| NoteShelf: Toggle compact layout              | Switch compact mode on or off.                                     |
| NoteShelf: Create board                       | Create an empty board note in the selected collection and open it. |
| NoteShelf: Switch between board and Markdown  | Show the current board note as Markdown, or as a board.            |
| NoteShelf: Open AI context panel              | Show the AI context panel in the right sidebar.                    |

Inside the NoteShelf sidebar:

| Key                         | Action                                        |
| --------------------------- | --------------------------------------------- |
| Ctrl/Cmd + F                | Focus the search field.                       |
| Down arrow (in search)      | Move to the first result.                     |
| Enter (in search)           | Open the top result.                          |
| Up / Down arrow             | Move through notes.                           |
| Enter                       | Open the focused note.                        |
| Ctrl/Cmd + Enter            | Open the focused note in a new tab.           |
| Arrow keys, Enter or Space  | Move between collection cards and select one. |
| Shift + F10 or the Menu key | Open the context menu for the focused item.   |
| Escape (in search)          | Clear the search.                             |

## Theme compatibility

NoteShelf takes its colors, fonts, radii and spacing from your theme's CSS
variables, so it follows light and dark mode and most community themes. The
yellow accent can be swapped for your theme's accent in **Appearance**. All of
NoteShelf's styles apply only inside its own sidebar and dialogs.

If a theme makes something hard to read, please report it with the theme's
name and a screenshot.

## Data and privacy

- NoteShelf works entirely offline. It makes no outgoing network requests and
  has no telemetry, analytics or accounts.
- The only network feature is the optional AI access over MCP: a server on
  `127.0.0.1` that is off by default, requires a token, and only exists in the
  desktop app. See [AI access over MCP](#ai-access-over-mcp).
- To show collections, counts, lists and search results, NoteShelf reads the
  vault's list of files and folders through Obsidian's API. It does not send
  that list anywhere.
- It does not read from or write to the clipboard.
- It never edits a note while you browse. Reading previews and building the
  search index use Obsidian's read-only file access.
- Notes are only renamed, moved, created or deleted when you choose to, using
  Obsidian's own file manager. Changing a board edits only the lines of the
  task or stage you changed, in the board's own note. An AI client you
  connected can move tasks, add tasks and add notes on boards you shared, and
  every such change is logged with an undo.
- Pins, collection colors, boards, the access token and preferences are saved
  in `.obsidian/plugins/noteshelf/data.json` in your vault.
- Uninstalling NoteShelf removes only the plugin folder. Your notes and folders
  are not touched.

## Troubleshooting

**The NoteShelf sidebar is missing.** Run **NoteShelf: Open** from the command
palette. If it still does not appear, check that the plugin is enabled under
**Settings → Community plugins**.

**Counts or lists look out of date.** This can happen after many files change
outside Obsidian, for example during a sync. Run **NoteShelf: Refresh
navigation**.

**Search misses text that is in a note.** Make sure **Search note contents** is
on, then use **Rebuild search index** under **Settings → NoteShelf →
Maintenance**. Very long notes are indexed up to their first 200,000 characters.

**A collection shows "No notes" but has content.** The notes are probably in its
subfolders. Open a subfolder, or turn on **Include notes from subfolders**.

**A checkbox does not show up as a card.** Only checkboxes that start a line
(no indentation) under a `##` heading are tasks. Indented checkboxes are notes
of the task above them, and checkboxes before the first `##` heading or under
`###` headings are ignored.

**A board note opens in the editor.** Check that its properties contain
`noteshelf-board: true` and that **Open board notes as boards** is on. A tab you
switched to Markdown stays in Markdown; run **NoteShelf: Switch between board
and Markdown** to go back.

**The AI client cannot connect.** Check the status line under **Settings →
NoteShelf → AI access over MCP**. “Port … is already in use” means another
program uses that port; choose another and update the client. A `401` error
means the token is wrong or was regenerated; copy the setup again. Obsidian
must be running with this vault open.

**The AI says a board was not found.** Turn on **Share this board with AI** for
it. Unshared boards are hidden from AI clients.

**"Reveal in file explorer" does nothing.** That action needs the Files core
plugin. Turn it on under **Settings → Core plugins**.

## FAQ

**Does NoteShelf store my notes somewhere else?**
No. Collections are your folders and notes are your Markdown files. NoteShelf
keeps no copies.

**Can I keep using the File Explorer?**
Yes. Both work at the same time, and changes made in one appear in the other.

**Where do notes at the top level of my vault appear?**
In **All notes** and the other Library lists. Collections only represent
folders.

**What happens to a pin when I rename or move a note?**
The pin follows the note. If you delete a pinned note and restore it during the
same session, the pin comes back.

**Does it work on mobile?**
Yes, except AI access over MCP, which needs the desktop app. Boards work on
mobile too. Most testing has been on desktop, so please report anything that
looks wrong on a phone or tablet.

**Where is a board stored?**
In its own Markdown note. Tasks are checkboxes in that note, so a board works
with search, links, sync and version history like any other note, and you can
read or edit it as plain Markdown.

**Can a task link to a longer note?**
Yes. Put a `[[link]]` in the task's text or notes; open the task in the editor
to follow it.

**Are stages shared between boards?**
No. Each board's stages are its own headings. New boards start with the
**Default stages** from settings.

**Will it slow down a large vault?**
NoteShelf reacts to vault changes instead of scanning repeatedly, renders long
lists in chunks, and loads previews only for visible notes. Content search reads
each note once and then keeps the index current as you edit.

## Support and bug reports

Report bugs and request features in the **Issues** section of the NoteShelf
GitHub repository. Please include:

- your Obsidian and NoteShelf versions, operating system and theme,
- what you did, what you expected, and what happened,
- a screenshot if the problem is visual.

For security problems, follow [SECURITY.md](SECURITY.md) instead of opening a
public issue. To contribute code, see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

NoteShelf is released under the [MIT License](LICENSE).

NoteShelf is an independent project. It is not affiliated with Obsidian or
Apple. "Apple Notes" is mentioned only to describe the design inspiration.
