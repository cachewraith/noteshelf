# NoteShelf

NoteShelf is a sidebar for Obsidian that shows your folders as collection cards,
in a style inspired by Apple Notes. Pick a collection to see its notes, search
across your vault, and keep important notes pinned at the top.

NoteShelf mostly changes how you get around. Your notes stay ordinary Markdown
files in your vault, Obsidian's editor does all the editing, and the File
Explorer keeps working next to it. Project boards add a Kanban view of a
folder, and an optional, local AI connection lets an assistant move tasks on
those boards.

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
  menus. Give each collection its own accent color.
- **Keyboard friendly.** Move through cards, lists and search results with the
  arrow keys.
- **Project boards.** Open any collection as a Kanban board. Columns are stages
  and cards are the notes in the folder, placed by their `status` property.
  Drag cards or use the keyboard to move them.
- **AI access over MCP (optional, desktop).** Let an assistant such as Claude
  read a project board and move tasks to the next stage. Off by default, local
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

## Project boards

A board shows one collection (folder) as a Kanban board in the main area. The
board is only a view over your notes; NoteShelf does not keep a second copy.

- **Projects** are folders, for example `Projects/Website`.
- **Tasks** are the Markdown notes directly inside that folder. Notes in
  subfolders are not part of the board.
- **Stages** are the board's columns, `Backlog → To do → In progress → Review →
Done` by default. A task's stage is its `status` property:

  ```yaml
  ---
  status: In progress
  ---
  ```

  Stage names match regardless of case. Notes without a `status`, or with one
  that is not a stage of the board, are shown in the first column. Those notes
  are marked with their unknown status so you can spot them.

**Opening a board.** Right-click a collection and choose **Open as board**,
right-click a folder in the File Explorer and choose **Open as board**, or run
**NoteShelf: Open board for selected collection**. Each project opens in one
tab; opening it again switches to that tab.

**Working with cards.**

- Drag a card to another column to change its stage.
- Click a card, or press Enter, to open the note in a new tab so the board stays
  open. Hold Ctrl (Cmd on macOS) for Obsidian's usual new-tab, split and window
  choices.
- Right-click a card for **Move to** each stage, open, rename and delete.
- The **+** button in a column header creates a task with that column's stage.
- **Edit stages** (columns icon) changes the board's stages. Tasks in a removed
  stage move to the first column on the board; their notes are not changed.

**Labels.** Labels are ordinary Obsidian tags, so they also work in search,
the tag pane and other plugins.

- Cards show their labels. The bar above the columns lists every label used in
  the project with its task count.
- Click a label in the bar, or on a card, to show only tasks with that label.
  Select several to show tasks with any of them, and **All** to clear the
  filter. A label also matches its nested tags: `#bug` shows `#bug/critical`.
  The filter is remembered with the board's tab.
- To label a task, right-click it and tick a label, or choose **Edit labels…**
  (or press **L** on a focused card) and type them, separated by commas.
- New tasks created while the board is filtered get the filter's labels.
- Labels are stored in the note's `tags` property; nothing else in the note
  changes. A tag written in the note's text (`#tag`) is shown and filtered too,
  but you remove it by editing the text.
- The same labels decide which tasks an AI may work on; see
  [Choosing which tasks AI works on](#choosing-which-tasks-ai-works-on).

**What a board changes.** Moving a card changes only the task's `status`
property, and editing labels changes only its `tags` property, through
Obsidian's frontmatter API. The rest of the frontmatter and
the note's text stay exactly as they were. Opening or browsing a board never
changes a note. The board updates live when notes are created, edited,
renamed, moved or deleted, from NoteShelf or anywhere else.

**Where board settings live.** Stages and sharing choices are saved per folder
in `.obsidian/plugins/noteshelf/data.json`, so they sync with the rest of your
vault configuration. They follow the folder when you rename or move it, and are
removed when the folder is deleted. Removing a board under **Settings →
NoteShelf → Boards** keeps every note.

Keyboard keys on a board:

| Key                         | Action                                            |
| --------------------------- | ------------------------------------------------- |
| Up / Down arrow             | Move between cards in a column.                   |
| Left / Right arrow          | Move to the nearest card in the next column.      |
| Alt + Left / Right arrow    | Move the focused card to the previous/next stage. |
| Enter or Space              | Open the focused card's note.                     |
| L                           | Edit the focused card's labels.                   |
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
- **Only shared projects.** An AI client sees a project only after you turn on
  **Share this project with AI** for it, in the AI context panel or under
  **Settings → NoteShelf → Boards**. New boards are not shared. Notes outside
  shared project folders, including notes in their subfolders, are not
  reachable.
- **Only labelled tasks (optional).** Set **AI may work on tasks tagged** for a
  board to decide which tasks an AI may pick up. See
  [Choosing which tasks AI works on](#choosing-which-tasks-ai-works-on).
- **No deletes.** There is no tool to delete, rename or move notes between
  folders. An AI can change a task's stage, create a task and append a note.
- **Ask first (optional).** Turn on **Ask before applying AI changes** to
  confirm each change in Obsidian before it is made.
- **Undo.** Every change appears in the AI context panel with an **Undo**
  button. Undo refuses to overwrite work: a move is not undone if the task was
  moved again, a created task is not deleted if it was edited, and a note is not
  removed if the end of the task changed since.

### Choosing which tasks AI works on

Each board has a setting **AI may work on tasks tagged**, in the AI context
panel and under **Settings → NoteShelf → Boards**. Enter one or more labels
(tags), separated by commas, for example `#ai, #ready`.

- **Empty (default):** an AI can work on every task in a shared project.
- **With labels:** an AI only sees tasks that have at least one of the labels,
  in their `tags` property or as an inline `#tag`. Other tasks are left out of
  `list_projects`, `get_board` and the project context, and `get_task`,
  `move_task` and `add_task_note` refuse them.
- Matching ignores case and includes nested tags, so `#ai` also allows
  `#ai/backend`.
- Tasks the AI creates get the first label, so it can keep working on them.
- On the board, cards the AI may work on show a small bot icon.

To hand a task to the AI, add the label to it, for example `tags: [ai]`. To take
it back, remove the label. The change applies at once, even mid-session.

### What an AI client can do

| Tool            | Purpose                                                          |
| --------------- | ---------------------------------------------------------------- |
| `list_projects` | Shared projects, their stages, AI labels and task counts.        |
| `get_board`     | The stages of one project and the tasks in each.                 |
| `get_task`      | A task's Markdown content, frontmatter, tags and stage.          |
| `move_task`     | Move a task to a named stage, or to the next or previous stage.  |
| `create_task`   | Create a task note in a project, in a given stage.               |
| `add_task_note` | Append a dated comment or progress note to a task, as a callout. |

Resources: `noteshelf://project/{project}/board` (the board as JSON),
`noteshelf://project/{project}/context` (a Markdown overview of the project and
its notes) and `noteshelf://activity` (recent AI changes). `{project}` is the
URL-encoded folder path.

### Setting up a client

1. Open **Settings → NoteShelf → AI access over MCP** and turn on **Allow AI
   clients to work with boards**.
2. Open a board and turn on **Share this project with AI** in the AI context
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

| Setting                | What it does                                                                 |
| ---------------------- | ---------------------------------------------------------------------------- |
| Status property        | The frontmatter property that holds a task's stage. `status` by default.     |
| Default stages         | Stages for new boards, separated by commas.                                  |
| AI labels (each board) | Tags a task needs before AI may work on it; empty allows every task.         |
| Your boards            | Share each board with AI, open it, or delete the board (the notes are kept). |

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

| Command                                       | Action                                                                      |
| --------------------------------------------- | --------------------------------------------------------------------------- |
| NoteShelf: Open                               | Show the NoteShelf sidebar.                                                 |
| NoteShelf: Search notes                       | Show NoteShelf and focus the search field.                                  |
| NoteShelf: Create note in selected collection | New note in the selected collection.                                        |
| NoteShelf: Create collection                  | New folder at the current level.                                            |
| NoteShelf: Show collection of current note    | Select the folder of the note you are editing.                              |
| NoteShelf: Refresh navigation                 | Re-read folders and notes.                                                  |
| NoteShelf: Toggle compact layout              | Switch compact mode on or off.                                              |
| NoteShelf: Open board for selected collection | Open the board of the selected collection, or of the current note's folder. |
| NoteShelf: Open AI context panel              | Show the AI context panel in the right sidebar.                             |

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
  Obsidian's own file manager. Moving a card on a board changes only that
  note's `status` property. An AI client you connected can change stages,
  create tasks and append notes in projects you shared, and every such change
  is logged with an undo.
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

**A card is in the wrong column.** Check the note's `status` property (or the
property set under **Boards → Status property**). Values that are not one of the
board's stages put the card in the first column, with the value shown on it.

**The AI client cannot connect.** Check the status line under **Settings →
NoteShelf → AI access over MCP**. “Port … is already in use” means another
program uses that port; choose another and update the client. A `401` error
means the token is wrong or was regenerated; copy the setup again. Obsidian
must be running with this vault open.

**The AI says a project was not found.** Turn on **Share this project with AI**
for it. Unshared projects are hidden from AI clients.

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

**Can a task be a checklist item in one board note, like other Kanban plugins?**
No. Each task is its own note, so tasks can hold any content, links and
properties, and work with search, pins and the rest of Obsidian.

**Are stages shared between projects?**
No. Each board has its own stages. New boards start with the **Default stages**
from settings.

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
