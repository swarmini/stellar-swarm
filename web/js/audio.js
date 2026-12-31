// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — synthesized sound effects (Web Audio, no audio files).
 */
window.StellarSwarm = window.StellarSwarm || {};

(function (SS) {
  'use strict';

  class Sound {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.noiseBuffer = null;
    }

    /** Browsers only start audio after a user gesture: call this on every input. */
    unlock() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        try {
          this.ctx = new AudioCtx();
        } catch (err) {
          return;
        }
      }
      if (this.ctx.state === 'suspended') {
        try {
          this.ctx.resume();
        } catch (err) {
          /* ignored: will retry on the next gesture */
        }
      }
    }

    /** @param {keyof EFFECTS} name */
    play(name) {
      const effect = EFFECTS[name];
      if (effect && this.ctx && !this.muted) effect(this);
    }

    tone(fromHz, toHz, duration, type, volume, delay) {
      const ctx = this.ctx;
      const start = ctx.currentTime + (delay || 0);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(fromHz, start);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, toHz), start + duration);
      gain.gain.setValueAtTime(volume, start);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    }

    noise(duration, volume, cutoffHz) {
      const ctx = this.ctx;
      if (!this.noiseBuffer) {
        this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = SS.util.random.around(0, 1);
      }
      const now = ctx.currentTime;
      const source = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      source.buffer = this.noiseBuffer;
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(cutoffHz, now);
      filter.frequency.exponentialRampToValueAtTime(100, now + duration);
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      source.start(now);
      source.stop(now + duration);
    }
  }

  const EFFECTS = {
    shot: (s) => s.tone(1400, 300, 0.12, 'square', 0.04),
    laser: (s) => s.tone(2200, 600, 0.14, 'sawtooth', 0.03),
    bomb: (s) => {
      s.noise(0.7, 0.3, 1800);
      s.tone(220, 40, 0.6, 'triangle', 0.14);
    },
    menu: (s) => s.tone(900, 700, 0.06, 'square', 0.03),
    enemyHit: (s) => {
      s.noise(0.25, 0.18, 4000);
      s.tone(500, 80, 0.2, 'triangle', 0.08);
    },
    queenHit: (s) => {
      s.noise(0.45, 0.25, 5000);
      s.tone(900, 60, 0.4, 'sawtooth', 0.06);
    },
    playerHit: (s) => {
      s.noise(1.2, 0.35, 2500);
      s.tone(300, 30, 1.1, 'sawtooth', 0.08);
    },
    powerUp: (s) => [523, 659, 784, 1047, 1319].forEach((f, i) => s.tone(f, f * 1.01, 0.08, 'square', 0.04, i * 0.05)),
    shieldHit: (s) => {
      s.tone(1200, 200, 0.35, 'triangle', 0.08);
      s.noise(0.2, 0.1, 6000);
    },
    dive: (s) => s.tone(1800, 500, 0.6, 'sine', 0.025),
    extraLife: (s) => [784, 988, 1175, 1568].forEach((f, i) => s.tone(f, f, 0.12, 'square', 0.04, i * 0.1)),
    gameStart: (s) =>
      [392, 523, 659, 523, 659, 784, 1047].forEach((f, i) => {
        s.tone(f, f * 0.99, 0.16, 'square', 0.04, i * 0.13);
        s.tone(f / 2, f / 2, 0.16, 'triangle', 0.05, i * 0.13);
      }),
    bossWarning: (s) => [0, 0.45, 0.9].forEach((t) => s.tone(440, 330, 0.3, 'square', 0.06, t)),
    bossHit: (s) => s.tone(300, 180, 0.06, 'square', 0.035),
    stageClear: (s) => [659, 784, 988, 1319].forEach((f, i) => s.tone(f, f, 0.14, 'triangle', 0.07, i * 0.09)),
  };

  SS.Sound = Sound;
})(window.StellarSwarm);
