// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — persisted settings and the settings dialog (phone only).
 */
(function (SS) {
  'use strict';

  const { storage } = SS.util;
  const { STORAGE_KEYS } = SS.config;

  const DEFAULTS = { tilt: true, tiltSensitivity: 1, audio: true, vibration: true };

  class Settings {
    constructor() {
      this.values = Object.assign({}, DEFAULTS, migrateLegacy(), storage.get(STORAGE_KEYS.settings, {}));
    }

    get(key) {
      return this.values[key];
    }

    set(key, value) {
      this.values[key] = value;
      storage.set(STORAGE_KEYS.settings, this.values);
    }
  }

  /** Settings saved by the earlier Italian version used different names. */
  function migrateLegacy() {
    const old = storage.get(STORAGE_KEYS.legacySettings, null);
    if (!old || typeof old !== 'object') return {};
    const migrated = {};
    if (typeof old.gyro === 'boolean') migrated.tilt = old.gyro;
    if (typeof old.sens === 'number') migrated.tiltSensitivity = old.sens;
    if (typeof old.audio === 'boolean') migrated.audio = old.audio;
    return migrated;
  }

  const TILT_STATUS_TEXT = {
    'needs-permission': 'Tap "Enable motion sensors", then "Allow".',
    waiting: 'Waiting for motion sensor data…',
    denied: 'Motion access was denied. Close and reopen the page in Safari to try again.',
    blocked: 'Motion sensors are blocked in this window (for example inside the Claude app). Open the game directly in Safari or Chrome.',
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
    constructor({ settings, tilt, sound, onOpen, onClose }) {
      this.settings = settings;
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
      this.status = $('tilt-status');
      this.permissionButton = $('tilt-permission');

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
      this.vibrationToggle.addEventListener('change', () => settings.set('vibration', this.vibrationToggle.checked));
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
    refresh() {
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
})(window.StellarSwarm = window.StellarSwarm || {});
