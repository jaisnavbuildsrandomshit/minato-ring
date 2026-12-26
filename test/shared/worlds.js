import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS } from '../../src/maps.js';
import { track, setTrack } from '../../src/track.js';
import { buildWorld } from '../../src/world.js';

/** Builds every map's surroundings one way round. Each direction is its own test file, so the two run side by side. */
export const worlds = rev => test(`every circuit${rev ? ' reversed' : ''} gets surroundings with a clear garage spot and lights`, () => {
  for (const m of MAPS) {
    setTrack(m, rev); const w = buildWorld(m, rev), boxes = w.boxes.length / 12, n = `${m.name}: ${w.lights.length} lights, ${boxes} boxes`;
    assert.ok(w.garage > 0 && w.garage < track.length); assert.ok(m.city.circuit ? w.lights.length > 150 && boxes > 1000 && w.props.length > 20 : w.lights.length > 1400 && boxes > 1500, n);
    assert.ok(w.beams.length > 10 && w.beams.every(b => [...b.p, ...b.c, ...b.d].every(Number.isFinite) && Math.abs(Math.hypot(b.d[0], b.d[1], b.d[2]) - 1) < 1e-6 && b.d[1] < 0 && b.p[1] > 5), `${m.name}: lamp beams hang above the street and point down`);
    assert.ok([w.boxes, w.signs, w.roads, w.mesh.pos].every(a => a.every(Number.isFinite)), m.name);
  }
});
