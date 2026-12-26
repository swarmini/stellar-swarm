// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — vibration feedback when an enemy is hit.
 *
 * Three routes, used when available:
 *  - phone:      the Vibration API (Android browsers). Browsers block it inside
 *                cross-origin frames (such as an embedded preview). iPhone Safari has
 *                no Vibration API: the haptic tick of an iOS 18+ switch control is
 *                tried, but iOS only plays it in direct response to a tap;
 *  - gamepads:   the Gamepad API rumble (vibrationActuator), Chrome and Edge;
 *  - Fire TV:    the native wrapper's StellarSwarmTV.vibrate(player, ms) bridge,
 *                which rumbles the controller that player is using.
 */
(function (SS) {
  'use strict';

  // many phone motors cannot be felt below about 30 ms
  const PULSE = {
    hit: { ms: 40, strong: 0.3, weak: 0.6 },
    big: { ms: 90, strong: 0.8, weak: 0.7 },
    test: { ms: 200, strong: 0.8, weak: 0.8 },
  };
  /** Minimum gap between pulses for one player, so fast fire does not buzz non-stop. */
  const MIN_GAP_MS = 70;

  class Haptics {
    /**
     * @param {object} deps
     * @param {SS.Input} deps.input
     * @param {SS.Settings} deps.settings
     * @param {{native: boolean, touch: boolean}} deps.platform
     */
    constructor({ input, settings, platform }) {
      this.input = input;
      this.settings = settings;
      this.platform = platform;
      this.lastPulse = [0, 0];
      this.iosSwitch = null;
      this.refused = false; // the browser answered navigator.vibrate() with false
    }

    /**
     * What vibration can do on this device, for the settings dialog:
     * 'ok' | 'frame' (blocked: page is embedded in another site) | 'ios' | 'unsupported'
     */
    get support() {
      if (!navigator.vibrate) {
        const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        return ios ? 'ios' : 'unsupported';
      }
      return inForeignFrame() ? 'frame' : 'ok';
    }

    /** Called from the settings "Test vibration" button (a real tap, so iOS may tick too). */
    test() {
      this.vibrateDevice(PULSE.test.ms);
      this.rumbleGamepad(0, PULSE.test);
    }

    get enabled() {
      return this.settings.get('vibration') !== false;
    }

    /**
     * @param {number} player 0 or 1
     * @param {'hit'|'big'} kind
     */
    pulse(player, kind) {
      if (!this.enabled) return;
      const now = Date.now();
      if (now - this.lastPulse[player] < MIN_GAP_MS) return;
      this.lastPulse[player] = now;
      const p = PULSE[kind] || PULSE.hit;

      if (this.platform.native) {
        const bridge = window.StellarSwarmTV;
        if (bridge && bridge.vibrate) bridge.vibrate(player, p.ms);
        return;
      }
      if (this.platform.touch && player === 0) this.vibrateDevice(p.ms);
      this.rumbleGamepad(player, p);
    }

    vibrateDevice(ms) {
      if (navigator.vibrate) {
        let accepted = false;
        try {
          accepted = navigator.vibrate(ms);
        } catch (err) {
          accepted = false;
        }
        this.refused = !accepted;
        return;
      }
      // iPhone: toggling a hidden <input type="checkbox" switch> plays a system haptic (iOS 18+)
      if (!this.iosSwitch) {
        const label = document.createElement('label');
        label.setAttribute('aria-hidden', 'true');
        label.style.cssText = 'position:fixed;left:-100px;top:0;width:1px;height:1px;overflow:hidden;opacity:0';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.setAttribute('switch', '');
        input.tabIndex = -1;
        label.appendChild(input);
        document.body.appendChild(label);
        this.iosSwitch = label;
      }
      this.iosSwitch.click();
    }

    rumbleGamepad(player, p) {
      const pad = this.input.gamepadFor(player);
      const actuator = pad && pad.vibrationActuator;
      if (!actuator || !actuator.playEffect) return;
      try {
        const result = actuator.playEffect('dual-rumble', {
          duration: p.ms + 25,
          strongMagnitude: p.strong,
          weakMagnitude: p.weak,
        });
        if (result && result.catch) result.catch(() => {});
      } catch (err) {
        // rumble not supported by this controller or browser
      }
    }
  }

  /** True when the page runs inside a frame of another site, where vibration is blocked. */
  function inForeignFrame() {
    if (window.self === window.top) return false;
    try {
      return !window.top.location.href;
    } catch (err) {
      return true;
    }
  }

  SS.Haptics = Haptics;
})(window.StellarSwarm = window.StellarSwarm || {});
