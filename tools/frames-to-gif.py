#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Turns dist/gif-frames/*.png into docs/images/gameplay.gif and shrinks the
screenshots (run tools/render-readme-art.js first)."""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
FRAMES = sorted((ROOT / "dist" / "gif-frames").glob("*.png"))
OUT = ROOT / "docs" / "images"
GIF_SIZE = (960, 540)  # half of 1920x1080: still sharp, pixel-perfect 2x of the 480x270 playfield
COLORS = 32  # the game uses a small fixed palette

if not FRAMES:
    raise SystemExit("frames-to-gif: no frames, run tools/render-readme-art.js first")

frames = [Image.open(f).convert("RGB").resize(GIF_SIZE, Image.NEAREST) for f in FRAMES]
palette = frames[len(frames) // 2].quantize(colors=COLORS, method=Image.Quantize.MEDIANCUT)
gif = [f.quantize(palette=palette, dither=Image.Dither.NONE) for f in frames]
gif[0].save(OUT / "gameplay.gif", save_all=True, append_images=gif[1:], duration=67, loop=0, optimize=True)
print(f"gif: docs/images/gameplay.gif ({(OUT / 'gameplay.gif').stat().st_size // 1024} KB, {len(gif)} frames)")

# screenshots use the game's flat colours; the banner has a gradient, so keep it true colour
shots = {"screenshot-desktop.png": GIF_SIZE, "screenshot-boss.png": GIF_SIZE, "screenshot-phone.png": None, "banner.png": None}
for name, size in shots.items():
    path = OUT / name
    image = Image.open(path).convert("RGB")
    if size:
        image = image.resize(size, Image.NEAREST)
    if name != "banner.png":
        image = image.quantize(colors=64, dither=Image.Dither.NONE)
    image.save(path, optimize=True)
    print(f"png: docs/images/{name} ({path.stat().st_size // 1024} KB)")
