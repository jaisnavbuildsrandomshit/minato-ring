// Text to bytes, natively where the browser can.
export const bytesOf = s => Uint8Array.fromBase64?.(s) ?? Uint8Array.from(atob(s), c => c.charCodeAt(0));

// Lossless car packing: neighbouring vertices are alike, so store differences, one byte plane per field, then gzip.
const zig = d => d << 1 ^ d >> 31, zag = z => z >>> 1 ^ -(z & 1);

/** Build time. Returns { bytes, lods } where lods hold only counts; parts are laid out in that order. */
export function pack(bin, meta, keep) {
  const src = new DataView(bin.buffer, bin.byteOffset, bin.byteLength), out = [], lods = meta.lods.map(l => Object.fromEntries(Object.entries(l).filter(([k]) => keep(k)).map(([k, p]) => {
    for (let c = 0; c < 3; c++) { const lo = new Uint8Array(p.v), hi = new Uint8Array(p.v); let last = 0; for (let i = 0; i < p.v; i++) { const n = src.getInt16(p.vo + i * 12 + c * 2, true), z = zig(n - last << 16 >> 16); last = n; lo[i] = z; hi[i] = z >> 8; } out.push(lo, hi); }
    for (const c of [6, 7, 8, 9, 10]) { const a = new Uint8Array(p.v); let last = 0; for (let i = 0; i < p.v; i++) { const n = src.getUint8(p.vo + i * 12 + c); a[i] = n - last; last = n; } out.push(a); }
    const planes = [0, 1, 2].map(() => new Uint8Array(p.i)); let top = 0; for (let i = 0; i < p.i; i++) { const n = p.u32 ? src.getUint32(p.io + i * 4, true) : src.getUint16(p.io + i * 2, true), z = top - n; if (z < 0) throw new Error('index order'); if (!z) top++; planes.forEach((a, b) => { a[i] = z >> b * 8; }); } out.push(...planes);
    return [k, [p.v, p.i]];
  }))); let n = 0; for (const a of out) n += a.length; const bytes = new Uint8Array(n); n = 0; for (const a of out) { bytes.set(a, n); n += a.length; } return { bytes, lods };
}

/** Run time. Calls make(pos, nor, matAo, index) for every part and returns the same tree. */
export function unpack(bytes, lods, make) {
  let o = 0; const plane = n => bytes.subarray(o, o += n);
  return lods.map(l => Object.fromEntries(Object.entries(l).map(([k, [v, n]]) => {
    const pos = new Int16Array(v * 4), nor = new Int8Array(v * 4), ma = new Uint8Array(v * 2);
    for (let c = 0; c < 3; c++) { const lo = plane(v), hi = plane(v); let last = 0; for (let i = 0; i < v; i++) pos[i * 4 + c] = last = last + zag(lo[i] | hi[i] << 8) << 16 >> 16; }
    for (let c = 0; c < 5; c++) { const a = plane(v); let last = 0; for (let i = 0; i < v; i++) { last = last + a[i] & 255; if (c < 2) ma[i * 2 + c] = last; else nor[i * 4 + c - 2] = last; } }
    const a = plane(n), b = plane(n), c = plane(n), idx = v > 65535 ? new Uint32Array(n) : new Uint16Array(n); let top = 0; for (let i = 0; i < n; i++) { const z = a[i] | b[i] << 8 | c[i] << 16; idx[i] = top - z; if (!z) top++; }
    return [k, make(pos, nor, ma, idx)];
  })));
}
