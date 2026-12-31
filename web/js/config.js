// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — platform detection, playfield layout and gameplay tuning.
 *
 * Two formats exist:
 *  - phone:   portrait playfield, stretched to fill the screen, touch + tilt controls;
 *  - desktop: 16:9 playfield drawn at 1920x1080 (computers and Fire TV).
 */
window.StellarSwarm = window.StellarSwarm || {};

(function (SS) {
  'use strict';

  const { clamp } = SS.util;

  /** Shown in the settings dialog. package.json holds the same number; the build and the unit tests check both match. */
  const VERSION = '2.0.2';

  /** Token the Fire TV / Android wrapper appends to its WebView user agent. */
  const NATIVE_UA_TOKEN = 'StellarSwarmTV';

  const STORAGE_KEYS = {
    highScore: 'stellar-swarm.high-score',
    settings: 'stellar-swarm.settings',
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

  /**
   * Gameplay numbers. Every difference between phone and desktop play is
   * decided here, once, from the platform.
   */
  /**
   * Everything the game needs to know about the platform, resolved once:
   * which features it uses and the balance numbers for its format.
   */
  function createTuning(platform) {
    const phone = platform.phone;
    const B = SS.BALANCE;
    const pick = (value) => SS.balance.forPlatform(value, platform);
    return {
      // phones fire automatically (one-hand play); computers and TV fire one shot per press
      autoFire: phone,
      adaptiveDifficulty: phone,
      twoPlayerAllowed: !phone,
      shipSpeed: pick(B.ship.speed),
      shotSpeed: B.ship.shotSpeed,
      maxShots: pick(B.ship.maxShots),
      rapidExtraShots: pick(B.ship.rapidExtraShots),
      fireBufferTime: B.ship.fireBufferTime,
      fireBufferMax: B.ship.fireBufferMax,
      dropRate: pick(B.powerUps.dropRate),
      bossHp: pick(B.boss.hpFactor),
      startLives: B.lives.start,
      firstExtraLife: B.lives.firstExtra,
      extraLifeEvery: B.lives.extraEvery,
      respawnDelay: B.lives.respawnDelay,
      coopInvulnerability: B.lives.coopInvulnerable,
      soloInvulnerability: B.lives.soloInvulnerable,
      coop: B.coop,
    };
  }


  /** On-screen instructions, chosen once for the platform's controls. */
  function createPrompts(platform) {
    const touch = platform.touch;
    return {
      start: touch ? 'TAP TO START' : 'PRESS ENTER OR START',
      resume: touch ? 'TAP TO RESUME' : 'P / START TO RESUME',
      continue: touch ? 'TAP TO CONTINUE' : 'PRESS ENTER',
      // touch play explains its controls under the title; keyboard and pads are in the help panel
      move: touch ? { tilt: 'TILT OR DRAG TO MOVE', drag: 'DRAG TO MOVE' } : null,
      fire: touch ? { auto: 'AUTO-FIRE IS ON', tap: 'TAP TO FIRE' } : null,
    };
  }

  SS.config = { VERSION, NATIVE_UA_TOKEN, STORAGE_KEYS, detectPlatform, createLayout, createTuning, createPrompts };
})(window.StellarSwarm);
