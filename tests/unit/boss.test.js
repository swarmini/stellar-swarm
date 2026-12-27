// SPDX-License-Identifier: AGPL-3.0-or-later
'use strict';

const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setup, fixedRandom, restoreRandom } = require('./helpers/browser');

afterEach(restoreRandom);

const { SS } = setup();
const { Boss } = SS;
const layout = { width: 480, height: 270, bossY: 66, bossScale: 2 };

/** A ctx that records what the boss does. */
function recorder(overrides) {
  const log = { shots: [], summons: [] };
  const ctx = Object.assign(
    {
      attacking: true,
      minions: 0,
      target: () => ({ x: 240, y: 240 }),
      fire: (shot) => log.shots.push(shot),
      summon: (type, x, y) => log.summons.push({ type, x, y }),
    },
    overrides
  );
  return { ctx, log };
}

function fightingBoss(number, hpFactor) {
  const boss = new Boss(layout, number, hpFactor || 1);
  boss.state = 'fight';
  boss.y = layout.bossY;
  return boss;
}

describe('Boss schedule', () => {
  test('every third stage is a boss stage, bringing boss 1, 2, 3...', () => {
    const stages = [1, 2, 3, 4, 5, 6, 7, 9, 12];
    assert.deepEqual(stages.filter(Boss.isBossStage), [3, 6, 9, 12]);
    assert.deepEqual([3, 6, 9, 12].map(Boss.numberForStage), [1, 2, 3, 4]);
  });

  test('four designs cycle and come back as MK II, MK III...', () => {
    const names = [1, 2, 3, 4, 5, 8, 9, 13, 17, 21, 40].map((n) => new Boss(layout, n, 1).name);
    assert.deepEqual(names, [
      'HIVE MOTHER',
      'IRON MANTIS',
      'VOID LEVIATHAN',
      'STAR DEVOURER',
      'HIVE MOTHER MK II',
      'STAR DEVOURER MK II',
      'HIVE MOTHER MK III',
      'HIVE MOTHER MK IV',
      'HIVE MOTHER MK V',
      'HIVE MOTHER MK V',
      'STAR DEVOURER MK V',
    ]);
    assert.equal(new Boss(layout, 6, 1).design, 1);
  });
});

describe('Boss strength', () => {
  test('health grows with the boss number and the health factor', () => {
    assert.equal(new Boss(layout, 1, 1).maxHp, 36);
    assert.equal(new Boss(layout, 2, 1).maxHp, 60);
    assert.equal(new Boss(layout, 1, 0.8).maxHp, 29);
    assert.equal(new Boss(layout, 1, 1.5).maxHp, 54);
  });

  test('bullets get faster up to a cap', () => {
    assert.equal(new Boss(layout, 1, 1).bulletSpeed, 100);
    assert.equal(new Boss(layout, 5, 1).bulletSpeed, 140);
    assert.equal(new Boss(layout, 20, 1).bulletSpeed, 170);
  });

  test('later bosses unlock more attack patterns', () => {
    const ctx = { minions: 0 };
    assert.deepEqual(fightingBoss(1).patterns(ctx), ['spread', 'burst']);
    assert.deepEqual(fightingBoss(2).patterns(ctx), ['spread', 'burst', 'summon']);
    assert.deepEqual(fightingBoss(3).patterns(ctx), ['spread', 'burst', 'summon', 'ring']);
  });

  test('the first boss also summons once enraged; nobody summons past the minion limit', () => {
    const boss = fightingBoss(1);
    boss.hp = boss.maxHp / 2;
    assert.equal(boss.enraged, true);
    assert.ok(boss.patterns({ minions: 0 }).includes('summon'));
    assert.ok(!fightingBoss(4).patterns({ minions: 4 }).includes('summon'));
  });
});

describe('Boss movement', () => {
  test('enters from above, then fights at bossY', () => {
    const boss = new Boss(layout, 1, 1);
    assert.equal(boss.state, 'enter');
    assert.ok(boss.y < 0);
    const { ctx, log } = recorder();
    for (let i = 0; i < 100 && boss.state === 'enter'; i++) boss.update(0.1, ctx);
    assert.equal(boss.state, 'fight');
    assert.equal(boss.y, layout.bossY);
    assert.equal(log.shots.length, 0, 'no attacks while entering');
  });

  test('sways across the screen without leaving it', () => {
    const boss = fightingBoss(3);
    const { ctx } = recorder({ attacking: false });
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < 400; i++) {
      boss.update(0.05, ctx);
      min = Math.min(min, boss.x - boss.halfWidth);
      max = Math.max(max, boss.x + boss.halfWidth);
    }
    assert.ok(min >= 0 && max <= layout.width, min + ' .. ' + max);
    assert.ok(max - min > layout.width * 0.8, 'covers most of the width');
  });

  test('an enraged boss sways faster', () => {
    const calm = fightingBoss(1);
    const angry = fightingBoss(1);
    angry.hp = 1;
    const { ctx } = recorder({ attacking: false });
    calm.update(1, ctx);
    angry.update(1, ctx);
    assert.ok(Math.abs(angry.phase - calm.phase * 1.4) < 1e-9);
  });

  test('holds fire while the game is not in play', () => {
    const boss = fightingBoss(1);
    const { ctx, log } = recorder({ attacking: false });
    for (let i = 0; i < 100; i++) boss.update(0.1, ctx);
    assert.equal(log.shots.length, 0);
  });
});

describe('Boss attacks', () => {
  test('attacks again after a pause that shrinks for later bosses', () => {
    fixedRandom(0.5); // pattern pick and pause jitter (x1.0)
    const boss = fightingBoss(1);
    const { ctx } = recorder();
    boss.update(1.21, ctx); // first attack after 1.2 s
    assert.ok(Math.abs(boss.attackTimer - 1.85) < 1e-9);
    const late = fightingBoss(10);
    late.update(1.21, ctx);
    assert.ok(Math.abs(late.attackTimer - 0.8) < 1e-9, 'never below the minimum pause');
    const angry = fightingBoss(1);
    angry.hp = 1;
    angry.update(1.21, ctx);
    assert.ok(Math.abs(angry.attackTimer - 1.85 * 0.7) < 1e-9);
  });

  test('spread: a downward fan whose size grows with the boss number', () => {
    const boss = fightingBoss(2);
    const { ctx, log } = recorder();
    fixedRandom(0); // first option: spread
    boss.attack(ctx);
    assert.equal(log.shots.length, 6);
    log.shots.forEach((s) => assert.ok(s.vy > 0, 'all go down'));
    const sideSpeeds = log.shots.map((s) => s.vx);
    assert.ok(Math.min(...sideSpeeds) < 0 && Math.max(...sideSpeeds) > 0, 'fan spreads left and right');
    const speed = Math.hypot(log.shots[0].vx, log.shots[0].vy);
    assert.ok(Math.abs(speed - boss.bulletSpeed) < 1e-9);
    log.shots.length = 0;
    fightingBoss(20).attack(ctx);
    assert.equal(log.shots.length, 11, 'capped at 11');
  });

  test('burst: quick shots aimed at the nearest ship, one every burstGap', () => {
    const boss = fightingBoss(1);
    boss.x = 240;
    const { ctx, log } = recorder({ target: () => ({ x: 340, y: boss.y + boss.halfHeight + 100 }) });
    fixedRandom(0.99); // last option: burst
    boss.attack(ctx);
    assert.deepEqual(boss.burst, { left: 3, timer: 0 });
    boss.updateBurst(0, ctx);
    assert.equal(log.shots.length, 1);
    const s = log.shots[0];
    assert.ok(Math.abs(s.vx - s.vy) < 1e-9, 'aimed at 45 degrees towards the ship');
    boss.updateBurst(0.1, ctx);
    assert.equal(log.shots.length, 1, 'waits burstGap');
    boss.updateBurst(0.05, ctx);
    boss.updateBurst(0.2, ctx);
    assert.equal(log.shots.length, 3);
    assert.equal(boss.burst, null);
    boss.updateBurst(1, ctx);
    assert.equal(log.shots.length, 3);
  });

  test('burst with no live ship shoots straight down', () => {
    const boss = fightingBoss(1);
    const { ctx, log } = recorder({ target: () => null });
    boss.burst = { left: 1, timer: 0 };
    boss.updateBurst(0, ctx);
    assert.equal(log.shots[0].vx, 0);
    assert.ok(log.shots[0].vy > 0);
  });

  test('summon: two wasps; boss 3+ adds a firefly as the third from boss 4', () => {
    const { ctx, log } = recorder();
    const pick = (boss, pattern) => {
      boss.lastPattern = '';
      const options = boss.patterns(ctx);
      fixedRandom((options.indexOf(pattern) + 0.5) / options.length);
      boss.attack(ctx);
    };
    pick(fightingBoss(2), 'summon');
    assert.deepEqual(log.summons.map((s) => s.type), ['wasp', 'wasp']);
    assert.ok(log.summons[0].x < log.summons[1].x);
    log.summons.length = 0;
    pick(fightingBoss(4), 'summon');
    assert.deepEqual(log.summons.map((s) => s.type), ['wasp', 'wasp', 'blueFirefly']);
  });

  test('ring: a half ring of slower bullets, all going down', () => {
    const boss = fightingBoss(3);
    const { ctx, log } = recorder();
    boss.lastPattern = '';
    fixedRandom(0.99); // ring is the last option for boss 3
    boss.attack(ctx);
    assert.equal(boss.lastPattern, 'ring');
    assert.equal(log.shots.length, 12);
    log.shots.forEach((s) => assert.ok(s.vy > 0));
    assert.ok(Math.abs(Math.hypot(log.shots[0].vx, log.shots[0].vy) - boss.bulletSpeed * 0.8) < 1e-9);
  });

  test('never repeats the same pattern twice in a row while others are available', () => {
    const boss = fightingBoss(3);
    const { ctx } = recorder();
    let previous = '';
    for (let i = 0; i < 40; i++) {
      fixedRandom((i % 7) / 7);
      boss.attack(ctx);
      assert.notEqual(boss.lastPattern, previous);
      previous = boss.lastPattern;
    }
  });

  test('falls back to the full list when the only pattern was the last one', () => {
    const boss = fightingBoss(1);
    boss.patterns = () => ['spread'];
    boss.lastPattern = 'spread';
    const { ctx, log } = recorder();
    boss.attack(ctx);
    assert.ok(log.shots.length > 0);
  });
});

describe('Boss damage', () => {
  test('contains() matches its hit box', () => {
    const boss = fightingBoss(1);
    boss.x = 100;
    assert.equal(boss.contains(100 + boss.halfWidth, boss.y), true);
    assert.equal(boss.contains(100 + boss.halfWidth + 1, boss.y), false);
    assert.equal(boss.contains(100, boss.y - boss.halfHeight - 1), false);
  });

  test('only takes damage while fighting; flashes when hit', () => {
    const boss = new Boss(layout, 1, 1);
    assert.equal(boss.hit(5), false);
    assert.equal(boss.hp, boss.maxHp, 'immune while entering');
    boss.state = 'fight';
    assert.equal(boss.hit(5), false);
    assert.equal(boss.hp, boss.maxHp - 5);
    assert.ok(boss.hitFlash > 0);
    const { ctx } = recorder({ attacking: false });
    boss.update(0.1, ctx);
    assert.ok(boss.hitFlash <= 0);
  });

  test('the killing hit starts the breakup, then the boss is done', () => {
    const boss = fightingBoss(1);
    boss.burst = { left: 2, timer: 0 };
    assert.equal(boss.hit(999), true);
    assert.equal(boss.hp, 0);
    assert.equal(boss.state, 'dying');
    assert.equal(boss.burst, null);
    assert.equal(boss.hit(1), false, 'no more damage while dying');
    const { ctx, log } = recorder();
    boss.update(1, ctx);
    assert.equal(boss.state, 'dying');
    boss.update(1, ctx);
    assert.equal(boss.state, 'done');
    boss.update(1, ctx);
    assert.equal(boss.state, 'done');
    assert.equal(log.shots.length, 0);
  });
});
