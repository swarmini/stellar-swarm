// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — the enemy swarm: formation, dive attacks and scoring.
 *
 * Enemy states:
 *   'return'    flying to its slot (also how a stage starts: everyone flies in)
 *   'formation' parked in its slot, swaying with the swarm
 *   'dive'      attacking: a loop outwards, then homing on the nearest ship
 *
 * Queens dive with up to two wasp escorts; every escort shot before the
 * queen multiplies her points (x2, x3).
 *
 * The formation is staggered: odd rows sit half a column to the right and
 * hold one enemy fewer.
 */
window.StellarSwarm = window.StellarSwarm || {};

(function (SS) {
  'use strict';

  const { random } = SS.util;
  const POINTS = SS.BALANCE.points;
  const DIVE = SS.BALANCE.dive;
  const WAVES = SS.BALANCE.waves;
  const FIRE = SS.BALANCE.enemyFire;

  const ENEMY_TYPES = {
    queen: { label: 'QUEEN', points: POINTS.queen, halfWidth: 6, debris: ['#ffd23f', '#8a5bff', '#39d5ff'] },
    wasp: { label: 'WASP', points: POINTS.wasp, halfWidth: 5, debris: ['#ff5bd6', '#8a5bff', '#ffffff'] },
    blueFirefly: { label: 'FIREFLY', points: POINTS.blueFirefly, halfWidth: 5, debris: ['#3a6bff', '#7dff8a', '#e8f4ff'] },
    firefly: { label: 'FIREFLY', points: POINTS.firefly, halfWidth: 5, debris: ['#2fe0c0', '#3a6bff', '#39d5ff'] },
  };

  /** How dives look (balance numbers such as speed are in SS.BALANCE.dive). */
  const FLIGHT = {
    loopTurnRate: 4.2, // rad/s while looping out of the formation
    fireflyWeave: 45,
    escortOffsetX: 13,
    escortOffsetY: 11,
    edgeBias: 6, // higher = waves come more strictly from one edge of the formation
    summonSideSpeed: 30,
  };

  /** Where enemies may shoot from, and how they aim. */
  const AIM = {
    minY: 60,
    bottomMargin: 80,
    minDistance: 40, // aim as if the ship were at least this far below
  };

  /** Formation sway: sideways (whole swarm) and a small bob per column. */
  const SWAY = { speed: 0.8, bobSpeed: 1.6, bobPerColumn: 0.5, bobHeight: 1.2 };
  const EDGE = { margin: 6, bounce: 0.5 };

  function fireDelay([shortest, extra]) {
    return shortest + random.between(0, extra);
  }

  function createEnemy(type, row, col, x, y) {
    return {
      type,
      row,
      col,
      x,
      y,
      state: 'return',
      angle: Math.PI / 2,
      vx: 0,
      vy: 0,
      speed: 0,
      phase: 0,
      turned: 0,
      dir: 1,
      time: 0,
      leader: null,
      offsetX: 0,
      offsetY: 0,
      shotsLeft: 0,
      fireTimer: 0,
      escorts: 0,
      escortsShot: 0,
      dead: false,
      summoned: false, // brought in by a boss: leaves at the bottom instead of returning
    };
  }

  class Swarm {
    constructor(layout) {
      this.layout = layout;
      this.enemies = [];
      this.clock = 0; // drives the formation sway
    }

    /**
     * Builds a fresh formation; enemies fly in from above the screen.
     * @param {boolean} [empty] boss stages start without a formation
     */
    reset(empty) {
      const L = this.layout;
      this.enemies = [];
      if (empty) return;
      const add = (type, row, col) => this.enemies.push(createEnemy(type, row, col, L.width / 2, -random.between(20, 80)));
      L.queenColumns.forEach((col) => add('queen', 0, col));
      for (let col = 1; col < L.columns - 2; col++) add('wasp', 1, col);
      for (let row = 2; row < 5; row++) {
        const width = row % 2 ? L.columns - 1 : L.columns;
        for (let col = 0; col < width; col++) add(row === 2 ? 'blueFirefly' : 'firefly', row, col);
      }
    }

    /** A boss calls in an enemy that dives straight at the ships. */
    summon(type, x, y, threat) {
      const e = createEnemy(type, 1, Math.floor(random.between(0, this.layout.columns)), x, y);
      e.summoned = true;
      this.enemies.push(e);
      this.launch(e, 0, threat);
      e.phase = 1;
      e.vx = random.around(0, FLIGHT.summonSideSpeed);
      e.vy = e.speed;
      return e;
    }

    get count() {
      return this.enemies.length;
    }

    countDiving() {
      return this.enemies.filter((e) => e.state === 'dive').length;
    }

    slotX(enemy) {
      const L = this.layout;
      const left = (L.width - (L.columns - 1) * L.columnSpacing) / 2;
      const stagger = enemy.row % 2 ? L.columnSpacing / 2 : 0;
      const sway = Math.sin(this.clock * SWAY.speed) * L.sway;
      return left + enemy.col * L.columnSpacing + stagger + sway;
    }

    slotY(enemy) {
      const L = this.layout;
      const bob = Math.sin(this.clock * SWAY.bobSpeed + enemy.col * SWAY.bobPerColumn) * SWAY.bobHeight;
      return L.rowTop + enemy.row * L.rowHeight + bob;
    }

    /* ---------- attacks ---------- */

    launch(enemy, dir, threat) {
      enemy.state = 'dive';
      enemy.phase = 0;
      enemy.time = 0;
      enemy.turned = 0;
      enemy.angle = -Math.PI / 2;
      enemy.dir = dir || (enemy.col < this.layout.columns / 2 ? -1 : 1);
      const queen = enemy.type === 'queen';
      enemy.speed = DIVE.speed + threat * DIVE.speedPerThreat + (queen ? DIVE.queenExtraSpeed : 0);
      const extraShots = Math.min(FIRE.maxExtraShots, Math.floor(threat / FIRE.threatPerExtraShot));
      enemy.shotsLeft = FIRE.shotsPerDive + extraShots + (queen ? FIRE.queenExtraShots : 0);
      enemy.fireTimer = fireDelay(FIRE.delayAfterLaunch);
      enemy.leader = null;
    }

    /**
     * Sends one attack wave if the dive limit allows it.
     * @param {number} threat
     * @param {number} [extraDivers] more enemies may dive at once (co-op)
     * @returns {boolean} true when something launched (caller plays the sound)
     */
    tryLaunch(threat, extraDivers = 0) {
      const parked = this.enemies.filter((e) => e.state === 'formation');
      if (!parked.length) return false;
      const maxDivers = Math.min(WAVES.maxDivers, WAVES.baseDivers + Math.floor(threat / WAVES.threatPerExtraDiver)) + extraDivers;
      if (this.countDiving() >= maxDivers) return false;

      const queens = parked.filter((e) => e.type === 'queen');
      if (queens.length && random.chance(WAVES.queenChance)) {
        this.launchQueen(random.pick(queens), parked, threat);
        return true;
      }

      // otherwise prefer enemies at one edge of the formation
      const side = random.sign();
      let candidates = parked.filter((e) => e.type !== 'queen');
      if (!candidates.length) candidates = parked;
      candidates.sort((a, b) => side * (b.col - a.col) + random.around(0, FLIGHT.edgeBias / 2));
      const first = candidates[0];
      this.launch(first, side, threat);
      const wingman = candidates[1];
      const wingmanAllowed = threat >= WAVES.wingmanFromThreat && wingman && wingman.type === first.type;
      if (wingmanAllowed && random.chance(WAVES.wingmanChance)) {
        this.launch(wingman, side, threat);
        wingman.time = -WAVES.wingmanDelay; // follows a moment later
      }
      return true;
    }

    launchQueen(queen, parked, threat) {
      this.launch(queen, 0, threat);
      const reach = this.layout.columnSpacing;
      const escorts = parked.filter((e) => e.type === 'wasp' && Math.abs(this.slotX(e) - this.slotX(queen)) <= reach).slice(0, 2);
      escorts.forEach((escort, i) => {
        escort.state = 'dive';
        escort.leader = queen;
        const leftOfQueen = escorts.length === 1 ? this.slotX(escort) < this.slotX(queen) : i === 0;
        escort.offsetX = leftOfQueen ? -FLIGHT.escortOffsetX : FLIGHT.escortOffsetX;
        escort.offsetY = FLIGHT.escortOffsetY;
        escort.phase = 0;
        escort.shotsLeft = queen.shotsLeft;
        escort.fireTimer = fireDelay(FIRE.delayEscort);
        escort.angle = queen.angle;
      });
      queen.escorts = escorts.length;
      queen.escortsShot = 0;
    }

    /* ---------- movement ---------- */

    /**
     * @param {number} dt
     * @param {object} ctx
     * @param {number} ctx.threat  stage number, or the adaptive threat level (may be fractional)
     * @param {boolean} ctx.attacking  enemies may shoot and re-dive (mode is 'play')
     * @param {boolean} ctx.anyPlayerAlive
     * @param {(enemy) => ({x: number, y: number}|null)} ctx.target nearest live ship
     * @param {(shot) => void} ctx.fire  adds an enemy shot
     */
    update(dt, ctx) {
      this.clock += dt;
      this.enemies.slice().forEach((enemy) => this.updateEnemy(enemy, dt, ctx));
    }

    updateEnemy(e, dt, ctx) {
      if (e.state === 'formation') {
        e.x = this.slotX(e);
        e.y = this.slotY(e);
        e.angle = Math.PI / 2;
        return;
      }
      if (e.state === 'return') {
        this.flyToSlot(e, dt);
        return;
      }
      e.time += dt;
      if (e.time < 0) return;

      let leader = e.leader;
      if (leader && (leader.state !== 'dive' || leader.dead)) {
        // the queen is gone: carry on alone with her momentum
        e.leader = null;
        e.phase = 1;
        e.vx = leader.vx || 0;
        e.vy = leader.vy || leader.speed || 90;
        e.speed = leader.speed || 90;
        leader = null;
      }

      if (leader) {
        e.x = leader.x + e.offsetX;
        e.y = leader.y + e.offsetY * Math.sin(leader.angle);
        e.angle = leader.angle;
        e.vx = leader.vx;
        e.vy = leader.vy;
      } else if (e.phase === 0) {
        this.loopOut(e, dt);
      } else {
        this.homeIn(e, dt, ctx.target(e));
      }

      this.bounceOffEdges(e);

      this.maybeFire(e, dt, ctx);

      if (e.y > this.layout.height + 10) this.wrapToTop(e, ctx);
    }

    /** Divers that reach a side edge bounce back, losing half their sideways speed. */
    bounceOffEdges(e) {
      const right = this.layout.width - EDGE.margin;
      if (e.x < EDGE.margin) {
        e.x = EDGE.margin;
        if (e.vx < 0) e.vx = -e.vx * EDGE.bounce;
      }
      if (e.x > right) {
        e.x = right;
        if (e.vx > 0) e.vx = -e.vx * EDGE.bounce;
      }
    }

    flyToSlot(e, dt) {
      const tx = this.slotX(e);
      const ty = this.slotY(e);
      const dx = tx - e.x;
      const dy = ty - e.y;
      const dist = Math.hypot(dx, dy);
      if (dist < DIVE.returnSpeed * dt + 0.5) {
        e.state = 'formation';
        e.x = tx;
        e.y = ty;
        e.angle = Math.PI / 2;
        return;
      }
      e.x += (dx / dist) * DIVE.returnSpeed * dt;
      e.y += (dy / dist) * DIVE.returnSpeed * dt;
      e.angle += (Math.atan2(dy, dx) - e.angle) * Math.min(1, dt * 6);
      if (dist < 14) e.angle += (Math.PI / 2 - e.angle) * Math.min(1, dt * 8);
    }

    /** Phase 0: half loop up and outwards, ending pointed down. */
    loopOut(e, dt) {
      const turn = FLIGHT.loopTurnRate * dt;
      e.angle += e.dir * turn;
      e.turned += turn;
      e.x += Math.cos(e.angle) * e.speed * dt;
      e.y += Math.sin(e.angle) * e.speed * dt;
      if (e.turned >= Math.PI) {
        e.phase = 1;
        e.vx = Math.cos(e.angle) * e.speed;
        e.vy = Math.sin(e.angle) * e.speed;
      }
    }

    /** Phase 1: dive down while steering towards the target ship. */
    homeIn(e, dt, target) {
      const targetX = target ? target.x : this.layout.width / 2;
      let wanted = Math.max(-DIVE.maxSideSpeed, Math.min(DIVE.maxSideSpeed, (targetX - e.x) * DIVE.homing));
      if (e.type === 'firefly' || e.type === 'blueFirefly') wanted += Math.sin(e.time * 5 + e.col) * FLIGHT.fireflyWeave;
      if (e.y > this.layout.height - DIVE.noSteerBottomMargin) wanted = e.vx;
      const maxChange = DIVE.sideAcceleration * dt;
      e.vx += Math.max(-maxChange, Math.min(maxChange, wanted - e.vx));
      e.vy += (e.speed * 1.15 - e.vy) * Math.min(1, dt * 2);
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.angle = Math.atan2(e.vy, e.vx);
    }

    maybeFire(e, dt, ctx) {
      e.fireTimer -= dt;
      const inRange = e.y > AIM.minY && e.y < this.layout.height - AIM.bottomMargin;
      if (e.fireTimer > 0 || e.shotsLeft <= 0 || !inRange || !ctx.attacking) return;
      const target = ctx.target(e);
      e.shotsLeft--;
      e.fireTimer = fireDelay(FIRE.delayBetweenShots);
      if (!target) return;
      const speed = FIRE.speed + ctx.threat * FIRE.speedPerThreat;
      const dy = Math.max(AIM.minDistance, target.y - e.y);
      const vx = Math.max(-FIRE.maxSideSpeed, Math.min(FIRE.maxSideSpeed, ((target.x - e.x) / dy) * speed));
      ctx.fire({ x: e.x, y: e.y + 5, vx, vy: speed });
    }

    /** Left the bottom of the screen: reappear above and either re-dive or go home. */
    wrapToTop(e, ctx) {
      if (e.summoned) {
        this.enemies.splice(this.enemies.indexOf(e), 1);
        return;
      }
      e.y = -12;
      e.x = this.slotX(e);
      e.leader = null;
      if (this.enemies.length <= WAVES.keepAttackingBelow && ctx.attacking && ctx.anyPlayerAlive) {
        // the last few enemies keep attacking
        this.launch(e, 0, ctx.threat);
        e.phase = 1;
        e.vx = 0;
        e.vy = e.speed;
      } else {
        e.state = 'return';
      }
    }

    /* ---------- hits ---------- */

    /**
     * Removes a shot enemy.
     * @returns {{points: number, bonus: boolean}} bonus = show the points on screen
     */
    destroy(enemy) {
      enemy.dead = true;
      const info = ENEMY_TYPES[enemy.type];
      const diving = enemy.state === 'dive';
      let points = diving ? info.points.diving : info.points.formation;
      const bonus = enemy.type === 'queen' && diving;
      if (bonus) points *= 1 + enemy.escortsShot; // x2 / x3 for escorts shot first
      if (enemy.type === 'wasp' && enemy.leader) enemy.leader.escortsShot++;
      const index = this.enemies.indexOf(enemy);
      if (index >= 0) this.enemies.splice(index, 1);
      return { points, bonus };
    }
  }

  SS.ENEMY_TYPES = ENEMY_TYPES;
  SS.Swarm = Swarm;
})(window.StellarSwarm);
