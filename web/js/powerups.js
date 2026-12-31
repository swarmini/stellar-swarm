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
window.StellarSwarm = window.StellarSwarm || {};

(function (SS) {
  'use strict';

  const RULES = SS.BALANCE.powerUps;
  const WEIGHT = RULES.weights;

  const TYPES = {
    rapid: { letter: 'R', label: 'RAPID!', color: '#ffa630', weight: WEIGHT.rapid },
    twin: { letter: 'T', label: 'TWIN!', color: '#7dff8a', weight: WEIGHT.twin },
    shield: { letter: 'S', label: 'SHIELD!', color: '#39d5ff', weight: WEIGHT.shield },
    laser: { letter: 'L', label: 'LASER!', color: '#ff5bd6', weight: WEIGHT.laser },
    bomb: { letter: 'B', label: 'BOMB!', color: '#ff3b5c', weight: WEIGHT.bomb },
    slow: { letter: 'Z', label: 'SLOW-MO!', color: '#b9a6ff', weight: WEIGHT.slow },
    life: { letter: '+', label: '1UP!', color: '#ffffff', weight: WEIGHT.life },
  };

  /** How capsules move and are caught. */
  const CAPSULE = { sway: 10, catchX: 10, catchY: 10 };

  class PowerUps {
    /**
     * @param {object} layout
     * @param {number} dropRate multiplier for SS.BALANCE.powerUps.dropChance (fewer enemies per stage → higher rate)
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
      if (!SS.util.random.chance((RULES.dropChance[enemy.type] || 0) * this.dropRate)) return;
      this.capsules.push({ type: PowerUps.pickType(player), x: enemy.x, y: enemy.y, age: 0 });
    }

    /** Weighted random type, skipping upgrades the player already has at the maximum. */
    static pickType(player) {
      const options = Object.keys(TYPES).filter((type) => {
        if (type === 'rapid') return player.rapid < RULES.maxRapid;
        if (type === 'twin') return player.twin < RULES.maxTwin;
        if (type === 'shield') return !player.shield;
        if (type === 'life') return player.lives < RULES.lifeCapsuleBelow;
        return true;
      });
      let roll = SS.util.random.between(0, options.reduce((sum, type) => sum + TYPES[type].weight, 0));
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
        capsule.y += RULES.fallSpeed * dt;
        capsule.x += Math.sin(capsule.age * 3) * CAPSULE.sway * dt;
        const catcher = players.find(
          (p) => p.alive && Math.abs(p.x - capsule.x) < CAPSULE.catchX && Math.abs(p.y - capsule.y) < CAPSULE.catchY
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
      if (type === 'rapid') player.rapid = Math.min(RULES.maxRapid, player.rapid + 1);
      else if (type === 'twin') player.twin = Math.min(RULES.maxTwin, player.twin + 1);
      else if (type === 'shield') player.shield = true;
      else if (type === 'laser') player.laserTime = RULES.laserTime;
      else if (type === 'life') player.lives = Math.min(RULES.lifeCapsuleBelow + 1, player.lives + 1);
    }

    static fireInterval(player) {
      return RULES.fireIntervals[Math.min(player.rapid, RULES.fireIntervals.length - 1)];
    }

    /** RAPID also makes shots a little faster. */
    static shotSpeedFactor(player) {
      return 1 + player.rapid * RULES.shotSpeedPerRapid;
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
})(window.StellarSwarm);
