# Contributing to Linger Plugins

[English](CONTRIBUTING.md) · [简体中文](CONTRIBUTING.zh-CN.md) · [Quick start](README.md)

Choose a [template](templates/) and put one package under `plugins/<category>/<id>/`.
The categories are named like the templates: `agent-runtime`, `mcp`, `cli`, `skill` and
`channel`. A package that combines several goes under its main one. Categories only
organize this repository. Each ID must be unique across all of them and stay stable. For changes to the shared marketplace, submit a pull request
and add the plugin to the table in both READMEs.
You can publish from your own fork independently.

## Build and check locally

Use macOS or Linux with Git, Python 3.11+, Node.js 24+ and Go 1.26.x.
Run these commands from the repository root.

```sh
scripts/prepare-host.sh
python3 -m unittest discover -s tests -v
python3 scripts/catalog.py
```

The first command downloads a pinned public Linger revision into `.cache/`, builds
the Computer validator and prepares the Desktop importer. Rerun after a revision
change. The importer validates each ZIP in an isolated directory. It skips npm
provisioning, account sign-in and program execution. Test those separately on a
Computer with a dedicated test account when applicable.

Inspect `dist/catalog.json` and the contents of each ZIP before submitting.
An empty market produces `"plugins": []`. Keep generated files out of Git.

## Package contract

- Include `manifest.json` at the package root. Set `id` to the directory name,
  `name` to the display name, `description` to a short sentence and
  `plugin_version` to a numeric version such as `1.2.0`.
- Start IDs with a lowercase letter or digit. Use lowercase letters, digits,
  hyphens or underscores, up to 32 characters. Bump the version when the
  package changes. Published ZIP names cannot be reused for different bytes.
- Only `manifest.json`, optional `icon.svg`, `bin/` and `skills/` ship. Put a
  `README.md` beside them for people browsing the repository.
  Keep extra directories at the plugin root limited to `docs/` and `tests/`.
  The builder skips regular `.DS_Store` files and rejects symlinks and
  unexpected directories. Never include credentials or personal data. Keep the ZIP under
  16 MiB, up to 64 entries and 8 MiB per entry. The builder uses fixed
  timestamps and stores entries without compression for reproducible bytes.
- Spell field names exactly as in the templates. Linger ignores names it does not
  know, so a typo passes the build.
- The sections below cover each kind of plugin. For every rule, read the [Computer contract](https://github.com/simplexai-labs/linger/blob/3b819d702ee2d338f57ea449c5efde200fffec76/apps/computer/local-daemon/README.md#local-plugins)
  and the [channel contract](https://github.com/simplexai-labs/linger/blob/3b819d702ee2d338f57ea449c5efde200fffec76/examples/plugins/README.md).
  Never declare a package trusted.

## Describe installation requirements

Set `manifest_version` to the integer `1` in each published manifest. This
selects the Linger protocol. `plugin_version` identifies the package release.
Keep the highest published version or increase it, even after delisting.
Reusing a version requires identical ZIP bytes.

- Use `platforms` to list tested systems (`macos`, `linux`, `windows`). An empty
  or missing list means unspecified.
- Use a bare command name for runtimes and stdio connectors. Local paths cannot
  be published. Only files in the ZIP's `bin/` count as bundled commands.
  Windows-only packages can omit `.exe` or `.cmd` in the command name. Other
  packages must match the bundled filename exactly.
- List other command names in `requirements`, for example `["node"]` for a
  script with a Node.js shebang. Declare at most 16 distinct commands. The
  host adds unbundled runtime and stdio commands automatically. A CLI skill
  still requires a separate CLI installation and login.
- For a runtime or stdio connector with `npm_package`, pin an exact version
  such as `@example/tool@1.2.3`. The host reports unbundled packages under
  `npm_packages`. Installation may need Node.js and pnpm or npm. Test these
  downloads separately. The ZIP digest excludes downloaded dependencies.
- Set `docs_url` to the page where people get their API key, or to the public
  guide if no key is needed. Leave out `?` and `#` parts. The host validates optional `icon.svg`
  or inline `icon_svg`. The publisher uploads the validated icon separately.

## Build a runtime plugin

A runtime is a coding agent that speaks [ACP](https://agentclientprotocol.com/) 1.0
over stdio. [DeepSeekHarness](plugins/agent-runtime/dsh/) is a complete example with an API key,
and [MiMoCode](plugins/agent-runtime/mimocode/) adds browser sign-in. Linger shows these
manifest fields during setup:

| Field | What people see |
| --- | --- |
| `runtime.command`, `runtime.args` | Linger runs this command to start the agent. |
| `runtime.npm_package` | The agent's npm package with an exact version. Linger installs it for the user. |
| `runtime.install_hint` | Only for an agent that is not on npm: a command to copy and run in Terminal. Write a command, not a sentence. |
| `allowed_env` | One input per entry: `label`, `placeholder`, `secret` and `required`. The value reaches the agent as `key`. |
| `docs_url` | The **Get a key** link. Use the provider's own key page. Without it, the link is hidden. |
| `runtime.login_args` | For an agent with its own account login: the arguments that start it, such as `["login"]`. Setup then shows **Sign in with browser**. |
| `runtime.login_file` | Only if that login also exits with code 0 when the user refuses: a file under the home directory that the agent writes after a successful login. |
| `subscription_url` | The **Subscription** link to the provider's plans. Optional. It only opens a page and does not sign in. |

- The agent must answer `initialize` and `session/new`. Models come from the
  session's `configOptions` or `models`. Send `session/request_permission` before
  risky actions and include the full command or arguments in the tool call.
- Mark a key as `required` unless the agent reports a missing login as an ACP
  authentication error. Otherwise people only find out when their first message fails.
  If you are not sure, mark it as `required`.
- If the agent is on npm, set `npm_package` in `runtime`, pinned to an exact version
  such as `@example/agent@1.2.3`. Importing the plugin downloads nothing. The
  user presses Install in Setup and sees the progress, so nobody opens Terminal. The package's own install script runs, for example to download the
  program. Scripts of its dependencies do not. A large agent can take several minutes,
  and the user can cancel it.
- Offer every way the agent can sign in. Declare `allowed_env` for an API key and
  `login_args` for an account or subscription. With both, either one is enough, so
  keep the key `required`. With only a key, leave `login_args` out.
- Linger runs `login_args` without a terminal. The command must open the browser
  itself, need no further input and exit within five minutes. Older Linger versions
  ignore these fields and ask for the key.
- To choose between exit code and `login_file`, start the login, refuse it in the
  browser and run `echo $?`. If it prints `0`, set `login_file`, for example
  `.config/example/auth.json`. Linger checks only whether the file changed and never
  reads it.
- Use `install_hint` only for an agent that is not on npm. Linger shows the command but
  never runs it, so every user has to run it themselves.

## Build a connector plugin

A connector is an [MCP](https://modelcontextprotocol.io/) server. Start from the
[MCP template](templates/mcp/). It has a hosted server (`http`) and one that runs on
the Computer (`stdio`). Delete the one you do not need, and `allowed_env` if nothing
uses the key. For a hosted server, decide how people sign in:

| The server | In the manifest |
| --- | --- |
| Is open, or offers browser sign-in | Leave out `auth_env`. Browser sign-in needs OAuth with dynamic client registration and PKCE (S256). |
| Needs an API key | Declare the key in `allowed_env` and name it in the connector's `auth_env`. Linger sends it as `Authorization: Bearer <key>`. Other headers are not supported. |

```json
"connectors": [
  { "id": "search", "name": "Project Search", "transport": "http",
    "url": "https://mcp.example.org/mcp", "auth_env": "PROJECT_API_KEY" }
],
"allowed_env": [
  { "key": "PROJECT_API_KEY", "label": "API key", "secret": true, "required": true }
]
```

- Always mark a key used by `auth_env` as `required`. Linger does not contact the
  server until the key is saved. If the server also works without a key, leave
  `auth_env` out.
- For a server that runs on the Computer, set `transport` to `stdio` and use `command`,
  `args` and `npm_package` instead of `url`. Linger installs the package for the user,
  like a runtime's. The server receives the `allowed_env` values as environment variables.

## Build a CLI plugin

A CLI plugin is a skill that tells the Agent which commands to run. Start from the
[CLI template](templates/cli/). The folder under `skills/` must match `name` in `SKILL.md`.

- Linger does not install the command, and `npm_package` works only for runtimes and
  `stdio` connectors. Put the exact install command in `SKILL.md`, as the template does,
  and have the Agent ask the owner before running it.
- Tell the Agent how to check that the command is installed and signed in, and what
  to say when it is not.
- If signing in only takes opening a link, list the page's origin in
  `authorization.origins`, such as `https://login.example.org`. Use up to eight HTTPS
  origins without a path or port. Send the link in the template's format so chat can open it.
- If signing in needs typed input or a one-time code, leave out `authorization` and
  have the skill ask the owner to run the command in Terminal.

## Build a channel plugin

A channel connects one private conversation to the owner's Another Me. Start from the
[channel template](templates/channel/), which already reads and writes the messages.
You do not need the helper or bundler that the channel contract mentions.
[WhatsApp](plugins/channel/whatsapp/) is a complete example with a QR code, a
bundled library and tests. Fill in three handlers:

| Method | Example `params` | Example `result` |
| --- | --- | --- |
| `channel/pair` | `{"channel_id":"private","method":"pair","session":"s1"}` | `{"state":"paired","peer":"user-42","cursor":"100"}` |
| `channel/receive` | The same with `"method":"receive"`, plus `"peer":"user-42","cursor":"100"` | `{"state":"message","peer":"user-42","external_id":"101","text":"Hello","cursor":"101"}` |
| `channel/send` | The same with `"method":"send"`, plus `"peer":"user-42","text":"Hi"` | `{"state":"sent"}` |

- Return `peer`, `external_id` and `cursor` as strings, even if the provider uses numbers.
- Answer each call within 18 seconds. Return `{"state":"idle"}` when nothing is new,
  with the next `cursor` if you skipped something.
- If the owner has to enter something to connect, such as a bot token, ask for it in
  `channel/pair` with an `input` component, not with `allowed_env`. The next call has the
  answer in `verify_code`. [Telegram](plugins/channel/telegram/) shows how.
- The program may stop between calls, so keep its state in the `LINGER_CHANNEL_HOME` folder.
- `channel/pair` can have a `language`, such as `en` or `zh-CN`. Use it for text your
  plugin sends to the provider itself, such as a greeting. An older Linger does not send it.
- `node_modules` cannot ship. Bundle npm dependencies into the file under `bin/`.
- If the provider can end a login, also handle `channel/disconnect`. Linger calls it
  before it deletes the login, when the owner disconnects, connects again or gives up on
  pairing. End the login at the provider and return `{"state":"stopped"}`. Linger deletes
  its copy anyway.
- After an update, the new version gets the `LINGER_CHANNEL_HOME` folder of the old one.
  Keep reading what earlier versions saved there, or the owner has to connect again.

Make the file executable with `chmod +x`, then try a handler without Linger by sending one request:

```sh
echo '{"jsonrpc":"2.0","id":1,"method":"channel/pair","params":{"channel_id":"private","method":"pair","session":"s1"}}' \
  | LINGER_CHANNEL_HOME="$(mktemp -d)" plugins/channel/<id>/bin/channel.mjs
```

The unchanged template answers `{"jsonrpc":"2.0","id":1,"result":{"state":"failed"}}`.

## Add an icon

Save the product's original logo as `icon.svg`, up to 16 KB. Follow the owner's
brand guidelines and say in the plugin's README where the file comes from. Check
it on light and dark backgrounds, because Linger does not recolor it. If the owner
offers no SVG, leave the icon out and Linger shows a generic one. Do not redraw a logo.

Use only `svg`, `title`, `desc`, `g`, `path`, `rect`, `circle`, `ellipse`, `line`,
`polyline`, `polygon`, `defs`, `linearGradient`, `radialGradient`, `stop`, `clipPath`,
`mask`, `symbol` and `use`. Scripts, `<style>`, filters, embedded images, external
links and `<?xml ?>` headers are not supported. If the original uses `<style>` only for
colors, move them to attributes such as `fill` and leave the shapes unchanged. Linger drops an unsupported icon
without an error, so check that `dist/` contains `<id>-<version>.svg` after a build.

## Try the package in Linger

Run `python3 scripts/catalog.py`, then import `dist/<id>-<version>.zip` in Linger
Desktop under **Settings → Plugins**. Before opening a pull request, check that:

1. The name, icon and description are correct.
2. Setup explains what to do when the command or key is missing.
3. After you enable it, an Agent can use it to finish a real request.
4. Disabling stops it, and uninstalling removes it.

## Withdraw a version

Remove the affected plugin or publish a fixed higher version in the same change.
Add a record to the `withdrawn` array in `marketplace.json` and keep previous
records for users of older releases.

```json
{"id": "example", "versions": ["1.0.0"], "reason": "Incorrect file selection"}
```

Each ID and version pair must be unique and absent from the active catalog.
PR validation and publication both compare withdrawals with the latest live
catalog. Keep every published pair, even when you change the reason, regroup
versions or ship a higher version. If validation cannot read the previous
catalog, it stops. Existing installations and old releases stay intact.

## Review and release

A pull request should identify the package and version, dependencies, permissions,
data leaving the Computer and how you tested enablement, use and removal.
Explain changes to the host revision and test all five templates when bumping it.
The upstream branch requires a current approval, resolved discussions and a
passing `validate-marketplace` check. Reviewers should inspect any executable
code and workflow changes before approving.

Pull requests run with read permissions. Only the default branch can publish.
The workflow uses the current repository, including on a fork. The publishing
job needs write access to repository contents. No personal token is needed.

The catalog uses `schema_version: 1`. The release tag is `catalog-<commit SHA>`.
After Desktop imports the ZIP, Computer discovery supplies the ID, name,
versions, description, requirements, platforms, docs link and capabilities
(`channel`, `runtime`, `connector`, `skill`). MCP maps to `connector`. CLI skills
stay `skill`. The `runs_local_code` flag describes declared commands, scripted
skills and CLI authorization. Review skill instructions as well. The publisher
adds `asset`, `size` in bytes, `sha256` and optional `icon` and `icon_sha256`.
Use the source repository to identify the publisher.

The workflow skips publication when the latest snapshot matches apart from
the commit tag. It checks the default branch head again before publishing.
Enable **Immutable releases** in your fork to protect future tags and assets.
The official repository has this setting enabled.

Uploads go to a draft. The workflow compares the complete uploaded asset set
and digests before publishing. If a run fails, check the Actions log and the
draft, then rerun the workflow for the current default branch. A retry of the
same commit can replace incomplete draft assets. A published snapshot stays
unchanged. To fix a published plugin, bump its version and submit a new commit.
