![PlaySpell 游诀](assets/hero.png)

# PlaySpell 游诀

中文 · [English](README.en.md) · **[下载 Mac 版](https://github.com/JiangZhiliang-ai/PlaySpell/releases/latest)** · [怎么安装](#安装) · [游戏作品展示](#游戏作品展示)

想玩一款自己设计的小游戏？把玩法告诉游诀，等第一版做好就能在 Mac 上玩。跳不过断桥？回到对话框说一句「让我在空中也能冲刺一次」。

![逐光之跃的空中冲刺、地下封锁的走廊交火和最后防线的基地防守](assets/demo.gif)

[看 53 秒中文演示](https://raw.githubusercontent.com/JiangZhiliang-ai/PlaySpell/main/assets/demo.mp4) · 先回放制作步骤，接着看《逐光之跃》怎样收齐五枚星晶、点亮星门。

## 游戏作品展示

下面是用游诀做的 8 款游戏。点图可以放大，[点这里看每款怎么玩](docs/GALLERY.md)。

| 实机画面 | 更多场景 |
| --- | --- |
| ![逐光之跃 · 浮岛起点](assets/games/sky-start.webp)<br>逐光之跃 · 浮岛起点 | ![地下封锁 · 走廊交火](assets/games/lockdown.webp)<br>地下封锁 · 走廊交火 |
| ![雨后邮差 · 按门牌送信](assets/games/courier.webp)<br>雨后邮差 · 按门牌送信 | ![星轨闪击 · 三轨竞速](assets/games/rush-start.webp)<br>星轨闪击 · 三轨竞速 |
| ![最后防线 · 基地守卫](assets/games/outpost-start.webp)<br>最后防线 · 基地守卫 | ![松鼠登顶记 · 移动树枝](assets/games/canopy.webp)<br>松鼠登顶记 · 移动树枝 |
| ![暮潮拾光 · 涨潮前拾贝](assets/games/tide.webp)<br>暮潮拾光 · 涨潮前拾贝 | ![陨星突围 · 穿过陨石带](assets/games/orbit.webp)<br>陨星突围 · 穿过陨石带 |
| ![地下封锁 · 行动开始](assets/games/lockdown-start.webp)<br>地下封锁 · 行动开始 | ![逐光之跃 · 最后一跳](assets/games/sky-gate.webp)<br>逐光之跃 · 最后一跳 |
| ![星轨闪击 · 换道捡星晶](assets/games/rush.webp)<br>星轨闪击 · 换道捡星晶 | ![最后防线 · 切换霰弹枪](assets/games/outpost.webp)<br>最后防线 · 切换霰弹枪 |

## 安装

1. **[去 Releases 下载 PlaySpell](https://github.com/JiangZhiliang-ai/PlaySpell/releases/latest)**。在页面下方的「Assets」里选以 PlaySpell 开头、结尾不是 `.sha256` 的文件。它适用于 M1、M2、M3、M4 等 M 系列芯片的 Mac，也就是 2020 年底以后买的大多数 Mac。拿不准就点屏幕左上角的苹果菜单，选「关于本机」看芯片。
2. **安装**　打开下载的文件，把 PlaySpell 拖进「应用程序」。
3. 首次打开：在 Finder 中右键 PlaySpell → 打开 → 再点打开

如果「关于本机」里写的是 Intel，请试试[从源码运行](#从源码运行)。这个版本还没有 Windows 和 Linux 安装包。

## 做第一款游戏

打开「设置 → 账户与运行环境」，点「登录」。在浏览器里登录 ChatGPT，再回来点「刷新」。游诀用 Codex 写游戏，画图可以用 Codex 自带的功能，也可以[接入自己的图像服务](docs/QUICKSTART.md#登录并检查画图功能)。

把这句话贴到首页，点「开始做游戏」。

> 做个夕阳下的横版冒险游戏，长按空格跳得更高，按 Shift 在空中冲刺一次，收齐五枚星晶就能打开星门。

看到游戏后，先点一下画面，再按键。要是总错过冲刺时机，试着说「保留断桥的宽度，到了该冲刺的位置就提醒我」。

作品保存在你的 Mac 上。生成和修改时，游诀会把相关要求和必要的项目内容发给你选用的服务，使用相应账户的额度。

## 功能一览

| 在哪里 | 能做什么 |
| --- | --- |
| 首页 | 点麦克风说出玩法，也能拖入关卡草图。想先玩一版就勾选「快速出样」。 |
| 设计卡 | 开工前改按键，或告诉游诀第二局要有什么变化。 |
| 工作台 | 看现在做到哪一步，决定哪些操作要先问你。 |
| 可玩性体检 | 看游戏能不能打开、按键有没有反应、能不能重开。报告里还能查布局和声音。 |
| 我的作品库 | 按封面找到上次的游戏，打开就能接着改。 |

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

做普通网页小游戏，不用另装游戏引擎。想用 Godot 做更复杂的场景，要另装这个游戏引擎和配套文件。[看怎么准备](docs/FAQ.md#godot-找不到配套文件)

## 从源码运行

先装 Node.js 22.12 或更新版本和 npm 10 或更新版本。这两个工具负责把项目文件装好、跑起来。在仓库上方点「Code → Download ZIP」，解压后双击 [启动PlaySpell.command](启动PlaySpell.command)。也可以在含 `package.json` 的文件夹打开终端，依次运行下面两行。

```sh
npm ci
npm start
```

## 文档导航

[快速开始](docs/QUICKSTART.md) · [使用指南](docs/USER-GUIDE.md) · [常见问题](docs/FAQ.md) · [游戏怎么做、怎么测](docs/HOW-IT-WORKS.md) · [接下来想做什么](docs/ROADMAP.md) · [版本记录](docs/CHANGELOG.md) · [参与开发](docs/CONTRIBUTING.md)

## 技术栈与致谢

感谢这些开源项目的作者。桌面界面用到了 Electron、React 和 Lucide。游诀通过 Codex CLI 写游戏，用 Three.js 和 three-stdlib 做 3D 素材。开发、测试和打包用到了 TypeScript、Vite、Vitest 和 electron-builder。[依赖清单](package.json) · [MIT 许可证](LICENSE)
