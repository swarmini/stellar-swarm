// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — boss stages.
 *
 * After every third stage (3, 6, 9...) comes a boss fight, an extra stage
 * with no formation. Each boss is stronger than the last: more health,
 * faster bullets, shorter pauses and more attack patterns. Below half health a boss is "enraged": it moves and
 * attacks faster. Four boss designs cycle, then return as MK II, MK III...
 *
 * Attack patterns (unlocked by boss number):
 *   1+  spread   a fan of bullets
 *   1+  burst    quick bullets aimed at the nearest ship
 *   2+  summon   wasps that dive at the ships (also boss 1 once enraged)
 *   3+  ring     a half ring of bullets
 *
 * Boss states: 'enter' (descending), 'fight', 'dying' (explosions), 'done'.
 */
window.StellarSwarm = window.StellarSwarm || {};

(function (SS) {
  'use strict';

  const { random } = SS.util;

  const DESIGNS = [
    { name: 'HIVE MOTHER', swap: null },
    { name: 'IRON MANTIS', swap: { p: 't', m: 'g', c: 'y', y: 'r' } },
    { name: 'VOID LEVIATHAN', swap: { p: 'b', m: 'c', c: 'w', y: 'm' } },
    { name: 'STAR DEVOURER', swap: { p: 'r', m: 's', c: 'y', y: 'w' } },
  ];

  const RULES = SS.BALANCE.boss;
  const PATTERN = RULES.patterns;

  /** How a boss looks and moves (balance numbers are in SS.BALANCE.boss). */
  const MOTION = {
    enterSpeed: 26,
    dyingTime: 1.8,
    hitFlash: 0.07,
    edgeMargin: 6,
    bobSpeed: 1.7,
    bobHeight: 3,
  };

  const MARKS = ['II', 'III', 'IV', 'V'];

  class Boss {
    /**
     * @param {object} layout       needs width, bossY and bossScale
     * @param {number} number       1 for the first boss, 2 for the second...
     * @param {number} hpFactor     health multiplier (platform and player count)
     */
    constructor(layout, number, hpFactor) {
      this.layout = layout;
      this.number = number;
      const design = DESIGNS[(number - 1) % DESIGNS.length];
      const mark = Math.floor((number - 1) / DESIGNS.length);
      this.design = (number - 1) % DESIGNS.length;
      this.name = design.name + (mark ? ' MK ' + MARKS[Math.min(mark, MARKS.length) - 1] : '');
      this.maxHp = Math.round((RULES.hp + RULES.hpPerBoss * (number - 1)) * hpFactor);
      this.hp = this.maxHp;
      this.scale = layout.bossScale;
      this.halfWidth = 15 * this.scale;
      this.halfHeight = 8 * this.scale;
      this.x = layout.width / 2;
      this.y = -this.halfHeight - 4;
      this.state = 'enter';
      this.time = 0;
      this.attackTimer = RULES.firstAttack;
      this.burst = null; // pending aimed shots: {left, timer}
      this.hitFlash = 0;
      this.lastPattern = '';
    }

    get enraged() {
      return this.hp <= this.maxHp * RULES.enragedAt;
    }

    get fighting() {
      return this.state === 'fight';
    }

    get bulletSpeed() {
      return Math.min(RULES.maxBulletSpeed, RULES.bulletSpeed + RULES.bulletSpeedPerBoss * this.number);
    }

    /**
     * @param {number} dt
     * @param {object} ctx
     * @param {boolean} ctx.attacking  the game is in play (not READY or game over)
     * @param {number} ctx.minions     enemies currently on screen
     * @param {(x: number) => ({x: number, y: number}|null)} ctx.target nearest live ship
     * @param {(shot) => void} ctx.fire
     * @param {(type: string, x: number, y: number) => void} ctx.summon
     */
    update(dt, ctx) {
      this.time += dt;
      if (this.hitFlash > 0) this.hitFlash -= dt;
      if (this.state === 'enter') {
        this.y += MOTION.enterSpeed * dt;
        if (this.y >= this.layout.bossY) {
          this.y = this.layout.bossY;
          this.state = 'fight';
          this.time = 0;
        }
        return;
      }
      if (this.state === 'dying') {
        if (this.time > MOTION.dyingTime) this.state = 'done';
        return;
      }
      if (this.state !== 'fight') return;

      // sway across the screen, faster for later bosses and when enraged
      const speed = (RULES.swaySpeed + RULES.swaySpeedPerBoss * this.number) * (this.enraged ? RULES.enragedSpeedUp : 1);
      this.phase = (this.phase || 0) + dt * speed;
      const range = this.layout.width / 2 - this.halfWidth - MOTION.edgeMargin;
      this.x = this.layout.width / 2 + Math.sin(this.phase) * range;
      this.y = this.layout.bossY + Math.sin(this.time * MOTION.bobSpeed) * MOTION.bobHeight;

      if (!ctx.attacking) return;
      this.updateBurst(dt, ctx);
      this.attackTimer -= dt;
      if (this.attackTimer <= 0) {
        this.attack(ctx);
        const pause = Math.max(RULES.minAttackPause, RULES.attackPause - RULES.attackPausePerBoss * this.number);
        this.attackTimer = pause * (this.enraged ? RULES.enragedPause : 1) * random.around(1, RULES.attackPauseJitter);
      }
    }

    patterns(ctx) {
      const list = ['spread', 'burst'];
      if ((this.number >= 2 || this.enraged) && ctx.minions < RULES.maxMinions) list.push('summon');
      if (this.number >= 3) list.push('ring');
      return list;
    }

    attack(ctx) {
      let options = this.patterns(ctx).filter((p) => p !== this.lastPattern);
      if (!options.length) options = this.patterns(ctx);
      const pattern = random.pick(options);
      this.lastPattern = pattern;
      ATTACKS[pattern].call(this, ctx);
    }

    /** Fires one bullet from (x, y) at an angle (0 = right, π/2 = straight down). */
    fireAt(ctx, x, y, angle, speed) {
      ctx.fire({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed });
    }

    updateBurst(dt, ctx) {
      if (!this.burst) return;
      this.burst.timer -= dt;
      if (this.burst.timer > 0) return;
      const target = ctx.target(this.x);
      const muzzleY = this.y + this.halfHeight;
      const dx = target ? target.x - this.x : 0;
      const dy = target ? target.y - muzzleY : 1;
      const length = Math.hypot(dx, dy) || 1;
      const v = this.bulletSpeed * RULES.burstSpeedUp;
      ctx.fire({ x: this.x, y: muzzleY, vx: (dx / length) * v, vy: (dy / length) * v });
      this.burst.timer = RULES.burstGap;
      this.burst.left--;
      if (this.burst.left <= 0) this.burst = null;
    }

    contains(x, y) {
      return Math.abs(x - this.x) <= this.halfWidth && Math.abs(y - this.y) <= this.halfHeight;
    }

    /** @returns {boolean} true if this hit destroyed the boss */
    hit(damage) {
      if (!this.fighting) return false;
      this.hp = Math.max(0, this.hp - damage);
      this.hitFlash = MOTION.hitFlash;
      if (this.hp > 0) return false;
      this.state = 'dying';
      this.time = 0;
      this.burst = null;
      return true;
    }
  }

  /** Attack patterns, called with the boss as `this`. */
  const ATTACKS = {
    /** A fan of bullets, wider and denser for later bosses. */
    spread(ctx) {
      const P = PATTERN.spread;
      const count = Math.min(P.baseCount + this.number, P.maxCount);
      const arc = P.arc + Math.min(P.maxExtraArc, this.number * P.arcPerBoss);
      for (let i = 0; i < count; i++) {
        const angle = Math.PI / 2 + (i / (count - 1) - 0.5) * arc;
        this.fireAt(ctx, this.x, this.y + this.halfHeight, angle, this.bulletSpeed);
      }
    },
    /** Quick bullets aimed at the nearest ship, fired over the next frames by updateBurst. */
    burst() {
      const P = PATTERN.burst;
      this.burst = { left: Math.min(P.baseShots + this.number, P.maxShots), timer: 0 };
    },
    /** Wasps (and a firefly from boss 3) that dive at the ships. */
    summon(ctx) {
      const P = PATTERN.summon;
      const count = this.number >= 4 ? P.countFromBoss4 : P.count;
      for (let i = 0; i < count; i++) {
        const side = i % 2 ? 1 : -1;
        const type = this.number >= P.fireflyFromBoss && i === 2 ? 'blueFirefly' : 'wasp';
        ctx.summon(type, this.x + side * this.halfWidth * P.spawnSpread, this.y);
      }
    },
    /** A half ring of slower bullets, open at both sides. */
    ring(ctx) {
      const P = PATTERN.ring;
      const count = Math.min(P.baseCount + this.number, P.maxCount);
      const open = Math.PI * (1 - 2 * P.gap);
      for (let i = 0; i < count; i++) {
        const angle = Math.PI * P.gap + (open * i) / (count - 1);
        this.fireAt(ctx, this.x, this.y, angle, this.bulletSpeed * P.speed);
      }
    },
  };

  Boss.DESIGNS = DESIGNS;
  /** A boss fight follows every third stage. */
  Boss.isBossStage = (stage) => stage % 3 === 0;
  /** Which boss follows a stage: after stage 3 → 1, after stage 6 → 2... */
  Boss.numberForStage = (stage) => Math.floor(stage / 3);

  SS.Boss = Boss;
})(window.StellarSwarm);
