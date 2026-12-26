import test from 'node:test';
import assert from 'node:assert/strict';
import { Car, SPECS, DT, hitWalls, hitCars, wakeOf, gripAt, setRoad } from '../src/physics.js';
import { Driver, line, brakeCue } from '../src/ai.js';
import { HALF, track, at, locate } from '../src/track.js';

const cars = Object.entries(SPECS);
const HZ = Math.round(1 / DT);
const wallDist = () => { let hint = -1; return (x, z) => { const r = locate(x, z, hint); hint = r.i; return r; }; };
const run = (car, seconds, input) => { Object.assign(car.input, input); for (let i = 0; i < seconds * HZ; i++) car.step(); };
const finite = c => [c.x, c.z, c.yaw, c.vx, c.vz, c.yawRate, c.speed, c.rpm, c.steerAngle, c.pitch, c.roll, c.heave, c.boost,
  ...c.wheels.flatMap(w => [w.spin, w.steer, w.slide])].every(Number.isFinite);

const rolling = (spec, v) => { const c = new Car(spec); c.vz = c.speed = v; return c; };
const pace = c => Math.hypot(c.vx, c.vz);
/** Angle between nose and path in degrees, positive when the nose points right of the path. */
const slip = c => Math.atan2(Math.sin(Math.atan2(c.vx, c.vz) - c.yaw), Math.cos(Math.atan2(c.vx, c.vz) - c.yaw)) * 180 / Math.PI;

test('steering sign: +1 turns right (yaw falls, lat rises)', () => {
  const p = at(0), car = new Car(SPECS.kestrel, p.x, p.z, Math.atan2(p.tx, p.tz)); car.vx = p.tx * 20; car.vz = p.tz * 20;
  const yaw = car.yaw, lat = locate(car.x, car.z).lat; run(car, 1, { steer: 1, throttle: .2 });
  assert.ok(car.yaw < yaw - .4); assert.ok(locate(car.x, car.z).lat > lat + 1);
});

// Targets come from published road tests of cars like these (Comet has the power for its weight of a LaFerrari): 911 Turbo S 100-0 in 30.0 m, McLaren 570S 32.2 m, 720S 200-0 in 115 m, 911 GT3 1.12 g, GT3 RS 400 m in 10.7 s.
const stopFrom = (spec, kmh) => { const c = rolling(spec, kmh / 3.6); c.input.brake = 1; let n = 0; while (c.speed > .3 && n++ < 9999) c.step(); return c.z; };
const corner = (spec, kmh, input = { throttle: .3 }) => { const c = rolling(spec, kmh / 3.6); run(c, .5, { steer: 1, ...input }); return Math.abs(c.yawRate) * pace(c) / 9.81; };
test('road test: acceleration, top speed, brakes and reverse match real cars', () => {
  for (const [id, spec] of cars) {
    const car = new Car(spec); let t100 = 0, t200 = 0, t400 = 0; car.input.throttle = 1;
    for (let i = 1; i <= 90 * HZ; i++) { car.step(); if (!t100 && car.speed >= 100 / 3.6) t100 = i * DT; if (!t200 && car.speed >= 200 / 3.6) t200 = i * DT; if (!t400 && car.z >= 402) t400 = i * DT; }
    const top = car.speed * 3.6, a = stopFrom(spec, 100), b = stopFrom(spec, 200), g = corner(spec, 70), g2 = corner(spec, 200);
    console.log(`${id}: 0-100 ${t100.toFixed(2)} s, 0-200 ${t200.toFixed(1)} s, 400 m ${t400.toFixed(1)} s, top ${top.toFixed(0)} km/h, stops from 100 in ${a.toFixed(0)} m, from 200 in ${b.toFixed(0)} m, corners at ${g.toFixed(2)} g, ${g2.toFixed(2)} g at 200`);
    assert.ok(t100 > 2.3 && t100 < 3.7, id); assert.ok(t200 > 6.2 && t200 < 11.5, id); assert.ok(t400 > 9.4 && t400 < 11.8, id); assert.ok(top > 290 && top < 350, id);
    assert.ok(a > 28 && a < 37, `${id} ${a}`); assert.ok(b > 98 && b < 138, `${id} ${b}`); assert.ok(g > .95 && g < 1.3, `${id} ${g}`); assert.ok(g2 > g && g2 < 1.75, `${id} ${g2}`);
    assert.ok(Math.abs(car.x) < 1e-6 && Math.abs(car.yaw) < 1e-9, `${id} runs straight`);
    const c = new Car(spec); run(c, 3, { brake: 1 }); assert.ok(c.speed < -5 && c.speed > -15, `${id} reverses`); run(c, 3, { brake: 0, throttle: 1 }); assert.ok(c.speed > 5, `${id} drives off again`);
  }
});

test('one tyre does everything: braking and power both take grip from cornering, and no mix beats the limit', () => {
  for (const [id, spec] of cars) for (const v of [60, 110, 180]) {
    const free = corner(spec, v, { throttle: 0 }), braked = corner(spec, v, { throttle: 0, brake: 1 }); assert.ok(braked < free * .85, `${id} ${v}: ${braked} ${free}`); if (v < 100) assert.ok(corner(spec, v, { throttle: 1 }) < free * .97, `${id} ${v}: power pushes wide`);
    for (const [steer, throttle, brake, handbrake] of [[1, 0, 1, 0], [1, 1, 0, 0], [.6, 0, 1, 0], [1, 1, 0, 1], [0, 0, 1, 0]]) {
      const c = rolling(spec, v / 3.6); Object.assign(c.input, { steer, throttle, brake, handbrake }); let most = 0;
      for (let i = 0; i < 1.5 * HZ && pace(c) > 6; i++) { const x = c.vx, z = c.vz, lim = 1.15 * gripAt(spec, pace(c)) + .5 * pace(c) ** 2 / spec.mass * 1.3 + .4; c.step(); most = Math.max(most, Math.hypot(c.vx - x, c.vz - z) / DT / lim); }
      assert.ok(most < 1.02, `${id} ${v} ${steer}/${throttle}/${brake}/${handbrake}: ${most.toFixed(2)} of the tyres`);
    }
  }
});

test('rain: a wet road stops longer and corners slower', () => {
  const s = SPECS.kestrel, a = stopFrom(s, 100), g = corner(s, 70); setRoad(.8); const b = stopFrom(s, 100), h = corner(s, 70); setRoad(1); assert.ok(b > a * 1.18 && b < a * 1.35, `${a} ${b}`); assert.ok(h < g * .85, `${g} ${h}`);
});

test('steering answers quickly, holds a steady line and straightens without a wobble', () => {
  for (const [id, spec] of cars) for (const v of [15, 30, 45, 65]) for (const side of [1, -1]) {
    const c = rolling(spec, v), at = `${id} ${v} ${side}`; run(c, .5, { steer: side, throttle: .4 }); assert.ok(-side * c.yawRate > .75 * c.maxTurn, `${at}: slow to turn, ${c.yawRate} of ${c.maxTurn}`);
    run(c, .75, {}); assert.ok(Math.abs(slip(c)) < 9, `${at}: slides ${slip(c)}`); assert.ok(pace(c) > v * .85, `${at}: scrubs to ${pace(c)}`);
    run(c, .5, { steer: 0 }); let worst = 0; for (let i = 0; i < HZ; i++) { c.step(); worst = Math.max(worst, Math.abs(c.yawRate)); } assert.ok(worst < .06, `${at}: wobble ${worst}`);
  }
});

test('hands off, the car keeps its lane on a straight; bends are the driver\'s job', () => {
  const a = rolling(SPECS.kestrel, 30), b = rolling(SPECS.kestrel, 30); a.guide = .1; run(a, .7, { throttle: .5 }); assert.ok(a.yaw < -.03); b.guide = .2; run(b, .8, { throttle: .3, steer: -1 }); assert.ok(b.yaw > .15);
  const c = rolling(SPECS.kestrel, 40); c.guide = 9; run(c, .8, { throttle: .5 }); assert.ok(Math.abs(c.yawRate) * pace(c) < .4 * gripAt(c.spec, 40), 'never steers a bend by itself');
});

test('a hard knock never leaves the car spinning', () => {
  for (const [id, spec] of cars) for (const kick of [4, -6]) { const c = rolling(spec, 35); c.yaw = Math.sign(kick) * 1.2; c.yawRate = kick; run(c, 4, { throttle: .4 }); assert.ok(Math.abs(slip(c)) < 6 && Math.abs(c.yawRate) < .3, `${id}: ${slip(c)} ${c.yawRate}`); }
});

test('drift: a throttle tap, a brake tap or the drift key starts it, steering sets the angle, letting go ends it', () => {
  const enter = { gas: [{ throttle: 0 }, { throttle: 1 }], brake: [{ brake: 1 }, { brake: 0 }], key: [{ handbrake: 1 }, { handbrake: 0 }] };
  for (const [id, spec] of cars) for (const v of [18, 30, 50]) for (const side of [1, -1]) for (const how in enter) {
    const [on, off] = enter[how], at = `${id} ${v} ${side} ${how}`, start = () => { const c = rolling(spec, v); run(c, .1, { steer: side, throttle: 1 }); run(c, .12, on); run(c, 1, off); return c; }, turned = c => -side * Math.atan2(c.vx, c.vz);
    const car = start(); assert.ok(car.drift > .95, `${at}: no drift`);
    const held = Math.abs(slip(car)); assert.ok(held > 24 && held < 54, `${at}: angle ${held}`); run(car, 1.4, {}); assert.ok(Math.abs(Math.abs(slip(car)) - held) < 9, `${at}: angle wanders to ${slip(car)}`); assert.ok(pace(car) > v * .68 && pace(car) < Math.max(v * 1.1, v + 6), `${at}: speed ${v} to ${pace(car)}`);
    const grip = rolling(spec, v), slid = rolling(spec, v); run(grip, 1.5, { steer: side, throttle: 1 }); run(slid, .1, { steer: side, throttle: 1 }); run(slid, .12, on); run(slid, 1.28, off); if (v > 20) assert.ok(turned(slid) > turned(grip) * .8 && turned(slid) < turned(grip) * 1.55, `${at}: turns ${turned(slid)} against ${turned(grip)}`);
    const small = start(); run(small, 1, { steer: side * .3 }); assert.ok(Math.abs(slip(small)) < held - 8 && small.drift > .9, `${at}: part steer ${slip(small)}`);
    for (const out of [{ steer: 0 }, { throttle: 0, steer: 0 }]) { const c = start(); run(c, 1.1, out); assert.ok(c.drift < .1 && Math.abs(slip(c)) < 8, `${at}: leaves with ${JSON.stringify(out)} at ${slip(c)}`); }
  }
  for (const [id, spec] of cars) for (const side of [1, -1]) for (const v of [16, 30, 50]) { const c = rolling(spec, v); run(c, .02, { throttle: 1, brake: 1 }); run(c, .06, { brake: 0 }); run(c, .3, { steer: side }); assert.ok(c.drift > .9, `${id} ${v} ${side}: one quick dab just before turning in`); }
  const straight = rolling(SPECS.kestrel, 30); run(straight, .5, { throttle: 1, brake: 1 }); assert.ok(straight.speed < 25 && !straight.drift, 'without steering the brake still brakes');
  const coast = rolling(SPECS.kestrel, 30); run(coast, .8, { throttle: 0, steer: 1 }); run(coast, .5, { throttle: 1 }); assert.equal(coast.drift, 0, 'a long lift is not a tap');
});

test('drift: the harder into the slide the more it scrubs, so a car too fast for a bend tucks in with the throttle held', () => {
  for (const [id, spec] of cars) for (const side of [1, -1]) {
    const slide = steer => { const c = rolling(spec, 27); run(c, .1, { steer: side, throttle: 1 }); run(c, .1, { handbrake: 1 }); Object.assign(c.input, { handbrake: 0, steer: side * steer }); run(c, .4, {}); return c; };
    const full = slide(1), half = slide(.5), v = pace(full), w = pace(half), cx = full.x - full.vz / v * 50 * side, cz = full.z + full.vx / v * 50 * side; let wide = 0;      // a 50 m bend joined where the slide has taken hold, going half as fast again as it holds
    for (let i = 0; i < 1.5 * HZ; i++) { full.step(); half.step(); wide = Math.max(wide, Math.hypot(full.x - cx, full.z - cz) - 50); }
    assert.ok((v - pace(full)) / 1.5 > 2 && pace(full) > 14, `${id}: full lock ${v} to ${pace(full)}`); assert.ok(Math.abs(pace(half) - w) < w * .08, `${id}: half lock ${w} to ${pace(half)}`); assert.ok(wide < 14 - 1.2, `${id} ${side}: ${wide} m wide`);
  }
});

test('drift: over sheds a car that is far too fast at full lock, without ending the slide or taking it below what the bend allows', () => {
  for (const [id, spec] of cars) for (const side of [1, -1]) {
    const go = over => { const c = rolling(spec, 36); run(c, .1, { steer: side, throttle: 1 }); run(c, .1, { handbrake: 1 }); run(c, .4, { handbrake: 0 }); const v = pace(c), cx = c.x - c.vz / v * 50 * side, cz = c.z + c.vx / v * 50 * side; let wide = 0; for (let i = 0; i < 1.2 * HZ; i++) { c.over = over && +(pace(c) > 20); c.step(); wide = Math.max(wide, Math.hypot(c.x - cx, c.z - cz) - 50); } return [wide, pace(c), c.drift]; };
    const [w0] = go(0), [w1, v1, d1] = go(1);
    assert.ok(w1 < 14 - 1.2 && w0 > w1 + 2, `${id} ${side}: ${w1} m wide with it, ${w0} without`); assert.ok(v1 > 15 && d1 === 1, `${id}: ${v1} m/s, drift ${d1}`);
  }
});

test('drift: a quick correction of the wheel as a brake dab comes off does not start a slide', () => {
  for (const [id, spec] of cars) for (const [turned, want] of [[.05, 0], [.2, 1]]) {
    const c = rolling(spec, 25); run(c, .1, { throttle: 1, brake: 1 }); run(c, turned, { brake: 0, steer: 1 }); run(c, .3, { steer: 0 });
    assert.equal(c._side, want, `${id} steered ${turned} s`);
  }
});

test('drift: a held flick the other way swings the car straight into the next slide', () => {
  for (const [id, spec] of cars) for (const v of [20, 32, 48]) for (const side of [1, -1]) {
    const c = rolling(spec, v); run(c, .1, { steer: side, throttle: 1 }); run(c, .1, { handbrake: 1 }); run(c, .9, { handbrake: 0 }); const first = slip(c); let least = 1;
    c.input.steer = -side; for (let i = 0; i < 1.3 * HZ; i++) { c.step(); least = Math.min(least, c.drift); }
    assert.ok(least > .9 && first * slip(c) < 0 && Math.abs(slip(c)) > 24, `${id} ${v} ${side}: from ${first} to ${slip(c)}, drift ${least}`); assert.ok(pace(c) > v * .68, `${id}: ${pace(c)}`);
  }
});

test('weight: the car answers slower at high speed', () => {
  for (const [id, spec] of cars) { const lag = v => { const c = rolling(spec, v); let n = 0; Object.assign(c.input, { steer: 1, throttle: .3 }); while (-c.yawRate < .7 * c.maxTurn && n++ < HZ) c.step(); return n * DT; }; assert.ok(lag(70) > lag(18) + .02 && lag(70) < .5, `${id}: ${lag(18)} ${lag(70)}`); }
});

test('nitro burns while the button is held, and drifting or a rival\'s wake fills it again', () => {
  const c = rolling(SPECS.kestrel, 40), plain = rolling(SPECS.kestrel, 40); run(plain, 1.5, { throttle: 1 }); run(c, 1.5, { throttle: 1, boost: 1 });
  assert.ok(c.speed > plain.speed + 2.5 && c.speed < plain.speed + 9 && c.nitro === 1 && c.boost < .75, `${plain.speed} ${c.speed}`); run(c, .1, { boost: 0 }); assert.equal(c.nitro, 0); const left = c.boost; run(c, 1, {}); assert.ok(c.boost < left + .06);
  run(c, 9, { boost: 1 }); assert.ok(c.boost < .05 && !c.nitro, 'the tank runs dry'); c.x = c.z = c.yaw = c.vx = 0; c.vz = c.speed = 30; run(c, .1, { boost: 0, steer: 1 }); run(c, .1, { handbrake: 1 }); run(c, 2, { handbrake: 0 }); assert.ok(c.boost > .35, `drift fills ${c.boost}`);
  const lead = rolling(SPECS.mako, 50), chase = rolling(SPECS.mako, 50), alone = rolling(SPECS.mako, 50); lead.z = 12; for (const k of [lead, chase, alone]) { k.input.throttle = 1; k.boost = 0; }
  for (let i = 0; i < 2 * HZ; i++) { lead.speed = lead.vz = 50; lead.z += 50 * DT; chase.wake = wakeOf(chase, [lead, chase]); chase.step(); alone.step(); } assert.ok(chase.speed > alone.speed + .3 && chase.boost > alone.boost + .08, `${chase.speed} ${alone.speed} ${chase.boost}`); assert.equal(wakeOf(lead, [lead, chase]), 0);
});

test('a car at rest stays at rest', () => {
  for (const [, spec] of cars) {
    const car = new Car(spec, 3, 4, 1);
    run(car, 10, {});
    assert.deepEqual([car.x, car.z, car.yaw, car.vx, car.vz], [3, 4, 1, 0, 0]);
  }
});

test('random input fuzz stays finite and inside the barriers', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const odd = [NaN, Infinity, -Infinity, undefined, 9, -9];
  for (const [id, spec] of cars) {
    const p = at(0), car = new Car(spec, p.x, p.z, Math.atan2(p.tx, p.tz)), dist = wallDist();
    let worst = -99;
    for (let i = 0; i < 60 * HZ; i++) {
      if (i % 40 === 0) for (const k in car.input) car.input[k] = rnd() < .03 ? odd[rnd() * odd.length | 0] : k === 'steer' ? rnd() * 2 - 1 : k === 'throttle' ? +(rnd() < .8) : +(rnd() < .15);
      car.step();
      hitWalls(car, dist);
      assert.ok(finite(car), `${id} non-finite at step ${i}`);
      assert.ok(Math.hypot(car.vx, car.vz) < 120);
      const q = dist(car.x, car.z); worst = Math.max(worst, Math.abs(q.lat) - q.half);
    }
    assert.ok(worst < 0, `${id} centre ${worst} m past the wall`);
  }
});

test('walls: grazing slides on, square hit stops, nothing gets through', () => {
  const p = at(20), yaw = Math.atan2(p.tx, p.tz), rx = -p.tz, rz = p.tx;
  const hit = (angle, speed) => {
    const car = new Car(SPECS.kestrel, p.x + rx * 6, p.z + rz * 6, yaw - angle), dist = wallDist();
    car.vx = Math.sin(car.yaw) * speed; car.vz = Math.cos(car.yaw) * speed;
    let impact = 0;
    for (let i = 0; i < HZ / 2; i++) { car.step(); impact = Math.max(impact, hitWalls(car, dist)); assert.ok(dist(car.x, car.z).lat < HALF); }
    return { impact, speed: Math.hypot(car.vx, car.vz) };
  };
  const graze = hit(.12, 40), square = hit(Math.PI / 2, 40), fast = hit(Math.PI / 2, 110);
  assert.ok(graze.impact > 0 && graze.speed > 33, `graze ${graze.speed}`);
  assert.ok(square.impact > 30 && square.speed < 12, `square ${square.speed}`);
  assert.ok(fast.speed < 25);
});

test('car collisions never add energy', () => {
  let seed = 3;
  const rnd = (a, b) => a + (b - a) * ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const energy = c => c.spec.mass * (c.vx ** 2 + c.vz ** 2) + c.inertia * c.yawRate ** 2;
  let hits = 0;
  for (let n = 0; n < 5000; n++) {
    const [a, b] = [0, 1].map(() => {
      const c = new Car(cars[rnd(0, cars.length) | 0][1], rnd(-2.5, 2.5), rnd(-2.5, 2.5), rnd(-4, 4));
      c.vx = rnd(-40, 40); c.vz = rnd(-40, 40); c.yawRate = rnd(-3, 3);
      return c;
    });
    const before = energy(a) + energy(b), px = a.spec.mass * a.vx + b.spec.mass * b.vx;
    if (hitCars(a, b) > 0) hits++;
    assert.ok(energy(a) + energy(b) <= before * (1 + 1e-9), 'energy grew');
    assert.ok(Math.abs(a.spec.mass * a.vx + b.spec.mass * b.vx - px) < 1e-6 * before);
  }
  assert.ok(hits > 1000);
});

/** Runs cars round the real track with walls and contact; returns lap times per car. */
function race(entries, laps, limit) {
  let time = 0;
  while (time < limit && entries.some(e => e.times.length < laps)) {
    for (const e of entries) { e.drive(time); e.car.step(); }
    for (let i = 0; i < entries.length; i++) for (let j = i + 1; j < entries.length; j++) hitCars(entries[i].car, entries[j].car);
    time += DT;
    for (const e of entries) {
      const hit = hitWalls(e.car, e.dist);
      if (hit > 3) e.knocks++;
      if (hit > 0) e.scrapes++;
      const s = e.dist(e.car.x, e.car.z).s;
      let d = s - e.s; if (d < -track.length / 2) d += track.length; if (d > track.length / 2) d -= track.length;
      e.s = s; e.run += d;
      if (e.run >= track.length * (e.times.length + 1)) { e.times.push(time - e.last); e.last = time; }
    }
  }
  return entries;
}
function entry(spec, back, side, drive) {
  const s = track.length - back, p = at(s), car = new Car(spec, p.x - p.tz * side, p.z + p.tx * side, Math.atan2(p.tx, p.tz));
  const e = { car, s, run: -back, last: 0, times: [], knocks: 0, scrapes: 0, dist: wallDist() };
  e.drive = drive(car);
  return e;
}
// as the game does it: drivers think at 60 Hz
const ai = (opts, field) => car => { const d = new Driver(car, opts); let tick = 0; return () => { if (tick++ % 2) d.update(DT * 2, field ? field() : [car]); }; };

test('each car laps twice on its own', () => {
  for (const [id, spec] of cars) {
    const [e] = race([entry(spec, 6, 0, ai({ skill: 1, seed: 2 }))], 2, 300);
    console.log(`${id}: laps ${e.times.map(t => t.toFixed(1)).join(' s, ')} s, hard wall hits ${e.knocks}`);
    assert.equal(e.times.length, 2);
    assert.ok(e.knocks <= 2);
  }
});

test('six cars race and all finish a lap', () => {
  const field = [];
  const grid = [];
  for (let i = 0; i < 6; i++) grid.push(entry(cars[i % 3][1], 8 + 7 * (i >> 1), i % 2 ? 3 : -3, ai({ skill: .5 + i * .1, seed: i + 1 }, () => field)));
  field.push(...grid.map(e => e.car));
  race(grid, 1, 240);
  console.log(`grid laps: ${grid.map(e => e.times[0]?.toFixed(1)).join(', ')} s`);
  for (const e of grid) assert.equal(e.times.length, 1);
});

test('a driver facing the wrong way against the wall gets going again', () => {
  const [e] = race([entry(SPECS.mako, 300, 6, car => { car.yaw += Math.PI - .7; return ai({ seed: 4 })(car); })], 1, 140);
  assert.equal(e.times.length, 1);
});

test('a driver held on the grid through the countdown pulls away forwards', () => {
  const car = new Car(SPECS.vanta, at(0).x, at(0).z, Math.atan2(at(0).tx, at(0).tz)), d = new Driver(car, { seed: 9 });
  for (let i = 0; i < 7 * HZ; i++) {
    d.update(DT, [car]);
    if (i < 4 * HZ) Object.assign(car.input, { throttle: 0, brake: 0, handbrake: 1 });
    car.step();
    assert.ok(car.gear > 0);
  }
  assert.ok(car.speed > 15);
});

test('keyboard bang-bang steering completes a clean lap', () => {
  for (const [id, spec] of cars) {
    const [e] = race([entry(spec, 6, 0, car => {
      let hint = -1, tick = 0;
      return () => {
        if (tick++ % 2) return;                                    // 60 Hz decisions, keys only
        const me = locate(car.x, car.z, hint); hint = me.i;
        const v = car.speed, ahead = me.s + 8 + v * .3, p = at(ahead), o = Math.max(-5.5, Math.min(5.5, line[Math.round(ahead / track.ds) % track.N]));   // a margin, as a person would
        const dx = p.x - p.tz * o - car.x, dz = p.z + p.tx * o - car.z, sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
        const eta = Math.atan2(-dx * cy + dz * sy, dx * sy + dz * cy);
        const want = 2 * Math.sin(eta) / Math.hypot(dx, dz) * Math.max(v, 3) / Math.max(car.maxTurn, .2);
        const have = car._steer;
        const target = .82 * Math.min(line.speed[me.i], line.speed[(me.i + Math.round(v * .15)) % track.N]);
        Object.assign(car.input, {
          steer: want > have + .1 ? 1 : want < have - .1 ? -1 : 0,
          throttle: +(v < target), brake: +(v > target + 1.5),
        });
      };
    })], 1, 200);
    console.log(`${id} keyboard lap: ${e.times[0]?.toFixed(1)} s, hard wall hits ${e.knocks}, wall contacts of any strength ${e.scrapes}`);
    assert.equal(e.times.length, 1);
    assert.equal(e.knocks, 0);
  }
});

test('the brake cue warns in time: braking when it says so always makes the bend', () => {
  let slowest = 0; for (let i = 0; i < track.N; i++) { assert.ok(line.limit[i] >= line.speed[i] - 1e-3); if (line.limit[i] < line.limit[slowest]) slowest = i; }
  for (const [id, spec] of cars) for (const v of [45, 60]) {
    let s = slowest * track.ds - 260, i = 0, seen = []; const c = rolling(spec, v); c.input.throttle = .3;
    for (; s < slowest * track.ds; s += c.speed * DT) { i = Math.round(s / track.ds); const cue = brakeCue(c, i); if (seen.at(-1) !== cue) seen.push(cue); Object.assign(c.input, { throttle: cue < 1 ? .3 : 0, brake: +(cue === 1) }); c.step(); }
    assert.ok(c.speed < line.limit[slowest] * 1.12, `${id} ${v}: ${c.speed} at a ${line.limit[slowest]} bend`); assert.ok(seen.includes(1), id);
  }
  const slow = rolling(SPECS.kestrel, 12); assert.equal(brakeCue(slow, slowest), 0);
});

test('step cost', () => {
  const car = new Car(SPECS.vanta);
  run(car, 20, { throttle: .6, steer: .3 });
  const n = 200000, t = process.hrtime.bigint();
  for (let i = 0; i < n; i++) car.step();
  console.log(`step(): ${(Number(process.hrtime.bigint() - t) / n / 1000).toFixed(2)} us`);
});
