// SPDX-License-Identifier: AGPL-3.0-or-later
'use strict';

const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setup, fakeSound } = require('./helpers/browser');

const KEY = 'stellar-swarm.settings';
const saved = () => JSON.parse(localStorage.data[KEY]);

describe('Settings', () => {
  test('defaults: tilt off, audio and vibration on; saved with the schema version', () => {
    const { SS } = setup();
    const s = new SS.Settings();
    assert.deepEqual(s.values, { tilt: false, tiltSensitivity: 1, audio: true, vibration: true, version: 2 });
    assert.deepEqual(saved(), s.values);
  });

  test('set() stores the value at once', () => {
    const { SS } = setup();
    const s = new SS.Settings();
    s.set('audio', false);
    assert.equal(s.get('audio'), false);
    assert.equal(saved().audio, false);
  });

  test('current settings are kept as saved', () => {
    const stored = { tilt: true, tiltSensitivity: 1.5, audio: false, vibration: false, version: 2 };
    const { SS } = setup({ storage: { [KEY]: JSON.stringify(stored) } });
    assert.deepEqual(new SS.Settings().values, stored);
  });

  test('saved values of the wrong kind or out of range fall back to defaults; unknown keys are dropped', () => {
    // written as raw JSON: in an object literal __proto__ would not be saved
    const raw = '{"tilt":"yes","tiltSensitivity":50,"audio":false,"vibration":null,"version":2,' +
      '"extra":"<script>","__proto__":{"polluted":true}}';
    const { SS } = setup({ storage: { [KEY]: raw } });
    const s = new SS.Settings();
    assert.deepEqual(s.values, { tilt: false, tiltSensitivity: 1, audio: false, vibration: true, version: 2 });
    assert.equal(s.values.polluted, undefined);
  });

  test('an impossible version counts as the first one', () => {
    const { SS } = setup({ storage: { [KEY]: JSON.stringify({ tilt: true, version: 99 }) } });
    assert.equal(new SS.Settings().values.tilt, false, 'treated as version 1, so tilt is switched off');
  });

  test('settings from before tilt became opt-in have tilt switched off once', () => {
    const { SS } = setup({ storage: { [KEY]: JSON.stringify({ tilt: true, audio: false }) } });
    const s = new SS.Settings();
    assert.equal(s.get('tilt'), false);
    assert.equal(s.get('audio'), false);
    assert.equal(saved().version, 2);
  });

  test('corrupted saved settings fall back to the defaults instead of breaking the game', () => {
    for (const raw of ['null', '"text"', '42', '[1,2]']) {
      const { SS } = setup({ storage: { [KEY]: raw } });
      let s;
      assert.doesNotThrow(() => (s = new SS.Settings()), 'stored value ' + raw);
      assert.deepEqual(s.values, { tilt: false, tiltSensitivity: 1, audio: true, vibration: true, version: 2 }, raw);
    }
  });
});

describe('TiltSensor', () => {
  test('does not listen to the sensor until started', () => {
    const { SS, browser } = setup();
    const tilt = new SS.TiltSensor();
    assert.equal(tilt.listening, false);
    assert.equal(browser.window.listenerCount('deviceorientation'), 0);
    tilt.start();
    tilt.start();
    assert.equal(browser.window.listenerCount('deviceorientation'), 1, 'listens once');
  });

  test('steering is 0 in the dead zone and ±1 from 18 degrees', () => {
    const { SS, browser } = setup();
    const tilt = new SS.TiltSensor();
    assert.equal(tilt.steering(), 0, 'no data yet');
    tilt.start();
    const send = (gamma) => browser.window.dispatch('deviceorientation', { gamma, beta: 3 });
    send(2);
    assert.equal(tilt.steering(), 0);
    send(10.25);
    assert.ok(Math.abs(tilt.steering() - 0.5) < 1e-9);
    send(-30);
    assert.equal(tilt.steering(), -1);
    send(null);
    assert.equal(tilt.gamma, -30, 'events without data are ignored');
  });

  test('calibrate() makes the current position neutral', () => {
    const { SS, browser } = setup();
    const tilt = new SS.TiltSensor();
    tilt.start();
    browser.window.dispatch('deviceorientation', { gamma: 20 });
    tilt.calibrate();
    assert.equal(tilt.steering(), 0);
    assert.equal(tilt.angle(), 0);
    browser.window.dispatch('deviceorientation', { gamma: 30 });
    assert.equal(tilt.angle(), 10);
  });

  test('in landscape the front/back tilt steers, with the sign of the rotation', () => {
    const { SS, browser } = setup({ screenOrientation: { angle: 90 } });
    const tilt = new SS.TiltSensor();
    tilt.start();
    browser.window.dispatch('deviceorientation', { gamma: 5, beta: 12 });
    assert.equal(tilt.rawAngle(), 12);
    browser.screen.orientation.angle = 270;
    assert.equal(tilt.rawAngle(), -12);
    browser.screen.orientation = undefined;
    browser.window.orientation = -90; // older iOS
    assert.equal(tilt.rawAngle(), -12);
  });

  test('upside-down portrait reverses the left/right tilt', () => {
    const { SS, browser } = setup({ screenOrientation: { angle: 180 } });
    const tilt = new SS.TiltSensor();
    tilt.start();
    browser.window.dispatch('deviceorientation', { gamma: 25, beta: 0 });
    assert.equal(tilt.rawAngle(), -25, 'tilting the screen to the right must steer right');
  });

  test('status: waiting, then active once data arrives', () => {
    const { SS, browser } = setup();
    const tilt = new SS.TiltSensor();
    assert.equal(tilt.needsPermission, false);
    assert.equal(tilt.status, 'waiting');
    tilt.start();
    browser.window.dispatch('deviceorientation', { gamma: 1 });
    assert.equal(tilt.status, 'active');
  });

  test('iOS: permission is asked once from start(), and again on retry', async () => {
    let asked = 0;
    const { SS } = setup({
      deviceOrientationPermission: () => {
        asked++;
        return Promise.resolve('granted');
      },
    });
    const tilt = new SS.TiltSensor();
    assert.equal(tilt.needsPermission, true);
    assert.equal(tilt.status, 'needs-permission');
    tilt.start();
    tilt.start();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(asked, 1);
    assert.equal(tilt.permission, 'granted');
    assert.equal(tilt.status, 'waiting');
    tilt.retryPermission();
    assert.equal(asked, 2);
  });

  test('iOS: denied, rejected and throwing permission requests', async () => {
    const run = async (request) => {
      const { SS } = setup({ deviceOrientationPermission: request });
      const tilt = new SS.TiltSensor();
      tilt.start();
      await new Promise((resolve) => setImmediate(resolve));
      return tilt.status;
    };
    assert.equal(await run(() => Promise.resolve('denied')), 'denied');
    assert.equal(await run(() => Promise.reject(new Error('frame'))), 'blocked');
    assert.equal(
      await run(() => {
        throw new Error('not from a gesture');
      }),
      'blocked'
    );
  });
});

describe('SettingsDialog', () => {
  // an open dialog refreshes its status line on a timer: close every dialog after each test
  const opened = [];
  afterEach(() => opened.splice(0).forEach((dialog) => clearInterval(dialog.statusTimer)));

  function openDialog(options = {}) {
    const { SS, browser } = setup(options.browser);
    const settings = new SS.Settings();
    Object.entries(options.values || {}).forEach(([k, v]) => settings.set(k, v));
    const tilt = Object.assign({ retries: 0, status: 'waiting', angle: () => 7, retryPermission() { this.retries++; } }, options.tilt);
    const haptics = Object.assign({ support: 'ok', refused: false, tests: 0, test() { this.tests++; } }, options.haptics);
    const sound = fakeSound();
    const events = [];
    const dialog = new SS.SettingsDialog({
      settings,
      tilt,
      sound,
      haptics,
      onOpen: () => events.push('open'),
      onClose: () => events.push('close'),
    });
    opened.push(dialog);
    const el = browser.document.elements;
    return { SS, browser, settings, tilt, haptics, sound, events, dialog, el };
  }

  test('opening shows the current values, pauses the game, and shows the version', () => {
    const { dialog, el, events, SS } = openDialog({ values: { tiltSensitivity: 1.4 } });
    assert.equal(dialog.isOpen, false);
    dialog.open();
    assert.equal(dialog.isOpen, true);
    assert.deepEqual(events, ['open']);
    assert.equal(el['setting-tilt'].checked, false);
    assert.equal(el['setting-sensitivity'].value, 1.4);
    assert.equal(el['setting-audio'].checked, true);
    assert.equal(el['setting-vibration'].checked, true);
    assert.equal(el['setting-tilt'].focused, true);
    assert.equal(el['app-version'].textContent, 'Version ' + SS.config.VERSION);
    assert.equal(el['setting-sensitivity'].disabled, true, 'sensitivity is greyed out while tilt is off');
    dialog.close();
    assert.deepEqual(events, ['open', 'close']);
    assert.equal(dialog.isOpen, false);
  });

  test('turning tilt on saves it and asks for the sensor permission', () => {
    const { dialog, el, settings, tilt } = openDialog({ tilt: { status: 'needs-permission' } });
    dialog.open();
    el['setting-tilt'].checked = true;
    el['setting-tilt'].dispatch('change');
    assert.equal(settings.get('tilt'), true);
    assert.equal(tilt.retries, 1);
    assert.equal(el['tilt-permission'].hidden, false, 'iOS permission button appears');
    assert.match(el['tilt-status'].textContent, /Enable motion sensors/);
    el['tilt-permission'].dispatch('click');
    assert.equal(tilt.retries, 2);
    el['setting-tilt'].checked = false;
    el['setting-tilt'].dispatch('change');
    assert.equal(settings.get('tilt'), false);
    assert.equal(tilt.retries, 2, 'turning it off asks nothing');
    assert.equal(el['tilt-status'].textContent, '');
  });

  test('tilt status line: live angle when active, explanations otherwise', () => {
    const { dialog, el, tilt } = openDialog({ values: { tilt: true } });
    dialog.open();
    tilt.status = 'active';
    dialog.refresh();
    assert.equal(el['tilt-status'].textContent, 'Tilt active: 7°');
    assert.equal(el['tilt-status'].className, 'ok');
    for (const status of ['waiting', 'denied', 'blocked']) {
      tilt.status = status;
      dialog.refresh();
      assert.ok(el['tilt-status'].textContent.length > 10, status);
      assert.equal(el['tilt-status'].className, '');
    }
  });

  test('sensitivity and audio controls are saved; audio also mutes the sound', () => {
    const { dialog, el, settings, sound } = openDialog();
    dialog.open();
    el['setting-sensitivity'].value = '1.6';
    el['setting-sensitivity'].dispatch('input');
    assert.equal(settings.get('tiltSensitivity'), 1.6);
    el['setting-sensitivity'].value = 'x';
    el['setting-sensitivity'].dispatch('input');
    assert.equal(settings.get('tiltSensitivity'), 1);
    el['setting-audio'].checked = false;
    el['setting-audio'].dispatch('change');
    assert.equal(settings.get('audio'), false);
    assert.equal(sound.muted, true);
  });

  test('vibration: test button, status after the test, and turning it off', () => {
    const { dialog, el, settings, haptics } = openDialog();
    dialog.open();
    assert.equal(el['vibration-status'].textContent, '', 'no message before the first test');
    el['vibration-test'].dispatch('click');
    assert.equal(haptics.tests, 1);
    assert.match(el['vibration-status'].textContent, /Vibration is available/);
    haptics.refused = true;
    dialog.refresh();
    assert.match(el['vibration-status'].textContent, /refused/);
    el['setting-vibration'].checked = false;
    el['setting-vibration'].dispatch('change');
    assert.equal(settings.get('vibration'), false);
    assert.equal(el['vibration-test'].hidden, true);
    assert.equal(el['vibration-status'].textContent, '');
  });

  test('vibration blocked by an embedding frame is explained before any test', () => {
    const { dialog, el } = openDialog({ haptics: { support: 'frame' } });
    dialog.open();
    assert.match(el['vibration-status'].textContent, /blocked in this window/);
  });

  test('iPhone: the vibration option is hidden', () => {
    const { dialog, el } = openDialog({ haptics: { support: 'ios' } });
    assert.equal(el['setting-vibration'].parent.hidden, true);
    assert.equal(el['vibration-test'].hidden, true);
    assert.equal(el['vibration-status'].hidden, true);
    dialog.open();
    assert.equal(el['vibration-test'].hidden, true, 'stays hidden after refresh');
  });

  test('closes with the close button, a click on the backdrop, or Escape', () => {
    const { dialog, el, browser, events } = openDialog();
    dialog.open();
    el['settings-close'].dispatch('click');
    assert.equal(dialog.isOpen, false);
    dialog.open();
    el.settings.dispatch('click', { target: el['setting-audio'] });
    assert.equal(dialog.isOpen, true, 'clicks inside the panel do not close it');
    el.settings.dispatch('click', { target: el.settings });
    assert.equal(dialog.isOpen, false);
    dialog.open();
    browser.document.dispatch('keydown', { key: 'Enter' });
    assert.equal(dialog.isOpen, true);
    browser.document.dispatch('keydown', { key: 'Escape' });
    assert.equal(dialog.isOpen, false);
    browser.document.dispatch('keydown', { key: 'Escape' });
    assert.equal(events.filter((e) => e === 'close').length, 3, 'Escape does nothing while closed');
  });

  test('the status line refreshes every 250 ms while open', async (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const { dialog, el, tilt } = openDialog({ values: { tilt: true } });
    dialog.open();
    tilt.status = 'active';
    t.mock.timers.tick(250);
    assert.equal(el['tilt-status'].textContent, 'Tilt active: 7°');
    dialog.close();
    tilt.status = 'denied';
    t.mock.timers.tick(1000);
    assert.equal(el['tilt-status'].textContent, 'Tilt active: 7°', 'stopped after closing');
  });
});
