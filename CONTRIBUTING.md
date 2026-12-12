# Contributing to NoteShelf

Thanks for helping. This guide covers the development setup, the checks every
change must pass, and what to include in a pull request.

## Requirements

- Node.js 22.13 or later (CI runs Node 22 and 24)
- npm
- Obsidian 1.13.0 or later for manual testing

## Setup

```bash
git clone <your fork URL> noteshelf
cd noteshelf
npm install
```

## Building

| Command         | What it does                                                  |
| --------------- | ------------------------------------------------------------- |
| `npm run dev`   | Rebuilds `main.js` on every change, with inline source maps   |
| `npm run build` | Type checks, then writes a minified production `main.js`      |
| `npm run check` | Runs every check CI runs, then builds and verifies the output |

`main.js` is a build artifact. It is ignored by Git and attached to GitHub
releases instead.

## Testing in Obsidian

Use a separate test vault, not your personal one.

1. Create the folder `<test vault>/.obsidian/plugins/noteshelf/`.
2. Link or copy `main.js`, `manifest.json` and `styles.css` into it. A symbolic
   link to your clone lets `npm run dev` update the plugin as you work:

   ```bash
   ln -s "$PWD/main.js" "$PWD/manifest.json" "$PWD/styles.css" "<test vault>/.obsidian/plugins/noteshelf/"
   ```

3. In Obsidian, open **Settings → Community plugins**, turn off Restricted mode,
   and enable **NoteShelf**.
4. After rebuilding, run **Reload app without saving** from the command palette,
   or turn the plugin off and on again.

Walk through [docs/manual-qa.md](docs/manual-qa.md) before submitting changes
that affect the interface or file operations.

## Automated checks

| Command                | Purpose                                           |
| ---------------------- | ------------------------------------------------- |
| `npm run validate`     | Manifest, `versions.json` and version consistency |
| `npm run typecheck`    | Strict TypeScript                                 |
| `npm run lint`         | ESLint with the official Obsidian rules           |
| `npm run format:check` | Prettier formatting (`npm run format` fixes it)   |
| `npm test`             | Unit and integration tests (Vitest)               |

The tests run against an in-memory stand-in for the Obsidian API in
`tests/mocks/obsidian.ts`. They catch logic and wiring mistakes, but they do not
replace trying a change in the real app.

## Code guidelines

- Keep TypeScript strict: no `any`, no unchecked casts, explicit return types on
  exported functions.
- Use only the public Obsidian API, and check the `@since` version of any new
  API against `minAppVersion` in `manifest.json`.
- Never change note contents during navigation. File operations go through
  `VaultService`, which uses Obsidian's file manager.
- Build the interface with `createEl`/`createDiv`. Never use `innerHTML`.
- Register events with `registerEvent` or `registerDomEvent` so they are cleaned
  up when the plugin unloads. No polling.
- Prefix every CSS class with `noteshelf-` and use theme variables for colors.
- Use sentence case in interface text.

## Project layout

```
src/
  main.ts            Plugin entry point: services, view, commands, events
  views/             The sidebar view
  components/        Interface pieces (cards, lists, search, menus)
  controllers/       User actions that combine dialogs and file operations
  modals/            Dialogs
  services/          Vault access, collections, notes, search, pins
  state/             Settings store and navigation state
  settings/          Settings tab and defaults
  types/, utils/, constants/
tests/
  unit/              Pure logic
  integration/       The plugin running against the mocked API
  mocks/             The Obsidian API stand-in
```

## Pull requests

- Keep each pull request focused on one change.
- Add or update tests for behavior changes.
- Update `README.md` when user-facing behavior or settings change, and add an
  entry to `CHANGELOG.md`.
- Include screenshots for visual changes, in both light and dark mode.
- Make sure `npm run check` passes.

## Releasing (maintainers)

1. Update `CHANGELOG.md` and set the release date.
2. Run `npm version <x.y.z>`. This updates `package.json`, `manifest.json` and
   `versions.json` and creates a commit and tag.
3. Push the commit and the tag: `git push && git push --tags`.
4. The Release workflow checks that the tag matches `manifest.json`, runs every
   check, and publishes `main.js`, `manifest.json` and `styles.css` as a GitHub
   release.
