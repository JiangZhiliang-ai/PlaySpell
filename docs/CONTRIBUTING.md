# 一起改进游诀

## 提交问题

打开 [Issues](https://github.com/JiangZhiliang-ai/PlaySpell/issues/new/choose)，选「报告问题」。想象一下我正坐在你的电脑前，要做哪几步才能看到同一个问题？

> 我做了一个送信游戏。送完第三封信，按 R 重开。角色回到了起点，左上角还写着 3/3。我希望它也回到 0/3。

如果方便，请附上最初那句玩法，说明你用的是网页游戏还是 Godot。截图和体检报告只要贴出错的部分就够了。发之前记得遮住账号、密钥、私人作品和文件路径里的姓名。

想提新功能，选「功能建议」。说说现在要怎么做，哪一步最费劲，你希望怎么改。

## 在本机改代码

准备好 Node.js 22.12 和 npm 10，更新的版本也可以。在项目文件夹里打开终端，先装好依赖，再启动开发窗口。

```sh
npm ci
npm run dev
```

在 Mac 上，这个窗口由 Electron 打开。不管你是双击启动脚本，还是运行 `npm start` 或 `npm run dev`，第一次启动都会在项目里创建 `.cache/PlaySpell.app`。换了 Electron 版本或应用图标后，程序会重新生成它。

| 想改什么 | 从哪里找 |
| --- | --- |
| 作品保存、制作和自动试玩 | `src/main/` |
| 画面和交互 | `src/renderer/` |
| 界面和后台共用的数据格式 | `src/shared/` |

## 把改动发到 GitHub

先运行 `npm run verify`，确认类型检查、测试和构建都能通过。下面几条按需选用。

| 命令 | 用途 |
| --- | --- |
| `npm run smoke:ui` | 用独立的临时数据打开主要界面，明暗截图保存在 `.playspell-smoke/ui/`。 |
| `npm run smoke:playtest` | 用测试游戏检查自动试玩。 |
| `npm run package:mac` | 把 Mac 安装文件放到 `release/`。 |

准备好后，在 GitHub 开一个 Pull Request，请维护者看看你的改动。写清楚原来的问题怎么出现、你改了哪里、怎么测试的。用到了在线服务的话，说明哪些步骤用了真实账户，哪些用了示例数据。

改了界面，请附一张截图。改了操作步骤，记得同步更新中英文首页和相关指南。

[游戏怎么做、怎么测](HOW-IT-WORKS.md) · [MIT 许可证](../LICENSE)
