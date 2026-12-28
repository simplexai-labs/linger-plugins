# MiMoCode for Linger

Run [MiMoCode](https://github.com/XiaomiMiMo/MiMo-Code), Xiaomi's open source coding agent, as an Agent runtime in Linger.

## Before you start

- **A Xiaomi MiMo account or API key.** Sign in with the account that holds your [Token Plan](https://mimo.mi.com/platform/token-plan), or create a key at [mimo.mi.com](https://mimo.mi.com/platform/console/api-keys). Xiaomi bills usage to your account.
- **Node.js** 20.10 or later.
- **macOS, Linux or Windows.** MiMoCode has builds for x64 and arm64.

## Set up

1. In Linger, open **Settings → Plugins** and add MiMoCode.
2. Turn on **Allow unverified local plugins** if it is off.
3. Select **Set up**, then **Install**. Linger downloads about 30 MB. Keep Linger open.
4. Select **Sign in with browser** and finish on Xiaomi's page. Or paste an API key, then select **Save & enable**.
5. Create an Agent, choose **MiMoCode** as its runtime and pick a model.

With an API key, Linger lists models for every kind of key. Pick one that matches yours:

- A pay-as-you-go key starts with `sk-`. Pick a model under **Xiaomi**.
- A Token Plan key starts with `tp-`. Pick a model under **Xiaomi Token Plan** for your plan's region. Xiaomi limits the plan to [programming tools](https://mimo.mi.com/docs/en-US/tokenplan/Token%20Plan/subscription).

MiMo models think before they answer by default. They have no thinking levels, so Linger shows no thinking effort for them.

If `mimo` is already on your PATH, Linger uses that copy instead of installing another.

## Permissions and data

- MiMoCode runs on your Computer as your user, without a sandbox. It edits files in the Agent's workspace and runs most commands without asking.
- It asks Linger before it deletes files, reads `.env` files or uses files outside the workspace. It can miss some shell commands: for example, `echo text > /other/folder/file` writes there without asking.
- When MiMoCode asks, Linger reviews the request if tool approval is available on your Linger server, and allows it otherwise.
- It loads the MiMoCode settings, plugins and MCP servers it finds in the workspace. Use a workspace you trust.
- Prompts, and any files and command output the Agent reads, are sent to the Xiaomi MiMo API.
- MiMoCode sends usage statistics to Xiaomi by default, such as the model, token counts and tool names. They do not include prompts or files.
- Linger stores an API key encrypted on this Computer and passes it to MiMoCode as `XIAOMI_API_KEY`. A browser sign-in is saved by MiMoCode itself, in `~/.local/share/mimocode/auth.json`. Linger never reads that file.
- MiMoCode keeps its settings in `~/.config/mimocode` and its sessions in `~/.local/share/mimocode`.

Read MiMoCode's [security notes](https://github.com/XiaomiMiMo/MiMo-Code/blob/v0.1.18/SECURITY.md) and [use restrictions](https://github.com/XiaomiMiMo/MiMo-Code/blob/main/USE_RESTRICTIONS.md) before giving it access to important files.

## Remove

Uninstall the plugin in **Settings → Plugins**. This deletes the saved API key and the copy of MiMoCode that Linger installed. A copy you installed yourself stays. Delete `~/.local/share/mimocode` and `~/.config/mimocode` to remove the browser sign-in, settings and sessions.

## About this package

The plugin contains only a manifest and an icon. Linger installs the pinned npm package `@mimo-ai/cli@0.1.18` inside the plugin and starts it with `mimo acp`. The package downloads the MiMoCode program from Xiaomi while it installs.

Linger maintains this plugin. It is not affiliated with or endorsed by Xiaomi. The icon is the [MiMo Code icon](https://mimo.mi.com/static/mimo-code.a1594b207bbc4bee.svg) from Xiaomi's MiMo platform. Its style rules were rewritten as attributes, and the image is unchanged. Xiaomi and MiMo names and logos belong to Xiaomi and are used here only to identify MiMoCode.
