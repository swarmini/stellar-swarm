// SPDX-License-Identifier: AGPL-3.0-or-later
'use strict';

const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setup, fakeSettings, FakeAudioContext } = require('./helpers/browser');

/** The page's build stamp for a test: null = no <meta name="build"> at all, undefined = 'build-1'. */
function buildStamp(option) {
  if (option === null) return undefined;
  return option === undefined ? 'build-1' : option;
}

describe('Haptics', () => {
  let now;
  beforeEach((t) => {
    now = 1000;
    t.mock.method(Date, 'now', () => now);
  });

  function create(options = {}) {
    const vibrations = [];
    const browserOptions = Object.assign(
      {
        vibrate: (ms) => {
          vibrations.push(ms);
          return options.accept !== false;
        },
      },
      options.browser
    );
    const { SS, browser } = setup(browserOptions);
    const rumbles = [];
    const pad = {
      vibrationActuator: {
        playEffect: (type, params) => {
          rumbles.push([type, params]);
          if (options.rumbleThrows) throw new Error('unsupported');
          return options.rumbleRejects ? Promise.reject(new Error('busy')) : Promise.resolve('complete');
        },
      },
    };
    const input = { gamepadFor: (slot) => (options.pads || [pad, null])[slot] };
    const settings = fakeSettings(options.settings);
    const platform = Object.assign({ native: false, touch: true }, options.platform);
    const haptics = new SS.Haptics({ input, settings, platform });
    return { SS, browser, haptics, vibrations, rumbles, settings };
  }

  test('support: ok, embedded frame, iPhone/iPad, or unsupported', () => {
    assert.equal(create().haptics.support, 'ok');

    const framed = create();
    framed.browser.window.self = {};
    framed.browser.window.top = {
      get location() {
        throw new Error('cross-origin');
      },
    };
    assert.equal(framed.haptics.support, 'frame');
    framed.browser.window.top = { location: { href: 'https://same.site/' } };
    assert.equal(framed.haptics.support, 'ok', 'same-site frames can vibrate');
    framed.browser.window.top = { location: { href: '' } };
    assert.equal(framed.haptics.support, 'frame');

    const iphone = create({ browser: { vibrate: null, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X)' } });
    assert.equal(iphone.haptics.support, 'ios');
    const ipad = create({ browser: { vibrate: null, navigatorPlatform: 'MacIntel', maxTouchPoints: 5 } });
    assert.equal(ipad.haptics.support, 'ios', 'iPadOS reports itself as a Mac');
    const mac = create({ browser: { vibrate: null } });
    assert.equal(mac.haptics.support, 'unsupported');
  });

  test('a hit vibrates the phone and rumbles the controller of that player', () => {
    const { haptics, vibrations, rumbles } = create();
    haptics.pulse(0, 'hit');
    assert.deepEqual(vibrations, [40]);
    assert.equal(rumbles.length, 1);
    assert.equal(rumbles[0][0], 'dual-rumble');
    assert.deepEqual(rumbles[0][1], { duration: 65, strongMagnitude: 0.3, weakMagnitude: 0.6 });
  });

  test('big hits are longer; unknown kinds count as a normal hit', () => {
    const { haptics, vibrations } = create();
    haptics.pulse(0, 'big');
    now += 100;
    haptics.pulse(0, 'whatever');
    assert.deepEqual(vibrations, [90, 40]);
  });

  test('pulses closer than 70 ms for the same player are skipped', () => {
    const { haptics, vibrations, rumbles } = create({ pads: [{ vibrationActuator: null }, { vibrationActuator: { playEffect: () => {} } }] });
    haptics.pulse(0, 'hit');
    now += 30;
    haptics.pulse(0, 'hit');
    haptics.pulse(1, 'hit'); // the other player has its own gap
    now += 70;
    haptics.pulse(0, 'hit');
    assert.deepEqual(vibrations, [40, 40]);
    assert.equal(rumbles.length, 0);
  });

  test('player 2 never vibrates the phone; desktops only rumble controllers', () => {
    const phone = create();
    phone.haptics.pulse(1, 'hit');
    assert.deepEqual(phone.vibrations, []);
    const desktop = create({ platform: { touch: false } });
    desktop.haptics.pulse(0, 'hit');
    assert.deepEqual(desktop.vibrations, []);
    assert.equal(desktop.rumbles.length, 1);
  });

  test('turned off in the settings: nothing at all', () => {
    const { haptics, vibrations, rumbles } = create({ settings: { vibration: false } });
    assert.equal(haptics.enabled, false);
    haptics.pulse(0, 'big');
    assert.deepEqual(vibrations, []);
    assert.equal(rumbles.length, 0);
  });

  test('Fire TV: the native bridge rumbles the right controller', () => {
    const { haptics, browser, vibrations } = create({ platform: { native: true, touch: false } });
    const calls = [];
    browser.window.StellarSwarmTV = { vibrate: (player, ms) => calls.push([player, ms]) };
    haptics.pulse(1, 'big');
    assert.deepEqual(calls, [[1, 90]]);
    assert.deepEqual(vibrations, []);
    delete browser.window.StellarSwarmTV;
    now += 100;
    assert.doesNotThrow(() => haptics.pulse(1, 'hit'), 'older wrapper without the bridge');
  });

  test('a refused vibration is remembered for the settings dialog', () => {
    const { haptics } = create({ accept: false });
    haptics.test();
    assert.equal(haptics.refused, true);
    const throwing = create({
      browser: {
        vibrate: () => {
          throw new Error('blocked');
        },
      },
    });
    throwing.haptics.test();
    assert.equal(throwing.haptics.refused, true);
    const ok = create();
    ok.haptics.test();
    assert.equal(ok.haptics.refused, false);
    assert.deepEqual(ok.vibrations, [200]);
    assert.equal(ok.rumbles[0][1].duration, 225);
  });

  test('controllers that cannot rumble are ignored without errors', async () => {
    const throwing = create({ rumbleThrows: true });
    assert.doesNotThrow(() => throwing.haptics.pulse(0, 'hit'));
    const rejecting = create({ rumbleRejects: true });
    rejecting.haptics.pulse(0, 'hit');
    await new Promise((resolve) => setImmediate(resolve)); // the rejection is handled
    const none = create({ pads: [null, null] });
    assert.doesNotThrow(() => none.haptics.pulse(0, 'hit'));
    const old = create({ pads: [{ vibrationActuator: { type: 'dual-rumble' } }, null] });
    assert.doesNotThrow(() => old.haptics.pulse(0, 'hit'));
    const quiet = create({ pads: [{ vibrationActuator: { playEffect: () => undefined } }, null] });
    assert.doesNotThrow(() => quiet.haptics.pulse(0, 'hit'));
  });

  test('a phone without the Vibration API still rumbles controllers', () => {
    const { haptics, rumbles } = create({ browser: { vibrate: null } });
    haptics.test();
    assert.equal(haptics.refused, false);
    assert.equal(rumbles.length, 1);
  });
});

describe('Updater', () => {
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  let now;
  beforeEach((t) => {
    now = 100000;
    t.mock.method(Date, 'now', () => now);
  });

  function create(options = {}) {
    const latest = { text: options.latest === undefined ? 'build-2' : options.latest, ok: options.ok !== false };
    const calls = [];
    const { SS, browser } = setup({
      // null = the page has no <meta name="build"> at all
      build: buildStamp(options.build),
      protocol: options.protocol || 'https:',
      fetch: (url, init) => {
        calls.push([url, init]);
        if (options.offline) return Promise.reject(new Error('offline'));
        return Promise.resolve({ ok: latest.ok, text: () => Promise.resolve(latest.text) });
      },
    });
    const state = { busy: !!options.busy };
    const updater = new SS.Updater(() => state.busy);
    return { updater, browser, calls, state, latest };
  }

  test('copies without a build stamp (file, apps, previews) never check', async () => {
    for (const options of [{ build: '' }, { protocol: 'file:' }]) {
      const { updater, calls, browser } = create(options);
      updater.tick();
      await flush();
      assert.equal(calls.length, 0);
      assert.equal(browser.location.reloads, 0);
    }
    const noMeta = create({ build: null });
    assert.equal(noMeta.updater.build, '');
  });

  test('a newer build on the server reloads the page when idle', async () => {
    const { calls, browser } = create();
    await flush();
    assert.equal(calls.length, 1);
    assert.match(calls[0][0], /^build\.txt\?t=\d+$/);
    assert.deepEqual(calls[0][1], { cache: 'no-store' });
    assert.equal(browser.location.reloads, 1);
  });

  test('during a game the reload waits for the title screen', async () => {
    const { updater, browser, state } = create({ busy: true });
    await flush();
    assert.equal(browser.location.reloads, 0);
    assert.equal(updater.pending, true);
    updater.tick();
    assert.equal(browser.location.reloads, 0);
    state.busy = false;
    updater.tick();
    assert.equal(browser.location.reloads, 1);
  });

  test('same build, empty answer, server error or offline: no reload', async () => {
    for (const options of [{ latest: 'build-1' }, { latest: '  ' }, { ok: false }, { offline: true }]) {
      const { browser, updater } = create(options);
      await flush();
      assert.equal(browser.location.reloads, 0, JSON.stringify(options));
      assert.equal(updater.pending, false);
    }
  });

  test('checks again when the page comes back, at most every 2 seconds', async () => {
    const { browser, calls } = create({ latest: 'build-1' });
    await flush();
    browser.window.dispatch('pageshow');
    browser.document.dispatch('visibilitychange');
    assert.equal(calls.length, 1, 'throttled');
    now += 2001;
    browser.document.hidden = true;
    browser.document.dispatch('visibilitychange');
    assert.equal(calls.length, 1, 'not while hidden');
    browser.document.hidden = false;
    browser.document.dispatch('visibilitychange');
    assert.equal(calls.length, 2);
    now += 2001;
    browser.window.dispatch('pageshow');
    assert.equal(calls.length, 3);
  });

  test('long sessions re-check every 10 minutes from the frame loop', async () => {
    const { updater, calls } = create({ latest: 'build-1' });
    await flush();
    now += 9 * 60 * 1000;
    updater.tick();
    assert.equal(calls.length, 1);
    now += 2 * 60 * 1000;
    updater.tick();
    assert.equal(calls.length, 2);
  });
});

describe('Sound', () => {
  afterEach(() => {
    FakeAudioContext.instances.length = 0;
    FakeAudioContext.failNext = false;
  });

  test('silent until unlocked by a user gesture', () => {
    const { SS } = setup();
    const sound = new SS.Sound();
    sound.play('shot');
    assert.equal(FakeAudioContext.instances.length, 0);
    sound.unlock();
    const ctx = FakeAudioContext.instances[0];
    assert.equal(ctx.state, 'running', 'resumed');
    sound.unlock();
    assert.equal(FakeAudioContext.instances.length, 1, 'one context only');
    assert.equal(ctx.resumeCount, 1, 'resumed only while suspended');
  });

  test('every effect plays tones and/or noise', () => {
    const { SS } = setup();
    const sound = new SS.Sound();
    sound.unlock();
    const ctx = FakeAudioContext.instances[0];
    const effects = [
      'shot', 'laser', 'bomb', 'menu', 'enemyHit', 'queenHit', 'playerHit', 'powerUp', 'shieldHit',
      'dive', 'extraLife', 'gameStart', 'bossWarning', 'bossHit', 'stageClear',
    ];
    effects.forEach((name) => {
      const before = ctx.started.length;
      sound.play(name);
      assert.ok(ctx.started.length > before, name);
    });
    assert.ok(ctx.started.includes('noise'));
    assert.ok(ctx.started.includes('osc'));
  });

  test('muted or unknown effects play nothing', () => {
    const { SS } = setup();
    const sound = new SS.Sound();
    sound.unlock();
    const ctx = FakeAudioContext.instances[0];
    sound.play('nope');
    sound.muted = true;
    sound.play('shot');
    assert.equal(ctx.started.length, 0);
  });

  test('browsers without Web Audio, or refusing it, stay silent without errors', () => {
    const none = setup({ noAudio: true });
    const s1 = new none.SS.Sound();
    assert.doesNotThrow(() => s1.unlock());
    assert.equal(s1.ctx, null);

    const failing = setup();
    FakeAudioContext.failNext = true;
    const s2 = new failing.SS.Sound();
    s2.unlock();
    assert.equal(s2.ctx, null);
    s2.unlock();
    assert.ok(s2.ctx, 'retried on the next gesture');

    const stubborn = setup();
    const s3 = new stubborn.SS.Sound();
    s3.unlock();
    s3.ctx.state = 'suspended';
    s3.ctx.failResume = true;
    assert.doesNotThrow(() => s3.unlock());
  });

  test('older Safari: falls back to webkitAudioContext', () => {
    const { SS, browser } = setup({ noAudio: true });
    browser.window.webkitAudioContext = FakeAudioContext;
    const sound = new SS.Sound();
    sound.unlock();
    assert.ok(sound.ctx instanceof FakeAudioContext);
  });
});
