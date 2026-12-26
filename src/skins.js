// Pixel-art surfaces, 32 x 32 texels to every 4 metres. Drawn once at start-up: colour, and a second set with the slope and roughness of each texel.
export const TEX = 32, SKINS = 8;
const h = (x, y, s) => { const t = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return t - Math.floor(t); }, m = (a, b) => ((a % b) + b) % b;
// each returns [height 0..1, brightness 0..1, roughness 0..1]
const DRAW = [
  (x, y) => { const n = h(x, y, 1), stone = n > .9; return [stone ? .7 : .4 + n * .2, stone ? .98 : .74 + n * .14, .75 + n * .2]; },                                                       // 0 asphalt
  (x, y) => { const g = m(x, 8) === 0 || m(y, 8) === 0, t = h(x >> 3, y >> 3, 2), n = h(x, y, 3); return [g ? .1 : .7, g ? .5 : .78 + t * .18 + n * .06, .7]; },                              // 1 paving
  (x, y) => { const a = m(x, 16), b = m(y, 16), g = !a || !b, rivet = (a === 2 || a === 14) && (b === 2 || b === 14), t = h(x >> 4, y >> 4, 4); return [g ? .1 : rivet ? 1 : .6, g ? .5 : rivet ? 1 : .8 + t * .14 + h(x, y, 5) * .05, .5]; },   // 2 panels
  (x, y) => { const n = h(x, y, 6), q = h(x >> 2, y >> 2, 7); return [.5 + n * .12, .84 + q * .1 + n * .06, .85]; },                                                                      // 3 plaster
  (x, y) => { const r = m(x, 4) < 2; return [r ? .7 : .3, r ? .95 : .78, .35 + h(x, y, 8) * .1]; },                                                                                       // 4 ribbed metal
  (x, y) => { const r = m(y, 4); return [r === 0 ? .1 : .4 + r * .15, r === 0 ? .55 : .8 + r * .06, .5]; },                                                                               // 5 shutter
  (x, y) => { const row = y >> 2, a = m(x + (row & 1 ? 4 : 0), 8), g = m(y, 4) === 0 || a === 0, t = h((x + (row & 1 ? 4 : 0)) >> 3, row, 9); return [g ? .1 : .65, g ? .62 : .74 + t * .24, .85]; },   // 6 brick
  (x, y) => { const g = m(x, 4) === 0 || m(y, 4) === 0, t = h(x >> 2, y >> 2, 10); return [g ? .2 : .6, g ? .8 : .86 + t * .13, g ? .8 : .3]; },                                             // 7 small tiles
];
export function skins() {
  const n = TEX * TEX, alb = new Uint8Array(n * 4 * SKINS), nr = new Uint8Array(n * 4 * SKINS);
  DRAW.forEach((f, l) => { for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) { const at = (a, b) => f(m(a, TEX), m(b, TEX)), [, c, r] = at(x, y), dx = at(x - 1, y)[0] - at(x + 1, y)[0], dy = at(x, y - 1)[0] - at(x, y + 1)[0], o = (l * n + y * TEX + x) * 4; alb.set([c * 255, c * 255, c * 255, 255], o); nr.set([(.5 + dx * .4) * 255, (.5 + dy * .4) * 255, r * 255, 255], o); } });
  return { alb, nr };
}

/** Smooth noise that repeats every 16 cells. r: four layers for puddles and wear, g: one layer for drifting mist. */
export const NOISE = 256;
export function noise() {
  const out = new Uint8Array(NOISE * NOISE * 2), layer = (x, y, n, s) => { const i = Math.floor(x), j = Math.floor(y), e = x - i, g = y - j, a = e * e * (3 - 2 * e), b = g * g * (3 - 2 * g), v = (p, q) => h(m(p, n), m(q, n), s); return (v(i, j) * (1 - a) + v(i + 1, j) * a) * (1 - b) + (v(i, j + 1) * (1 - a) + v(i + 1, j + 1) * a) * b; };
  for (let y = 0; y < NOISE; y++) for (let x = 0; x < NOISE; x++) { const u = x / NOISE * 16, v = y / NOISE * 16, one = layer(u, v, 16, 21), o = (y * NOISE + x) * 2; out[o] = 255 * (one * .5 + layer(u * 2, v * 2, 32, 22) * .27 + layer(u * 4, v * 4, 64, 23) * .15 + layer(u * 8, v * 8, 128, 24) * .08); out[o + 1] = 255 * one; }
  return out;
}
