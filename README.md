<p align="center"><a href="https://github.com/simplexai-labs/linger"><img src="https://raw.githubusercontent.com/simplexai-labs/linger/main/assets/logo-horizontal.svg" alt="Linger" width="320"></a></p>

<h1 align="center">Linger Plugins</h1>

<p align="center"><b>Build a plugin once. Publish it from your own GitHub repository.</b></p>
<p align="center">Agent runtimes &nbsp;·&nbsp; Connectors &nbsp;·&nbsp; Skills &nbsp;·&nbsp; Channels</p>
<p align="center"><b>English</b> &nbsp;·&nbsp; <a href="README.zh-CN.md">简体中文</a></p>
<p align="center"><a href="#try-your-first-plugin">Quick start</a> &nbsp;·&nbsp; <a href="templates/">Templates</a> &nbsp;·&nbsp; <a href="CONTRIBUTING.md">Contribute</a> &nbsp;·&nbsp; <a href="LICENSE">Apache 2.0</a></p>

A marketplace is a GitHub repository that publishes a catalog and installable ZIPs.
Fork this one to run your own. GitHub Actions builds everything using the repository's built-in token.

**Preview.** Plugin support is not in a Linger Desktop release yet. Only packages under
[`plugins/`](plugins/) are published.

| Plugin | What it does |
| --- | --- |
| [DeepSeekHarness](plugins/agent-runtime/dsh/) | Runs DeepSeek Harness as an Agent runtime with your DeepSeek API key. |
| [MiMoCode](plugins/agent-runtime/mimocode/) | Runs Xiaomi MiMoCode as an Agent runtime with your MiMo account or API key. |
| [Obsidian](plugins/cli/obsidian/) | Searches, reads, creates and manages notes in your Obsidian vaults through the official Obsidian CLI. |
| [Telegram](plugins/channel/telegram/) | Connects Another Me to your own Telegram bot. Paste the bot's token, scan one QR code and chat. |
| [WhatsApp](plugins/channel/whatsapp/) | Gives Another Me its own WhatsApp number. Link it with a QR code and chat from your own account. |

## Try your first plugin

The Meeting Notes skill turns rough notes into decisions and action items. It needs no external account.

1. **Fork** this repository. Open **Actions** in the fork and enable workflows. A fork of this public repository is public. Keep private code and credentials out of it.
2. In your fork, give the market a name in [marketplace.json](marketplace.json). Copy a template into the category with the same name, in a folder named after its plugin ID.

   ```sh
   cp -R templates/skill plugins/skill/meeting-notes
   git add marketplace.json plugins/skill/meeting-notes
   git commit -m "feat: publish the meeting notes skill"
   git push
   ```

3. On the default branch, **Actions → Plugin marketplace** validates the package and publishes a GitHub Release. You can also select **Run workflow** on that branch.
4. Open **Releases → Latest** in your fork. Download `meeting-notes-1.0.0.zip`. In Desktop, open **Settings → Plugins**, import the file, then enable the skill on your Computer.
5. In a chat on that Computer, try “Use meeting-notes to summarize this meeting. We chose Friday for the launch. Sam will send the announcement on Tuesday.”

## Choose a template

| I want to… | Start here | What to change |
| --- | --- | --- |
| Run a coding agent | [Runtime](templates/agent-runtime/) | Name the agent's npm package, its ACP command and any required settings. See [DeepSeekHarness](plugins/agent-runtime/dsh/) for an API key, or [MiMoCode](plugins/agent-runtime/mimocode/) for browser sign-in. |
| Connect a tool server | [MCP](templates/mcp/) | Keep the hosted server and set its URL, or keep the local one and name its npm package. |
| Work through a command-line tool | [CLI + Skill](templates/cli/) | List the required CLI in `requirements`, document its install command and usage and declare the sign-in origin. |
| Teach an agent a workflow | [Skill](templates/skill/) | Edit the instructions in SKILL.md. |
| Pair a private chat | [Channel](templates/channel/) | Bundle the adapter, declare its platforms and bot token, and implement messaging and pairing. See [WhatsApp](plugins/channel/whatsapp/) for a complete example. |

The templates demonstrate package formats. Only the skill works as-is. The channel refuses pairing and sending until you implement the provider. Combine capabilities in a single package when useful, and put it in the category of its main one.

Check `platforms`, `requirements` and `npm_packages` before installing. The CLI
template needs `project` on PATH. The channel example uses Node.js on macOS
or Linux. Setup may download pinned npm packages with pnpm or npm. The ZIP
digest covers only the bundled files.

## Find a release

A changed catalog produces `catalog.json`, one ZIP per plugin and any optional
icons. Check `withdrawn` before installing an older version. Replace `OWNER/REPO` with the marketplace repository.

```text
https://github.com/OWNER/REPO/releases/latest/download/catalog.json
https://github.com/OWNER/REPO/releases/download/<release>/<asset>
```

Use the catalog's **release** tag and the selected plugin's **asset** name together.
Verify the ZIP against **sha256**. A matching digest checks the downloaded bytes.
Choose a publisher you trust before enabling local code, which can run with your Computer user's permissions.

For manifest fields, icons, local testing, version rules and recovery, see [Contributing](CONTRIBUTING.md).
This repository is licensed under [Apache 2.0](LICENSE).
