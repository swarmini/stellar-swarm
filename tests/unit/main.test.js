// SPDX-License-Identifier: AGPL-3.0-or-later
'use strict';

const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { installBrowser, load, MODULES, seedRandom, restoreRandom } = require('./helpers/browser');

afterEach(restoreRandom);

/** Boots the whole game (main.js included) in a fake browser. */
function boot(options = {}) {
  seedRandom(9);
  const browser = installBrowser(options);
  const SS = load(MODULES);
  const { game, input, tilt, settings, layout } = SS.app;
  const el = browser.document.elements;
  const body = browser.document.body;
  let now = 0;
  const frame = (ms = 1000 / 60) => {
    now += ms;
    browser.runFrame(now);
  };
  return { SS, browser, game, input, tilt, settings, layout, el, body, frame };
}

const PHONE = { coarsePointer: true, screen: { width: 390, height: 844 }, viewport: { width: 390, height: 664 } };

describe('main: start-up', () => {
  test('desktop: 1920x1080 canvas fitted to the window, no touch classes', () => {
    const { el, body, layout, SS } = boot({ viewport: { width: 1280, height: 800 } });
    assert.equal(el.game.width, 1920);
    assert.equal(el.game.height, 1080);
    assert.equal(el.game.style.width, '1280px');
    assert.equal(el.game.style.height, '720px');
    assert.equal(body.classList.contains('touch'), false);
    assert.equal(body.classList.contains('phone'), false);
    assert.equal(layout.width, 480);
    assert.ok(SS.app.platform && SS.app.tuning);
  });

  test('a window wider than 16:9 is limited by its height', () => {
    const { el } = boot({ viewport: { width: 2000, height: 540 } });
    assert.equal(el.game.style.height, '540px');
    assert.equal(el.game.style.width, '960px');
  });

  test('phone: portrait playfield that fills the screen', () => {
    const { el, body, layout } = boot(PHONE);
    assert.equal(body.classList.contains('touch'), true);
    assert.equal(body.classList.contains('phone'), true);
    assert.equal(layout.width, 176);
    assert.equal(el.game.style.width, '390px');
    assert.equal(el.game.height, layout.height * 4);
  });

  test('phone: the safe-area padding at the top is left free', () => {
    const browser = installBrowser(PHONE);
    browser.document.body.style.paddingTop = '44px';
    seedRandom(1);
    const SS = load(MODULES);
    assert.equal(SS.app.layout.height, Math.floor((176 * (664 - 44)) / 390));
  });

  test('a document without a measured size falls back to the window size', () => {
    const browser = installBrowser({ viewport: { width: 960, height: 540 } });
    browser.document.documentElement.clientWidth = 0;
    browser.document.documentElement.clientHeight = 0;
    seedRandom(1);
    load(MODULES);
    assert.equal(browser.document.elements.game.style.width, '960px');
  });

  test('Fire TV: native class and the Android bridge functions', () => {
    const { body, browser, game, input } = boot({ userAgent: 'Mozilla/5.0 (Linux; Android 9) StellarSwarmTV' });
    assert.equal(body.classList.contains('native'), true);
    assert.equal(browser.window.nativeIsInGame(), false);
    browser.window.nativeKey('fire', true, 1);
    assert.equal(input.devicePresses(1, 'fire'), 1);
    game.startGame(1);
    assert.equal(browser.window.nativeIsInGame(), true);
  });

  test('the sound starts muted when the player turned it off', () => {
    const { SS } = boot({ storage: { 'stellar-swarm.settings': JSON.stringify({ audio: false, version: 2 }) } });
    assert.equal(SS.app.game.sound.muted, true);
  });

  test('optional page elements (fullscreen button, controller status) may be missing', () => {
    assert.doesNotThrow(() => boot({ missing: ['fullscreen', 'pad-status'] }));
    const { input } = boot({ missing: ['pad-status'] });
    assert.doesNotThrow(() => input.onPadCountChange(1));
  });
});

describe('main: frame loop', () => {
  test('each frame updates the game, draws it, and asks for the next frame', () => {
    const { browser, game, el, frame } = boot();
    assert.equal(browser.frames.length, 1);
    frame();
    assert.equal(game.time, 0, 'the first frame only sets the clock');
    frame(16);
    assert.ok(Math.abs(game.time - 0.016) < 1e-9);
    assert.ok(el.game.context.calls.length > 0, 'drawn');
    assert.equal(browser.frames.length, 1, 'next frame requested');
  });

  test('long frames are slowed down to 1/30 s instead of skipping ahead', () => {
    const { game, frame } = boot();
    frame();
    frame(500);
    assert.ok(Math.abs(game.time - 1 / 30) < 1e-9);
  });

  test('one-frame presses are cleared after each frame', () => {
    const { input, browser, frame } = boot();
    frame();
    browser.window.dispatch('keydown', { code: 'KeyZ' });
    frame();
    assert.equal(input.pressCount(['KeyZ']), 0);
  });

  test('pressing Enter starts a game; the page knows it is in a game and playing', () => {
    const { browser, body, game, frame } = boot();
    frame();
    browser.window.dispatch('keydown', { code: 'Enter' });
    frame();
    assert.equal(game.isInGame(), true);
    assert.equal(body.classList.contains('in-game'), true);
    assert.equal(body.classList.contains('playing'), true);
    assert.equal(browser.document.fullscreenRequests, 1, 'desktop games go fullscreen');
    game.paused = true;
    frame();
    assert.equal(body.classList.contains('playing'), false);
  });

  test('phones do not force fullscreen when a game starts', () => {
    const { game, browser, frame } = boot(PHONE);
    frame();
    game.startGame(1);
    frame();
    assert.equal(browser.document.fullscreenRequests || 0, 0);
  });

  test('hiding the page pauses the game', () => {
    const { browser, game } = boot();
    game.startGame(1);
    browser.document.dispatch('visibilitychange');
    assert.equal(game.paused, false, 'still visible');
    browser.document.hidden = true;
    browser.document.dispatch('visibilitychange');
    assert.equal(game.paused, true);
  });

  test('controller status line in the help panel', () => {
    const { input, el } = boot();
    input.onPadCountChange(0);
    assert.match(el['pad-status'].textContent, /No controller/);
    input.onPadCountChange(1);
    assert.equal(el['pad-status'].textContent, '1 controller connected.');
    input.onPadCountChange(2);
    assert.match(el['pad-status'].textContent, /^2 controllers connected/);
  });
});

describe('main: resizing', () => {
  test('rotating the phone or showing the browser bars resizes the playfield', () => {
    const { browser, layout, el, game, frame } = boot(PHONE);
    game.startGame(1);
    frame();
    const before = layout.height;
    browser.document.documentElement.clientHeight = 500;
    browser.window.dispatch('resize');
    assert.notEqual(layout.height, before);
    assert.equal(el.game.height, layout.height * 4);
    assert.equal(game.players[0].y, layout.height - layout.shipBottom);
    browser.window.dispatch('orientationchange');
    assert.equal(el.game.height, layout.height * 4);
  });

  test('desktop: resizing only rescales the canvas on screen', () => {
    const { browser, el } = boot();
    browser.document.documentElement.clientWidth = 960;
    browser.document.documentElement.clientHeight = 540;
    browser.document.dispatch('fullscreenchange');
    assert.equal(el.game.width, 1920);
    assert.equal(el.game.style.width, '960px');
    browser.document.dispatch('webkitfullscreenchange');
    assert.equal(el.game.style.height, '540px');
  });
});

describe('main: fullscreen', () => {
  test('F toggles fullscreen; the help-panel button enters it', () => {
    const { browser, el } = boot();
    browser.window.dispatch('keydown', { code: 'KeyF' });
    assert.ok(browser.document.fullscreenElement);
    browser.window.dispatch('keydown', { code: 'KeyF' });
    assert.equal(browser.document.fullscreenElement, null);
    el.fullscreen.dispatch('click');
    assert.ok(browser.document.fullscreenElement);
    el.fullscreen.dispatch('click');
    assert.equal(browser.document.fullscreenRequests, 2, 'already fullscreen: no new request');
  });

  test('older Safari uses the webkit-prefixed API', () => {
    const browser = installBrowser();
    const root = browser.document.documentElement;
    let requested = 0;
    root.webkitRequestFullscreen = () => {
      requested++;
      browser.document.webkitFullscreenElement = root;
    };
    delete root.requestFullscreen;
    let exited = 0;
    browser.document.exitFullscreen = undefined;
    browser.document.webkitExitFullscreen = () => {
      exited++;
      browser.document.webkitFullscreenElement = null;
    };
    seedRandom(1);
    load(MODULES);
    browser.window.dispatch('keydown', { code: 'KeyF' });
    browser.window.dispatch('keydown', { code: 'KeyF' });
    assert.deepEqual([requested, exited], [1, 1]);
  });

  test('where fullscreen is not allowed or not available the game stays windowed', () => {
    const blocked = boot({ fullscreenThrows: true });
    assert.doesNotThrow(() => blocked.browser.window.dispatch('keydown', { code: 'KeyF' }));
    const browser = installBrowser();
    delete browser.document.documentElement.requestFullscreen;
    seedRandom(1);
    load(MODULES);
    assert.doesNotThrow(() => browser.window.dispatch('keydown', { code: 'KeyF' }));
    const failingExit = boot();
    failingExit.browser.window.dispatch('keydown', { code: 'KeyF' });
    failingExit.browser.document.exitFullscreen = () => {
      throw new Error('denied');
    };
    assert.doesNotThrow(() => failingExit.browser.window.dispatch('keydown', { code: 'KeyF' }));
  });

  test('Fire TV is always fullscreen: no request is made', () => {
    const { browser } = boot({ userAgent: 'StellarSwarmTV' });
    browser.window.dispatch('keydown', { code: 'KeyF' });
    assert.equal(browser.document.fullscreenRequests || 0, 0);
  });
});

describe('main: phone buttons and settings', () => {
  test('the pause button pauses the game', () => {
    const { el, game, frame } = boot(PHONE);
    frame();
    game.startGame(1);
    let prevented = 0;
    el['pause-button'].dispatch('pointerdown', { preventDefault: () => prevented++ });
    frame();
    assert.equal(game.paused, true);
    assert.equal(prevented, 1);
  });

  test('the settings button opens the dialog and pauses; the game waits while it is open', () => {
    const { el, game, tilt, frame } = boot(PHONE);
    game.startGame(1);
    frame();
    el['settings-button'].dispatch('click');
    assert.equal(el.settings.hidden, false);
    assert.equal(game.paused, true);
    game.paused = false;
    const t = game.time;
    frame();
    assert.equal(game.time, t, 'no updates behind the dialog');
    let calibrated = 0;
    tilt.calibrate = () => calibrated++;
    el['settings-close'].dispatch('click');
    assert.equal(calibrated, 1, 'closing the dialog makes the current position neutral');
  });

  test('tilt off (default): touching the screen never starts the motion sensor', () => {
    const { el, tilt } = boot(PHONE);
    el.game.dispatch('touchend');
    el.game.dispatch('click');
    assert.equal(tilt.listening, false);
  });

  test('tilt on: the sensor starts at once, or on the first touch where iOS asks permission', () => {
    const saved = { 'stellar-swarm.settings': JSON.stringify({ tilt: true, version: 2 }) };
    const android = boot(Object.assign({ storage: saved }, PHONE));
    assert.equal(android.tilt.listening, true);
    const ios = boot(Object.assign({ storage: saved, deviceOrientationPermission: () => Promise.resolve('granted') }, PHONE));
    assert.equal(ios.tilt.listening, false, 'iOS only allows the request from a touch');
    ios.el.game.dispatch('touchend');
    assert.equal(ios.tilt.listening, true);
  });

  test('the updater waits while a game is running or the dialog is open', () => {
    let reloads = 0;
    const browser = installBrowser({
      protocol: 'https:',
      build: 'old',
      fetch: () => Promise.resolve({ ok: true, text: () => Promise.resolve('new') }),
    });
    browser.location.reload = () => reloads++;
    seedRandom(1);
    const SS = load(MODULES);
    SS.app.game.startGame(1);
    return new Promise((resolve) => setImmediate(resolve)).then(() => {
      browser.runFrame(16);
      assert.equal(reloads, 0, 'in a game');
      SS.app.game.endGame();
      browser.runFrame(32);
      assert.equal(reloads, 1, 'game over: safe to reload');
    });
  });
});
