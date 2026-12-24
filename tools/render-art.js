// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Renders every icon and the Fire TV banner from the game's own sprite and font,
 * so the artwork always matches the game.
 *
 *   node tools/render-art.js
 *
 * Writes android/res/drawable/{banner,icon}.png, web/icons/*.png and
 * dist/icon-1024.png; then run tools/finish-art.py.
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const root = path.resolve(__dirname, '..');

/** Draws into a canvas of the given size and returns PNG bytes. */
async function render(page, width, height, scene) {
  const dataUrl = await page.evaluate(
    async ([w, h, kind]) => {
      await document.fonts.load('16px "Press Start 2P"');
      const queen = StellarSwarm.sprites.buildSprites().enemies.queen[0];
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      const bg = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.7);
      bg.addColorStop(0, '#2a1c5c');
      bg.addColorStop(1, '#07031a');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = false;
      const drawQueen = (cx, cy, scale) =>
        ctx.drawImage(queen, Math.round(cx - (queen.width * scale) / 2), Math.round(cy - (queen.height * scale) / 2), queen.width * scale, queen.height * scale);

      if (kind === 'icon') {
        drawQueen(w / 2, h / 2, Math.floor((w * 0.7) / queen.width));
      } else {
        ctx.fillStyle = '#17102f';
        ctx.strokeStyle = '#3a2a72';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(56, 52, 76, 76, 14);
        ctx.fill();
        ctx.stroke();
        drawQueen(94, 90, 5);
        ctx.font = '16px "Press Start 2P"';
        ctx.textBaseline = 'middle';
        [['STELLAR', '#ffd23f', 76], ['SWARM', '#8a5bff', 102]].forEach(([text, color, y]) => {
          ctx.fillStyle = '#1a0f3a';
          ctx.fillText(text, 149, y + 1);
          ctx.fillStyle = color;
          ctx.fillText(text, 148, y);
        });
      }
      return c.toDataURL('image/png');
    },
    [width, height, scene]
  );
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('file://' + path.join(root, 'web', 'index.html') + '#desktop');
  const outputs = [
    ['android/res/drawable/banner.png', 320, 180, 'banner'],
    ['android/res/drawable/icon.png', 192, 192, 'icon'],
    ['web/icons/icon-192.png', 192, 192, 'icon'],
    ['web/icons/apple-touch-icon.png', 180, 180, 'icon'],
    ['dist/icon-1024.png', 1024, 1024, 'icon'],
  ];
  fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
  for (const [file, w, h, kind] of outputs) {
    fs.writeFileSync(path.join(root, file), await render(page, w, h, kind));
    console.log('art: ' + file);
  }
  await browser.close();
})();
