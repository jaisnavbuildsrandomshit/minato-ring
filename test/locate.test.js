import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS } from '../src/maps.js';
import { track, setTrack, locate } from '../src/track.js';

test('the nearest sample found through the grid is the one a full search finds', () => {
  let s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (const m of [MAPS[0], MAPS[1]]) { setTrack(m, m !== MAPS[0]);
    for (let n = 0; n < 3000; n++) { const x = -900 + rnd() * 2400, z = -1200 + rnd() * 2600; let best = Infinity, b = 0; for (let i = 0; i < track.N; i++) { const d = (track.X[i] - x) ** 2 + (track.Z[i] - z) ** 2; if (d < best) { best = d; b = i; } } assert.equal(locate(x, z).i, b, `${m.name} ${x} ${z}`); } }
});
