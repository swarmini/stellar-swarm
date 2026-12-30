// SPDX-License-Identifier: AGPL-3.0-or-later
'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers/browser');

/** A standard-mapping gamepad; `pressed` lists button indexes held down. */
function pad(index, pressed = [], axes = [0, 0]) {
  const buttons = [];
  for (let i = 0; i < 17; i++) buttons.push({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 });
  return { index, buttons, axes };
}

function create(options = {}) {
  const gamepads = options.gamepads || [];
  const { SS, browser } = setup(Object.assign({ gamepads }, options.browser));
  let activity = 0;
  const canvas = browser.document.elements.game;
  canvas.clientWidth = options.canvasWidth === undefined ? 352 : options.canvasWidth;
  const input = new SS.Input({
    canvas,
    platform: Object.assign({ native: false, touch: false }, options.platform),
    playfieldWidth: 176,
    onActivity: () => activity++,
  });
  const key = (type, code, extra) => browser.window.dispatch(type, Object.assign({ code }, extra));
  return { SS, browser, input, canvas, gamepads, key, activity: () => activity };
}

describe('Input: keyboard', () => {
  test('a key press counts once; holding it does not repeat', () => {
    const { input, key, activity } = create();
    let prevented = 0;
    key('keydown', 'Space', { preventDefault: () => prevented++ });
    key('keydown', 'Space', { repeat: true });
    key('keydown', 'Space');
    assert.equal(input.pressCount(['Space']), 1);
    assert.equal(prevented, 1, 'Space must not scroll the page');
    assert.ok(input.anyHeld(['Space']));
    assert.equal(activity(), 3, 'every key unlocks audio');
    input.endFrame();
    assert.equal(input.pressCount(['Space']), 0);
    key('keyup', 'Space');
    key('keydown', 'Space');
    assert.equal(input.pressCount(['Space']), 1, 'a new press after releasing');
  });

  test('ordinary keys keep their browser behaviour', () => {
    const { key } = create();
    let prevented = 0;
    key('keydown', 'KeyF', { preventDefault: () => prevented++ });
    assert.equal(prevented, 0);
  });

  test('leaving the window releases every key', () => {
    const { input, key, browser } = create();
    key('keydown', 'ArrowLeft');
    browser.window.dispatch('blur');
    assert.equal(input.anyHeld(['ArrowLeft']), false);
  });

  test('solo: arrows, A/D and every fire key drive player 1', () => {
    const { input, key } = create();
    key('keydown', 'KeyA');
    key('keydown', 'Space');
    key('keydown', 'KeyZ');
    assert.deepEqual((input.setPlayerCount(1), input.playerControls(0)), { left: true, right: false, fire: 2 });
    input.endFrame();
    key('keyup', 'KeyA');
    key('keydown', 'ArrowRight');
    assert.deepEqual((input.setPlayerCount(1), input.playerControls(0)), { left: false, right: true, fire: 0 });
  });

  test('two players share the keyboard: A/D/W for player 1, arrows for player 2', () => {
    const { input, key } = create();
    key('keydown', 'KeyD');
    key('keydown', 'KeyW');
    key('keydown', 'ArrowLeft');
    key('keydown', 'ArrowUp');
    key('keydown', 'ArrowUp');
    assert.deepEqual((input.setPlayerCount(2), input.playerControls(0)), { left: false, right: true, fire: 1 });
    assert.deepEqual((input.setPlayerCount(2), input.playerControls(1)), { left: true, right: false, fire: 1 });
  });

  test('menu, confirm and pause keys', () => {
    const { input, key } = create();
    assert.equal(input.confirmPressed, false);
    assert.equal(input.pausePressed, false);
    assert.equal(input.menuMoved, false);
    key('keydown', 'Enter');
    key('keydown', 'Escape');
    key('keydown', 'ArrowDown');
    assert.equal(input.confirmPressed, true);
    assert.equal(input.pausePressed, true);
    assert.equal(input.menuMoved, true);
  });
});

describe('Input: gamepads', () => {
  test('pressing a button counts once per press; holding the stick steers', () => {
    const { input, gamepads } = create();
    gamepads.push(pad(0, [0], [-0.8, 0]));
    input.beginFrame();
    assert.deepEqual((input.setPlayerCount(1), input.playerControls(0)), { left: true, right: false, fire: 1 });
    input.endFrame();
    input.beginFrame();
    assert.equal((input.setPlayerCount(1), input.playerControls(0)).fire, 0, 'still held: no new press');
    assert.equal((input.setPlayerCount(1), input.playerControls(0)).left, true);
    gamepads[0] = pad(0, [], [0, 0]);
    input.endFrame();
    input.beginFrame();
    gamepads[0] = pad(0, [5]); // right shoulder fires too
    input.endFrame();
    input.beginFrame();
    assert.equal((input.setPlayerCount(1), input.playerControls(0)).fire, 1);
  });

  test('the D-pad, the stick dead zone and analogue triggers', () => {
    const { input, gamepads } = create();
    gamepads.push(pad(0, [15], [0.2, 0]));
    input.beginFrame();
    assert.equal(input.deviceHeld(0, 'right'), true, 'D-pad right');
    gamepads[0] = pad(0, [], [0.2, 0]);
    input.endFrame();
    input.beginFrame();
    assert.equal(input.deviceHeld(0, 'right'), false, 'inside the dead zone');
    const trigger = pad(0);
    trigger.buttons[7] = { pressed: false, value: 0.8 };
    gamepads[0] = trigger;
    input.endFrame();
    input.beginFrame();
    assert.equal(input.devicePresses(0, 'fire'), 1, 'half-pressed trigger fires');
  });

  test('controllers without axes still work', () => {
    const { input, gamepads } = create();
    const minimal = pad(0, [12]);
    delete minimal.axes;
    gamepads.push(minimal);
    input.beginFrame();
    assert.equal(input.deviceHeld(0, 'up'), true);
  });

  test('stick up/down moves the menu; Start pauses and confirms', () => {
    const { input, gamepads } = create();
    gamepads.push(pad(0, [9], [0, 0.9]));
    input.beginFrame();
    assert.equal(input.menuMoved, true);
    assert.equal(input.pausePressed, true);
    assert.equal(input.confirmPressed, true);
  });

  test('two controllers: the first connected is player 1, the second player 2', () => {
    const counts = [];
    const { input, gamepads } = create();
    input.onPadCountChange = (n) => counts.push(n);
    gamepads.push(null, pad(3, [], [-1, 0]), pad(5, [0]));
    input.beginFrame();
    assert.deepEqual((input.setPlayerCount(2), input.playerControls(0)), { left: true, right: false, fire: 0 });
    assert.deepEqual((input.setPlayerCount(2), input.playerControls(1)), { left: false, right: false, fire: 1 });
    assert.equal((input.setPlayerCount(1), input.playerControls(0)).fire, 1, 'in solo both controllers drive player 1');
    assert.deepEqual(counts, [2]);
    input.endFrame();
    input.beginFrame();
    assert.deepEqual(counts, [2], 'reported only on change');
    gamepads.length = 0;
    input.endFrame();
    input.beginFrame();
    assert.deepEqual(counts, [2, 0]);
  });

  test('gamepadFor returns the controller of a player (for rumble), or null', () => {
    const { input, gamepads, browser } = create();
    assert.equal(input.gamepadFor(0), null);
    gamepads.push(null, null, pad(2)); // browsers list each controller at its own index
    input.beginFrame();
    assert.equal(input.gamepadFor(0), gamepads[2]);
    assert.equal(input.gamepadFor(1), null);
    delete browser.navigator.getGamepads;
    assert.equal(input.gamepadFor(0), null);
  });

  test('a stale controller index returns null for rumble', () => {
    const { input, gamepads } = create();
    gamepads.push(pad(4));
    input.beginFrame();
    assert.equal(input.gamepadFor(0), null, 'index 4 is not in the list any more');
  });

  test('browsers without the Gamepad API, and Fire TV, skip polling', () => {
    const none = create({ browser: { gamepads: null } });
    assert.doesNotThrow(() => none.input.beginFrame());
    const tv = create({ platform: { native: true } });
    tv.gamepads.push(pad(0, [0]));
    tv.input.beginFrame();
    assert.equal(tv.input.devicePresses(0, 'fire'), 0, 'the Fire TV bridge delivers controllers instead');
  });

  test('with no controller connected the count stays at zero without a callback', () => {
    const { input } = create();
    input.onPadCountChange = () => assert.fail('nothing changed');
    input.beginFrame();
    input.padCount = 1;
    input.onPadCountChange = null;
    assert.doesNotThrow(() => input.beginFrame());
  });
});

describe('Input: Fire TV bridge', () => {
  test('native keys press and hold for the right player', () => {
    const { input, activity } = create({ platform: { native: true } });
    input.nativeKey('fire', true, 0);
    input.nativeKey('fire', true, 0); // key repeat while held
    input.nativeKey('left', true, 1);
    assert.equal(input.devicePresses(0, 'fire'), 1);
    assert.equal((input.setPlayerCount(2), input.playerControls(1)).left, true);
    input.nativeKey('left', false, 1);
    assert.equal((input.setPlayerCount(2), input.playerControls(1)).left, false);
    assert.equal(activity(), 4);
  });

  test('unknown actions are ignored', () => {
    const { input, activity } = create({ platform: { native: true } });
    input.nativeKey('jump', true, 0);
    assert.equal(input.presses.size, 0);
    assert.equal(activity(), 0);
  });
});

describe('Input: touch', () => {
  const touchCreate = (options) => create(Object.assign({ platform: { touch: true } }, options));

  test('every touch is a tap (fire / start / resume) for player 1', () => {
    const { input, canvas, activity } = touchCreate();
    canvas.dispatch('pointerdown', { pointerId: 1, clientX: 100 });
    canvas.dispatch('pointerdown', { pointerId: 2, clientX: 300 });
    assert.equal(input.pressCount(['touch:tap']), 2);
    assert.equal(input.tapped, true);
    assert.equal(input.confirmPressed, true);
    assert.equal((input.setPlayerCount(1), input.playerControls(0)).fire, 2);
    assert.equal((input.setPlayerCount(2), input.playerControls(1)).fire, 0);
    assert.equal(activity(), 2);
  });

  test('the first finger steers: drag distance is converted to playfield pixels', () => {
    const { input, canvas } = touchCreate();
    canvas.dispatch('pointerdown', { pointerId: 1, clientX: 100 });
    assert.equal(canvas.capturedPointer, 1);
    canvas.dispatch('pointermove', { pointerId: 1, clientX: 120 });
    canvas.dispatch('pointermove', { pointerId: 2, clientX: 500 }); // another finger
    // 20 CSS px on a 352 px canvas showing 176 logical px, times the 1.3 drag gain
    assert.ok(Math.abs(input.consumeDrag() - 13) < 1e-9);
    assert.equal(input.consumeDrag(), 0, 'consumed');
  });

  test('a second finger does not take over steering until the first lifts', () => {
    const { input, canvas } = touchCreate();
    canvas.dispatch('pointerdown', { pointerId: 1, clientX: 100 });
    canvas.dispatch('pointerdown', { pointerId: 2, clientX: 200 });
    canvas.dispatch('pointermove', { pointerId: 2, clientX: 260 });
    assert.equal(input.consumeDrag(), 0);
    canvas.dispatch('pointerup', { pointerId: 2 });
    canvas.dispatch('pointermove', { pointerId: 1, clientX: 110 });
    assert.ok(input.consumeDrag() > 0, 'lifting the other finger changes nothing');
    canvas.dispatch('pointercancel', { pointerId: 1 });
    canvas.dispatch('pointerdown', { pointerId: 3, clientX: 50 });
    canvas.dispatch('pointermove', { pointerId: 3, clientX: 60 });
    assert.ok(input.consumeDrag() > 0, 'a new finger can steer');
  });

  test('pointer capture is optional; a hidden canvas uses a 1:1 scale', () => {
    const { input, canvas } = touchCreate({ canvasWidth: 0 });
    canvas.failPointerCapture = true;
    assert.doesNotThrow(() => canvas.dispatch('pointerdown', { pointerId: 1, clientX: 0 }));
    canvas.dispatch('pointermove', { pointerId: 1, clientX: 10 });
    assert.ok(Math.abs(input.consumeDrag() - 13) < 1e-9);
  });

  test('non-touch devices do not listen to the canvas', () => {
    const { canvas } = create();
    assert.equal(canvas.listenerCount('pointerdown'), 0);
  });

  test('on-screen pause button', () => {
    const { input, activity } = touchCreate();
    input.uiPress('ui:pause');
    assert.equal(input.pausePressed, true);
    assert.equal(input.wasPressed('ui:pause'), true);
    assert.equal(activity(), 1);
  });
});
