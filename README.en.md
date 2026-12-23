![PlaySpell banner. Make a playable game from a sentence.](assets/hero.png)

# PlaySpell

**Describe a game in one sentence, then play and revise it on your desktop.**

[![MIT license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![macOS](https://img.shields.io/badge/platform-macOS-24292f.svg)
![Node.js 22.12 or later](https://img.shields.io/badge/Node.js-22.12%2B-43853d.svg)

[中文](README.md) · English · [Quick start](#quick-start) · [User guide in Chinese](docs/USER-GUIDE.md)

![A game idea is submitted, built, and opened for playtesting.](assets/demo.gif)

The demo replays the build progress for *Mountain Spring Trail* (山泉小径) and plays the finished example. [Watch the full demo (MP4)](assets/demo.mp4)

## What you can do

- **Start with one sentence.** Type or dictate a game idea and attach visual references, a level sketch, or assets. PlaySpell picks a Web or Godot route based on the request and your environment.
- **Play a build and ask for changes.** See the design card and build progress. Try an early build when it becomes available, then describe changes in the same project.
- **Decide what needs approval.** Ask about each approval request or automatically allow eligible project-local operations. Network access, privilege changes, and similar requests still require confirmation.
- **Run a playability check.** The app tries loading, interacting with, pausing, and restarting the game. It reports issues with the visible game and its controls.
- **Keep your projects in your own folders.** Filter the library by status, inspect assets and source alongside the preview, and open the project folder from the app.

## Screenshots

| Home | Building |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/home-dark.png"><img src="assets/screens/home.png" alt="Home screen with the game idea input"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/building-dark.png"><img src="assets/screens/building.png" alt="Build stages and progress"></picture> |

| Library | Play | Settings |
| --- | --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/library-dark.png"><img src="assets/screens/library.png" alt="Game library with status filters"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/play-dark.png"><img src="assets/screens/play.png" alt="Playable preview inside the workspace"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/settings-dark.png"><img src="assets/screens/settings.png" alt="Creation and permission preferences"></picture> |

## Quick start

### Installation

On a Mac with Apple silicon, open the arm64 DMG and drag PlaySpell to Applications.

For the first launch, right-click PlaySpell in Finder, choose **Open**, then click **Open** again.

### Run from source

On macOS, install **Node.js 22.12+** and **npm 10+**. Download and extract the source, then double-click [启动PlaySpell.command](启动PlaySpell.command) in Finder or run these commands from the source directory.

```sh
npm ci
npm start
```

### Create your first game

1. Open **Settings → Account & Runtime** (设置 → 账户与运行环境). Select **Sign in** (登录), finish ChatGPT authorization in your browser, and refresh the status in the app. PlaySpell locates and runs Codex. Game generation also needs a working image generation route.
2. Return to the home screen, paste the example below and select **Start building** (开始做游戏). When a preview appears, click it to focus the game and use the arrow keys.

   > Make a rainy-night mail delivery game. Use the arrow keys to dodge puddles and deliver three letters to differently colored mailboxes before time runs out. Press R to restart.

Generation uses online services and draws on the selected accounts' quotas. The Web route needs no Godot setup. The Godot route requires Godot 4 and matching Web export templates. See the [setup guide in Chinese](docs/QUICKSTART.md) for installation and troubleshooting.

## How to use it

- **Dictate or add a reference.** Click the microphone and review the transcript before submitting. Select files through the reference picker, drop them into the prompt area, or paste a screenshot with ⌘V.
- **Choose an approval mode.** **Ask each time** (每次询问) prompts per approval request. **Always allow automatically** (始终自动允许) handles eligible requests automatically. While a build is running, choose **Allow all for this run** (本轮都允许) to apply this policy for that run only. [Approval rules in Chinese](docs/USER-GUIDE.md#权限模式)
- **Get a quick draft.** Enable **Quick draft** (快速出样) on the home screen before starting. The app adopts the design automatically, trims image generation work, and gives playtest evidence to the reviewer. Use the standard flow to adjust the design card.
- **Revise an existing project.** Open a game from the library and enter a change in the workspace, such as “Give the player 90 seconds and show a hint if they choose the wrong mailbox.”

## How it works

![Pipeline showing planning, implementation, review, host playtesting, and repair.](assets/architecture.png)

PlaySpell plans the game, uses Codex to implement it in the project folder, and runs an independent review. The desktop host loads the real build and runs a playability check. It can repair and recheck the game until delivery checks pass or the repair budget runs out. See the [architecture and quality checks in Chinese](docs/HOW-IT-WORKS.md).

## FAQ

- **Why is Start building disabled?** Enter a prompt, make sure Codex is ready and ChatGPT is signed in, and check the image generation route in the image and sound settings.
- **Where are projects saved?** PlaySpell creates a project folder under the location set in creation preferences. Open it from the workspace and include the hidden `.playspell/` directory when backing it up.
- **Can I make games offline?** Generation calls online services. Offline play for an existing local build depends on that game's resources and runtime requirements.

[More answers in Chinese](docs/FAQ.md)

## Roadmap, contributing, and license

[Roadmap](docs/ROADMAP.md) · [Changelog](docs/CHANGELOG.md) · [Contributing](docs/CONTRIBUTING.md) (Chinese)

PlaySpell is available under the [MIT license](LICENSE).
