import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { pack, unpack } from '../src/pack.js';

test('car packing is lossless', () => {
  for (const f of readdirSync('src/assets').filter(f => f.endsWith('.bin'))) {
    const bin = readFileSync('src/assets/' + f), meta = JSON.parse(readFileSync('src/assets/' + f.replace('.bin', '.json'))), { bytes, lods } = pack(bin, meta, () => true);
    const back = unpack(bytes, lods, (...a) => a);
    meta.lods.forEach((l, n) => { for (const [k, p] of Object.entries(l)) { const [pos, nor, ma, idx] = back[n][k]; assert.equal(idx.length, p.i);
      for (let i = 0; i < p.v; i++) { const o = p.vo + i * 12; for (let c = 0; c < 3; c++) if (pos[i * 4 + c] !== bin.readInt16LE(o + c * 2) || nor[i * 4 + c] !== bin.readInt8(o + 8 + c)) assert.fail(`${f} ${k} vertex ${i}`); if (ma[i * 2] !== bin[o + 6] || ma[i * 2 + 1] !== bin[o + 7]) assert.fail(`${f} ${k} material ${i}`); }
      for (let i = 0; i < p.i; i++) if (idx[i] !== (p.u32 ? bin.readUInt32LE(p.io + i * 4) : bin.readUInt16LE(p.io + i * 2))) assert.fail(`${f} ${k} index ${i}`); } });
    console.log(`${f}: ${(gzipSync(bin, { level: 9 }).length / 1e6).toFixed(2)} MB gzipped as is, ${(gzipSync(bytes, { level: 9 }).length / 1e6).toFixed(2)} MB packed`);
  }
});
