// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — adaptive difficulty (phone mode).
 *
 * Enemy aggression (dive speed, shots, attack rate) follows a "threat level"
 * instead of the raw stage number. With adaptation on, the threat is the
 * stage scaled by a skill factor that rises when stages are cleared cleanly
 * and quickly, and drops whenever a ship is lost.
 */
(function (SS) {
  'use strict';

  const { clamp } = SS.util;

  const RULES = {
    start: 1,
    min: 0.6,
    max: 2.2,
    cleanClearBonus: 0.12, // stage cleared without losing a ship
    fastClearBonus: 0.06, // ... and in under fastClearTime seconds
    fastClearTime: 35,
    roughStagePenalty: 0.05, // stage that cost two or more ships
    deathPenalty: 0.12, // applied immediately, so help arrives mid-stage
    minThreat: 0.8,
  };

  class Difficulty {
    /** @param {boolean} adaptive false = classic: threat equals the stage number */
    constructor(adaptive) {
      this.adaptive = adaptive;
      this.reset();
    }

    reset() {
      this.skill = RULES.start;
      this.startStage();
    }

    startStage() {
      this.deathsThisStage = 0;
      this.stageTime = 0;
    }

    tick(dt) {
      this.stageTime += dt;
    }

    onShipLost() {
      this.deathsThisStage++;
      this.adjust(-RULES.deathPenalty);
    }

    onStageCleared() {
      if (this.deathsThisStage === 0) {
        this.adjust(RULES.cleanClearBonus + (this.stageTime < RULES.fastClearTime ? RULES.fastClearBonus : 0));
      } else if (this.deathsThisStage >= 2) {
        this.adjust(-RULES.roughStagePenalty);
      }
    }

    adjust(amount) {
      if (this.adaptive) this.skill = clamp(this.skill + amount, RULES.min, RULES.max);
    }

    /** Threat level used by the swarm in place of the stage number. */
    threat(stage) {
      return this.adaptive ? Math.max(RULES.minThreat, stage * this.skill) : stage;
    }
  }

  SS.Difficulty = Difficulty;
})(window.StellarSwarm = window.StellarSwarm || {});
