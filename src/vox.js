// Block models: a small grid of coloured cells, turned into as few flat faces as possible, with corner shading baked in.
// kind of a cell: how its surface behaves in the shader. 20..27 are people, who bob in time with their number.
export const KIND = { matte: 0, paint: 1, accent: 2, glass: 3, metal: 4, head: 5, tail: 6, signal: 7, glow: 8, rubber: 9, gloss: 10, light: 11, leaf: 12, person: 20 };

const hexes = new Map(), rgb = hex => hexes.get(hex) ?? hexes.set(hex, [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))).get(hex);

export class Vox {
  constructor(nx, ny, nz) { this.nx = nx; this.ny = ny; this.nz = nz; this.d = new Uint8Array(nx * ny * nz); this.pal = [null]; this.ids = new Map(); }
  /** Palette entry for a colour and kind. */
  ink(hex, kind = 0) { const k = hex + kind; if (!this.ids.has(k)) { this.ids.set(k, this.pal.length); this.pal.push([...rgb(hex), kind]); } return this.ids.get(k); }
  get(x, y, z) { return x < 0 || y < 0 || z < 0 || x >= this.nx || y >= this.ny || z >= this.nz ? 0 : this.d[(z * this.ny + y) * this.nx + x]; }
  set(x, y, z, c) { if (x >= 0 && y >= 0 && z >= 0 && x < this.nx && y < this.ny && z < this.nz) this.d[(z * this.ny + y) * this.nx + x] = c; }
  box(x, y, z, w, h, l, c) { for (let k = z; k < z + l; k++) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, k, c); return this; }
}

/** Faces of a block model: pos (metres), nor + corner shade, col + kind, uv in cells. org is the cell that sits at the origin. plain: no corner shade, so far fewer faces. */
export function mesh(v, size, [ox, oy, oz] = [v.nx / 2, 0, v.nz / 2], plain = false) {
  const P = [], N = [], C = [], U = [], I = [], dim = [v.nx, v.ny, v.nz], org = [ox, oy, oz], E = .02;     // E: faces overlap a hair so no gaps show between them
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3, c = (a + 2) % 3, B = dim[b], W = dim[c], mask = new Int32Array(B * W), q = [0, 0, 0], at = (i, j, k) => { q[a] = i; q[b] = j; q[c] = k; return v.get(q[0], q[1], q[2]); };
    for (const s of [1, -1]) for (let i = 0; i < dim[a]; i++) {
      for (let k = 0; k < W; k++) for (let j = 0; j < B; j++) {
        const id = at(i, j, k); let key = 0;
        if (id && !at(i + s, j, k)) if (plain) key = id | 0xff00; else { key = id; for (let n = 0; n < 4; n++) { const dj = n & 1 ? 1 : -1, dk = n & 2 ? 1 : -1, e = !!at(i + s, j + dj, k), f = !!at(i + s, j, k + dk); key |= (e && f ? 0 : 3 - e - f - !!at(i + s, j + dj, k + dk)) << 8 + n * 2; } }
        mask[k * B + j] = key;
      }
      for (let k = 0; k < W; k++) for (let j = 0; j < B;) {
        const key = mask[k * B + j]; if (!key) { j++; continue; }
        const sh = [0, 1, 2, 3].map(n => key >> 8 + n * 2 & 3), flat = sh.every(x => x === sh[0]); let w = 1, h = 1;
        if (flat) { while (j + w < B && mask[k * B + j + w] === key) w++; grow: for (; k + h < W; h++) for (let x = 0; x < w; x++) if (mask[(k + h) * B + j + x] !== key) break grow; }
        for (let y = 0; y < h; y++) mask.fill(0, (k + y) * B + j, (k + y) * B + j + w);
        const base = P.length / 3, col = v.pal[key & 255];
        for (let n = 0; n < 4; n++) { const x = n & 1, y = n >> 1, p = [0, 0, 0]; p[a] = i + (s > 0 ? 1 : 0); p[b] = j + (x ? w + E : -E); p[c] = k + (y ? h + E : -E); P.push((p[0] - org[0]) * size, (p[1] - org[1]) * size, (p[2] - org[2]) * size); const nn = [0, 0, 0]; nn[a] = s * 127; N.push(...nn, 42 * sh[n] + 1); C.push(...col); U.push(j + x * w, k + y * h); }
        const turn = sh[0] + sh[3] > sh[1] + sh[2] ? [0, 1, 3, 0, 3, 2] : [0, 1, 2, 1, 3, 2]; for (let t = 0; t < 6; t += 3) I.push(base + turn[t], base + turn[t + (s > 0 ? 1 : 2)], base + turn[t + (s > 0 ? 2 : 1)]);
        j += w;
      }
    }
  }
  return { pos: new Float32Array(P), nor: new Int8Array(N), col: new Uint8Array(C), uv: new Uint16Array(U), idx: new Uint32Array(I) };
}

/** Mirrors everything that is placed, or puts it back, by turning one row of each matrix over. The renderer's unmoving meshes share the scene's matrix, so their lists are passed over. */
export function upsideDown(o) { const e = o.matrixWorld.elements; e[1] = -e[1]; e[5] = -e[5]; e[9] = -e[9]; e[13] = -e[13]; for (const c of o.children) if (!c.still) upsideDown(c); }
