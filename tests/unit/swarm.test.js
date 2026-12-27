// SPDX-License-Identifier: AGPL-3.0-or-later
'use strict';

const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setup, fixedRandom, seedRandom, restoreRandom } = require('./helpers/browser');

afterEach(restoreRandom);

const { SS } = setup();
const { Swarm } = SS;
const desktop = SS.config.createLayout({ phone: false }, { width: 1920, height: 1080 });
const phone = SS.config.createLayout({ phone: true }, { width: 390, height: 664 });

function ctx(overrides) {
  const shots = [];
  return Object.assign(
    {
      shots,
      threat: 1,
      attacking: true,
      anyPlayerAlive: true,
      target: () => ({ x: 240, y: 240 }),
      fire: (shot) => shots.push(shot),
    },
    overrides
  );
}

/** A swarm whose enemies are all parked in formation. */
function parkedSwarm(layout) {
  const swarm = new Swarm(layout);
  swarm.reset();
  swarm.enemies.forEach((e) => (e.state = 'formation'));
  return swarm;
}

describe('Swarm formation', () => {
  test('desktop formation: 6 queens, 11 wasps, and three staggered rows of fireflies', () => {
    const swarm = new Swarm(desktop);
    swarm.reset();
    const count = (type) => swarm.enemies.filter((e) => e.type === type).length;
    assert.equal(count('queen'), 6);
    assert.equal(count('wasp'), 11);
    assert.equal(count('blueFirefly'), 14);
    assert.equal(count('firefly'), 13 + 14);
    assert.equal(swarm.count, 58);
    swarm.enemies.forEach((e) => {
      assert.equal(e.state, 'return', 'everyone flies in');
      assert.ok(e.y < 0, 'from above the screen');
    });
  });

  test('phone formation is smaller', () => {
    const swarm = new Swarm(phone);
    swarm.reset();
    assert.equal(swarm.count, 4 + 5 + 8 + 7 + 8);
  });

  test('boss stages start with an empty formation', () => {
    const swarm = new Swarm(desktop);
    swarm.reset();
    swarm.reset(true);
    assert.equal(swarm.count, 0);
  });

  test('every slot is inside the playfield, odd rows half a column to the right', () => {
    [desktop, phone].forEach((L) => {
      const swarm = new Swarm(L);
      swarm.reset();
      [0, 1.3, 2.7, 4].forEach((clock) => {
        swarm.clock = clock;
        swarm.enemies.forEach((e) => {
          const x = swarm.slotX(e);
          assert.ok(x >= 6 && x <= L.width - 6, 'x ' + x);
          assert.ok(swarm.slotY(e) > 30 && swarm.slotY(e) < L.height / 2);
        });
      });
      swarm.clock = 0;
      const even = swarm.slotX({ row: 2, col: 0 });
      const odd = swarm.slotX({ row: 3, col: 0 });
      assert.equal(odd - even, L.columnSpacing / 2);
    });
  });

  test('flying in: enemies reach their slots and park', () => {
    const swarm = new Swarm(desktop);
    swarm.reset();
    for (let i = 0; i < 400; i++) swarm.update(1 / 60, ctx({ attacking: false }));
    assert.ok(swarm.enemies.every((e) => e.state === 'formation'));
    const e = swarm.enemies[0];
    assert.ok(Math.abs(e.x - swarm.slotX(e)) < 1e-9 && Math.abs(e.y - swarm.slotY(e)) < 1e-9);
    assert.equal(e.angle, Math.PI / 2);
  });
});

describe('Swarm attacks', () => {
  test('launch sets the dive speed and shot count from the threat; queens are a bit stronger', () => {
    const swarm = parkedSwarm(desktop);
    const wasp = swarm.enemies.find((e) => e.type === 'wasp');
    const queen = swarm.enemies.find((e) => e.type === 'queen');
    swarm.launch(wasp, 0, 4);
    swarm.launch(queen, 1, 4);
    assert.equal(wasp.state, 'dive');
    assert.equal(wasp.speed, 78 + 4 * 5);
    assert.equal(queen.speed, 78 + 4 * 5 + 6);
    assert.equal(wasp.shotsLeft, 3);
    assert.equal(queen.shotsLeft, 4);
    assert.equal(queen.dir, 1);
    assert.equal(wasp.dir, wasp.col < desktop.columns / 2 ? -1 : 1, 'loops out towards its own edge');
  });

  test('tryLaunch does nothing without parked enemies', () => {
    const swarm = new Swarm(desktop);
    swarm.reset();
    assert.equal(swarm.tryLaunch(1, false), false);
  });

  test('tryLaunch respects the dive limit, which grows with threat and in co-op', () => {
    const swarm = parkedSwarm(desktop);
    fixedRandom(0.9); // never a queen attack, one edge, no wingman
    let launched = 0;
    while (swarm.tryLaunch(1, false)) launched++;
    assert.equal(launched, 2);
    assert.equal(swarm.countDiving(), 2);
    assert.ok(swarm.tryLaunch(1, true), 'two more in co-op');
    const strong = parkedSwarm(desktop);
    let many = 0;
    while (strong.tryLaunch(20, false)) many++;
    assert.equal(many, 6, 'capped at 6');
  });

  test('queen attack: she dives with up to two wasp escorts', () => {
    const swarm = parkedSwarm(desktop);
    fixedRandom(0.1, 0); // queen attack (< 0.28), first queen
    assert.equal(swarm.tryLaunch(1, false), true);
    const queen = swarm.enemies.find((e) => e.type === 'queen' && e.state === 'dive');
    const escorts = swarm.enemies.filter((e) => e.leader === queen);
    assert.ok(escorts.length >= 1 && escorts.length <= 2);
    assert.equal(queen.escorts, escorts.length);
    escorts.forEach((e) => assert.equal(e.type, 'wasp'));
    if (escorts.length === 2) assert.ok(escorts[0].offsetX < 0 && escorts[1].offsetX > 0, 'one on each side');
  });

  test('a lone escort flies on the side it came from', () => {
    const swarm = parkedSwarm(desktop);
    const queen = swarm.enemies.find((e) => e.type === 'queen' && e.col === 3);
    swarm.enemies = swarm.enemies.filter((e) => e === queen || (e.type === 'wasp' && e.col === 2));
    swarm.launchQueen(queen, swarm.enemies.slice(), 1);
    const escort = swarm.enemies.find((e) => e.leader === queen);
    assert.equal(Math.sign(escort.offsetX), Math.sign(swarm.slotX(escort) - swarm.slotX(queen)));
  });

  test('with only queens left, a queen still attacks', () => {
    const swarm = parkedSwarm(desktop);
    swarm.enemies = swarm.enemies.filter((e) => e.type === 'queen');
    fixedRandom(0.9); // not the queen branch: falls back to any parked enemy
    assert.equal(swarm.tryLaunch(1, false), true);
    assert.equal(swarm.countDiving(), 1);
  });

  test('from threat 3 a wingman of the same type sometimes follows a moment later', () => {
    const swarm = parkedSwarm(desktop);
    swarm.enemies = swarm.enemies.filter((e) => e.type === 'firefly' && e.row === 4);
    fixedRandom(0.9, 0.9, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.1);
    swarm.tryLaunch(3, false);
    const divers = swarm.enemies.filter((e) => e.state === 'dive');
    assert.equal(divers.length, 2);
    assert.ok(divers.some((e) => e.time === -0.25));
  });

  test('a summoned enemy dives at once and is marked as summoned', () => {
    const swarm = new Swarm(desktop);
    const e = swarm.summon('wasp', 100, 70, 2);
    assert.equal(swarm.count, 1);
    assert.equal(e.summoned, true);
    assert.equal(e.state, 'dive');
    assert.equal(e.phase, 1, 'skips the loop out');
    assert.equal(e.vy, e.speed);
  });
});

describe('Swarm dive flight', () => {
  test('a diver loops out, then homes in on the target and fires', () => {
    seedRandom(3);
    const swarm = parkedSwarm(desktop);
    const e = swarm.enemies.find((x) => x.type === 'firefly');
    swarm.enemies = [e];
    swarm.launch(e, -1, 4);
    const c = ctx({ target: () => ({ x: 400, y: 240 }) });
    let homed = false;
    for (let i = 0; i < 600 && e.state === 'dive' && e.y < desktop.height; i++) {
      swarm.update(1 / 60, c);
      if (e.phase === 1) homed = true;
    }
    assert.ok(homed, 'finished the loop');
    assert.ok(c.shots.length > 0, 'fired at the ship');
    c.shots.forEach((s) => assert.ok(s.vy > 0 && Math.abs(s.vx) <= 50));
  });

  test('no shots while not attacking, out of range or out of ammo', () => {
    const swarm = new Swarm(desktop);
    const e = swarm.summon('wasp', 200, 120, 1);
    e.fireTimer = 0;
    const c = ctx({ attacking: false });
    swarm.maybeFire(e, 0.01, c);
    e.y = 10;
    swarm.maybeFire(e, 0.01, ctx());
    e.y = 120;
    e.shotsLeft = 0;
    swarm.maybeFire(e, 0.01, ctx());
    assert.equal(c.shots.length, 0);
  });

  test('with no live ship a diver uses up its shot without firing', () => {
    const swarm = new Swarm(desktop);
    const e = swarm.summon('wasp', 200, 120, 1);
    e.fireTimer = 0;
    const before = e.shotsLeft;
    const c = ctx({ target: () => null });
    swarm.maybeFire(e, 0.01, c);
    assert.equal(c.shots.length, 0);
    assert.equal(e.shotsLeft, before - 1);
  });

  test('homing without a target aims at the centre; no steering near the bottom', () => {
    const swarm = new Swarm(desktop);
    const e = swarm.summon('queen', 100, 100, 1);
    e.vx = 0;
    swarm.homeIn(e, 0.1, null);
    assert.ok(e.vx > 0, 'turns towards the centre');
    e.y = desktop.height - 10;
    const vx = e.vx;
    swarm.homeIn(e, 0.1, { x: 0, y: 0 });
    assert.equal(e.vx, vx);
  });

  test('divers bounce off the side walls', () => {
    const swarm = new Swarm(desktop);
    const left = swarm.summon('wasp', 2, 120, 1);
    left.vx = -50;
    const right = swarm.summon('wasp', desktop.width - 2, 120, 1);
    right.vx = 50;
    swarm.update(0, ctx({ attacking: false }));
    assert.equal(left.x, 6);
    assert.ok(left.vx > 0);
    assert.equal(right.x, desktop.width - 6);
    assert.ok(right.vx < 0);
  });

  test('escorts follow their queen, then carry on alone when she is gone', () => {
    const swarm = parkedSwarm(desktop);
    const queen = swarm.enemies.find((e) => e.type === 'queen' && e.col === 5);
    swarm.launchQueen(queen, swarm.enemies.filter((e) => e.state === 'formation'), 1);
    const escort = swarm.enemies.find((e) => e.leader === queen);
    swarm.update(0.1, ctx({ attacking: false }));
    assert.equal(escort.x, queen.x + escort.offsetX);
    swarm.destroy(queen);
    swarm.update(0.1, ctx({ attacking: false }));
    assert.equal(escort.leader, null);
    assert.equal(escort.phase, 1);
    assert.ok(escort.vy > 0);
  });

  test('an escort whose queen had no speed still dives', () => {
    const swarm = new Swarm(desktop);
    const escort = swarm.summon('wasp', 100, 100, 1);
    escort.leader = { state: 'formation', dead: false };
    swarm.updateEnemy(escort, 0.01, ctx({ attacking: false }));
    assert.equal(escort.speed, 90);
    assert.ok(escort.vy > 0);
  });

  test('a delayed wingman waits before moving', () => {
    const swarm = new Swarm(desktop);
    const e = swarm.summon('wasp', 100, 100, 1);
    e.time = -0.25;
    swarm.updateEnemy(e, 0.1, ctx());
    assert.equal(e.y, 100);
  });

  test('leaving the bottom: the formation dives return home; the last five keep attacking', () => {
    const swarm = parkedSwarm(desktop);
    const e = swarm.enemies[10];
    swarm.launch(e, 0, 1);
    e.phase = 1;
    e.y = desktop.height + 11;
    swarm.updateEnemy(e, 0, ctx());
    assert.equal(e.state, 'return');
    assert.equal(e.y, -12);

    swarm.enemies = swarm.enemies.slice(0, 5);
    const last = swarm.enemies[0];
    swarm.launch(last, 0, 1);
    last.phase = 1;
    last.y = desktop.height + 11;
    swarm.updateEnemy(last, 0, ctx());
    assert.equal(last.state, 'dive');
    assert.equal(last.y, -12);
    assert.equal(last.vx, 0);
  });

  test('summoned enemies leave for good at the bottom', () => {
    const swarm = new Swarm(desktop);
    const e = swarm.summon('wasp', 100, desktop.height + 20, 1);
    swarm.updateEnemy(e, 0, ctx());
    assert.equal(swarm.count, 0);
  });
});

describe('Swarm scoring', () => {
  test('points depend on the type and on diving vs. parked', () => {
    const swarm = parkedSwarm(desktop);
    const parkedWasp = swarm.enemies.find((e) => e.type === 'wasp');
    assert.deepEqual(swarm.destroy(parkedWasp), { points: 25, bonus: false });
    const firefly = swarm.enemies.find((e) => e.type === 'firefly');
    swarm.launch(firefly, 0, 1);
    assert.deepEqual(swarm.destroy(firefly), { points: 25, bonus: false });
    assert.ok(!swarm.enemies.includes(firefly));
    assert.equal(firefly.dead, true);
  });

  test('a diving queen is worth x2 / x3 for each escort shot before her', () => {
    const swarm = parkedSwarm(desktop);
    const queen = swarm.enemies.find((e) => e.type === 'queen' && e.col === 5);
    swarm.launchQueen(queen, swarm.enemies.filter((e) => e.state === 'formation'), 1);
    const escorts = swarm.enemies.filter((e) => e.leader === queen);
    escorts.forEach((e) => swarm.destroy(e));
    assert.equal(queen.escortsShot, escorts.length);
    assert.deepEqual(swarm.destroy(queen), { points: 100 * (1 + escorts.length), bonus: true });
  });

  test('destroying an enemy that is no longer in the swarm is harmless', () => {
    const swarm = parkedSwarm(desktop);
    const e = swarm.enemies[0];
    swarm.destroy(e);
    const count = swarm.count;
    swarm.destroy(e);
    assert.equal(swarm.count, count);
  });
});
