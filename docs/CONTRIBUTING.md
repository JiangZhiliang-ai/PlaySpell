# 贡献指南

## 提交问题

遇到错误时，在 GitHub 的 **Issues → New issue** 选择「报告问题」。遇到可复现的游戏生成问题时，请附最小可公开提示词、制作阶段、Web 或 Godot 路线及复现步骤。预览或体检异常可附相关截图和报告节选。提交前移除令牌、账号、私人项目内容和本机用户路径。

想建议一项能力时，选择「功能建议」，说明谁在什么场景遇到了什么问题，以及你希望怎样判断它已经改善。

## 开发与验证

在 macOS 上准备 Node.js 22.12+ 和 npm 10+，然后在仓库根目录运行。

```sh
npm ci
npm run dev
```

双击启动脚本、运行 `npm start` 或 `npm run dev` 时，macOS 会使用项目内的 `.cache/PlaySpell.app`。首次启动会创建并在本机签名，Electron 版本或图标更新后会自动重建。发布版 DMG 由打包命令单独生成。

| 命令 | 用途 |
| --- | --- |
| `npm run verify` | 检查 TypeScript、运行单元测试并构建桌面程序。 |
| `npm run smoke:ui` | 在隔离数据目录中检查主要界面与明暗主题，截图输出到 `.playspell-smoke/ui/`。 |
| `npm run smoke:playtest` | 使用测试游戏验证宿主的可玩性体检。 |
| `npm run package:mac` | 构建本地 macOS DMG 到 `release/`。 |

`src/main/` 用于主进程、运行时和宿主检查，`src/renderer/` 用于界面，`src/shared/` 用于跨进程类型及共享数据。改动会改变用户操作时，同步更新中英 README 与相关指南。

发起 PR 时，写清影响、复现方式和实际跑过的验证。界面改动可以附截图。应用路径涉及在线服务时，注明哪个路径需要真实账户、哪个验证使用本地测试数据。

[架构说明](HOW-IT-WORKS.md) · [MIT 许可证](../LICENSE)
