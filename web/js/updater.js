// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — keeps the hosted page up to date.
 *
 * Browsers keep a page open in a tab (or as a Home Screen app) for days and
 * may serve cached files, so players can be stuck on an old version. The
 * GitHub Pages workflow stamps each deployment with its build id, both in
 * <meta name="build"> and in build.txt. Whenever the page comes back to the
 * foreground, build.txt is fetched bypassing the cache; if it names a newer
 * build, the page reloads, unless a game is in progress (then it waits
 * for the title screen).
 *
 * Copies opened from a file, the Mac app, the Fire TV app or an embedded
 * preview have no build stamp, so nothing happens there.
 */
window.StellarSwarm = window.StellarSwarm || {};

(function (SS) {
  'use strict';

  const CHECK_EVERY_MS = 10 * 60 * 1000;

  class Updater {
    /** @param {() => boolean} isBusy true while a game is in progress */
    constructor(isBusy) {
      const meta = document.querySelector('meta[name="build"]');
      this.build = meta ? meta.content : '';
      this.isBusy = isBusy;
      this.pending = false;
      this.lastCheck = 0;
      if (!this.build || !/^https?:$/.test(location.protocol)) return;
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) this.check();
      });
      window.addEventListener('pageshow', () => this.check());
      this.check();
    }

    check() {
      const now = Date.now();
      if (now - this.lastCheck < 2000) return; // pageshow and visibilitychange often fire together
      this.lastCheck = now;
      fetch('build.txt?t=' + now, { cache: 'no-store' })
        .then((response) => (response.ok ? response.text() : ''))
        .then((text) => {
          const latest = text.trim();
          if (latest && latest !== this.build) {
            this.pending = true;
            this.reloadWhenIdle();
          }
        })
        .catch(() => {});
    }

    /** Called every frame by main.js; also re-checks now and then on long sessions. */
    tick() {
      if (this.pending) this.reloadWhenIdle();
      else if (this.build && Date.now() - this.lastCheck > CHECK_EVERY_MS) this.check();
    }

    reloadWhenIdle() {
      if (!this.isBusy()) location.reload();
    }
  }

  SS.Updater = Updater;
})(window.StellarSwarm);
