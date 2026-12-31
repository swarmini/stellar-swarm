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
window.StellarSwarm = window.StellarSwarm || {};

(function (SS) {
  'use strict';

  const { random, storage } = SS.util;
  const { STORAGE_KEYS } = SS.config;
  const WAVES = SS.BALANCE.waves;
  const BOSS = SS.BALANCE.boss;
  const POINTS = SS.BALANCE.points;

  const MODE = { TITLE: 'title', READY: 'ready', PLAY: 'play', CLEAR: 'clear', OVER: 'over' };

  const TIMING = {
    ready: 2.2,
    respawnReady: 1.0, // after a solo death the READY! banner is shorter
    clear: 2.4,
    gameOverInputDelay: 2,
  };

  const BOSS_DEATH = { explosionsPerSecond: 14, soundChance: 0.3, colors: ['#ffd23f', '#ff7a3b', '#ffffff', '#ff5bd6'] };
  const SHIELD_COLORS = ['#39d5ff', '#e8f4ff'];
  const SHOT_HEIGHT = 5; // vertical reach of a player shot against an enemy
  const COOP_START_X = [0.38, 0.62]; // share of the playfield width
  const TEXT_COLORS = { gold: '#ffd23f', green: '#7dff8a', red: '#ff3b5c', violet: '#b9a6ff' };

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
      this.effects = new SS.Effects(layout);
      this.trigger = SS.createTrigger(tuning);
      this.slowTime = 0; // SLOW power-up
      this.boss = null; // set on boss stages
      this.difficulty = new SS.Difficulty(tuning.adaptiveDifficulty);
      this.mode = MODE.TITLE;
      this.paused = false;
      this.menuIndex = 0; // 0 = one player, 1 = two players
      this.stage = 1;
      this.players = [];
      this.enemyShots = [];
      this.banner = '';
      this.time = 0;
      this.modeTime = 0;
      this.launchTimer = 0;
      this.highScore = loadHighScore();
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
      this.effects.onResize();
    }

    /** Pauses if a game is running (window hidden, settings opened...). */
    pause() {
      if (this.mode !== MODE.TITLE && this.mode !== MODE.OVER) this.paused = true;
    }

    /* ---------- main update ---------- */

    update(dt) {
      this.time += dt;
      this.effects.update(dt, this.mode === MODE.TITLE);

      if (this.input.wasPressed('KeyM')) this.toggleSound();
      if (this.input.wasPressed('KeyV')) this.toggleVibration();

      if (this.mode === MODE.TITLE) return this.updateTitle(dt);
      if (this.mode === MODE.OVER) return this.updateGameOver(dt);

      if (this.input.pausePressed || (this.paused && this.input.tapped)) this.paused = !this.paused;
      if (this.paused) return;

      this.modeTime += dt;
      const drag = this.input.consumeDrag();
      this.players.forEach((player) => this.updatePlayer(player, dt, drag));
      // SLOW slows the swarm and its shots, not the ships
      if (this.slowTime > 0) this.slowTime -= dt;
      const enemyDt = this.slowTime > 0 ? dt * SS.BALANCE.powerUps.slowFactor : dt;
      this.swarm.update(enemyDt, this.swarmContext());
      if (this.boss) this.updateBoss(enemyDt);
      if (!this.swarmSettled) {
        this.swarmSettled = this.swarm.enemies.every((e) => e.state !== 'return') && (!this.boss || this.boss.state !== 'enter');
      }
      this.powerUps.update(dt, this.players, (p, type) => this.collectPowerUp(p, type));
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
      for (let i = 0; i < playerCount; i++) this.players.push(new SS.Player(i, this.tuning, this.layout));
      this.players.forEach((p) => (p.x = this.homeX(p)));
      this.input.setPlayerCount(playerCount);
      this.startStage();
      this.sound.play('gameStart');
    }

    /** @param {boolean} [bossFight] the boss fight that follows every third stage */
    startStage(bossFight) {
      this.swarm.reset(!!bossFight);
      this.boss = bossFight ? new SS.Boss(this.layout, SS.Boss.numberForStage(this.stage), this.bossHpFactor()) : null;
      this.powerUps.reset();
      this.slowTime = 0;
      this.swarmSettled = false; // no firing until the new formation has flown in
      this.difficulty.startStage();
      this.enemyShots = [];
      this.players.forEach((p) => (p.shots = []));
      this.setMode(MODE.READY);
      this.launchTimer = WAVES.firstDelay;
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
      if (this.mode === MODE.READY) this.updateReady();
      else if (this.mode === MODE.PLAY) this.updatePlaying(dt);
      else if (this.mode === MODE.CLEAR) this.updateCleared();
    }

    /** The STAGE n / READY! banner ends and the attacks begin. */
    updateReady() {
      if (this.modeTime <= TIMING.ready) return;
      this.setMode(MODE.PLAY);
      this.banner = '';
    }

    /** Sends attack waves; the stage is cleared when the swarm or the boss is gone. */
    updatePlaying(dt) {
      this.launchTimer -= dt;
      if (this.launchTimer <= 0 && this.players.some((p) => p.alive)) {
        if (this.swarm.tryLaunch(this.threat, this.coop('extraDivers', 0))) this.sound.play('dive');
        this.launchTimer = this.nextLaunchDelay();
      }
      const cleared = this.boss ? this.boss.state === 'done' : this.swarm.count === 0;
      if (!cleared) return;
      this.difficulty.onStageCleared();
      this.setMode(MODE.CLEAR);
      this.banner = 'STAGE CLEAR!';
      this.sound.play('stageClear');
    }

    /** After STAGE CLEAR!: the boss after stages 3, 6, 9..., otherwise the next stage. */
    updateCleared() {
      if (this.modeTime <= TIMING.clear) return;
      if (!this.boss && SS.Boss.isBossStage(this.stage)) {
        this.startStage(true);
      } else {
        this.stage++;
        this.startStage();
      }
    }

    /** A co-op rule from tuning.coop, or `solo` in a one-player game. */
    coop(rule, solo) {
      return this.twoPlayer ? this.tuning.coop[rule] : solo;
    }

    bossHpFactor() {
      return this.tuning.bossHp * this.coop('bossHp', 1);
    }

    /** Attacks come faster in later stages, in co-op and when few enemies remain. */
    nextLaunchDelay() {
      const remaining = this.swarm.count;
      let delay = Math.max(WAVES.minDelay, WAVES.delay - this.threat * WAVES.delayPerThreat) * this.coop('launchDelay', 1);
      if (remaining <= WAVES.fewLeft.count) delay = Math.min(delay, WAVES.fewLeft.delay);
      if (remaining <= WAVES.lastFew.count) delay = WAVES.lastFew.delay;
      return delay * random.between(WAVES.jitter.min, WAVES.jitter.max);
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
      if (boss.state === 'dying' && random.chance(dt * BOSS_DEATH.explosionsPerSecond)) {
        const x = random.around(boss.x, boss.halfWidth);
        const y = random.around(boss.y, boss.halfHeight);
        this.effects.explode(x, y, BOSS_DEATH.colors, 14, 60);
        if (random.chance(BOSS_DEATH.soundChance)) this.sound.play('enemyHit');
      }
    }

    damageBoss(player, damage) {
      const boss = this.boss;
      if (!boss || !boss.fighting) return;
      this.addScore(player, POINTS.bossHit * damage);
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
      const bonus = POINTS.bossDefeat * boss.number;
      this.addScore(player, bonus);
      this.effects.popup(boss.x, boss.y + 20, String(bonus), TEXT_COLORS.gold, 0.6);
      this.effects.popup(boss.x, boss.y + 34, 'BOSS DOWN!', TEXT_COLORS.green, 0.6);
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
      return this.layout.width * COOP_START_X[player.index];
    }

    updatePlayer(p, dt, drag) {
      const canAct = p.alive && this.mode !== MODE.CLEAR;
      if (canAct) {
        const controls = this.input.playerControls(p.index);
        p.steer(this.steering(p, controls, drag, dt), this.layout);
        const canShoot = this.swarmSettled && (this.mode === MODE.PLAY || this.mode === MODE.READY);
        if (this.trigger.update(p, controls.fire, dt, canShoot)) {
          this.sound.play(p.fireVolley() ? 'laser' : 'shot');
        }
      } else {
        this.trigger.clear(p);
      }
      p.moveShots(dt, this.tuning.shotSpeed * SS.PowerUps.shotSpeedFactor(p), this.layout);
      p.tick(dt);
      if (!p.alive && p.lives > 0) this.updateRespawn(p, dt);
    }

    /** Horizontal movement this frame: keys or pad, plus finger drag and tilt for player 1. */
    steering(p, controls, drag, dt) {
      const speed = this.tuning.shipSpeed;
      let dx = ((controls.right ? 1 : 0) - (controls.left ? 1 : 0)) * speed * dt;
      if (p.index === 0) {
        dx += drag;
        if (this.settings.get('tilt')) dx += this.tilt.steering() * speed * this.settings.get('tiltSensitivity') * dt;
      }
      return dx;
    }

    collectPowerUp(p, type) {
      SS.PowerUps.apply(p, type);
      const info = SS.POWER_UP_TYPES[type];
      this.effects.popup(p.x, p.y - 18, info.label, info.color);
      this.sound.play('powerUp');
      if (type === 'slow') this.slowTime = SS.BALANCE.powerUps.slowTime;
      if (type === 'bomb') this.detonate(p);
    }

    /** BOMB: every diving enemy explodes (at least four enemies) and enemy shots vanish. */
    detonate(p) {
      this.effects.startFlash();
      this.sound.play('bomb');
      this.enemyShots = [];
      const enemies = this.swarm.enemies;
      const targets = enemies.filter((e) => e.state === 'dive');
      const others = enemies.filter((e) => e.state !== 'dive').sort(() => random.next() - 0.5);
      while (targets.length < SS.BALANCE.powerUps.bombMinTargets && others.length) targets.push(others.pop());
      targets.forEach((e) => this.destroyEnemy(e, p, true));
      if (this.boss) this.damageBoss(p, Math.ceil(this.boss.maxHp * BOSS.bombDamage));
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
        this.effects.popup(player.x, this.layout.height / 2, 'EXTRA LIFE!', TEXT_COLORS.green);
      }
      if (player.score > this.highScore) this.highScore = player.score;
    }

    killPlayer(p) {
      if (!p.alive) return;
      if (p.shield) {
        // the shield takes the hit instead of the ship
        p.shield = false;
        p.invulnerable = SS.BALANCE.lives.shieldInvulnerable;
        this.sound.play('shieldHit');
        this.effects.explode(p.x, p.y, SHIELD_COLORS, 20, 60);
        return;
      }
      p.alive = false;
      SS.PowerUps.downgrade(p);
      this.difficulty.onShipLost();
      p.lives--;
      p.respawnTimer = this.tuning.respawnDelay;
      this.sound.play('playerHit');
      this.effects.explode(p.x, p.y, p.debrisColors, 40, 80);
      if (p.lives <= 0 && this.twoPlayer) {
        this.effects.popup(p.x, this.layout.height / 2 - 20, p.label + ' OUT', TEXT_COLORS.red);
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
          const hit = enemies.find(
            (e) => Math.abs(shot.x - e.x) <= SS.ENEMY_TYPES[e.type].halfWidth && Math.abs(shot.y - e.y) <= SHOT_HEIGHT
          );
          if (hit) {
            this.destroyEnemy(hit, p);
            if (!shot.laser) p.shots.splice(s, 1); // LASER shots keep going
          } else if (this.boss && this.boss.fighting && this.boss.contains(shot.x, shot.y)) {
            this.damageBoss(p, shot.laser ? BOSS.laserDamage : 1);
            p.shots.splice(s, 1);
          }
        }
      });
      if (this.mode !== MODE.PLAY) return;
      // enemy shots and divers → ships
      this.players.forEach((p) => {
        if (!p.alive || p.invulnerable > 0) return;
        const shotIndex = this.enemyShots.findIndex((s) => p.hitByShot(s));
        if (shotIndex >= 0) {
          this.enemyShots.splice(shotIndex, 1);
          this.killPlayer(p);
          return;
        }
        const rammer = enemies.find((e) => e.state === 'dive' && p.touches(e));
        if (rammer) {
          this.destroyEnemy(rammer, p);
          this.killPlayer(p);
        }
      });
    }

    destroyEnemy(enemy, player, quiet) {
      const queen = enemy.type === 'queen';
      const result = this.swarm.destroy(enemy);
      this.sound.play(queen ? 'queenHit' : 'enemyHit');
      this.effects.explode(enemy.x, enemy.y, SS.ENEMY_TYPES[enemy.type].debris, queen ? 26 : 16, queen ? 70 : 55);
      if (result.bonus) this.effects.popup(enemy.x, enemy.y, String(result.points), player.shotColor);
      this.addScore(player, result.points);
      this.powerUps.maybeDrop(enemy, player, this.players.length);
      if (this.haptics && !quiet) this.haptics.pulse(player.index, queen ? 'big' : 'hit');
    }

    /* ---------- toggles ---------- */

    toggleVibration() {
      const on = this.settings.get('vibration') === false;
      this.settings.set('vibration', on);
      const label = on ? 'VIBRATION ON' : 'VIBRATION OFF';
      this.effects.popup(this.layout.width / 2, this.layout.height / 2 + 30, label, TEXT_COLORS.violet);
    }

    toggleSound() {
      this.sound.muted = !this.sound.muted;
      this.settings.set('audio', !this.sound.muted);
    }
  }

  function loadHighScore() {
    const saved = storage.get(STORAGE_KEYS.highScore, 0);
    // read back from the browser: only a whole, non-negative score counts
    return Number.isSafeInteger(saved) && saved >= 0 ? saved : 0;
  }

  function saveHighScore(value) {
    storage.set(STORAGE_KEYS.highScore, value);
  }

  SS.MODE = MODE;
  SS.Game = Game;
})(window.StellarSwarm);
