#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Shrinks the PNGs written by tools/render-art.js and builds macos/icon.icns."""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PNGS = [
    "android/res/drawable/banner.png",
    "android/res/drawable/icon.png",
    "web/icons/icon-192.png",
    "web/icons/apple-touch-icon.png",
]

for name in PNGS:
    path = ROOT / name
    Image.open(path).convert("RGB").quantize(colors=48).save(path, optimize=True)
    print(f"png: {name} ({path.stat().st_size // 1024} KB)")

# Pillow writes every icns size up to the source size: start from 256 px to keep the file small
icon = Image.open(ROOT / "dist" / "icon-1024.png").convert("RGB").resize((256, 256), Image.NEAREST)
icon.quantize(colors=48).convert("RGBA").save(ROOT / "macos" / "icon.icns")
print(f"icns: macos/icon.icns ({(ROOT / 'macos' / 'icon.icns').stat().st_size // 1024} KB)")
