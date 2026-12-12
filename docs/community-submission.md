# Community directory submission

Obsidian now accepts plugins through the Community directory at
<https://community.obsidian.md>. Submissions are no longer made by opening a
pull request against `obsidianmd/obsidian-releases`. These steps follow the
official guide: <https://docs.obsidian.md/Plugins/Releasing/Submit+your+plugin>.

## Pre-submission checklist

Repository contents (checked by `npm run validate`):

- [x] `README.md`, `LICENSE` (MIT) and `manifest.json` at the repository root.
- [x] `manifest.json` id `noteshelf`: lowercase, does not contain "obsidian", does not end with "plugin".
- [x] The id was not in use in the published plugin list when this repository was prepared. Check again right before submitting.
- [x] Name `NoteShelf`: no "Obsidian" and no "Plugin".
- [x] Description under 250 characters, ends with a period, no emoji, does not start with "This plugin".
- [x] `minAppVersion` `1.13.0` matches the newest API NoteShelf uses (the declarative settings API, `getSettingDefinitions()`, and `ButtonComponent.setDestructive`).
- [x] `versions.json` maps every release to its minimum Obsidian version; 1.0.x stays available for Obsidian 1.7.2–1.12.
- [x] `isDesktopOnly` is `false`. The build check confirms that no Node.js or Electron module is loaded at startup; the only Node module, `node:http`, is loaded through `window.require?.()` after a `Platform.isDesktopApp` check, for the opt-in MCP server.
- [x] No `fundingUrl`, because donations are not set up.

Policy checks:

- [x] No outgoing network requests, telemetry, ads, accounts or payments.
- [x] The opt-in local MCP server (127.0.0.1 only, off by default, token protected) is disclosed in the README under “AI access over MCP” → “Network use”, as the developer policies require for any network use.
- [x] No obfuscated code; the source is in `src/`.
- [x] Release assets carry GitHub build provenance attestations (`actions/attest-build-provenance` in the Release workflow).
- [x] Settings use `getSettingDefinitions()`, so they appear in Obsidian's settings search; there is no `display()` override.
- [x] No clipboard access: MCP client setup is shown in a dialog for the user to copy.
- [x] Vault enumeration (navigation, counts, search) is explained in the README under “Data and privacy”.
- [x] No `innerHTML`, `outerHTML` or `insertAdjacentHTML`.
- [x] No default hotkeys; command ids do not repeat the plugin id.
- [x] Uses `this.app`, `registerEvent`, `registerDomEvent`; leaves are not detached on unload.
- [x] Uses `Vault`/`FileManager` APIs (`renameFile`, `trashFile`, `promptForDeletion`) rather than the adapter.
- [x] Settings use `setHeading()` and sentence case, without "settings" in headings.
- [x] ESLint passes with `eslint-plugin-obsidianmd` recommended rules.
- [x] No sample-plugin code or placeholder class names remain.

## Steps

1. **Publish the repository** on GitHub (public), with `main` as the default branch.
2. **Set the release date** in `CHANGELOG.md` for `1.0.0` and commit.
3. **Tag the release.** The tag must be exactly the manifest version, with no `v`:

   ```bash
   git tag 1.0.0
   git push origin main --tags
   ```

   The Release workflow validates the tag, runs every check, builds, and
   publishes a GitHub release with `main.js`, `manifest.json` and `styles.css`.
   Check that the three files are attached to the release.

4. **Sign in** at <https://community.obsidian.md> with your Obsidian account and
   link your GitHub account to your profile.
5. **Add the plugin** to the directory and select this repository. The
   directory reads `manifest.json` from the head of the default branch, so it
   must match the release.
6. **Review the automated feedback.** If anything needs to change, fix it,
   bump the version (`npm version patch`), push, and let the workflow publish a
   new release.
7. After the plugin is published, announce it in the forum's Share & showcase
   category if you like.

Do not submit before the GitHub release exists; Obsidian installs the files
from the release whose tag matches the manifest version.
