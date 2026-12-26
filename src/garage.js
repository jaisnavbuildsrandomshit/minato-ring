// The six cars, drawn block by block. Lengths are in cells of S metres; z runs from the tail (0) to the nose.
import { Vox, mesh, KIND as K } from './vox.js';
export const S = .08;

/** Reads a line drawn as [z, value] points. */
const along = (pts, z) => { let a = pts[0]; for (const b of pts) { if (z <= b[0]) return b === a ? b[1] : a[1] + (b[1] - a[1]) * (z - a[0]) / (b[0] - a[0]); a = b; } return a[1]; };

function shell({ L, wide, deck, roof, cabin, lean = .5, low = 2, axles, wheel, cap = 'paint', pillars = [], open, dress }) {
  const NX = 40, C = NX / 2, v = new Vox(NX, 30, L + 6), ink = { paint: v.ink('#ffffff', K.paint), accent: v.ink('#ffffff', K.accent), trim: v.ink('#15161b', K.gloss), dark: v.ink('#0b0c10'), glass: v.ink('#0a0f18', K.glass), metal: v.ink('#9aa2ad', K.metal), head: v.ink('#dff2ff', K.head), tail: v.ink('#ff1420', K.tail), signal: v.ink('#ff8a1e', K.signal), glow: v.ink('#ffffff', K.glow), gold: v.ink('#d9a441', K.metal), seat: v.ink('#2a2d36') };
  const put = (x, y, z, c) => { v.set(C + x, y, z, c); v.set(C - 1 - x, y, z, c); };                                    // both sides at once
  const both = (x, y, z, w, h, l, c) => { for (let k = z; k < z + l; k++) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) put(i, j, k, c); };
  const R = wheel + 1.3, near = z => axles.some(a => Math.abs(z + .5 - a) < R + 1.2);
  for (let z = 0; z < L; z++) {
    const hw = Math.round(along(wide, z)), top = along(deck, z), rf = roof ? along(roof, z) : 0, cw = cabin ? along(cabin, z) : 0;
    for (let x = 0; x < hw; x++) {
      const edge = hw - 1 - x; let t = Math.round(top) - (edge < 1 ? 1 : 0);
      for (const a of axles) { const d = Math.abs(z + .5 - a); if (edge < 7 && d < R + 1.6) t = Math.max(t, Math.round(wheel + Math.sqrt(Math.max(0, (R + 1.6) ** 2 - d * d))) - (edge < 1 ? 1 : 0)); }    // wings over the wheels
      for (let y = low; y < t; y++) {
        if (y === low && (edge < 1 || z < 1 || z > L - 2)) continue; if (edge < 6 && axles.some(a => Math.hypot(z + .5 - a, y + .5 - wheel) < R)) continue;
        put(x, y, z, y < low + 2 ? ink.trim : ink.paint);
      }
      if (rf > top) for (let y = Math.round(top) - 1; y < Math.round(rf); y++) {
        const w = cw - Math.max(0, y - top) * lean; if (x >= Math.round(w)) continue; const lid = y >= Math.round(rf) - 1, flat = along(roof, z - 1) === rf && along(roof, z + 1) === rf, side = x >= Math.round(w) - 1;
        put(x, y, z, lid && flat ? (cap === 'glass' && !side ? ink.glass : ink[cap === 'glass' ? 'trim' : cap]) : side && pillars.some(p => Math.abs(z - p[0] - (y - top) * p[1]) < p[2]) ? ink.paint : ink.glass);
      }
    }
  }
  if (open) { const [z0, z1, hw, floor] = open; for (let z = z0; z < z1; z++) for (let x = 0; x < hw; x++) for (let y = floor; y < 29; y++) put(x, y, z, 0); both(0, floor - 1, z0, hw, 1, z1 - z0, ink.dark); }
  dress?.({ v, put, both, ink, C, L, deck: z => Math.round(along(deck, z)), roof: z => Math.round(along(roof, z)), wide: z => Math.round(along(wide, z)) });
  return v;
}
/** A driver, from the seat up. */
function pilot({ v, C }, x, y, z, suit, lid, visor) {
  const s = v.ink(suit), h = v.ink(lid, K.gloss), g = v.ink(visor, K.glass), k = v.ink('#ffffff', K.gloss);
  v.box(C + x - 3, y, z, 6, 4, 3, s); v.box(C + x - 4, y, z + 1, 1, 3, 4, s); v.box(C + x + 3, y, z + 1, 1, 3, 4, s); v.box(C + x - 3, y + 4, z - 1, 6, 6, 6, h); v.box(C + x - 2, y + 6, z + 4, 4, 2, 1, g); v.box(C + x - 1, y + 9, z - 1, 2, 1, 6, k); v.box(C + x - 1, y + 5, z - 1, 2, 5, 1, k);
}
function wheelOf(r, rim, spokes, width = 4) {
  const n = Math.ceil(r) * 2, v = new Vox(width, n, n), tyre = v.ink('#101114', K.rubber), metal = v.ink(rim, K.metal), dark = v.ink('#07080a'), hub = v.ink('#ffffff', K.accent);
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) { const a = y + .5 - n / 2, b = z + .5 - n / 2, d = Math.hypot(a, b); if (d > r) continue; const on = d > r - 2.1 || d < 1.6 || (Math.atan2(a, b) / Math.PI * spokes / 2 + 9) % 1 < .42;
    for (let x = 0; x < width; x++) { if (d > r - 1.35) v.set(x, y, z, tyre); else if (x < width - 1) v.set(x, y, z, dark); else if (on) v.set(x, y, z, d < 1.1 ? hub : metal); } }
  return mesh(v, S, [width / 2, n / 2, n / 2]);
}

const DESIGNS = {
  // low wedge with sharp lamps and side pods
  kestrel: { L: 57, wheel: 5, axles: [11, 45.5], rim: '#c8ced8', spokes: 5, wide: [[0, 13], [3, 14], [20, 14], [26, 13], [38, 13], [44, 14], [51, 14], [54, 12], [57, 9]], deck: [[0, 11], [6, 12], [18, 11.4], [30, 10], [42, 8.4], [52, 6], [57, 4.6]], roof: [[7, 11], [20, 15], [21, 16], [30, 16], [31, 15.4], [43, 8]], cabin: [[8, 7], [20, 10.6], [32, 10.6], [43, 8]], pillars: [[19.5, 0, 1.6]], cap: 'paint',
    dress({ both, put, ink, L, deck }) {
      both(0, 7, 0, 13, 2, 1, ink.tail); both(0, 9, 0, 12, 1, 1, ink.trim); both(0, 3, 0, 12, 4, 1, ink.dark); both(3, 3, -0, 1, 3, 2, ink.trim); both(6, 3, 0, 1, 3, 2, ink.trim); both(1, 5, 0, 2, 2, 1, ink.metal);                  // tail
      for (let i = 0; i < 6; i++) { both(6 + i, 6 - (i > 3), 55 - Math.floor(i * 1.1), 1, 1, 2, ink.head); } both(5, 3, 53, 7, 2, 4, ink.dark); both(0, 2, 54, 9, 1, 4, ink.trim); both(0, 3, 56, 3, 1, 1, ink.accent);           // nose
      both(12, 5, 17, 2, 5, 5, ink.dark); both(13, 3, 16, 1, 1, 22, ink.glow); both(0, 15, 21, 2, 1, 9, ink.accent); for (let z = 32; z < 56; z++) both(0, deck(z) - 1, z, 2, 1, 1, ink.accent);                              // intakes, stripe
      for (let i = 0; i < 4; i++) both(0, 12 + i * .8 | 0, 8 + i * 3, 5, 1, 1, ink.dark); both(10, 13, 1, 1, 2, 3, ink.trim); both(0, 15, 0, 14, 1, 4, ink.paint); both(13, 14, 0, 1, 2, 4, ink.accent); both(12, 10, 36, 3, 2, 2, ink.paint); both(14, 10, 36, 1, 1, 1, ink.signal);   // louvres, wing, mirrors
    } },
  // open-cockpit track car with a tall wing
  vanta: { L: 60, wheel: 5, axles: [11, 47], rim: '#e8b23c', spokes: 6, wide: [[0, 13], [4, 14], [18, 14], [22, 12], [38, 11], [42, 14], [52, 14], [55, 13], [60, 7]], deck: [[0, 10], [8, 11], [18, 11], [24, 9.6], [38, 9], [48, 7], [60, 4.4]], open: [24, 36, 8, 5],
    dress(d) { const { both, ink, v, C, deck } = d;
      both(0, 6, 0, 12, 1, 1, ink.tail); both(9, 5, 0, 3, 3, 1, ink.tail); both(0, 2, 0, 12, 3, 1, ink.dark); for (const x of [2, 5, 8, 11]) both(x, 2, 0, 1, 3, 3, ink.trim); both(0, 7, 0, 2, 2, 1, ink.metal);
      both(0, 18, 0, 15, 1, 5, ink.trim); both(0, 19, 0, 15, 1, 1, ink.accent); both(14, 16, 0, 1, 5, 5, ink.accent); both(5, 11, 2, 1, 7, 3, ink.trim);                                                                         // wing
      both(1, 11, 15, 6, 6, 5, ink.paint); both(2, 13, 19, 4, 3, 1, ink.dark); both(1, 11, 10, 5, 3, 5, ink.paint); both(2, 11, 6, 3, 1, 4, ink.accent); both(7, 9, 36, 1, 1, 1, ink.trim);                                   // head fairings
      for (let x = 0; x < 9; x++) both(x, 9, 37 - (x > 6), 1, 3 - (x > 7), 1, ink.glass);
      both(8, 7, 51, 5, 2, 4, ink.dark); both(9, 7, 54, 3, 1, 1, ink.head); both(9, 6, 55, 3, 1, 1, ink.head); both(0, 2, 53, 14, 1, 8, ink.trim); both(13, 2, 53, 1, 4, 7, ink.accent); both(0, 3, 59, 5, 1, 1, ink.accent);
      for (let z = 38; z < 60; z++) both(0, deck(z) - 1, z, 3, 1, 1, ink.accent); both(12, 5, 20, 2, 5, 3, ink.dark); both(12, 3, 18, 1, 1, 22, ink.glow); both(11, 9, 34, 3, 2, 2, ink.trim);
      pilot(d, -4, 6, 27, '#1f2430', '#f2f4f7', '#101a2b'); v.box(C + 1, 6, 25, 6, 6, 2, ink.seat); v.box(C - 6, 8, 33, 5, 2, 1, ink.dark);
    } },
  // long bonnet, short tail: a muscle car
  mako: { L: 60, wheel: 5.4, axles: [11, 47], rim: '#8d95a3', spokes: 5, low: 3, wide: [[0, 13], [2, 14], [58, 14], [60, 13]], deck: [[0, 12.4], [8, 13], [22, 12], [36, 12], [56, 11], [60, 10]], roof: [[7, 12], [15, 17], [16, 18], [27, 18], [28, 17.4], [36, 12]], cabin: [[7, 9], [15, 11.6], [28, 11.6], [36, 10]], lean: .35, pillars: [[13, .6, 2.6], [22, 0, .9]], cap: 'paint',
    dress({ both, ink, deck, v, C }) {
      both(0, 4, 0, 13, 7, 1, ink.trim); for (const x of [3, 6, 9]) both(x, 8, 0, 2, 3, 1, ink.tail); both(0, 4, 0, 12, 2, 1, ink.dark); both(8, 4, 0, 3, 2, 1, ink.metal); both(0, 13, 0, 13, 2, 3, ink.trim);
      both(0, 6, 59, 12, 5, 1, ink.dark); both(8, 7, 59, 4, 3, 1, ink.trim); both(9, 7, 59, 2, 2, 1, ink.head); both(6, 7, 59, 2, 2, 1, ink.head); both(0, 4, 59, 10, 1, 1, ink.metal); both(0, 3, 57, 14, 1, 4, ink.trim); both(12, 5, 59, 1, 1, 1, ink.signal);
      for (let z = 1; z < 60; z++) for (const x of [2, 3, 4]) { const y = z > 7 && z < 37 ? (z > 15 && z < 28 ? 17 : -1) : deck(z) - 1; if (y > 0) both(x, y, z, 1, 1, 1, ink.accent); }
      both(0, 12, 41, 5, 3, 8, ink.paint); both(0, 12, 49, 5, 2, 1, ink.dark); both(1, 14, 42, 2, 1, 6, ink.accent); both(13, 4, 17, 1, 2, 23, ink.trim); both(13, 3, 17, 1, 1, 23, ink.glow); both(14, 5, 18, 1, 1, 9, ink.metal); both(13, 12, 33, 2, 2, 2, ink.paint);
      both(13, 9, 16, 1, 1, 26, ink.accent);
    } },
  // square-shouldered street coupe built for sliding
  ronin: { L: 57, wheel: 5, axles: [11, 45], rim: '#f4f6fa', spokes: 6, low: 2, wide: [[0, 12], [2, 13], [4, 15], [18, 15], [21, 13], [36, 13], [38, 15], [52, 15], [55, 13], [57, 11]], deck: [[0, 12], [16, 12], [34, 11], [54, 9.4], [57, 8]], roof: [[8, 11], [16, 17], [17, 18], [28, 18], [29, 17.2], [38, 10]], cabin: [[8, 9], [16, 11], [29, 11], [38, 9]], lean: .38, pillars: [[15.5, .4, 1.8], [23.5, 0, .8]], cap: 'paint',
    dress({ both, ink, deck }) {
      both(0, 7, 0, 12, 4, 1, ink.trim); for (const x of [5, 9]) both(x, 8, 0, 3, 2, 1, ink.tail); both(0, 3, 0, 11, 3, 1, ink.dark); both(7, 3, 0, 3, 2, 1, ink.metal); for (const x of [2, 5]) both(x, 2, 0, 1, 3, 3, ink.trim);
      both(0, 17, 0, 13, 1, 5, ink.trim); both(12, 16, 0, 1, 3, 5, ink.accent); both(6, 12, 2, 1, 5, 2, ink.trim); both(0, 18, 0, 12, 1, 1, ink.accent);
      both(7, 7, 55, 5, 2, 2, ink.dark); both(8, 7, 56, 3, 1, 1, ink.head); both(8, 8, 55, 3, 1, 1, ink.head); both(0, 4, 56, 9, 3, 1, ink.dark); both(0, 6, 56, 6, 1, 1, ink.metal); both(0, 2, 53, 14, 1, 5, ink.trim); both(11, 4, 55, 1, 1, 1, ink.signal);
      both(2, 10, 43, 4, 1, 4, ink.dark); for (let z = 39; z < 56; z++) both(0, deck(z) - 1, z, 1, 1, 1, ink.accent); both(14, 4, 5, 1, 1, 13, ink.accent); both(14, 4, 39, 1, 1, 13, ink.accent); both(12, 3, 19, 1, 1, 19, ink.glow); both(12, 8, 19, 1, 2, 18, ink.accent); both(12, 11, 35, 3, 2, 2, ink.paint); both(0, 17, 17, 1, 1, 12, ink.accent);
    } },
  // long-tailed endurance racer with a fin
  comet: { L: 65, wheel: 5, axles: [14, 52], rim: '#3b404b', spokes: 8, wide: [[0, 12], [3, 14], [22, 14], [27, 12], [43, 12], [46, 14], [58, 14], [62, 11], [65, 7]], deck: [[0, 9], [12, 10], [26, 9.6], [44, 8.4], [56, 6.6], [65, 4.4]], roof: [[10, 9], [27, 14.4], [31, 16], [39, 16], [40, 15.2], [52, 7]], cabin: [[10, 2.6], [22, 5.4], [31, 8], [40, 8], [52, 6]], lean: .55, pillars: [[30.5, 0, 1.4]], cap: 'glass',
    dress({ both, ink, deck, v, C }) {
      v.box(C - 1, 10, 2, 2, 6, 22, ink.trim); v.box(C - 1, 15, 2, 2, 1, 24, ink.accent); both(0, 14, 0, 14, 1, 4, ink.trim); both(13, 11, 0, 1, 5, 5, ink.accent); both(0, 15, 0, 13, 1, 1, ink.glow);
      both(0, 5, 0, 12, 1, 1, ink.tail); both(10, 3, 0, 2, 5, 1, ink.tail); both(0, 2, 0, 11, 2, 1, ink.dark); for (const x of [1, 4, 7]) both(x, 2, 0, 1, 3, 4, ink.trim);
      for (let i = 0; i < 4; i++) both(10 + (i & 1), 7 - (i > 1), 57 + (i & 1), 2, 1, 2, ink.head); both(9, 5, 59, 3, 1, 3, ink.dark); both(0, 2, 60, 12, 1, 6, ink.trim); both(0, 3, 64, 5, 1, 1, ink.accent);
      for (let z = 4; z < 62; z++) both(9, deck(z) - 1, z, 2, 1, 1, ink.accent); both(12, 3, 24, 1, 1, 21, ink.glow); both(11, 5, 24, 1, 4, 4, ink.dark); both(4, 10, 24, 3, 2, 3, ink.dark); both(12, 9, 47, 3, 2, 2, ink.trim);
    } },
  // lifted rally car on fat tyres, lamps on the roof
  dune: { L: 53, wheel: 6, axles: [10, 42], rim: '#f0a92c', spokes: 5, low: 5, wide: [[0, 13], [2, 14], [50, 14], [53, 12]], deck: [[0, 14], [34, 14], [48, 13], [53, 12]], roof: [[0, 14], [2, 20], [3, 21], [26, 21], [27, 20.4], [35, 14]], cabin: [[0, 12], [27, 12], [35, 11]], lean: .25, pillars: [[2.5, 0, 2.2], [11, 0, .9], [19, 0, .9]], cap: 'paint',
    dress({ both, ink, deck }) {
      both(10, 9, 0, 3, 5, 1, ink.tail); both(0, 6, 0, 12, 2, 1, ink.trim); both(0, 9, 0, 6, 3, 1, ink.accent); both(0, 21, 0, 12, 1, 5, ink.trim); both(11, 21, 0, 1, 2, 5, ink.accent); both(8, 5, 0, 2, 2, 1, ink.metal);
      both(0, 8, 52, 12, 4, 1, ink.dark); both(8, 9, 52, 3, 3, 1, ink.head); both(0, 5, 51, 12, 2, 3, ink.trim); both(2, 7, 53, 3, 3, 1, ink.head); both(5, 7, 53, 1, 4, 1, ink.metal); both(0, 11, 53, 6, 1, 1, ink.metal); both(12, 9, 51, 1, 2, 1, ink.signal);
      both(0, 21, 23, 11, 3, 2, ink.trim); for (const x of [1, 4, 7]) both(x, 21, 25, 2, 2, 1, ink.head); both(10, 21, 6, 1, 1, 17, ink.metal); both(0, 21, 9, 6, 2, 8, ink.trim); both(1, 23, 10, 4, 1, 6, ink.accent);
      for (let z = 37; z < 52; z++) both(3, deck(z) - 1, z, 4, 1, 1, ink.accent); both(13, 5, 17, 1, 1, 18, ink.glow); both(13, 9, 16, 1, 3, 19, ink.accent); both(13, 5, 2, 2, 3, 1, ink.accent); both(13, 5, 34, 2, 3, 1, ink.accent); both(13, 14, 32, 2, 3, 2, ink.trim); both(3, 14, 40, 4, 1, 5, ink.trim);
    } },
};
const made = {};
/** { body, wheel, meta } for a car, built the first time it is wanted. */
export const model = id => made[id] ??= (() => {
  const d = DESIGNS[id], half = d.L / 2, w = 5, mid = (d.axles[0] + d.axles[1]) / 2; return { body: mesh(shell(d), S, [20, 0, mid]), wheel: wheelOf(d.wheel, d.rim, d.spokes, w), meta: { axleF: (d.axles[1] - mid) * S, axleR: (d.axles[0] - mid) * S, track: (Math.max(...d.wide.map(p => p[1])) - w / 2 + .15) * S, wheelR: d.wheel * S, length: d.L * S, nose: (d.L - mid) * S, tail: mid * S, half: half * S } };
})();
export const CAR_IDS = Object.keys(DESIGNS);
