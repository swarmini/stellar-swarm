// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — power-ups.
 *
 * Shot-down enemies sometimes drop a capsule that falls towards the ships;
 * flying into it gives its effect to that ship:
 *   R  RAPID   fires faster (5 levels)
 *   T  TWIN    two parallel shots, then a three-way spread
 *   S  SHIELD  absorbs one hit
 *   L  LASER   shots pierce through enemies for a while
 *   B  BOMB    destroys every diving enemy and clears enemy shots
 *   Z  SLOW    slows the whole swarm down for a while
 *   +  1UP     an extra ship (rare)
 * Losing a ship costs one level of RAPID and TWIN, and ends LASER.
 */
(function (SS) {
  'use strict';

  const TYPES = {
    rapid: { letter: 'R', label: 'RAPID!', color: '#ffa630', weight: 3 },
    twin: { letter: 'T', label: 'TWIN!', color: '#7dff8a', weight: 2 },
    shield: { letter: 'S', label: 'SHIELD!', color: '#39d5ff', weight: 2 },
    laser: { letter: 'L', label: 'LASER!', color: '#ff5bd6', weight: 2 },
    bomb: { letter: 'B', label: 'BOMB!', color: '#ff3b5c', weight: 1.5 },
    slow: { letter: 'Z', label: 'SLOW-MO!', color: '#b9a6ff', weight: 1.5 },
    life: { letter: '+', label: '1UP!', color: '#ffffff', weight: 0.5 },
  };

  const LIMITS = { rapid: 5, twin: 2, lives: 5 };
  const DURATION = { laser: 10, slow: 7 };
  /** How much the swarm and its shots are slowed down by SLOW. */
  const SLOW_FACTOR = 0.45;

  const DROP = {
    chance: { firefly: 0.03, blueFirefly: 0.04, wasp: 0.06, queen: 0.2 },
    fallSpeed: 62,
    sway: 10,
    catchX: 10,
    catchY: 10,
  };

  /** Auto-fire interval in seconds for each RAPID level (0 = starting ship). */
  const FIRE_INTERVALS = [0.6, 0.47, 0.37, 0.29, 0.22, 0.16];

  class PowerUps {
    /**
     * @param {object} layout
     * @param {number} dropRate multiplier for DROP.chance (fewer enemies per stage → higher rate)
     */
    constructor(layout, dropRate) {
      this.layout = layout;
      this.dropRate = dropRate;
      this.capsules = [];
    }

    reset() {
      this.capsules = [];
    }

    /**
     * Called when an enemy is shot down; may drop a capsule.
     * @param {number} maxOnScreen one per player keeps the screen readable
     */
    maybeDrop(enemy, player, maxOnScreen) {
      if (this.capsules.length >= maxOnScreen) return;
      if (Math.random() >= (DROP.chance[enemy.type] || 0) * this.dropRate) return;
      this.capsules.push({ type: PowerUps.pickType(player), x: enemy.x, y: enemy.y, age: 0 });
    }

    /** Weighted random type, skipping upgrades the player already has at the maximum. */
    static pickType(player) {
      const options = Object.keys(TYPES).filter((type) => {
        if (type === 'rapid') return player.rapid < LIMITS.rapid;
        if (type === 'twin') return player.twin < LIMITS.twin;
        if (type === 'shield') return !player.shield;
        if (type === 'life') return player.lives < LIMITS.lives;
        return true;
      });
      let roll = Math.random() * options.reduce((sum, type) => sum + TYPES[type].weight, 0);
      for (const type of options) {
        roll -= TYPES[type].weight;
        if (roll < 0) return type;
      }
      return options[options.length - 1];
    }

    /**
     * Moves capsules and hands caught ones to onCatch(player, type).
     * @param {Array} players live and dead players
     */
    update(dt, players, onCatch) {
      this.capsules = this.capsules.filter((capsule) => {
        capsule.age += dt;
        capsule.y += DROP.fallSpeed * dt;
        capsule.x += Math.sin(capsule.age * 3) * DROP.sway * dt;
        const catcher = players.find(
          (p) => p.alive && Math.abs(p.x - capsule.x) < DROP.catchX && Math.abs(p.y - capsule.y) < DROP.catchY
        );
        if (catcher) {
          onCatch(catcher, capsule.type);
          return false;
        }
        return capsule.y < this.layout.height + 6;
      });
    }

    /** Effects that belong to the ship. BOMB and SLOW act on the game and are handled there. */
    static apply(player, type) {
      if (type === 'rapid') player.rapid = Math.min(LIMITS.rapid, player.rapid + 1);
      else if (type === 'twin') player.twin = Math.min(LIMITS.twin, player.twin + 1);
      else if (type === 'shield') player.shield = true;
      else if (type === 'laser') player.laserTime = DURATION.laser;
      else if (type === 'life') player.lives = Math.min(LIMITS.lives + 1, player.lives + 1);
    }

    static fireInterval(player) {
      return FIRE_INTERVALS[Math.min(player.rapid, FIRE_INTERVALS.length - 1)];
    }

    /** RAPID also makes shots a little faster. */
    static shotSpeedFactor(player) {
      return 1 + player.rapid * 0.08;
    }

    /** Shots fired in one volley, by TWIN level: {dx, vx} offsets from the ship. */
    static volley(player) {
      if (player.twin >= 2) return [{ dx: 0, vx: 0 }, { dx: -3, vx: -45 }, { dx: 3, vx: 45 }];
      if (player.twin === 1) return [{ dx: -3, vx: 0 }, { dx: 3, vx: 0 }];
      return [{ dx: 0, vx: 0 }];
    }

    /** A ship that is lost also loses one level of each weapon upgrade. */
    static downgrade(player) {
      player.rapid = Math.max(0, player.rapid - 1);
      player.twin = Math.max(0, player.twin - 1);
      player.laserTime = 0;
    }
  }

  SS.POWER_UP_TYPES = TYPES;
  SS.PowerUps = PowerUps;
  PowerUps.DURATION = DURATION;
  PowerUps.SLOW_FACTOR = SLOW_FACTOR;
})(window.StellarSwarm = window.StellarSwarm || {});
