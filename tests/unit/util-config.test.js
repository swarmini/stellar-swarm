// SPDX-License-Identifier: AGPL-3.0-or-later
'use strict';

const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setup, installBrowser, load, fixedRandom, restoreRandom } = require('./helpers/browser');

afterEach(restoreRandom);

describe('util', () => {
  test('clamp keeps values inside the range', () => {
    const { SS } = setup();
    assert.equal(SS.util.clamp(-5, 0, 10), 0);
    assert.equal(SS.util.clamp(15, 0, 10), 10);
    assert.equal(SS.util.clamp(7, 0, 10), 7);
  });

  test('padScore always shows five digits and never cuts longer scores', () => {
    const { SS } = setup();
    assert.equal(SS.util.padScore(0), '00000');
    assert.equal(SS.util.padScore(350), '00350');
    assert.equal(SS.util.padScore(123456), '123456');
  });

  test('randomBetween maps Math.random onto the range', () => {
    const { SS } = setup();
    fixedRandom(0, 0.5, 0.999);
    assert.equal(SS.util.randomBetween(10, 20), 10);
    assert.equal(SS.util.randomBetween(10, 20), 15);
    assert.ok(SS.util.randomBetween(10, 20) < 20);
  });

  test('storage round-trips JSON values', () => {
    const { SS } = setup();
    SS.util.storage.set('k', { a: 1 });
    assert.deepEqual(SS.util.storage.get('k', null), { a: 1 });
    assert.equal(localStorage.data.k, '{"a":1}');
  });

  test('storage returns the fallback for missing keys and invalid JSON', () => {
    const { SS } = setup({ storage: { broken: '{not json' } });
    assert.equal(SS.util.storage.get('missing', 42), 42);
    assert.equal(SS.util.storage.get('broken', 'fallback'), 'fallback');
  });

  test('storage never throws when localStorage is unavailable', () => {
    const { SS } = setup({ storageFails: true });
    assert.doesNotThrow(() => SS.util.storage.set('k', 1));
    assert.equal(SS.util.storage.get('k', 'fallback'), 'fallback');
  });
});

describe('config.detectPlatform', () => {
  const detect = (options) => {
    installBrowser(options);
    return load(['util', 'config']).config.detectPlatform();
  };

  test('a computer is a desktop without touch', () => {
    assert.deepEqual(detect({}), { native: false, touch: false, phone: false });
  });

  test('a small touch screen is a phone', () => {
    assert.deepEqual(detect({ coarsePointer: true, screen: { width: 390, height: 844 } }), {
      native: false,
      touch: true,
      phone: true,
    });
  });

  test('a big touch screen (tablet) is touch but uses the desktop format', () => {
    assert.deepEqual(detect({ coarsePointer: true, screen: { width: 1024, height: 1366 } }), {
      native: false,
      touch: true,
      phone: false,
    });
  });

  test('the Fire TV wrapper is native and never touch', () => {
    const p = detect({ userAgent: 'Mozilla/5.0 (Linux; Android 9) StellarSwarmTV', coarsePointer: true, screen: { width: 400, height: 300 } });
    assert.deepEqual(p, { native: true, touch: false, phone: false });
  });

  test('#phone and #desktop force the format', () => {
    assert.deepEqual(detect({ hash: '#phone' }), { native: false, touch: true, phone: true });
    assert.deepEqual(detect({ hash: '#desktop', coarsePointer: true, screen: { width: 390, height: 844 } }), {
      native: false,
      touch: true,
      phone: false,
    });
  });

  test('a browser without matchMedia support counts as non-touch', () => {
    assert.equal(detect({ matchMediaThrows: true }).touch, false);
  });
});

describe('config.createLayout and createTuning', () => {
  const { SS } = setup();
  const { createLayout, createTuning } = SS.config;

  test('desktop playfield is 480x270 (1920x1080 at scale 4)', () => {
    const L = createLayout({ phone: false }, { width: 1280, height: 720 });
    assert.equal(L.width * L.scale, 1920);
    assert.equal(L.height * L.scale, 1080);
    assert.equal(L.columns, 14);
  });

  test('phone playfield follows the screen ratio within limits', () => {
    assert.equal(createLayout({ phone: true }, { width: 390, height: 664 }).height, Math.floor((176 * 664) / 390));
    assert.equal(createLayout({ phone: true }, { width: 390, height: 2000 }).height, 380);
    assert.equal(createLayout({ phone: true }, { width: 600, height: 400 }).height, 240);
    assert.equal(createLayout({ phone: true }, { width: 0, height: 0 }).height, 300);
  });

  test('queen columns fit inside the formation on both formats', () => {
    [true, false].forEach((phone) => {
      const L = createLayout({ phone }, { width: 390, height: 700 });
      L.queenColumns.forEach((col) => assert.ok(col >= 0 && col < L.columns));
    });
  });

  test('phones auto-fire with adaptive difficulty; desktops fire per press, allow two players', () => {
    const phone = createTuning({ phone: true }, {});
    const desktop = createTuning({ phone: false }, {});
    assert.equal(phone.autoFire, true);
    assert.equal(phone.adaptiveDifficulty, true);
    assert.equal(phone.twoPlayerAllowed, false);
    assert.equal(desktop.autoFire, false);
    assert.equal(desktop.adaptiveDifficulty, false);
    assert.equal(desktop.twoPlayerAllowed, true);
    assert.equal(desktop.shotSpeed, 300);
    assert.ok(phone.bossHp < desktop.bossHp);
  });

  test('the version shown in the game matches package.json', () => {
    assert.equal(SS.config.VERSION, require('../../package.json').version);
  });
});
