import test from 'node:test';
import assert from 'node:assert/strict';
import { tune, readSave, cleanLevels, cleanName, prize, PRICE, save, buy, levelsOf } from '../src/upgrades.js';
import { cleanState, cleanPlayer, cleanRace, cleanCode } from '../src/wire.js';
import { SPECS, Car, DT } from '../src/physics.js';

test('saved games survive damage and tampering', () => {
  for (const t of [null, '', '{', '[]', '7', '{"credits":-5,"up":{"kestrel":[9,"x",-1]}}', '{"credits":1e99,"up":[],"name":{}}']) { const s = readSave(t); assert.ok(s.credits >= 0 && s.credits <= 1e9); for (const l of Object.values(s.up)) assert.deepEqual(l, cleanLevels(l)); }
  assert.equal(readSave('{"credits":120}').credits, 120);
});
test('parts: cost credits, stop at the top level and make a better car', () => {
  save.credits = PRICE[0]; assert.ok(buy('vanta', 0)); assert.ok(!buy('vanta', 0)); assert.deepEqual(levelsOf('vanta'), [1, 0, 0, 0]);
  save.credits = 1e6; assert.ok(buy('vanta', 0) && buy('vanta', 0)); assert.ok(!buy('vanta', 0));
  const a = SPECS.vanta, b = tune(a, [3, 3, 3, 3]); assert.ok(b.power > a.power && b.mu > a.mu && b.mass < a.mass && b.tank > 1); assert.equal(tune(a, [3, 3, 3, 3]), b); assert.equal(tune(a, [0, 0, 0, 0]), a);
  assert.ok(prize(0, 3, 2700, 0) > prize(5, 3, 2700, 0));
});
test('messages from other players are cleaned', () => {
  assert.equal(cleanState([1, 2, 3, 4, 5, 6, NaN, 0]), null); assert.equal(cleanState('x'), null); assert.equal(cleanState([1]), null);
  assert.deepEqual(cleanState([9e9, 0, 0, 900, 0, 99, 4, 255]), [2000, 0, 0, 120, 0, 7, .7, 7]);
  const p = cleanPlayer({ name: 'a\u202e\n<b>' + 'x'.repeat(99), car: '__proto__', paint: 77, up: [4] }, 'id'); assert.ok(p.name.length <= 16 && !/[\n\u202e]/.test(p.name)); assert.equal(p.car, 'kestrel'); assert.equal(p.paint, 0);
  assert.equal(cleanName({}), ''); assert.deepEqual(cleanRace({ map: 'nope', laps: 900, rev: 1 }), { map: 'minato', laps: 3, rev: false, diff: 'medium' }); assert.equal(cleanCode(' ab-c12z '), 'ABC12');
});
test('a fully upgraded car is quicker, boosts longer and still drifts under control', () => {
  for (const [id, spec] of Object.entries(SPECS)) {
    const go = s => { const c = new Car(s); c.input.throttle = 1; let t = 0; while (c.speed < 50 && t < 60) { c.step(); t += DT; } c.input.boost = 1; let burn = 0; do { c.step(); burn += DT; } while (c.nitro && burn < 30); return [t, burn]; };
    const a = go(spec), b = go(tune(spec, [3, 3, 3, 3])); assert.ok(b[0] < a[0] * .96, `${id} 0-180 ${a[0]} ${b[0]}`); assert.ok(b[1] > a[1] * 1.1, `${id} burn ${a[1]} ${b[1]}`);
    const c = new Car(tune(spec, [3, 3, 3, 3])); c.vz = 30; c.input.throttle = 1; c.input.steer = 1; let peak = 0; for (let i = 0; i < 1.2 / DT; i++) { c.input.brake = i > .15 / DT && i < .3 / DT ? 1 : 0; c.step(); peak = Math.max(peak, Math.abs(Math.atan2(c.vx * -Math.cos(c.yaw) + c.vz * Math.sin(c.yaw), c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw)))); }
    assert.ok(peak > .35 && peak < 1.2, `${id} drift ${peak * 57.3}`); c.input.steer = 0; for (let i = 0; i < 1.5 / DT; i++) c.step(); assert.ok(Math.abs(c.yawRate) < .3, `${id} still turning ${c.yawRate}`);
  }
});
