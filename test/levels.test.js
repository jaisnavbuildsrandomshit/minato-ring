import test from 'node:test';
import assert from 'node:assert/strict';
import { DIFFS, diffOf, PACE, cleanLevels, tune, prize } from '../src/upgrades.js';
import { cleanRace } from '../src/wire.js';
import { mapById, gripOf } from '../src/maps.js';
import { track, setTrack, at, locate } from '../src/track.js';
import { learn, Driver } from '../src/ai.js';
import { Car, SPECS, DT, hitWalls, hitCars, setRoad } from '../src/physics.js';

test('a race keeps the four difficulties and turns junk into Medium', () => {
  assert.deepEqual(DIFFS.map(d => d.id), ['easy', 'medium', 'hard', 'insane']);
  for (const d of DIFFS) assert.equal(cleanRace({ diff: d.id }).diff, d.id);
  for (const junk of [undefined, null, 0, 2, '__proto__', 'constructor', 'Hard', 'x'.repeat(1e5), {}, ['hard']]) assert.equal(cleanRace({ diff: junk }).diff, 'medium');
  assert.equal(cleanRace(null).diff, 'medium');
});
test('every difficulty names a real pace and valid parts, and pays more than the one below', () => {
  DIFFS.forEach((d, i) => { assert.ok(d.pace > .5 && d.pace < 1.2); assert.deepEqual(cleanLevels(d.up), d.up); if (i) { assert.ok(d.pace > DIFFS[i - 1].pace); assert.ok(prize(0, 3, 2700, 0, d.id) > prize(0, 3, 2700, 0, DIFFS[i - 1].id)); } });
  assert.equal(prize(0, 3, 2700, 0, 'junk'), prize(0, 3, 2700, 0, 'medium'));
});

// The five rivals as main.js lines them up (cars, grid places, seeds), one lap; the winner's time.
function winner(diff) {
  const d = diffOf(diff), field = ['ronin', 'comet', 'vanta', 'mako', 'dune'].map((id, i) => {
    const s = -9 - i * 9, p = at(s), lat = i % 2 ? 3 : -3, car = new Car(tune(SPECS[id], d.up), p.x - p.tz * lat, p.z + p.tx * lat, Math.atan2(p.tx, p.tz)), driver = new Driver(car, { seed: 11 + i * 7 });
    driver.pace = PACE[i] * d.pace; return { car, driver, hint: -1, run: s, last: track.length + s, time: 0 };
  }), all = field.map(f => f.car);
  let t = 0; for (let n = 0; t < 240 && field.some(f => !f.time); t += DT, n++) {
    for (const f of field) { if (n % 2 === 0) f.driver.update(DT * 2, all); f.car.step(); hitWalls(f.car, (x, z) => locate(x, z, f.hint)); const q = locate(f.car.x, f.car.z, f.hint); f.hint = q.i; let e = q.s - f.last; if (e < -track.length / 2) e += track.length; if (e > track.length / 2) e -= track.length; f.last = q.s; f.run += e; if (!f.time && f.run > track.length) f.time = t; }
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) hitCars(all[i], all[j]);
  }
  assert.ok(field.every(f => f.time), `${diff}: a rival never finished`);
  return Math.min(...field.map(f => f.time));
}
test('every difficulty finishes and each one up wins in less time', () => {
  for (const id of ['minato', 'lantern', 'redrock', 'highbank']) {
    const m = mapById(id); assert.equal(m.id, id); setTrack(m, false); setRoad(gripOf(m)); learn();
    const times = DIFFS.map(d => winner(d.id)); console.log(`${id}: ${DIFFS.map((d, i) => `${d.name} ${times[i].toFixed(2)} s`).join(', ')}`);
    for (let i = 1; i < times.length; i++) assert.ok(times[i] < times[i - 1], `${id}: ${DIFFS[i].name} is no faster`);
  }
});
