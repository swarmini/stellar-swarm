// SPDX-License-Identifier: AGPL-3.0-or-later
'use strict';

const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  setup,
  seedRandom,
  restoreRandom,
  fakeInput,
  fakeSound,
  fakeSettings,
  fakeTilt,
  fakeHaptics,
} = require('./helpers/browser');

afterEach(restoreRandom);

describe('sprites', () => {
  const colours = (canvas) => new Set(canvas.context.pixels.map((p) => p.color));

  test('every sprite is rasterized from the palette', () => {
    const { SS } = setup();
    const sprites = SS.sprites.buildSprites();
    assert.equal(sprites.ships.length, 2);
    ['queen', 'wasp', 'firefly', 'blueFirefly'].forEach((type) => assert.equal(sprites.enemies[type].length, 2, type));
    assert.equal(sprites.bosses.length, SS.Boss.DESIGNS.length);
    assert.equal(sprites.bossFlash.length, 2);
    const ship = sprites.ships[0];
    assert.equal(ship.width, 15);
    assert.equal(ship.height, 12);
    const palette = new Set(Object.values(SS.sprites.PALETTE));
    colours(ship).forEach((c) => assert.ok(palette.has(c), c));
    assert.ok(ship.context.pixels.length > 40);
  });

  test('the boss sprite is symmetric (mirrored halves) and 31x17', () => {
    const { SS } = setup();
    const boss = SS.sprites.buildSprites().bosses[0][0];
    assert.equal(boss.width, 31);
    assert.equal(boss.height, 17);
    const pixels = new Map(boss.context.pixels.map((p) => [p.x + ',' + p.y, p.color]));
    pixels.forEach((color, key) => {
      const [x, y] = key.split(',').map(Number);
      assert.equal(pixels.get(30 - x + ',' + y), color, 'mirror of ' + key);
    });
  });

  test('colour swaps: two different ships, a different scheme per boss, a white hit flash', () => {
    const { SS } = setup();
    const sprites = SS.sprites.buildSprites();
    const P = SS.sprites.PALETTE;
    assert.ok(colours(sprites.ships[0]).has(P.m), 'player 1: magenta details');
    assert.ok(!colours(sprites.ships[0]).has(P.r));
    assert.ok(colours(sprites.ships[1]).has(P.g), 'player 2: green');
    assert.ok(!colours(sprites.ships[1]).has(P.w));
    const schemes = sprites.bosses.map((frames) => [...colours(frames[0])].sort().join());
    assert.equal(new Set(schemes).size, schemes.length, 'every boss looks different');
    assert.deepEqual([...colours(sprites.bossFlash[0])], [P.e]);
    assert.equal(sprites.bossFlash[0].context.pixels.length, sprites.bosses[0][0].context.pixels.length, 'same silhouette');
  });

  test('without boss designs loaded, one default boss sprite is built', () => {
    const { SS } = setup();
    delete SS.Boss;
    assert.equal(SS.sprites.buildSprites().bosses.length, 1);
  });
});

describe('Renderer', () => {
  /** A real game and renderer on a fake canvas. */
  function scene(options = {}) {
    seedRandom(5);
    const { SS, browser } = setup();
    const platform = { phone: !!options.phone, touch: !!options.phone, native: false };
    const layout = SS.config.createLayout(platform, { width: 390, height: 664 });
    const tuning = SS.config.createTuning(platform);
    const settings = fakeSettings(options.settings);
    const game = new SS.Game({ layout, tuning, input: fakeInput(), sound: fakeSound(), tilt: fakeTilt(), settings, haptics: fakeHaptics() });
    const canvas = browser.document.elements.game;
    const renderer = new SS.Renderer(canvas, layout, SS.sprites.buildSprites(), SS.config.createPrompts(platform));
    const ctx = canvas.getContext('2d');
    const draw = () => {
      ctx.calls.length = 0;
      renderer.draw(game);
      return ctx.calls;
    };
    const texts = () => draw().filter(([name]) => name === 'fillText').map(([, args]) => args[0]);
    return { SS, game, renderer, ctx, draw, texts, layout };
  }

  test('title screen: logo, score table, power-up legend and the 1/2 player menu', () => {
    const { texts, game } = scene();
    game.time = 0.75; // the "PRESS ENTER" line is visible on odd half-seconds
    const lines = texts();
    ['STELLAR', 'SWARM', 'SCORE TABLE', '1 PLAYER', '2 PLAYERS', 'PRESS ENTER OR START', 'EXTRA LIFE AT 5000 POINTS'].forEach((t) =>
      assert.ok(lines.includes(t), t)
    );
    assert.ok(lines.some((t) => t.startsWith('ESCORTS FIRST')));
    ['R', 'T', 'S', 'L', 'B', 'Z', '+'].forEach((letter) => assert.ok(lines.includes(letter), 'capsule ' + letter));
    game.menuIndex = 1;
    assert.ok(texts().includes('2 PLAYERS'));
  });

  test('phone title: drag hint, auto-fire notice, tap to start; tilt hint only when on', () => {
    const phone = scene({ phone: true });
    phone.game.time = 0.75;
    const lines = phone.texts();
    ['DRAG TO MOVE', 'AUTO-FIRE IS ON', 'TAP TO START', 'CATCH POWER-UPS', 'EXTRA LIFE 5000 PTS'].forEach((t) => assert.ok(lines.includes(t), t));
    assert.ok(!lines.includes('1 PLAYER'));
    const tilt = scene({ phone: true, settings: { tilt: true } });
    assert.ok(tilt.texts().includes('TILT OR DRAG TO MOVE'));
    tilt.game.tuning.autoFire = false;
    assert.ok(tilt.texts().includes('TAP TO FIRE'));
  });

  test('in play: enemies, ships, shots, capsules, effects and the HUD', () => {
    const { game, draw, texts, SS } = scene();
    game.startGame(1);
    game.setMode(SS.MODE.PLAY);
    game.banner = '';
    const p = game.players[0];
    p.shots.push({ x: 10, y: 10, vx: 0, laser: false }, { x: 20, y: 20, vx: 0, laser: true });
    p.shield = true;
    p.rapid = 2;
    p.twin = 1;
    p.laserTime = 5;
    game.slowTime = 5;
    game.effects.flash = 0.2;
    game.enemyShots.push({ x: 50, y: 50, vx: 0, vy: 1 });
    game.powerUps.capsules.push({ type: 'life', x: 30, y: 30, age: 0 }, { type: 'rapid', x: 40, y: game.layout.height - 5, age: 0 });
    game.effects.explode(60, 60, ['#fff'], 3, 10);
    game.effects.popups.push({ x: 0, y: 0, age: 0, text: 'TWIN!', color: '#fff' }, { x: 0, y: 0, age: 1.25, text: 'OLD', color: '#fff' });
    game.swarm.enemies[0].state = 'dive';
    game.swarm.enemies[0].angle = 0.3;
    const calls = draw();
    const count = (name) => calls.filter(([n]) => n === name).length;
    assert.ok(count('drawImage') > game.swarm.count, 'every enemy and the ship');
    assert.ok(count('rotate') >= 1, 'diving enemies are rotated');
    assert.ok(count('arc') >= 3, 'shield and capsules');
    const lines = texts();
    ['1UP', 'HIGH SCORE', 'STAGE 1', 'TWIN!'].forEach((t) => assert.ok(lines.includes(t), t));
    assert.ok(!lines.includes('OLD'), 'popups disappear before they are removed');
    assert.ok(lines.includes('2') && lines.includes('1'), 'power-up levels in the status bar');
  });

  test('the ship blinks while invulnerable and shows its ready shot only when armed', () => {
    const { game, draw, SS } = scene();
    game.startGame(1);
    game.setMode(SS.MODE.PLAY);
    const p = game.players[0];
    p.invulnerable = 1;
    game.time = 0.1; // blink(12): floor(1.2) is odd, so the ship is hidden
    const hidden = draw().filter(([n]) => n === 'drawImage').length;
    game.time = 0;
    const shown = draw().filter(([n]) => n === 'drawImage').length;
    assert.equal(shown, hidden + 1);
    game.setMode(SS.MODE.CLEAR);
    assert.doesNotThrow(() => draw());
  });

  test('banners: STAGE n, STAGE CLEAR, GAME OVER, PAUSED', () => {
    const { game, texts, SS } = scene();
    game.startGame(1);
    assert.ok(texts().includes('STAGE 1'));
    game.setMode(SS.MODE.CLEAR);
    game.banner = 'STAGE CLEAR!';
    assert.ok(texts().includes('STAGE CLEAR!'));
    game.endGame();
    game.modeTime = 3;
    game.time = 0.75;
    const over = texts();
    assert.ok(over.includes('GAME OVER'));
    assert.ok(over.includes('PRESS ENTER'));
    game.setMode(SS.MODE.PLAY);
    game.paused = true;
    const paused = texts();
    assert.ok(paused.includes('PAUSED'));
    assert.ok(paused.includes('P / START TO RESUME'));
  });

  test('phone overlays talk about tapping', () => {
    const { game, texts, SS } = scene({ phone: true });
    game.startGame(1);
    game.setMode(SS.MODE.PLAY);
    game.paused = true;
    assert.ok(texts().includes('TAP TO RESUME'));
    game.paused = false;
    game.endGame();
    game.modeTime = 3;
    game.time = 0.75;
    assert.ok(texts().includes('TAP TO CONTINUE'));
  });

  test('co-op HUD: 2UP score, reserves on both sides, centred stage, sound off', () => {
    const { game, texts, SS } = scene();
    game.startGame(2);
    game.setMode(SS.MODE.PLAY);
    game.sound.muted = true;
    game.players[1].rapid = 1;
    game.players[1].shield = true;
    const lines = texts();
    assert.ok(lines.includes('2UP'));
    assert.ok(lines.includes('SOUND OFF'));
    const solo = scene();
    solo.game.startGame(1);
    solo.game.sound.muted = true;
    assert.ok(solo.texts().includes('SOUND OFF'));
  });

  test('dead ships show no power-up status; expiring power-ups blink', () => {
    const { game, draw, SS } = scene();
    game.startGame(1);
    game.setMode(SS.MODE.PLAY);
    const p = game.players[0];
    p.rapid = 3;
    p.alive = false;
    p.respawnTimer = 9;
    assert.doesNotThrow(() => draw());
    p.alive = true;
    p.laserTime = 1;
    game.slowTime = 1;
    game.time = 0;
    assert.doesNotThrow(() => draw());
  });

  test('boss stage: WARNING with the boss name, then the boss and its health bar', () => {
    const { game, texts, draw, SS } = scene();
    game.startGame(1);
    game.stage = 3;
    game.startStage(true);
    game.time = 0.4; // blink(3): floor(1.2) is odd, so WARNING! is shown
    const intro = texts();
    assert.ok(intro.includes('WARNING!'));
    assert.ok(intro.includes('HIVE MOTHER'));
    assert.ok(intro.includes('BOSS STAGE'));

    game.setMode(SS.MODE.PLAY);
    game.banner = '';
    game.boss.state = 'fight';
    game.boss.y = 60;
    const fillRects = () => draw().filter(([n]) => n === 'fillRect').length;
    const withBar = fillRects();
    assert.ok(draw().some(([n, a]) => n === 'drawImage' && a.length === 5), 'boss drawn scaled');

    game.boss.hp = 1; // enraged: the bar blinks red
    game.boss.hitFlash = 0.05;
    assert.doesNotThrow(() => draw());

    game.boss.state = 'enter';
    assert.ok(fillRects() < withBar, 'no health bar while entering');
    game.boss.state = 'dying';
    game.time = 0.1; // blink(16): floor(1.6) is odd, so the breaking-up boss is hidden
    assert.ok(!draw().some(([n, a]) => n === 'drawImage' && a.length === 5));
    game.time = 0;
    assert.ok(draw().some(([n, a]) => n === 'drawImage' && a.length === 5));
    game.boss.state = 'done';
    assert.ok(!draw().some(([n, a]) => n === 'drawImage' && a.length === 5));
  });
});
