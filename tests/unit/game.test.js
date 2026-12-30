// SPDX-License-Identifier: AGPL-3.0-or-later
'use strict';

const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  setup,
  seedRandom,
  fixedRandom,
  restoreRandom,
  fakeInput,
  fakeSound,
  fakeSettings,
  fakeTilt,
  fakeHaptics,
} = require('./helpers/browser');

afterEach(restoreRandom);

const DT = 1 / 60;

/**
 * A real Game with fake input, sound, tilt, settings and haptics.
 * @param {object} [options]
 * @param {boolean} [options.phone]
 * @param {number} [options.players] start a game with this many players
 * @param {object} [options.storage] initial localStorage
 */
function makeGame(options = {}) {
  seedRandom(options.seed || 7);
  const { SS, browser } = setup({ storage: options.storage });
  const platform = { phone: !!options.phone, touch: !!options.phone, native: false };
  const layout = SS.config.createLayout(platform, { width: 390, height: 664 });
  const tuning = Object.assign(SS.config.createTuning(platform), options.tuning);
  const input = fakeInput();
  const sound = fakeSound();
  const settings = fakeSettings(options.settings);
  const tilt = fakeTilt(options.steering);
  const haptics = options.noHaptics ? undefined : fakeHaptics();
  const game = new SS.Game({ layout, tuning, input, sound, tilt, settings, haptics });
  if (options.players) game.startGame(options.players);
  const step = (frames = 1, dt = DT) => {
    for (let i = 0; i < frames; i++) {
      game.update(dt);
      input.endFrame();
    }
  };
  return { SS, browser, game, input, sound, settings, tilt, haptics, layout, tuning, step };
}

/** Starts play with the formation parked, so ships may fire at once. */
function playing(options) {
  const env = makeGame(Object.assign({ players: 1 }, options));
  const { game, SS } = env;
  game.swarm.enemies.forEach((e) => (e.state = 'formation'));
  game.swarmSettled = true;
  game.setMode(SS.MODE.PLAY);
  game.banner = '';
  game.launchTimer = 999; // no dives unless a test asks for them
  return env;
}

/** Puts a single enemy at (x, y). */
function onlyEnemy(env, type, x, y, state) {
  const e = env.game.swarm.summon(type, x, y, 1);
  env.game.swarm.enemies = [e];
  e.state = state || 'formation';
  e.fireTimer = 99;
  return e;
}

describe('Game: title screen', () => {
  test('starts on the title screen, not in a game', () => {
    const { game } = makeGame();
    assert.equal(game.mode, 'title');
    assert.equal(game.isInGame(), false);
    assert.equal(game.twoPlayer, false);
    assert.ok(game.effects.stars.length === 150);
    assert.equal(makeGame({ phone: true }).game.effects.stars.length, 70);
  });

  test('desktop: choose 1 or 2 players with the arrows, digits or the controller', () => {
    const { game, input, sound, step } = makeGame();
    input.menuMoved = true;
    step();
    assert.equal(game.menuIndex, 1);
    assert.deepEqual(sound.played, ['menu']);
    input.presses.add('Digit1');
    step();
    assert.equal(game.menuIndex, 0);
    input.presses.add('Digit2');
    step();
    assert.equal(game.menuIndex, 1);
    input.confirmPressed = true;
    step();
    assert.equal(game.players.length, 2);
    assert.equal(game.twoPlayer, true);
    assert.equal(game.isInGame(), true);
  });

  test('phone: always one player', () => {
    const { game, input, step } = makeGame({ phone: true });
    game.menuIndex = 1;
    input.menuMoved = true;
    input.drag = 30;
    step();
    assert.equal(game.menuIndex, 0);
    assert.equal(input.drag, 0, 'drags on the title screen are thrown away');
    input.confirmPressed = true;
    step();
    assert.equal(game.players.length, 1);
  });

  test('stars drift, slower on the title screen, and wrap at the bottom', () => {
    const { game } = makeGame();
    const star = game.effects.stars[0];
    star.y = 10;
    star.speed = 20;
    game.update(1);
    assert.equal(star.y, 22, 'title screen: 0.6 of the speed');
    star.y = game.layout.height - 1;
    game.effects.update(1, false);
    assert.equal(star.y, 0);
  });
});

describe('Game: stages', () => {
  test('starting a game: stage 1, ships at home, sensor calibrated, STAGE 1 banner', () => {
    const { game, tilt, sound, layout } = makeGame({ players: 1 });
    assert.equal(game.stage, 1);
    assert.equal(game.mode, 'ready');
    assert.equal(game.banner, 'STAGE 1');
    assert.equal(game.players[0].x, layout.width / 2);
    assert.equal(game.players[0].y, layout.height - layout.shipBottom);
    assert.equal(game.players[0].lives, 3);
    assert.equal(tilt.calibrated, 1);
    assert.ok(sound.played.includes('gameStart'));
    assert.ok(game.swarm.count > 0);
    assert.equal(game.boss, null);
  });

  test('two players start side by side', () => {
    const { game, layout } = makeGame({ players: 2 });
    assert.equal(game.players[0].x, layout.width * 0.38);
    assert.equal(game.players[1].x, layout.width * 0.62);
    assert.equal(game.players[1].label, '2UP');
  });

  test('READY lasts 2.2 s, then the stage is played', () => {
    const { game, step } = makeGame({ players: 1 });
    step(120);
    assert.equal(game.mode, 'ready');
    step(20);
    assert.equal(game.mode, 'play');
    assert.equal(game.banner, '');
  });

  test('clearing the formation shows STAGE CLEAR, then the next stage starts', () => {
    const { game, sound, step } = playing();
    game.swarm.enemies = [];
    step();
    assert.equal(game.mode, 'clear');
    assert.equal(game.banner, 'STAGE CLEAR!');
    assert.ok(sound.played.includes('stageClear'));
    step(150);
    assert.equal(game.stage, 2);
    assert.equal(game.mode, 'ready');
    assert.equal(game.banner, 'STAGE 2');
  });

  test('a boss fight comes after stages 3, 6, 9...: 1, 2, 3, boss, 4, 5, 6, boss, 7', () => {
    const { game, step } = makeGame({ players: 1 });
    const sequence = [];
    for (let i = 0; i < 9; i++) {
      sequence.push(game.boss ? 'boss ' + game.boss.number : String(game.stage));
      // clear the current stage
      game.setMode('play');
      game.swarm.enemies = [];
      if (game.boss) game.boss.state = 'done';
      step(); // STAGE CLEAR
      step(Math.round(2.5 / DT)); // next stage starts
    }
    assert.deepEqual(sequence, ['1', '2', '3', 'boss 1', '4', '5', '6', 'boss 2', '7']);
  });

  test('the boss fight is an extra stage with no formation and its own banner', () => {
    const { game, sound } = makeGame({ players: 1 });
    assert.equal(game.boss, null, 'stage 3 itself is a normal stage');
    game.stage = 3;
    game.startStage();
    assert.equal(game.boss, null);
    assert.ok(game.swarm.count > 0);
    game.startStage(true);
    assert.equal(game.stage, 3, 'the stage number does not change');
    assert.equal(game.swarm.count, 0);
    assert.equal(game.banner, 'BOSS STAGE');
    assert.equal(game.boss.name, 'HIVE MOTHER');
    assert.equal(game.boss.maxHp, 36);
    assert.ok(sound.played.includes('bossWarning'));
  });

  test('bosses are weaker on phones and tougher in co-op', () => {
    const phone = makeGame({ phone: true, players: 1 });
    phone.game.stage = 3;
    phone.game.startStage(true);
    assert.equal(phone.game.boss.maxHp, Math.round(36 * 0.8));
    const coop = makeGame({ players: 2 });
    coop.game.stage = 6;
    coop.game.startStage(true);
    assert.equal(coop.game.boss.maxHp, Math.round(60 * 1.5));
  });

  test('a boss stage clears only once the boss has finished exploding', () => {
    const { game, step } = playing();
    game.stage = 3;
    game.startStage(true);
    game.setMode('play');
    game.boss.state = 'fight';
    game.boss.y = game.layout.bossY;
    step();
    assert.equal(game.mode, 'play', 'an empty swarm is not enough');
    game.boss.state = 'done';
    step();
    assert.equal(game.mode, 'clear');
  });

  test('enemies launch attacks during play and the dive sound plays', () => {
    const { game, sound, step } = playing();
    game.launchTimer = 0;
    step();
    assert.ok(game.swarm.countDiving() > 0);
    assert.ok(sound.played.includes('dive'));
    assert.ok(game.launchTimer > 0);
  });

  test('no attacks are launched while every ship is down', () => {
    const { game, step } = playing();
    game.players[0].alive = false;
    game.players[0].respawnTimer = 99;
    game.launchTimer = 0;
    step();
    assert.equal(game.swarm.countDiving(), 0);
  });

  test('attacks come faster late in a stage and in co-op', () => {
    const { game } = playing();
    fixedRandom(1);
    const full = game.nextLaunchDelay();
    assert.ok(Math.abs(full - (2.4 - 0.14) * 1.3) < 1e-9);
    game.swarm.enemies = game.swarm.enemies.slice(0, 8);
    assert.ok(game.nextLaunchDelay() <= 0.9 * 1.3 + 1e-9);
    game.swarm.enemies = game.swarm.enemies.slice(0, 3);
    assert.ok(Math.abs(game.nextLaunchDelay() - 0.4 * 1.3) < 1e-9);
    const coop = playing({ players: 2 });
    fixedRandom(1);
    assert.ok(Math.abs(coop.game.nextLaunchDelay() - full * 0.8) < 1e-9);
  });

  test('phone difficulty adapts: the threat follows the skill', () => {
    const { game } = makeGame({ phone: true, players: 1 });
    game.stage = 4;
    game.difficulty.skill = 1.5;
    assert.equal(game.threat, 6);
    const desktop = makeGame({ players: 1 });
    desktop.game.stage = 4;
    desktop.game.difficulty.skill = 1.5;
    assert.equal(desktop.game.threat, 4);
  });
});

describe('Game: ship movement', () => {
  test('left/right at ship speed, kept inside the margins', () => {
    const { game, input, step, layout } = playing();
    const p = game.players[0];
    input.held.left = true;
    step(30);
    assert.ok(Math.abs(p.x - (layout.width / 2 - 100)) < 1e-6);
    step(200);
    assert.equal(p.x, 9);
    input.held.left = false;
    input.held.right = true;
    step(400);
    assert.equal(p.x, layout.width - 9);
  });

  test('dragging moves player 1', () => {
    const { game, input, step } = playing({ phone: true });
    const x = game.players[0].x;
    input.drag = 12;
    step();
    assert.equal(game.players[0].x, x + 12);
  });

  test('tilt steers player 1 only when turned on, scaled by the sensitivity', () => {
    const off = playing({ phone: true, steering: 1 });
    const x0 = off.game.players[0].x;
    off.step();
    assert.equal(off.game.players[0].x, x0);
    const on = playing({ phone: true, steering: -1, settings: { tilt: true, tiltSensitivity: 1.5 } });
    on.step(6);
    assert.ok(Math.abs(on.game.players[0].x - (x0 - 140 * 1.5 * 0.1)) < 1e-6);
  });

  test('ships do not move during STAGE CLEAR', () => {
    const { game, input, step } = playing();
    game.setMode('clear');
    const x = game.players[0].x;
    input.held.right = true;
    step();
    assert.equal(game.players[0].x, x);
  });

  test('onResize puts the ships back at the bottom and keeps stars on screen', () => {
    const { game, layout } = playing({ phone: true });
    layout.height = 250;
    game.effects.stars[0].y = 299;
    game.onResize();
    assert.equal(game.players[0].y, 250 - layout.shipBottom);
    assert.equal(game.effects.stars[0].y, 249);
  });
});

describe('Game: shooting', () => {
  test('no shots until the formation has flown in', () => {
    const { game, input, step } = makeGame({ players: 1 });
    input.fire[0] = 1;
    step();
    assert.equal(game.players[0].shots.length, 0);
    assert.equal(game.swarmSettled, false);
    step(400);
    assert.equal(game.swarmSettled, true);
    input.fire[0] = 1;
    step();
    assert.equal(game.players[0].shots.length, 1);
  });

  test('desktop: one shot per press, never while a button is just held', () => {
    const { game, input, step, sound } = playing();
    input.fire[0] = 1;
    step();
    step(10);
    const p = game.players[0];
    assert.equal(p.shots.length, 1);
    assert.equal(sound.played.filter((s) => s === 'shot').length, 1);
    assert.equal(p.shots[0].laser, false);
  });

  test('shots fly up at 300 px/s (faster with RAPID) and vanish at the top', () => {
    const { game, step } = playing();
    const p = game.players[0];
    p.shots.push({ x: 100, y: 200, vx: 0, laser: false });
    step(6);
    assert.ok(Math.abs(p.shots[0].y - 170) < 1e-6);
    p.rapid = 5;
    step(6);
    assert.ok(Math.abs(p.shots[0].y - 128) < 1e-6);
    step(60);
    assert.equal(p.shots.length, 0);
  });

  test('spread shots leaving the sides are removed', () => {
    const { game, step, layout } = playing();
    const p = game.players[0];
    p.shots.push({ x: 1, y: 200, vx: -600, laser: false }, { x: layout.width - 1, y: 200, vx: 600, laser: false });
    step(1);
    assert.equal(p.shots.length, 0);
  });

  test('a press made while every slot is busy fires as soon as one frees up', () => {
    const { game, input, step } = playing();
    const p = game.players[0];
    for (let i = 0; i < 6; i++) p.shots.push({ x: 100, y: 20 + i, vx: 0, laser: false });
    input.fire[0] = 1;
    step();
    assert.equal(p.shots.length, 6);
    assert.equal(p.queuedShots, 1);
    p.shots.length = 5;
    step();
    assert.equal(p.queuedShots, 0);
    assert.equal(p.shots.length, 6);
  });

  test('a waiting press expires after 0.4 s; at most 3 presses wait', () => {
    const { game, input, step } = playing();
    const p = game.players[0];
    for (let i = 0; i < 6; i++) p.shots.push({ x: 100, y: 200, vx: 0, laser: false });
    input.fire[0] = 5;
    step();
    assert.equal(p.queuedShots, 3);
  });

  test('queued presses are dropped when the wait runs out', () => {
    const { game, input } = playing();
    const p = game.players[0];
    game.swarmSettled = false; // nothing can fire
    input.fire[0] = 2;
    game.updatePlayer(p, DT, 0);
    input.endFrame();
    assert.equal(p.queuedShots, 2);
    game.updatePlayer(p, 0.5, 0);
    assert.equal(p.queuedShots, 0);
  });

  test('TWIN fires two parallel shots, then three; the shot limit counts volleys', () => {
    const { SS, game, input, step } = playing();
    const p = game.players[0];
    p.twin = 2;
    input.fire[0] = 1;
    step();
    assert.equal(p.shots.length, 3);
    assert.ok(SS.hasShotSlot(p, game.tuning));
    p.shots = new Array(18).fill(0).map(() => ({ x: 100, y: 100, vx: 0 }));
    assert.equal(SS.hasShotSlot(p, game.tuning), false, '6 volleys of 3');
    p.rapid = 1;
    assert.equal(SS.hasShotSlot(p, game.tuning), true, 'RAPID raises the limit on desktop');
  });

  test('LASER shots are marked and play the laser sound; the laser runs out', () => {
    const { game, input, step, sound } = playing();
    const p = game.players[0];
    p.laserTime = 0.05;
    input.fire[0] = 1;
    step();
    assert.equal(p.shots[0].laser, true);
    assert.ok(sound.played.includes('laser'));
    step(5);
    assert.ok(p.laserTime <= 0);
  });

  test('phone: the ship fires by itself, faster with RAPID', () => {
    const { SS, game, step } = playing({ phone: true });
    const p = game.players[0];
    game.swarm.enemies = [];
    game.mode = 'ready'; // stay out of STAGE CLEAR
    step(Math.round(0.61 / DT) + 1);
    assert.equal(p.shots.length, 2, 'first volley at once, the next after 0.6 s');
    const fast = playing({ phone: true });
    fast.game.swarm.enemies = [];
    fast.game.mode = 'ready';
    fast.game.players[0].rapid = 5;
    fast.step(Math.round(0.61 / DT) + 1);
    // count volleys fired (early shots may already have left the screen)
    assert.equal(fast.sound.played.filter((s) => s === 'shot').length, 4, 'every 0.16 s');
    const full = { shots: new Array(24), rapid: 5, twin: 0 };
    assert.equal(SS.hasShotSlot(full, game.tuning), false, 'phones: RAPID does not raise the limit');
  });

  test('dead ships do not fire and lose their queued presses', () => {
    const { game, input, step } = playing();
    const p = game.players[0];
    p.alive = false;
    p.respawnTimer = 99;
    p.queuedShots = 2;
    input.fire[0] = 1;
    step();
    assert.equal(p.shots.length, 0);
    assert.equal(p.queuedShots, 0);
  });
});

describe('Game: hits and scoring', () => {
  test('a shot destroys an enemy: points, sound, debris and a vibration', () => {
    const env = playing();
    const { game, haptics, sound } = env;
    const e = onlyEnemy(env, 'wasp', 100, 100);
    game.players[0].shots.push({ x: 100, y: 102, vx: 0, laser: false });
    game.resolveCollisions();
    assert.equal(game.swarm.count, 0);
    assert.equal(game.players[0].score, 25);
    assert.equal(game.players[0].shots.length, 0);
    assert.ok(sound.played.includes('enemyHit'));
    assert.ok(game.effects.particles.length > 0);
    assert.deepEqual(haptics.pulses, [[0, 'hit']]);
    assert.equal(e.dead, true);
  });

  test('queens give a stronger vibration and a popup when hit diving', () => {
    const env = playing();
    const e = onlyEnemy(env, 'queen', 100, 100, 'dive');
    e.escortsShot = 2;
    env.game.players[0].shots.push({ x: 100, y: 100, vx: 0 });
    env.game.resolveCollisions();
    assert.deepEqual(env.haptics.pulses, [[0, 'big']]);
    assert.equal(env.game.players[0].score, 300);
    assert.equal(env.game.effects.popups[0].text, '300');
    assert.ok(env.sound.played.includes('queenHit'));
  });

  test('LASER shots go through enemies', () => {
    const env = playing();
    onlyEnemy(env, 'firefly', 100, 100);
    env.game.players[0].shots.push({ x: 100, y: 100, vx: 0, laser: true });
    env.game.resolveCollisions();
    assert.equal(env.game.players[0].shots.length, 1);
  });

  test('a shot that misses keeps flying', () => {
    const env = playing();
    onlyEnemy(env, 'firefly', 100, 100);
    env.game.players[0].shots.push({ x: 120, y: 100, vx: 0 });
    env.game.resolveCollisions();
    assert.equal(env.game.players[0].shots.length, 1);
    assert.equal(env.game.swarm.count, 1);
  });

  test('without haptics the game still runs', () => {
    const env = playing({ noHaptics: true });
    onlyEnemy(env, 'wasp', 100, 100);
    env.game.players[0].shots.push({ x: 100, y: 100, vx: 0 });
    assert.doesNotThrow(() => env.game.resolveCollisions());
  });

  test('extra life at 5000 points, then every 10000', () => {
    const { game, sound } = playing();
    const p = game.players[0];
    game.addScore(p, 4990);
    assert.equal(p.lives, 3);
    game.addScore(p, 10);
    assert.equal(p.lives, 4);
    assert.equal(p.nextExtraLife, 15000);
    assert.ok(sound.played.includes('extraLife'));
    assert.equal(game.effects.popups.at(-1).text, 'EXTRA LIFE!');
  });

  test('a big bonus that passes two extra-life marks gives two lives at once', () => {
    const { game } = playing();
    const p = game.players[0];
    game.addScore(p, 16000); // passes 5000 and 15000
    assert.equal(p.lives, 5);
    assert.equal(p.nextExtraLife, 25000);
  });

  test('the high score follows the best score', () => {
    const { game } = playing({ storage: { 'stellar-swarm.high-score': '1000' } });
    assert.equal(game.highScore, 1000);
    game.addScore(game.players[0], 500);
    assert.equal(game.highScore, 1000);
    game.addScore(game.players[0], 600);
    assert.equal(game.highScore, 1100);
  });

  test('high score: loaded from storage; anything but a whole, non-negative number counts as 0', () => {
    assert.equal(makeGame({ storage: { 'stellar-swarm.high-score': '12340' } }).game.highScore, 12340);
    assert.equal(makeGame({ storage: { 'stellar-swarm.high-score': '"abc"' } }).game.highScore, 0);
    for (const bad of ['-5', '1.5', '1e300']) {
      assert.equal(makeGame({ storage: { 'stellar-swarm.high-score': bad } }).game.highScore, 0, bad);
    }
    assert.equal(makeGame().game.highScore, 0);
  });
});

describe('Game: losing ships', () => {
  test('an enemy shot destroys the ship: a life, a power-up level, and the skill drop', () => {
    const env = playing({ phone: true });
    const { game, sound } = env;
    const p = game.players[0];
    p.rapid = 2;
    p.twin = 1;
    game.enemyShots.push({ x: p.x, y: p.y, vx: 0, vy: 0 });
    game.resolveCollisions();
    assert.equal(p.alive, false);
    assert.equal(p.lives, 2);
    assert.equal(p.reserve, 2);
    assert.deepEqual([p.rapid, p.twin], [1, 0]);
    assert.ok(game.difficulty.skill < 1);
    assert.equal(game.enemyShots.length, 0);
    assert.ok(sound.played.includes('playerHit'));
  });

  test('ships cannot be hit while invulnerable, nor outside of play', () => {
    const { game } = playing();
    const p = game.players[0];
    p.invulnerable = 1;
    game.enemyShots.push({ x: p.x, y: p.y, vx: 0, vy: 0 });
    game.resolveCollisions();
    assert.equal(p.alive, true);
    p.invulnerable = 0;
    game.setMode('ready');
    game.resolveCollisions();
    assert.equal(p.alive, true);
  });

  test('the shield takes the hit instead of the ship', () => {
    const { game, sound } = playing();
    const p = game.players[0];
    p.shield = true;
    game.enemyShots.push({ x: p.x, y: p.y, vx: 0, vy: 0 });
    game.resolveCollisions();
    assert.equal(p.alive, true);
    assert.equal(p.shield, false);
    assert.equal(p.invulnerable, 1);
    assert.ok(sound.played.includes('shieldHit'));
  });

  test('a diving enemy that rams the ship is destroyed with it', () => {
    const env = playing();
    const p = env.game.players[0];
    onlyEnemy(env, 'wasp', p.x + 3, p.y, 'dive');
    env.game.resolveCollisions();
    assert.equal(env.game.swarm.count, 0);
    assert.equal(p.alive, false);
    assert.equal(p.score, 60);
  });

  test('killing a ship that is already down does nothing', () => {
    const { game } = playing();
    const p = game.players[0];
    game.killPlayer(p);
    game.killPlayer(p);
    assert.equal(p.lives, 2);
  });

  test('solo: the ship returns once the divers have gone, with a short READY!', () => {
    const env = playing();
    const { game, step } = env;
    const p = game.players[0];
    game.killPlayer(p);
    const diver = game.swarm.enemies[0];
    game.swarm.launch(diver, 0, 1);
    step(Math.round(2.3 / DT));
    assert.equal(p.alive, false, 'waits while an enemy is diving');
    diver.state = 'formation';
    game.enemyShots.push({ x: 0, y: 0, vx: 0, vy: 0 });
    step();
    assert.equal(p.alive, true);
    assert.equal(game.mode, 'ready');
    assert.equal(game.banner, 'READY!');
    assert.equal(game.enemyShots.length, 0);
    assert.equal(p.invulnerable > 0, true);
  });

  test('solo on a boss stage: also a short READY! before the fight goes on', () => {
    const { game, step } = playing();
    game.stage = 3;
    game.startStage(true);
    game.setMode('play');
    game.boss.state = 'fight';
    game.boss.y = game.layout.bossY;
    game.killPlayer(game.players[0]);
    step(Math.round(2.3 / DT));
    assert.equal(game.players[0].alive, true);
    assert.equal(game.mode, 'ready');
  });

  test('co-op: a lost ship comes back after the delay while the game goes on', () => {
    const { game, step } = playing({ players: 2 });
    const p = game.players[1];
    game.killPlayer(p);
    step(Math.round(2.3 / DT));
    assert.equal(p.alive, true);
    assert.equal(game.mode, 'play');
    assert.ok(p.invulnerable > 2);
  });

  test('co-op: a player with no ships left is OUT, the other plays on', () => {
    const { game, step } = playing({ players: 2 });
    const p = game.players[1];
    p.lives = 1;
    game.killPlayer(p);
    assert.equal(game.effects.popups.at(-1).text, '2UP OUT');
    step(200);
    assert.equal(p.eliminated, true);
    assert.equal(game.mode, 'play');
  });

  test('game over when every player is out; the high score is saved', () => {
    const { game, step, browser } = playing();
    const p = game.players[0];
    game.addScore(p, 1234);
    p.lives = 1;
    game.killPlayer(p);
    step();
    assert.equal(game.mode, 'over');
    assert.equal(browser.window.localStorage.data['stellar-swarm.high-score'], '1234');
  });

  test('after game over, confirming (after 2 s) goes back to a clean title screen', () => {
    const { game, input, step } = playing();
    game.stage = 3;
    game.startStage(true);
    game.players[0].lives = 0;
    game.players[0].alive = false;
    game.enemyShots.push({ x: 0, y: 0, vx: 0, vy: 0 });
    step();
    assert.equal(game.mode, 'over');
    input.confirmPressed = true;
    step();
    assert.equal(game.mode, 'over', 'presses in the first 2 s are ignored');
    step(130);
    input.confirmPressed = true;
    step();
    assert.equal(game.mode, 'title');
    assert.deepEqual(game.players, []);
    assert.equal(game.swarm.count, 0);
    assert.deepEqual(game.enemyShots, []);
    assert.equal(game.boss, null, 'the boss of the last stage does not linger');
  });
});

describe('Game: power-ups', () => {
  test('catching a capsule applies it with a popup and a sound', () => {
    const { game, sound } = playing();
    const p = game.players[0];
    game.collectPowerUp(p, 'twin');
    assert.equal(p.twin, 1);
    assert.equal(game.effects.popups.at(-1).text, 'TWIN!');
    assert.ok(sound.played.includes('powerUp'));
  });

  test('capsules fall during play and are caught by flying into them', () => {
    const { game, step } = playing();
    const p = game.players[0];
    game.powerUps.capsules.push({ type: 'rapid', x: p.x, y: p.y - 3, age: 0 });
    step();
    assert.equal(p.rapid, 1);
  });

  test('destroyed enemies may drop capsules', () => {
    const env = playing();
    fixedRandom(0);
    const e = onlyEnemy(env, 'queen', 100, 100);
    env.game.destroyEnemy(e, env.game.players[0]);
    assert.equal(env.game.powerUps.capsules.length, 1);
  });

  test('SLOW-MO slows the swarm and its shots, not the ships', () => {
    const { game, step } = playing();
    game.collectPowerUp(game.players[0], 'slow');
    assert.equal(game.slowTime, 7);
    game.enemyShots.push({ x: 50, y: 10, vx: 0, vy: 100 });
    step(6);
    assert.ok(Math.abs(game.enemyShots[0].y - (10 + 100 * 0.1 * 0.45)) < 1e-6);
  });

  test('BOMB: divers explode (at least four enemies), enemy shots vanish, the screen flashes', () => {
    const env = playing();
    const { game, haptics } = env;
    const before = game.swarm.count;
    game.swarm.launch(game.swarm.enemies[0], 0, 1);
    game.enemyShots.push({ x: 1, y: 1, vx: 0, vy: 0 });
    game.collectPowerUp(game.players[0], 'bomb');
    assert.equal(game.swarm.count, before - 4);
    assert.equal(game.enemyShots.length, 0);
    assert.equal(game.effects.flash, 0.35);
    assert.deepEqual(haptics.pulses, [[0, 'big']], 'one strong pulse, not one per enemy');
    env.step(30);
    assert.ok(game.effects.flash <= 0);
  });

  test('BOMB on a boss takes 10% of its health', () => {
    const { game } = playing();
    game.stage = 3;
    game.startStage(true);
    game.boss.state = 'fight';
    game.collectPowerUp(game.players[0], 'bomb');
    assert.equal(game.boss.hp, 36 - 4);
  });
});

describe('Game: boss fights', () => {
  function bossFight(options) {
    const env = playing(options);
    const { game } = env;
    game.stage = 3;
    game.startStage(true);
    game.setMode('play');
    game.swarmSettled = true;
    game.boss.state = 'fight';
    game.boss.y = game.layout.bossY;
    return env;
  }

  test('the boss flies in; ships can fire once it is in place', () => {
    const env = playing();
    const { game, step } = env;
    game.stage = 3;
    game.startStage(true);
    step(30);
    assert.equal(game.swarmSettled, false);
    step(400);
    assert.equal(game.boss.state, 'fight');
    assert.equal(game.swarmSettled, true);
  });

  test('a shot on the boss deals 1 damage (laser 2) and scores 10 per point of damage', () => {
    const { game, sound, haptics } = bossFight();
    const p = game.players[0];
    const boss = game.boss;
    p.shots.push({ x: boss.x, y: boss.y, vx: 0, laser: false }, { x: boss.x, y: boss.y, vx: 0, laser: true });
    game.resolveCollisions();
    assert.equal(boss.hp, boss.maxHp - 3);
    assert.equal(p.score, 30);
    assert.equal(p.shots.length, 0, 'even laser shots stop on the boss');
    assert.ok(sound.played.includes('bossHit'));
    assert.equal(haptics.pulses.length, 2);
  });

  test('shots cannot hurt the boss while it is entering', () => {
    const { game } = bossFight();
    game.boss.state = 'enter';
    const p = game.players[0];
    p.shots.push({ x: game.boss.x, y: game.boss.y, vx: 0 });
    game.resolveCollisions();
    assert.equal(game.boss.hp, game.boss.maxHp);
    assert.equal(p.shots.length, 1);
    game.damageBoss(p, 5);
    assert.equal(game.boss.hp, game.boss.maxHp);
  });

  test('defeating the boss: its minions explode, a big bonus, two power-ups', () => {
    const { game, sound, haptics } = bossFight({ noHaptics: false });
    const p = game.players[0];
    game.swarm.summon('wasp', 50, 80, 1);
    game.swarm.summon('wasp', 90, 80, 1);
    game.enemyShots.push({ x: 0, y: 0, vx: 0, vy: 0 });
    game.damageBoss(p, game.boss.hp);
    assert.equal(game.boss.state, 'dying');
    assert.equal(game.swarm.count, 0);
    assert.equal(game.enemyShots.length, 0);
    assert.equal(game.powerUps.capsules.length, 2);
    assert.ok(game.effects.popups.some((x) => x.text === 'BOSS DOWN!'));
    assert.ok(game.effects.popups.some((x) => x.text === '1000'));
    assert.ok(p.score >= 1000);
    assert.ok(sound.played.includes('bomb'));
    assert.deepEqual(haptics.pulses.at(-1), [0, 'big']);
  });

  test('without haptics, defeating the boss still works', () => {
    const { game } = bossFight({ noHaptics: true });
    assert.doesNotThrow(() => game.damageBoss(game.players[0], 999));
  });

  test('the breakup sets off explosions until the boss is done', () => {
    const { game, step } = bossFight();
    game.damageBoss(game.players[0], 999);
    game.effects.particles = [];
    step(30);
    assert.ok(game.effects.particles.length > 0);
    step(120);
    assert.equal(game.boss.state, 'done');
    assert.equal(game.mode, 'clear');
  });

  test('the boss attacks the ships, and calls in minions that dive', () => {
    const { game, step } = bossFight();
    game.players[0].invulnerable = 999;
    game.boss.number = 2;
    step(Math.round(10 / DT));
    assert.ok(game.enemyShots.length > 0 || game.swarm.count > 0);
    const env = bossFight();
    env.game.players[0].invulnerable = 999;
    env.game.boss.patterns = () => ['summon'];
    env.game.boss.lastPattern = '';
    env.game.boss.attackTimer = 0;
    env.step();
    assert.equal(env.game.swarm.count, 2);
    assert.ok(env.game.swarm.enemies.every((e) => e.summoned));
    env.game.boss.patterns = () => ['burst'];
    env.game.boss.attack({});
    env.step(30);
    assert.ok(env.game.enemyShots.length > 0, 'the burst aims at the ship');
  });
});

describe('Game: pause, sound and vibration', () => {
  test('pause freezes the game; tapping or pause again resumes', () => {
    const { game, input, step } = playing();
    input.pausePressed = true;
    step();
    assert.equal(game.paused, true);
    const t = game.modeTime;
    step(30);
    assert.equal(game.modeTime, t, 'frozen');
    input.tapped = true;
    step();
    assert.equal(game.paused, false);
    input.pausePressed = true;
    step();
    input.pausePressed = true;
    step();
    assert.equal(game.paused, false);
  });

  test('pause() only applies during a game', () => {
    const { game } = makeGame();
    game.pause();
    assert.equal(game.paused, false);
    game.startGame(1);
    game.pause();
    assert.equal(game.paused, true);
    game.mode = 'over';
    game.paused = false;
    game.pause();
    assert.equal(game.paused, false);
  });

  test('M toggles the sound and remembers it', () => {
    const { game, input, sound, settings, step } = makeGame();
    input.presses.add('KeyM');
    step();
    assert.equal(sound.muted, true);
    assert.equal(settings.get('audio'), false);
    input.presses.add('KeyM');
    step();
    assert.equal(sound.muted, false);
    assert.equal(game.mode, 'title');
  });

  test('V toggles vibration with a popup', () => {
    const { game, input, settings, step } = makeGame();
    input.presses.add('KeyV');
    step();
    assert.equal(settings.get('vibration'), false);
    assert.equal(game.effects.popups.at(-1).text, 'VIBRATION OFF');
    input.presses.add('KeyV');
    step();
    assert.equal(settings.get('vibration'), true);
    assert.equal(game.effects.popups.at(-1).text, 'VIBRATION ON');
  });

  test('particles and popups fade out', () => {
    const { game } = makeGame();
    game.effects.explode(10, 10, ['#fff'], 5, 50);
    game.effects.popup(0, 50, 'X', '#fff');
    game.effects.update(0.5);
    assert.equal(game.effects.popups[0].y, 45);
    game.effects.update(1);
    assert.equal(game.effects.particles.length, 0);
    assert.equal(game.effects.popups.length, 0);
  });

  test('enemy shots leaving the screen are removed', () => {
    const { game } = playing();
    game.enemyShots.push({ x: 10, y: 1000, vx: 0, vy: 0 }, { x: -10, y: 10, vx: 0, vy: 0 }, { x: 10, y: 10, vx: 0, vy: 0 });
    game.updateEnemyShots(0);
    assert.equal(game.enemyShots.length, 1);
  });

  test('game over keeps the swarm moving in the background', () => {
    const { game, step } = playing();
    game.endGame();
    const clock = game.swarm.clock;
    step(10);
    assert.ok(game.swarm.clock > clock);
  });

  test('a ship that is out never comes back', () => {
    const { game } = playing({ players: 2 });
    const p = game.players[0];
    p.lives = 0;
    p.alive = false;
    game.updatePlayer(p, 10, 0);
    assert.equal(p.alive, false);
  });

  test('nearestLivePlayer ignores ships that are down', () => {
    const { game } = playing({ players: 2 });
    const [a, b] = game.players;
    assert.equal(game.nearestLivePlayer(a.x - 5), a);
    a.alive = false;
    assert.equal(game.nearestLivePlayer(a.x - 5), b);
    b.alive = false;
    assert.equal(game.nearestLivePlayer(0), null);
  });
});
