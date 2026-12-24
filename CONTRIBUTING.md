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
  Keep documentation and tests outside those two directories. Never include
  credentials or personal data. Symlinks are rejected. Keep the ZIP under
  16 MiB, up to 64 entries and 8 MiB per entry. The builder uses fixed
  timestamps and stores entries without compression for reproducible bytes.
- Use the [Computer contract](https://github.com/simplexai-labs/linger/blob/fa48c796b13234062bc283fc289addee113769e8/apps/computer/local-daemon/README.md#local-plugins)
  for environment settings, npm packages, HTTP and stdio connectors. CLI
  workflows use skills. The CLI owns its login. See the [channel contract](https://github.com/simplexai-labs/linger/blob/fa48c796b13234062bc283fc289addee113769e8/examples/plugins/README.md)
  for pairing and delivery. Never declare a package trusted.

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
Each record includes the ID, name, version, description, capabilities, ZIP
filename and SHA-256. Capabilities are inferred from the package. A CLI skill
appears as `skill`. The source repository identifies the publisher. A market
name alone conveys no trust.

Uploads go to a draft. The workflow compares the complete uploaded asset set
and digests before publishing. If a run fails, check the Actions log and the
draft, then rerun the workflow for the current default branch. A retry of the
same commit can replace incomplete draft assets. A published snapshot stays
unchanged. To fix a published plugin, bump its version and submit a new commit.
