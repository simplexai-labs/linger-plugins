# 参与 Linger 插件市场

[English](CONTRIBUTING.md) · [简体中文](CONTRIBUTING.zh-CN.md) · [快速开始](README.zh-CN.md)

选一个[模板](templates/)，把每个插件单独放在 `plugins/<id>/`，发布后保持 ID 稳定。向官方市场贡献插件请提交 PR。自己的 Fork 可以独立发布。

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
- 仅打包 `manifest.json`、可选的 `icon.svg`、`bin/` 和 `skills/`。插件根目录只允许额外添加 `docs/` 和 `tests/` 两个目录。构建时忽略普通的 `.DS_Store` 文件，遇到其他目录或符号链接会报错。严禁打包凭据和个人数据。ZIP 最大 16 MiB，最多 64 项，单文件最大 8 MiB。打包时固定时间戳并使用无压缩存储，确保相同内容得到相同摘要。
- 环境变量、npm 依赖、HTTP 和 stdio 连接器请看 [Computer 插件协议](https://github.com/simplexai-labs/linger/blob/ea9a5e8e3cccbb0ff6467567b50d38163574e436/apps/computer/local-daemon/README.md#local-plugins)。CLI 通过技能提供操作步骤，登录由 CLI 负责。配对和消息收发请看[频道协议](https://github.com/simplexai-labs/linger/blob/ea9a5e8e3cccbb0ff6467567b50d38163574e436/examples/plugins/README.md)。插件不能自行声明可信。

## 声明安装条件

发布时，`manifest_version` 填整数 `1`，表示 Linger 插件协议版本。`plugin_version` 表示插件自身版本。版本号不得低于该 ID 历史发布的最高版本，下架后重新发布也适用。沿用版本号时，ZIP 内容必须逐字节一致。

- 用 `platforms` 列出测过的系统，可选 `macos`、`linux`、`windows`。省略或留空表示未声明。
- 运行时和 stdio 连接器只填命令名，不能发布本机路径。市场只将 ZIP 内 `bin/` 下的文件视为随包命令。仅支持 Windows 的包可以省略命令名的 `.exe` 或 `.cmd` 后缀，其他包必须与文件名完全匹配。
- 用 `requirements` 声明额外需要的命令，最多 16 个且不能重复。例如 Node.js 脚本填 `["node"]`。宿主会自动补充未随包提供的运行时和 stdio 命令。CLI 技能仍需单独安装 CLI 并登录。
- 运行时或 stdio 连接器使用 `npm_package` 时必须锁定版本，例如 `@example/tool@1.2.3`。宿主会在 `npm_packages` 列出未随包提供的依赖。安装时可能需要 Node.js 及 pnpm 或 npm。ZIP 摘要不覆盖额外下载的依赖，请单独测试安装过程。
- 用 `docs_url` 提供公开文档地址。宿主校验可选的 `icon.svg` 或内联 `icon_svg`，发布时将图标作为独立文件上传。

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
