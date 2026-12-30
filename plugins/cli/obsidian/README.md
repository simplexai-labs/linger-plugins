# Obsidian for Linger

Work with your local [Obsidian](https://obsidian.md/) vaults from Linger Agents through the official [Obsidian CLI](https://obsidian.md/help/cli).

## Before you start

- **Obsidian Desktop** with the 1.12.7 installer or later, running on this Computer with your vault available.
- **Obsidian CLI enabled** in Obsidian: open **Settings → General**, turn on **Command line interface**, and finish the registration prompt.
- **macOS.** Registration creates a symlink at `/usr/local/bin/obsidian`. (This package currently declares macOS only, matching the tested platform.)

## Set up

1. Confirm `obsidian version` works in your terminal while Obsidian Desktop is open.
2. In Linger, open **Settings → Plugins** and add Obsidian.
3. Turn on **Allow unverified local plugins** if it is off, then enable the plugin.
4. In a chat on this Computer, ask an Agent to search your vault, read a note, update today's daily note or list open tasks.

## What works

- **Vault and search:** list vaults (`vaults`), search note paths (`search`) and grep-style line matches (`search:context`).
- **Read and inspect:** read notes (`read`), headings (`outline`), backlinks (`backlinks`), tags (`tags`), properties (`property:read`) and Bases (`base:query`).
- **Create and manage:** create notes with or without templates (`create`), append or prepend under headings (`append`, `prepend`), edit properties (`property:set`), rename/move while keeping wikilinks updated (`rename`, `move`) and move notes to trash (`delete`).
- **Daily notes and tasks:** read and append to daily notes (`daily:read`, `daily:append`), list and toggle tasks (`tasks`, `task`).

## Permissions and data

- The plugin ships only a manifest, an icon and an Agent Skill (`obsidian-cli`). It bundles no executable binaries and downloads no npm packages.
- When you ask an Agent to work with Obsidian, the Agent runs local `obsidian` commands on your Computer as your user against the running Obsidian desktop app.
- The skill instructs Agents to pass note text and queries literally (single-quoted, never double-quoted in Bash/zsh), always pass an explicit `file=` or `path=` when modifying, restoring, renaming, moving, deleting or publishing notes, and ask for explicit confirmation before running high-risk commands (`eval`, `dev:cdp`, `command`, `plugin:*`, `plugins:restrict`, `theme:*`, `publish:*`, `sync`, `sync:*`, `history:restore`, `overwrite`, or `delete ... permanent`).
- The plugin itself does not make network requests or send vault data to any third-party service. Note contents that an Agent reads become part of your Linger conversation and are processed by the AI model configured for that Agent.
- No credentials or API keys are stored by this plugin.

## Remove

Disable or uninstall the plugin in **Settings → Plugins**. This removes the mounted skill from Linger and leaves Obsidian Desktop, its CLI registration and your vaults untouched.

## About this package

- The `obsidian-cli` skill follows the official [Obsidian CLI documentation](https://obsidian.md/help/cli) and operational guidance from Obsidian's MIT-licensed [obsidian-skills](https://github.com/obsidianmd/obsidian-skills) repository.
- To test the package locally from the repository root, run `scripts/prepare-host.sh`, `python3 -m unittest discover -s tests -v`, and `python3 scripts/catalog.py`, then import `dist/obsidian-1.0.0.zip` in Linger Desktop.
- `icon.svg` is the unmodified [Obsidian gradient logo](https://obsidian.md/images/obsidian-logo-gradient.svg) from the [Obsidian Brand Guidelines](https://obsidian.md/brand) (normalized to LF line endings only).

Linger maintains this plugin. It is not affiliated with or endorsed by Obsidian. Obsidian names and logos belong to Dynalist Inc. (Obsidian) and are used here only to identify Obsidian.
