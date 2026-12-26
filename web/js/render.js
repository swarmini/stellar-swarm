// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — draws the game state onto the canvas.
 *
 * The canvas backing store is layout × scale pixels (1920×1080 on desktop);
 * everything is drawn in logical playfield coordinates.
 */
(function (SS) {
  'use strict';

  const { padScore } = SS.util;
  const MODE = SS.MODE;

  const FONT = '"Press Start 2P", Menlo, monospace';
  const COLORS = {
    background: '#03010c',
    label: '#ff3b5c',
    text: '#ffffff',
    muted: '#9d94c8',
    dim: '#6f6799',
    gold: '#ffd23f',
    ember: '#ff7a3b',
    shadow: '#8a3b14',
    cyan: '#39d5ff',
    green: '#7dff8a',
    enemyShot: '#ff5bd6',
    white: '#ffffff',
    capsuleInk: '#17102f',
    laser: '#ff5bd6',
    flame: '#ffa630',
  };

  const SCORE_TABLE = [
    ['queen', 'QUEEN    40  100+'],
    ['wasp', 'WASP     25   60'],
    ['blueFirefly', 'FIREFLY  15   35'],
    ['firefly', 'FIREFLY  10   25'],
  ];

  class Renderer {
    /**
     * @param {HTMLCanvasElement} canvas
     * @param {object} layout
     * @param {object} sprites from SS.sprites.buildSprites()
     * @param {{touch: boolean}} platform
     */
    constructor(canvas, layout, sprites, platform) {
      this.ctx = canvas.getContext('2d');
      this.layout = layout;
      this.sprites = sprites;
      this.platform = platform;
    }

    draw(game) {
      const ctx = this.ctx;
      const L = this.layout;
      ctx.setTransform(L.scale, 0, 0, L.scale, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = COLORS.background;
      ctx.fillRect(0, 0, L.width, L.height);
      this.drawStars(game);
      ctx.font = '8px ' + FONT;
      ctx.textBaseline = 'top';

      if (game.mode === MODE.TITLE) {
        this.drawTitle(game);
        return;
      }
      this.drawEnemies(game);
      if (game.boss) this.drawBoss(game);
      this.drawEnemyShots(game);
      this.drawPlayers(game);
      this.drawCapsules(game);
      this.drawEffects(game);
      this.drawHud(game);
      this.drawOverlays(game);
    }

    /* ---------- primitives ---------- */

    text(value, x, y, color, align) {
      this.ctx.fillStyle = color || COLORS.text;
      this.ctx.textAlign = align || 'left';
      this.ctx.fillText(value, x, y);
    }

    sprite(image, x, y, rotation) {
      const ctx = this.ctx;
      if (rotation) {
        ctx.save();
        ctx.translate(Math.round(x), Math.round(y));
        ctx.rotate(rotation);
        ctx.drawImage(image, -image.width / 2, -image.height / 2);
        ctx.restore();
      } else {
        ctx.drawImage(image, Math.round(x - image.width / 2), Math.round(y - image.height / 2));
      }
    }

    blink(rate) {
      return Math.floor(this.time * rate) % 2 === 1;
    }

    /* ---------- scene ---------- */

    drawStars(game) {
      this.time = game.time;
      game.stars.forEach((star) => {
        if (Math.sin(game.time * 3 + star.twinkle) > -0.3) {
          this.ctx.fillStyle = star.color;
          this.ctx.fillRect(star.x | 0, star.y | 0, 1, 1);
        }
      });
    }

    drawBoss(game) {
      const boss = game.boss;
      if (boss.state === 'done') return;
      if (boss.state === 'dying' && this.blink(16)) return;
      const frame = Math.floor(game.time * 3) % 2;
      const image = boss.hitFlash > 0 ? this.sprites.bossFlash[frame] : this.sprites.bosses[boss.design][frame];
      const w = image.width * boss.scale;
      const h = image.height * boss.scale;
      this.ctx.drawImage(image, Math.round(boss.x - w / 2), Math.round(boss.y - h / 2), w, h);
    }

    /** Boss name and health bar under the score line. */
    drawBossBar(game) {
      const boss = game.boss;
      if (!boss || boss.state === 'done' || boss.state === 'enter') return;
      const L = this.layout;
      const width = Math.round(L.width * 0.6);
      const x = Math.round((L.width - width) / 2);
      const y = 26;
      this.ctx.fillStyle = 'rgba(255,255,255,0.15)';
      this.ctx.fillRect(x, y, width, 3);
      this.ctx.fillStyle = boss.enraged ? (this.blink(6) ? COLORS.label : COLORS.ember) : COLORS.green;
      this.ctx.fillRect(x, y, Math.round((width * boss.hp) / boss.maxHp), 3);
    }

    drawEnemies(game) {
      const formationFrame = Math.floor(game.time * 2.5) % 2;
      const flightFrame = Math.floor(game.time * 8) % 2;
      game.swarm.enemies.forEach((e) => {
        const parked = e.state === 'formation';
        const image = this.sprites.enemies[e.type][parked ? formationFrame : flightFrame];
        const rotation = parked ? 0 : e.angle - Math.PI / 2;
        this.sprite(image, e.x, e.y, Math.abs(rotation) < 0.05 ? 0 : rotation);
      });
    }

    drawEnemyShots(game) {
      const ctx = this.ctx;
      game.enemyShots.forEach((s) => {
        const x = Math.round(s.x);
        const y = Math.round(s.y) - 2;
        ctx.fillStyle = COLORS.text;
        ctx.fillRect(x - 1, y, 1, 4);
        ctx.fillStyle = COLORS.enemyShot;
        ctx.fillRect(x, y, 1, 4);
      });
    }

    drawPlayers(game) {
      const ctx = this.ctx;
      const armed = game.mode === MODE.PLAY || game.mode === MODE.READY;
      game.players.forEach((p) => {
        const flashing = p.invulnerable > 0 && this.blink(12);
        if (p.alive && !flashing) {
          this.sprite(this.sprites.ships[p.index], p.x, p.y);
          if (p.shield) this.drawShield(p.x, p.y, game.time);
          if (this.blink(20)) {
            ctx.fillStyle = COLORS.flame;
            ctx.fillRect(Math.round(p.x) - 1, p.y + 6, 1, 2);
          }
          if (!p.shots.length && armed) {
            ctx.fillStyle = p.shotColor;
            ctx.fillRect(Math.round(p.x), p.y - 9, 1, 3);
          }
        }
        p.shots.forEach((shot) => {
          if (shot.laser) {
            ctx.fillStyle = COLORS.laser;
            ctx.fillRect(Math.round(shot.x), Math.round(shot.y) - 3, 1, 9);
          } else {
            ctx.fillStyle = p.shotColor;
            ctx.fillRect(Math.round(shot.x), Math.round(shot.y), 1, 5);
          }
        });
      });
    }

    /** Power-up capsule: a coloured disc with its letter. */
    drawCapsule(type, x, y, radius = 6) {
      const info = SS.POWER_UP_TYPES[type];
      const ctx = this.ctx;
      ctx.fillStyle = info.color;
      ctx.beginPath();
      ctx.arc(Math.round(x), Math.round(y), radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = type === 'life' ? COLORS.label : COLORS.white;
      if (type !== 'life') ctx.fillRect(Math.round(x) - 3, Math.round(y) - 4, 2, 1);
      ctx.save();
      ctx.font = (radius >= 6 ? 6 : 5) + 'px ' + FONT;
      ctx.textBaseline = 'middle';
      this.text(info.letter, Math.round(x) + 0.5, Math.round(y) + 0.5, type === 'life' ? COLORS.label : COLORS.capsuleInk, 'center');
      ctx.restore();
    }

    drawCapsules(game) {
      game.powerUps.capsules.forEach((c) => {
        // blink for the last moments before it leaves the screen
        if (c.y < this.layout.height - 20 || !this.blink(10)) this.drawCapsule(c.type, c.x, c.y);
      });
    }

    drawShield(x, y, time) {
      const ctx = this.ctx;
      ctx.strokeStyle = COLORS.cyan;
      ctx.globalAlpha = 0.55 + Math.sin(time * 8) * 0.25;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(Math.round(x) + 0.5, Math.round(y) + 0.5, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    drawEffects(game) {
      const ctx = this.ctx;
      game.particles.forEach((p) => {
        ctx.globalAlpha = Math.max(0, 1 - p.age / p.life);
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x | 0, p.y | 0, 1, 1);
      });
      ctx.globalAlpha = 1;
      game.popups.forEach((p) => {
        if (p.age < 1.2) this.text(p.text, p.x, p.y - 4, p.color, 'center');
      });
    }

    drawHud(game) {
      const L = this.layout;
      const [p1, p2] = game.players;
      this.text('1UP', 10, 4, COLORS.label);
      this.text(padScore(p1 ? p1.score : 0), 10, 14);
      this.text('HIGH SCORE', L.width / 2, 4, COLORS.label, 'center');
      this.text(padScore(game.highScore), L.width / 2, 14, COLORS.text, 'center');

      this.drawPowerUpStatus(game);
      this.drawBossBar(game);
      const reserveShown = (p) => Math.min(p.reserve, 5);
      if (p1) for (let i = 0; i < reserveShown(p1); i++) this.ctx.drawImage(this.sprites.ships[0], 6 + i * 17, L.height - 14);
      if (p2) {
        this.text('2UP', L.width - 10, 4, COLORS.green, 'right');
        this.text(padScore(p2.score), L.width - 10, 14, COLORS.text, 'right');
        for (let i = 0; i < reserveShown(p2); i++) this.ctx.drawImage(this.sprites.ships[1], L.width - 21 - i * 17, L.height - 14);
      }

      // stage number: bottom right in solo, centred in co-op (player 2 reserve is on the right)
      const stageLabel = 'STAGE ' + game.stage;
      if (p2) this.text(stageLabel, L.width / 2, L.height - 11, COLORS.cyan, 'center');
      else this.text(stageLabel, L.width - 6, L.height - 11, COLORS.cyan, 'right');

      if (game.sound.muted) {
        if (p2) this.text('SOUND OFF', L.width / 2, 24, COLORS.muted, 'center');
        else this.text('SOUND OFF', L.width - 6, 4, COLORS.muted, 'right');
      }
    }

    /** Active power-ups of each player, just above their reserve ships. */
    drawPowerUpStatus(game) {
      const L = this.layout;
      const y = L.height - 24;
      game.players.forEach((p) => {
        if (!p.alive) return;
        const items = [];
        if (p.rapid) items.push(['rapid', p.rapid]);
        if (p.twin) items.push(['twin', p.twin]);
        if (p.shield) items.push(['shield', 0]);
        if (p.laserTime > 0 && (p.laserTime > 2 || this.blink(8))) items.push(['laser', 0]);
        if (game.slowTime > 0 && (game.slowTime > 2 || this.blink(8))) items.push(['slow', 0]);
        let x = p.index ? L.width - 11 : 11;
        const step = p.index ? -1 : 1;
        items.forEach(([type, level]) => {
          this.drawCapsule(type, x, y, 5);
          if (level) {
            this.ctx.save();
            this.ctx.font = '6px ' + FONT;
            this.text(String(level), x + step * 7, y - 3, SS.POWER_UP_TYPES[type].color, p.index ? 'right' : 'left');
            this.ctx.restore();
          }
          x += step * (level ? 21 : 13);
        });
      });
    }

    drawOverlays(game) {
      const L = this.layout;
      if (game.slowTime > 0) {
        this.ctx.fillStyle = 'rgba(120,100,255,0.08)';
        this.ctx.fillRect(0, 0, L.width, L.height);
      }
      if (game.flash > 0) {
        this.ctx.fillStyle = 'rgba(255,255,255,' + (game.flash / 0.35) * 0.6 + ')';
        this.ctx.fillRect(0, 0, L.width, L.height);
      }
      const cx = L.width / 2;
      const cy = L.height / 2;
      if (game.boss && game.mode === MODE.READY && game.banner) {
        // boss stage intro: WARNING + boss name above the stage banner
        if (this.blink(3)) this.text('WARNING!', cx, cy - 16, COLORS.label, 'center');
        this.text(game.boss.name, cx, cy, COLORS.gold, 'center');
      }
      if (game.banner && (game.mode === MODE.READY || game.mode === MODE.CLEAR)) {
        this.text(game.banner, cx, cy + 20, game.mode === MODE.CLEAR ? COLORS.green : COLORS.cyan, 'center');
      }
      if (game.mode === MODE.OVER) {
        this.text('GAME OVER', cx, cy, COLORS.label, 'center');
        if (game.modeTime > 2 && this.blink(2)) this.text(this.platform.touch ? 'TAP TO CONTINUE' : 'PRESS ENTER', cx, cy + 16, COLORS.text, 'center');
      }
      if (game.paused) {
        this.ctx.fillStyle = 'rgba(0,0,0,0.6)';
        this.ctx.fillRect(0, cy - 14, L.width, 36);
        this.text('PAUSED', cx, cy - 6, COLORS.gold, 'center');
        this.text(this.platform.touch ? 'TAP TO RESUME' : 'P / START TO RESUME', cx, cy + 8, COLORS.muted, 'center');
      }
    }

    drawTitle(game) {
      const L = this.layout;
      const cx = L.width / 2;
      const k = L.height / 288; // title layout is designed for a 288-high playfield
      const left = cx - 72;
      const frame = Math.floor(game.time * 2.5) % 2;

      this.text('HIGH SCORE ' + padScore(game.highScore), cx, 6 * k, COLORS.label, 'center');

      this.ctx.save();
      this.ctx.font = '16px ' + FONT;
      const y = 36 * k + Math.sin(game.time * 2) * 2;
      this.text('STELLAR', cx + 1, y + 1, COLORS.shadow, 'center');
      this.text('STELLAR', cx, y, COLORS.gold, 'center');
      this.text('SWARM', cx + 1, y + 21, COLORS.shadow, 'center');
      this.text('SWARM', cx, y + 20, COLORS.ember, 'center');
      this.ctx.restore();

      this.text('SCORE TABLE', cx, 88 * k, COLORS.cyan, 'center');
      SCORE_TABLE.forEach(([type, line], i) => {
        this.sprite(this.sprites.enemies[type][frame], left, (108 + i * 17) * k);
        this.text(line, left + 16, (104 + i * 17) * k, '#e8e4ff');
      });
      // power-up legend: one capsule of each type
      this.text(L.width < 300 ? 'CATCH POWER-UPS' : 'ESCORTS FIRST: QUEEN x2 x3   CATCH POWER-UPS', cx, 172 * k, L.width < 300 ? COLORS.muted : COLORS.gold, 'center');
      const types = Object.keys(SS.POWER_UP_TYPES);
      types.forEach((type, i) => this.drawCapsule(type, cx + (i - (types.length - 1) / 2) * 20, 190 * k));

      if (game.tuning.twoPlayerAllowed) {
        ['1 PLAYER', '2 PLAYERS'].forEach((label, i) => {
          const rowY = (208 + i * 16) * k;
          const selected = game.menuIndex === i;
          this.text(label, cx + 6, rowY, selected ? COLORS.text : COLORS.dim, 'center');
          if (selected) this.sprite(this.sprites.ships[i], cx - 46, rowY + 3);
        });
      } else {
        this.sprite(this.sprites.ships[0], cx, 212 * k);
        if (this.platform.touch) {
          this.text(game.settings.get('tilt') ? 'TILT OR DRAG TO MOVE' : 'DRAG TO MOVE', cx, 226 * k, COLORS.cyan, 'center');
          this.text(game.tuning.autoFire ? 'AUTO-FIRE IS ON' : 'TAP TO FIRE', cx, 236 * k, COLORS.cyan, 'center');
        }
      }

      if (this.blink(2)) this.text(this.platform.touch ? 'TAP TO START' : 'PRESS ENTER OR START', cx, 246 * k, COLORS.text, 'center');
      this.text(L.width < 300 ? 'EXTRA LIFE 5000 PTS' : 'EXTRA LIFE AT 5000 POINTS', cx, 264 * k, COLORS.green, 'center');
    }
  }

  SS.Renderer = Renderer;
})(window.StellarSwarm = window.StellarSwarm || {});
