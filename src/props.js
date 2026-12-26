// Street life in blocks: trees, people, machines, clouds and air traffic. Data only, no three.js.
import { Vox, mesh, KIND as K } from './vox.js';

/** The same thing in blocks twice the size, for when it is far away. */
function half(v) { const o = new Vox(Math.ceil(v.nx / 2), Math.ceil(v.ny / 2), Math.ceil(v.nz / 2)); o.pal = v.pal; for (let z = 0; z < o.nz; z++) for (let y = 0; y < o.ny; y++) for (let x = 0; x < o.nx; x++) { const n = {}; let sum = 0, best = 0; for (let i = 0; i < 8; i++) { const c = v.get(x * 2 + (i & 1), y * 2 + (i >> 1 & 1), z * 2 + (i >> 2)); if (c) { sum++; n[c] = (n[c] ?? 0) + 1; if (!best || n[c] > n[best]) best = c; } } if (sum > 2) o.set(x, y, z, best); } return o; }
const both = (v, size) => { const h = half(v); return { ...mesh(v, size), far: mesh(h, size * 2, [v.nx / 4, 0, v.nz / 4]), tiny: mesh(half(h), size * 4, [v.nx / 8, 0, v.nz / 8]) }; };

const maker = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const LEAVES = { sakura: ['#ff9ecb', '#ffb7d9', '#f77fb6', '#ffd3e8'], green: ['#4fae3d', '#6cc644', '#3b9440', '#8bd450'], amber: ['#ff9a2e', '#ffb93d', '#f0702a', '#ffd257'], teal: ['#2fb8a0', '#46d1ad', '#24988f', '#7fe3bd'], palm: ['#3fae4a', '#63c452', '#2f9348', '#9bd957'], snow: ['#f4f8ff', '#dfe9f7', '#5c9a6a', '#ffffff'] };

function tree(seed, leaves) {
  const r = maker(seed), v = new Vox(16, 24, 16), bark = v.ink('#6b4a35'), dark = v.ink('#553a2b'), tones = leaves.map(c => v.ink(c, K.leaf)), h = 8 + Math.floor(r() * 3), blobs = [[8, h + 4, 8, 5.4 + r()]];
  for (let i = 0; i < 4; i++) { const a = i * 1.57 + r(), d = 2.6 + r() * 1.4; blobs.push([8 + Math.cos(a) * d, h + 1.5 + r() * 4, 8 + Math.sin(a) * d, 3 + r() * 1.2]); }
  for (let z = 0; z < 16; z++) for (let y = h - 3; y < 24; y++) for (let x = 0; x < 16; x++) { let d = 9; for (const [a, b, c, q] of blobs) { const e = x + .5 - a, f = (y + .5 - b) * 1.15, g = z + .5 - c; d = Math.min(d, Math.sqrt(e * e + f * f + g * g) / q); } if (d < .86 + r() * .2) v.set(x, y, z, tones[Math.min(3, Math.floor(r() * 3.2 + (y > h + 6 ? .9 : 0)))]); }
  for (let y = 0; y < h + 2; y++) v.box(7, y, 7, 2, 1, 2, r() < .4 ? dark : bark); v.box(6, 0, 7, 4, 1, 2, dark); v.box(7, 0, 6, 2, 1, 4, dark); v.box(5, h - 2, 7, 2, 1, 1, bark); v.box(9, h - 3, 8, 2, 1, 1, bark);
  return both(v, .3);
}
function palm(seed) {
  const r = maker(seed), v = new Vox(26, 34, 26), bark = v.ink('#a37a52'), ring = v.ink('#7d5a3b'), tones = LEAVES.palm.map(c => v.ink(c, K.leaf)), nut = v.ink('#6b4427'), h = 23 + Math.floor(r() * 5), lean = (r() - .5) * 5; let x = 12;
  for (let y = 0; y < h; y++) { x = 12 + Math.round(lean * (y / h) ** 2); v.box(x, y, 12, 2, 1, 2, y % 3 ? bark : ring); } v.box(11, 0, 11, 4, 1, 4, ring); v.box(x - 1, h - 1, 11, 4, 1, 4, nut);
  for (let i = 0; i < 8; i++) { const a = i * .785 + r() * .3, len = 9 + r() * 3, c = Math.cos(a), s = Math.sin(a), t = tones[i % 4]; for (let d = 0; d < len; d += .5) { const y = h + 1.8 * Math.sin(d / len * 2.2) - (d / len) ** 2 * 6.5, w = d < 2 || d > len - 1.5 ? 0 : 1; for (let k = -w; k <= w; k++) v.set(Math.round(x + .5 + c * d - s * k), Math.round(y - Math.abs(k) * .6), Math.round(12.5 + s * d + c * k), t); } }
  return both(v, .3);
}
const SKIN = ['#f3c9a5', '#d99e73', '#a86b43', '#6f452c', '#ffdcc0'], HAIR = ['#1c1a22', '#3a2618', '#e2b04a', '#ff5fa8', '#35c8ff', '#f4f4f8', '#7a4dff'], CLOTH = ['#ff3b4e', '#2f7dff', '#ffd23d', '#26c281', '#f5f7fa', '#2b2f3d', '#a24dff', '#ff8a2a', '#19d3e0', '#ff6fb5'];
function person(seed) {
  const r = maker(seed), v = new Vox(10, 20, 6), beat = K.person + seed % 8, ink = c => v.ink(c, beat), pick = a => a[Math.floor(r() * a.length)], skin = ink(pick(SKIN)), hair = ink(pick(HAIR)), top = ink(pick(CLOTH)), legs = ink(pick(CLOTH.slice(4))), shoe = ink('#e8ecf2'), eye = ink('#15151c'), up = r() < .45, prop = r();
  v.box(3, 0, 2, 2, 6, 2, legs); v.box(5, 0, 2, 2, 6, 2, legs); v.box(3, 0, 2, 4, 1, 3, shoe); v.box(3, 6, 2, 4, 6, 2, top); v.box(3, 12, 1, 4, 4, 4, skin); v.box(3, 15, 1, 4, 1, 4, hair); v.box(3, 13, 1, 4, 3, 1, hair); if (r() < .4) v.box(3, 9, 1, 4, 3, 1, ink(pick(CLOTH))); if (r() < .3) v.box(2, 16, 1, 6, 1, 5, hair);
  v.set(3, 13, 4, eye); v.set(6, 13, 4, eye); const arm = (x, raised) => raised ? (v.box(x, 10, 2, 1, 5, 2, top), v.box(x, 15, 2, 1, 2, 2, skin), prop < .55 && v.box(x, 17, 3, 1, 3, 1, v.ink(pick(['#ff4fd0', '#4ff4ff', '#b6ff4f']), K.light))) : (v.box(x, 8, 2, 1, 4, 2, top), v.box(x, 6, 2, 1, 2, 2, skin)); arm(2, up); arm(7, up && r() < .6);
  return both(v, .115);
}
function machine(hex) {
  const v = new Vox(9, 16, 7), body = v.ink(hex, K.gloss), dark = v.ink('#14161c'), lit = v.ink('#dff4ff', K.light); v.box(0, 0, 0, 9, 16, 6, body); v.box(1, 8, 5, 7, 7, 1, lit); v.box(1, 1, 5, 5, 3, 1, dark); v.box(7, 4, 5, 1, 3, 1, lit);
  const can = ['#ff3344', '#2f8dff', '#ffd23d', '#23c27a', '#ffffff']; for (let y = 0; y < 3; y++) for (let x = 0; x < 7; x += 2) v.box(1 + x, 8 + y * 2 + (y > 1 ? 1 : 0), 6, 1, 1, 1, v.ink(can[(x + y * 3) % 5], K.light)); return both(v, .125);
}
function crates(seed) { const r = maker(seed), v = new Vox(16, 14, 8), tones = ['#c98f4e', '#3f7fd0', '#d34a42', '#4caf6d'].map(c => v.ink(c)), dark = v.ink('#2a2320'); for (const [x, y] of [[0, 0], [8, 0], [r() < .5 ? 2 : 6, 6]]) { const c = tones[Math.floor(r() * 4)]; v.box(x, y, 0, 7, 6, 7, c); v.box(x + 1, y + 2, 6, 5, 2, 1, dark); v.box(x, y + 5, 1, 7, 1, 1, dark); } return both(v, .125); }
function scooter(hex) { const v = new Vox(6, 12, 18), c = v.ink(hex, K.gloss), k = v.ink('#17181d', K.rubber), s = v.ink('#2a2d36'), m = v.ink('#c2c8d2', K.metal), l = v.ink('#fff3cf', K.light), t = v.ink('#ff2030', K.light);
  v.box(2, 0, 0, 2, 4, 4, k); v.box(2, 0, 14, 2, 4, 4, k); v.box(1, 3, 1, 4, 4, 6, c); v.box(1, 7, 1, 4, 1, 7, s); v.box(1, 2, 7, 4, 1, 6, c); v.box(1, 3, 12, 4, 7, 2, c); v.box(0, 10, 12, 6, 1, 1, m); v.box(2, 8, 14, 2, 2, 1, l); v.box(2, 5, 0, 2, 1, 1, t); return both(v, .1); }
function stall(hex) { const v = new Vox(26, 24, 14), wood = v.ink('#9a643a'), dark = v.ink('#5d3a22'), cloth = v.ink(hex), pale = v.ink('#fff4e0'), lamp = v.ink('#ff5a2a', K.light), warm = v.ink('#ffcf7a', K.light);
  v.box(1, 0, 2, 24, 8, 9, wood); v.box(0, 8, 1, 26, 1, 12, dark); for (const x of [1, 24]) for (const z of [2, 11]) v.box(x, 9, z, 1, 11, 1, dark); for (let x = 0; x < 26; x++) { v.box(x, 20, 0, 1, 1, 14, x >> 1 & 1 ? cloth : pale); v.box(x, 21, 2, 1, 1, 10, x >> 1 & 1 ? cloth : pale); v.box(x, 18, 13, 1, 2, 1, x >> 1 & 1 ? cloth : pale); } for (const x of [3, 11, 19]) v.box(x, 14, 12, 3, 4, 2, lamp); v.box(3, 9, 5, 5, 3, 4, v.ink('#c9d0da', K.metal)); v.box(12, 9, 5, 8, 1, 4, warm); return both(v, .125); }
function tank() { const v = new Vox(8, 13, 8), c = v.ink('#b8683c'), d = v.ink('#7c4327'), m = v.ink('#4a4f5a'); for (let z = 0; z < 8; z++) for (let x = 0; x < 8; x++) { const q = Math.hypot(x - 3.5, z - 3.5); if (q < 4.2) { v.box(x, 4, z, 1, 6, 1, x + z & 1 ? c : d); if (q < 3) v.set(x, 10, z, d); if (q < 1.6) v.set(x, 11, z, m); } } for (const x of [1, 6]) for (const z of [1, 6]) v.box(x, 0, z, 1, 4, 1, m); return both(v, .5); }
function hedge(seed, leaves) { const r = maker(seed), v = new Vox(16, 8, 5), t = leaves.map(c => v.ink(c, K.leaf)), p = v.ink('#59616e'); v.box(0, 0, 0, 16, 3, 5, p); for (let z = 0; z < 5; z++) for (let x = 0; x < 16; x++) v.box(x, 3, z, 1, 1 + Math.floor(r() * 3 + (z > 0 && z < 4 ? 1 : 0)), 1, t[Math.floor(r() * 4)]); return both(v, .2); }
function hover(hex) { const v = new Vox(14, 9, 28), c = v.ink(hex, K.gloss), g = v.ink('#0b1220', K.glass), h = v.ink('#fff6d8', K.light), t = v.ink('#ff2030', K.light), u = v.ink('#38e8ff', K.light), k = v.ink('#1a1c24'); v.box(0, 2, 0, 14, 3, 28, c); v.box(2, 5, 6, 10, 3, 13, g); v.box(3, 8, 8, 8, 1, 8, c); v.box(1, 1, 2, 12, 1, 24, k); v.box(0, 3, 27, 3, 1, 1, h); v.box(11, 3, 27, 3, 1, 1, h); v.box(0, 3, 0, 14, 1, 1, t); for (const x of [1, 10]) for (const z of [3, 21]) v.box(x, 0, z, 3, 1, 4, u); return mesh(v, .24, undefined, true); }
function cloud(seed) { const r = maker(seed), v = new Vox(30, 9, 22), w = v.ink('#ffffff'), n = 6; for (let i = 0; i < n; i++) { const cx = 6 + r() * 18, cz = 5 + r() * 12, q = 3 + r() * 4.5; for (let z = 0; z < 22; z++) for (let y = 0; y < 9; y++) for (let x = 0; x < 30; x++) if (Math.hypot(x + .5 - cx, (y - 1) * (y < 1 ? 3 : 1.35), z + .5 - cz) < q) v.set(x, y, z, w); } return mesh(v, 9, undefined, true); }

const made = new Map(), once = (key, f) => made.get(key) ?? made.set(key, f()).get(key);
export const PROP = {
  tree: (n, leaf) => once('t' + n + leaf, () => leaf === 'palm' ? palm(n * 13 + 5) : tree(n * 13 + 5, LEAVES[leaf])), person: n => once('p' + n, () => person(n)), machine: n => once('m' + n, () => machine(['#e8313f', '#2b74e8', '#f2f5f8', '#19b58a'][n])), crates: n => once('c' + n, () => crates(n)), scooter: n => once('s' + n, () => scooter(['#ff4f8b', '#35c2ff', '#ffd23d', '#f4f6fa'][n])),
  stall: n => once('f' + n, () => stall(['#e5343f', '#2a62d8', '#1c9e78'][n])), tank: () => once('w', tank), hedge: (n, leaf) => once('h' + n + leaf, () => hedge(n + 40, LEAVES[leaf])),
};
export const SKY = { hover: () => ['#ff3f6b', '#ffd23d', '#37b6ff', '#f2f4f8'].map((c, i) => once('v' + i, () => hover(c))), cloud: () => [0, 1, 2, 3].map(i => once('k' + i, () => cloud(i * 7 + 2))) };

/** Merges placed props [{ m, x, y, z, yaw }] into one mesh per city block, so a whole street of them is a single draw. */
export function merge(list, size = 45) {
  const blocks = new Map(); for (const p of list) { const k = Math.floor(p.x / size) + ',' + Math.floor(p.z / size); (blocks.get(k) ?? blocks.set(k, []).get(k)).push(p); }
  const pack = ps => {
    let v = 0, n = 0; for (const { m } of ps) { v += m.pos.length / 3; n += m.idx.length; }
    const o = { pos: new Float32Array(v * 3), nor: new Int8Array(v * 4), col: new Uint8Array(v * 4), uv: new Uint16Array(v * 2), idx: new Uint32Array(n) }; let a = 0, b = 0;
    for (const { m, x, y, z, yaw } of ps) { const c = Math.cos(yaw), s = Math.sin(yaw), { pos, nor, idx } = m, P = o.pos, M = o.nor, I = o.idx, k = pos.length / 3; o.col.set(m.col, a * 4); o.uv.set(m.uv, a * 2);
      for (let i = 0, f = 0, g = 0, q = a * 3, w = a * 4; i < k; i++, f += 3, g += 4, q += 3, w += 4) { const px = pos[f], pz = pos[f + 2], nx = nor[g], nz = nor[g + 2]; P[q] = x + px * c + pz * s; P[q + 1] = y + pos[f + 1]; P[q + 2] = z - px * s + pz * c; M[w] = nx * c + nz * s; M[w + 1] = nor[g + 1]; M[w + 2] = nz * c - nx * s; M[w + 3] = nor[g + 3]; }
      for (let i = 0; i < idx.length; i++) I[b + i] = idx[i] + a; a += k; b += idx.length; }
    return o;
  };
  return [...blocks.values()].map(ps => ({ near: pack(ps), far: pack(ps.map(p => ({ ...p, m: p.m.far }))), tiny: pack(ps.map(p => ({ ...p, m: p.m.tiny }))) }));
}
