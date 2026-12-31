// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — persisted settings and the settings dialog (phone only).
 */
window.StellarSwarm = window.StellarSwarm || {};

(function (SS) {
  'use strict';

  const { storage } = SS.util;
  const { STORAGE_KEYS } = SS.config;

  // tilt is off until the player turns it on, so no motion-sensor permission is asked by default
  const DEFAULTS = { tilt: false, tiltSensitivity: 1, audio: true, vibration: true };

  /**
   * What a saved value may be. Saved data is read back from the browser, where
   * anything on the same site (or the player) can change it: a value of the
   * wrong kind falls back to its default, and unknown keys are dropped.
   */
  const VALID = {
    tilt: (v) => typeof v === 'boolean',
    tiltSensitivity: (v) => typeof v === 'number' && v >= 0.5 && v <= 2,
    audio: (v) => typeof v === 'boolean',
    vibration: (v) => typeof v === 'boolean',
  };

  /**
   * Saved settings carry a version. Each step brings older ones up to date;
   * add a step and bump SETTINGS_VERSION when a saved value must change.
   */
  const SETTINGS_VERSION = 2;
  const UPGRADES = {
    2: (values) => (values.tilt = false), // tilt is opt-in from version 2
  };

  class Settings {
    constructor() {
      const saved = asObject(storage.get(STORAGE_KEYS.settings, {}));
      this.values = Object.assign({}, DEFAULTS);
      Object.keys(VALID).forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(saved, key) && VALID[key](saved[key])) this.values[key] = saved[key];
      });
      const version = Number.isInteger(saved.version) && saved.version >= 1 && saved.version <= SETTINGS_VERSION ? saved.version : 1;
      for (let v = version + 1; v <= SETTINGS_VERSION; v++) UPGRADES[v](this.values);
      if (this.values.version !== SETTINGS_VERSION) {
        this.values.version = SETTINGS_VERSION;
        storage.set(STORAGE_KEYS.settings, this.values);
      }
    }

    get(key) {
      return this.values[key];
    }

    set(key, value) {
      this.values[key] = value;
      storage.set(STORAGE_KEYS.settings, this.values);
    }
  }

  /** A stored value that is not a plain object (corrupted, or written by something else) counts as nothing saved. */
  function asObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  }

  const TILT_STATUS_TEXT = {
    'needs-permission': 'Tap "Enable motion sensors", then "Allow".',
    waiting: 'Waiting for motion sensor data…',
    denied: 'Motion access was denied. Close and reopen the page in Safari to try again.',
    blocked: 'Motion sensors are blocked in this window (for example inside the Claude app). Open the game directly in Safari or Chrome.',
  };

  const VIBRATION_STATUS_TEXT = {
    ok: 'Vibration is available. Felt nothing? Turn off silent mode / Do Not Disturb and check that vibration is on in the phone settings.',
    refused: 'The browser refused to vibrate. Check that vibration is on in the phone settings, or try Chrome.',
    frame: 'Vibration is blocked in this window (for example inside the Claude app). Open the game directly in Chrome or Safari.',
  };

  class SettingsDialog {
    /**
     * @param {object} options
     * @param {Settings} options.settings
     * @param {SS.TiltSensor} options.tilt
     * @param {SS.Sound} options.sound
     * @param {() => void} options.onOpen
     * @param {() => void} options.onClose
     */
    constructor({ settings, tilt, sound, haptics, onOpen, onClose }) {
      this.settings = settings;
      this.haptics = haptics;
      this.tilt = tilt;
      this.sound = sound;
      this.onOpen = onOpen;
      this.onClose = onClose;
      this.statusTimer = null;

      const $ = (id) => document.getElementById(id);
      this.root = $('settings');
      this.tiltToggle = $('setting-tilt');
      this.sensitivity = $('setting-sensitivity');
      this.audioToggle = $('setting-audio');
      this.vibrationToggle = $('setting-vibration');
      this.vibrationTest = $('vibration-test');
      this.vibrationStatus = $('vibration-status');
      // iPhone browsers (and a few others) cannot vibrate from a web page: hide the option
      this.vibrationAvailable = ['ok', 'frame'].indexOf(haptics.support) >= 0;
      if (!this.vibrationAvailable) {
        this.vibrationToggle.closest('.setting').hidden = true;
        this.vibrationTest.hidden = true;
        this.vibrationStatus.hidden = true;
      }
      this.status = $('tilt-status');
      this.permissionButton = $('tilt-permission');
      $('app-version').textContent = 'Version ' + SS.config.VERSION;

      this.tiltToggle.addEventListener('change', () => {
        settings.set('tilt', this.tiltToggle.checked);
        if (this.tiltToggle.checked) tilt.retryPermission();
        this.refresh();
      });
      this.sensitivity.addEventListener('input', () => {
        settings.set('tiltSensitivity', parseFloat(this.sensitivity.value) || 1);
      });
      this.audioToggle.addEventListener('change', () => {
        settings.set('audio', this.audioToggle.checked);
        sound.muted = !this.audioToggle.checked;
      });
      this.vibrationToggle.addEventListener('change', () => {
        settings.set('vibration', this.vibrationToggle.checked);
        this.refresh();
      });
      this.vibrationTest.addEventListener('click', () => {
        haptics.test();
        this.vibrationTested = true;
        this.refresh();
      });
      this.permissionButton.addEventListener('click', () => tilt.retryPermission());
      $('settings-close').addEventListener('click', () => this.close());
      this.root.addEventListener('click', (event) => {
        if (event.target === this.root) this.close();
      });
      document.addEventListener(
        'keydown',
        (event) => {
          if (event.key === 'Escape' && this.isOpen) {
            event.stopPropagation();
            this.close();
          }
        },
        true
      );
    }

    get isOpen() {
      return !this.root.hidden;
    }

    open() {
      this.tiltToggle.checked = this.settings.get('tilt');
      this.sensitivity.value = this.settings.get('tiltSensitivity');
      this.audioToggle.checked = !this.sound.muted;
      this.vibrationToggle.checked = this.settings.get('vibration') !== false;
      this.root.hidden = false;
      this.onOpen();
      this.tiltToggle.focus();
      this.refresh();
      clearInterval(this.statusTimer);
      this.statusTimer = setInterval(() => this.refresh(), 250);
    }

    close() {
      this.root.hidden = true;
      clearInterval(this.statusTimer);
      this.onClose();
    }

    /** Live tilt status line and the iOS permission button. */
    refreshVibration() {
      if (!this.vibrationAvailable) return;
      const on = this.settings.get('vibration') !== false;
      this.vibrationTest.hidden = !on;
      if (!on) {
        this.vibrationStatus.textContent = '';
        return;
      }
      let support = this.haptics.support;
      if (support === 'ok' && this.vibrationTested && this.haptics.refused) support = 'refused';
      // before the first test, only explain problems
      this.vibrationStatus.textContent = support === 'ok' && !this.vibrationTested ? '' : VIBRATION_STATUS_TEXT[support];
    }

    refresh() {
      this.refreshVibration();
      const enabled = this.settings.get('tilt');
      const status = this.tilt.status;
      this.sensitivity.disabled = !enabled;
      this.permissionButton.hidden = !(enabled && status === 'needs-permission');
      if (!enabled) {
        this.status.textContent = '';
        this.status.className = '';
      } else if (status === 'active') {
        this.status.textContent = 'Tilt active: ' + this.tilt.angle() + '°';
        this.status.className = 'ok';
      } else {
        this.status.textContent = TILT_STATUS_TEXT[status];
        this.status.className = '';
      }
    }
  }

  SS.Settings = Settings;
  SS.SettingsDialog = SettingsDialog;
})(window.StellarSwarm);
