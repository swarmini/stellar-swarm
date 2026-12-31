// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — game balance: every number that makes the game easier or
 * harder, in one place.
 *
 * Values that differ between the two formats are written as
 * { phone, desktop }; SS.balance.forPlatform() picks one (config.createTuning
 * does this once at start-up).
 *
 * Numbers about how the code works rather than how hard the game is
 * (hit boxes, margins, animation speeds, colours, layout) stay as constants
 * in the module that uses them.
 *
 * Times are in seconds, speeds in playfield pixels per second, chances
 * between 0 and 1.
 */
window.StellarSwarm = window.StellarSwarm || {};

(function (SS) {
  'use strict';

  const BALANCE = {
    ship: {
      speed: { phone: 140, desktop: 200 },
      shotSpeed: 300,
      // shots stay on screen longer on the taller phone playfield, so allow more of them
      maxShots: { phone: 24, desktop: 6 },
      rapidExtraShots: { phone: 0, desktop: 2 }, // fire-per-press: each RAPID level allows this many more volleys
      fireBufferTime: 0.4, // a press made while every shot slot is busy fires as soon as one frees up
      fireBufferMax: 3,
    },

    lives: {
      start: 3, // includes the ship in play
      firstExtra: 5000,
      extraEvery: 10000,
      respawnDelay: 2.2,
      soloInvulnerable: 1,
      coopInvulnerable: 2.5,
      shieldInvulnerable: 1, // after the shield takes a hit
    },

    /** Two-player games: tougher bosses, more divers, faster attacks. */
    coop: { bossHp: 1.5, extraDivers: 2, launchDelay: 0.8 },

    points: {
      queen: { formation: 40, diving: 100 },
      wasp: { formation: 25, diving: 60 },
      blueFirefly: { formation: 15, diving: 35 },
      firefly: { formation: 10, diving: 25 },
      bossHit: 10, // per point of damage
      bossDefeat: 1000, // times the boss number
    },

    /** How often attack waves are sent, and what they are. */
    waves: {
      firstDelay: 3,
      delay: 2.4,
      delayPerThreat: 0.14,
      minDelay: 0.7,
      fewLeft: { count: 8, delay: 0.9 },
      lastFew: { count: 3, delay: 0.4 },
      jitter: { min: 0.6, max: 1.3 },
      queenChance: 0.28, // a wave is a queen (with escorts) this often
      wingmanChance: 0.35, // a second enemy follows the first
      wingmanFromThreat: 3,
      wingmanDelay: 0.25,
      baseDivers: 2, // dive limit: one more every threatPerExtraDiver levels, at most maxDivers
      threatPerExtraDiver: 2,
      maxDivers: 6,
      keepAttackingBelow: 5, // with this few enemies left, they re-dive instead of going home
    },

    dive: {
      speed: 78,
      speedPerThreat: 5,
      queenExtraSpeed: 6,
      maxSideSpeed: 95,
      homing: 1.6, // how hard divers steer towards the ship
      sideAcceleration: 160,
      returnSpeed: 70,
      noSteerBottomMargin: 70, // stop homing this close to the bottom so dives stay dodgeable
    },

    enemyFire: {
      speed: 110,
      speedPerThreat: 6,
      maxSideSpeed: 50,
      shotsPerDive: 1, // one more every threatPerExtraShot levels, up to maxExtraShots more
      threatPerExtraShot: 2,
      maxExtraShots: 3,
      queenExtraShots: 1,
      // seconds before the next shot: [shortest, random extra]
      delayAfterLaunch: [0.4, 0.6],
      delayEscort: [0.6, 0.5],
      delayBetweenShots: [0.35, 0.5],
    },

    boss: {
      hp: 36,
      hpPerBoss: 24,
      hpFactor: { phone: 0.8, desktop: 1 },
      bulletSpeed: 90,
      bulletSpeedPerBoss: 10,
      maxBulletSpeed: 170,
      attackPause: 2.0,
      attackPausePerBoss: 0.15,
      minAttackPause: 0.8,
      attackPauseJitter: 0.2, // each pause varies by ± this share
      firstAttack: 1.2,
      enragedAt: 0.5, // share of health left
      enragedSpeedUp: 1.4,
      enragedPause: 0.7,
      swaySpeed: 0.55,
      swaySpeedPerBoss: 0.07,
      burstGap: 0.13,
      burstSpeedUp: 1.15,
      maxMinions: 4,
      bombDamage: 0.1, // share of the boss's full health
      laserDamage: 2,
      patterns: {
        spread: { baseCount: 4, maxCount: 11, arc: 0.9, arcPerBoss: 0.06, maxExtraArc: 0.5 }, // arc in radians
        burst: { baseShots: 2, maxShots: 7 },
        summon: { count: 2, countFromBoss4: 3, fireflyFromBoss: 3, spawnSpread: 0.8 },
        ring: { baseCount: 9, maxCount: 17, gap: 0.08, speed: 0.8 }, // gap: share of a half turn left open at each side
      },
    },

    powerUps: {
      dropChance: { firefly: 0.03, blueFirefly: 0.04, wasp: 0.06, queen: 0.2 },
      // the phone formation is smaller, so each enemy drops capsules more often
      dropRate: { phone: 1.5, desktop: 1 },
      fallSpeed: 62,
      weights: { rapid: 3, twin: 2, shield: 2, laser: 2, bomb: 1.5, slow: 1.5, life: 0.5 },
      maxRapid: 5,
      maxTwin: 2,
      lifeCapsuleBelow: 5, // 1UP capsules drop only while a player has fewer ships than this
      laserTime: 10,
      slowTime: 7,
      slowFactor: 0.45, // SLOW: the swarm and its shots move at this share of their speed
      bombMinTargets: 4,
      // auto-fire interval for each RAPID level (0 = starting ship)
      fireIntervals: [0.6, 0.47, 0.37, 0.29, 0.22, 0.16],
      shotSpeedPerRapid: 0.08,
    },

    /** Phone mode: the threat level follows the player's skill. */
    difficulty: {
      start: 1,
      min: 0.6,
      max: 2.2,
      cleanClearBonus: 0.12, // stage cleared without losing a ship
      fastClearBonus: 0.06, // ... and in under fastClearTime seconds
      fastClearTime: 35,
      roughStagePenalty: 0.05, // stage that cost two or more ships
      deathPenalty: 0.12, // applied immediately, so help arrives mid-stage
      minThreat: 0.8,
    },
  };

  /** A { phone, desktop } pair resolved for the platform; any other value as it is. */
  function forPlatform(value, platform) {
    const pair = value && typeof value === 'object' && 'phone' in value && 'desktop' in value;
    if (!pair) return value;
    return platform.phone ? value.phone : value.desktop;
  }

  function deepFreeze(object) {
    Object.values(object).forEach((value) => value && typeof value === 'object' && deepFreeze(value));
    return Object.freeze(object);
  }

  SS.BALANCE = deepFreeze(BALANCE);
  SS.balance = { forPlatform };
})(window.StellarSwarm);
