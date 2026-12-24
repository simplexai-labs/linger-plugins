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
- 仅打包 `manifest.json`、可选的 `icon.svg`、`bin/` 和 `skills/`。开发文档和测试放在这两个目录之外。严禁打包凭据和个人数据，不接受符号链接。ZIP 最大 16 MiB，最多 64 项，单文件最大 8 MiB。打包时固定时间戳并使用无压缩存储，确保相同内容得到相同摘要。
- 环境变量、npm 依赖、HTTP 和 stdio 连接器请看 [Computer 插件协议](https://github.com/simplexai-labs/linger/blob/fa48c796b13234062bc283fc289addee113769e8/apps/computer/local-daemon/README.md#local-plugins)。CLI 通过技能提供操作步骤，登录由 CLI 负责。配对和消息收发请看[频道协议](https://github.com/simplexai-labs/linger/blob/fa48c796b13234062bc283fc289addee113769e8/examples/plugins/README.md)。插件不能自行声明可信。

## 审查与发布

在 PR 中说明插件名称、版本、依赖、所需权限、哪些数据会离开电脑，以及如何验证启用、调用和卸载。修改宿主固定版本时说明理由，重新验证五类模板。官方仓库要求至少 1 人审批、解决所有讨论且 `validate-marketplace` 检查通过。审查时请特别关注可执行文件和工作流变化。

PR 工作流只有读取权限。只有默认分支能发布。工作流使用当前所在仓库，Fork 后无需改发布地址。发布任务需要仓库内容写入权限，无需个人令牌。

目录格式为 `schema_version: 1`，发布标签为 `catalog-<提交 SHA>`。每条记录包含插件 ID、名称、版本、简介、能力、ZIP 文件名和 SHA-256。能力从插件包推导。CLI 技能标记为 `skill`。请通过实际来源仓库识别发布者，市场名称不能证明身份。

工作流先上传到草稿，再核对完整的文件列表和每个文件的摘要，核对成功才公开。如果发布中断，先检查 Actions 日志和草稿，再为当前默认分支重新运行。相同提交可以补传草稿中的文件。已经公开的版本保持不变。如需修复已发布的插件，请提升插件版本并提交新的改动。
