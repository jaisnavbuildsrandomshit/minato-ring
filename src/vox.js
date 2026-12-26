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
  const P = [], N = [], C = [], U = [], I = [], dim = [v.nx, v.ny, v.nz], org = [ox, oy, oz], E = .02, p = [0, 0, 0], nn = [0, 0, 0];     // E: faces overlap a hair so no gaps show between them
  // the cells with an empty border all round, so a neighbour is one step away and never outside
  const X = v.nx + 2, XY = X * (v.ny + 2), step = [1, X, XY], first = 1 + X + XY, D = new Uint8Array(XY * (v.nz + 2)); for (let z = 0, i = 0; z < v.nz; z++) for (let y = 0; y < v.ny; y++, i += v.nx) D.set(v.d.subarray(i, i + v.nx), first + z * XY + y * X);
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3, c = (a + 2) % 3, B = dim[b], W = dim[c], A = step[a], J = step[b], K = step[c], mask = new Int32Array(B * W);
    for (const s of [1, -1]) for (let i = 0; i < dim[a]; i++) {
      let any = 0;
      for (let k = 0; k < W; k++) for (let j = 0, q = first + i * A + k * K; j < B; j++, q += J) {
        const id = D[q], r = q + s * A; let key = 0;
        if (id && !D[r]) if (plain) key = id | 0xff00; else { key = id; for (let n = 0; n < 4; n++) { const dj = n & 1 ? J : -J, dk = n & 2 ? K : -K, e = D[r + dj] ? 1 : 0, f = D[r + dk] ? 1 : 0; key |= (e & f ? 0 : 3 - e - f - (D[r + dj + dk] ? 1 : 0)) << 8 + n * 2; } }
        mask[k * B + j] = key; any |= key;
      }
      if (any) for (let k = 0; k < W; k++) for (let j = 0; j < B;) {
        const key = mask[k * B + j]; if (!key) { j++; continue; }
        const s0 = key >> 8 & 3, s1 = key >> 10 & 3, s2 = key >> 12 & 3, s3 = key >> 14 & 3; let w = 1, h = 1;
        if (s0 === s1 && s0 === s2 && s0 === s3) { while (j + w < B && mask[k * B + j + w] === key) w++; grow: for (; k + h < W; h++) for (let x = 0; x < w; x++) if (mask[(k + h) * B + j + x] !== key) break grow; }
        for (let y = 0; y < h; y++) mask.fill(0, (k + y) * B + j, (k + y) * B + j + w);
        const base = P.length / 3, col = v.pal[key & 255]; nn[a] = s * 127; nn[b] = nn[c] = 0;
        for (let n = 0; n < 4; n++) { const x = n & 1, y = n >> 1; p[a] = i + (s > 0 ? 1 : 0); p[b] = j + (x ? w + E : -E); p[c] = k + (y ? h + E : -E); P.push((p[0] - org[0]) * size, (p[1] - org[1]) * size, (p[2] - org[2]) * size); N.push(nn[0], nn[1], nn[2], 42 * (key >> 8 + n * 2 & 3) + 1); C.push(col[0], col[1], col[2], col[3]); U.push(j + x * w, k + y * h); }
        const t = s0 + s3 > s1 + s2 ? 3 : 2, o = s0 + s3 > s1 + s2 ? 0 : 1; if (s > 0) I.push(base, base + 1, base + t, base + o, base + 3, base + 2); else I.push(base, base + t, base + 1, base + o, base + 2, base + 3);
        j += w;
      }
    }
  }
  return { pos: new Float32Array(P), nor: new Int8Array(N), col: new Uint8Array(C), uv: new Uint16Array(U), idx: new Uint32Array(I) };
}

/** Mirrors everything that is placed, or puts it back, by turning one row of each matrix over. The renderer's unmoving meshes share the scene's matrix, so their lists are passed over. */
export function upsideDown(o) { const e = o.matrixWorld.elements; e[1] = -e[1]; e[5] = -e[5]; e[9] = -e[9]; e[13] = -e[13]; for (const c of o.children) if (!c.still) upsideDown(c); }
