import test from 'node:test';
import assert from 'node:assert/strict';
import { Car, SPECS, DT, hitWalls, hitCars } from '../src/physics.js';
import { Driver, line } from '../src/ai.js';
import { HALF, track, at, locate } from '../src/track.js';

const cars = Object.entries(SPECS);
const HZ = Math.round(1 / DT);
const wallDist = () => { let hint = -1; return (x, z) => { const r = locate(x, z, hint); hint = r.i; return r; }; };
const run = (car, seconds, input) => { Object.assign(car.input, input); for (let i = 0; i < seconds * HZ; i++) car.step(); };
const finite = c => [c.x, c.z, c.yaw, c.vx, c.vz, c.yawRate, c.speed, c.rpm, c.steerAngle, c.pitch, c.roll, c.heave, c.boost,
  ...c.wheels.flatMap(w => [w.spin, w.omega, w.load, w.slipRatio, w.slipAngle, w.slide])].every(Number.isFinite);

test('steering sign: +1 turns right (yaw falls, lat rises)', () => {
  const p = at(0), car = new Car(SPECS.kestrel, p.x, p.z, Math.atan2(p.tx, p.tz));
  car.vx = p.tx * 20; car.vz = p.tz * 20;
  const yaw = car.yaw, lat = locate(car.x, car.z).lat;
  run(car, 1, { steer: 1, throttle: .2 });
  assert.ok(car.yaw < yaw - .2);
  assert.ok(locate(car.x, car.z).lat > lat + 1);
});

test('acceleration and top speed', () => {
  for (const [id, spec] of cars) {
    const car = new Car(spec);
    let t100 = 0, t200 = 0, top = 0, maxYaw = 0;
    car.input.throttle = 1;
    for (let i = 1; i <= 70 * HZ; i++) {
      car.step();
      if (!t100 && car.speed >= 100 / 3.6) t100 = i * DT;
      if (!t200 && car.speed >= 200 / 3.6) t200 = i * DT;
      top = Math.max(top, car.speed); maxYaw = Math.max(maxYaw, Math.abs(car.yaw));
    }
    console.log(`${id}: 0-100 ${t100.toFixed(2)} s, 0-200 ${t200.toFixed(2)} s, top ${(top * 3.6).toFixed(0)} km/h`);
    assert.ok(t100 > 2 && t100 < 4.5, `0-100 ${t100}`);
    assert.ok(t200 > 5 && t200 < 12, `0-200 ${t200}`);
    assert.ok(top * 3.6 > 270 && top * 3.6 < 345, `top ${top * 3.6}`);
    assert.ok(maxYaw < .001 && Math.abs(car.x) < .5, 'drifted off straight');
  }
});

test('full throttle with a small disturbance settles instead of spinning', () => {
  for (const [id, spec] of cars) for (const v of [0, 25, 60]) {
    const car = new Car(spec);
    car.vz = v; car.yawRate = .15;
    run(car, 6, { throttle: 1 });
    assert.ok(Math.abs(car.yaw) < .5 && Math.abs(car.yawRate) < .03, `${id} at ${v}: yaw ${car.yaw} rate ${car.yawRate}`);
  }
});

test('100-0 braking distance, then reverse', () => {
  for (const [id, spec] of cars) {
    const car = new Car(spec);
    car.vz = car.speed = 100 / 3.6;
    for (const w of car.wheels) w.omega = car.vz / spec.radius;
    car.input.brake = 1;
    const z0 = car.z;
    while (car.speed > .1) car.step();
    const d = car.z - z0;
    console.log(`${id}: 100-0 in ${d.toFixed(1)} m`);
    assert.ok(d > 30 && d < 50, `${d}`);
    run(car, 3, {});
    assert.equal(car.gear, -1);
    assert.ok(car.speed < -3 && car.speed > -20, `reverse ${car.speed}`);
    run(car, 4, { brake: 0, throttle: 1 });
    assert.ok(car.gear > 0 && car.speed > 5);
  }
});

test('steady-state cornering, 1.0-1.4 g', () => {
  for (const [id, spec] of cars) {
    const car = new Car(spec);
    car.vz = 45;
    for (const w of car.wheels) w.omega = 45 / spec.radius;
    const hist = [];
    let best = 0;
    for (let i = 0; i < 20 * HZ; i++) {
      car.input.steer = Math.min(1, i / (8 * HZ));
      car.input.throttle = Math.max(0, Math.min(.8, (45 - car.speed) * .3 + .25));
      car.step();
      hist.push(Math.abs(car.yawRate) * Math.hypot(car.vx, car.vz) / 9.81);
      if (hist.length > HZ) { hist.shift(); if (i % 12 === 0) best = Math.max(best, hist.reduce((a, b) => a + b) / HZ); }
    }
    console.log(`${id}: ${best.toFixed(2)} g at about 160 km/h`);
    assert.ok(best > 1 && best < 1.45, `${best}`);
  }
});

test('drift: flick in, hold, adjust, and exit cleanly', () => {
  const beta = c => { const s = Math.sin(c.yaw), k = Math.cos(c.yaw); return Math.atan2(-c.vx * k + c.vz * s, c.vx * s + c.vz * k) * 180 / Math.PI; };
  for (const [id, spec] of cars) for (const v of [22, 33, 45]) for (const side of [1, -1]) {
    const start = () => { const c = new Car(spec); c.vz = c.speed = v; for (const w of c.wheels) w.omega = v / spec.radius; run(c, .5, { steer: side, handbrake: 1, throttle: 0 }); return c; };
    const car = start(), at = `${id} ${v} ${side}`;
    run(car, .5, { handbrake: 0, throttle: 1 });
    const lo = [], v1 = Math.hypot(car.vx, car.vz);
    for (let i = 0; i < 2 * HZ; i++) { car.step(); lo.push(-side * beta(car)); }
    assert.ok(Math.min(...lo) > 25 && Math.max(...lo) < 55, `${at}: held ${Math.min(...lo).toFixed(0)}..${Math.max(...lo).toFixed(0)}`);
    assert.ok(Math.hypot(car.vx, car.vz) > v1 * .85, `${at}: keeps its speed`);
    for (let i = 0, t = 0; i < 2 * HZ; i++, t += DT) { car.input.steer = 0; car.step(); if (t > 1) assert.ok(Math.abs(beta(car)) < 6, `${at}: exit ${beta(car)}`); }
    const half = start(); run(half, 1.5, { handbrake: 0, throttle: 1, steer: side * .4 });
    assert.ok(-side * beta(half) > 10 && -side * beta(half) < 26, `${at}: part steer gives ${beta(half)}`);
    const lift = start(); run(lift, 1.6, { handbrake: 0, throttle: 0, steer: 0 }); assert.ok(Math.abs(beta(lift)) < 6, `${at}: lift ${beta(lift)}`);
  }
});

test('drift: a brake tap on the throttle starts it, holds speed and turns tighter than grip', () => {
  for (const [id, spec] of cars) for (const v of [22, 35, 50]) {
    const go = tap => { const c = new Car(spec); c.vz = c.speed = v; for (const w of c.wheels) w.omega = v / spec.radius; run(c, .1, { steer: 1, throttle: 1 }); run(c, .15, { brake: tap }); run(c, 2.2, { brake: 0 }); return c; };
    const slid = go(1), grip = go(0), turned = c => -Math.atan2(c.vx, c.vz);
    assert.ok(slid.drift > .9, `${id} ${v}: drifting`); assert.ok(Math.hypot(slid.vx, slid.vz) > v * .95, `${id} ${v}: keeps speed`); assert.ok(turned(slid) > turned(grip) * 1.08, `${id} ${v}: turns ${turned(slid)} against ${turned(grip)}`);
  }
  const straight = new Car(SPECS.kestrel); straight.vz = straight.speed = 30; run(straight, 1, { throttle: 1, brake: 1 }); assert.ok(straight.speed < 24 && !straight.drift, 'without steering the brake still brakes');
});

test('boost: one tap burns out, a timed second tap or a double tap on a full bar is stronger', () => {
  const go = taps => { const c = new Car(SPECS.kestrel); c.vz = c.speed = 40; for (const w of c.wheels) w.omega = 40 / c.spec.radius; let top = 0; c.input.throttle = 1; for (let i = 0; i < 2.4 * HZ; i++) { c.input.boost = taps.some(t => i * DT >= t && i * DT < t + .06) ? 1 : 0; c.step(); top = Math.max(top, c.nitro); } return [top, c.speed, c]; };
  const none = go([]), one = go([0]), perfect = go([0, 1]), full = go([0, .15]), late = go([0, .5, 1]);
  assert.deepEqual([none, one, perfect, full, late].map(r => r[0]), [0, 1, 2, 3, 1]);
  assert.ok(none[1] < one[1] - 3 && one[1] < perfect[1] - .5 && perfect[1] < full[1], [none, one, perfect, full].map(r => r[1].toFixed(1)).join(' '));
  const c = one[2]; run(c, .1, { brake: 1, throttle: 0 }); assert.equal(c.nitro, 0); c.boost = 0; run(c, .1, { brake: 0, throttle: 1, boost: 1 }); assert.equal(c.nitro, 0);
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
    let worst = 0;
    for (let i = 0; i < 60 * HZ; i++) {
      if (i % 40 === 0) for (const k in car.input) car.input[k] = rnd() < .03 ? odd[rnd() * odd.length | 0] : k === 'steer' ? rnd() * 2 - 1 : k === 'throttle' ? +(rnd() < .8) : +(rnd() < .15);
      car.step();
      hitWalls(car, dist);
      assert.ok(finite(car), `${id} non-finite at step ${i}`);
      assert.ok(Math.hypot(car.vx, car.vz) < 120);
      worst = Math.max(worst, Math.abs(dist(car.x, car.z).lat));
    }
    assert.ok(worst < HALF, `${id} centre reached ${worst}`);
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
  assert.ok(graze.impact > 0 && graze.speed > 30, `graze ${graze.speed}`);
  assert.ok(square.impact > 30 && square.speed < 10, `square ${square.speed}`);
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
    const [e] = race([entry(spec, 6, 0, ai({ skill: 1, seed: 2 }))], 2, 220);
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
  race(grid, 1, 200);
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
        const want = Math.atan(2 * spec.wheelbase * Math.sin(eta) / Math.hypot(dx, dz)) / car.maxSteer;
        const have = car.steerAngle / car.maxSteer;
        const target = .82 * Math.min(line.speed[me.i], line.speed[(me.i + Math.round(v * .15)) % track.N]);
        Object.assign(car.input, {
          steer: want > have + .1 ? 1 : want < have - .1 ? -1 : 0,
          throttle: +(v < target), brake: +(v > target + 1.5),
        });
      };
    })], 1, 150);
    console.log(`${id} keyboard lap: ${e.times[0]?.toFixed(1)} s, hard wall hits ${e.knocks}, wall contacts of any strength ${e.scrapes}`);
    assert.equal(e.times.length, 1);
    assert.equal(e.knocks, 0);
  }
});

test('step cost', () => {
  const car = new Car(SPECS.vanta);
  run(car, 20, { throttle: .6, steer: .3 });
  const n = 200000, t = process.hrtime.bigint();
  for (let i = 0; i < n; i++) car.step();
  console.log(`step(): ${(Number(process.hrtime.bigint() - t) / n / 1000).toFixed(2)} us`);
});
