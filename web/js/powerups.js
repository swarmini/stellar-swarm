// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — power-ups (phone mode).
 *
 * Shot-down enemies sometimes drop a capsule that drifts down; flying into it
 * upgrades the ship:
 *   RAPID   fires faster (up to 5 levels)
 *   TWIN    two parallel shots, then a three-way spread
 *   SHIELD  absorbs one hit
 * Losing a ship costs one level of RAPID and TWIN.
 */
(function (SS) {
  'use strict';

  const TYPES = {
    rapid: { letter: 'R', label: 'RAPID!', color: '#ffa630', max: 5 },
    twin: { letter: 'T', label: 'TWIN!', color: '#7dff8a', max: 2 },
    shield: { letter: 'S', label: 'SHIELD!', color: '#39d5ff', max: 1 },
  };

  const DROP = {
    chance: { firefly: 0.03, blueFirefly: 0.04, wasp: 0.06, queen: 0.2 },
    fallSpeed: 34,
    sway: 10,
    catchX: 9,
    catchY: 9,
    maxOnScreen: 1,
  };

  /** Auto-fire interval in seconds for each RAPID level (0 = starting ship). */
  const FIRE_INTERVALS = [0.6, 0.47, 0.37, 0.29, 0.22, 0.16];

  class PowerUps {
    constructor(layout) {
      this.layout = layout;
      this.capsules = [];
    }

    reset() {
      this.capsules = [];
    }

    /** Called when an enemy is shot down; may drop a capsule. */
    maybeDrop(enemy, player) {
      if (this.capsules.length >= DROP.maxOnScreen) return;
      if (Math.random() >= (DROP.chance[enemy.type] || 0)) return;
      this.capsules.push({ type: this.pickType(player), x: enemy.x, y: enemy.y, age: 0 });
    }

    /** Prefers upgrades the player does not have yet, so drops stay useful. */
    pickType(player) {
      const options = [];
      if (player.rapid < TYPES.rapid.max) options.push('rapid', 'rapid', 'rapid');
      if (player.twin < TYPES.twin.max) options.push('twin', 'twin');
      if (!player.shield) options.push('shield');
      if (!options.length) return 'shield';
      return options[Math.floor(Math.random() * options.length)];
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

    static apply(player, type) {
      if (type === 'shield') player.shield = true;
      else player[type] = Math.min(TYPES[type].max, player[type] + 1);
    }

    static fireInterval(player) {
      return FIRE_INTERVALS[Math.min(player.rapid, FIRE_INTERVALS.length - 1)];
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
    }
  }

  SS.POWER_UP_TYPES = TYPES;
  SS.PowerUps = PowerUps;
})(window.StellarSwarm = window.StellarSwarm || {});
