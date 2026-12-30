// SPDX-License-Identifier: AGPL-3.0-or-later
'use strict';

const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setup, fixedRandom, restoreRandom } = require('./helpers/browser');

afterEach(restoreRandom);

function world(phone = false) {
  const { SS } = setup();
  const platform = { phone, touch: phone, native: false };
  const layout = SS.config.createLayout(platform, { width: 390, height: 664 });
  const tuning = SS.config.createTuning(platform);
  return { SS, layout, tuning, player: new SS.Player(0, tuning, layout) };
}

describe('Player', () => {
  test('starts centred at the bottom with the starting lives', () => {
    const { player, layout } = world();
    assert.equal(player.x, layout.width / 2);
    assert.equal(player.y, layout.height - layout.shipBottom);
    assert.equal(player.reserve, 2);
    assert.equal(player.eliminated, false);
  });

  test('steer keeps the ship inside the side margins', () => {
    const { player, layout } = world();
    player.steer(-10000, layout);
    assert.equal(player.x, 9);
    player.steer(10000, layout);
    assert.equal(player.x, layout.width - 9);
  });

  test('fireVolley adds one shot per TWIN level step; moveShots removes the ones that left', () => {
    const { player, layout } = world();
    player.twin = 2;
    assert.equal(player.fireVolley(), false, 'not a laser volley');
    assert.equal(player.shots.length, 3);
    player.moveShots(10, 300, layout);
    assert.equal(player.shots.length, 0);
  });

  test('hit boxes: a shot on the ship and an enemy touching it', () => {
    const { player } = world();
    assert.equal(player.hitByShot({ x: player.x + 4, y: player.y }), true);
    assert.equal(player.hitByShot({ x: player.x + 5, y: player.y }), false);
    assert.equal(player.touches({ x: player.x + 9, y: player.y - 8 }), true);
    assert.equal(player.touches({ x: player.x, y: player.y - 9 }), false);
  });

  test('tick counts down the laser and the invulnerability', () => {
    const { player } = world();
    player.laserTime = 1;
    player.invulnerable = 1;
    player.tick(0.25);
    assert.deepEqual([player.laserTime, player.invulnerable], [0.75, 0.75]);
  });
});

describe('Triggers', () => {
  test('PressFire: one volley per press; a press made while full waits, then expires', () => {
    const { SS, player, tuning } = world();
    const trigger = SS.createTrigger(tuning);
    assert.equal(trigger.update(player, 1, 0.016, true), true);
    assert.equal(trigger.update(player, 0, 0.016, true), false, 'holding is not pressing');
    player.shots = new Array(tuning.maxShots).fill({});
    assert.equal(trigger.update(player, 1, 0.016, true), false, 'every slot busy');
    player.shots = [];
    assert.equal(trigger.update(player, 0, 0.1, true), true, 'the waiting press fires');
    player.shots = new Array(tuning.maxShots).fill({});
    trigger.update(player, 1, 0.016, true);
    trigger.update(player, 0, tuning.fireBufferTime + 0.01, true);
    player.shots = [];
    assert.equal(trigger.update(player, 0, 0.016, true), false, 'expired');
  });

  test('PressFire: nothing fires while shooting is not allowed; clear() forgets saved presses', () => {
    const { SS, player, tuning } = world();
    const trigger = SS.createTrigger(tuning);
    assert.equal(trigger.update(player, 2, 0.016, false), false);
    trigger.clear(player);
    assert.equal(trigger.update(player, 0, 0.016, true), false);
  });

  test('AutoFire: a volley at once, then one per interval', () => {
    const { SS, player, tuning } = world(true);
    const trigger = SS.createTrigger(tuning);
    assert.equal(trigger.update(player, 0, 0.016, true), true);
    assert.equal(trigger.update(player, 0, 0.3, true), false);
    assert.equal(trigger.update(player, 0, 0.31, true), true);
    trigger.clear(player);
    assert.equal(trigger.update(player, 0, 1, false), false, 'not while shooting is not allowed');
  });

  test('the shot limit counts volleys; on desktop RAPID allows more', () => {
    const { SS, player, tuning } = world();
    player.shots = new Array(tuning.maxShots).fill({});
    assert.equal(SS.hasShotSlot(player, tuning), false);
    player.rapid = 1;
    assert.equal(SS.hasShotSlot(player, tuning), true);
  });
});

describe('Effects', () => {
  test('explode spreads coloured particles that fade out', () => {
    const { SS, layout } = world();
    const fx = new SS.Effects(layout);
    fixedRandom(0.5);
    fx.explode(10, 20, ['#f00', '#0f0'], 4, 50);
    assert.deepEqual(fx.particles.map((p) => p.color), ['#f00', '#0f0', '#f00', '#0f0']);
    fx.update(2);
    assert.equal(fx.particles.length, 0);
  });

  test('popups rise and vanish; linger keeps one longer', () => {
    const { SS, layout } = world();
    const fx = new SS.Effects(layout);
    fx.popup(0, 50, 'A', '#fff');
    fx.popup(0, 50, 'B', '#fff', 0.6);
    fx.update(1.4);
    assert.deepEqual(fx.popups.map((p) => p.text), ['B']);
  });

  test('the BOMB flash fades from full strength to nothing', () => {
    const { SS, layout } = world();
    const fx = new SS.Effects(layout);
    assert.equal(fx.flashStrength, 0);
    fx.startFlash();
    assert.equal(fx.flashStrength, 1);
    fx.update(1);
    assert.equal(fx.flashStrength, 0);
  });

  test('stars stay on screen when the playfield gets shorter', () => {
    const { SS, layout } = world(true);
    const fx = new SS.Effects(layout);
    layout.height = 100;
    fx.onResize();
    assert.ok(fx.stars.every((s) => s.y <= 99));
  });
});

describe('Prompts', () => {
  test('touch screens talk about tapping; keyboards and pads about keys and buttons', () => {
    const { SS } = world();
    const touch = SS.config.createPrompts({ touch: true });
    const keys = SS.config.createPrompts({ touch: false });
    assert.equal(touch.start, 'TAP TO START');
    assert.equal(keys.start, 'PRESS ENTER OR START');
    assert.equal(keys.move, null, 'desktop controls are explained in the help panel');
    assert.equal(touch.fire.auto, 'AUTO-FIRE IS ON');
  });
});
