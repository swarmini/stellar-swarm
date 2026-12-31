// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A minimal fake browser for unit tests.
 *
 * The game modules are plain scripts that attach to `window.StellarSwarm` and
 * use a handful of browser globals (window, document, navigator, screen,
 * location, localStorage, canvas, Web Audio, Gamepad API...). This helper
 * installs just enough of each on `globalThis`, then loads the real files with
 * require(), so Node's coverage report measures the shipped code.
 */
'use strict';

const path = require('node:path');

const JS_DIR = path.join(__dirname, '..', '..', '..', 'web', 'js');

/** Load order used by web/index.html. */
const MODULES = [
  'util',
  'balance',
  'config',
  'sprites',
  'audio',
  'tilt',
  'input',
  'settings',
  'swarm',
  'powerups',
  'player',
  'effects',
  'haptics',
  'difficulty',
  'boss',
  'game',
  'render',
  'updater',
  'main',
];

/* ---------- events ---------- */

class FakeEventTarget {
  constructor() {
    this.listeners = {};
  }

  addEventListener(type, listener) {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(listener);
  }

  removeEventListener(type, listener) {
    this.listeners[type] = (this.listeners[type] || []).filter((l) => l !== listener);
  }

  /** Calls every listener of `type` with `event` (a plain object is enough). */
  dispatch(type, event) {
    const e = Object.assign({ type, target: this, preventDefault() {}, stopPropagation() {} }, event);
    (this.listeners[type] || []).slice().forEach((listener) => listener(e));
    return e;
  }

  listenerCount(type) {
    return (this.listeners[type] || []).length;
  }
}

/* ---------- canvas ---------- */

/**
 * 2D context that accepts every call and records them. `pixels` lists each
 * fillRect with the fillStyle in use, so tests can check colours.
 */
function createContext2D() {
  const calls = [];
  const pixels = [];
  const state = { calls, pixels };
  return new Proxy(state, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return (...args) => {
        calls.push([prop, args]);
        if (prop === 'fillRect') pixels.push({ x: args[0], y: args[1], color: target.fillStyle });
        return undefined;
      };
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
}

/* ---------- DOM ---------- */

class FakeElement extends FakeEventTarget {
  constructor(tag, id) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.id = id || '';
    this.hidden = false;
    this.textContent = '';
    this.className = '';
    this.value = '';
    this.checked = false;
    this.disabled = false;
    this.style = {};
    this.width = 300;
    this.height = 150;
    this.clientWidth = 0;
    this.parent = null;
    this.focused = false;
    this.classes = new Set();
    const classes = this.classes;
    this.classList = {
      toggle(name, force) {
        const on = force === undefined ? !classes.has(name) : !!force;
        if (on) classes.add(name);
        else classes.delete(name);
        return on;
      },
      contains: (name) => classes.has(name),
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
    };
    this.capturedPointer = null;
    this.context = null;
  }

  getContext() {
    if (!this.context) this.context = createContext2D();
    return this.context;
  }

  closest() {
    return this.parent || this;
  }

  focus() {
    this.focused = true;
  }

  setPointerCapture(id) {
    if (this.failPointerCapture) throw new Error('capture refused');
    this.capturedPointer = id;
  }
}

/** Element ids used by index.html and main.js / settings.js. */
const PAGE_IDS = [
  'game',
  'fullscreen',
  'pause-button',
  'settings-button',
  'pad-status',
  'settings',
  'setting-tilt',
  'setting-sensitivity',
  'setting-audio',
  'setting-vibration',
  'vibration-test',
  'vibration-status',
  'tilt-status',
  'tilt-permission',
  'app-version',
  'settings-close',
];

function createDocument(options) {
  const doc = new FakeEventTarget();
  const elements = {};
  PAGE_IDS.forEach((id) => (elements[id] = new FakeElement(id === 'game' ? 'canvas' : 'div', id)));
  (options.missing || []).forEach((id) => delete elements[id]);
  elements.settings.hidden = true;
  // the vibration toggle sits inside a ".setting" row that gets hidden
  if (elements['setting-vibration']) elements['setting-vibration'].parent = new FakeElement('label', 'vibration-row');

  doc.elements = elements;
  doc.hidden = false;
  doc.fullscreenElement = null;
  doc.body = new FakeElement('body');
  doc.body.style.paddingTop = '0px';
  doc.documentElement = new FakeElement('html');
  doc.documentElement.clientWidth = options.viewport.width;
  doc.documentElement.clientHeight = options.viewport.height;
  doc.documentElement.requestFullscreen = function () {
    doc.fullscreenRequests = (doc.fullscreenRequests || 0) + 1;
    if (options.fullscreenThrows) throw new Error('not allowed');
    doc.fullscreenElement = doc.documentElement;
    return Promise.resolve();
  };
  doc.exitFullscreen = function () {
    doc.fullscreenElement = null;
  };
  doc.getElementById = (id) => elements[id] || null;
  doc.createElement = (tag) => new FakeElement(tag);
  doc.querySelector = (selector) => {
    if (selector === 'meta[name="build"]') return options.build === undefined ? null : { content: options.build };
    return null;
  };
  return doc;
}

/* ---------- storage ---------- */

function createStorage(initial, failing) {
  const data = Object.assign({}, initial);
  return {
    data,
    getItem(key) {
      if (failing) throw new Error('storage disabled');
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key, value) {
      if (failing) throw new Error('storage disabled');
      data[key] = String(value);
    },
    removeItem(key) {
      delete data[key];
    },
  };
}

/* ---------- Web Audio ---------- */

class FakeAudioParam {
  setValueAtTime() {}
  exponentialRampToValueAtTime() {}
}

class FakeAudioNode {
  constructor(log, kind) {
    this.kind = kind;
    this.log = log;
    this.frequency = new FakeAudioParam();
    this.gain = new FakeAudioParam();
  }

  connect() {}
  start() {
    this.log.push(this.kind);
  }
  stop() {}
}

class FakeAudioContext {
  constructor() {
    if (FakeAudioContext.failNext) {
      FakeAudioContext.failNext = false;
      throw new Error('no audio device');
    }
    this.state = 'suspended';
    this.currentTime = 0;
    this.sampleRate = 8000;
    this.destination = {};
    this.started = []; // kinds of nodes started: 'osc' or 'noise'
    this.resumeCount = 0;
    FakeAudioContext.instances.push(this);
  }

  resume() {
    this.resumeCount++;
    if (this.failResume) throw new Error('resume refused');
    this.state = 'running';
  }
  createOscillator() {
    return new FakeAudioNode(this.started, 'osc');
  }
  createGain() {
    return new FakeAudioNode(this.started, 'gain');
  }
  createBiquadFilter() {
    return new FakeAudioNode(this.started, 'filter');
  }
  createBufferSource() {
    return new FakeAudioNode(this.started, 'noise');
  }
  createBuffer(channels, length) {
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  }
}
FakeAudioContext.instances = [];
FakeAudioContext.failNext = false;

/* ---------- installation ---------- */

const GLOBALS = [
  'window',
  'document',
  'navigator',
  'screen',
  'location',
  'localStorage',
  'requestAnimationFrame',
  'getComputedStyle',
  'fetch',
];

/**
 * Installs a fresh fake browser on globalThis.
 * @param {object} [options]
 * @param {string} [options.userAgent]
 * @param {boolean} [options.coarsePointer] matchMedia('(pointer: coarse)')
 * @param {{width: number, height: number}} [options.screen]
 * @param {{width: number, height: number}} [options.viewport]
 * @param {string} [options.hash] location.hash, e.g. '#phone'
 * @param {string} [options.protocol] location.protocol
 * @param {object} [options.storage] initial localStorage contents (raw strings)
 * @param {boolean} [options.storageFails] every storage call throws
 * @param {Function|null} [options.vibrate] navigator.vibrate (null = missing)
 * @param {Array} [options.gamepads] navigator.getGamepads() result
 * @param {string} [options.build] content of <meta name="build">
 * @returns the fake browser (window, document, navigator, location, frames...)
 */
function installBrowser(options = {}) {
  const opts = Object.assign(
    {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 12_7_6) AppleWebKit/605.1.15 Safari/605.1.15',
      coarsePointer: false,
      screen: { width: 1920, height: 1080 },
      viewport: { width: 1920, height: 1080 },
      hash: '',
      protocol: 'file:',
      storage: {},
      storageFails: false,
      gamepads: [],
    },
    options
  );

  const win = new FakeEventTarget();
  win.self = win;
  win.top = win;
  win.innerWidth = opts.viewport.width;
  win.innerHeight = opts.viewport.height;
  win.localStorage = createStorage(opts.storage, opts.storageFails);
  win.matchMedia = opts.matchMediaThrows
    ? () => {
        throw new Error('matchMedia unsupported');
      }
    : (query) => ({ matches: query === '(pointer: coarse)' ? opts.coarsePointer : false });
  win.AudioContext = opts.noAudio ? undefined : FakeAudioContext;
  win.orientation = opts.windowOrientation;
  if (opts.deviceOrientationPermission !== undefined) {
    win.DeviceOrientationEvent = { requestPermission: opts.deviceOrientationPermission };
  } else {
    win.DeviceOrientationEvent = function DeviceOrientationEvent() {};
  }

  const nav = {
    userAgent: opts.userAgent,
    platform: opts.navigatorPlatform || 'MacIntel',
    maxTouchPoints: opts.maxTouchPoints || 0,
  };
  if (opts.vibrate !== null) nav.vibrate = opts.vibrate || (() => true);
  if (opts.gamepads !== null) nav.getGamepads = () => opts.gamepads;

  const loc = {
    hash: opts.hash,
    protocol: opts.protocol,
    href: opts.protocol + '//game/index.html',
    reloads: 0,
    reload() {
      loc.reloads++;
    },
  };

  const frames = [];
  const doc = createDocument(opts);
  const browser = {
    window: win,
    document: doc,
    navigator: nav,
    location: loc,
    screen: Object.assign({ orientation: opts.screenOrientation }, opts.screen),
    frames,
    options: opts,
    fetchCalls: [],
    /** Runs the next queued animation frame at time `now` (ms). */
    runFrame(now) {
      const callbacks = frames.splice(0, frames.length);
      callbacks.forEach((cb) => cb(now));
    },
  };

  const values = {
    window: win,
    document: doc,
    navigator: nav,
    screen: browser.screen,
    location: loc,
    localStorage: win.localStorage,
    requestAnimationFrame: (cb) => frames.push(cb),
    getComputedStyle: (el) => ({ paddingTop: el.style.paddingTop || '0px' }),
    fetch:
      opts.fetch ||
      ((url, init) => {
        browser.fetchCalls.push([url, init]);
        return Promise.resolve({ ok: true, text: () => Promise.resolve('') });
      }),
  };
  GLOBALS.forEach((name) => {
    Object.defineProperty(globalThis, name, { value: values[name], configurable: true, writable: true });
  });
  return browser;
}

/**
 * Loads game modules (fresh copies) into the installed fake browser.
 * @param {string[]} [names] defaults to every module except main
 * @returns the StellarSwarm namespace
 */
function load(names) {
  const list = names || MODULES.filter((name) => name !== 'main');
  window.StellarSwarm = {};
  list.forEach((name) => {
    const file = path.join(JS_DIR, name + '.js');
    delete require.cache[require.resolve(file)];
    require(file);
  });
  return window.StellarSwarm;
}

/** Installs a fake browser and loads every module except main. */
function setup(options) {
  const browser = installBrowser(options);
  const SS = load();
  return { browser, SS };
}

/* ---------- deterministic randomness ---------- */

const realRandom = Math.random;

/** Replaces Math.random with a seeded generator (mulberry32). */
function seedRandom(seed) {
  let a = seed >>> 0;
  Math.random = function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Makes Math.random return the given values in turn (then repeats the last). */
function fixedRandom(...values) {
  let i = 0;
  Math.random = () => values[Math.min(i++, values.length - 1)];
}

function restoreRandom() {
  Math.random = realRandom;
}

/* ---------- small fakes used by several tests ---------- */

/** Input double with the same query API as SS.Input. */
function fakeInput() {
  const input = {
    presses: new Set(),
    held: { left: false, right: false },
    fire: [0, 0],
    drag: 0,
    pausePressed: false,
    confirmPressed: false,
    tapped: false,
    menuMoved: false,
    pads: [null, null],
    playerCount: 1,
    setPlayerCount: (count) => (input.playerCount = count),
    wasPressed: (code) => input.presses.has(code),
    consumeDrag() {
      const dx = input.drag;
      input.drag = 0;
      return dx;
    },
    playerControls: (index) => ({
      left: index === 0 && input.held.left,
      right: index === 0 && input.held.right,
      fire: input.fire[index],
    }),
    gamepadFor: (slot) => input.pads[slot],
    /** Clears one-frame presses, like Input.endFrame(). */
    endFrame() {
      input.presses.clear();
      input.fire = [0, 0];
      input.pausePressed = false;
      input.confirmPressed = false;
      input.tapped = false;
      input.menuMoved = false;
    },
  };
  return input;
}

function fakeSound() {
  const played = [];
  return { played, muted: false, play: (name) => played.push(name), unlock() {} };
}

function fakeSettings(values) {
  const store = Object.assign({ tilt: false, tiltSensitivity: 1, audio: true, vibration: true }, values);
  return { values: store, get: (key) => store[key], set: (key, value) => (store[key] = value) };
}

function fakeTilt(steering) {
  return { calibrated: 0, steering: () => steering || 0, calibrate() { this.calibrated++; } };
}

function fakeHaptics() {
  const pulses = [];
  return { pulses, pulse: (player, kind) => pulses.push([player, kind]) };
}

module.exports = {
  MODULES,
  FakeAudioContext,
  FakeElement,
  createContext2D,
  installBrowser,
  load,
  setup,
  seedRandom,
  fixedRandom,
  restoreRandom,
  fakeInput,
  fakeSound,
  fakeSettings,
  fakeTilt,
  fakeHaptics,
};
