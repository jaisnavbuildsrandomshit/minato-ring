import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, gripOf } from '../src/maps.js';
import { track, setTrack, at, locate, HALF, WALK } from '../src/track.js';
import { learn, Driver } from '../src/ai.js';
import { BOUNDS } from '../src/world.js';
import { Car, SPECS, DT, hitWalls, hitCars, setRoad } from '../src/physics.js';

const routes = MAPS.flatMap(m => [[m, false], [m, true]]);
test('circuits: distinct, inside the city, streets apart, straight grid', () => {
  assert.equal(new Set(MAPS.map(m => m.id)).size, MAPS.length);
  for (const [m, rev] of routes) {
    setTrack(m, rev); const { N, ds, X, Z, K, W, length } = track, n = `${m.name}${rev ? ' reversed' : ''}`; let gap = 1e9, tight = 0;
    for (let i = 0; i < N; i++) {
      assert.ok(X[i] > BOUNDS.x0 + 40 && X[i] < BOUNDS.x1 - 40 && Z[i] > BOUNDS.z0 + 40 && Z[i] < BOUNDS.z1 - 40, `${n}: leaves the city`); tight = Math.max(tight, Math.abs(K[i]));
      for (let j = i + 4; j < N; j += 4) { const a = Math.min(j - i, N - j + i) * ds; if (a > 110) gap = Math.min(gap, Math.hypot(X[i] - X[j], Z[i] - Z[j]) - W[i] - W[j] - 2 * WALK); }
    }
    assert.ok(gap >= 8, `${n}: ${gap.toFixed(1)} m between the pavements of two streets`); assert.ok(1 / tight > 19, `${n}: radius ${(1 / tight).toFixed(0)}`); assert.ok(length > 1400);
    for (let s = -46; s < 20; s += 2) assert.ok(Math.abs(at(s).k) < .002, `${n}: grid bends at ${s}`);
  }
});

test('road width: HALF on the grid, wider in the tightest bend, no kinks, and a car can stand at the new edge', () => {
  for (const [m, rev] of routes) {
    setTrack(m, rev); const { N, ds, K, W } = track, n = `${m.name}${rev ? ' reversed' : ''}`;
    for (let s = m.id === 'canal' ? -20 : -56; s <= 0; s += 2) assert.ok(at(s).half < HALF + .25, `${n}: grid ${at(s).half.toFixed(1)} m wide at ${s}`);      // Canal Weave's grid straight is too short: its back rows stand where the last bend is still easing out
    let tight = 0; for (let i = 0; i < N; i++) { if (Math.abs(K[i]) > Math.abs(K[tight])) tight = i; assert.ok(Math.abs(W[(i + 1) % N] - W[i]) / ds < .3, `${n}: kink at ${i}`); }
    assert.ok(W[tight] > HALF + 1.5, `${n}: ${W[tight]} in the tightest bend`);
    for (const side of [-1, 1]) {
      const p = at(tight * ds), lat = side * (p.half - 1.6), car = new Car(SPECS.kestrel, p.x - p.tz * lat, p.z + p.tx * lat, Math.atan2(p.tx, p.tz));
      assert.equal(hitWalls(car, locate), 0); assert.ok(Math.abs(locate(car.x, car.z).lat - lat) < .05, `${n}: pushed off the new edge`);
    }
  }
});

test('rivals finish a lap of every circuit both ways', () => {
  const ids = Object.keys(SPECS), out = [];
  for (const [m, rev] of routes) {
    setTrack(m, rev); setRoad(gripOf(m)); learn(); let knocks = 0;
    const field = ids.map((id, i) => { const p = at(-9 - i * 9), lat = i % 2 ? 3 : -3, car = new Car(SPECS[id], p.x - p.tz * lat, p.z + p.tx * lat, Math.atan2(p.tx, p.tz)); return { car, d: new Driver(car, { seed: 11 + i * 7 }), s: at(-9 - i * 9), hint: -1, run: -9 - i * 9, last: track.length - 9 - i * 9, time: 0 }; }), all = field.map(f => f.car);
    let t = 0; for (; t < 240 && field.some(f => !f.time); t += DT) {
      const think = Math.round(t / DT) % 2 === 0;
      for (const f of field) { if (think) f.d.update(DT * 2, all); f.car.step(); if (hitWalls(f.car, (x, z) => locate(x, z, f.hint)) > 4) knocks++; const q = locate(f.car.x, f.car.z, f.hint); f.hint = q.i; let e = q.s - f.last; if (e < -track.length / 2) e += track.length; if (e > track.length / 2) e -= track.length; f.last = q.s; f.run += e; if (!f.time && f.run > track.length) f.time = t; }
      for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) hitCars(all[i], all[j]);
    }
    out.push(`${m.name}${rev ? ' reversed' : ''}: ${track.length.toFixed(0)} m, best ${Math.min(...field.map(f => f.time || 999)).toFixed(0)} s, last ${Math.max(...field.map(f => f.time || 999)).toFixed(0)} s, hard knocks ${knocks}`);
    assert.ok(field.every(f => f.time), out.at(-1));
  }
  console.log(out.join('\n'));
});
