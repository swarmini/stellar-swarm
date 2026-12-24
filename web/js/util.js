// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — small shared helpers.
 *
 * Every module attaches itself to the global `StellarSwarm` namespace. Plain
 * scripts (not ES modules) are used on purpose: the game must also run from
 * file:// URLs (macOS app bundle) and from Android assets (Fire TV), where
 * browsers refuse to load ES modules.
 */
(function (SS) {
  'use strict';

  function clamp(value, min, max) {
    return value < min ? min : value > max ? max : value;
  }

  /** Scores are always shown with five digits, e.g. 00350. */
  function padScore(value) {
    let text = String(value);
    while (text.length < 5) text = '0' + text;
    return text;
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  /** localStorage wrapper that never throws (private mode, sandboxed frames...). */
  const storage = {
    get(key, fallback) {
      try {
        const raw = window.localStorage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch (err) {
        return fallback;
      }
    },
    set(key, value) {
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
      } catch (err) {
        /* storage unavailable: the value simply is not remembered */
      }
    },
  };

  SS.util = { clamp, padScore, randomBetween, storage };
})(window.StellarSwarm = window.StellarSwarm || {});
