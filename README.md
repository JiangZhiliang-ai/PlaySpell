![PlaySpell 游诀](assets/hero.png)

# PlaySpell 游诀

中文 · [English](README.en.md)

把想玩的游戏说给游诀听，它会在你的 Mac 上做出一个能玩的版本。玩过一局，觉得哪里不对，回到对话框接着说就行。

> 这座断桥我跳了三次都没过去。桥就这样留着，让我在空中冲刺一次吧。

**[下载 Mac 版（M 系列芯片）](https://github.com/JiangZhiliang-ai/PlaySpell/releases/download/v0.1.0/PlaySpell-0.1.0-arm64.dmg)**　[安装方法](#安装) · [看 8 款游戏](#游戏作品展示) · [所有版本](https://github.com/JiangZhiliang-ai/PlaySpell/releases)

![逐光之跃的空中冲刺、地下封锁的走廊交火和最后防线的基地防守](assets/demo.gif)

[看 53 秒中文演示](https://raw.githubusercontent.com/JiangZhiliang-ai/PlaySpell/main/assets/demo.mp4)　先看《逐光之跃》怎么做，再看玩家冲过断桥，集齐五枚星晶通关。

## 安装

在 Mac 左上角点苹果菜单，选「关于本机」。如果芯片是 M1、M2、M3、M4 等 M 系列，就用下面的安装包。2020 年底以后买的大多数 Mac 都是这一类。

1. **[下载 Mac 版 PlaySpell](https://github.com/JiangZhiliang-ai/PlaySpell/releases/download/v0.1.0/PlaySpell-0.1.0-arm64.dmg)**。
2. 打开下载的文件，把 PlaySpell 拖进「应用程序」。
3. 首次打开：在 Finder 中右键 PlaySpell → 打开 → 再点打开

用 Intel Mac 可以试试[从源码运行](#从源码运行)。目前还没有 Windows 或 Linux 安装包。

上面的安装包是 v0.1.0。要使用「分享试玩」「保存到」「类型」和「模型服务」，请[从当前源码运行](#从源码运行)。

## 游戏作品展示

下面这 8 款游戏都是用游诀做的。点图放大，也可以[看看每款游戏怎么操作](docs/GALLERY.md)。

| 实机画面 | 更多场景 |
| --- | --- |
| ![逐光之跃 · 浮岛起点](assets/games/sky-start.webp)<br>逐光之跃 · 浮岛起点 | ![地下封锁 · 走廊交火](assets/games/lockdown.webp)<br>地下封锁 · 走廊交火 |
| ![雨后邮差 · 按门牌送信](assets/games/courier.webp)<br>雨后邮差 · 按门牌送信 | ![星轨闪击 · 三轨竞速](assets/games/rush-start.webp)<br>星轨闪击 · 三轨竞速 |
| ![最后防线 · 基地守卫](assets/games/outpost-start.webp)<br>最后防线 · 基地守卫 | ![松鼠登顶记 · 移动树枝](assets/games/canopy.webp)<br>松鼠登顶记 · 移动树枝 |
| ![暮潮拾光 · 涨潮前拾贝](assets/games/tide.webp)<br>暮潮拾光 · 涨潮前拾贝 | ![陨星突围 · 穿过陨石带](assets/games/orbit.webp)<br>陨星突围 · 穿过陨石带 |
| ![地下封锁 · 行动开始](assets/games/lockdown-start.webp)<br>地下封锁 · 行动开始 | ![逐光之跃 · 最后一跳](assets/games/sky-gate.webp)<br>逐光之跃 · 最后一跳 |
| ![星轨闪击 · 换道捡星晶](assets/games/rush.webp)<br>星轨闪击 · 换道捡星晶 | ![最后防线 · 切换霰弹枪](assets/games/outpost.webp)<br>最后防线 · 切换霰弹枪 |

## 做第一款游戏

先到「设置 → 账户与运行环境」点「登录」。在浏览器里登录 ChatGPT，回到游诀点「刷新」。

默认用 Codex 写游戏。走这条路需要能用 Codex 的账户和画图功能，也可以[接入自己的图像服务](docs/QUICKSTART.md#登录并检查画图功能)。从当前源码运行时，还可以[试用自己的模型服务](docs/USER-GUIDE.md#用自己的模型服务)。

回到首页，把这句话贴进输入框，点「开始做游戏」。

> 做个夕阳下的横版冒险游戏。长按空格跳得更高，按 Shift 在空中冲刺一次。收齐五枚星晶就能打开星门。

游戏出来后，先点一下画面，再按键。要是总错过冲刺时机，试着告诉游诀「到了该冲刺的地方，在桥边亮一盏灯」。

游戏保存在你的 Mac 上。制作和修改时，你选用的服务会收到你的要求和用得到的项目内容，用量计入相应账户。

## 功能一览

| 想做什么 | 在哪里点 |
| --- | --- |
| 把手绘地图做成关卡 | 把草图拖进首页，点「口述」讲讲怎么过关。 |
| 先玩一局试试手感 | 在首页勾选「快速出样」，游诀会直接按方案开做。 |
| 选游戏存在哪儿 | 点首页的「保存到」选空文件夹。作品库里点路径就能在访达打开。 |
| 选网页游戏或 Godot | 点首页的「类型」。选「自动」时，轻量游戏直接开做，较复杂的游戏会优先用 Godot。 |
| 接自己的模型服务 | 打开「设置 → 模型服务」。可用内置 Codex，也可配置国内模型或自定义服务。外部模型接入是实验性功能，真实服务未实测。 |
| 换掉不顺手的按键 | 设计卡出现时点「微调方案」，改好操作再开始。 |
| 看游戏做到哪儿了 | 工作台左边会显示当前步骤。输入框旁边能选哪些操作需要你同意。 |
| 检查按键有没有反应 | 打开「可玩性体检」，看游诀试了哪个动作、画面有没有变化。 |
| 继续改昨天的游戏 | 在「我的作品库」里点封面，接着上次的对话说。 |
| 发给朋友试玩 | 在作品库点「分享试玩」，游诀会自动发布并复制公开链接。朋友用浏览器打开就能玩，链接默认有效 24 小时。 |

[查看全部功能](docs/FEATURES.md) · [换个点子，试试这 9 句话](docs/EXAMPLES.md)

## 工作台长什么样

| 创作首页 | 制作进度 |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/home-dark.png"><img src="assets/screens/home.png" alt="创作首页"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/building-dark.png"><img src="assets/screens/building.png" alt="制作横版游戏"></picture> |

| 作品库 | 试玩 | 设置 |
| --- | --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/library-dark.png"><img src="assets/screens/library.png" alt="我的作品库"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/play-dark.png"><img src="assets/screens/play.png" alt="试玩逐光之跃"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/settings-dark.png"><img src="assets/screens/settings.png" alt="创作偏好"></picture> |

## 一图看懂流程

![从写下点子到看方案、做出第一版、试玩和继续修改](assets/architecture.png)

做网页小游戏可以直接开始。要用 Godot 做立体关卡，再[安装这个游戏引擎和配套文件](docs/FAQ.md#godot-找不到配套文件)。

## 从源码运行

用 Intel Mac 的朋友可以试试这个办法，让电脑直接运行项目里的程序。

1. 安装 [Node.js](https://nodejs.org/en/download) 22.12 或更高版本。它负责运行程序，随附的 npm 负责下载需要的工具，请用 npm 10 或更高版本。
2. [下载项目文件](https://github.com/JiangZhiliang-ai/PlaySpell/archive/refs/heads/main.zip)，解压后打开文件夹。
3. 双击文件夹里的 `启动PlaySpell.command`。第一次会先下载需要的工具，等游诀窗口打开再登录。

习惯用终端的话，进入放着 `package.json` 的文件夹，运行下面两行就行。

```sh
npm ci
npm start
```

## 文档导航

[快速开始](docs/QUICKSTART.md) · [使用指南](docs/USER-GUIDE.md) · [常见问题](docs/FAQ.md) · [游戏怎么做、怎么测](docs/HOW-IT-WORKS.md) · [接下来想做什么](docs/ROADMAP.md) · [版本记录](docs/CHANGELOG.md) · [参与开发](docs/CONTRIBUTING.md)

## 技术栈与致谢

感谢这些开源项目的作者。游诀的桌面窗口用 Electron 打开，界面用 React 和 Lucide 制作。写游戏用到了 Codex CLI，处理 3D 素材用到了 Three.js 和 three-stdlib。开发、测试和打包还用到了 TypeScript、Vite、Vitest 和 electron-builder。

[依赖清单](package.json) · [MIT 许可证](LICENSE)
