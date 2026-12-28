![PlaySpell](assets/hero.png)

# PlaySpell

[中文](README.md) · English

Tell PlaySpell what you want to play. It builds a game on your Mac. Play a round, then go back to the chat and ask for a change.

> I’ve missed that jump three times. Can I have a midair dash so I can clear it?

**[Download PlaySpell v0.2.0 for Mac (M-series chips)](https://github.com/JiangZhiliang-ai/PlaySpell/releases/download/v0.2.0/PlaySpell-0.2.0-arm64.dmg)**　[Installation](#install-on-a-mac) · [Eight games to explore](#game-gallery) · [All releases](https://github.com/JiangZhiliang-ai/PlaySpell/releases)

Sign in with ChatGPT or [use your own model API](#make-your-first-game). External model support is experimental and untested with live providers. Once your game is ready, click **分享试玩** to get a link for friends.

![A midair dash, a firefight in a corridor and a last stand at the base](assets/demo.gif)

[Watch the 53-second demo in Mandarin](https://raw.githubusercontent.com/JiangZhiliang-ai/PlaySpell/main/assets/demo.mp4) to see how Skybound came together and watch a player clear the gap and collect all five crystals.

## Install on a Mac

Choose **About This Mac** from the Apple menu. If you see an M-series chip such as M1, M2, M3 or M4, use the installer below. That covers most Macs sold since late 2020.

1. **[Download PlaySpell for Mac](https://github.com/JiangZhiliang-ai/PlaySpell/releases/download/v0.2.0/PlaySpell-0.2.0-arm64.dmg)**.
2. Open the file and drag PlaySpell into **Applications**.
3. Open PlaySpell from **Applications** and [choose a model service](#make-your-first-game).

This build has no Apple Developer ID signature or Apple notarization. macOS may warn that it cannot verify the developer on first launch. On an Intel Mac, try [running from source](#run-from-source). There’s no Windows or Linux installer yet.

## Game gallery

Here are eight games made with PlaySpell. Click any screenshot to zoom in or [look up the controls](docs/GALLERY.md).

| From the games | More scenes |
| --- | --- |
| ![Skybound · At the first island](assets/games/sky-start.webp)<br>Skybound · At the first island | ![Underground Lockdown · Crossfire](assets/games/lockdown.webp)<br>Underground Lockdown · Crossfire |
| ![After the Rain · On the mail route](assets/games/courier.webp)<br>After the Rain · On the mail route | ![Star Rush · Three lanes](assets/games/rush-start.webp)<br>Star Rush · Three lanes |
| ![Last Stand · Sector 07](assets/games/outpost-start.webp)<br>Last Stand · Sector 07 | ![Treetop Trail · Moving branches](assets/games/canopy.webp)<br>Treetop Trail · Moving branches |
| ![Tidefall · Collecting shells](assets/games/tide.webp)<br>Tidefall · Collecting shells | ![Orbital Dash · Dodging rocks](assets/games/orbit.webp)<br>Orbital Dash · Dodging rocks |
| ![Underground Lockdown · Mission start](assets/games/lockdown-start.webp)<br>Underground Lockdown · Mission start | ![Skybound · One last jump](assets/games/sky-gate.webp)<br>Skybound · One last jump |
| ![Star Rush · Switching lanes](assets/games/rush.webp)<br>Star Rush · Switching lanes | ![Last Stand · Shotgun spread](assets/games/outpost.webp)<br>Last Stand · Shotgun spread |

## Make your first game

When you first open PlaySpell, choose one of the two options on the home screen. You can also find them in **设置 → 账户与运行环境**.

- **登录 ChatGPT (default).** Click **登录 ChatGPT** in the account panel. Sign in with a ChatGPT account that has Codex access, then return to PlaySpell and click **刷新**. Use the built-in image tool if available, or [connect an image service](docs/QUICKSTART.md#检查画图功能).
- **使用 API Key (your own API key).** No ChatGPT sign-in is required. Choose a provider and enter your API key. Pick a model that supports tool calls from the presets, fetch a list with **获取模型**, or enter a model ID manually. **测试连接** only checks for a text reply. Click **保存并使用**, then configure an image API separately under **图像与声音服务**. External models are experimental and have not been tested with live providers.

Paste this into the box on the home screen and click **开始做游戏** to start.

> Make a platformer set at sunset. Hold Space to jump higher. Press Shift to dash once per jump. Collect five crystals to open the gate.

Click inside the game before using the keyboard. Still missing that jump? Try asking PlaySpell to “Light up a lamp on the bridge when it’s time to dash.”

Your games stay on your Mac. When you create or edit a game, PlaySpell shares your instructions and relevant parts of your project with the services you choose. That work counts toward your usage limits.

## What you can do

| What you want to do | Where to start |
| --- | --- |
| Turn a sketch into a level | Drop the drawing on the home screen. Click **口述** and describe the rules aloud. |
| Get a feel for the game | Check **快速出样** to start building without stopping to review the design. |
| Choose where to save | Click **保存到** on the home screen to choose an empty folder. The library shows the saved path. |
| Choose a game engine | Under **类型**, choose Auto, Web, or Godot. Auto starts lightweight games on the web and recommends Godot for more complex games. |
| Use your own model service | Open **设置 → 模型服务** to choose a provider and a model. External model support is experimental and untested with live providers. |
| Change the controls | Click **微调方案** on the design card and edit the controls before the build starts. |
| Check on a build | Look on the left for the current step. Use the menu by the chat box to choose when PlaySpell should ask your permission. |
| Troubleshoot a stuck character | Open **可玩性体检** to see which inputs PlaySpell tried and what changed on screen. |
| Return to a game | Click its cover in **我的作品库** to pick up the conversation where you left off. |
| Let friends play | Click **分享试玩** on a completed game. PlaySpell publishes the browser build to here.now and copies a public link that lasts 24 hours by default. |

[All features](docs/FEATURES.md) · [Nine prompts to try](docs/EXAMPLES.md)

## Inside PlaySpell

| Build progress | Play |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/building-dark.png"><img src="assets/screens/building.png" alt="Making a platformer"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/play-dark.png"><img src="assets/screens/play.png" alt="Playing Skybound"></picture> |

![Model settings with built-in Codex and external API options](assets/guide/model-service.png)

## How it works

![From an idea to a design, a playable game, a test run and the next change](assets/architecture.png)

You can make browser games without installing a separate game engine. To use Godot, [install Godot 4 and the matching files for browser previews](docs/FAQ.md#godot-找不到配套文件).

## Run from source

1. Install [Node.js](https://nodejs.org/en/download) 22.12 or later. It runs PlaySpell and comes with npm, which downloads the packages the app needs. Use npm 10 or later.
2. [Download the project](https://github.com/JiangZhiliang-ai/PlaySpell/archive/refs/heads/main.zip) and unzip it.
3. In Finder, open the folder and double-click `启动PlaySpell.command`. The first launch takes a little longer while npm downloads the packages.

If you prefer Terminal, open the folder containing `package.json` and run these commands instead.

```sh
npm ci
npm start
```

## Documentation

The guides are in Chinese. [Quick start](docs/QUICKSTART.md) · [User guide](docs/USER-GUIDE.md) · [FAQ](docs/FAQ.md) · [How testing works](docs/HOW-IT-WORKS.md) · [Roadmap](docs/ROADMAP.md) · [Changelog](docs/CHANGELOG.md) · [Contributing](docs/CONTRIBUTING.md)

## Credits

PlaySpell uses Electron, React and Lucide for its desktop interface, Codex CLI to write games, and Three.js and three-stdlib for 3D assets. We build and test it with TypeScript, Vite, Vitest and electron-builder. Thanks to everyone who maintains these tools.

 [Dependencies](package.json) · [MIT license](LICENSE)
