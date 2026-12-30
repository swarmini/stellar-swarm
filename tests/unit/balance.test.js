// SPDX-License-Identifier: AGPL-3.0-or-later
'use strict';

/**
 * Sanity checks on web/js/balance.js, so a typo in a tuning number shows up
 * here instead of as an odd game.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers/browser');

const { SS } = setup();
const B = SS.BALANCE;
const PHONE = { phone: true };
const DESKTOP = { phone: false };

/** Every number in the tree, with its path, both values of { phone, desktop } pairs included. */
function numbers(node, path = 'BALANCE') {
  if (typeof node === 'number') return [[path, node]];
  if (Array.isArray(node)) return node.flatMap((v, i) => numbers(v, `${path}[${i}]`));
  return Object.entries(node).flatMap(([k, v]) => numbers(v, `${path}.${k}`));
}

describe('balance', () => {
  test('every value is a finite, non-negative number', () => {
    const all = numbers(B);
    assert.ok(all.length > 100, 'found ' + all.length + ' numbers');
    for (const [path, value] of all) {
      assert.ok(Number.isFinite(value) && value >= 0, `${path} = ${value}`);
    }
  });

  test('chances are between 0 and 1', () => {
    const chances = [
      ...Object.entries(B.powerUps.dropChance),
      ['queenChance', B.waves.queenChance],
      ['wingmanChance', B.waves.wingmanChance],
      ['enragedAt', B.boss.enragedAt],
      ['bombDamage', B.boss.bombDamage],
      ['slowFactor', B.powerUps.slowFactor],
      ['attackPauseJitter', B.boss.attackPauseJitter],
    ];
    for (const [name, value] of chances) assert.ok(value > 0 && value <= 1, `${name} = ${value}`);
  });

  test('ranges are the right way round', () => {
    assert.ok(B.waves.jitter.min < B.waves.jitter.max);
    assert.ok(B.waves.minDelay < B.waves.delay);
    assert.ok(B.waves.lastFew.count < B.waves.fewLeft.count);
    assert.ok(B.waves.baseDivers <= B.waves.maxDivers);
    assert.ok(B.boss.minAttackPause < B.boss.attackPause);
    assert.ok(B.boss.bulletSpeed < B.boss.maxBulletSpeed);
    assert.ok(B.difficulty.min <= B.difficulty.start && B.difficulty.start <= B.difficulty.max);
    assert.ok(B.lives.firstExtra > 0 && B.lives.extraEvery > 0);
    for (const p of Object.values(B.boss.patterns)) {
      const [low, high] = 'baseCount' in p ? [p.baseCount, p.maxCount] : [p.baseShots ?? p.count, p.maxShots ?? p.countFromBoss4];
      assert.ok(low <= high);
    }
  });

  test('RAPID fires faster at every level, with one interval per level', () => {
    const intervals = B.powerUps.fireIntervals;
    assert.equal(intervals.length, B.powerUps.maxRapid + 1);
    intervals.slice(1).forEach((value, i) => assert.ok(value < intervals[i], `level ${i + 1}`));
  });

  test('every power-up type has a drop weight', () => {
    assert.deepEqual(Object.keys(B.powerUps.weights).sort(), Object.keys(SS.POWER_UP_TYPES).sort());
  });

  test('every enemy type has points and a drop chance; diving is worth more', () => {
    for (const type of Object.keys(SS.ENEMY_TYPES)) {
      const points = B.points[type];
      assert.ok(points.diving > points.formation, type);
      assert.ok(type in B.powerUps.dropChance, type);
    }
  });

  test('is frozen all the way down', () => {
    assert.ok(Object.isFrozen(B));
    assert.ok(Object.isFrozen(B.boss.patterns.spread));
    assert.ok(Object.isFrozen(B.powerUps.fireIntervals));
  });

  test('forPlatform picks the phone or desktop value and passes anything else through', () => {
    const { forPlatform } = SS.balance;
    assert.equal(forPlatform(B.ship.speed, PHONE), 140);
    assert.equal(forPlatform(B.ship.speed, DESKTOP), 200);
    assert.equal(forPlatform(300, PHONE), 300);
    assert.equal(forPlatform(B.coop, PHONE), B.coop);
    assert.equal(forPlatform(null, PHONE), null);
  });

  test('createTuning takes its numbers from BALANCE', () => {
    const phone = SS.config.createTuning({ phone: true, touch: true });
    const desktop = SS.config.createTuning({ phone: false, touch: false });
    assert.equal(phone.maxShots, B.ship.maxShots.phone);
    assert.equal(desktop.maxShots, B.ship.maxShots.desktop);
    assert.equal(phone.bossHp, B.boss.hpFactor.phone);
    assert.equal(desktop.startLives, B.lives.start);
  });
});
