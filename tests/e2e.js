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
const { pageUrl, openGame } = require('../tools/lib/game-page');

const url = pageUrl(process.argv[2] || 'web/index.html');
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
  const tab = await openGame(browser, { url, hash, context: contextOptions });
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
    await tab.waitForTimeout(4000);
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

  await check('phone: tall field, single player, auto-fire without touching, drag steers', async () => {
    const tab = await open(browser, Object.assign({}, devices['iPhone 12']));
    pages.push(tab);
    await screenshot(tab, 'phone-title');
    let s = await state(tab);
    assert.strictEqual(s.layout[0], 176); // narrow logical width = big sprites on screen
    assert.ok(s.layout[1] > 240, 'height ' + s.layout[1]); // taller than the minimum: fills the screen
    const box = await tab.locator('#game').boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height * 0.8;
    await tab.touchscreen.tap(cx, cy);
    await tab.waitForTimeout(2600);
    s = await state(tab);
    assert.strictEqual(s.players, 1, 'phones are single player');
    assert.strictEqual(s.mode, 'play');

    // no touches at all: the ship keeps firing on its own, slowly at first
    const before = s.shots;
    await tab.waitForTimeout(3000);
    s = await state(tab);
    const fired = s.shots - before;
    assert.ok(fired >= 3 && fired <= 7, 'auto-fire shots in 3 s: ' + fired);

    // one finger drags the ship
    const startX = s.x;
    const pointer = (type, x) =>
      tab.evaluate(
        ([t, px, py]) =>
          document.getElementById('game').dispatchEvent(
            new PointerEvent(t, { pointerId: 1, pointerType: 'touch', clientX: px, clientY: py, bubbles: true, cancelable: true, isPrimary: true })
          ),
        [type, x, cy]
      );
    await pointer('pointerdown', cx);
    for (let i = 1; i <= 10; i++) {
      await pointer('pointermove', cx + i * 6);
      await tab.waitForTimeout(30);
    }
    await pointer('pointerup', cx + 60);
    await tab.waitForTimeout(100);
    assert.ok((await state(tab)).x > startX + 20, 'drag moved the ship');
    await screenshot(tab, 'phone-play');
  });

  await check('phone: power-ups speed up fire, add twin shots and a shield', async () => {
    const tab = await open(browser, Object.assign({}, devices['iPhone 12']));
    pages.push(tab);
    const box = await tab.locator('#game').boundingBox();
    await tab.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await tab.waitForTimeout(3200);
    const rate = async () => {
      const a = (await state(tab)).shots;
      await tab.waitForTimeout(3000);
      return (await state(tab)).shots - a;
    };
    // the check plays in real time: keep the ship alive so a hit cannot take the power-ups away
    await tab.evaluate(() => (StellarSwarm.app.game.players[0].invulnerable = 1e9));
    const slow = await rate();
    // drop capsules right onto the ship
    await tab.evaluate(() => {
      const { game } = StellarSwarm.app;
      const p = game.players[0];
      ['rapid', 'rapid', 'rapid', 'twin', 'shield'].forEach((type, i) =>
        game.powerUps.capsules.push({ type, x: p.x, y: p.y - 2 - i, age: 0 })
      );
    });
    await tab.waitForTimeout(300);
    const p = await tab.evaluate(() => {
      const pl = StellarSwarm.app.game.players[0];
      return { rapid: pl.rapid, twin: pl.twin, shield: pl.shield };
    });
    assert.deepStrictEqual(p, { rapid: 3, twin: 1, shield: true });
    const fast = await rate();
    assert.ok(fast >= slow * 1.4, 'volleys per 3 s: ' + slow + ' -> ' + fast);
    const twin = await tab
      .waitForFunction(() => StellarSwarm.app.game.players[0].shots.length >= 2, null, { timeout: 2000 })
      .then(() => true, () => false);
    assert.ok(twin, 'two shots per volley with TWIN');
    await screenshot(tab, 'phone-powered');

    // a hit removes the shield instead of the ship
    const r = await tab.evaluate(() => {
      const { game } = StellarSwarm.app;
      const pl = game.players[0];
      // the ship may already have used its shield in play: give it a fresh one
      pl.alive = true;
      pl.shield = true;
      pl.invulnerable = 0;
      const lives = pl.lives;
      game.killPlayer(pl);
      return { alive: pl.alive, shield: pl.shield, livesLost: lives - pl.lives };
    });
    assert.deepStrictEqual(r, { alive: true, shield: false, livesLost: 0 });
  });

  await check('phone: difficulty adapts (eases after a lost ship, rises after clean stages)', async () => {
    const tab = await open(browser, Object.assign({}, devices['iPhone 12']));
    pages.push(tab);
    const r = await tab.evaluate(() => {
      const { game } = StellarSwarm.app;
      game.startGame(1);
      const start = game.threat;
      const p = game.players[0];
      p.rapid = 2;
      p.twin = 2;
      game.killPlayer(p);
      const afterDeath = game.threat;
      const levels = [p.rapid, p.twin];
      game.difficulty.startStage();
      game.difficulty.tick(20);
      game.difficulty.onStageCleared();
      return { start, afterDeath, afterClean: game.threat, levels };
    });
    assert.ok(r.afterDeath < r.start, 'threat ' + r.start + ' -> ' + r.afterDeath + ' after a death');
    assert.ok(r.afterClean > r.afterDeath, 'threat rises after a quick clean stage');
    assert.deepStrictEqual(r.levels, [1, 1], 'losing a ship costs one level of each upgrade');
  });

  await check('desktop: no auto-fire or adaptive difficulty', async () => {
    const tab = await open(browser, { viewport: { width: 1920, height: 1080 } });
    pages.push(tab);
    const t = await tab.evaluate(() => StellarSwarm.app.tuning);
    assert.strictEqual(t.autoFire, false);
    assert.strictEqual(t.adaptiveDifficulty, false);
    await tab.keyboard.press('Enter');
    await tab.waitForTimeout(3000);
    assert.strictEqual((await state(tab)).shots, 0, 'nothing fires without a key press');
  });

  await check('power-ups: laser pierces, bomb clears divers, slow-mo, extra ship', async () => {
    const tab = await open(browser, { viewport: { width: 1920, height: 1080 } });
    pages.push(tab);
    await tab.keyboard.press('Enter');
    await tab.waitForTimeout(3500);
    const r = await tab.evaluate(() => {
      const { game } = StellarSwarm.app;
      const p = game.players[0];
      const catchIt = (type) => game.collectPowerUp(p, type);

      // laser: one shot fired up a column passes through every enemy in it
      catchIt('laser');
      const column = game.swarm.enemies.filter((e) => e.state === 'formation');
      const target = column[column.length - 1];
      const inColumn = game.swarm.enemies.filter((e) => Math.abs(e.x - target.x) < 3).length;
      const before = game.swarm.count;
      p.shots.push({ x: target.x, y: target.y + 4, vx: 0, laser: true });
      for (let i = 0; i < 40; i++) game.resolveCollisions(), p.shots.forEach((s) => (s.y -= 2));
      const laserKills = before - game.swarm.count;

      // bomb: divers explode and enemy shots vanish
      game.enemyShots.push({ x: 10, y: 10, vx: 0, vy: 10 });
      const dove = game.swarm.enemies.slice(0, 3);
      dove.forEach((e) => (e.state = 'dive'));
      const beforeBomb = game.swarm.count;
      catchIt('bomb');
      const bombKills = beforeBomb - game.swarm.count;

      catchIt('slow');
      const lives = p.lives;
      catchIt('life');
      return { inColumn, laserKills, bombKills, shots: game.enemyShots.length, slow: game.slowTime > 6, lives: p.lives - lives };
    });
    assert.ok(r.inColumn >= 2 && r.laserKills >= 2, 'laser kills ' + r.laserKills + ' of ' + r.inColumn);
    assert.ok(r.bombKills >= 4, 'bomb kills ' + r.bombKills);
    assert.strictEqual(r.shots, 0);
    assert.ok(r.slow);
    assert.strictEqual(r.lives, 1);
    await tab.waitForTimeout(300);
    await screenshot(tab, 'desktop-powerups');
  });

  await check('vibration: phone on each hit, toggle in settings, gamepad rumble, Fire TV bridge', async () => {
    // phone
    const phone = await open(browser, Object.assign({}, devices['Pixel 7']));
    pages.push(phone);
    const phoneResult = await phone.evaluate(() => {
      const calls = [];
      navigator.vibrate = (ms) => calls.push(ms);
      const { game } = StellarSwarm.app;
      game.startGame(1);
      const p = game.players[0];
      const hit = () => {
        game.haptics.lastPulse = [0, 0];
        game.destroyEnemy(game.swarm.enemies[game.swarm.enemies.length - 1], p);
      };
      hit();
      game.settings.set('vibration', false);
      hit();
      game.settings.set('vibration', true);
      return calls;
    });
    assert.strictEqual(phoneResult.length, 1, 'one pulse while on, none while off: ' + phoneResult);
    assert.ok(phoneResult[0] >= 30, 'pulse long enough to feel: ' + phoneResult[0] + ' ms');
    // settings: the test button vibrates and explains the result
    await phone.evaluate(() => {
      window.testCalls = [];
      navigator.vibrate = (ms) => (window.testCalls.push(ms), false); // browser refuses
    });
    await phone.locator('#settings-button').click();
    await phone.locator('#vibration-test').click();
    const test = await phone.evaluate(() => ({ calls: window.testCalls, text: document.getElementById('vibration-status').textContent }));
    assert.deepStrictEqual(test.calls, [200]);
    assert.ok(/refused/.test(test.text), 'status: ' + test.text);

    // desktop with a controller
    const desk = await open(browser, { viewport: { width: 1920, height: 1080 } });
    pages.push(desk);
    const effects = await desk.evaluate(() => {
      const effects = [];
      const pad = {
        index: 0,
        connected: true,
        mapping: 'standard',
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
        vibrationActuator: { playEffect: (type, params) => (effects.push([type, params.strongMagnitude]), Promise.resolve('complete')) },
      };
      navigator.getGamepads = () => [pad];
      const { game, input } = StellarSwarm.app;
      input.pollGamepads();
      game.startGame(1);
      game.destroyEnemy(game.swarm.enemies[game.swarm.enemies.length - 1], game.players[0]);
      return effects;
    });
    assert.strictEqual(effects.length, 1);
    assert.strictEqual(effects[0][0], 'dual-rumble');

    // Fire TV
    const tv = await open(browser, {
      viewport: { width: 960, height: 540 },
      userAgent: 'Mozilla/5.0 (Linux; Android 9; AFTMM) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36 StellarSwarmTV',
    });
    pages.push(tv);
    const tvCalls = await tv.evaluate(() => {
      const calls = [];
      window.StellarSwarmTV = { vibrate: (player, ms) => calls.push([player, ms]) };
      const { game } = StellarSwarm.app;
      game.startGame(2);
      game.destroyEnemy(game.swarm.enemies[game.swarm.enemies.length - 1], game.players[1]);
      return calls;
    });
    assert.deepStrictEqual(tvCalls.map((c) => c[0]), [1], 'player 2 controller rumbles');
  });

  await check('phone: tilt off by default (no sensor use), turned on in settings, choices persist', async () => {
    const tab = await open(browser, Object.assign({}, devices['iPhone 12']));
    pages.push(tab);
    const tilt = (gamma) =>
      tab.evaluate((g) => window.dispatchEvent(Object.assign(new Event('deviceorientation'), { gamma: g, beta: 0 })), gamma);
    // default: tilt is off and the sensor is not even listened to
    let info = await tab.evaluate(() => ({ on: StellarSwarm.app.settings.get('tilt'), listening: StellarSwarm.app.tilt.listening }));
    assert.deepStrictEqual(info, { on: false, listening: false });
    const box = await tab.locator('#game').boundingBox();
    await tab.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await tab.waitForTimeout(2800);
    assert.strictEqual(await tab.evaluate(() => StellarSwarm.app.tilt.listening), false, 'tapping to play does not start the sensor');
    let x0 = (await state(tab)).x;
    for (let i = 0; i < 6; i++) {
      await tilt(-25);
      await tab.waitForTimeout(50);
    }
    assert.ok(Math.abs((await state(tab)).x - x0) < 2, 'tilt ignored while off');

    // turn it on in settings
    await tab.click('#settings-button');
    await tab.waitForTimeout(300);
    assert.strictEqual(await tab.isVisible('#settings'), true, 'dialog open');
    assert.strictEqual((await state(tab)).paused, true, 'opening settings pauses');
    await tab.click('label:has(#setting-tilt)');
    await tilt(0);
    await tab.waitForTimeout(400); // the status line refreshes every 250 ms
    assert.match(await tab.textContent('#tilt-status'), /Tilt active/);
    await screenshot(tab, 'phone-settings');
    await tab.click('label:has(#setting-audio)');
    await tab.click('#settings-close');
    await tab.waitForTimeout(100);
    await tab.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2); // resume
    await tab.waitForTimeout(200);
    x0 = (await state(tab)).x;
    for (let i = 0; i < 10; i++) {
      await tilt(-25);
      await tab.waitForTimeout(50);
    }
    const x1 = (await state(tab)).x;
    assert.ok(x1 < x0 - 20, 'tilting left moved the ship left (' + x0 + ' -> ' + x1 + ')');
    const saved = await tab.evaluate(() => JSON.parse(localStorage.getItem('stellar-swarm.settings')));
    assert.strictEqual(saved.tilt, true);
    assert.strictEqual(saved.audio, false);
  });

  await check('no shots until the formation has flown in (phone and desktop)', async () => {
    for (const options of [Object.assign({}, devices['iPhone 12']), { viewport: { width: 1920, height: 1080 } }]) {
      const tab = await open(browser, options);
      pages.push(tab);
      const r = await tab.evaluate(async () => {
        const { game, input } = StellarSwarm.app;
        game.startGame(1);
        let shotsBeforeSettled = 0;
        let settleTime = 0;
        const start = performance.now();
        while (!game.swarmSettled && performance.now() - start < 8000) {
          input.addPress('Space'); // desktop: try to fire every frame
          shotsBeforeSettled += game.players[0].shots.length;
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
        settleTime = (performance.now() - start) / 1000;
        await new Promise((resolve) => setTimeout(resolve, 1200));
        if (!game.tuning.autoFire) input.addPress('Space');
        await new Promise((resolve) => setTimeout(resolve, 200));
        return { shotsBeforeSettled, settleTime, settled: game.swarmSettled, firedAfter: window.shotsFired, enemies: game.swarm.count };
      });
      assert.ok(r.settled, 'formation settled');
      assert.strictEqual(r.shotsBeforeSettled, 0, 'shots during fly-in');
      assert.ok(r.firedAfter > 0, 'fires once settled');
      assert.ok(r.settleTime < 6, 'settles in ' + r.settleTime.toFixed(1) + ' s');
      console.log('      settle time ' + r.settleTime.toFixed(1) + ' s, enemies ' + r.enemies);
    }
  });

  await check('iPhone: vibration option hidden (no Vibration API), Android: shown', async () => {
    const results = [];
    for (const [dev, noVibrate] of [['iPhone 12', true], ['Pixel 7', false]]) {
      const context = await browser.newContext(devices[dev]);
      if (noVibrate) await context.addInitScript(() => delete Navigator.prototype.vibrate);
      const tab = await context.newPage();
      await tab.goto(url);
      await tab.waitForTimeout(400);
      await tab.locator('#settings-button').tap();
      results.push(await tab.locator('#setting-vibration').isVisible());
      results.push(await tab.locator('#vibration-test').isVisible());
      await context.close();
    }
    assert.deepStrictEqual(results, [false, false, true, true]);
  });

  await check('hosted page reloads into a newer deployment, but not during a game', async () => {
    // serve a stamped copy of web/ the way the GitHub Pages workflow does
    const fs = require('fs');
    const http = require('http');
    const os = require('os');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'swarm-pages-'));
    fs.cpSync(path.resolve(__dirname, '..', 'web'), root, { recursive: true });
    const stamp = (build) => {
      const file = path.join(root, 'index.html');
      const html = fs.readFileSync(file, 'utf8').replace(/<meta name="build" content="[^"]*">/, '<meta name="build" content="' + build + '">');
      fs.writeFileSync(file, html);
      fs.writeFileSync(path.join(root, 'build.txt'), build + '\n');
    };
    stamp('old');
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.txt': 'text/plain', '.png': 'image/png', '.woff2': 'font/woff2' };
    const server = http.createServer((req, res) => {
      const file = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'));
      fs.readFile(file, (err, data) => {
        res.writeHead(err ? 404 : 200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
        res.end(err ? '' : data);
      });
    });
    await new Promise((resolve) => server.listen(0, resolve));
    try {
      const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
      const tab = await context.newPage();
      await tab.goto('http://127.0.0.1:' + server.address().port + '/');
      await tab.waitForTimeout(500);
      const build = () => tab.evaluate(() => document.querySelector('meta[name="build"]').content);
      assert.strictEqual(await build(), 'old');

      // a game is running: a new deployment must not interrupt it
      await tab.evaluate(() => StellarSwarm.app.game.startGame(1));
      stamp('new');
      await tab.waitForTimeout(2100); // checks are at least 2 s apart
      await tab.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await tab.waitForTimeout(800);
      assert.strictEqual(await build(), 'old', 'no reload during a game');

      // back on the title screen: reloads into the new build
      await tab.evaluate(() => StellarSwarm.app.game.setMode(StellarSwarm.MODE.TITLE));
      await tab.waitForURL(/./, { waitUntil: 'load' });
      await tab.waitForTimeout(1200);
      assert.strictEqual(await build(), 'new', 'reloaded into the new build');
      await context.close();
    } finally {
      server.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  await check('saved high score and settings are restored; old settings are brought up to date', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await context.addInitScript(() => {
      if (!sessionStorage.getItem('seeded')) {
        sessionStorage.setItem('seeded', '1');
        localStorage.setItem('stellar-swarm.high-score', '12340');
        localStorage.setItem('stellar-swarm.settings', JSON.stringify({ tilt: false, tiltSensitivity: 1.5, audio: false, version: 2 }));
      }
    });
    const tab = await context.newPage();
    await tab.goto(url);
    await tab.waitForTimeout(300);
    const r = await tab.evaluate(() => ({ hi: StellarSwarm.app.game.highScore, settings: StellarSwarm.app.settings.values }));
    assert.strictEqual(r.hi, 12340);
    assert.deepStrictEqual(r.settings, { tilt: false, tiltSensitivity: 1.5, audio: false, vibration: true, version: 2 });
    await context.close();

    // settings saved before tilt became opt-in: tilt is switched off once
    const older = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await older.addInitScript(() => {
      if (!sessionStorage.getItem('seeded')) {
        sessionStorage.setItem('seeded', '1');
        localStorage.setItem('stellar-swarm.settings', JSON.stringify({ tilt: true, tiltSensitivity: 1, audio: true }));
      }
    });
    const tab2 = await older.newPage();
    await tab2.goto(url);
    await tab2.waitForTimeout(300);
    const v = await tab2.evaluate(() => StellarSwarm.app.settings.values);
    assert.strictEqual(v.tilt, false);
    assert.strictEqual(v.version, 2);
    await older.close();
  });

  await check('a boss fight follows every third stage: it takes hits, attacks, summons, then stage 4 starts', async () => {
    const tab = await open(browser, { viewport: { width: 1920, height: 1080 } });
    pages.push(tab);
    const r = await tab.evaluate(() => {
      const { game } = StellarSwarm.app;
      const B = StellarSwarm.Boss;
      const plan = [1, 2, 3, 4, 5, 6, 9].map((stage) => (B.isBossStage(stage) ? B.numberForStage(stage) : 0));
      game.startGame(1);
      game.stage = 3;
      game.startStage(true);
      return { plan, boss: !!game.boss, formation: game.swarm.count, name: game.boss.name, hp: game.boss.maxHp };
    });
    assert.deepStrictEqual(r.plan, [0, 0, 1, 0, 0, 2, 3]);
    assert.ok(r.boss && r.formation === 0, 'boss stage has no formation');
    assert.strictEqual(r.name, 'HIVE MOTHER');
    await tab.waitForTimeout(6500); // intro and entrance
    await screenshot(tab, 'boss-fight');
    const fight = await tab.evaluate(() => {
      const { game } = StellarSwarm.app;
      const p = game.players[0];
      p.invulnerable = 999;
      const boss = game.boss;
      const before = boss.hp;
      p.shots.push({ x: boss.x, y: boss.y + 2, vx: 0, laser: false });
      game.resolveCollisions();
      return { state: boss.state, damage: before - boss.hp, enemyShots: game.enemyShots.length };
    });
    assert.strictEqual(fight.state, 'fight');
    assert.strictEqual(fight.damage, 1);
    assert.ok(fight.enemyShots > 0, 'boss attacks');

    // later bosses are stronger, summon minions and have more patterns
    const scaling = await tab.evaluate(() => {
      const B = StellarSwarm.Boss;
      const layout = StellarSwarm.app.layout;
      const a = new B(layout, 1, 1);
      const c = new B(layout, 5, 1);
      const minions = [];
      c.state = 'fight';
      for (let i = 0; i < 12; i++) c.attack({ minions: 0, target: () => null, fire: () => {}, summon: (t) => minions.push(t) });
      return { hp: [a.maxHp, c.maxHp], speed: [a.bulletSpeed, c.bulletSpeed], name: c.name, summoned: minions.length > 0, patterns: c.patterns({ minions: 0 }).length };
    });
    assert.ok(scaling.hp[1] > scaling.hp[0] && scaling.speed[1] > scaling.speed[0]);
    assert.strictEqual(scaling.name, 'HIVE MOTHER MK II');
    assert.ok(scaling.summoned);
    assert.strictEqual(scaling.patterns, 4);

    // defeat: stage clears and moves on to stage 4
    await tab.evaluate(() => {
      const { game } = StellarSwarm.app;
      game.damageBoss(game.players[0], game.boss.hp);
    });
    await tab.waitForTimeout(6000);
    const after = await tab.evaluate(() => ({ stage: StellarSwarm.app.game.stage, boss: StellarSwarm.app.game.boss }));
    assert.strictEqual(after.stage, 4);
    assert.strictEqual(after.boss, null);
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
