![PlaySpell](assets/hero.png)

# PlaySpell

[中文](README.md) · English · **[Download for Mac](https://github.com/JiangZhiliang-ai/PlaySpell/releases/latest)** · [Install](#install-on-a-mac) · [Gallery](docs/GALLERY.md)

Describe a game, play the first version on your Mac, then tell PlaySpell what you’d change. Try “Give me one midair dash so I can clear the broken bridge.”

![A midair dash, a firefight in a corridor and a last stand at the base](assets/demo.gif)

[Watch the full run with Mandarin narration](https://raw.githubusercontent.com/JiangZhiliang-ai/PlaySpell/main/assets/demo.mp4) · See the build steps in a short replay, then watch the player collect all five crystals and reach the gate.

## Game gallery

Eight games made with PlaySpell. Click a picture for a closer look. The [gallery guide](docs/GALLERY.md) pairs each game with its controls.

| From the games | More scenes |
| --- | --- |
| ![Skybound · At the first island](assets/games/sky-start.webp)<br>Skybound · At the first island | ![Underground Lockdown · Crossfire](assets/games/lockdown.webp)<br>Underground Lockdown · Crossfire |
| ![After the Rain · On the mail route](assets/games/courier.webp)<br>After the Rain · On the mail route | ![Star Rush · Three lanes](assets/games/rush-start.webp)<br>Star Rush · Three lanes |
| ![Last Stand · Sector 07](assets/games/outpost-start.webp)<br>Last Stand · Sector 07 | ![Treetop Trail · Moving branches](assets/games/canopy.webp)<br>Treetop Trail · Moving branches |
| ![Tidefall · Collecting shells](assets/games/tide.webp)<br>Tidefall · Collecting shells | ![Orbital Dash · Dodging rocks](assets/games/orbit.webp)<br>Orbital Dash · Dodging rocks |
| ![Underground Lockdown · Mission start](assets/games/lockdown-start.webp)<br>Underground Lockdown · Mission start | ![Skybound · One last jump](assets/games/sky-gate.webp)<br>Skybound · One last jump |
| ![Star Rush · Switching lanes](assets/games/rush.webp)<br>Star Rush · Switching lanes | ![Last Stand · Shotgun spread](assets/games/outpost.webp)<br>Last Stand · Shotgun spread |

## Install on a Mac

1. **[Download PlaySpell from Releases](https://github.com/JiangZhiliang-ai/PlaySpell/releases/latest)**. Under **Assets**, choose the PlaySpell installer (skip the `.sha256` file). It works on Macs with M-series chips such as M1, M2, M3 or M4. That covers most Macs sold since late 2020. Check **Apple menu → About This Mac** if you’re unsure.
2. **Install**. Open the downloaded file and drag PlaySpell to Applications.
3. **First launch**. Right-click PlaySpell in Finder, choose **Open**, then click **Open** again.

On an Intel Mac, try [running from source](#run-from-source). There’s no Windows or Linux installer in this release.

## Make your first game

Open **Settings → Account & Runtime** (设置 → 账户与运行环境). Click **Sign in** (登录), finish the ChatGPT sign-in in your browser and click **Refresh** (刷新). PlaySpell uses Codex to write the game. You’ll also need image generation, either through Codex or a service you set up.

Paste this on the home screen and click **开始做游戏**.

> Make a sunset platformer. Hold Space to jump higher and press Shift once in midair to dash. Collect five crystals to open the gate.

Click the preview to give the game keyboard focus. If you keep missing the jump, try asking “Keep the gap, but show a cue when I’m close enough to dash.”

Projects stay on your Mac. Generating or changing a game sends relevant instructions and project context to the services you use and counts against your account limits.

## What you can do

| Where | Try this |
| --- | --- |
| Home | Dictate an idea or drop in a level sketch. Tick **快速出样** for a quick first draft. |
| Design card | Change the controls or decide what should be different the next time you play. |
| Workspace | Watch the current step and choose when PlaySpell should ask for permission. |
| Playability check | See if the game loads, responds to input and restarts. Open the report for layout and audio details. |
| Library | Find the game by its cover and pick up where you left off. |

[All features](docs/FEATURES.md) · [Nine prompts to try](docs/EXAMPLES.md)

## Inside PlaySpell

| Home | Build progress |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/home-dark.png"><img src="assets/screens/home.png" alt="Home"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/building-dark.png"><img src="assets/screens/building.png" alt="Making a platformer"></picture> |

| Library | Play | Settings |
| --- | --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/library-dark.png"><img src="assets/screens/library.png" alt="Game library"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/play-dark.png"><img src="assets/screens/play.png" alt="Playing Skybound"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screens/settings-dark.png"><img src="assets/screens/settings.png" alt="Project preferences"></picture> |

## How it works

![From an idea to a design, a playable game, a test run and the next change](assets/architecture.png)

Most small browser games need no extra engine. If you use Godot, install version 4 and the matching files it needs to run the game in a browser. [Setup help](docs/FAQ.md#godot-找不到配套文件)

## Run from source

Install Node.js 22.12 or later and npm 10 or later. Choose **Code → Download ZIP** on this page and unzip it. Double-click [启动PlaySpell.command](启动PlaySpell.command) in Finder, or open Terminal in the folder containing `package.json` and run the following.

```sh
npm ci
npm start
```

## Documentation

The guides are in Chinese. [Quick start](docs/QUICKSTART.md) · [User guide](docs/USER-GUIDE.md) · [FAQ](docs/FAQ.md) · [How testing works](docs/HOW-IT-WORKS.md) · [Roadmap](docs/ROADMAP.md) · [Changelog](docs/CHANGELOG.md) · [Contributing](docs/CONTRIBUTING.md)

## Credits

Thanks to the teams behind Electron, React and Lucide for the desktop interface, Codex CLI for game creation, and Three.js and three-stdlib for 3D assets. We use TypeScript, Vite, Vitest and electron-builder to build, test and package PlaySpell. [Dependencies](package.json) · [MIT license](LICENSE)
