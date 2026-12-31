// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — unified input.
 *
 * Sources: keyboard, up to two gamepads (Gamepad API), the Fire TV bridge,
 * touch (tap to fire, drag to steer) and on-screen buttons.
 *
 * Everything is reduced to string codes:
 *   keyboard        KeyboardEvent.code, e.g. 'ArrowLeft', 'Space'
 *   gamepads        'pad0:fire', 'pad1:left', ...
 *   Fire TV bridge  'tv0:fire', 'tv1:right', ...
 *   touch           'touch:tap'
 *   UI buttons      'ui:pause'
 * `held` holds codes currently down; `presses` counts presses since the last
 * frame, so a quick double tap inside one frame still fires twice.
 *
 * Shooting is press-based only: holding a button never auto-fires.
 */
window.StellarSwarm = window.StellarSwarm || {};

(function (SS) {
  'use strict';

  const KEYS = {
    solo: {
      left: ['ArrowLeft', 'KeyA'],
      right: ['ArrowRight', 'KeyD'],
      fire: ['Space', 'KeyZ', 'KeyW', 'ArrowUp', 'ShiftRight'],
    },
    duo: [
      { left: ['KeyA'], right: ['KeyD'], fire: ['KeyW', 'Space', 'KeyZ'] },
      { left: ['ArrowLeft'], right: ['ArrowRight'], fire: ['ArrowUp', 'ShiftRight'] },
    ],
    confirm: ['Enter', 'Space', 'KeyZ'],
    pause: ['KeyP', 'Escape'],
    menu: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyS', 'KeyA', 'KeyD'],
  };

  /** Keys whose browser default (scrolling, button activation) must not happen. */
  const SWALLOWED_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Enter', 'ShiftRight']);

  /** W3C "standard" gamepad mapping, used by browsers for most modern controllers. */
  const PAD = {
    fireButtons: [0, 2, 3, 4, 5, 6, 7], // bottom, left and top face buttons, shoulders, triggers
    startButtons: [9, 8], // Start/Menu/Options, Select/View/Share
    up: 12,
    down: 13,
    left: 14,
    right: 15,
    stickDeadZone: 0.3,
    menuDeadZone: 0.5,
  };

  const DEVICE_ACTIONS = ['left', 'right', 'up', 'down', 'fire', 'start'];
  const DEVICE_SLOTS = [0, 1];

  /** Drag distance → ship movement multiplier (a little faster than the finger). */
  const DRAG_GAIN = 1.3;

  class Input {
    /**
     * @param {object} options
     * @param {HTMLCanvasElement} options.canvas
     * @param {{native: boolean, touch: boolean}} options.platform
     * @param {number} options.playfieldWidth logical width, used to convert drag distance
     * @param {() => void} [options.onActivity] called on any user input (unlocks audio)
     */
    constructor({ canvas, platform, playfieldWidth, onActivity }) {
      this.platform = platform;
      this.playerCount = 1;
      this.onActivity = onActivity || function () {};
      this.held = new Set();
      this.presses = new Map();
      this.pads = [{}, {}];
      this.padIndices = [-1, -1]; // Gamepad API index of each player's controller
      this.padCount = 0;
      this.onPadCountChange = null;
      this.drag = { pointerId: null, lastX: 0, dx: 0 };

      window.addEventListener('keydown', (event) => this.handleKeyDown(event));
      window.addEventListener('keyup', (event) => this.held.delete(event.code));
      window.addEventListener('blur', () => this.held.clear());
      if (platform.touch) this.bindTouch(canvas, playfieldWidth);
    }

    /* ---------- event sources ---------- */

    handleKeyDown(event) {
      this.onActivity();
      if (SWALLOWED_KEYS.has(event.code)) event.preventDefault();
      if (!event.repeat && !this.held.has(event.code)) this.addPress(event.code);
      this.held.add(event.code);
    }

    /** Fire TV / Android bridge. @param {string} action one of DEVICE_ACTIONS */
    nativeKey(action, down, player) {
      if (DEVICE_ACTIONS.indexOf(action) < 0) return;
      const code = 'tv' + (player ? 1 : 0) + ':' + action;
      this.onActivity();
      if (down) {
        if (!this.held.has(code)) this.addPress(code);
        this.held.add(code);
      } else {
        this.held.delete(code);
      }
    }

    /** On-screen buttons, e.g. uiPress('ui:pause'). */
    uiPress(code) {
      this.onActivity();
      this.addPress(code);
    }

    bindTouch(canvas, playfieldWidth) {
      canvas.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        this.onActivity();
        this.addPress('touch:tap'); // every touch fires (or starts / resumes)
        if (this.drag.pointerId !== null) return; // another finger is already steering
        this.drag.pointerId = event.pointerId;
        this.drag.lastX = event.clientX;
        try {
          canvas.setPointerCapture(event.pointerId);
        } catch (err) {
          /* capture is optional */
        }
      });
      canvas.addEventListener('pointermove', (event) => {
        if (event.pointerId !== this.drag.pointerId) return;
        event.preventDefault();
        const toLogical = playfieldWidth / (canvas.clientWidth || playfieldWidth);
        this.drag.dx += (event.clientX - this.drag.lastX) * toLogical * DRAG_GAIN;
        this.drag.lastX = event.clientX;
      });
      const endDrag = (event) => {
        if (event.pointerId === this.drag.pointerId) this.drag.pointerId = null;
      };
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((type) => canvas.addEventListener(type, endDrag));
    }

    pollGamepads() {
      const previous = this.pads;
      this.pads = [{}, {}];
      const list = navigator.getGamepads ? navigator.getGamepads() : [];
      let slot = 0;
      for (let i = 0; i < list.length && slot < 2; i++) {
        const gamepad = list[i];
        if (!gamepad) continue;
        const state = readGamepad(gamepad);
        DEVICE_ACTIONS.forEach((action) => {
          if (state[action] && !previous[slot][action]) this.addPress('pad' + slot + ':' + action);
        });
        if (state.fire || state.start) this.onActivity();
        this.padIndices[slot] = gamepad.index;
        this.pads[slot++] = state;
      }
      if (slot !== this.padCount) {
        this.padCount = slot;
        if (this.onPadCountChange) this.onPadCountChange(slot);
      }
    }

    /** The Gamepad object of a player's controller, or null (used for rumble). */
    gamepadFor(slot) {
      const index = this.padIndices[slot];
      if (index < 0 || !navigator.getGamepads) return null;
      return navigator.getGamepads()[index] || null;
    }

    /* ---------- frame lifecycle ---------- */

    beginFrame() {
      // on Fire TV controllers arrive through the native bridge instead
      if (!this.platform.native) this.pollGamepads();
    }

    endFrame() {
      this.presses.clear();
    }

    /** Horizontal drag since the last call, in logical pixels. */
    consumeDrag() {
      const dx = this.drag.dx;
      this.drag.dx = 0;
      return dx;
    }

    /* ---------- queries ---------- */

    addPress(code) {
      this.presses.set(code, (this.presses.get(code) || 0) + 1);
    }

    pressCount(codes) {
      return codes.reduce((sum, code) => sum + (this.presses.get(code) || 0), 0);
    }

    wasPressed(code) {
      return this.presses.has(code);
    }

    anyHeld(codes) {
      return codes.some((code) => this.held.has(code));
    }

    deviceHeld(slot, action) {
      return this.held.has('tv' + slot + ':' + action) || !!this.pads[slot][action];
    }

    devicePresses(slot, action) {
      return this.pressCount(['tv' + slot + ':' + action, 'pad' + slot + ':' + action]);
    }

    anyDevicePressed(actions) {
      return DEVICE_SLOTS.some((slot) => actions.some((action) => this.devicePresses(slot, action) > 0));
    }

    /**
     * Solo: every keyboard layout and both controllers drive player 1.
     * Two players: left keyboard half + controller 1 → player 1; arrows + controller 2 → player 2.
     */
    setPlayerCount(count) {
      this.playerCount = count;
    }

    /**
     * Controls for one ship this frame.
     * @returns {{left: boolean, right: boolean, fire: number}} fire = number of presses
     */
    playerControls(index) {
      const twoPlayer = this.playerCount > 1;
      const keys = twoPlayer ? KEYS.duo[index] : KEYS.solo;
      const slots = twoPlayer ? [index] : DEVICE_SLOTS;
      let left = this.anyHeld(keys.left);
      let right = this.anyHeld(keys.right);
      let fire = this.pressCount(keys.fire);
      slots.forEach((slot) => {
        left = left || this.deviceHeld(slot, 'left');
        right = right || this.deviceHeld(slot, 'right');
        fire += this.devicePresses(slot, 'fire');
      });
      if (index === 0) fire += this.pressCount(['touch:tap']);
      return { left, right, fire };
    }

    get confirmPressed() {
      return this.pressCount(KEYS.confirm) > 0 || this.wasPressed('touch:tap') || this.anyDevicePressed(['fire', 'start']);
    }

    get pausePressed() {
      return this.pressCount(KEYS.pause) > 0 || this.wasPressed('ui:pause') || this.anyDevicePressed(['start']);
    }

    get tapped() {
      return this.wasPressed('touch:tap');
    }

    get menuMoved() {
      return this.pressCount(KEYS.menu) > 0 || this.anyDevicePressed(['up', 'down', 'left', 'right']);
    }
  }

  function readGamepad(gamepad) {
    const buttons = gamepad.buttons;
    const axes = gamepad.axes || [];
    const down = (index) => !!buttons[index] && (buttons[index].pressed || buttons[index].value > 0.5);
    const x = axes[0] || 0;
    const y = axes[1] || 0;
    return {
      fire: PAD.fireButtons.some(down),
      start: PAD.startButtons.some(down),
      left: down(PAD.left) || x < -PAD.stickDeadZone,
      right: down(PAD.right) || x > PAD.stickDeadZone,
      up: down(PAD.up) || y < -PAD.menuDeadZone,
      down: down(PAD.down) || y > PAD.menuDeadZone,
    };
  }

  SS.Input = Input;
})(window.StellarSwarm);
