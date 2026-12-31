// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — small shared helpers.
 *
 * Every module attaches itself to the global `StellarSwarm` namespace. Plain
 * scripts (not ES modules) are used on purpose: the game must also run from
 * file:// URLs (macOS app bundle) and from Android assets (Fire TV), where
 * browsers refuse to load ES modules.
 */
window.StellarSwarm = window.StellarSwarm || {};

(function (SS) {
  'use strict';

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  /** Scores are always shown with five digits, e.g. 00350. */
  function padScore(value) {
    let text = String(value);
    while (text.length < 5) text = '0' + text;
    return text;
  }

  /**
   * The game's single source of randomness. It reads Math.random by default;
   * seed() makes it repeatable (README artwork, tests).
   */
  const random = {
    source: () => Math.random(),
    next() {
      return this.source();
    },
    between(min, max) {
      return min + this.next() * (max - min);
    },
    /** Spread around a centre: centre ± halfWidth. */
    around(centre, halfWidth) {
      return centre + (this.next() - 0.5) * 2 * halfWidth;
    },
    chance(probability) {
      return this.next() < probability;
    },
    pick(list) {
      return list[Math.floor(this.next() * list.length)];
    },
    sign() {
      return this.next() < 0.5 ? -1 : 1;
    },
    /** Deterministic sequence (mulberry32) from an integer seed. */
    seed(value) {
      let state = value >>> 0;
      this.source = () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },
  };

  /** localStorage wrapper that never throws (private mode, sandboxed frames...). */
  const storage = {
    get(key, fallback) {
      let value = fallback;
      try {
        const raw = window.localStorage.getItem(key);
        if (raw !== null) value = JSON.parse(raw);
      } catch (err) {
        /* storage unavailable or not valid JSON: behave as if nothing was saved */
      }
      return value;
    },
    set(key, value) {
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
      } catch (err) {
        /* storage unavailable: the value simply is not remembered */
      }
    },
  };

  // tools that need repeatable runs (the README artwork) set StellarSwarm.randomSeed before the game loads
  if (typeof SS.randomSeed === 'number') random.seed(SS.randomSeed);

  SS.util = { clamp, padScore, random, storage };
})(window.StellarSwarm);
