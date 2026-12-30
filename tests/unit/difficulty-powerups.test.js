// SPDX-License-Identifier: AGPL-3.0-or-later
'use strict';

const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setup, fixedRandom, restoreRandom } = require('./helpers/browser');

afterEach(restoreRandom);

const { SS } = setup();

describe('Difficulty', () => {
  test('classic mode: the threat is the stage number and never changes', () => {
    const d = new SS.Difficulty(false);
    d.onShipLost();
    d.onStageCleared();
    assert.equal(d.threat(4), 4);
    assert.equal(d.skill, 1);
  });

  test('a clean, fast stage raises the skill more than a clean slow one', () => {
    const fast = new SS.Difficulty(true);
    fast.tick(20);
    fast.onStageCleared();
    const slow = new SS.Difficulty(true);
    slow.tick(60);
    slow.onStageCleared();
    assert.ok(Math.abs(fast.skill - 1.18) < 1e-9);
    assert.ok(Math.abs(slow.skill - 1.12) < 1e-9);
  });

  test('losing a ship lowers the skill at once; a rough stage lowers it again', () => {
    const d = new SS.Difficulty(true);
    d.onShipLost();
    assert.ok(Math.abs(d.skill - 0.88) < 1e-9);
    d.onShipLost();
    d.onStageCleared();
    assert.ok(Math.abs(d.skill - (1 - 0.24 - 0.05)) < 1e-9);
  });

  test('one death in a stage: no bonus and no extra penalty at the end', () => {
    const d = new SS.Difficulty(true);
    d.onShipLost();
    const before = d.skill;
    d.onStageCleared();
    assert.equal(d.skill, before);
  });

  test('the skill stays between its limits and the threat never drops below 0.8', () => {
    const d = new SS.Difficulty(true);
    for (let i = 0; i < 50; i++) d.onShipLost();
    assert.equal(d.skill, 0.6);
    assert.equal(d.threat(1), 0.8);
    for (let i = 0; i < 50; i++) {
      d.startStage(); // a fresh stage with no ship lost
      d.onStageCleared();
    }
    assert.equal(d.skill, 2.2);
    assert.ok(Math.abs(d.threat(3) - 6.6) < 1e-9);
  });

  test('startStage resets the per-stage counters, reset() the skill too', () => {
    const d = new SS.Difficulty(true);
    d.onShipLost();
    d.tick(10);
    d.startStage();
    assert.equal(d.deathsThisStage, 0);
    assert.equal(d.stageTime, 0);
    d.reset();
    assert.equal(d.skill, 1);
  });
});

describe('PowerUps', () => {
  const { PowerUps } = SS;
  const layout = { width: 176, height: 300 };
  const ship = (extra) => Object.assign({ rapid: 0, twin: 0, shield: false, lives: 3, laserTime: 0, alive: true, x: 88, y: 250 }, extra);

  test('drop chance depends on the enemy type and the drop rate', () => {
    const p = new PowerUps(layout, 1);
    fixedRandom(0.19, 0); // below the queen chance (0.2), then pick the first type
    p.maybeDrop({ type: 'queen', x: 10, y: 20 }, ship(), 2);
    assert.equal(p.capsules.length, 1);
    assert.deepEqual(p.capsules[0], { type: 'rapid', x: 10, y: 20, age: 0 });
    fixedRandom(0.05);
    p.maybeDrop({ type: 'firefly', x: 0, y: 0 }, ship(), 2); // firefly chance is 0.03
    assert.equal(p.capsules.length, 1);
    const doubled = new PowerUps(layout, 2);
    fixedRandom(0.05, 0);
    doubled.maybeDrop({ type: 'firefly', x: 0, y: 0 }, ship(), 2); // 0.06 with rate 2
    assert.equal(doubled.capsules.length, 1);
  });

  test('no drop past the on-screen limit, nor for unknown enemy types', () => {
    const p = new PowerUps(layout, 1);
    fixedRandom(0);
    p.maybeDrop({ type: 'queen', x: 0, y: 0 }, ship(), 1);
    p.maybeDrop({ type: 'queen', x: 0, y: 0 }, ship(), 1);
    assert.equal(p.capsules.length, 1);
    p.reset();
    p.maybeDrop({ type: 'ufo', x: 0, y: 0 }, ship(), 5);
    assert.equal(p.capsules.length, 0);
  });

  test('pickType skips upgrades already at their maximum', () => {
    const maxed = ship({ rapid: 5, twin: 2, shield: true, lives: 5 });
    const seen = new Set();
    for (let i = 0; i < 100; i++) {
      fixedRandom(i / 100);
      seen.add(PowerUps.pickType(maxed));
    }
    assert.deepEqual([...seen].sort(), ['bomb', 'laser', 'slow']);
  });

  test('pickType follows the weights (rapid is the most likely, life the rarest)', () => {
    const counts = {};
    for (let i = 0; i < 1250; i++) {
      fixedRandom((i + 0.5) / 1250);
      const type = PowerUps.pickType(ship());
      counts[type] = (counts[type] || 0) + 1;
    }
    // weights 3, 2, 2, 2, 1.5, 1.5, 0.5 out of 12.5
    assert.equal(counts.rapid, 300);
    assert.equal(counts.life, 50);
    assert.equal(counts.bomb, 150);
  });

  test('pickType returns the last option when rounding leaves the roll at the total', () => {
    fixedRandom(1); // Math.random never returns 1, but the code must not return undefined
    assert.equal(PowerUps.pickType(ship()), 'life');
  });

  test('capsules fall, sway, and leave the screen at the bottom', () => {
    const p = new PowerUps(layout, 1);
    p.capsules.push({ type: 'rapid', x: 50, y: 0, age: 0 });
    p.update(1, [], () => assert.fail('nobody can catch it'));
    assert.equal(p.capsules[0].y, 62);
    assert.notEqual(p.capsules[0].x, 50);
    p.update(5, [], () => {});
    assert.equal(p.capsules.length, 0);
  });

  test('a live ship flying into a capsule catches it; a dead one does not', () => {
    const p = new PowerUps(layout, 1);
    const caught = [];
    p.capsules.push({ type: 'twin', x: 88, y: 245, age: 0 });
    p.update(0.01, [ship({ alive: false })], (player, type) => caught.push(type));
    assert.equal(caught.length, 0);
    p.update(0.01, [ship()], (player, type) => caught.push(type));
    assert.deepEqual(caught, ['twin']);
    assert.equal(p.capsules.length, 0);
  });

  test('apply gives each effect and respects the limits', () => {
    const s = ship({ rapid: 4, twin: 1, lives: 5 });
    PowerUps.apply(s, 'rapid');
    PowerUps.apply(s, 'rapid');
    PowerUps.apply(s, 'twin');
    PowerUps.apply(s, 'twin');
    PowerUps.apply(s, 'shield');
    PowerUps.apply(s, 'laser');
    PowerUps.apply(s, 'life');
    PowerUps.apply(s, 'life');
    PowerUps.apply(s, 'bomb'); // handled by the game: no change here
    assert.deepEqual(
      { rapid: s.rapid, twin: s.twin, shield: s.shield, laser: s.laserTime, lives: s.lives },
      { rapid: 5, twin: 2, shield: true, laser: SS.BALANCE.powerUps.laserTime, lives: 6 }
    );
  });

  test('RAPID shortens the fire interval and speeds up shots', () => {
    const intervals = [0, 1, 2, 3, 4, 5, 9].map((rapid) => PowerUps.fireInterval(ship({ rapid })));
    assert.deepEqual(intervals, [0.6, 0.47, 0.37, 0.29, 0.22, 0.16, 0.16]);
    assert.equal(PowerUps.shotSpeedFactor(ship({ rapid: 5 })), 1.4);
  });

  test('TWIN: one shot, two parallel shots, then a three-way spread', () => {
    assert.equal(PowerUps.volley(ship()).length, 1);
    assert.deepEqual(PowerUps.volley(ship({ twin: 1 })).map((v) => v.vx), [0, 0]);
    assert.deepEqual(PowerUps.volley(ship({ twin: 2 })).map((v) => v.vx), [0, -45, 45]);
  });

  test('losing a ship costs one level of RAPID and TWIN and ends LASER, never below zero', () => {
    const s = ship({ rapid: 3, twin: 1, laserTime: 5 });
    PowerUps.downgrade(s);
    assert.deepEqual([s.rapid, s.twin, s.laserTime], [2, 0, 0]);
    PowerUps.downgrade(s);
    PowerUps.downgrade(s);
    PowerUps.downgrade(s);
    assert.deepEqual([s.rapid, s.twin], [0, 0]);
  });
});
