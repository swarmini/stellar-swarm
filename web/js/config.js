// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — platform detection, playfield layout and gameplay tuning.
 *
 * Two formats exist:
 *  - phone:   portrait playfield, stretched to fill the screen, touch + tilt controls;
 *  - desktop: 16:9 playfield drawn at 1920x1080 (computers and Fire TV).
 */
(function (SS) {
  'use strict';

  const { clamp } = SS.util;

  /** Shown in the settings dialog; keep in step with package.json (tools/build-all.sh checks). */
  const VERSION = '1.3.0';

  /** Token the Fire TV / Android wrapper appends to its WebView user agent. */
  const NATIVE_UA_TOKEN = 'StellarSwarmTV';

  const STORAGE_KEYS = {
    highScore: 'stellar-swarm.high-score',
    settings: 'stellar-swarm.settings',
    // keys used by the earlier Italian version, migrated on first load
    legacyHighScore: 'sciame-hi',
    legacySettings: 'sciame-set',
  };

  /**
   * @returns {{native: boolean, touch: boolean, phone: boolean}}
   * `#phone` / `#desktop` in the URL force a format (handy for testing).
   */
  function detectPlatform() {
    const native = navigator.userAgent.indexOf(NATIVE_UA_TOKEN) >= 0;
    let touch = false;
    if (!native) {
      try {
        touch = window.matchMedia('(pointer: coarse)').matches;
      } catch (err) {
        touch = false;
      }
    }
    let phone = touch && Math.min(screen.width, screen.height) <= 600;
    if (location.hash === '#phone') {
      phone = true;
      touch = true;
    }
    if (location.hash === '#desktop') phone = false;
    return { native, touch, phone };
  }

  /**
   * Playfield geometry in logical pixels.
   * @param {{phone: boolean}} platform
   * @param {{width: number, height: number}} viewport CSS pixels available for the canvas
   */
  function createLayout(platform, viewport) {
    if (platform.phone) {
      // a narrow logical width makes every sprite bigger on screen, so the
      // thumb does not hide the ship and the enemies stay easy to see
      const width = 176;
      const ratio = viewport.width > 0 ? viewport.height / viewport.width : 0;
      const height = ratio > 0 ? clamp(Math.floor(width * ratio), 240, 380) : 300;
      return {
        width,
        height,
        scale: 4,
        columns: 8,
        columnSpacing: 18,
        sway: 12,
        rowTop: 40,
        rowHeight: 15,
        queenColumns: [2, 3, 4, 5],
        shipBottom: 50, // leaves room under the ship for the thumb
        bossY: 56,
        bossScale: 1.4,
      };
    }
    return {
      width: 480,
      height: 270,
      scale: 4,
      columns: 14,
      columnSpacing: 22,
      sway: 50,
      rowTop: 36,
      rowHeight: 16,
      queenColumns: [3, 5, 6, 7, 8, 10],
      shipBottom: 30,
      bossY: 66,
      bossScale: 2.2,
    };
  }

  /** Gameplay numbers that depend on the format. */
  function createTuning(platform, layout) {
    return {
      shipSpeed: platform.phone ? 140 : 200,
      shotSpeed: 300,
      // phones fire automatically (one-hand play); computers and TV fire one shot per press
      autoFire: platform.phone,
      powerUps: true,
      // the phone formation is smaller, so each enemy drops capsules a bit more often
      dropRate: platform.phone ? 1.5 : 1,
      adaptiveDifficulty: platform.phone,
      bossHp: platform.phone ? 0.8 : 1, // boss health multiplier (x1.5 more in co-op)
      // shots stay on screen longer on the taller phone playfield, so allow more of them
      maxShots: platform.phone ? 24 : 6,
      fireBufferTime: 0.4, // a press made while at maxShots fires as soon as a slot frees up
      fireBufferMax: 3,
      startLives: 3,
      firstExtraLife: 5000,
      extraLifeEvery: 10000,
      respawnDelay: 2.2,
      coopInvulnerability: 2.5,
      soloInvulnerability: 1,
      twoPlayerAllowed: !platform.phone,
    };
  }

  SS.config = { VERSION, NATIVE_UA_TOKEN, STORAGE_KEYS, detectPlatform, createLayout, createTuning };
})(window.StellarSwarm = window.StellarSwarm || {});
