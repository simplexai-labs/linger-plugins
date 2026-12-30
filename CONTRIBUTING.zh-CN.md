# 参与 Linger 插件市场

[English](CONTRIBUTING.md) · [简体中文](CONTRIBUTING.zh-CN.md) · [快速开始](README.zh-CN.md)

选一个[模板](templates/)，把每个插件单独放在 `plugins/<category>/<id>/`，发布后保持 ID 稳定。分类与模板同名：`agent-runtime`、`mcp`、`cli`、`skill` 和 `channel`。组合了多种能力的插件放在主要能力所属的分类。分类只用于整理仓库，同一个 ID 在所有分类中只能出现一次。向官方市场贡献插件请提交 PR，并把插件加进中英文 README 的表格。自己的 Fork 可以独立发布。

## 本地构建与验证

在 macOS 或 Linux 上准备 Git、Python 3.11+、Node.js 24+ 和 Go 1.26.x。在仓库根目录运行以下命令。

```sh
scripts/prepare-host.sh
python3 -m unittest discover -s tests -v
python3 scripts/catalog.py
```

第一条命令将固定版本的 Linger 公开源码下载到 `.cache/`，构建 Computer 校验程序并准备 Desktop 导入器。更新宿主版本后请重新执行。导入器在隔离目录校验每个 ZIP，跳过 npm 依赖安装、账号登录和插件程序执行。涉及这些步骤的插件还需要在测试电脑上使用专用测试账号验证。

提交前检查 `dist/catalog.json` 和每个 ZIP 的内容。空市场会生成 `"plugins": []`。生成的文件不提交到 Git。

## 插件包约定

- 每个插件根目录提供 `manifest.json`。用 `id` 标识插件并与目录同名，`name` 填显示名称，`description` 用一句话介绍用途，`plugin_version` 使用 `1.2.0` 这样的三段数字版本。
- ID 最多 32 个字符，使用小写字母、数字、短横线和下划线，首字符限小写字母或数字。修改包内文件时递增版本号。已发布的同名 ZIP 不允许换内容。
- 仅打包 `manifest.json`、可选的 `icon.svg`、`bin/` 和 `skills/`。给仓库访客看的说明写在同目录的 `README.md`，不会打进 ZIP。插件根目录只允许额外添加 `docs/` 和 `tests/` 两个目录。构建时忽略普通的 `.DS_Store` 文件，遇到其他目录或符号链接会报错。严禁打包凭据和个人数据。ZIP 最大 16 MiB，最多 64 项，单文件最大 8 MiB。打包时固定时间戳并使用无压缩存储，确保相同内容得到相同摘要。
- 字段名必须与模板完全一致。Linger 会忽略不认识的字段，写错也能通过构建。
- 各类插件的写法见下文。完整规则见 [Computer 插件协议](https://github.com/simplexai-labs/linger/blob/3b819d702ee2d338f57ea449c5efde200fffec76/apps/computer/local-daemon/README.md#local-plugins)和[频道协议](https://github.com/simplexai-labs/linger/blob/3b819d702ee2d338f57ea449c5efde200fffec76/examples/plugins/README.md)。插件不能自行声明可信。

## 声明安装条件

发布时，`manifest_version` 填整数 `1`，表示 Linger 插件协议版本。`plugin_version` 表示插件自身版本。版本号不得低于该 ID 历史发布的最高版本，下架后重新发布也适用。沿用版本号时，ZIP 内容必须逐字节一致。

- 用 `platforms` 列出测过的系统，可选 `macos`、`linux`、`windows`。省略或留空表示未声明。
- 运行时和 stdio 连接器只填命令名，不能发布本机路径。市场只将 ZIP 内 `bin/` 下的文件视为随包命令。仅支持 Windows 的包可以省略命令名的 `.exe` 或 `.cmd` 后缀，其他包必须与文件名完全匹配。
- 用 `requirements` 声明额外需要的命令，最多 16 个且不能重复。例如 Node.js 脚本填 `["node"]`。宿主会自动补充未随包提供的运行时和 stdio 命令。CLI 技能仍需单独安装 CLI 并登录。
- 运行时或 stdio 连接器使用 `npm_package` 时必须锁定版本，例如 `@example/tool@1.2.3`。宿主会在 `npm_packages` 列出未随包提供的依赖。安装时可能需要 Node.js 及 pnpm 或 npm。ZIP 摘要不覆盖额外下载的依赖，请单独测试安装过程。
- 需要密钥时，`docs_url` 填获取密钥的页面，否则填公开文档地址。地址不能带 `?` 或 `#` 部分。宿主校验可选的 `icon.svg` 或内联 `icon_svg`，发布时将图标作为独立文件上传。

## 编写运行时插件

运行时是通过 stdio 使用 [ACP](https://agentclientprotocol.com/) 1.0 协议的编程 Agent。完整示例：用 API 密钥见 [DeepSeekHarness](plugins/agent-runtime/dsh/)，加上浏览器登录见 [MiMoCode](plugins/agent-runtime/mimocode/)。设置插件时，Linger 会用到这些字段：

| 字段 | 用户看到什么 |
| --- | --- |
| `runtime.command`、`runtime.args` | Linger 运行这条命令来启动 Agent |
| `runtime.npm_package` | Agent 的 npm 包名和锁定的版本，由 Linger 替用户安装 |
| `runtime.install_hint` | 仅用于不在 npm 上的 Agent：可直接复制到终端运行的安装命令。请填命令，不要写成说明文字 |
| `allowed_env` | 每项对应一个输入框，可设置 `label`、`placeholder`、`secret` 和 `required`。填写的值以 `key` 为变量名传给 Agent |
| `docs_url` | **Get a key**（获取密钥）链接。请填服务商自己的密钥页面。不填则不显示 |
| `runtime.login_args` | 用于自带账号登录的 Agent：启动登录的参数，例如 `["login"]`。填写后设置页会显示 **Sign in with browser**（在浏览器中登录） |
| `runtime.login_file` | 仅当用户拒绝授权后登录命令仍返回 0 时填写：登录成功后 Agent 才会写入的文件，路径相对于用户主目录 |
| `subscription_url` | **Subscription**（订阅）链接，指向服务商的套餐页面，可选。它只打开网页，不会登录 |

- Agent 必须支持 `initialize` 和 `session/new`。模型列表来自会话的 `configOptions` 或 `models`。执行有风险的操作前，请发送 `session/request_permission`，并在工具调用中附上完整的命令或参数。
- 如果 Agent 不会用 ACP 认证错误报告未登录，请把密钥标为 `required`，否则用户发出第一条消息后才会发现缺少密钥。不确定时请标为 `required`。
- Agent 发布在 npm 上时，请在 `runtime` 里填写 `npm_package`，并锁定版本，例如 `@example/agent@1.2.3`。导入插件时不会下载任何东西，用户在 Setup 里点 Install 后由 Linger 安装并显示进度，不需要打开终端。这个包自己的安装脚本会运行（例如用来下载主程序），它的依赖包的脚本不会运行。体积大的 Agent 可能要几分钟，用户可以中途取消。
- Agent 支持几种登录方式就声明几种：API 密钥用 `allowed_env`，账号或订阅用 `login_args`。两种都有时，用户完成任意一种即可，密钥仍然填 `required`。只支持密钥时，不要填 `login_args`。
- Linger 运行 `login_args` 时没有终端。命令必须自己打开浏览器、不再要求输入，并在五分钟内结束。旧版 Linger 会忽略这些字段，只要求填写密钥。
- 判断是否需要 `login_file`：启动登录，在浏览器中拒绝授权，然后运行 `echo $?`。如果输出 `0`，就要填写，例如 `.config/example/auth.json`。Linger 只检查文件是否有变化，不会读取内容。
- 只有 Agent 不在 npm 上时才用 `install_hint`。Linger 只显示这条命令，不会执行，每个用户都要自己运行。

## 编写连接器插件

连接器是 [MCP](https://modelcontextprotocol.io/) 服务器。从 [MCP 模板](templates/mcp/) 开始。模板里有一个在线服务（`http`）和一个在用户电脑上运行的服务（`stdio`），删掉不需要的那个；没有服务用到密钥时，把 `allowed_env` 也删掉。在线服务要先确定用户如何登录：

| 服务器情况 | 清单写法 |
| --- | --- |
| 无需登录，或支持浏览器登录 | 不写 `auth_env`。浏览器登录要求服务器的 OAuth 支持动态客户端注册和 PKCE（S256） |
| 需要 API 密钥 | 在 `allowed_env` 中声明密钥，并在连接器的 `auth_env` 中填写它的变量名。Linger 以 `Authorization: Bearer <密钥>` 发送，不支持其他请求头 |

```json
"connectors": [
  { "id": "search", "name": "Project Search", "transport": "http",
    "url": "https://mcp.example.org/mcp", "auth_env": "PROJECT_API_KEY" }
],
"allowed_env": [
  { "key": "PROJECT_API_KEY", "label": "API key", "secret": true, "required": true }
]
```

- `auth_env` 用到的密钥一律标为 `required`。用户保存密钥之前，Linger 不会连接服务器。如果服务器不填密钥也能用，就不要写 `auth_env`。
- 服务器在用户电脑上运行时，把 `transport` 设为 `stdio`，用 `command`、`args` 和 `npm_package` 代替 `url`。和运行时一样，Linger 会替用户安装这个包。`allowed_env` 的值会作为环境变量传给它。

## 编写 CLI 插件

CLI 插件是一个技能，告诉 Agent 该运行哪些命令。从 [CLI 模板](templates/cli/) 开始。`skills/` 下的目录名必须与 `SKILL.md` 中的 `name` 一致。

- Linger 不会安装这个命令，`npm_package` 只用于运行时和 `stdio` 连接器。请像模板那样，在 `SKILL.md` 里写出完整的安装命令，并让 Agent 先征得用户同意再运行。
- 写明如何检查命令是否已安装、是否已登录，以及没有时该怎么告诉用户。
- 如果打开链接就能完成登录，在 `authorization.origins` 中填写登录页的来源，例如 `https://login.example.org`。最多 8 个，必须是 HTTPS，不带路径和端口。按模板的格式发送链接，聊天中才能直接打开。
- 如果登录时需要输入内容或一次性验证码，不要写 `authorization`，让技能提示用户自己在终端运行登录命令。

## 编写频道插件

频道把一个私聊接入用户的 Another Me。从 [频道模板](templates/channel/) 开始，模板已经处理好消息的读写，不需要频道协议中提到的辅助文件和打包脚本。[WhatsApp](plugins/channel/whatsapp/) 是一个完整示例，包含扫码配对、随包依赖和测试。只需实现三个方法：

| 方法 | `params` 示例 | `result` 示例 |
| --- | --- | --- |
| `channel/pair` | `{"channel_id":"private","method":"pair","session":"s1"}` | `{"state":"paired","peer":"user-42","cursor":"100"}` |
| `channel/receive` | 同上，`method` 改为 `receive`，另加 `"peer":"user-42","cursor":"100"` | `{"state":"message","peer":"user-42","external_id":"101","text":"Hello","cursor":"101"}` |
| `channel/send` | 同上，`method` 改为 `send`，另加 `"peer":"user-42","text":"Hi"` | `{"state":"sent"}` |

- `peer`、`external_id` 和 `cursor` 必须是字符串，即使服务商返回的是数字。
- 每次调用要在 18 秒内返回。没有新消息时返回 `{"state":"idle"}`，如果跳过了内容，请带上新的 `cursor`。
- 连接时需要用户填写的内容（例如机器人令牌），请在 `channel/pair` 中用 `input` 组件询问，不要放在 `allowed_env`。下一次调用的 `verify_code` 就是用户填的内容，可参考 [Telegram](plugins/channel/telegram/)。
- 两次调用之间程序可能会停止，状态请保存在 `LINGER_CHANNEL_HOME` 目录。
- `channel/pair` 可能带有 `language`，例如 `en` 或 `zh-CN`。插件自己向服务商发送的文字（例如问候）请使用这个语言。
  旧版 Linger 不会发送它。
- 不能打包 `node_modules`，请把 npm 依赖合并进 `bin/` 下的文件。
- 如果服务商支持退出登录，请同时处理 `channel/disconnect`。用户断开、重新连接或中途放弃配对时，
  Linger 会先调用它，再删除登录。请在服务商那边退出登录，然后返回 `{"state":"stopped"}`。无论结果如何，Linger 都会删除本地登录。
- 插件更新后，新版本会沿用旧版本的 `LINGER_CHANNEL_HOME` 目录。请保证能读取旧版本保存的内容，否则用户需要重新连接。

先用 `chmod +x` 让文件可执行。不启动 Linger，也可以发送一条请求来测试：

```sh
echo '{"jsonrpc":"2.0","id":1,"method":"channel/pair","params":{"channel_id":"private","method":"pair","session":"s1"}}' \
  | LINGER_CHANNEL_HOME="$(mktemp -d)" plugins/channel/<id>/bin/channel.mjs
```

未修改的模板会返回 `{"jsonrpc":"2.0","id":1,"result":{"state":"failed"}}`。

## 添加图标

把产品的原版标志保存为 `icon.svg`，最大 16 KB。遵守品牌方的使用规范，并在插件的 README 中注明文件来源。Linger 不会调整图标颜色，请分别在浅色和深色背景下检查。品牌方没有提供 SVG 时不要放图标，Linger 会显示通用图标。请勿自行重绘标志。

只能使用 `svg`、`title`、`desc`、`g`、`path`、`rect`、`circle`、`ellipse`、`line`、`polyline`、`polygon`、`defs`、`linearGradient`、`radialGradient`、`stop`、`clipPath`、`mask`、`symbol` 和 `use`。不支持脚本、`<style>`、滤镜、内嵌图片、外部链接和 `<?xml ?>` 文件头。如果原图只用 `<style>` 设置颜色，可以改写成 `fill` 等属性，图形保持不变。图标不符合要求时，Linger 会直接忽略且不报错。构建后请确认 `dist/` 中有 `<id>-<version>.svg`。

## 在 Linger 中试用

运行 `python3 scripts/catalog.py`，然后在 Linger 桌面端的 **设置 → 插件** 中导入 `dist/<id>-<version>.zip`。提交 PR 前请确认：

1. 名称、图标和简介正确。
2. 缺少命令或密钥时，设置页面能说明该怎么做。
3. 启用后，Agent 能用它完成一次真实请求。
4. 停用后不再运行，卸载后完全移除。

## 撤回问题版本

移除有问题的插件或在同一次改动中更新到更高的修复版本。在 `marketplace.json` 的 `withdrawn` 数组里追加记录，为仍在使用旧版本的用户保留之前的记录。

```json
{"id": "example", "versions": ["1.0.0"], "reason": "文件选择错误"}
```

同一插件的同一版本只能撤回一次，且不能仍在当前目录上架。PR 校验和发布时都会与最近一次正式发布的目录核对。可以修改原因、调整版本分组或发布更高版本，但必须保留所有已撤回的插件和版本组合。读取上次发布的目录失败时，校验会停止。撤回只在目录里记录警告，保留已有安装和历史发布包。

## 审查与发布

在 PR 中说明插件名称、版本、依赖、所需权限、哪些数据会离开电脑，以及如何验证启用、调用和卸载。修改宿主固定版本时说明理由，重新验证五类模板。官方仓库要求至少 1 人审批、解决所有讨论且 `validate-marketplace` 检查通过。审查时请特别关注可执行文件和工作流变化。

PR 工作流只有读取权限。只有默认分支能发布。工作流使用当前所在仓库，Fork 后无需改发布地址。发布任务需要仓库内容写入权限，无需个人令牌。

目录格式为 `schema_version: 1`，发布标签为 `catalog-<提交 SHA>`。Desktop 导入 ZIP 后，Computer 通过插件发现流程返回 ID、名称、版本、简介、依赖、系统、文档和能力。能力包括 `channel`、`runtime`、`connector`、`skill`。MCP 对应 `connector`，CLI 技能对应 `skill`。`runs_local_code` 根据本地命令、技能脚本和 CLI 授权声明推导，审查时仍需阅读技能说明。发布脚本补充 `asset`、字节数 `size`、`sha256` 和可选的 `icon`、`icon_sha256`。请通过来源仓库识别发布者。

如果与最新发布相比只有提交标签变化，工作流会跳过发布。正式发布前会再次核对默认分支的最新提交。建议 Fork 后开启 **Immutable releases**，保护之后发布的标签和文件。官方仓库已开启此设置。

工作流先上传到草稿，再核对完整的文件列表和每个文件的摘要，核对成功才公开。如果发布中断，先检查 Actions 日志和草稿，再为当前默认分支重新运行。相同提交可以补传草稿中的文件。已经公开的版本保持不变。如需修复已发布的插件，请提升插件版本并提交新的改动。
