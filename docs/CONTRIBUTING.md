# 一起改进游诀

## 提交问题

打开 [Issues](https://github.com/JiangZhiliang-ai/PlaySpell/issues/new/choose)，选「报告问题」。最有用的是告诉我怎样把问题再遇到一次。

比如「我做了一个送信游戏，送完第三封信按 R，角色回来了，计数还在 3/3」。如果能附上开头那句玩法、出错的步骤，以及当时用的是网页游戏还是 Godot，就更容易找原因。

截图或体检报告贴相关部分就够了。发之前去掉账号、密钥、私人作品内容和带个人名字的文件路径。

想提新功能，选「功能建议」，说说你在做什么、哪一步不方便，以及希望怎么操作。

## 在本机改代码

准备好 Node.js 22.12 或更新版本和 npm 10 或更新版本。打开项目文件夹，在终端运行下面两行。第一行安装依赖，第二行启动开发窗口。

```sh
npm ci
npm run dev
```

在 Mac 上，启动脚本、`npm start` 和 `npm run dev` 会用项目里的 `.cache/PlaySpell.app`。第一次运行时会创建它，Electron 版本或图标变化后会重建。Electron 是游诀用来打开桌面窗口的工具。

| 想改什么 | 从哪里找 |
| --- | --- |
| 作品保存、制作和自动试玩 | `src/main/` |
| 画面和交互 | `src/renderer/` |
| 界面和后台共用的数据格式 | `src/shared/` |

## 发起修改前

先跑 `npm run verify`，它会检查类型、运行测试，再构建应用。根据改动选用下面的命令。

| 命令 | 用途 |
| --- | --- |
| `npm run smoke:ui` | 用独立的临时数据打开主要界面，明暗截图保存在 `.playspell-smoke/ui/`。 |
| `npm run smoke:playtest` | 用测试游戏检查自动试玩。 |
| `npm run package:mac` | 把 Mac 安装文件放到 `release/`。 |

在 GitHub 发起 Pull Request，也就是把改动提交给项目维护者时，请写清改了什么、怎样复现、跑过哪些测试。涉及在线服务，说明哪些用过真实账户，哪些用的示例数据。界面变了就附张图，操作变了也请更新中英文首页和相关指南。

[游戏怎么做、怎么测](HOW-IT-WORKS.md) · [MIT 许可证](../LICENSE)
