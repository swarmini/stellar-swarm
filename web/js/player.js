// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — a player's ship: movement, power-up levels and its shots.
 *
 * How a ship fires depends on the platform and is chosen once:
 *   AutoFire   phones: a volley at a steady rate, faster with RAPID;
 *   PressFire  computers and TV: one volley per press. A press made while
 *              every shot slot is busy waits briefly instead of being lost.
 */
window.StellarSwarm = window.StellarSwarm || {};

(function (SS) {
  'use strict';

  const { clamp } = SS.util;

  const SHIP = { margin: 9, hitHalfWidth: 5, collideX: 10, collideY: 9, muzzle: 7 };
  const SHOT_MARGIN = 4; // shots this far outside the playfield are removed
  const COLORS = [
    { shot: '#ffd23f', debris: ['#ffffff', '#39d5ff', '#ff5bd6', '#8a5bff'] },
    { shot: '#7dff8a', debris: ['#7dff8a', '#ffd23f', '#2fe0c0', '#ffa630'] },
  ];

  class Player {
    constructor(index, tuning, layout) {
      this.index = index;
      this.label = index ? '2UP' : '1UP';
      this.shotColor = COLORS[index].shot;
      this.debrisColors = COLORS[index].debris;
      this.x = layout.width / 2;
      this.y = layout.height - layout.shipBottom;
      this.alive = true;
      this.lives = tuning.startLives; // includes the ship in play
      this.score = 0;
      this.nextExtraLife = tuning.firstExtraLife;
      this.shots = [];
      this.rapid = 0; // power-up levels
      this.twin = 0;
      this.shield = false;
      this.laserTime = 0;
      this.invulnerable = 0;
      this.respawnTimer = 0;
      this.fireTimer = 0; // AutoFire: time to the next volley
      this.queuedShots = 0; // PressFire: presses waiting for a free shot slot
      this.queueTimer = 0;
    }

    /** Ships still waiting in reserve (shown at the bottom of the screen). */
    get reserve() {
      return Math.max(0, this.lives - (this.alive ? 1 : 0));
    }

    get eliminated() {
      return !this.alive && this.lives <= 0;
    }

    /** @param {number} dx horizontal movement this frame, from every control source */
    steer(dx, layout) {
      this.x = clamp(this.x + dx, SHIP.margin, layout.width - SHIP.margin);
    }

    moveShots(dt, speed, layout) {
      this.shots.forEach((shot) => {
        shot.x += shot.vx * dt;
        shot.y -= speed * dt;
      });
      this.shots = this.shots.filter(
        (shot) => shot.y > -SHOT_MARGIN && shot.x > -SHOT_MARGIN && shot.x < layout.width + SHOT_MARGIN
      );
    }

    /** Counts down the power-up and shield timers. */
    tick(dt) {
      if (this.laserTime > 0) this.laserTime -= dt;
      if (this.invulnerable > 0) this.invulnerable -= dt;
    }

    /** Adds one volley (one to three shots, by TWIN level). @returns {boolean} laser shots */
    fireVolley() {
      const laser = this.laserTime > 0;
      SS.PowerUps.volley(this).forEach((v) =>
        this.shots.push({ x: this.x + v.dx, y: this.y - SHIP.muzzle, vx: v.vx, laser })
      );
      return laser;
    }

    hitByShot(shot) {
      return Math.abs(shot.x - this.x) < SHIP.hitHalfWidth && shot.y > this.y - 5 && shot.y < this.y + 6;
    }

    touches(enemy) {
      return Math.abs(enemy.x - this.x) < SHIP.collideX && Math.abs(enemy.y - this.y) < SHIP.collideY;
    }
  }

  /**
   * Shots on screen are limited per volley, so TWIN does not use up the limit
   * faster; with fire-per-press each RAPID level adds a few more volleys.
   */
  function hasShotSlot(player, tuning) {
    const volleys = tuning.maxShots + player.rapid * tuning.rapidExtraShots;
    return player.shots.length < volleys * SS.PowerUps.volley(player).length;
  }

  class AutoFire {
    constructor(tuning) {
      this.tuning = tuning;
    }

    /** @returns {boolean} true when a volley was fired */
    update(player, presses, dt, canShoot) {
      player.fireTimer -= dt;
      if (!canShoot || player.fireTimer > 0 || !hasShotSlot(player, this.tuning)) return false;
      player.fireTimer = SS.PowerUps.fireInterval(player);
      return true;
    }

    clear() {}
  }

  class PressFire {
    constructor(tuning) {
      this.tuning = tuning;
    }

    update(player, presses, dt, canShoot) {
      const t = this.tuning;
      if (presses > 0) {
        player.queuedShots = Math.min(t.fireBufferMax, player.queuedShots + presses);
        player.queueTimer = t.fireBufferTime;
      } else if (player.queueTimer > 0) {
        player.queueTimer -= dt;
        if (player.queueTimer <= 0) player.queuedShots = 0;
      }
      if (player.queuedShots === 0 || !canShoot || !hasShotSlot(player, t)) return false;
      player.queuedShots--;
      return true;
    }

    /** A dead ship forgets the presses it was saving. */
    clear(player) {
      player.queuedShots = 0;
    }
  }

  function createTrigger(tuning) {
    return tuning.autoFire ? new AutoFire(tuning) : new PressFire(tuning);
  }

  Player.SHIP = SHIP;
  SS.Player = Player;
  SS.createTrigger = createTrigger;
  SS.hasShotSlot = hasShotSlot;
})(window.StellarSwarm);
