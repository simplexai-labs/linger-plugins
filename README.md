<p align="center"><a href="https://github.com/simplexai-labs/linger"><img src="https://raw.githubusercontent.com/simplexai-labs/linger/main/assets/logo-horizontal.svg" alt="Linger" width="320"></a></p>

<h1 align="center">Linger Plugins</h1>

<p align="center"><b>Build a plugin once. Publish it from your own GitHub repository.</b></p>
<p align="center">Agent runtimes &nbsp;·&nbsp; Connectors &nbsp;·&nbsp; Skills &nbsp;·&nbsp; Channels</p>
<p align="center"><b>English</b> &nbsp;·&nbsp; <a href="README.zh-CN.md">简体中文</a></p>
<p align="center"><a href="#try-your-first-plugin">Quick start</a> &nbsp;·&nbsp; <a href="templates/">Templates</a> &nbsp;·&nbsp; <a href="CONTRIBUTING.md">Contribute</a> &nbsp;·&nbsp; <a href="LICENSE">Apache 2.0</a></p>

A marketplace is a GitHub repository that publishes a catalog and installable ZIPs.
Fork this one to run your own. GitHub Actions builds everything using the repository's built-in token.

**Preview.** This repository starts with an empty catalog. Only packages under
[`plugins/`](plugins/) go into a release. The [Linger Desktop plugin importer](https://github.com/simplexai-labs/linger/pull/1937)
is a prerequisite. For now, download a ZIP and import it locally.

## Try your first plugin

The Meeting Notes skill turns rough notes into decisions and action items. It needs no external account.

1. **Fork** this repository. Open **Actions** in the fork and enable workflows. A fork of this public repository is public. Keep private code and credentials out of it.
2. In your fork, give the market a name in [marketplace.json](marketplace.json). Copy a template into a folder named after its plugin ID.

   ```sh
   cp -R templates/skill plugins/meeting-notes
   git add marketplace.json plugins/meeting-notes
   git commit -m "feat: publish the meeting notes skill"
   git push
   ```

3. On the default branch, **Actions → Plugin marketplace** validates the package and publishes a GitHub Release. You can also select **Run workflow** on that branch.
4. Open **Releases → Latest** in your fork. Download `meeting-notes-1.0.0.zip`. In Desktop, open **Settings → Plugins → Import plugin**, choose the file, then enable the skill on your Computer.
5. In a chat on that Computer, try “Use meeting-notes to summarize this meeting. We chose Friday for the launch. Sam will send the announcement on Tuesday.”

## Choose a template

| I want to… | Start here | What to change |
| --- | --- | --- |
| Run a coding agent | [Runtime](templates/runtime/) | Point to an installed ACP executable and declare any required settings. |
| Connect a tool server | [MCP](templates/mcp/) | Replace the example HTTPS endpoint with a real MCP server. |
| Work through a command-line tool | [CLI + Skill](templates/cli/) | Document the CLI commands and declare the provider's sign-in origin. |
| Teach an agent a workflow | [Skill](templates/skill/) | Edit the instructions in SKILL.md. |
| Pair a private chat | [Channel](templates/channel/) | Implement pairing, receiving and sending in the bundled adapter. |

The templates demonstrate package formats. Only the skill works as-is. The channel refuses pairing and sending until you implement the provider. Combine capabilities in a single package when useful.

## Find a release

Every successful publication produces a `catalog.json` and one ZIP per plugin. Replace `OWNER/REPO` with the marketplace repository.

```text
https://github.com/OWNER/REPO/releases/latest/download/catalog.json
https://github.com/OWNER/REPO/releases/download/<release>/<asset>
```

Use the catalog's **release** tag and the selected plugin's **asset** name together.
Verify the ZIP against **sha256**. A matching digest checks the downloaded bytes.
Choose a publisher you trust before enabling local code, which can run with your Computer user's permissions.

For local builds, version rules and recovery, see [Contributing](CONTRIBUTING.md).
This repository is licensed under [Apache 2.0](LICENSE).
