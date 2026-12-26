// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — vibration feedback when an enemy is hit.
 *
 * Three routes, used when available:
 *  - phone:      the Vibration API (Android browsers); on iPhone, where Safari has
 *                no Vibration API, the haptic tick of an iOS 18+ switch control;
 *  - gamepads:   the Gamepad API rumble (vibrationActuator), Chrome and Edge;
 *  - Fire TV:    the native wrapper's StellarSwarmTV.vibrate(player, ms) bridge,
 *                which rumbles the controller that player is using.
 */
(function (SS) {
  'use strict';

  const PULSE = {
    hit: { ms: 18, strong: 0.25, weak: 0.55 },
    big: { ms: 45, strong: 0.8, weak: 0.6 },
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
        navigator.vibrate(ms);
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

  SS.Haptics = Haptics;
})(window.StellarSwarm = window.StellarSwarm || {});
