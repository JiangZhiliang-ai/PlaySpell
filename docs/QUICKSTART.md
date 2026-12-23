# 第一次用 PlaySpell 做游戏

先做一个能用方向键玩的 Web 小游戏。准备一台 Apple 芯片 Mac、能使用 Codex 的 ChatGPT 账户和网络连接。**直接安装 DMG 就可以跳过源码步骤，做 Web 游戏无需安装 Godot。**

## 安装

1. 下载 [PlaySpell v0.1.0 的 Mac 安装包](https://github.com/JiangZhiliang-ai/PlaySpell/releases/download/v0.1.0/PlaySpell-0.1.0-arm64.dmg)。
2. 打开 DMG，将 PlaySpell 拖到「应用程序」。
3. 首次打开：在 Finder 中右键 PlaySpell → 打开 → 再点打开

已有安装包可直接进入下一步。v0.1.0 提供 Apple 芯片 Mac 版，暂未提供 Intel Mac、Windows 或 Linux 安装包。[其他平台说明](FAQ.md#平台与安装)

## 登录并检查图像服务

1. 点击齿轮，进入 **设置 → 账户与运行环境**。点「登录」，在浏览器完成授权，再回到应用点「刷新」。确认账户已登录、Codex 已就绪。即使终端里已经登录过，也要看这里的状态。

   ![登录在账户行右侧，重新检查在本机运行环境右侧](../assets/guide/account.jpg)

2. 打开 **图像与声音服务**。内置生图可用时，无需另填密钥。若要用自己的图像 API，填好服务地址、模型和密钥，勾选「启用首选服务」，保存后点「检查服务」。生成会使用所选服务的账户额度。

   ![图像生成配置区，底部可启用、检查和保存](../assets/guide/media.jpg)

3. 做 3D 探索等需要 Godot 的游戏时，再回「账户与运行环境」检查 Godot 4 和匹配的 Web 导出模板。[模板排查](FAQ.md#godot-缺少模板)

## 做一局雨夜送信

把下面的话贴到首页。第一次建议保留标准制作，方便试试设计卡。

> 做一个俯视角 Web 小游戏，用方向键绕过积水，在六十秒内把三封信送进同色邮箱，按 R 重开，第二局交换红蓝邮箱的位置。

![首页创作区示例，开始做游戏在输入框右下角](../assets/guide/start.jpg)

1. 点 **开始做游戏**。默认在主目录的 `PlaySpell Games` 下新建独立项目。想自己选位置，可在提交前展开「高级 → 开始时指定空文件夹」。
2. 出现 **制作前确认方案** 时，核对送信数量和时间。想让第一局更容易，点「微调方案」，把六十秒改成九十秒，再点「保存并制作」。不改就点「确认开做」。

   <img src="../assets/guide/design.png" width="520" alt="雨夜送信的设计卡，含胜负和第二局变化">

3. 看左侧进度，出现审批请求时按内容处理。右侧有可玩画面后，先点击画面，再按方向键。尝试送一封信，按 R 看计数和计时是否一起复位。
4. 如果投错邮箱没有反馈，在工作台下方发出下一条要求，等新版出现后再试一次。

   > 保留地图和倒计时。投错邮箱时让正确的邮箱闪两下，信件留在手里。

5. 点「可玩性体检」查看检查结果。下次从「我的作品库」点封面，就能回到这个项目继续改。

![作品库可按制作状态和名称查找](../assets/guide/library.jpg)

## 从源码启动

在 macOS 上安装 [Node.js](https://nodejs.org/en/download) 22.12 或更高版本和 npm 10 或更高版本。从 GitHub 的 **Code → Download ZIP** 获取源码并解压。打开含 `package.json` 的文件夹，双击 [启动PlaySpell.command](../启动PlaySpell.command)，脚本会在需要时安装依赖并构建应用。也可以在该文件夹的终端里运行以下命令。

```sh
node --version
npm --version
npm ci
npm start
```

看到应用窗口后，回到[登录并检查图像服务](#登录并检查图像服务)。如果没有打开窗口，查看[启动排查](FAQ.md#平台与安装)。

[换个玩法](EXAMPLES.md) · [功能一览](FEATURES.md) · [使用指南](USER-GUIDE.md) · [故障排查](FAQ.md)
