![PlaySpell banner. Make a playable game from a sentence.](assets/hero.png)

# PlaySpell

**Describe a game in one sentence, then play and revise it on your desktop.**

[![MIT license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![macOS](https://img.shields.io/badge/platform-macOS-24292f.svg)
![Node.js 22.12 or later](https://img.shields.io/badge/Node.js-22.12%2B-43853d.svg)

[中文](README.md) · English · [Download for Mac](https://github.com/JiangZhiliang-ai/PlaySpell/releases/tag/v0.1.0) · [Quick start](#quick-start) · [9 examples](docs/EXAMPLES.md) · [Docs](#documentation)

![From a game idea to the first playable build](assets/demo.gif)

[Watch the 70-second demo with Mandarin narration](https://raw.githubusercontent.com/JiangZhiliang-ai/PlaySpell/main/assets/demo.mp4) · See a replay of the build stages and a playthrough of *Mountain Spring Trail*.

## What you can do

| Task | Where to start | What happens |
| --- | --- | --- |
| Describe a game | Home | Type, dictate or attach a reference. Choose Quick draft to try the core idea first. |
| Change the design | Design card | Adjust the controls, win condition or what changes on the second run. |
| Follow a build | Workspace | See the current step, handle approvals and try the first playable build. |
| Check a game | Playability check | Inspect controls, layout and restart behavior. The report includes audio checks where measurable. |
| Iterate | Library | Find a project by its icon, reopen it and ask for one change at a time. |

[Explore all features](docs/FEATURES.md) · [Try 9 prompts from puzzles to 3D exploration](docs/EXAMPLES.md) (Chinese)

## Screenshots

| Home | Building |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/home-dark.png"><img src="assets/screens/home.png" alt="Home screen with the game idea input"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/building-dark.png"><img src="assets/screens/building.png" alt="Build stages and progress"></picture> |

| Library | Play | Settings |
| --- | --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/library-dark.png"><img src="assets/screens/library.png" alt="Game library with status filters"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/play-dark.png"><img src="assets/screens/play.png" alt="Playable preview inside the workspace"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/settings-dark.png"><img src="assets/screens/settings.png" alt="Creation and permission preferences"></picture> |

## Quick start

### Installation

On a Mac with Apple silicon, [download the v0.1.0 DMG](https://github.com/JiangZhiliang-ai/PlaySpell/releases/download/v0.1.0/PlaySpell-0.1.0-arm64.dmg), open it and drag PlaySpell to Applications. Skip the source setup below. This release has no installers for Intel Macs, Windows or Linux.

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

## How it works at a glance

![Pipeline showing planning, implementation, review, host playtesting, and repair.](assets/architecture.png)

PlaySpell plans the game, uses Codex to implement it in the project folder, and runs an independent review. The desktop host loads the real build and runs a playability check. It can repair and recheck the game until delivery checks pass or the repair budget runs out. See the [architecture and quality checks in Chinese](docs/HOW-IT-WORKS.md).

## FAQ

- **Why is Start building disabled?** Enter a prompt, make sure Codex is ready and ChatGPT is signed in, and check the image generation route in the image and sound settings.
- **Where are projects saved?** Projects stay on your Mac under `~/PlaySpell Games/` by default. Generation sends relevant context to the selected services. Open it from the workspace and include the hidden `.playspell/` directory when backing it up.
- **Can I make games offline?** Generation calls online services. Offline play for an existing local build depends on that game's resources and runtime requirements.

[More answers in Chinese](docs/FAQ.md)

## Documentation

The detailed guides are in Chinese.

| Start here | Go further |
| --- | --- |
| [Install and sign in](docs/QUICKSTART.md) | [Feature tour](docs/FEATURES.md) |
| [9 prompts and writing tips](docs/EXAMPLES.md) | [User guide](docs/USER-GUIDE.md) |
| [Troubleshooting](docs/FAQ.md) | [Architecture and playtesting](docs/HOW-IT-WORKS.md) |

[Roadmap](docs/ROADMAP.md) · [Changelog](docs/CHANGELOG.md) · [Contributing](docs/CONTRIBUTING.md)

## Built with

Thanks to the open-source projects behind PlaySpell. Electron hosts the desktop app. React and Lucide power the interface. The Codex CLI runs the creation workflow. Three.js and three-stdlib support 3D asset generation. TypeScript, Vite, Vitest and electron-builder handle development, testing and packaging. [Dependencies](package.json)

PlaySpell is available under the [MIT license](LICENSE).
