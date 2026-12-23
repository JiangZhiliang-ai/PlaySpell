![PlaySpell 游诀横幅，一句话做出可玩的小游戏](assets/hero.png)

# PlaySpell 游诀

**说一句游戏点子，在桌面上做成可试玩、可继续改的小游戏。**

[![MIT 许可证](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![macOS](https://img.shields.io/badge/平台-macOS-24292f.svg)
![Node.js 22.12 或更新版本](https://img.shields.io/badge/Node.js-22.12%2B-43853d.svg)

中文 · [English](README.en.md) · [下载 Mac 版](https://github.com/JiangZhiliang-ai/PlaySpell/releases/tag/v0.1.0) · [快速开始](#快速开始) · [9 个示例](docs/EXAMPLES.md) · [文档导航](#文档导航)

![从输入游戏点子到启动制作，再到打开游戏试玩](assets/demo.gif)

[看 70 秒中文旁白演示](https://raw.githubusercontent.com/JiangZhiliang-ai/PlaySpell/main/assets/demo.mp4) · 回放《山泉小径》的制作进度，再看玩家怎样转动水渠、让清泉流进花园。

## 你可以做什么

| 想做什么 | 在哪里 | 可以怎么做 |
| --- | --- | --- |
| 把点子做出来 | 创作首页 | 打字、口述或附上参考图，勾选「快速出样」先试核心玩法。 |
| 调整玩法 | 设计卡 | 改操作、过关条件，或决定第二局有什么变化。 |
| 跟进制作 | 工作台 | 看当前步骤，选择权限模式，首版就绪就能抢先试玩。 |
| 找到问题 | 可玩性体检 | 查看操作、布局和重开结果，在报告中检查可测的声音表现。 |
| 继续改版 | 我的作品库 | 按图标找到游戏，打开项目，直接说出想改的一处细节。 |

[查看完整功能一览](docs/FEATURES.md) · [从拼图到 3D 探索，选一句直接试](docs/EXAMPLES.md)

## 界面一览

| 首页 | 制作中 |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/home-dark.png"><img src="assets/screens/home.png" alt="创作首页与游戏点子输入框"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/building-dark.png"><img src="assets/screens/building.png" alt="制作阶段与当前进度"></picture> |

| 作品库 | 试玩 | 设置 |
| --- | --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/library-dark.png"><img src="assets/screens/library.png" alt="按状态浏览游戏的作品库"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/play-dark.png"><img src="assets/screens/play.png" alt="工作台内的游戏预览"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/settings-dark.png"><img src="assets/screens/settings.png" alt="创作与权限偏好设置"></picture> |

## 快速开始

### 安装

在 Apple 芯片 Mac 上[下载 v0.1.0 安装包](https://github.com/JiangZhiliang-ai/PlaySpell/releases/download/v0.1.0/PlaySpell-0.1.0-arm64.dmg)，打开 DMG，将 PlaySpell 拖到「应用程序」。安装后可跳过源码步骤。此版本暂未提供 Intel Mac、Windows 或 Linux 安装包。

首次打开：在 Finder 中右键 PlaySpell → 打开 → 再点打开

### 从源码启动

在 macOS 上安装 **Node.js 22.12+** 和 **npm 10+**。从仓库下载并解压源码，在 Finder 中双击 [启动PlaySpell.command](启动PlaySpell.command)，或在源码根目录运行以下命令。

```sh
npm ci
npm start
```

### 创建第一个游戏

1. 打开「设置 → 账户与运行环境」，点「登录」，在浏览器完成 ChatGPT 授权，回到应用刷新状态。Codex 由应用查找并运行，首次生成还需要可用的图像生成能力。
2. 回到首页，粘贴下面的示例并点「开始做游戏」。首版出现后点击游戏画面，再用方向键操作。

   > 做一个雨夜送信游戏。用方向键移动，避开积水，在倒计时结束前把三封信投进不同颜色的邮箱，按 R 重开。

联网生成会使用所选服务的账户额度。Web 路线可以直接开始，Godot 路线要准备 Godot 4 和版本匹配的 Web 导出模板。安装、登录与环境排查见[快速开始手册](docs/QUICKSTART.md)。

## 怎么用

- **口述或加参考。** 点麦克风，检查识别后的文字再提交。点「参考图/素材」选择文件，也可拖入参考或用 ⌘V 粘贴截图。
- **选权限模式。** 「每次询问」逐项处理审批，「始终自动允许」自动处理符合条件的请求。制作中还可选「本轮都允许」，仅对当前一轮生效。[权限模式说明](docs/USER-GUIDE.md#权限模式)
- **快速出样。** 从首页开始前打开「快速出样」。应用自动采用设计方案、精简生图步骤，将试玩证据交给审查。需要更细地调整设计卡时，使用标准制作。
- **改已有作品。** 在作品库打开游戏，在工作台输入修改要求，例如「把倒计时延长到 90 秒，投错邮箱时给一个提示」。

## 一图看懂流程

![制作流程，从规划、实现、评审、宿主试玩到按问题修复](assets/architecture.png)

PlaySpell 先拟定玩法，交给 Codex 在作品目录内实现，再进行独立评审。桌面应用加载实际构建，运行可玩性体检。发现问题时，制作流程会尝试修复并复检，直到达到交付条件或用完修复次数。详见[架构与质量检查](docs/HOW-IT-WORKS.md)。

## 常见问题

- **「开始做游戏」为什么点不了？** 确认输入框有内容、Codex 已就绪、ChatGPT 已登录，并检查「图像与声音服务」。
- **游戏保存在哪里？** 作品默认留在本机的 `~/PlaySpell Games/`，生成时会向所选服务发送相关上下文。可从工作台打开，备份时连同隐藏的 `.playspell/` 一起复制。
- **可以离线做游戏吗？** 制作需要联网调用服务。已有的本地构建能否离线试玩，取决于该游戏的资源和运行依赖。

[更多常见问题](docs/FAQ.md)

## 文档导航

| 从这里开始 | 深入了解 |
| --- | --- |
| [安装与登录](docs/QUICKSTART.md) | [功能一览](docs/FEATURES.md) |
| [9 个示例与提示词写法](docs/EXAMPLES.md) | [使用指南](docs/USER-GUIDE.md) |
| [常见问题与排查](docs/FAQ.md) | [工作原理与质量检查](docs/HOW-IT-WORKS.md) |

[路线图](docs/ROADMAP.md) · [版本记录](docs/CHANGELOG.md) · [贡献指南](docs/CONTRIBUTING.md)

## 技术栈与致谢

感谢这些开源项目。PlaySpell 用 Electron 运行桌面应用，用 React 和 Lucide 构建界面，通过 Codex CLI 执行制作任务。Three.js 和 three-stdlib 用于生成 3D 素材。开发、构建、测试和打包使用 TypeScript、Vite、Vitest 和 electron-builder。[查看依赖清单](package.json)

PlaySpell 采用 [MIT 许可证](LICENSE)。
