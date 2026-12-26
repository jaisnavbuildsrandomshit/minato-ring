// The street circuit: a closed polyline with rounded corners, resampled every ~2 m. Pure data and maths, no three.js.
import { MAPS } from './maps.js';
// Conventions used everywhere: ground is y = 0, yaw 0 faces +Z, forward = (sin yaw, cos yaw), right = (-cos yaw, sin yaw).
export const HALF = 9;        // road half width on a straight, barrier to centre line; bends are wider, see track.W
export const WALK = 5;        // pavement width behind the barrier

// Road half width per sample: HALF on a straight, up to 5 m more in a bend (all of it at 80 m radius and tighter). The running maximum keeps it fully wide
// from where a bend starts; the two box filters after it ease it in and out over about 40 m, so the walls have no kink.
function widths(K) {
  const N = K.length, pass = (a, r, f) => a.map((_, i) => { let out = a[i]; for (let q = i - r; q <= i + r; q++) if (q !== i) out = f(out, a[(q + N) % N]); return out; }), sum = (a, b) => a + b;
  let w = pass(K.map(k => 5 * Math.max(0, Math.min(1, (Math.abs(k) - 1 / 300) / (1 / 80 - 1 / 300)))), 13, Math.max);
  for (let p = 0; p < 2; p++) w = pass(w, 5, sum).map(v => v / 11);
  return w.map(v => HALF + v);
}

function build(CORNERS) {
  const dense = [], n = CORNERS.length;
  for (let i = 0; i < n; i++) {
    const [px, pz] = CORNERS[(i + n - 1) % n], [x, z, r] = CORNERS[i], [qx, qz] = CORNERS[(i + 1) % n];
    let ax = px - x, az = pz - z, bx = qx - x, bz = qz - z;
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz); ax /= la; az /= la; bx /= lb; bz /= lb;
    const half = Math.acos(ax * bx + az * bz) / 2, cut = r / Math.tan(half);
    const sx = x + ax * cut, sz = z + az * cut, ex = x + bx * cut, ez = z + bz * cut;
    const mx = ax + bx, mz = az + bz, ml = Math.hypot(mx, mz), d = r / Math.sin(half);
    const cx = x + mx / ml * d, cz = z + mz / ml * d;
    const a0 = Math.atan2(sz - cz, sx - cx); let da = Math.atan2(ez - cz, ex - cx) - a0;
    if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
    for (let k = 0; k <= 24; k++) dense.push([cx + r * Math.cos(a0 + da * k / 24), cz + r * Math.sin(a0 + da * k / 24)]);
  }
  const acc = [0]; for (let i = 0; i < dense.length; i++) { const a = dense[i], b = dense[(i + 1) % dense.length]; acc.push(acc[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const length = acc[dense.length], N = Math.round(length / 2), ds = length / N;
  const X = new Float64Array(N), Z = new Float64Array(N), TX = new Float64Array(N), TZ = new Float64Array(N), K = new Float64Array(N);
  // the start line sits on the long straight, far enough from both its bends that the road is back to HALF on the grid
  const start = acc[dense.length - 1] + Math.max(60, Math.min(100, length - acc[dense.length - 1] - 46));
  for (let i = 0, j = 0; i < N; i++) {
    const s = (start + i * ds) % length; if (i === 0 || s < acc[j]) j = 0;
    while (acc[j + 1] < s) j++;
    const t = (s - acc[j]) / (acc[j + 1] - acc[j] || 1), a = dense[j], b = dense[(j + 1) % dense.length];
    X[i] = a[0] + (b[0] - a[0]) * t; Z[i] = a[1] + (b[1] - a[1]) * t;
  }
  for (let i = 0; i < N; i++) { const a = (i + N - 1) % N, b = (i + 1) % N, l = Math.hypot(X[b] - X[a], Z[b] - Z[a]); TX[i] = (X[b] - X[a]) / l; TZ[i] = (Z[b] - Z[a]) / l; }
  for (let i = 0; i < N; i++) { const a = (i + N - 1) % N, b = (i + 1) % N; K[i] = (TX[b] * -TZ[a] + TZ[b] * TX[a]) / (2 * ds); }
  let k = K; for (let p = 0; p < 6; p++) { const o = new Float64Array(N); for (let i = 0; i < N; i++) o[i] = .25 * k[(i + N - 1) % N] + .5 * k[i] + .25 * k[(i + 1) % N]; k = o; }
  return { N, ds, length, X, Z, TX, TZ, K: k, W: widths(k) };
}
export const track = build(MAPS[0].corners);
/** Swaps the circuit in place. Backwards laps run the same streets the other way. */
export const setTrack = (map, reverse = false) => Object.assign(track, build(reverse ? map.corners.toReversed() : map.corners));

export const wrap = s => ((s % track.length) + track.length) % track.length;

/** Centre line at distance s: position, unit tangent, signed curvature (positive bends right), road half width. */
export function at(s) {
  const f = wrap(s) / track.ds, i = Math.floor(f) % track.N, j = (i + 1) % track.N, t = f - Math.floor(f), { X, Z, TX, TZ, K, W } = track, m = (a) => a[i] + (a[j] - a[i]) * t;
  const tx = m(TX), tz = m(TZ), l = Math.hypot(tx, tz);
  return { x: m(X), z: m(Z), tx: tx / l, tz: tz / l, k: m(K), half: m(W) };
}

// Which samples can be the nearest one anywhere in a 32 m square: found once per square, so a search without a hint skips the rest of the lap.
const CELL = 32, grids = new WeakMap();
function nearby(x, z) {
  const { X, Z, N } = track; let grid = grids.get(X); if (!grid) grids.set(X, grid = new Map());
  const i = Math.floor(x / CELL), j = Math.floor(z / CELL), key = i * 65536 + j; let list = grid.get(key);
  if (!list) { const cx = (i + .5) * CELL, cz = (j + .5) * CELL, d = new Float64Array(N); let min = Infinity; for (let q = 0; q < N; q++) { const e = d[q] = (X[q] - cx) ** 2 + (Z[q] - cz) ** 2; if (e < min) min = e; }
    const reach = (Math.sqrt(min) + CELL * Math.SQRT2) ** 2 + 1e-3; list = []; for (let q = 0; q < N; q++) if (d[q] <= reach) list.push(q); grid.set(key, list); }
  return list;
}

/** Nearest centre line point. lat is metres to the right of it, half the road half width there and slope how fast that grows along the lap. Pass the previous index as hint to search locally. */
export function locate(x, z, hint = -1) {
  const { N, X, Z, TX, TZ, ds } = track; let best = 1e18, b = 0;
  if (hint < 0) for (const i of nearby(x, z)) { const d = (X[i] - x) ** 2 + (Z[i] - z) ** 2; if (d < best) { best = d; b = i; } }
  else for (let q = hint - 20; q < hint + 21; q++) { const i = (q + N) % N, d = (X[i] - x) ** 2 + (Z[i] - z) ** 2; if (d < best) { best = d; b = i; } }
  if (hint >= 0 && best > 900) return locate(x, z);
  const dx = x - X[b], dz = z - Z[b], tx = TX[b], tz = TZ[b];
  const s = wrap(b * ds + dx * tx + dz * tz), f = s / ds, i = Math.floor(f) % N, j = (i + 1) % N, { W } = track;
  return { i: b, s, lat: dx * -tz + dz * tx, tx, tz, half: W[i] + (W[j] - W[i]) * (f - Math.floor(f)), slope: (W[j] - W[i]) / ds };
}
