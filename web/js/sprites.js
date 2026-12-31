// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — pixel art.
 *
 * Sprites are written as rows of characters; each character is a palette
 * colour and '.' is transparent. They are rasterized once into small canvases
 * and scaled up by the renderer.
 */
window.StellarSwarm = window.StellarSwarm || {};

(function (SS) {
  'use strict';

  const PALETTE = {
    w: '#e8f4ff', // ice white
    c: '#39d5ff', // cyan
    r: '#ff3b5c', // red
    b: '#3a6bff', // blue
    o: '#ffa630', // orange
    y: '#ffd23f', // gold
    g: '#7dff8a', // green
    p: '#8a5bff', // purple
    m: '#ff5bd6', // magenta
    k: '#160c2c', // near black
    t: '#2fe0c0', // teal
    e: '#ffffff', // white
    s: '#ff7a3b', // ember
  };

  const ART = {
    ship: [
      '.......w.......',
      '.......w.......',
      '......wcw......',
      '......wcw......',
      '.....wwcww.....',
      '..r..wcccw..r..',
      '..r.wwcccww.r..',
      '..wwwwcccwwww..',
      '.wwwwwwcwwwwww.',
      'wwwbbwwwwwbbwww',
      'ww..bb.w.bb..ww',
      'w......o......w',
    ],
    // two animation frames per enemy (wings up / wings down)
    firefly: [
      ['.c.......c.', '..c.....c..', '..ttttttt..', 'ttktttttktt', 'b.ttttttt.b', 'bb.ttttt.bb', 'b...t.t...b', '...t...t...'],
      ['.c.......c.', '..c.....c..', '..ttttttt..', 'ttktttttktt', '..ttttttt..', '.bbtttttbb.', 'bb..t.t..bb', 'b...t.t...b'],
    ],
    wasp: [
      ['....m.m....', '...mmmmm...', '..mmkmkmm..', 'p..mmmmm..p', 'pp.mmmmm.pp', 'ppppmmmpppp', 'p.p.mmm.p.p', '....m.m....'],
      ['....m.m....', '...mmmmm...', '..mmkmkmm..', '...mmmmm...', '.ppmmmmmpp.', 'pppppmppppp', 'p..p.m.p..p', '...m...m...'],
    ],
    queen: [
      ['..y...y...y..', '..yy.yyy.yy..', '...yyyyyyy...', '..yyrryrryy..', '.ssyyyyyyyss.', 'sssyyeyeyysss', 'ss.ssyyyss.ss', 's...s.y.s...s'],
      ['..y...y...y..', '..yy.yyy.yy..', '...yyyyyyy...', '..yyrryrryy..', '...syyyyys...', '..ssyeyeyss..', '.sss.yyy.sss.', 'ss...y.y...ss'],
    ],
  };

  /**
   * The boss is symmetric: each row is its left half up to and including the
   * centre column, mirrored at rasterize time. Two frames (claws open/closed).
   */
  const BOSS_HALF = [
    [
      '....p...........',
      '.....p......mmmm',
      '......p..mmmmmmm',
      '.......mmmmkkmmm',
      '......mmmmkyykmm',
      '.....mmmmmkyykmm',
      '..pp.mmmmmmkkmmc',
      '.pppppmmmmmmmmcc',
      'pppkpppmmmmmmccc',
      'ppkkppppmmmmcccw',
      'pp.kpppppmmmccww',
      'p..k.ppppppmmccc',
      'p...k.ppppppmmmc',
      '....k..pp.pppmmm',
      '...k...p...pp.mm',
      '..k...p....p...m',
      '......p...p.....',
    ],
    [
      '....p...........',
      '....p.......mmmm',
      '.....p...mmmmmmm',
      '......pmmmmkkmmm',
      '......mmmmkyykmm',
      '.....mmmmmkyykmm',
      '.....mmmmmmkkmmc',
      '..ppppmmmmmmmmcc',
      '.ppkpppmmmmmmccc',
      'pppkppppmmmmcccw',
      'pp.kpppppmmmccww',
      'pp.k.ppppppmmccc',
      'p..k..ppppppmmmc',
      'p...k..pp.pppmmm',
      '....k..p...pp.mm',
      '...k....p..p...m',
      '...k.....pp.....',
    ],
  ];
  const mirror = (rows) => rows.map((half) => half + half.slice(0, -1).split('').reverse().join(''));
  ART.boss = BOSS_HALF.map(mirror);

  /** Colour swaps applied to the art above. */
  const SWAPS = {
    firstShip: { r: 'm', b: 'p' },
    secondShip: { w: 'g', c: 'y', b: 't', r: 'o' },
    queen: { s: 'p', r: 'c' },
    blueFirefly: { t: 'b', b: 'g', c: 'g' },
  };

  /** Maps every colour to white. */
  const WHITE = Object.keys(PALETTE).reduce((swap, key) => Object.assign(swap, { [key]: 'e' }), {});

  function rasterize(rows, swap) {
    const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = rows.length;
    const ctx = canvas.getContext('2d');
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const key = (swap && swap[row[x]]) || row[x];
        if (PALETTE[key]) {
          ctx.fillStyle = PALETTE[key];
          ctx.fillRect(x, y, 1, 1);
        }
      }
    });
    return canvas;
  }

  /** @returns sprite canvases keyed the same way as enemy types */
  function buildSprites() {
    return {
      ships: [rasterize(ART.ship, SWAPS.firstShip), rasterize(ART.ship, SWAPS.secondShip)],
      enemies: {
        queen: ART.queen.map((frame) => rasterize(frame, SWAPS.queen)),
        wasp: ART.wasp.map((frame) => rasterize(frame)),
        firefly: ART.firefly.map((frame) => rasterize(frame)),
        blueFirefly: ART.firefly.map((frame) => rasterize(frame, SWAPS.blueFirefly)),
      },
      // one colour scheme per boss design, plus a white silhouette for hit flashes
      bosses: (SS.Boss ? SS.Boss.DESIGNS : [{ swap: null }]).map((design) =>
        ART.boss.map((frame) => rasterize(frame, design.swap))
      ),
      bossFlash: ART.boss.map((frame) => rasterize(frame, WHITE)),
    };
  }

  SS.sprites = { PALETTE, buildSprites };
})(window.StellarSwarm);
