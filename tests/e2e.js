// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * End-to-end checks in headless Chromium (Playwright).
 *
 *   node tests/e2e.js [page]        page defaults to web/index.html
 *   SCREENSHOTS=dir node tests/e2e.js   also saves screenshots
 *
 * Exits non-zero if any check fails or the page logs an error.
 */
const { chromium, devices } = require('playwright');
const path = require('path');
const assert = require('assert');

const page = process.argv[2] || 'web/index.html';
const url = 'file://' + path.resolve(__dirname, '..', page);
const shotsDir = process.env.SCREENSHOTS;

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push(['PASS', name]);
  } catch (err) {
    results.push(['FAIL', name + ': ' + err.message]);
  }
}

async function open(browser, contextOptions, hash) {
  const context = await browser.newContext(contextOptions);
  const tab = await context.newPage();
  tab.errors = [];
  tab.on('pageerror', (e) => tab.errors.push(e.message));
  tab.on('console', (m) => m.type() === 'error' && tab.errors.push(m.text()));
  await tab.goto(url + (hash || ''));
  await tab.waitForTimeout(400);
  // count every shot actually fired
  await tab.evaluate(() => {
    const sound = StellarSwarm.app.game.sound;
    const play = sound.play.bind(sound);
    window.shotsFired = 0;
    sound.play = (name) => {
      if (name === 'shot') window.shotsFired++;
      play(name);
    };
  });
  return tab;
}

const state = (tab) =>
  tab.evaluate(() => {
    const { game, layout } = StellarSwarm.app;
    return {
      mode: game.mode,
      paused: game.paused,
      players: game.players.length,
      x: game.players[0] && game.players[0].x,
      layout: [layout.width, layout.height],
      shots: window.shotsFired,
    };
  });

async function screenshot(tab, name) {
  if (shotsDir) await tab.screenshot({ path: path.join(shotsDir, name + '.png') });
}

(async () => {
  const browser = await chromium.launch();
  const pages = [];

  await check('desktop: 16:9 title, 2-player menu, one shot per key press', async () => {
    const tab = await open(browser, { viewport: { width: 1920, height: 1080 } });
    pages.push(tab);
    await screenshot(tab, 'desktop-title');
    assert.deepStrictEqual((await state(tab)).layout, [480, 270]);
    await tab.keyboard.press('ArrowDown');
    await tab.keyboard.press('Enter');
    await tab.waitForTimeout(2600);
    let s = await state(tab);
    assert.strictEqual(s.players, 2, 'two players');
    assert.strictEqual(s.mode, 'play');
    // holding fire must not auto-fire
    const before = s.shots;
    await tab.keyboard.down('Space');
    await tab.waitForTimeout(800);
    await tab.keyboard.up('Space');
    s = await state(tab);
    assert.strictEqual(s.shots - before, 1, 'held key fired ' + (s.shots - before) + ' shots');
    await tab.keyboard.press('KeyP');
    await tab.waitForTimeout(100);
    assert.strictEqual((await state(tab)).paused, true, 'P pauses');
    await screenshot(tab, 'desktop-paused');
  });

  await check('phone: tall portrait field, no 2-player menu, two-finger taps all fire', async () => {
    const tab = await open(browser, Object.assign({}, devices['iPhone 12']));
    pages.push(tab);
    await screenshot(tab, 'phone-title');
    let s = await state(tab);
    assert.strictEqual(s.layout[0], 224);
    assert.ok(s.layout[1] > 288, 'height ' + s.layout[1]); // taller than the minimum: fills the screen
    const box = await tab.locator('#game').boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height * 0.8;
    await tab.touchscreen.tap(cx, cy);
    await tab.waitForTimeout(2600);
    s = await state(tab);
    assert.strictEqual(s.players, 1, 'phones are single player');
    assert.strictEqual(s.mode, 'play');

    // finger 1 steers, finger 2 taps six times a second for four seconds
    // (synthetic pointer events: CDP touch emulation cannot lift one finger alone)
    const startShots = s.shots;
    const startX = s.x;
    const pointer = (type, id, x, y) =>
      tab.evaluate(
        ([t, i, px, py]) =>
          document.getElementById('game').dispatchEvent(
            new PointerEvent(t, { pointerId: i, pointerType: 'touch', clientX: px, clientY: py, bubbles: true, cancelable: true, isPrimary: i === 1 })
          ),
        [type, id, x, y]
      );
    await pointer('pointerdown', 1, cx, cy);
    const taps = 24;
    for (let i = 0; i < taps; i++) {
      await pointer('pointermove', 1, cx + Math.min(60, (i + 1) * 3), cy);
      await pointer('pointerdown', 2, cx, box.y + 60);
      await tab.waitForTimeout(40);
      await pointer('pointerup', 2, cx, box.y + 60);
      await tab.waitForTimeout(127);
    }
    await pointer('pointerup', 1, cx + 60, cy);
    await tab.waitForTimeout(300);
    s = await state(tab);
    // +1: the steering finger's own touch also fires
    assert.ok(s.shots - startShots >= taps, 'taps ' + taps + ', shots ' + (s.shots - startShots));
    assert.ok(s.x > startX + 20, 'drag moved the ship (' + startX + ' -> ' + s.x + ')');
    await screenshot(tab, 'phone-play');
  });

  await check('phone: tilt steering, settings dialog persists choices', async () => {
    const tab = await open(browser, Object.assign({}, devices['iPhone 12']));
    pages.push(tab);
    const tilt = (gamma) =>
      tab.evaluate((g) => window.dispatchEvent(Object.assign(new Event('deviceorientation'), { gamma: g, beta: 0 })), gamma);
    await tilt(0);
    const box = await tab.locator('#game').boundingBox();
    await tab.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await tab.waitForTimeout(2500);
    const x0 = (await state(tab)).x;
    for (let i = 0; i < 10; i++) {
      await tilt(-25);
      await tab.waitForTimeout(50);
    }
    const x1 = (await state(tab)).x;
    assert.ok(x1 < x0 - 20, 'tilting left moved the ship left (' + x0 + ' -> ' + x1 + ')');

    await tab.click('#settings-button');
    await tab.waitForTimeout(300);
    assert.strictEqual(await tab.isVisible('#settings'), true, 'dialog open');
    assert.strictEqual((await state(tab)).paused, true, 'opening settings pauses');
    assert.match(await tab.textContent('#tilt-status'), /Tilt active/);
    await screenshot(tab, 'phone-settings');
    await tab.click('label:has(#setting-tilt)');
    await tab.click('label:has(#setting-audio)');
    await tab.click('#settings-close');
    const saved = await tab.evaluate(() => JSON.parse(localStorage.getItem('stellar-swarm.settings')));
    assert.strictEqual(saved.tilt, false);
    assert.strictEqual(saved.audio, false);
  });

  await check('legacy settings and high score are migrated', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await context.addInitScript(() => {
      if (!localStorage.getItem('stellar-swarm.settings')) {
        localStorage.setItem('sciame-hi', '12340');
        localStorage.setItem('sciame-set', JSON.stringify({ gyro: false, sens: 1.5, audio: false }));
      }
    });
    const tab = await context.newPage();
    await tab.goto(url);
    await tab.waitForTimeout(300);
    const r = await tab.evaluate(() => ({ hi: StellarSwarm.app.game.highScore, settings: StellarSwarm.app.settings.values }));
    assert.strictEqual(r.hi, 12340);
    assert.deepStrictEqual(r.settings, { tilt: false, tiltSensitivity: 1.5, audio: false });
    await context.close();
  });

  await check('Fire TV: native bridge starts, steers two ships, pauses with Start', async () => {
    const tab = await open(browser, {
      viewport: { width: 960, height: 540 },
      userAgent: 'Mozilla/5.0 (Linux; Android 9; AFTMM) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36 StellarSwarmTV',
    });
    pages.push(tab);
    const key = (action, player) =>
      tab.evaluate(([a, p]) => {
        window.nativeKey(a, true, p);
        window.nativeKey(a, false, p);
      }, [action, player]);
    assert.strictEqual(await tab.evaluate(() => window.nativeIsInGame()), false);
    await key('down', 0);
    await key('start', 0);
    await tab.waitForTimeout(2500);
    let s = await state(tab);
    assert.strictEqual(s.players, 2);
    assert.strictEqual(s.mode, 'play');
    assert.strictEqual(s.paused, false, 'Start must not also pause');
    const x2 = await tab.evaluate(() => StellarSwarm.app.game.players[1].x);
    await tab.evaluate(() => window.nativeKey('right', true, 1));
    await tab.waitForTimeout(300);
    await tab.evaluate(() => window.nativeKey('right', false, 1));
    assert.ok((await tab.evaluate(() => StellarSwarm.app.game.players[1].x)) > x2 + 20, 'player 2 moved');
    await key('fire', 1);
    await tab.waitForTimeout(100);
    await key('start', 0);
    await tab.waitForTimeout(100);
    s = await state(tab);
    assert.strictEqual(s.paused, true);
    assert.strictEqual(await tab.evaluate(() => window.nativeIsInGame()), true);
    await screenshot(tab, 'firetv-paused');
  });

  pages.forEach((tab) => tab.errors.forEach((e) => results.push(['FAIL', 'page error: ' + e])));
  await browser.close();
  results.forEach(([status, name]) => console.log(status + '  ' + name));
  const failed = results.filter(([status]) => status === 'FAIL').length;
  console.log(failed ? failed + ' failed' : 'all ' + results.length + ' checks passed');
  process.exit(failed ? 1 : 0);
})();
