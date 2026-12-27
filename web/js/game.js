// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — game rules and state machine.
 *
 * Modes:
 *   title  menu (1 or 2 players)
 *   ready  "STAGE n" / "READY!" banner; enemies fly in, nobody attacks yet
 *   play   enemies dive and shoot
 *   clear  "STAGE CLEAR!" banner before the next stage
 *   over   "GAME OVER"
 * `paused` freezes ready/play/clear.
 *
 * The Game never touches the DOM or the canvas: it reads Input, plays Sound,
 * and exposes plain state that the Renderer draws.
 */
(function (SS) {
  'use strict';

  const { clamp, storage } = SS.util;
  const { STORAGE_KEYS } = SS.config;

  const MODE = { TITLE: 'title', READY: 'ready', PLAY: 'play', CLEAR: 'clear', OVER: 'over' };

  const TIMING = {
    ready: 2.2,
    respawnReady: 1.0, // after a solo death the READY! banner is shorter
    clear: 2.4,
    gameOverInputDelay: 2,
  };

  const SHIP = { margin: 9, hitHalfWidth: 5, collideX: 10, collideY: 9 };
  const STAR_COLORS = ['#ffffff', '#7dff8a', '#39d5ff', '#ff5bd6', '#ffd23f'];

  class Player {
    constructor(index, tuning, layout) {
      this.index = index;
      this.label = index ? '2UP' : '1UP';
      this.shotColor = index ? '#7dff8a' : '#ffd23f';
      this.x = layout.width / 2;
      this.y = layout.height - layout.shipBottom;
      this.alive = true;
      this.lives = tuning.startLives; // includes the ship in play
      this.score = 0;
      this.nextExtraLife = tuning.firstExtraLife;
      this.shots = [];
      this.fireTimer = 0; // auto-fire countdown
      this.rapid = 0; // power-ups
      this.twin = 0;
      this.shield = false;
      this.laserTime = 0;
      this.queuedShots = 0;
      this.queueTimer = 0;
      this.invulnerable = 0;
      this.respawnTimer = 0;
    }

    /** Ships still waiting in reserve (shown at the bottom of the screen). */
    get reserve() {
      return Math.max(0, this.lives - (this.alive ? 1 : 0));
    }

    get eliminated() {
      return !this.alive && this.lives <= 0;
    }
  }

  class Game {
    /**
     * @param {object} deps
     * @param {object} deps.layout  from SS.config.createLayout
     * @param {object} deps.tuning  from SS.config.createTuning
     * @param {SS.Input} deps.input
     * @param {SS.Sound} deps.sound
     * @param {SS.TiltSensor} deps.tilt
     * @param {SS.Settings} deps.settings
     */
    constructor({ layout, tuning, input, sound, tilt, settings, haptics }) {
      this.layout = layout;
      this.tuning = tuning;
      this.input = input;
      this.sound = sound;
      this.tilt = tilt;
      this.settings = settings;
      this.haptics = haptics;

      this.swarm = new SS.Swarm(layout);
      this.powerUps = new SS.PowerUps(layout, tuning.dropRate);
      this.slowTime = 0; // SLOW power-up
      this.flash = 0; // BOMB screen flash
      this.boss = null; // set on boss stages
      this.difficulty = new SS.Difficulty(tuning.adaptiveDifficulty);
      this.mode = MODE.TITLE;
      this.paused = false;
      this.menuIndex = 0; // 0 = one player, 1 = two players
      this.stage = 1;
      this.players = [];
      this.enemyShots = [];
      this.particles = [];
      this.popups = [];
      this.banner = '';
      this.time = 0;
      this.modeTime = 0;
      this.launchTimer = 0;
      this.highScore = loadHighScore();
      this.stars = createStars(layout, layout.width > 300 ? 150 : 70);
    }

    get twoPlayer() {
      return this.players.length > 1;
    }

    /** True once a game has started (used by the Fire TV back button). */
    isInGame() {
      return this.mode !== MODE.TITLE;
    }

    /** The phone playfield height changed (rotation, browser bars). */
    onResize() {
      this.players.forEach((p) => (p.y = this.layout.height - this.layout.shipBottom));
      this.stars.forEach((star) => (star.y = Math.min(star.y, this.layout.height - 1)));
    }

    /** Pauses if a game is running (window hidden, settings opened...). */
    pause() {
      if (this.mode !== MODE.TITLE && this.mode !== MODE.OVER) this.paused = true;
    }

    /* ---------- main update ---------- */

    update(dt) {
      this.time += dt;
      this.updateStars(dt);
      this.updateEffects(dt);

      if (this.input.wasPressed('KeyM')) this.toggleSound();
      if (this.input.wasPressed('KeyV')) this.toggleVibration();
      if (this.flash > 0) this.flash -= dt;

      if (this.mode === MODE.TITLE) return this.updateTitle(dt);
      if (this.mode === MODE.OVER) return this.updateGameOver(dt);

      if (this.input.pausePressed || (this.paused && this.input.tapped)) this.paused = !this.paused;
      if (this.paused) return;

      this.modeTime += dt;
      const drag = this.input.consumeDrag();
      this.players.forEach((player) => this.updatePlayer(player, dt, drag));
      // SLOW slows the swarm and its shots, not the ships
      if (this.slowTime > 0) this.slowTime -= dt;
      const enemyDt = this.slowTime > 0 ? dt * SS.PowerUps.SLOW_FACTOR : dt;
      this.swarm.update(enemyDt, this.swarmContext());
      if (this.boss) this.updateBoss(enemyDt);
      if (!this.swarmSettled) {
        this.swarmSettled = this.swarm.enemies.every((e) => e.state !== 'return') && (!this.boss || this.boss.state !== 'enter');
      }
      if (this.tuning.powerUps) this.powerUps.update(dt, this.players, (p, type) => this.collectPowerUp(p, type));
      if (this.mode === MODE.PLAY) this.difficulty.tick(dt);
      this.updateEnemyShots(enemyDt);
      this.resolveCollisions();

      if (this.players.every((p) => p.eliminated)) return this.endGame();
      this.updateStageFlow(dt);
    }

    updateTitle(dt) {
      this.swarm.clock += dt;
      if (this.tuning.twoPlayerAllowed) {
        if (this.input.wasPressed('Digit1')) this.menuIndex = 0;
        if (this.input.wasPressed('Digit2')) this.menuIndex = 1;
        if (this.input.menuMoved) {
          this.menuIndex = 1 - this.menuIndex;
          this.sound.play('menu');
        }
      } else {
        this.menuIndex = 0;
      }
      this.input.consumeDrag();
      if (this.input.confirmPressed) this.startGame(this.menuIndex + 1);
    }

    updateGameOver(dt) {
      this.modeTime += dt;
      this.swarm.update(dt, this.swarmContext());
      if (this.modeTime > TIMING.gameOverInputDelay && this.input.confirmPressed) {
        this.mode = MODE.TITLE;
        this.players = [];
        this.swarm.enemies = [];
        this.enemyShots = [];
        this.boss = null;
        this.powerUps.reset();
      }
    }

    /* ---------- game flow ---------- */

    startGame(playerCount) {
      this.tilt.calibrate();
      this.stage = 1;
      this.difficulty.reset();
      this.players = [];
      for (let i = 0; i < playerCount; i++) this.players.push(new Player(i, this.tuning, this.layout));
      this.players.forEach((p) => (p.x = this.homeX(p)));
      this.startStage();
      this.sound.play('gameStart');
    }

    /** @param {boolean} [bossFight] the boss fight that follows every third stage */
    startStage(bossFight) {
      this.swarm.reset(!!bossFight);
      this.boss = bossFight
        ? new SS.Boss(this.layout, SS.Boss.numberForStage(this.stage), this.tuning.bossHp * (this.twoPlayer ? 1.5 : 1))
        : null;
      this.powerUps.reset();
      this.slowTime = 0;
      this.swarmSettled = false; // no firing until the new formation has flown in
      this.difficulty.startStage();
      this.enemyShots = [];
      this.players.forEach((p) => (p.shots = []));
      this.setMode(MODE.READY);
      this.launchTimer = 3;
      this.banner = this.boss ? 'BOSS STAGE' : 'STAGE ' + this.stage;
      if (this.boss) this.sound.play('bossWarning');
    }

    setMode(mode, elapsed) {
      this.mode = mode;
      this.modeTime = elapsed || 0;
    }

    endGame() {
      this.setMode(MODE.OVER);
      this.paused = false;
      saveHighScore(this.highScore);
    }

    updateStageFlow(dt) {
      if (this.mode === MODE.READY) {
        if (this.modeTime > TIMING.ready) {
          this.setMode(MODE.PLAY);
          this.banner = '';
        }
      } else if (this.mode === MODE.PLAY) {
        this.launchTimer -= dt;
        if (this.launchTimer <= 0 && this.players.some((p) => p.alive)) {
          if (this.swarm.tryLaunch(this.threat, this.twoPlayer)) this.sound.play('dive');
          this.launchTimer = this.nextLaunchDelay();
        }
        const cleared = this.boss ? this.boss.state === 'done' : this.swarm.count === 0;
        if (cleared) {
          this.difficulty.onStageCleared();
          this.setMode(MODE.CLEAR);
          this.banner = 'STAGE CLEAR!';
          this.sound.play('stageClear');
        }
      } else if (this.mode === MODE.CLEAR && this.modeTime > TIMING.clear) {
        if (!this.boss && SS.Boss.isBossStage(this.stage)) {
          this.startStage(true); // stage 3, 6, 9... cleared: the boss comes next
        } else {
          this.stage++;
          this.startStage();
        }
      }
    }

    /** Attacks come faster in later stages, in co-op and when few enemies remain. */
    nextLaunchDelay() {
      const remaining = this.swarm.count;
      let base = Math.max(0.7, 2.4 - this.threat * 0.14);
      if (this.twoPlayer) base *= 0.8;
      if (remaining <= 8) base = Math.min(base, 0.9);
      if (remaining <= 3) base = 0.4;
      return base * (0.6 + Math.random() * 0.7);
    }

    /* ---------- boss ---------- */

    updateBoss(dt) {
      const boss = this.boss;
      boss.update(dt, {
        attacking: this.mode === MODE.PLAY && this.players.some((p) => p.alive),
        minions: this.swarm.count,
        target: (x) => this.nearestLivePlayer(x),
        fire: (shot) => this.enemyShots.push(shot),
        summon: (type, x, y) => this.swarm.summon(type, x, y, this.threat),
      });
      // explosions while it breaks apart
      if (boss.state === 'dying' && Math.random() < dt * 14) {
        const x = boss.x + (Math.random() - 0.5) * boss.halfWidth * 2;
        const y = boss.y + (Math.random() - 0.5) * boss.halfHeight * 2;
        this.explode(x, y, ['#ffd23f', '#ff7a3b', '#ffffff', '#ff5bd6'], 14, 60);
        if (Math.random() < 0.3) this.sound.play('enemyHit');
      }
    }

    damageBoss(player, damage) {
      const boss = this.boss;
      if (!boss || !boss.fighting) return;
      this.addScore(player, SS.Boss.RULES.pointsPerHit * damage);
      if (this.haptics) this.haptics.pulse(player.index, 'hit');
      if (!boss.hit(damage)) {
        this.sound.play('bossHit');
        return;
      }
      // defeated: minions explode, bonus points, two power-ups
      this.sound.play('bomb');
      if (this.haptics) this.haptics.pulse(player.index, 'big');
      this.swarm.enemies.slice().forEach((e) => this.destroyEnemy(e, player, true));
      this.enemyShots = [];
      const bonus = SS.Boss.RULES.defeatPoints * boss.number;
      this.addScore(player, bonus);
      this.popups.push({ x: boss.x, y: boss.y + 20, age: -0.6, text: String(bonus), color: '#ffd23f' });
      this.popups.push({ x: boss.x, y: boss.y + 34, age: -0.6, text: 'BOSS DOWN!', color: '#7dff8a' });
      [-14, 14].forEach((dx) =>
        this.powerUps.capsules.push({ type: SS.PowerUps.pickType(player), x: boss.x + dx, y: boss.y, age: 0 })
      );
    }

    /** Enemy aggression level: the stage, scaled by skill when difficulty adapts. */
    get threat() {
      return this.difficulty.threat(this.stage);
    }

    /* ---------- players ---------- */

    homeX(player) {
      if (!this.twoPlayer) return this.layout.width / 2;
      return this.layout.width * (player.index ? 0.62 : 0.38);
    }

    updatePlayer(p, dt, drag) {
      const controls = this.input.playerControls(p.index, this.twoPlayer);
      const t = this.tuning;

      if (p.alive && this.mode !== MODE.CLEAR) {
        if (controls.left) p.x -= t.shipSpeed * dt;
        if (controls.right) p.x += t.shipSpeed * dt;
        if (p.index === 0) {
          p.x += drag;
          if (this.settings.get('tilt')) p.x += this.tilt.steering() * t.shipSpeed * this.settings.get('tiltSensitivity') * dt;
        }
        p.x = clamp(p.x, SHIP.margin, this.layout.width - SHIP.margin);

        const canShoot = this.swarmSettled && (this.mode === MODE.PLAY || this.mode === MODE.READY);
        if (t.autoFire) {
          p.fireTimer -= dt;
          if (canShoot && p.fireTimer <= 0 && this.hasShotSlot(p)) {
            this.fireVolley(p);
            p.fireTimer = SS.PowerUps.fireInterval(p);
          }
        } else {
          // presses wait briefly if all shot slots are busy, so no press is lost
          if (controls.fire > 0) {
            p.queuedShots = Math.min(t.fireBufferMax, p.queuedShots + controls.fire);
            p.queueTimer = t.fireBufferTime;
          }
          if (p.queuedShots > 0 && canShoot && this.hasShotSlot(p)) {
            this.fireVolley(p);
            p.queuedShots--;
          }
        }
      }

      const shotSpeed = t.shotSpeed * SS.PowerUps.shotSpeedFactor(p);
      p.shots.forEach((shot) => {
        shot.x += shot.vx * dt;
        shot.y -= shotSpeed * dt;
      });
      if (p.laserTime > 0) p.laserTime -= dt;
      p.shots = p.shots.filter((shot) => shot.y > -4 && shot.x > -4 && shot.x < this.layout.width + 4);

      if (p.queueTimer > 0) {
        p.queueTimer -= dt;
        if (p.queueTimer <= 0) p.queuedShots = 0;
      }
      if (!p.alive) p.queuedShots = 0;
      if (p.invulnerable > 0) p.invulnerable -= dt;
      if (!p.alive && p.lives > 0) this.updateRespawn(p, dt);
    }

    /**
     * Shots on screen are limited per volley, so TWIN does not use up the
     * limit faster. With fire-per-press, RAPID also raises the limit.
     */
    hasShotSlot(p) {
      const volleys = this.tuning.maxShots + (this.tuning.autoFire ? 0 : p.rapid * 2);
      return p.shots.length < volleys * SS.PowerUps.volley(p).length;
    }

    fireVolley(p) {
      const laser = p.laserTime > 0;
      SS.PowerUps.volley(p).forEach((v) => p.shots.push({ x: p.x + v.dx, y: p.y - 7, vx: v.vx, laser }));
      this.sound.play(laser ? 'laser' : 'shot');
    }

    collectPowerUp(p, type) {
      SS.PowerUps.apply(p, type);
      const info = SS.POWER_UP_TYPES[type];
      this.popups.push({ x: p.x, y: p.y - 18, age: 0, text: info.label, color: info.color });
      this.sound.play('powerUp');
      if (type === 'slow') this.slowTime = SS.PowerUps.DURATION.slow;
      if (type === 'bomb') this.detonate(p);
    }

    /** BOMB: every diving enemy explodes (at least four enemies) and enemy shots vanish. */
    detonate(p) {
      this.flash = 0.35;
      this.sound.play('bomb');
      this.enemyShots = [];
      const enemies = this.swarm.enemies;
      const targets = enemies.filter((e) => e.state === 'dive');
      const others = enemies.filter((e) => e.state !== 'dive').sort(() => Math.random() - 0.5);
      while (targets.length < 4 && others.length) targets.push(others.pop());
      targets.forEach((e) => this.destroyEnemy(e, p, true));
      if (this.boss) this.damageBoss(p, Math.ceil(this.boss.maxHp * 0.1));
      if (this.haptics) this.haptics.pulse(p.index, 'big');
    }

    updateRespawn(p, dt) {
      p.respawnTimer -= dt;
      if (p.respawnTimer > 0) return;
      if (this.twoPlayer) {
        // co-op: the game carries on, the ship comes back with a short shield
        this.respawn(p, this.tuning.coopInvulnerability);
      } else if (this.swarm.countDiving() === 0) {
        // solo: wait for the divers to go home, then show READY!
        this.enemyShots = [];
        this.respawn(p, this.tuning.soloInvulnerability);
        const fightGoesOn = this.swarm.count || (this.boss && this.boss.fighting);
        if (fightGoesOn && this.mode !== MODE.CLEAR) {
          this.setMode(MODE.READY, TIMING.ready - TIMING.respawnReady);
          this.banner = 'READY!';
        }
      }
    }

    respawn(p, shield) {
      p.alive = true;
      p.x = this.homeX(p);
      p.invulnerable = shield;
    }

    addScore(player, points) {
      player.score += points;
      // a big bonus (a late boss) can pass more than one extra-life mark at once
      let earned = 0;
      while (player.score >= player.nextExtraLife) {
        earned++;
        player.nextExtraLife += this.tuning.extraLifeEvery;
      }
      if (earned) {
        player.lives += earned;
        this.sound.play('extraLife');
        this.popups.push({ x: player.x, y: this.layout.height / 2, age: 0, text: 'EXTRA LIFE!', color: '#7dff8a' });
      }
      if (player.score > this.highScore) this.highScore = player.score;
    }

    killPlayer(p) {
      if (!p.alive) return;
      if (p.shield) {
        // the shield takes the hit instead of the ship
        p.shield = false;
        p.invulnerable = 1;
        this.sound.play('shieldHit');
        this.explode(p.x, p.y, ['#39d5ff', '#e8f4ff'], 20, 60);
        return;
      }
      p.alive = false;
      SS.PowerUps.downgrade(p);
      this.difficulty.onShipLost();
      p.lives--;
      p.respawnTimer = this.tuning.respawnDelay;
      this.sound.play('playerHit');
      const colors = p.index ? ['#7dff8a', '#ffd23f', '#2fe0c0', '#ffa630'] : ['#ffffff', '#39d5ff', '#ff5bd6', '#8a5bff'];
      this.explode(p.x, p.y, colors, 40, 80);
      if (p.lives <= 0 && this.twoPlayer) {
        this.popups.push({ x: p.x, y: this.layout.height / 2 - 20, age: 0, text: p.label + ' OUT', color: '#ff3b5c' });
      }
    }

    /* ---------- enemies and collisions ---------- */

    swarmContext() {
      return {
        threat: this.threat,
        attacking: this.mode === MODE.PLAY,
        anyPlayerAlive: this.players.some((p) => p.alive),
        target: (enemy) => this.nearestLivePlayer(enemy.x),
        fire: (shot) => this.enemyShots.push(shot),
      };
    }

    nearestLivePlayer(x) {
      let best = null;
      let bestDistance = Infinity;
      this.players.forEach((p) => {
        const distance = Math.abs(p.x - x);
        if (p.alive && distance < bestDistance) {
          best = p;
          bestDistance = distance;
        }
      });
      return best;
    }

    updateEnemyShots(dt) {
      const W = this.layout.width;
      const H = this.layout.height;
      this.enemyShots.forEach((s) => {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
      });
      this.enemyShots = this.enemyShots.filter((s) => s.y < H + 5 && s.x > -5 && s.x < W + 5);
    }

    resolveCollisions() {
      const enemies = this.swarm.enemies;
      // player shots → enemies
      this.players.forEach((p) => {
        for (let s = p.shots.length - 1; s >= 0; s--) {
          const shot = p.shots[s];
          const hit = enemies.find((e) => Math.abs(shot.x - e.x) <= SS.ENEMY_TYPES[e.type].halfWidth && Math.abs(shot.y - e.y) <= 5);
          if (hit) {
            this.destroyEnemy(hit, p);
            if (!shot.laser) p.shots.splice(s, 1); // LASER shots keep going
          } else if (this.boss && this.boss.fighting && this.boss.contains(shot.x, shot.y)) {
            this.damageBoss(p, shot.laser ? 2 : 1);
            p.shots.splice(s, 1);
          }
        }
      });
      if (this.mode !== MODE.PLAY) return;
      // enemy shots and divers → ships
      this.players.forEach((p) => {
        if (!p.alive || p.invulnerable > 0) return;
        const shotIndex = this.enemyShots.findIndex((s) => Math.abs(s.x - p.x) < SHIP.hitHalfWidth && s.y > p.y - 5 && s.y < p.y + 6);
        if (shotIndex >= 0) {
          this.enemyShots.splice(shotIndex, 1);
          this.killPlayer(p);
          return;
        }
        const rammer = enemies.find((e) => e.state === 'dive' && Math.abs(e.x - p.x) < SHIP.collideX && Math.abs(e.y - p.y) < SHIP.collideY);
        if (rammer) {
          this.destroyEnemy(rammer, p);
          this.killPlayer(p);
        }
      });
    }

    destroyEnemy(enemy, player, quiet) {
      const type = SS.ENEMY_TYPES[enemy.type];
      const result = this.swarm.destroy(enemy);
      this.sound.play(enemy.type === 'queen' ? 'queenHit' : 'enemyHit');
      this.explode(enemy.x, enemy.y, type.debris, enemy.type === 'queen' ? 26 : 16, enemy.type === 'queen' ? 70 : 55);
      if (result.bonus) this.popups.push({ x: enemy.x, y: enemy.y, age: 0, text: String(result.points), color: player.shotColor });
      this.addScore(player, result.points);
      if (this.tuning.powerUps) this.powerUps.maybeDrop(enemy, player, this.players.length);
      if (this.haptics && !quiet) this.haptics.pulse(player.index, enemy.type === 'queen' ? 'big' : 'hit');
    }

    /* ---------- effects ---------- */

    explode(x, y, colors, count, speed) {
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const velocity = (0.3 + Math.random()) * speed;
        this.particles.push({
          x,
          y,
          vx: Math.cos(angle) * velocity,
          vy: Math.sin(angle) * velocity,
          age: 0,
          life: 0.4 + Math.random() * 0.5,
          color: colors[i % colors.length],
        });
      }
    }

    updateEffects(dt) {
      this.particles = this.particles.filter((p) => {
        p.age += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.98;
        p.vy *= 0.98;
        return p.age < p.life;
      });
      this.popups = this.popups.filter((p) => {
        p.age += dt;
        p.y -= 10 * dt;
        return p.age < 1.3;
      });
    }

    updateStars(dt) {
      const speed = this.mode === MODE.TITLE ? 0.6 : 1;
      this.stars.forEach((star) => {
        star.y += star.speed * dt * speed;
        if (star.y > this.layout.height) {
          star.y = 0;
          star.x = Math.random() * this.layout.width;
        }
      });
    }

    toggleVibration() {
      const on = this.settings.get('vibration') === false;
      this.settings.set('vibration', on);
      this.popups.push({ x: this.layout.width / 2, y: this.layout.height / 2 + 30, age: 0, text: on ? 'VIBRATION ON' : 'VIBRATION OFF', color: '#b9a6ff' });
    }

    toggleSound() {
      this.sound.muted = !this.sound.muted;
      this.settings.set('audio', !this.sound.muted);
    }
  }

  function createStars(layout, count) {
    const stars = [];
    for (let i = 0; i < count; i++) {
      stars.push({
        x: Math.random() * layout.width,
        y: Math.random() * layout.height,
        speed: 10 + Math.random() * 30,
        color: STAR_COLORS[i % STAR_COLORS.length],
        twinkle: Math.random() * 6,
      });
    }
    return stars;
  }

  function loadHighScore() {
    const current = storage.get(STORAGE_KEYS.highScore, null);
    if (typeof current === 'number') return current;
    const legacy = storage.get(STORAGE_KEYS.legacyHighScore, 0);
    return typeof legacy === 'number' ? legacy : parseInt(legacy, 10) || 0;
  }

  function saveHighScore(value) {
    storage.set(STORAGE_KEYS.highScore, value);
  }

  SS.MODE = MODE;
  SS.Game = Game;
})(window.StellarSwarm = window.StellarSwarm || {});
