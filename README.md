<div align="center">

<img src="docs/images/banner.png" alt="Stellar Swarm" width="100%">

<br>

**An original 80s-style arcade space shooter for the browser, Mac, iPhone and Fire TV.**

[![Play now](https://img.shields.io/badge/%E2%96%B6%20PLAY%20NOW-in%20your%20browser-ffd23f?style=for-the-badge&labelColor=17102f)](https://swarmini.github.io/stellar-swarm/)
[![Latest release](https://img.shields.io/github/v/release/swarmini/stellar-swarm?style=for-the-badge&label=download&color=8a5bff&labelColor=17102f)](https://github.com/swarmini/stellar-swarm/releases/latest)
[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0-39d5ff?style=for-the-badge&labelColor=17102f)](LICENSE)

![Web](https://img.shields.io/badge/web-any%20modern%20browser-2fe0c0?style=flat-square&labelColor=17102f)
![macOS](https://img.shields.io/badge/macOS-10.13%2B-2fe0c0?style=flat-square&labelColor=17102f)
![iPhone](https://img.shields.io/badge/iPhone-touch%20%2B%20tilt-2fe0c0?style=flat-square&labelColor=17102f)
![Fire TV](https://img.shields.io/badge/Fire%20TV-APK-2fe0c0?style=flat-square&labelColor=17102f)
![No dependencies](https://img.shields.io/badge/dependencies-none-2fe0c0?style=flat-square&labelColor=17102f)

<br>

<img src="docs/images/gameplay.gif" alt="Gameplay: the ship dodges diving aliens and shoots the swarm" width="720">

</div>

<br>

A swaying alien swarm hangs over your ship. Queens break formation and dive at
you with wasp escorts: shoot the escorts first and the queen is worth double or
triple. Clear the swarm to reach the next, faster stage.

## ✨ Features

- 🎮 **Play anywhere.** Keyboard, game controllers, touch, tilt and the Fire TV remote.
- 👾 **Two-player co-op** on computers and Fire TV, each with their own ship, score and lives.
- 👹 **Boss fights** after every third stage (3, 6, 9…): four original bosses that come back stronger (MK II, MK III…),
  with more health, faster bullets and new attacks each time.
- 💥 **Seven power-ups** drop from shot-down aliens on every platform: rapid fire, twin shots,
  shield, piercing laser, bomb, slow motion and extra ships.
- 📳 **Vibration** on every hit: Android phones, controllers in Chrome / Edge, and Fire TV controllers
  (not on iPhone: iOS browsers do not let web pages vibrate, so the option is hidden there;
  on Android, ⚙ → *Test vibration* checks your device).
- 📱 **One-hand play on phones.** Big sprites; steer with your thumb (or by tilting) and the ship
  fires by itself. The difficulty adapts to how you play.
- 🕹️ **Arcade feel on computers and TV.** One shot per press (no auto-fire), rising stages, extra lives, saved high score.
- 🎨 **100% original.** Pixel art and sound effects are generated in code; no image or audio files.
- 📦 **No dependencies, no build step.** Plain HTML, CSS and JavaScript; works offline.

## 🖼️ Screenshots

<table>
  <tr>
    <th>Computer & Fire TV (16:9)</th>
    <th>Phone (portrait)</th>
  </tr>
  <tr>
    <td><img src="docs/images/screenshot-desktop.png" alt="Desktop screenshot" width="560"></td>
    <td><img src="docs/images/screenshot-phone.png" alt="Phone screenshot" width="220"></td>
  </tr>
  <tr>
    <th colspan="2">Boss stage</th>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="docs/images/screenshot-boss.png" alt="Boss fight" width="560"></td>
  </tr>
</table>

## 🚀 Get the game

| Platform | How |
|---|---|
| 🌐 **Browser** | Play at **<https://swarmini.github.io/stellar-swarm/>** (Safari, Chrome, Firefox, Edge). |
| 🍎 **Mac** | Download `StellarSwarm-mac.zip` from the [latest release](https://github.com/swarmini/stellar-swarm/releases/latest), unzip, then right-click the app → **Open** the first time (it is unsigned). |
| 📱 **iPhone** | Open the game in Safari → **Share** → **Add to Home Screen**, then launch it from the icon to play fullscreen with tilt steering. |
| 📺 **Fire TV** | Enable *Install unknown apps* for **Downloader**, then enter:<br>`https://github.com/swarmini/stellar-swarm/releases/latest/download/StellarSwarm.apk` |

Download the apps only from the [release page](https://github.com/swarmini/stellar-swarm/releases).
Each release lists the SHA-256 of every file in `SHA256SUMS`; to check a
download, run `shasum -a 256 <file>` (macOS) or `sha256sum <file>` (Linux)
and compare. On Fire TV, you can turn *Install unknown apps* off again for
Downloader once the game is installed.

## 🎮 Controls

| | Move | Fire | Start / pause |
|---|---|---|---|
| **Keyboard** | ← → or A D | Space, Z or ↑ | Enter / P or Esc |
| **Controller** | D-pad or left stick | Face buttons or shoulders | Start (Options, Menu) |
| **Phone** | Drag anywhere (tilt: optional, in ⚙) | Automatic | ⏸ button, right edge |
| **Fire TV remote** | ← → | Select | Menu / Back pauses |

- **Two players** share the keyboard (P1: A D + W/Space, P2: ← → + ↑) or use two controllers (the first is P1).
- **M** toggles sound, **V** controller vibration, **F** fullscreen. On phones, the ⚙ button opens settings
  (tilt, sensitivity, sound, vibration).

### 💥 Power-ups

Shot-down aliens sometimes drop a capsule: fly into it to catch it.

| | Power-up | Effect |
|---|---|---|
| <img src="docs/images/capsule-rapid.png" height="14" alt="R"> | **Rapid** | Fires faster, with faster shots (5 levels) |
| <img src="docs/images/capsule-twin.png" height="14" alt="T"> | **Twin** | Two parallel shots, then a three-way spread |
| <img src="docs/images/capsule-shield.png" height="14" alt="S"> | **Shield** | Absorbs one hit |
| <img src="docs/images/capsule-laser.png" height="14" alt="L"> | **Laser** | For 10 seconds, shots pierce through every enemy in their path |
| <img src="docs/images/capsule-bomb.png" height="14" alt="B"> | **Bomb** | Every diving alien explodes (at least four) and enemy shots vanish |
| <img src="docs/images/capsule-slow.png" height="14" alt="Z"> | **Slow-mo** | The swarm and its shots slow down for 7 seconds |
| <img src="docs/images/capsule-life.png" height="14" alt="+"> | **1UP** | An extra ship (rare) |

Losing a ship costs one level of Rapid and Twin and ends the Laser. Active power-ups are shown
above your reserve ships.

- **Adaptive difficulty (phone):** clean, quick stages make the swarm faster and more aggressive; losing ships eases it off.
- Works with controllers that browsers recognise as standard gamepads, such as PlayStation, Xbox, 8BitDo and MFi.
  Some generic controllers may map buttons differently.

<details>
<summary><h2>🛠️ Development</h2></summary>

### Project layout

```
web/                  the game (open web/index.html directly, no build step)
  index.html          markup: canvas, touch buttons, settings dialog, help panel
  css/style.css
  js/util.js          clamp, score formatting, seedable random, safe localStorage
  js/balance.js       every gameplay number: speeds, points, waves, bosses, power-ups
  js/config.js        platform detection, playfield layout, tuning for the platform
  js/sprites.js       pixel art as character rows, rasterized at startup
  js/audio.js         Web Audio sound effects (no audio files)
  js/tilt.js          device-orientation steering and iOS permission
  js/input.js         keyboard, gamepads, touch and Fire TV bridge → actions
  js/settings.js      persisted settings and the settings dialog
  js/swarm.js         enemy formation, dive attacks, scoring
  js/powerups.js      power-ups: drops, capsules, effects
  js/player.js        a ship: movement, shots, and how it fires (auto or per press)
  js/effects.js       stars, explosions, floating texts, screen flash
  js/haptics.js       vibration on hits (phone, gamepad rumble, Fire TV bridge)
  js/updater.js       reloads an open hosted page into a newer deployment
  js/difficulty.js    adaptive threat level (phone)
  js/boss.js          boss stages: health, movement, attack patterns
  js/game.js          game rules and state machine (no DOM access)
  js/render.js        draws the game state on the canvas
  js/main.js          wiring, canvas sizing, fullscreen, frame loop
  fonts/              Press Start 2P (SIL Open Font License)
  icons/
android/              Fire TV / Android TV WebView wrapper (Java, no Gradle)
macos/                .app bundle template for the Mac download
docs/images/          README artwork, rendered from the game
tools/
  bundle.py           inlines web/ into one self-contained HTML file
  build-all.sh        builds everything into dist/
  render-art.js       renders icons and the Fire TV banner from the game sprite
  finish-art.py       shrinks the rendered PNGs and builds macos/icon.icns
  render-readme-art.js  renders the README banner, screenshots and GIF frames
  frames-to-gif.py    assembles the gameplay GIF
  version.sh          prints the version from package.json for the Mac and Android builds
  lib/game-page.js    opens the game in Playwright (e2e checks and README artwork)
tests/
  unit/               unit tests (Node test runner) for every module in web/js
  unit/helpers/       a minimal fake browser the modules run in
  e2e.js              Playwright checks for desktop, phone, tilt and Fire TV
.github/workflows/    pages.yml publishes web/ of the latest release to GitHub Pages
                      (after each release, or by hand), never unreleased work on main;
                      release.yml attaches the downloads to each published release;
                      tests.yml runs the unit tests on every push
```

The scripts are plain (non-module) scripts sharing a `StellarSwarm`
namespace, so the game also runs from `file://` (the Mac app) and from
Android assets, where browsers refuse ES modules.

`Game` holds the rules and never touches the DOM; `Renderer` only draws;
`Input` turns every device into the same press/held queries.

Every number that makes the game easier or harder (speeds, points, attack
waves, bosses, power-ups, adaptive difficulty) is in `balance.js`, frozen,
with `{ phone, desktop }` pairs where the two formats differ; a unit test
checks the values make sense. Numbers about how the code works (hit boxes,
margins, animation, colours) stay as constants in the module that uses
them. Which features a platform uses (auto-fire, two players, adaptive
difficulty, on-screen instructions) is decided once in `config.js`. All
randomness goes through `SS.util.random`, which can be seeded for
repeatable runs.

The version is written in `package.json`; `web/js/config.js` repeats it for
the settings dialog, and the build stops if the two differ.

### Building

```bash
tools/build-all.sh
```

produces in `dist/`:

- `stellar-swarm.html`: the whole game in one file;
- `StellarSwarm-mac.zip`: `Stellar Swarm.app` (opens the game in the default browser) and a README;
- `StellarSwarm.apk`: Fire TV / Android TV app.

The APK needs Debian/Ubuntu packages `aapt dalvik-exchange zipalign apksigner
android-sdk-platform-23` and a JDK. Without a keystore configured it signs
with a local debug key; set `KEYSTORE`, `KEYSTORE_PASS` and `KEY_ALIAS` to
use your own. Keep the same key for every release, or Android will refuse
to update an installed copy.

### Testing

```bash
npm run lint
```

checks all JavaScript (game, tests and tools) with SonarSource's rules,
the same SonarQube and SonarCloud apply, through `eslint-plugin-sonarjs`
(`npm install` first). It runs on every push and pull request.

```bash
npm run test:unit
```

runs the unit tests with Node 22's built-in test runner: no dependencies to
install. Each module of `web/js` is loaded into a small fake browser
(`tests/unit/helpers/browser.js`) and tested on its own. The run prints a
coverage report and fails if line, branch or function coverage of `web/js`
drops below 80%.

```bash
npm install
npm run test:e2e
```

runs the Playwright end-to-end checks in a real browser against both the
source and the bundled file (it expects `tools/build-all.sh` to have run
first). `npm test` runs both suites.

### README artwork

```bash
node tools/render-readme-art.js && python3 tools/frames-to-gif.py
```

re-renders `docs/images/` from the current game (deterministic: same output every run).

</details>

## 📜 License

Copyright (C) 2026 Mario Ruggieri.

Stellar Swarm is free software under the
[GNU Affero General Public License v3.0 or later](LICENSE). You may use,
study, modify and share it, including commercially, as long as anyone who
receives a copy, or plays a modified version over a network, can get the
complete source code under the same license.

## 🙏 Credits

Font: [Press Start 2P](https://fonts.google.com/specimen/Press+Start+2P) by
CodeMan38, SIL Open Font License 1.1 (`web/fonts/PressStart2P-OFL.txt`).
The font keeps its own license; the AGPL applies to everything else.
