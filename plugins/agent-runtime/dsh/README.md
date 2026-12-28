# DeepSeekHarness for Linger

Run [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH), DeepSeek's open source coding agent, as an Agent runtime in Linger.

## Before you start

- **A DeepSeek API key.** Create one at [platform.deepseek.com](https://platform.deepseek.com/api_keys). DeepSeek bills usage to your account.
- **Node.js** 24.22.3 or later in version 24, or 26.13.1 or later.
- **macOS, Linux or Windows.** On Linux, DSH's sandbox needs bubblewrap or a kernel with Landlock.

## Set up

1. In Linger, open **Settings → Plugins** and add DeepSeekHarness.
2. Turn on **Allow unverified local plugins** if it is off.
3. Select **Set up**, then **Install**. Linger downloads about 200 MB, which can take several minutes. You can close the window. Keep Linger open.
4. When the install finishes, paste your API key, then select **Save & enable**.
5. Create an Agent and choose **DeepSeekHarness** as its runtime. Models and thinking efforts come from DSH.

If `dsh` is already on your PATH, Linger uses that copy instead of installing another.

## Permissions and data

- DSH runs on your Computer as your user. It can read files and run commands. Its sandbox limits file changes to the Agent's workspace and temporary folders. DeepSeek describes this protection as partial on Windows.
- When a command needs wider access, DSH asks Linger. Linger reviews the request if tool approval is available on your Linger server, and allows it otherwise.
- Prompts, and any files and command output the Agent reads, are sent to the DeepSeek API.
- Linger stores the API key encrypted on this Computer and passes it to DSH as `DEEPSEEK_API_KEY`. If you already saved a key in DSH itself, DSH uses that one.
- DSH keeps its settings and sessions in `~/.dsh`.

DeepSeek describes DSH as an experimental developer preview without a security audit. Read its [safety notes](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.1/SAFETY.md) before giving it access to important files.

## Remove

Uninstall the plugin in **Settings → Plugins**. This deletes the saved API key and the copy of DSH that Linger installed. A copy you installed yourself stays. Delete `~/.dsh` to remove its settings and sessions.

## About this package

The plugin contains only a manifest and an icon. Linger installs the pinned npm package `@deepseek-ai/dsh@0.4.0-rc.1` inside the plugin and starts it with DSH's own ACP profile (`dsh --profile acp`).

Linger maintains this plugin. It is not affiliated with or endorsed by DeepSeek. The icon is the unmodified [DeepSeek Harness website icon](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.1/website/public/favicon.svg). DeepSeek names and logos belong to DeepSeek and are used here only to identify DSH.
