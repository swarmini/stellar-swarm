# Stellar Swarm

**[▶ Play in your browser](https://marioruggieri.github.io/stellar-swarm/)** ·
[Downloads (Mac app, Fire TV APK)](https://github.com/MarioRuggieri/stellar-swarm/releases/latest)

An original 80s-style arcade space shooter. A swaying alien formation sends
queens diving at you with wasp escorts; shoot the escorts first for a bigger
bonus. One player or two-player co-op, rising stages, extra lives and a saved
high score. All sprites and sounds are original and generated in code.

| Platform | Format | Controls |
|---|---|---|
| Computer (macOS, Windows, Linux) | 16:9, drawn at 1920×1080 | keyboard, up to two game controllers |
| Fire TV / Android TV | 16:9 | up to two Bluetooth controllers, the TV remote |
| Phone | portrait, fills the screen | drag or tilt to move, tap to fire |

Two-player mode is available on computers and Fire TV only.

## Controls

**Keyboard:** arrows or A/D move · Space, Z or ↑ fire · Enter start ·
P or Esc pause · M sound · F fullscreen.
Two players share the keyboard: P1 uses A/D + W/Space, P2 the arrows + ↑.

**Controller:** d-pad or left stick move · face buttons or shoulders fire ·
Start start/pause (Options on PlayStation, Menu on Xbox). On Fire TV the
right face button (B, or Circle on PlayStation) pauses, or quits from the
title screen. The first controller is P1, the second P2.

Works with controllers that browsers recognise as standard gamepads, such as
PlayStation, Xbox, 8BitDo and MFi controllers; on Fire TV, with controllers
that Android reports as gamepads. Some generic controllers may map buttons
differently.

**Phone:** drag anywhere to steer, tap anywhere to fire (two fingers work).
Tilt steering can be turned off in Settings (gear, top right). On iPhone,
Safari asks for motion-sensor permission on the first tap.

Every shot needs its own press: holding fire never auto-fires.

## Project layout

```
web/                  the game (open web/index.html directly, no build step)
  index.html          markup: canvas, touch buttons, settings dialog, help panel
  css/style.css
  js/util.js          clamp, score formatting, safe localStorage
  js/config.js        platform detection, playfield layout, gameplay tuning
  js/sprites.js       pixel art as character rows, rasterized at startup
  js/audio.js         Web Audio sound effects (no audio files)
  js/tilt.js          device-orientation steering and iOS permission
  js/input.js         keyboard, gamepads, touch and Fire TV bridge → actions
  js/settings.js      persisted settings and the settings dialog
  js/swarm.js         enemy formation, dive attacks, scoring
  js/game.js          game rules and state machine (no DOM access)
  js/render.js        draws the game state on the canvas
  js/main.js          wiring, canvas sizing, fullscreen, frame loop
  fonts/              Press Start 2P (SIL Open Font License)
  icons/
android/              Fire TV / Android TV WebView wrapper (Java, no Gradle)
macos/                .app bundle template for the Mac download
tools/
  bundle.py           inlines web/ into one self-contained HTML file
  build-all.sh        builds everything into dist/
  render-art.js       renders icons and the Fire TV banner from the game sprite
  finish-art.py       shrinks the rendered PNGs and builds macos/icon.icns
tests/e2e.js          Playwright checks for desktop, phone, tilt and Fire TV
.github/workflows/    pages.yml publishes web/ to GitHub Pages on every push to main;
                      release.yml attaches the downloads to each published release
```

The scripts are plain (non-module) scripts sharing a `StellarSwarm`
namespace, so the game also runs from `file://` (the Mac app) and from
Android assets, where browsers refuse ES modules.

`Game` holds the rules and never touches the DOM; `Renderer` only draws;
`Input` turns every device into the same press/held queries. Tuning numbers
(ship and shot speed, shots on screen, lives) live in `config.js`.

## Building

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

## Testing

```bash
npm install
npm test
```

runs the Playwright checks against both the source and the bundled file
(`npm test` expects `tools/build-all.sh` to have run first).

## Installing

- **Computer:** play at <https://marioruggieri.github.io/stellar-swarm/>, or open
  `web/index.html` in Safari, Chrome or Firefox.
- **Mac app:** download `StellarSwarm-mac.zip` from the
  [latest release](https://github.com/MarioRuggieri/stellar-swarm/releases/latest) and unzip it;
  first launch with right-click → Open (the app is unsigned).
- **iPhone:** open <https://marioruggieri.github.io/stellar-swarm/> in Safari → Share →
  *Add to Home Screen* to play fullscreen with tilt steering.
- **Fire TV:** enable *Install unknown apps* for Downloader, then enter
  `https://github.com/MarioRuggieri/stellar-swarm/releases/latest/download/StellarSwarm.apk`.

## License

Copyright (C) 2026 Mario Ruggieri.

Stellar Swarm is free software under the
[GNU Affero General Public License v3.0 or later](LICENSE). You may use,
study, modify and share it, including commercially, as long as anyone who
receives a copy, or plays a modified version over a network, can get the
complete source code under the same license.

## Credits

Font: [Press Start 2P](https://fonts.google.com/specimen/Press+Start+2P) by
CodeMan38, SIL Open Font License 1.1 (`web/fonts/PressStart2P-OFL.txt`).
The font keeps its own license; the AGPL applies to everything else.
