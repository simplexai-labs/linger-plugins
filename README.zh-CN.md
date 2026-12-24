<p align="center"><a href="https://github.com/simplexai-labs/linger"><img src="https://raw.githubusercontent.com/simplexai-labs/linger/main/assets/logo-horizontal.svg" alt="Linger" width="320"></a></p>

<h1 align="center">Linger 插件市场</h1>

<p align="center"><b>写好插件，通过自己的 GitHub 仓库发布。</b></p>
<p align="center">Agent 运行时 &nbsp;·&nbsp; 连接器 &nbsp;·&nbsp; 技能 &nbsp;·&nbsp; 消息频道</p>
<p align="center"><a href="README.md">English</a> &nbsp;·&nbsp; <b>简体中文</b></p>
<p align="center"><a href="#发布第一个插件">快速开始</a> &nbsp;·&nbsp; <a href="templates/">开发模板</a> &nbsp;·&nbsp; <a href="CONTRIBUTING.zh-CN.md">参与贡献</a> &nbsp;·&nbsp; <a href="LICENSE">Apache 2.0</a></p>

一个 GitHub 仓库就能维护一个插件市场。Fork 这份仓库后，GitHub Actions 会使用仓库自带的令牌，自动生成目录和可安装的 ZIP 包。

**当前处于预览阶段。** 初始目录为空，只有 [`plugins/`](plugins/) 下的插件会发布。请使用已包含 [插件导入功能](https://github.com/simplexai-labs/linger/pull/1937) 的 Linger 桌面端。目前可以从 GitHub 下载 ZIP，在电脑上手动导入。

## 发布第一个插件

用会议纪要技能试一遍完整流程。它能从零散笔记中整理决策和待办，无需第三方账号。

1. **Fork** 本仓库，在自己的仓库中打开 **Actions** 并启用工作流。公开仓库的 Fork 也是公开的，请勿提交内部代码或凭据。
2. 在自己的仓库中编辑 [marketplace.json](marketplace.json)，给市场取个名字。把技能模板复制到以插件 ID 命名的目录。

   ```sh
   cp -R templates/skill plugins/meeting-notes
   git add marketplace.json plugins/meeting-notes
   git commit -m "feat: publish the meeting notes skill"
   git push
   ```

3. 代码进入默认分支后，**Actions → Plugin marketplace** 会自动校验并发布。也可以选中默认分支，点击 **Run workflow** 手动触发。
4. 打开自己仓库的 **Releases → Latest**，下载 `meeting-notes-1.0.0.zip`。进入桌面端的 **设置 → 插件 → 导入插件**，选择 ZIP，然后在这台电脑上启用技能。
5. 在使用这台电脑的对话中试一句「用 meeting-notes 整理会议纪要。我们决定周五发布，周二由小林发公告。」

## 选择开发模板

| 想做什么 | 从这里开始 | 需要改什么 |
| --- | --- | --- |
| 接入编程 Agent | [运行时](templates/runtime/) | 指向已安装的 ACP 程序，声明必要的配置项 |
| 连接工具服务 | [MCP](templates/mcp/) | 将示例 HTTPS 地址换成实际的 MCP 服务地址 |
| 让 Agent 使用命令行工具 | [CLI + 技能](templates/cli/) | 写清命令用法，声明服务商的登录来源 |
| 教 Agent 一套工作方法 | [技能](templates/skill/) | 编辑 SKILL.md 中的操作说明 |
| 绑定外部私聊 | [频道](templates/channel/) | 在随包提供的程序中实现配对、收消息和发消息 |

模板用于展示插件的文件结构。只有会议纪要技能开箱即用。频道模板在接入实际服务前会拒绝配对和发送。一个插件也可以组合多种能力。

## 获取发布包

每次发布会生成一个 `catalog.json` 和每个插件对应的 ZIP。把下面的 `OWNER/REPO` 换成实际的市场仓库。

```text
https://github.com/OWNER/REPO/releases/latest/download/catalog.json
https://github.com/OWNER/REPO/releases/download/<release>/<asset>
```

下载时使用同一份目录中的 **release** 标签和插件 **asset** 文件名。用 **sha256** 核对下载内容。摘要一致只能说明文件与目录相符。插件中的本地程序可以使用当前电脑用户的权限，启用前请确认你信任发布者。

本地构建、版本规则和发布恢复请看[贡献指南](CONTRIBUTING.zh-CN.md)。本仓库采用 [Apache 2.0](LICENSE) 许可证。
