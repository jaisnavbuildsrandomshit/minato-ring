// Generates the city around the circuit: buildings, signs, street furniture, and every light they emit. Data only, no three.js.
import { track, at, locate, wrap, HALF, WALK } from './track.js';
import { BLADES, FASCIAS, SCREENS, BOARDS, cell } from './signs.js';
import { PROP, merge } from './props.js';

export const BOUNDS = { x0: -150, z0: -410, x1: 750, z1: 620 };
const VIADUCT = [0, 0];                       // stretch of the lap that runs under an elevated expressway
export const inTunnel = s => s > VIADUCT[0] && s < VIADUCT[1];

let seed = 7;
const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rr = (a, b) => a + (b - a) * rnd(), pick = a => a[Math.floor(rnd() * a.length)];

// Real signage colours: warm tungsten and sodium dominate, saturated neon is the accent.
const NEON = [[1, .16, .22], [1, .1, .42], [.1, .75, 1], [.15, 1, .72], [1, .5, .08], [1, .78, .35], [.55, .3, 1], [.9, .95, 1]];
const SHOP = [[1, .72, .42], [1, .8, .55], [.8, .92, 1], [1, .58, .3], [.65, .95, 1], [1, .35, .4], [.75, 1, .85]];

// ---------- occupancy raster: building heights on a 2 m grid, used for placement and for light occlusion ----------
const G = 2, GX = Math.ceil((BOUNDS.x1 - BOUNDS.x0) / G), GZ = Math.ceil((BOUNDS.z1 - BOUNDS.z0) / G);
const height = new Float32Array(GX * GZ);
const heightAt = (x, z) => { const i = Math.floor((x - BOUNDS.x0) / G), j = Math.floor((z - BOUNDS.z0) / G); return i < 0 || j < 0 || i >= GX || j >= GZ ? 0 : height[j * GX + i]; };

export function buildWorld(map, reverse = false) {
  const city = map.city, leaf = map.leaf ?? 'green', open = map.mood.open ?? 1, first = !!map.viaduct && !reverse; seed = map.seed ?? [...map.id].reduce((h, c) => Math.imul(h, 31) + c.charCodeAt(0) | 0, reverse ? 5 : 3); height.fill(0);
  [VIADUCT[0], VIADUCT[1]] = first ? map.viaduct : (map.via ?? (map.viaduct ? [.44, .55] : [0, 0])).map(v => v * track.length);
  const far = Math.max(...track.X), sea = city.sea ? far + 44 : 1e5, paint = () => city.hues ? (pick(city.hues) + .5 + 10 * Math.floor(rnd() * 7)) / 73.1 : rnd();       // the beach starts behind the easternmost street; paint picks one of the shader's ten house colours
  const boxes = [], signs = [], lights = [], beams = [], roads = [];
  const mesh = { pos: [], nor: [], uv: [], mat: [], col: [], idx: [] };       // merged static geometry
  const props = [], prop = (m, x, y, z, yaw) => props.push({ m, x, y, z, yaw });
  // style: 0 flats, 1 curtain glass, 2 brick, 3 industrial panel, 4 tiled office, 10 concrete, 11 metal, 12 shutter, 13 striped awning, 20 glowing. +.5 = has shopfronts
  const box = (x, y, z, yaw, hx, h, hz, style, tint = [1, 1, 1], sd = rnd()) => boxes.push(x, y, z, yaw, hx, h, hz, style, ...tint, sd);
  /** A lamp whose light you can see in the air: where it hangs, where it points, how wide (cosine) and how far. */
  const beam = (x, y, z, c, dir, wide, reach) => { const l = Math.hypot(...dir); beams.push({ p: [x, y, z, reach], c, d: [...dir.map(v => v / l), wide] }); };
  const light = (x, y, z, c, power, range, n = [0, 0, 0]) => lights.push({ x, y, z, r: c[0] * power, g: c[1] * power, b: c[2] * power, range, n });
  const sign = (x, y, z, yaw, w, h, d, type, uv, tint, sd = rnd()) => signs.push(x, y, z, yaw, w, h, d, type, ...uv, ...tint, sd);

  // ---------- merged mesh helpers. mat = [texture layer, emissive strength] ----------
  const vert = (p, n, u, v, m, c) => { mesh.pos.push(...p); mesh.nor.push(...n); mesh.uv.push(u, v); mesh.mat.push(...m); mesh.col.push(...c); return mesh.pos.length / 3 - 1; };
  const tube = (a, b, r0, r1, m, c, sides = 8) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1; d.forEach((_, i) => d[i] /= l);
    let u = Math.abs(d[1]) > .9 ? [1, 0, 0] : [0, 1, 0]; u = [u[1] * d[2] - u[2] * d[1], u[2] * d[0] - u[0] * d[2], u[0] * d[1] - u[1] * d[0]]; const ul = Math.hypot(...u); u = u.map(v => v / ul);
    const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], base = mesh.pos.length / 3;
    for (let i = 0; i <= sides; i++) { const t = i / sides * 6.28318, n = [0, 1, 2].map(k => u[k] * Math.cos(t) + w[k] * Math.sin(t));
      vert([0, 1, 2].map(k => a[k] + n[k] * r0), n, i / sides, 0, m, c); vert([0, 1, 2].map(k => b[k] + n[k] * r1), n, i / sides, l, m, c); }
    for (let i = 0; i < sides; i++) { const q = base + i * 2; mesh.idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
  };
  /** A lateral position written for a 9 m road, moved to where the road is h wide: on the road it stretches, outside it shifts. */
  const widen = (l, h) => Math.abs(l) <= HALF ? l * h / HALF : l + Math.sign(l) * (h - HALF);
  /** How much wider than here the road gets within r m of s, for rigid things that run along it. */
  const flare = (s, r) => { let most = 0; for (let d = -r; d <= r; d += 4) most = Math.max(most, at(s + d).half); return most - at(s).half; };
  /** Sweep a cross-section [lat, y] along the lap. Each pair of points gets a flat face. */
  const sweep = (prof, s0, s1, m, c, step = 3) => {
    const n = Math.ceil((s1 - s0) / step);
    for (let p = 0; p < prof.length - 1; p++) {
      const [l0, y0] = prof[p], [l1, y1] = prof[p + 1], L = Math.hypot(l1 - l0, y1 - y0), nl = -(y1 - y0) / L, ny = (l1 - l0) / L, base = mesh.pos.length / 3;
      const mm = prof[p + 1][2] ?? m, cc = prof[p + 1][3] ?? c;
      for (let i = 0; i <= n; i++) { const s = s0 + (s1 - s0) * i / n, q = at(s), rx = -q.tz, rz = q.tx, nn = [rx * nl, ny, rz * nl], w0 = widen(l0, q.half), w1 = widen(l1, q.half);
        vert([q.x + rx * w0, y0, q.z + rz * w0], nn, s, 0, mm, cc); vert([q.x + rx * w1, y1, q.z + rz * w1], nn, s, L, mm, cc); }
      for (let i = 0; i < n; i++) { const a = base + i * 2; mesh.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  };
  const spot = (s, lat, y = 0) => { const q = at(s), l = widen(lat, q.half); return { x: q.x - q.tz * l, y, z: q.z + q.tx * l, tx: q.tx, tz: q.tz, rx: -q.tz, rz: q.tx, yaw: Math.atan2(q.tx, q.tz), half: q.half }; };

  // ---------- road, kerbs, barriers ----------
  const L = track.length;
  for (let i = 0; i <= track.N; i++) { const q = at(i * track.ds); for (const lat of [-9.4, 9.4]) { const l = widen(lat, q.half); roads.push(q.x - q.tz * l, q.z + q.tx * l, lat, i * track.ds); } }      // the old lat goes along, so the lane paint stretches with the road
  for (const e of [-1, 1]) {
    const P = pts => { const a = pts.map(([l, ...r]) => [l * e, ...r]); return e > 0 ? a : a.map((p, i) => [p[0], p[1], ...(i ? pts[i].slice(2) : [])]); };
    const flip = p => e > 0 ? p : p.slice().reverse().map((q, i, a) => i ? [q[0], q[1], ...a[i - 1].slice(2)] : [q[0], q[1]]);
    // concrete barrier with a steel cap and a thin amber marker strip facing the road
    sweep(flip(P([[9.35, 0], [9.5, .18], [9.62, .74], [9.62, .80, [4, 5.5], [1, .56, .16]], [9.66, .98], [9.94, .98, [4, 0], [.5, .5, .52]], [10.1, .1]])), 0, L, [3, 0], [.62, .62, .64]);
    sweep(flip(P([[10.1, .14], city.circuit ? [12.6, .14] : [HALF + WALK + 2.4, .14]])), 0, L, [1, 0], [.55, .55, .58]);
  }

  // ---------- street lots ----------
  const corners = (x, z, yaw, hx, hz) => { const c = Math.cos(yaw), s = Math.sin(yaw), out = []; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 1], [0, -1], [1, 0], [-1, 0]]) out.push([x + a * hx * c + b * hz * s, z - a * hx * s + b * hz * c]); return out; };
  const clear = (x, z, yaw, hx, hz, gap) => corners(x, z, yaw, hx, hz).every(([px, pz]) => { const q = locate(px, pz); return Math.abs(q.lat) - (q.half - HALF) > gap && distToTrack(px, pz) > gap; });
  const distToTrack = (x, z) => { const q = locate(x, z); return Math.hypot(track.X[q.i] - x, track.Z[q.i] - z) - (q.half - HALF); };      // as if the road were 9 m: distances stay the same from its edge
  const cells = (x, z, yaw, hx, hz, f) => { const c = Math.cos(yaw), s = Math.sin(yaw); for (let a = -hx; a <= hx; a += 1.4) for (let b = -hz; b <= hz; b += 1.4) { const i = Math.floor((x + a * c + b * s - BOUNDS.x0) / G), j = Math.floor((z - a * s + b * c - BOUNDS.z0) / G); if (i >= 0 && j >= 0 && i < GX && j < GZ && f(j * GX + i) === false) return false; } return true; };
  const free = (x, z, yaw, hx, hz) => cells(x, z, yaw, hx - .5, hz - .5, k => height[k] === 0);

  function building(x, z, yaw, w, d, h, street) {
    const hx = w / 2, hz = d / 2, c = Math.cos(yaw), s = Math.sin(yaw), P = (a, b) => [x + a * c + b * s, z - a * s + b * c], n = [s, 0, c];
    const tall = h > 42, style = tall ? pick([1, 1, 4, 3, 0]) : pick(city.styles), tint = pick(SHOP), accent = pick(NEON), tone = .75 + rnd() * .4;
    const podium = tall ? rr(12, 22) : h;
    cells(x, z, yaw, hx, hz, k => { height[k] = Math.max(height[k], podium); });
    box(x, 0, z, yaw, hx, podium, hz, (tall ? pick([2, 3, 4]) : style) + (street ? .5 : 0), tint, paint());
    box(x, podium, z, yaw, hx + .18, .5, hz + .18, 10, [tone, tone, tone]);
    let top = podium, thx = hx, thz = hz;
    if (tall) {
      thx = hx * rr(.62, .88); thz = hz * rr(.62, .88);
      cells(x, z, yaw, thx, thz, k => { height[k] = h; });
      const mid = podium + (h - podium) * rr(.5, .8); box(x, podium + .5, z, yaw, thx, mid - podium - .5, thz, style, accent);
      box(x, mid, z, yaw, thx + .3, .8, thz + .3, 11, [.5, .5, .55]);
      thx *= rr(.6, .95); thz *= rr(.6, .95); box(x, mid + .8, z, yaw, thx, h - mid, thz, style, accent); top = h + .8;
      box(x, top, z, yaw, thx * .5, rr(3, 7), thz * .5, 11, [.4, .4, .42]);
      if (rnd() < .55) box(x, top + 5, z, yaw, .12, rr(8, 22), .12, 11);
      if (rnd() < .4) for (const a of [-1, 1]) { const q = P(a * (thx + .1), thz + .1); box(q[0], mid, q[1], yaw, .12, h - mid, .12, 20, accent.map(v => v * 2.2)); }
    } else for (let i = 0; i < 4; i++) { const q = P(rr(-hx * .7, hx * .7), rr(-hz * .8, hz * .3)); if (i === 0 && rnd() < .45) prop(PROP.tank(), q[0], top + .5, q[1], yaw); else if (i === 1 && rnd() < .4) prop(PROP.hedge(Math.floor(rnd() * 3), leaf), q[0], top + .5, q[1], yaw); else box(q[0], top + .5, q[1], yaw, Math.round(rr(1, 4)) / 2, Math.round(rr(2, 6)) / 2, Math.round(rr(1, 3)) / 2, 11, [.45, .45, .47]); }
    if (!street) return;
    // depth on the street face: corner piers, a ledge every few floors and a notched parapet, all in half-metre blocks
    const trim = pick([[.82, .8, .76], [.3, .32, .38], [.62, .6, .6]]), ledge = 3.5 * pick([1, 2, 3]);
    if (style !== 1) { for (const e of [-1, 1]) { const q = P(e * (hx - .5), hz + .1); box(q[0], 0, q[1], yaw, .5, podium, .2, 10, trim); } for (let y = 5 + ledge; y < podium - 1.5; y += ledge) { const q = P(0, hz + .1); box(q[0], y - .25, q[1], yaw, hx - 1, .5, .25, 10, trim); } }
    for (let a = -hx + .5; a < hx; a += 2) { const q = P(a, hz - .1); box(q[0], podium + .5, q[1], yaw, .5, .5, .25, 10, trim); }

    // --- everything the driver passes at eye level ---
    for (let a = -hx + 3; a < hx - 1; a += 6) { const q = P(a, hz + 1.1); light(q[0], 2.6, q[1], tint, 16, 17, n); }
    const canopy = P(0, hz + .8); if (rnd() < .7) box(canopy[0], 4, canopy[1], yaw, Math.floor(hx * rr(.6, .95)), .25, 1, 13, pick([[.95, .16, .2], [.1, .45, .9], [.06, .62, .45], [1, .55, .1], [.75, .2, .7]]));
    const fasciaW = Math.min(w * .8, rr(6, 11)), fh = fasciaW * 96 / 512, fp = P(rr(-1, 1), hz + .22), ft = pick(NEON);
    sign(fp[0], 4.9 + fh / 2, fp[1], yaw, fasciaW, fh, .22, 0, cell(FASCIAS), ft); { const q = P(0, hz + 1.4); light(q[0], 5.4, q[1], ft, 40, 24, n); }
    // blade signs hang over the pavement, facing along the street
    for (let k = 0, m = Math.round((1 + Math.floor(rnd() * 3)) * city.ads); k < m; k++) {
      const bw = rr(1.1, 2), bh = bw * rr(4.4, 6), y = rr(6.5, Math.max(8, podium - bh / 2)) + bh / 2, q = P(rr(-hx + 1, hx - 1), hz + .35 + bw / 2), t = pick(NEON);
      sign(q[0], y, q[1], yaw + Math.PI / 2, bw, bh, .28, 0, cell(BLADES), t);
      for (const e of [-1, 1]) light(q[0] + e * c * .9, y, q[1] - e * s * .9, t, 34, 26, [e * c, 0, -e * s]);
    }
    let sx = 0, sy = 0; if (rnd() < .28 * city.ads && podium > 11) { const sw = rr(6, Math.min(w * .8, 11)), sh = Math.min(sw * rr(1, 1.5), podium - 7.2), q = P(0, hz + .3), t = pick(NEON); sx = sw / 2 + .9; sy = 7.2 + sh;
      sign(q[0], 7.2 + sh / 2, q[1], yaw, sw, sh, .4, 1, cell(SCREENS), [1, 1, 1]); const g = P(0, hz + 3); light(g[0], 6.6 + sh / 2, g[1], t.map(v => v * .6 + .3), 95, 42, n); }
    if (!tall && rnd() < .4 * city.ads) { const sw = Math.min(w * .7, 9), q = P(0, hz - .5), t = pick(NEON); sign(q[0], top + 2.4, q[1], yaw, sw, sw * 96 / 512 * 1.4, .3, 0, cell(FASCIAS), t); const g = P(0, hz + 1.5); light(g[0], top + 2, g[1], t, 26, 26, n); }
    if (rnd() < .3) { const q = P(rr(-hx + 1, hx - 1), hz + .55); sign(q[0], 1.1, q[1], yaw, 1, 1.95, .8, 0, cell(BOARDS, 6 + Math.floor(rnd() * 2)), [1, 1, 1]); const g = P(0, hz + 1.6); light(g[0], 1.4, g[1], [.75, .9, 1], 5, 9, n); }
    // air conditioners, balconies, conduits
    const floors = Math.floor((podium - 5.2) / 3.5);
    for (let f = 0; f < floors; f++) for (let a = -hx + 1.6; a < hx - 1; a += 3.1) {
      const y = 5 + f * 3.5; const clear = (y < 7 && Math.abs(a) < fasciaW / 2 + 2) || (y < sy && Math.abs(a) < sx);   // keep signs unobstructed
      if (rnd() < .3) { if (clear) continue; const q = P(a, hz + .2); box(q[0], y + .1, q[1], yaw, .42, .62, .2, 11, [.62, .62, .6]); }
      else if (style === 0 && rnd() < .35) { if (clear) continue; const q = P(a, hz + .5); box(q[0], y, q[1], yaw, 1.25, 1.02, .5, pick([10, 11]), [.4, .4, .42]); }
    }
    for (let k = 0; k < 3; k++) { const q = P(rr(-hx, hx), hz + .1); box(q[0], 4.4, q[1], yaw, .07, podium - 4.4, .07, 11, [.35, .35, .36]); }
  }

  if (!city.circuit) for (const side of [-1, 1]) for (let s = 4; s < L - 6;) {
    let done = 0;
    for (const w of [rr(18, 30), rr(12, 18), 10]) {
      const d = rr(15, 26), q = spot(s + w / 2, side * (HALF + WALK + .7 + d / 2 + flare(s + w / 2, w / 2))), yaw = Math.atan2(-side * q.rx, -side * q.rz);
      if (q.x > sea - 32 || !clear(q.x, q.z, yaw, w / 2, d / 2, HALF + WALK - .4) || !free(q.x, q.z, yaw, w / 2, d / 2)) continue;
      building(q.x, q.z, yaw, w, d, rnd() < city.tall ? Math.max(42, rr(...city.high) * open) : rr(...city.low), true); done = w; break;
    }
    s += done ? done + (rnd() < .14 ? rr(5, 9) : .4) : 5;
  }
  // blocks behind the street fronts, then the far skyline
  if (!city.circuit) for (const [pitch, lo, hi, a, b] of [[36, 26, 32, 45, 190], [18, 12, 15, 14, 40]]) for (let x = BOUNDS.x0 + 20; x < BOUNDS.x1 - 20; x += pitch) for (let z = BOUNDS.z0 + 20; z < BOUNDS.z1 - 20; z += pitch) {
    const w = rr(lo, hi), d = rr(lo, hi); if (x < sea - 48 && clear(x, z, 0, w / 2, d / 2, HALF + WALK + 3) && free(x, z, 0, w / 2, d / 2)) building(x, z, 0, w, d, Math.max(12, rr(a, b) * open), false);
  }
  for (let i = 0; i < (city.circuit ? 150 : 420); i++) { const a = rnd() * 6.2832, r = rr(city.circuit ? 1250 : 640, 1700), x = 300 + Math.cos(a) * r, z = 105 + Math.sin(a) * r, w = rr(26, 60); if (x > BOUNDS.x0 - 20 && x < BOUNDS.x1 + 20 && z > BOUNDS.z0 - 20 && z < BOUNDS.z1 + 20 || x > sea - 60) continue;
    const h = (rr(60, 170) + (rnd() < .18 ? rr(80, 240) : 0)) * open; box(x, 0, z, rnd() * 3, w / 2, h, w / 2, pick([0, 1, 1, 4]), pick(NEON)); box(x, h, z, 0, w * .2, rr(4, 24), w * .2, 11); }

  const face = (s, side) => { const q = spot(s, 0); return Math.atan2(-side * q.rx, -side * q.rz); };
  if (city.sea) seaside();
  if (city.circuit) openLand();

  /** The beach: palms, parasols, sailing boats and a lighthouse. */
  function seaside() {
    for (let i = 0; i < 150; i++) { const x = rr(far + 18, sea - 3), z = rr(BOUNDS.z0, BOUNDS.z1); if (distToTrack(x, z) < 17) continue;
      if (i % 3 === 0) prop(PROP.tree(i % 4, 'palm'), x, 0, z, rnd() * 6); else if (x > sea - 20) { const c = pick([[.95, .16, .2], [.1, .5, .95], [1, .62, .1], [.1, .7, .55], [1, .45, .65]]); box(x, 0, z, 0, .05, 2.2, .05, 11, [.8, .8, .8]); box(x, 2.1, z, 0, 1.25, .2, 1.25, 13, c); box(x, 2.3, z, 0, .6, .15, .6, 13, c); box(x + 1.4, 0, z, 0, .9, .22, .35, 10, c); if (rnd() < .5) prop(PROP.person(i % 40), x - 1.3, 0, z + .6, rnd() * 6); } }
    for (let i = 0; i < 16; i++) { const x = sea + rr(45, 520), z = rr(BOUNDS.z0 - 200, BOUNDS.z1 + 200), a = rnd() * 6.28, c = Math.cos(a), s = Math.sin(a), k = rr(1, 2.2), sail = i % 3 ? [.95, .95, .92] : pick([[.95, .25, .2], [1, .7, .15], [.15, .5, .9]]);
      box(x, 0, z, a, 1.1 * k, .9 * k, 3.4 * k, 10, [.92, .93, .95]); box(x, .9 * k, z, a, .8 * k, .2 * k, 2.8 * k, 10, [.5, .3, .18]); box(x, k, z, a, .07 * k, 9 * k, .07 * k, 11, [.7, .7, .7]);
      for (let j = 0; j < 7; j++) { const w = (1 - j / 7) * 2.7 * k; box(x - s * w, (1.7 + j) * k, z - c * w, a, .06 * k, k, w, 10, sail); } }
    const lx = sea + 60, lz = rr(-200, 420); for (let j = 0; j < 4; j++) box(lx, j * .9, lz, j, 11 - j * 2, 1.2, 9 - j * 2, 10, [.36, .35, .36]);       // the lighthouse on its rocks
    for (let j = 0; j < 8; j++) { const w = 3.4 - j * .2; box(lx, 4 + j * 3.4, lz, 0, w, 3.4, w, 10, j % 2 ? [.9, .12, .12] : [.94, .94, .92]); } box(lx, 31.2, lz, 0, 2.6, .6, 2.6, 11, [.2, .2, .22]); box(lx, 31.8, lz, 0, 1.3, 2.4, 1.3, 20, [30, 22, 11]); box(lx, 34.2, lz, 0, 1.8, 1, 1.8, 10, [.9, .12, .12]);
  }

  /** Everything around a race track: pits, stands, floodlights, kerbs, tyre walls, hoardings, woods and hills. */
  function openLand() {
    const straight = (s, r) => { for (let d = -r; d <= r; d += 4) if (Math.abs(at(s + d).k) > .003) return false; return true; }, area = track.X.reduce((a, x, i) => a + x * track.Z[(i + 1) % track.N] - track.X[(i + 1) % track.N] * track.Z[i], 0), inner = area > 0 ? 1 : -1;
    const claim = (q, yaw, hx, hz) => { if (!clear(q.x, q.z, yaw, hx, hz, HALF + 2.5) || !free(q.x, q.z, yaw, hx, hz)) return false; cells(q.x, q.z, yaw, hx, hz, k => { height[k] = Math.max(height[k], .1); }); return true; };
    for (let s = -66; s < 80; s += 23) { const w = 22, d = 13, q = spot(s, inner * (HALF + WALK + .7 + d / 2 + flare(s, w / 2))); if (straight(s, 12) && claim(q, face(s, inner), w / 2, d / 2)) building(q.x, q.z, face(s, inner), w, d, s === 3 ? 13 : 8.5, true); }
    const stand = (s, side, len) => {
      const o = flare(s, len / 2), q = spot(s, side * (18.4 + o)); if (!straight(s, len / 2) || !claim(q, q.yaw, 5.4, len / 2)) return false; const tone = pick([[.10, .42, .95], [.92, .12, .16], [1, .66, .10], [.12, .66, .48]]);
      for (let r = 0; r < 7; r++) { const p = spot(s, side * (13.7 + o + r * 1.2)); box(p.x, 0, p.z, p.yaw, .6, .9 + r * .62, len / 2, 10, [.5, .51, .54]); box(p.x, .9 + r * .62, p.z, p.yaw, .28, .34, len / 2 - .4, 10, r % 2 ? tone : [.9, .91, .93]);
        for (let a = -len / 2 + 1; a < len / 2 - .5; a += rr(.7, 2.1)) { const m = spot(s + a, side * (13.4 + o + r * 1.2) - side * (at(s + a).half - at(s).half)); prop(PROP.person(Math.floor(rnd() * 40)), m.x, .9 + r * .62, m.z, face(s, side) + rr(-.3, .3)); } }
      const b = spot(s, side * (22.4 + o)), t = spot(s, side * (18 + o)); box(b.x, 0, b.z, b.yaw, .3, 9.4, len / 2, 10, [.62, .64, .68]); box(t.x, 9.4, t.z, t.yaw, 5, .35, len / 2 + .6, 11, [.86, .88, .92]); const e = spot(s, side * (13 + o)); box(e.x, 9.25, e.z, e.yaw, .12, .65, len / 2 + .6, 10, tone);
      for (let a = -len / 2 + 5; a < len / 2; a += 10) { const l = spot(s + a, side * (17 + o) - side * (at(s + a).half - at(s).half)); box(l.x, 9.3, l.z, l.yaw, .1, .08, 1.6, 20, [16, 14, 11]); light(l.x, 8.8, l.z, [1, .93, .82], 60, 24, [0, -1, 0]); } return true;
    };
    for (const s of [-58, -14, 30]) stand(s, -inner, 42); for (let s = 190; s < L - 150;) s += stand(s, rnd() < .6 ? -inner : inner, 36) ? 210 : 9;
    for (let s = 20, k = 0; s < L - 20; s += 52, k++) {      // floodlight masts
      const e = k % 2 ? 1 : -1, b = spot(s, e * 12.8), h = spot(s, e * 11.9), f = spot(s, e * 11.6); tube([b.x, 0, b.z], [b.x, 17.4, b.z], .22, .13, [4, 0], [.5, .5, .53]); box(h.x, 15.6, h.z, h.yaw, .2, 2.6, 2.3, 11, [.25, .26, .28]);
      for (const y of [15.85, 17.05]) for (const a of [-1.55, -.52, .52, 1.55]) box(f.x + f.tx * a, y, f.z + f.tz * a, f.yaw, .12, .9, .42, 20, [30, 31, 33]); const aim = [-e * h.rx * .5, -.86, -e * h.rz * .5]; light(h.x, 16, h.z, [.92, .96, 1], 620, 64, aim); beam(h.x, 16.4, h.z, [2.6, 2.7, 2.9], aim, .84, 22);
    }
    for (let s = 0; s < L; s += 2) { const k = at(s).k; if (Math.abs(k) < .005) continue; const red = Math.floor(s / 2) % 2 ? [.88, .07, .09] : [.93, .93, .93];      // kerbs on both edges of a bend, tyres behind its outer wall
      for (const e of [-1, 1]) { const q = spot(s, e * 8.75); box(q.x, 0, q.z, q.yaw, .55, .035, 1.03 + Math.abs(k) * q.half, 10, red); }
      if (Math.abs(k) > .011) { const q = spot(s, -Math.sign(k) * 10.75); for (let j = 0; j < 3; j++) box(q.x, .14 + j * .5, q.z, q.yaw, .5, .46, .92, 10, j === 1 ? red : [.035, .035, .04]); } }
    for (let s = 70; s < L - 60; s += 13) for (const e of [-1, 1]) { const q = spot(s, e * 11.4); if (!straight(s, 8) || rnd() < .3 || distToTrack(q.x, q.z) < 11) continue; box(q.x, 0, q.z, face(s, e), 5.1, 1.25, .1, 11, [.3, .3, .32]); sign(q.x - e * q.rx * .1, 2.02, q.z - e * q.rz * .1, face(s, e), 9.8, 1.7, .2, 0, cell(FASCIAS), pick(NEON)); light(q.x - e * q.rx * 1.5, 2, q.z - e * q.rz * 1.5, pick(NEON), 14, 16, [-e * q.rx, 0, -e * q.rz]); }
    for (let i = 0; i < 3600; i++) { const x = rr(BOUNDS.x0, Math.min(BOUNDS.x1, sea - 30)), z = rr(BOUNDS.z0, BOUNDS.z1), w = Math.sin(x * .021 + seed % 7) + Math.sin(z * .026 + x * .011) + Math.sin(z * .06 - x * .043) * .6; if (w < (i % 9 ? .8 : -.6) || distToTrack(x, z) < 17.5 || !free(x, z, 0, 2, 2)) continue;
      if (city.rocks && i % 5) { if (i % 3) continue; const a = rnd() * 3, c = city.hill.map(v => v * rr(.7, 1)), k = rr(.6, 2.6); if (i % 2) { box(x, 0, z, a, k, k * 1.1, k * .8, 10, c); box(x + k * .4, k * 1.1, z, a + .4, k * .6, k * .6, k * .5, 10, c); } else { const g = [.16, .36, .17], h = 2 + k; box(x, 0, z, a, .32, h, .32, 10, g); for (const e of [-1, 1]) { const u = Math.cos(a) * e, v = -Math.sin(a) * e, y = h * (.4 + .12 * e); box(x + u * .75, y, z + v * .75, a, .5, .5, .26, 10, g); box(x + u * 1.1, y + .5, z + v * 1.1, a, .26, 1.1, .26, 10, g); } } continue; }
      prop(PROP.tree(i % 4, i % 7 ? leaf : 'green'), x, 0, z, rnd() * 6); if (i % 5 === 0) prop(PROP.hedge(i % 3, leaf), x + 3, -.4, z + 2, rnd() * 6); }
    for (let i = 0; i < 7; i++) { const x = rr(-60, 660), z = rr(-320, 540), y = rr(55, 130), c = pick([[.95, .16, .2], [.1, .42, .95], [1, .62, .08], [.5, .2, .85]]);       // hot-air balloons
      [2.4, 4.6, 6.4, 7.6, 8, 8, 7.2, 5.6, 3.2].forEach((r, j) => { box(x, y + 6 + j * 2, z, 0, r, 2, r * .62, 10, j % 3 === 1 ? [.96, .95, .92] : c); box(x, y + 6 + j * 2, z, 0, r * .62, 1.98, r, 10, j % 3 === 1 ? [.96, .95, .92] : c); }); box(x, y, z, 0, 1.3, 1.9, 1.3, 10, [.45, .28, .15]); for (const u of [-1.2, 1.2]) for (const v of [-1.2, 1.2]) box(x + u, y + 1.9, z + v, 0, .07, 4.4, .07, 11, [.3, .3, .3]); }
    for (let i = 0; i < 95; i++) { const a = rnd() * 6.2832, r = rr(700, 1350), w = rr(70, 190), x = 300 + Math.cos(a) * r, z = 105 + Math.sin(a) * r; if (x + w > BOUNDS.x0 && x - w < BOUNDS.x1 && z + w > BOUNDS.z0 && z - w < BOUNDS.z1 || x + w > sea - 60) continue;
      let y = 0, hw = w, hd = w * rr(.6, 1); const v = rr(.8, 1.15), yaw = rnd() * 3; for (let j = 0, m = 4 + Math.floor(rnd() * 4); j < m; j++) { const h = Math.round(rr(5, 6 + r * .016)); box(x + rr(-6, 6), y, z + rr(-6, 6), yaw, hw, h, hd, 10, city.hill.map(c => c * v * (.86 + j * .05))); y += h; hw *= rr(.68, .86); hd *= rr(.68, .86); } }
  }

  // ---------- trees, crowds and street clutter ----------
  const overhead = s => inTunnel(s) || inTunnel(s + 6) || inTunnel(s - 6);
  for (let s = 5; s < L - 5; s += 9) for (const side of [-1, 1]) {
    if (overhead(s)) continue; const roll = city.circuit ? 9 : rnd();
    if (roll < city.trees) { const q = spot(s + rr(-1.5, 1.5), side * 12.7); if (distToTrack(q.x, q.z) < 12) continue; prop(PROP.tree(Math.floor(rnd() * 4), rnd() < .85 ? leaf : 'green'), q.x, .14, q.z, Math.floor(rnd() * 4) * Math.PI / 2 + q.yaw); }
    else if (roll < city.trees + .16) { const q = spot(s, side * 13.9), n = 1 + Math.floor(rnd() * 3); for (let k = 0; k < n; k++) { const p = spot(s + k * 1.2, side * 13.9); prop(PROP.machine(Math.floor(rnd() * 4)), p.x, .14, p.z, face(s, side)); } light(q.x - side * q.rx, 1.5, q.z - side * q.rz, [.75, .92, 1], 7 * n, 10, [-side * q.rx, 0, -side * q.rz]); }
    else if (roll < city.trees + .24) { const q = spot(s, side * 13.4); prop(PROP.crates(Math.floor(rnd() * 5)), q.x, .14, q.z, face(s, side)); }
    else if (roll < city.trees + .32) { const q = spot(s, side * 12); prop(PROP.scooter(Math.floor(rnd() * 4)), q.x, .14, q.z, face(s, side) + rr(-.5, .5)); }
    else if (roll < city.trees + .38) { const q = spot(s, side * 12.8); prop(PROP.stall(Math.floor(rnd() * 3)), q.x, .14, q.z, face(s, side)); light(q.x - side * q.rx * 1.2, 1.9, q.z - side * q.rz * 1.2, [1, .5, .2], 16, 14); }
    else if (roll < city.trees + .5) { const q = spot(s, side * 11.2); prop(PROP.hedge(Math.floor(rnd() * 3), leaf), q.x, .14, q.z, q.yaw + Math.PI / 2); }
    const fans = city.circuit ? 0 : Math.abs(wrap(s + 70) - 70) < 75 ? 7 : rnd() < .3 ? 1 + Math.floor(rnd() * 5) : 0;       // the crowd gathers at the line
    for (let k = 0; k < fans; k++) { const q = spot(s + rr(-4, 4), side * rr(10.7, 11.9)); prop(PROP.person(Math.floor(rnd() * 40)), q.x, .14, q.z, face(s, side) + rr(-.5, .5)); }
  }

  // ---------- street lamps ----------
  for (let s = 12, k = 0; s < L - 10; s += 27, k++) {
    if (inTunnel(s) || city.circuit) continue;
    const e = k % 2 ? 1 : -1, b = spot(s, e * 10.5), t = spot(s, e * 9.9, 8.6), h = spot(s, e * 6.2, 9.1), cool = Math.sin(s * .0043) > city.cool, col = cool ? [.78, .9, 1] : [1, .69, .40];
    tube([b.x, 0, b.z], [b.x, 7.4, b.z], .13, .08, [4, 0], [.3, .3, .32]); tube([b.x, 7.4, b.z], [t.x, 8.6, t.z], .08, .07, [4, 0], [.3, .3, .32]); tube([t.x, 8.6, t.z], [h.x, 9.1, h.z], .07, .05, [4, 0], [.3, .3, .32]);
    box(h.x, 9.02, h.z, b.yaw, .55, .1, .2, 11, [.2, .2, .22]); box(h.x, 8.985, h.z, b.yaw, .46, .035, .15, 20, col.map(v => v * 26));
    light(h.x, 8.8, h.z, col, 135, 34, [0, -1, 0]); beam(h.x, 8.95, h.z, col.map(v => v * 4), [0, -1, 0], .82, 9.2);
  }

  // ---------- elevated expressway ----------
  if (VIADUCT[1]) {
    const [a, b] = VIADUCT, conc = [.5, .5, .52];
    sweep([[-13.4, 9.4], [-13.4, 11.2], [13.4, 11.2], [13.4, 9.4], [9, 8.7], [-9, 8.7], [-13.4, 9.4]], a, b, [3, 0], conc, 4);
    sweep([[-13.45, 9.9], [-13.45, 10.02]], a, b, [4, 7], [.2, .75, 1]); sweep([[13.45, 10.02], [13.45, 9.9]], a, b, [4, 7], [.2, .75, 1]);
    for (let s = a + 6, k = 0; s < b; s += 9, k++) {
      if (k % 2 === 0) for (const e of [-1, 1]) { const p = spot(s, e * 11.4); box(p.x, 0, p.z, p.yaw, .55, 9.2, .8, 10, [.6, .6, .62]); }
      for (const e of [-1, 1]) { const p = spot(s, e * 5.5), c = k % 7 === 3 ? [1, .3, .25] : [.72, 1, .9]; box(p.x, 8.58, p.z, p.yaw, .09, .08, 1.5, 20, c.map(v => v * 14)); light(p.x, 8.3, p.z, c, 60, 24, [0, -1, 0]); }
    }
  }

  // ---------- skybridges, gantries, chevrons, cables, lanterns ----------
  const bridges = first ? [150, 420, 905, 1105, 1690, 1930, 2210, 2520] : [], signsAt = first ? [300, 560, 1020, 1760, 2380] : [];
  if (!first) for (let s = 140, k = 0; s < L - 90; s += rr(95, 170), k++) if (s < VIADUCT[0] - 12 || s > VIADUCT[1] + 12) if (k % 2) signsAt.push(s); else if (!city.circuit) bridges.push(s);
  for (const s of bridges) { const p = spot(s, 0); const reach = p.half + WALK + 1.5; box(p.x, 10, p.z, p.yaw, reach, 4.2, 2.1, 1, pick(NEON)); box(p.x, 9.7, p.z, p.yaw, reach, .3, 2.3, 11, [.35, .35, .37]);
    for (let l = -12; l <= 12; l += 4) { const q = spot(s, l); box(q.x, 9.64, q.z, p.yaw, .8, .05, .08, 20, [9, 7.4, 5]); light(q.x, 9.3, q.z, [1, .82, .55], 24, 20, [0, -1, 0]); } }
  for (const [s, id] of [[0, 0], ...signsAt.map((s, i) => [s, 1 + i % 5])]) {
    const p = spot(s, 0), start = s === 0, y = start ? 6.4 : 6.9;
    for (const e of [-1, 1]) { const q = spot(s, e * 10.6); tube([q.x, 0, q.z], [q.x, y + 1.6, q.z], .17, .17, [4, 0], [.32, .32, .34]); }
    for (const dy of [-.2, 1.5]) { const u = spot(s, -10.6), v = spot(s, 10.6); tube([u.x, y + dy, u.z], [v.x, y + dy, v.z], .09, .09, [4, 0], [.32, .32, .34]); }
    if (!start && city.trees > .4 && rnd() < .7) { for (const e of [-1, 1]) { const q = spot(s + 14, e * 10.6); box(q.x, 0, q.z, p.yaw, .5, 9, .5, 10, [.95, .1, .06]); box(q.x, 0, q.z, p.yaw, .75, 1, .75, 10, [.05, .05, .06]); } const q = spot(s + 14, 0), x = q.half - HALF; box(q.x, 7.5, q.z, p.yaw, 11 + x, .75, .4, 10, [.95, .1, .06]); box(q.x, 9, q.z, p.yaw, 12.5 + x, .75, .6, 10, [.95, .1, .06]); box(q.x, 9.75, q.z, p.yaw, 13.5 + x, .5, .8, 10, [.05, .05, .06]); box(q.x, 8.25, q.z, p.yaw, .5, .75, .4, 10, [.95, .1, .06]); }   // a shrine gate over the street
    if (start) sign(p.x, y + .65, p.z, p.yaw + Math.PI, 17, 1.7, .3, 0, cell(BOARDS, 0), [1, 1, 1]); else for (const e of [-1, 1]) { const q = spot(s, e * 4.4); sign(q.x, y + .65, q.z, p.yaw + Math.PI, 6.6, 6.6 * 96 / 512 * 1.35, .18, 0, cell(BOARDS, id), [.7, .7, .7]); }
    for (const e of [-1, 0, 1]) { const q = spot(s - 1.5, e * 5); light(q.x, y, q.z, [.9, .95, 1], start ? 60 : 22, 22, [-p.tx, -.3, -p.tz]); }
  }
  for (let s = 0; s < L; s += 5) { const k = at(s).k; if (Math.abs(k) < .011) continue; const e = -Math.sign(k), q = spot(s, e * 10.02), side = Math.atan2(-e * q.rx - q.tx * .9, -e * q.rz - q.tz * .9);
    sign(q.x, 1.5, q.z, side, 2.6, .8, .1, 2, [0, 0, 1, 1], [1, .5, .1], k > 0 ? 1 : 0); light(q.x - e * q.rx, 1.4, q.z - e * q.rz, [1, .5, .12], 5, 11, [-e * q.rx, 0, -e * q.rz]); }
  for (let i = 0; i < city.flags; i++) {
    const s = rr(0, L); if (inTunnel(s)) continue; const y0 = rr(8.5, 15), y1 = y0 + rr(-2, 2), a = spot(s, -14.6, y0), b = spot(s + rr(-7, 7), 14.6, y1), sag = rr(.5, 1.6), red = i % 5 === 0; let prev = [a.x, a.y, a.z];
    for (let k = 1; k <= 12; k++) { const t = k / 12, p = [a.x + (b.x - a.x) * t, y0 + (y1 - y0) * t - sag * 4 * t * (1 - t), a.z + (b.z - a.z) * t]; tube(prev, p, .022, .022, [4, 0], [.1, .1, .1], 3); prev = p;
      if (red && k < 12) { box(p[0], p[1] - .62, p[2], s, .2, .5, .2, 20, [5.2, 1.05, .32]); if (k % 3 === 0) light(p[0], p[1] - .9, p[2], [1, .3, .12], 9, 16); } }
  }

  // the garage shot: a straight stretch of street with nothing overhead
  let garage = first && map.garage; for (let s = L * .3; !garage && s < L; s += 4) if (!inTunnel(s) && !inTunnel(s + 30) && [-20, 0, 20, 40].every(d => Math.abs(at(s + d).k) < .003) && bridges.every(b => Math.abs(b - s) > 26)) garage = s;
  const attr = a => new Float32Array(a);
  return { garage: garage || 80, land: city.land ?? (city.sea ? [.25, .25, .25] : null), sea, open: !!city.circuit, props: merge(props), beams, area: [Math.min(...track.X) - 45, Math.min(...track.Z) - 45, Math.max(...track.X) + 45, Math.max(...track.Z) + 45], boxes: attr(boxes), signs: attr(signs), lights, roads: attr(roads), mesh: { pos: attr(mesh.pos), nor: attr(mesh.nor), uv: attr(mesh.uv), mat: attr(mesh.mat), col: attr(mesh.col), idx: new Uint32Array(mesh.idx) } };
}

// ---------- light bake: a 3D grid of coloured light with its main direction, plus a fine map for the ground ----------
export const VOL = { cell: 4, step: 3.5, nx: 225, ny: 16, nz: 258 };
export const MAP = { nx: BOUNDS.x1 - BOUNDS.x0, nz: BOUNDS.z1 - BOUNDS.z0 };
/** Adds up a share of the lights. Runs in workers from its own source text, so it may only use its argument. */
async function bakeShare({ lights, height, BOUNDS, VOL, MAP, G, GX, GZ, progress }) {
  const tallAt = (x, z) => { const i = Math.floor((x - BOUNDS.x0) / G), j = Math.floor((z - BOUNDS.z0) / G); return i < 0 || j < 0 || i >= GX || j >= GZ ? 0 : height[j * GX + i]; };
  const { cell: C, step: S, nx, ny, nz } = VOL, n = nx * ny * nz, col = new Float32Array(n * 3), dir = new Float32Array(n * 3), map = new Float32Array(MAP.nx * MAP.nz * 3);
  const blocked = (l, x, y, z, d) => { const k = Math.floor((d - 4) / 2.5); for (let i = 0; i < k; i++) { const t = (2.2 + i * 2.5) / d; if (tallAt(l.x + (x - l.x) * t, l.z + (z - l.z) * t) > l.y + (y - l.y) * t) return true; } return false; };
  const fall = (l, dx, dy, dz, d2) => { const d = Math.sqrt(d2), q = d2 / (l.range * l.range), w = 1 - q * q, a = w * w / (d2 + 1.5), k = l.n[0] || l.n[1] || l.n[2] ? Math.max(0, .22 + .78 * (l.n[0] * dx + l.n[1] * dy + l.n[2] * dz) / (d + .01)) : .6; return a * k; };
  for (let q = 0; q < lights.length; q++) {
    const l = lights[q], R = l.range, R2 = R * R;
    const i0 = Math.max(0, Math.ceil((l.x - R - BOUNDS.x0) / C - .5)), i1 = Math.min(nx - 1, Math.floor((l.x + R - BOUNDS.x0) / C - .5)), k0 = Math.max(0, Math.ceil((l.z - R - BOUNDS.z0) / C - .5)), k1 = Math.min(nz - 1, Math.floor((l.z + R - BOUNDS.z0) / C - .5)), j0 = Math.max(0, Math.ceil((l.y - R) / S - .5)), j1 = Math.min(ny - 1, Math.floor((l.y + R) / S - .5));
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
      const x = BOUNDS.x0 + (i + .5) * C, z = BOUNDS.z0 + (k + .5) * C, h = tallAt(x, z);
      for (let j = j0; j <= j1; j++) {
        const y = (j + .5) * S; if (h > y) continue; const dx = x - l.x, dy = y - l.y, dz = z - l.z, d2 = dx * dx + dy * dy + dz * dz; if (d2 >= R2) continue;
        const e = fall(l, dx, dy, dz, d2), d = Math.sqrt(d2); if (d > 6 && blocked(l, x, y, z, d)) continue;
        const o = ((k * ny + j) * nx + i) * 3, lum = e * (l.r * .3 + l.g * .5 + l.b * .2) / (d + .01);
        col[o] += e * l.r; col[o + 1] += e * l.g; col[o + 2] += e * l.b; dir[o] -= dx * lum; dir[o + 1] -= dy * lum; dir[o + 2] -= dz * lum;
      }
    }
    const a0 = Math.max(0, Math.ceil(l.x - R - BOUNDS.x0)), a1 = Math.min(MAP.nx - 1, Math.floor(l.x + R - BOUNDS.x0)), b0 = Math.max(0, Math.ceil(l.z - R - BOUNDS.z0)), b1 = Math.min(MAP.nz - 1, Math.floor(l.z + R - BOUNDS.z0));
    for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) {
      const x = BOUNDS.x0 + a + .5, z = BOUNDS.z0 + b + .5, dx = x - l.x, dy = -l.y, dz = z - l.z, d2 = dx * dx + dy * dy + dz * dz; if (d2 >= R2) continue;
      const d = Math.sqrt(d2), e = fall(l, dx, dy, dz, d2) * l.y / (d + .01); if (e * (l.r + l.g + l.b) < .0015 || (d > 9 && blocked(l, x, 0, z, d))) continue;
      const o = (b * MAP.nx + a) * 3; map[o] += e * l.r; map[o + 1] += e * l.g; map[o + 2] += e * l.b;
    }
    if (q % 100 === 99) await progress(100);
  }
  return { col, dir, map };
}
/** Adds the shares together, then spreads light into cells buried in walls so filtering at facades does not pull in black. Also runs in a worker, where the shares arrive on ports straight from theirs. */
async function joinShares({ parts, ports, VOL }) {
  const got = parts ?? ports.map(p => new Promise(ok => { p.onmessage = e => ok(e.data); })), { nx, ny, nz } = VOL, { col, dir, map } = await got[0], add = (a, b) => { for (let i = 0; i < a.length; i++) a[i] += b[i]; };
  for (let p = 1; p < got.length; p++) { const b = await got[p]; add(col, b.col); add(dir, b.dir); add(map, b.map); }      // in order, as each arrives: float sums depend on it
  const src = new Float32Array(col.length), sd = new Float32Array(dir.length), near = [3, -3, nx * ny * 3, -nx * ny * 3];
  for (let pass = 0; pass < 2; pass++) { src.set(col); sd.set(dir);
    for (let k = 1; k < nz - 1; k++) for (let j = 0; j < ny; j++) for (let i = 1, o = ((k * ny + j) * nx + 1) * 3; i < nx - 1; i++, o += 3) { if (src[o] + src[o + 1] + src[o + 2] > 0) continue; let c = 0;
      for (let w = 0; w < 4; w++) { const p = o + near[w]; if (src[p] + src[p + 1] + src[p + 2] > 0) { c++; col[o] += src[p]; col[o + 1] += src[p + 1]; col[o + 2] += src[p + 2]; dir[o] += sd[p]; dir[o + 1] += sd[p + 1]; dir[o + 2] += sd[p + 2]; } }
      if (c) { col[o] /= c; col[o + 1] /= c; col[o + 2] /= c; dir[o] /= c; dir[o + 1] /= c; dir[o + 2] /= c; } } }
  return { col, dir, map };
}
/** Runs one of the two functions above in its own worker. A result goes to job.to if there is one; numbers posted on the way are progress. */
const inWorker = (all, fn, job, give, progress) => new Promise((ok, no) => {
  const url = URL.createObjectURL(new Blob([`const f = ${fn};onmessage = async e => { postMessage(0); const { to } = e.data, r = await f({ ...e.data, progress: n => postMessage(n) }), b = [r.col.buffer, r.dir.buffer, r.map.buffer]; if (to) { to.postMessage(r, b); postMessage({}); } else postMessage(r, b); };`], { type: 'text/javascript' })), w = new Worker(url), end = f => v => { URL.revokeObjectURL(url); f(v); };
  all.push(w); w.onmessage = e => typeof e.data === 'number' ? progress(e.data) : end(ok)(e.data); w.onerror = end(no); w.postMessage(job, give);
});
/** up is called once every worker is running: from then on the bake goes on however busy this thread is. */
export async function bakeLight(lights, progress = () => {}, up = () => {}) {
  const job = { height, BOUNDS, VOL, MAP, G, GX, GZ }, cores = Math.min(6, Math.max(1, (globalThis.navigator?.hardwareConcurrency ?? 2) - 2)), workers = []; let done = 0, waiting = cores + 1; const tick = n => { if (!n && !--waiting) up(); progress((done += n) / lights.length); };
  try {
    const links = Array.from({ length: cores }, () => new MessageChannel()), ports = links.map(l => l.port2), joined = inWorker(workers, joinShares, { ports, VOL }, ports, tick);      // no share passes through this thread, which is busy building the scene
    return (await Promise.all([joined, ...links.map(({ port1 }, c) => inWorker(workers, bakeShare, { ...job, to: port1, lights: lights.filter((_, i) => i % cores === c) }, [port1], tick))]))[0];
  }
  catch { done = 0; return joinShares({ parts: [await bakeShare({ ...job, lights, progress: n => { tick(n); return new Promise(r => setTimeout(r)); } })], VOL }); }     // no workers here: same sums on this thread
  finally { for (const w of workers) w.terminate(); }
}
