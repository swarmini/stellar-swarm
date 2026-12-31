// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — tilt steering from the device orientation sensor.
 *
 * Neutral is wherever the phone is held when calibrate() is called (game start,
 * settings closed), so the game works sitting, standing or lying down.
 *
 * iOS requires DeviceOrientationEvent.requestPermission() to be called from a
 * touchend or click handler; start() is wired to those events by main.js.
 * Sensors are blocked entirely inside some embedding frames (e.g. the Claude app).
 */
window.StellarSwarm = window.StellarSwarm || {};

(function (SS) {
  'use strict';

  const { clamp } = SS.util;

  const DEAD_ZONE_DEG = 2.5;
  const FULL_SPEED_DEG = 18;

  class TiltSensor {
    constructor() {
      this.listening = false;
      this.hasData = false;
      this.gamma = 0; // left/right tilt in portrait
      this.beta = 0; // front/back tilt, used as left/right in landscape
      this.neutral = 0;
      this.permission = 'unknown'; // 'granted' | 'denied' | 'blocked' | 'unknown'
      this.permissionAsked = false;
      this.handleOrientation = (event) => {
        if (event.gamma === null || event.gamma === undefined) return;
        this.hasData = true;
        this.gamma = event.gamma;
        this.beta = event.beta || 0;
      };
    }

    get needsPermission() {
      const Orientation = window.DeviceOrientationEvent;
      return !!(Orientation && typeof Orientation.requestPermission === 'function');
    }

    /** Starts listening; on iOS also asks for permission (call from touchend/click). */
    start() {
      if (!this.listening) {
        window.addEventListener('deviceorientation', this.handleOrientation);
        this.listening = true;
      }
      if (!this.needsPermission || this.permissionAsked) return;
      this.permissionAsked = true;
      try {
        window.DeviceOrientationEvent.requestPermission()
          .then((result) => {
            this.permission = result;
          })
          .catch(() => {
            this.permission = 'blocked';
          });
      } catch (err) {
        this.permission = 'blocked';
      }
    }

    retryPermission() {
      this.permissionAsked = false;
      this.start();
    }

    /** Left/right tilt in degrees, taking screen rotation into account. */
    rawAngle() {
      const orientation = screen.orientation;
      const rotation =
        orientation && typeof orientation.angle === 'number' ? orientation.angle : window.orientation || 0;
      if (rotation === 90) return this.beta;
      if (rotation === -90 || rotation === 270) return -this.beta;
      if (rotation === 180) return -this.gamma; // upside-down portrait
      return this.gamma;
    }

    calibrate() {
      this.neutral = this.rawAngle();
    }

    /** Tilt relative to neutral, in whole degrees. */
    angle() {
      return Math.round(this.rawAngle() - this.neutral);
    }

    /** Steering in -1..1 (0 inside the dead zone, ±1 at FULL_SPEED_DEG or more). */
    steering() {
      if (!this.hasData) return 0;
      const tilt = this.rawAngle() - this.neutral;
      const amount = clamp((Math.abs(tilt) - DEAD_ZONE_DEG) / (FULL_SPEED_DEG - DEAD_ZONE_DEG), 0, 1);
      return tilt < 0 ? -amount : amount;
    }

    /** @returns {'active'|'denied'|'blocked'|'needs-permission'|'waiting'} */
    get status() {
      if (this.hasData) return 'active';
      if (this.permission === 'denied') return 'denied';
      if (this.permission === 'blocked') return 'blocked';
      if (this.needsPermission && this.permission !== 'granted') return 'needs-permission';
      return 'waiting';
    }
  }

  SS.TiltSensor = TiltSensor;
})(window.StellarSwarm);
