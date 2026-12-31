// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — visual effects that do not affect the rules: the star
 * field, explosion particles, floating texts and the BOMB screen flash.
 */
window.StellarSwarm = window.StellarSwarm || {};

(function (SS) {
  'use strict';

  const { random } = SS.util;

  const STAR_COLORS = ['#ffffff', '#7dff8a', '#39d5ff', '#ff5bd6', '#ffd23f'];
  const STAR_SPEED = { min: 10, max: 40, titleFactor: 0.6 };
  const PARTICLE = { drag: 0.98, minSpeed: 0.3, minLife: 0.4, extraLife: 0.5 };
  const POPUP = { life: 1.3, visible: 1.2, rise: 10 }; // hidden for the last moment before removal
  const FLASH_TIME = 0.35;

  class Effects {
    constructor(layout) {
      this.layout = layout;
      this.particles = [];
      this.popups = [];
      this.flash = 0;
      this.stars = [];
      const count = layout.width > 300 ? 150 : 70;
      for (let i = 0; i < count; i++) {
        this.stars.push({
          x: random.between(0, layout.width),
          y: random.between(0, layout.height),
          speed: random.between(STAR_SPEED.min, STAR_SPEED.max),
          color: STAR_COLORS[i % STAR_COLORS.length],
          twinkle: random.between(0, 6),
        });
      }
    }

    /** A burst of particles, cycling through the given colours. */
    explode(x, y, colors, count, speed) {
      for (let i = 0; i < count; i++) {
        const angle = random.between(0, Math.PI * 2);
        const velocity = (PARTICLE.minSpeed + random.next()) * speed;
        this.particles.push({
          x,
          y,
          vx: Math.cos(angle) * velocity,
          vy: Math.sin(angle) * velocity,
          age: 0,
          life: PARTICLE.minLife + random.between(0, PARTICLE.extraLife),
          color: colors[i % colors.length],
        });
      }
    }

    /** Floating text that rises and fades; `linger` keeps it on screen that much longer. */
    popup(x, y, text, color, linger = 0) {
      this.popups.push({ x, y, text, color, age: -linger });
    }

    startFlash() {
      this.flash = FLASH_TIME;
    }

    /** 1 right after a BOMB, fading to 0. */
    get flashStrength() {
      return Math.max(0, this.flash / FLASH_TIME);
    }

    /** @param {boolean} slowStars the title screen drifts slower */
    update(dt, slowStars) {
      if (this.flash > 0) this.flash -= dt;
      const starSpeed = slowStars ? STAR_SPEED.titleFactor : 1;
      this.stars.forEach((star) => {
        star.y += star.speed * dt * starSpeed;
        if (star.y > this.layout.height) {
          star.y = 0;
          star.x = random.between(0, this.layout.width);
        }
      });
      this.particles = this.particles.filter((p) => {
        p.age += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= PARTICLE.drag;
        p.vy *= PARTICLE.drag;
        return p.age < p.life;
      });
      this.popups = this.popups.filter((p) => {
        p.age += dt;
        p.y -= POPUP.rise * dt;
        return p.age < POPUP.life;
      });
    }

    /** The phone playfield got shorter: keep every star on screen. */
    onResize() {
      this.stars.forEach((star) => (star.y = Math.min(star.y, this.layout.height - 1)));
    }
  }

  Effects.POPUP = POPUP;
  SS.Effects = Effects;
})(window.StellarSwarm);
