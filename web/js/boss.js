// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — boss stages.
 *
 * After every third stage (3, 6, 9...) comes a boss fight, an extra stage
 * with no formation. Each boss is
 * stronger than the last: more health, faster bullets, shorter pauses and
 * more attack patterns. Below half health a boss is "enraged": it moves and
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
(function (SS) {
  'use strict';

  const DESIGNS = [
    { name: 'HIVE MOTHER', swap: null },
    { name: 'IRON MANTIS', swap: { p: 't', m: 'g', c: 'y', y: 'r' } },
    { name: 'VOID LEVIATHAN', swap: { p: 'b', m: 'c', c: 'w', y: 'm' } },
    { name: 'STAR DEVOURER', swap: { p: 'r', m: 's', c: 'y', y: 'w' } },
  ];

  const RULES = {
    baseHp: 36,
    hpPerBoss: 24,
    enterSpeed: 26,
    bulletSpeed: 90,
    bulletSpeedPerBoss: 10,
    maxBulletSpeed: 170,
    attackPause: 2.0,
    attackPausePerBoss: 0.15,
    minAttackPause: 0.8,
    enragedAt: 0.5,
    enragedSpeedUp: 1.4,
    enragedPause: 0.7,
    burstGap: 0.13,
    maxMinions: 4,
    dyingTime: 1.8,
    pointsPerHit: 10,
    defeatPoints: 1000,
  };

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
      this.name = design.name + (mark ? ' MK ' + ['II', 'III', 'IV', 'V'][Math.min(mark - 1, 3)] : '');
      this.maxHp = Math.round((RULES.baseHp + RULES.hpPerBoss * (number - 1)) * hpFactor);
      this.hp = this.maxHp;
      this.scale = layout.bossScale;
      this.halfWidth = 15 * this.scale;
      this.halfHeight = 8 * this.scale;
      this.x = layout.width / 2;
      this.y = -this.halfHeight - 4;
      this.state = 'enter';
      this.time = 0;
      this.attackTimer = 1.2;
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
        this.y += RULES.enterSpeed * dt;
        if (this.y >= this.layout.bossY) {
          this.y = this.layout.bossY;
          this.state = 'fight';
          this.time = 0;
        }
        return;
      }
      if (this.state === 'dying') {
        if (this.time > RULES.dyingTime) this.state = 'done';
        return;
      }
      if (this.state !== 'fight') return;

      // sway across the screen, faster for later bosses and when enraged
      const speed = (0.55 + 0.07 * this.number) * (this.enraged ? RULES.enragedSpeedUp : 1);
      this.phase = (this.phase || 0) + dt * speed;
      const range = this.layout.width / 2 - this.halfWidth - 6;
      this.x = this.layout.width / 2 + Math.sin(this.phase) * range;
      this.y = this.layout.bossY + Math.sin(this.time * 1.7) * 3;

      if (!ctx.attacking) return;
      this.updateBurst(dt, ctx);
      this.attackTimer -= dt;
      if (this.attackTimer <= 0) {
        this.attack(ctx);
        const pause = Math.max(RULES.minAttackPause, RULES.attackPause - RULES.attackPausePerBoss * this.number);
        this.attackTimer = pause * (this.enraged ? RULES.enragedPause : 1) * (0.8 + Math.random() * 0.4);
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
      const pattern = options[Math.floor(Math.random() * options.length)];
      this.lastPattern = pattern;
      const muzzleY = this.y + this.halfHeight;
      const v = this.bulletSpeed;
      if (pattern === 'spread') {
        const count = Math.min(4 + this.number, 11);
        const width = 0.9 + Math.min(0.5, this.number * 0.06); // radians
        for (let i = 0; i < count; i++) {
          const angle = Math.PI / 2 + (i / (count - 1) - 0.5) * width;
          ctx.fire({ x: this.x, y: muzzleY, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v });
        }
      } else if (pattern === 'burst') {
        this.burst = { left: Math.min(2 + this.number, 7), timer: 0 };
      } else if (pattern === 'summon') {
        const count = this.number >= 4 ? 3 : 2;
        for (let i = 0; i < count; i++) {
          const side = i % 2 ? 1 : -1;
          ctx.summon(this.number >= 3 && i === 2 ? 'blueFirefly' : 'wasp', this.x + side * this.halfWidth * 0.8, this.y);
        }
      } else if (pattern === 'ring') {
        const count = Math.min(9 + this.number, 17);
        for (let i = 0; i < count; i++) {
          const angle = Math.PI * 0.08 + (Math.PI * 0.84 * i) / (count - 1);
          ctx.fire({ x: this.x, y: this.y, vx: Math.cos(angle) * v * 0.8, vy: Math.sin(angle) * v * 0.8 });
        }
      }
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
      const v = this.bulletSpeed * 1.15;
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
      this.hitFlash = 0.07;
      if (this.hp > 0) return false;
      this.state = 'dying';
      this.time = 0;
      this.burst = null;
      return true;
    }
  }

  Boss.RULES = RULES;
  Boss.DESIGNS = DESIGNS;
  /** A boss fight follows every third stage. */
  Boss.isBossStage = (stage) => stage % 3 === 0;
  /** Which boss follows a stage: after stage 3 → 1, after stage 6 → 2... */
  Boss.numberForStage = (stage) => Math.floor(stage / 3);

  SS.Boss = Boss;
})(window.StellarSwarm = window.StellarSwarm || {});
