// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Renders the README artwork from the real game:
 *   docs/images/banner.png            title banner
 *   docs/images/gameplay.gif          short desktop gameplay clip (needs tools/frames-to-gif.py)
 *   docs/images/screenshot-desktop.png
 *   docs/images/screenshot-boss.png
 *   docs/images/screenshot-phone.png
 *   docs/images/capsule-{rapid,twin,shield,laser,bomb,slow,life}.png
 *
 *   node tools/render-readme-art.js && python3 tools/frames-to-gif.py
 *
 * Time and randomness are replaced by deterministic versions, and a tiny
 * autopilot plays, so every run produces the same images.
 */
const { chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');

const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'docs', 'images');
const framesDir = path.join(root, 'dist', 'gif-frames');
const gameUrl = 'file://' + path.join(root, 'web', 'index.html');

/** Runs before the game loads: seeded Math.random and a manual frame clock. */
function deterministicClock() {
  let seed = 20261224;
  Math.random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let now = 0;
  let queue = [];
  window.requestAnimationFrame = (cb) => queue.push(cb);
  window.stepFrames = (count) => {
    for (let i = 0; i < count; i++) {
      now += 1000 / 60;
      const callbacks = queue;
      queue = [];
      callbacks.forEach((cb) => cb(now));
    }
  };
}

/** Steers player 1 towards the nearest threat and fires steadily. */
function installAutopilot() {
  const { game, input } = StellarSwarm.app;
  let frame = 0;
  window.autopilot = () => {
    frame++;
    const ship = game.players[0];
    input.held.delete('ArrowLeft');
    input.held.delete('ArrowRight');
    if (!ship || !ship.alive) return;
    const enemies = game.swarm.enemies;
    const diver = enemies.filter((e) => e.state === 'dive' && e.y > 40).sort((a, b) => b.y - a.y)[0];
    let targetX = ship.x;
    if (diver) {
      // dodge divers that are close, otherwise line up under them
      targetX = diver.y > ship.y - 50 ? diver.x + (diver.x < ship.x ? 40 : -40) : diver.x;
    } else if (game.boss && game.boss.fighting) {
      targetX = game.boss.x;
    } else if (enemies.length) {
      targetX = enemies[Math.floor(frame / 90) % enemies.length].x;
    }
    if (targetX < ship.x - 3) input.held.add('ArrowLeft');
    if (targetX > ship.x + 3) input.held.add('ArrowRight');
    if (frame % 14 === 0) input.addPress('Space');
  };
}

async function openGame(browser, contextOptions, hash) {
  const context = await browser.newContext(contextOptions);
  await context.addInitScript(deterministicClock);
  const page = await context.newPage();
  await page.goto(gameUrl + (hash || ''));
  await page.evaluate(() => document.fonts.load('8px "Press Start 2P"'));
  await page.evaluate(installAutopilot);
  return page;
}

/** Advances the game, running the autopilot before every frame. */
async function play(page, frames) {
  await page.evaluate((n) => {
    for (let i = 0; i < n; i++) {
      window.autopilot();
      window.stepFrames(1);
    }
  }, frames);
}

/** Plays on until the ship is alive and not blinking, so the screenshot shows it. */
async function playUntilShipVisible(page) {
  for (let i = 0; i < 600; i++) {
    const ready = await page.evaluate(() => {
      const { game } = StellarSwarm.app;
      const ship = game.players[0];
      return game.mode === 'play' && ship.alive && ship.invulnerable <= 0;
    });
    if (ready) return;
    await play(page, 6);
  }
}

async function canvasPng(page, file) {
  const dataUrl = await page.evaluate(() => document.getElementById('game').toDataURL('image/png'));
  fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
}

async function renderBanner(page) {
  const dataUrl = await page.evaluate(() => {
    const sprites = StellarSwarm.sprites.buildSprites();
    const W = 1280;
    const H = 360;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    const bg = ctx.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, W * 0.6);
    bg.addColorStop(0, '#24184f');
    bg.addColorStop(1, '#05020f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    const colors = ['#ffffff', '#7dff8a', '#39d5ff', '#ff5bd6', '#ffd23f'];
    for (let i = 0; i < 220; i++) {
      ctx.fillStyle = colors[i % colors.length];
      ctx.globalAlpha = 0.35 + Math.random() * 0.65;
      const size = Math.random() < 0.15 ? 3 : 2;
      ctx.fillRect(Math.floor(Math.random() * W), Math.floor(Math.random() * H), size, size);
    }
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = false;
    const draw = (img, x, y, scale) =>
      ctx.drawImage(img, Math.round(x - (img.width * scale) / 2), Math.round(y - (img.height * scale) / 2), img.width * scale, img.height * scale);

    // a small swarm across the top
    const row = ['firefly', 'blueFirefly', 'wasp', 'queen', 'wasp', 'blueFirefly', 'firefly'];
    row.forEach((type, i) => draw(sprites.enemies[type][i % 2], W / 2 + (i - 3) * 92, 70 + (type === 'queen' ? -6 : 0), 5));

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '64px "Press Start 2P"';
    [['STELLAR SWARM', '#ffd23f']].forEach(([text, color]) => {
      ctx.fillStyle = '#3a1d0a';
      ctx.fillText(text, W / 2 + 5, 190 + 5);
      ctx.fillStyle = color;
      ctx.fillText(text, W / 2, 190);
    });
    ctx.font = '18px "Press Start 2P"';
    ctx.fillStyle = '#39d5ff';
    ctx.fillText('AN ORIGINAL 80s-STYLE ARCADE SHOOTER', W / 2, 252);

    draw(sprites.ships[0], W / 2 - 40, 312, 4);
    draw(sprites.ships[1], W / 2 + 40, 312, 4);
    ctx.fillStyle = '#ffd23f';
    ctx.fillRect(W / 2 - 40 - 2, 262, 4, 18);
    ctx.fillStyle = '#7dff8a';
    ctx.fillRect(W / 2 + 40 - 2, 270, 4, 18);
    return c.toDataURL('image/png');
  });
  fs.writeFileSync(path.join(outDir, 'banner.png'), Buffer.from(dataUrl.split(',')[1], 'base64'));
}

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  fs.rmSync(framesDir, { recursive: true, force: true });
  fs.mkdirSync(framesDir, { recursive: true });
  const browser = await chromium.launch();

  // desktop: banner, screenshot and GIF frames
  const desktop = await openGame(browser, { viewport: { width: 1920, height: 1080 } }, '#desktop');
  await renderBanner(desktop);
  await desktop.evaluate(() => StellarSwarm.app.game.startGame(1));
  await play(desktop, 60 * 6); // let the swarm settle and the attacks begin
  for (let i = 0; i < 72; i++) {
    await play(desktop, 4); // 15 fps
    await canvasPng(desktop, path.join(framesDir, String(i).padStart(3, '0') + '.png'));
  }
  await playUntilShipVisible(desktop);
  await canvasPng(desktop, path.join(outDir, 'screenshot-desktop.png'));

  // boss stage (stage 3), mid-fight
  await desktop.evaluate(() => {
    const { game } = StellarSwarm.app;
    game.stage = 3;
    game.startStage(true);
    const ship = game.players[0];
    ship.alive = true; // it may have been shot down just before the switch
    ship.invulnerable = 999;
  });
  await play(desktop, 60 * 9);
  await desktop.evaluate(() => (StellarSwarm.app.game.players[0].invulnerable = 0)); // stop the blink
  await play(desktop, 1);
  await canvasPng(desktop, path.join(outDir, 'screenshot-boss.png'));

  // power-up capsule icons for the README controls section
  for (const type of ['rapid', 'twin', 'shield', 'laser', 'bomb', 'slow', 'life']) {
    const icon = await desktop.evaluate((t) => {
      const c = document.createElement('canvas');
      c.width = 56;
      c.height = 56;
      const r = new StellarSwarm.Renderer(c, { width: 14, height: 14, scale: 4 }, StellarSwarm.sprites.buildSprites(), {});
      r.ctx.setTransform(4, 0, 0, 4, 0, 0);
      r.ctx.imageSmoothingEnabled = false;
      r.drawCapsule(t, 7, 7);
      return c.toDataURL('image/png');
    }, type);
    fs.writeFileSync(path.join(outDir, 'capsule-' + type + '.png'), Buffer.from(icon.split(',')[1], 'base64'));
  }

  // phone
  const phone = await openGame(browser, Object.assign({}, devices['iPhone 12']));
  await phone.evaluate(() => StellarSwarm.app.game.startGame(1));
  await play(phone, 60 * 9);
  await playUntilShipVisible(phone);
  await canvasPng(phone, path.join(outDir, 'screenshot-phone.png'));

  await browser.close();
  console.log('readme art: ' + outDir + ' (+ GIF frames in dist/gif-frames)');
})();
