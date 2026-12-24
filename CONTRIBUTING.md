# Contributing to Linger Plugins

[English](CONTRIBUTING.md) · [简体中文](CONTRIBUTING.zh-CN.md) · [Quick start](README.md)

Choose a [template](templates/) and put one package under `plugins/<id>/`.
Keep the ID stable. For changes to the shared marketplace, submit a pull request.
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
- Only `manifest.json`, optional `icon.svg`, `bin/` and `skills/` ship.
  Keep extra directories at the plugin root limited to `docs/` and `tests/`.
  The builder skips regular `.DS_Store` files and rejects symlinks and
  unexpected directories. Never include credentials or personal data. Keep the ZIP under
  16 MiB, up to 64 entries and 8 MiB per entry. The builder uses fixed
  timestamps and stores entries without compression for reproducible bytes.
- Use the [Computer contract](https://github.com/simplexai-labs/linger/blob/ea9a5e8e3cccbb0ff6467567b50d38163574e436/apps/computer/local-daemon/README.md#local-plugins)
  for environment settings, npm packages, HTTP and stdio connectors. CLI
  workflows use skills. The CLI owns its login. See the [channel contract](https://github.com/simplexai-labs/linger/blob/ea9a5e8e3cccbb0ff6467567b50d38163574e436/examples/plugins/README.md)
  for pairing and delivery. Never declare a package trusted.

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
- Set `docs_url` to the public guide. The host validates optional `icon.svg`
  or inline `icon_svg`. The publisher uploads the validated icon separately.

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
