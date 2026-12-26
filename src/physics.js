// Car model with real forces. No imports. SI units; yaw 0 faces +Z, forward = (sin, cos), right = (-cos, sin).
// Positive yawRate turns LEFT; steer/steerAngle positive turns RIGHT.
// The tyres have one grip limit: mu times weight and downforce. Cornering, braking and engine power all draw on it, so using one leaves less for the others.
// Full steering lock asks for the tightest turn the tyres can hold, the way a good driver would, with ABS and traction control; a drift is a mode the driver chooses.
export const DT = 1 / 120;
const G = 9.81, HALF = 9;   // HALF mirrors track.js (physics has no imports): the half width when dist() gives none
const RED = 7700, IDLE = 1000, GEARS = [0, 19, 30, 43, 57, 73, 96];                    // top speed of each gear (m/s)
const LONG = 1.15, DRIVE = .79, AIR = .6, ROLL = .13;                                  // tyres hold a little more along the car than across it; share of engine power left after the gearbox and spinning up wheels and engine; half the air density; rolling drag (m/s²)
const SHOT = 240e3, BURN = 1 / 4.2;                                                    // nitro: extra power (W), as from a big real kit, and share of the tank used per second

const spec = o => Object.freeze({ slide: 1, nitro: 1, tank: 1, ...o });
// mu: tyre grip; hold: share of the car's weight on the driven wheels when it launches; cda, cla: drag and downforce areas (m²); slide: how far the tail hangs out
export const SPECS = Object.freeze({
  kestrel: spec({ name: 'Kestrel', mass: 1480, power: 480e3, drive: 'AWD', hold: .92, radius: .40, length: 4.56, width: 2.24, mu: 1.10, cda: .86, cla: 1.0 }),
  vanta: spec({ name: 'Vanta', mass: 1290, power: 500e3, drive: 'RWD', hold: .77, radius: .40, length: 4.80, width: 2.24, mu: 1.17, cda: 1.08, cla: 2.3 }),
  mako: spec({ name: 'Mako', mass: 1720, power: 640e3, drive: 'RWD', hold: .74, radius: .43, length: 4.80, width: 2.24, mu: 1.05, cda: .98, cla: .8, slide: 1.1 }),
  ronin: spec({ name: 'Ronin', mass: 1330, power: 470e3, drive: 'RWD', hold: .75, radius: .40, length: 4.56, width: 2.40, mu: 1.08, cda: .92, cla: 1.2, slide: 1.25 }),
  comet: spec({ name: 'Comet', mass: 1390, power: 620e3, drive: 'AWD', hold: .92, radius: .40, length: 5.20, width: 2.24, mu: 1.14, cda: 1.04, cla: 1.9, slide: .85 }),
  dune: spec({ name: 'Dune', mass: 1590, power: 520e3, drive: 'AWD', hold: .92, radius: .48, length: 4.24, width: 2.24, mu: 1.03, cda: 1.02, cla: .6, slide: 1.12 }),
});

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const unit = v => v > 0 ? (v < 1 ? +v : 1) : 0;                 // NaN -> 0
const signed = v => v > 0 ? unit(v) : -unit(-v);
const turnTo = a => Math.atan2(Math.sin(a), Math.cos(a));

let road = 1;
/** Grip of the road surface: 1 dry, about .8 in rain. Set it before the rivals learn a track. */
export const setRoad = g => { road = g; };
/** Sideways grip in m/s² at a given speed. The rival drivers plan with the same numbers. */
export const gripAt = (s, V) => road * s.mu * (G + AIR * s.cla * V * V / s.mass);
export const brakeAt = (s, V) => LONG * gripAt(s, V);
const dragAt = (s, V) => AIR * s.cda * V * V / s.mass + ROLL;
const gearFor = V => { let g = 1; while (g < 6 && V > GEARS[g]) g++; return g; };
/** What the engine offers the wheels in m/s². Torque is flat up to 72 % of the revs, then power is. */
const engineAt = (s, V, g, extra = 0) => DRIVE * (s.power + extra) / s.mass / Math.max(V, .72 * GEARS[g]);
/** Pull in m/s² at full throttle, drag included. */
export const pullAt = (s, V) => Math.min(brakeAt(s, V) * s.hold, engineAt(s, V, gearFor(V))) - dragAt(s, V);

export class Car {
  constructor(s, x = 0, z = 0, yaw = 0) {
    this.spec = s;
    this.input = { steer: 0, throttle: 0, brake: 0, handbrake: 0, boost: 0 };
    this.guide = 0;                                             // rad to the right the road wants us to turn, set by the game for its players
    this.over = 0;                                              // 0..1: how much too fast for the bend just ahead, set the same way; a slide sheds it
    this.x = x; this.z = z; this.yaw = yaw;
    this.vx = this.vz = this.yawRate = this.speed = this.steerAngle = 0;
    this.maxTurn = 1; this.rpm = IDLE; this.gear = 1;
    this.pitch = this.roll = this.heave = 0; this.boost = 1;
    this.nitro = 0; this.nitroT = 0; this.wake = 0; this._lat = 0;             // nitro burning, and for how long; wake 0..1: how deep in another car's slipstream
    this.flick = true;                                          // a tap of the throttle may start a drift; computer drivers turn this off
    this._tap = this._foot = this._dab = this._lift = this._flip = this._cut = this._held = 0; this.drift = 0; this._side = 0; this._out = 0;      // drift 0..1; side +1 = sliding through a right turn
    this.inertia = s.mass * 1.7;
    this.wheels = [0, 1, 2, 3].map(() => ({ spin: 0, steer: 0, slide: 0 }));
    this._steer = this._ax = this._ay = this._hold = this._pv = this._rv = this._hv = 0;
  }

  step() {
    const s = this.spec, inp = this.input, steerIn = signed(inp.steer), hand = unit(inp.handbrake);
    let throttle = unit(inp.throttle), brake = unit(inp.brake), vx = this.vx, vz = this.vz;
    let sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), u = vx * sy + vz * cy; const V = Math.hypot(vx, vz);

    // hold brake at a standstill for reverse, throttle to go forward again
    if (this.gear > 0) { this._hold = brake > .5 && throttle < .1 && Math.abs(u) < .6 ? this._hold + DT : 0; if (this._hold > .2) { this.gear = -1; this._hold = 0; } }
    else if (throttle > .1 && brake < .5 && u > -3) this.gear = 1;
    const back = this.gear < 0; if (back) [throttle, brake] = [brake, throttle];

    // steering: quick, quicker still to straighten, heavier the faster the car goes
    const fast = Math.min(1, V / 75), rate = (Math.abs(steerIn) < Math.abs(this._steer) || steerIn * this._steer < 0 ? 11 - 2 * fast : 7 - 2.4 * fast) * DT; this._steer += clamp(steerIn - this._steer, -rate, rate); const st = this._steer;

    // drift: ease off and press the throttle again, tap the brake on the throttle, or pull the drift key, while turning. Steering in opens the angle,
    // a held flick the other way links into the next slide; straightening, lifting off or braking ends it
    this._held = steerIn * this._held > 0 || !this._held ? Math.abs(steerIn) > .25 ? this._held + Math.sign(steerIn) * DT : 0 : 0;      // how long the wheel has been turned one way: feathering the throttle alone must not start a slide
    const jab = this.flick && Math.abs(this._held) > .18 && throttle > .1 && this._lift > .05 && this._lift < .3; this._lift = throttle < .1 && brake < .1 ? this._lift + DT : 0;
    this._dab = jab ? .2 : brake <= .1 && this._foot > 0 && this._foot < .25 && throttle > .3 ? .15 : Math.max(0, this._dab - DT);       // a dab counts as the brake comes off, so a brake held down never starts a slide; just before turning in counts too
    if (!back && throttle > .3 && this._dab && Math.abs(steerIn) > .25 && !this._side) this._tap = .3; else this._tap = Math.max(0, this._tap - DT);
    if (!this._side && !back && u > 11 && Math.abs(steerIn) > .25 && (hand > .5 || this._tap && Math.abs(this._held) > .1)) { this._side = Math.sign(steerIn); this._out = this._flip = 0; this._hv += 1.1; }
    const into = st * this._side; this._foot = inp.brake > .1 ? throttle > .3 ? this._foot + DT : 9 : 0; if ((this._tap || this._side && throttle > .3) && this._foot < .25) brake = 0;      // _foot: how long the brake has been down on the throttle; held, it brakes even in a slide
    if (this._side) {
      this._out = u < 8 || inp.brake > .3 && throttle < .3 ? this._out + DT * 2 : throttle < .1 && !hand || into < .1 && into > -.35 && !hand ? this._out + DT : 0; if (this._out > .3) this._side = 0;
      this._flip = into < -.35 ? this._flip + DT : 0; if (this._side && this._flip > .24) { this._side *= -1; this._flip = 0; this._hv += .9; }
    }
    const D = this.drift = clamp(this.drift + (this._side ? 7 : -4) * DT, 0, 1); if (this._side) this._was = this._side; const side = this._was ?? 1, lean = st * side;

    // nitro: burns while the button is held. Sliding fills the tank, so does a rival's slipstream
    this.nitro = unit(inp.boost) > 0 && throttle > .05 && inp.brake < .3 && !back && this.boost > (this.nitro ? 0 : .04) ? 1 : 0; this.nitroT = this.nitro ? this.nitroT + DT : 0;
    if (this.nitro) this.boost = Math.max(0, this.boost - DT * BURN / s.tank);
    else if (Math.abs(u) > 3) this.boost = Math.min(1, this.boost + DT * (.02 + (D > .5 ? .22 : 0) + .09 * this.wake));

    // one grip limit for everything: what steering and pedals ask for together is scaled back to what the tyres have
    const back01 = back ? 0 : 1, grip = gripAt(s, V), along = LONG * grip, reach = along * s.hold, path = V > 2 ? Math.atan2(vx, vz) : this.yaw, slip = turnTo(path - this.yaw), moving = Math.min(1, V);
    const engine = throttle * (1 - brake) * (back ? (u > -14 ? 5 : 0) : engineAt(s, Math.abs(u), this.gear, this.nitro * SHOT * s.nitro * Math.min(1, .5 + this.nitroT))), load = Math.min(1, engine / reach);
    const share = 1 / Math.hypot(1, Math.max(brake, load * .4)), left = Math.sqrt(Math.max(0, 1 - Math.max(Math.abs(st) * share, this._lat) ** 2));      // traction control favours the corner over the engine
    this._cut = Math.max(0, this._cut - DT);
    let push = Math.min(engine, reach * left) * (this._cut ? .2 : 1), swing = 0;      // the engine lets go for a moment while it changes gear
    if (D > 0) {                                                                       // sliding tyres hold less, and what the bend takes the engine cannot use; the slide itself scrubs speed off
      const bend = grip * (lean > 0 ? .6 + .26 * lean : .6 + .8 * lean); swing = -side * (bend + Math.min(engine * Math.abs(Math.sin(slip)), .19 * grip) * clamp(lean * 2 - 1, 0, 1)) / Math.max(V, 8);      // the nose points into the bend, so near full lock the engine helps turn the car
      let run = Math.min(engine, Math.sqrt((.93 * grip) ** 2 - bend * bend)) * Math.cos(slip) - .3 * grip * Math.abs(Math.sin(slip));
      run += Math.min(0, grip * (.32 - .56 * lean + (this.nitro ? .4 : 0)) - run) * clamp((V - 12) / 5, 0, 1);      // the harder into the slide, the more the tyres scrub: above 60 km/h full lock sheds speed, half lock holds it
      if (this._side) run -= grip * this.over * clamp((lean - .6) * 3, 0, 1);      // too fast for what is coming: the driver brakes with the left foot
      push += (run - push) * D;
    }
    const a = push * (back ? -1 : 1) - Math.sign(u) * moving * (AIR * s.cda * u * u / s.mass * (1 - .4 * this.wake) + ROLL + along * Math.min(brake, left) * .97 + (D < .1 ? hand * along * left * .4 * (1 - brake) : 0) + (throttle < .05 && !brake ? 1.1 : 0));

    // turning
    this.maxTurn = Math.min(.18 * Math.abs(u), grip * share / Math.max(Math.abs(u), 4));
    let want = -st * this.maxTurn * (u < 0 ? -1 : 1);
    if (Math.abs(slip) > .5 && u > 4 && D < .1) want += clamp(slip * 3, -2.5, 2.5);                                     // knocked sideways: come back round
    if (u > 6) { const most = .35 * grip / u; want -= clamp(this.guide * 1.6, -most, most) * (1 - Math.min(1, Math.abs(steerIn) * 1.6)) * (1 - D); }      // hands off, the car keeps its lane
    if (D > 0) {
      const angle = side * s.slide * (lean > 0 ? .24 + .42 * lean + .08 * hand : .24 * (1 + lean)) * (this._side ? 1 : 0);
      want += (swing * (this._side ? 1 : 0) + clamp((slip - angle) * 5.5, -3.8, 3.8) - want) * D;
    }
    this.yawRate += (want - this.yawRate) * Math.min(1, (14 - 5 * Math.max(fast, D)) * (1 + .2 * brake) * DT); this.yaw += this.yawRate * DT;      // the brakes load the nose, so it turns in sooner

    // the engine pushes along the nose (along the path while drifting); the tyres pull the path round to the nose as fast as their grip allows
    const f = this.yaw + slip * D; vx += Math.sin(f) * a * DT; vz += Math.cos(f) * a * DT;
    sy = Math.sin(this.yaw); cy = Math.cos(this.yaw); u = vx * sy + vz * cy; let v = -vx * cy + vz * sy; const v0 = v, now = Math.hypot(u, v), free = 1 - (this._side ? D : 0);
    const loose = s.drive === 'RWD' ? s.slide * clamp(load + Math.abs(st) - 1.1, 0, .9) * back01 : 0;                  // power on in a bend: the tail of a rear-drive car steps out
    const pull = clamp(v * (1 - Math.exp(-(9 - 4 * loose) * DT)), -grip * share * 1.05 * DT, grip * share * 1.05 * DT) * free; v -= pull; this._lat = Math.min(1, Math.abs(pull) / DT / grip);
    u -= Math.sign(u) * Math.min(Math.abs(u), Math.abs(pull) * .06);                                                    // front tyres turned across the road drag a little
    vx = u * sy - v * cy; vz = u * cy + v * sy;
    if (this._side) { const e = swing * D * DT, c = Math.cos(e), n = Math.sin(e), x = vx; vx = x * c + vz * n; vz = vz * c - x * n; }
    if (throttle === 0 && now < .15) vx = vz = u = v = 0;
    const sp = Math.hypot(vx, vz); if (sp > 115) { vx *= 115 / sp; vz *= 115 / sp; }
    this.vx = vx; this.vz = vz; this.x += vx * DT; this.z += vz * DT; this.speed = u;

    // what the eye and ear get: gears, wheels, body lean
    const k = Math.abs(u); let g = 1; while (g < 6 && k > GEARS[g] * (g < this.gear ? .9 : 1)) g++; if (!back) { if (g > this.gear && k > 5) this._cut = .09; this.gear = g; }
    const rev = clamp(RED * k / (back ? 14 : GEARS[g]) + (k < 9 ? throttle * 3600 * (1 - k / 9) : 0) + (this.nitro ? 200 : 0), IDLE, 8000); this.rpm += (rev - this.rpm) * .12;
    this.steerAngle = clamp(st * (.12 + .4 / (1 + k * .06)) * (1 - D) + (slip * -.8 + st * .1) * D, -.6, .6);
    const spinUp = throttle > .9 && !back && k < 12 && k > .3 ? (s.drive === 'RWD' ? .6 : .4) : 0, lock = brake > .8 && k > 8 ? .3 : 0;
    this.wheels.forEach((w, i) => { w.steer = i < 2 ? this.steerAngle : 0; w.spin += (u + (i > 1 ? spinUp * 14 : 0)) / s.radius * DT; w.slide = Math.max(lock, i > 1 ? Math.max(spinUp, D * clamp(V / 14, 0, 1) * .95, clamp(Math.abs(v0) / 9 - .4, 0, 1)) : 0); });
    this._ax += (a - this._ax) * DT / .07; this._ay += (-this.yawRate * u - this._ay) * DT / .07;
    // springs. +pitch = nose down, +roll = left side up (three.js rotation.x / rotation.z)
    this._pv += ((-clamp(this._ax, -30, 30) * .0032 - this.pitch) * 110 - this._pv * 11) * DT; this.pitch += this._pv * DT;
    this._rv += ((-clamp(this._ay, -30, 30) * .0036 - this.roll) * 110 - this._rv * 11) * DT; this.roll += this._rv * DT;
    this._hv += (-this.heave * 160 - this._hv * 14) * DT; this.heave += this._hv * DT;
  }
}

/** 0..1: how much of another car's wake this one sits in. */
export function wakeOf(c, all) {
  let w = 0; if (c.speed > 22) for (const o of all) { if (o === c || o.speed < 18) continue; const dx = o.x - c.x, dz = o.z - c.z, sy = Math.sin(c.yaw), cy = Math.cos(c.yaw), al = dx * sy + dz * cy, la = Math.abs(dz * sy - dx * cy); if (al > 4 && al < 32 && la < 2.6) w = Math.max(w, Math.min(1, 1.5 - al / 24) * Math.min(1, 2.2 - la / 1.2)); }
  return Math.max(0, w);
}

// ---- collisions ----
// Velocity of the point (rx, rz) metres from the centre, world frame: centre + yawRate about +y.
const pvx = (c, rz) => c.vx + c.yawRate * rz;
const pvz = (c, rx) => c.vz - c.yawRate * rx;
const arm = (rx, rz, nx, nz) => rz * nx - rx * nz;
function push(c, rx, rz, jx, jz) {
  c.vx += jx / c.spec.mass; c.vz += jz / c.spec.mass;
  c.yawRate += (rz * jx - rx * jz) / c.inertia;
}
function refresh(c) { c.speed = c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw); }

/** dist(x, z) -> { lat, tx, tz, half, slope } (track.locate; half and slope may be left out). Pushes the car off the barriers; returns impact speed. */
export function hitWalls(car, dist) {
  const s = car.spec, hl = s.length / 2, hw = s.width / 2;
  const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
  const centre = dist(car.x, car.z);
  if (Math.abs(centre.lat) < (centre.half ?? HALF) - Math.hypot(hl, hw) - .9) return 0;      // .9: the wall may be closer at one end of the car than at its middle
  let impact = 0, deep = 0, ox = 0, oz = 0;
  for (let i = 0; i < 4; i++) {
    const f = i < 2 ? hl : -hl, g = i & 1 ? hw : -hw;
    const rx = f * sy - g * cy, rz = f * cy + g * sy;
    const p = dist(car.x + rx, car.z + rz), pen = Math.abs(p.lat) - (p.half ?? HALF);
    if (!(pen > 0)) continue;
    const side = Math.sign(p.lat), tilt = p.slope ?? 0, l = Math.hypot(1, tilt), nx = (-p.tz * side - p.tx * tilt) / l, nz = (p.tx * side - p.tz * tilt) / l;   // outward, square to a wall that may be widening or narrowing
    if (pen > deep) { deep = pen; ox = -nx * pen; oz = -nz * pen; }
    const vn = pvx(car, rz) * nx + pvz(car, rx) * nz;
    if (vn <= 0) continue;
    const an = arm(rx, rz, nx, nz), jn = 1.05 * vn / (1 / s.mass + an * an / car.inertia);
    push(car, rx, rz, -nx * jn, -nz * jn);
    const tx = -nz, tz = nx, vt = pvx(car, rz) * tx + pvz(car, rx) * tz, at = arm(rx, rz, tx, tz);
    const jt = Math.min(.15 * jn, Math.abs(vt) / (1 / s.mass + at * at / car.inertia)) * Math.sign(vt);
    push(car, rx, rz, -tx * jt, -tz * jt);
    if (vn > impact) impact = vn;
  }
  car.x += ox; car.z += oz;
  if (deep > 0) {                                                          // turn the nose along the wall, so a brush costs little and never pins the car
    const go = car.vx * centre.tx + car.vz * centre.tz < 0 ? -1 : 1, off = turnTo(Math.atan2(centre.tx * go, centre.tz * go) - car.yaw) ; if (Math.abs(off) < 1.1 && car.speed > 3) { car.yaw += off * .1; car.yawRate *= .8; car._side = 0; }
    refresh(car);
  }
  return impact;
}

const box = c => { const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw); return { c, fx: sy, fz: cy, rx: -cy, rz: sy, hl: c.spec.length / 2, hw: c.spec.width / 2 }; };
const extent = (b, nx, nz) => b.hl * Math.abs(b.fx * nx + b.fz * nz) + b.hw * Math.abs(b.rx * nx + b.rz * nz);

/** Oriented boxes (SAT) with impulse and friction; returns closing speed. */
export function hitCars(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  if (!(dx * dx + dz * dz < 36)) return 0;
  const A = box(a), B = box(b);
  let over = 1e9, nx = 0, nz = 0;
  for (let i = 0; i < 4; i++) {
    const o = i < 2 ? A : B, ax = i & 1 ? o.rx : o.fx, az = i & 1 ? o.rz : o.fz;
    const d = dx * ax + dz * az, p = extent(A, ax, az) + extent(B, ax, az) - Math.abs(d);
    if (p <= 0) return 0;
    if (p < over) { over = p; const s = d < 0 ? -1 : 1; nx = ax * s; nz = az * s; }
  }
  // contact point: average of the corners of each box that lie inside the other
  let cx = 0, cz = 0, n = 0;
  for (let j = 0; j < 8; j++) {
    const o = j < 4 ? A : B, other = j < 4 ? B : A, f = j & 2 ? o.hl : -o.hl, g = j & 1 ? o.hw : -o.hw;
    const px = o.c.x + o.fx * f + o.rx * g, pz = o.c.z + o.fz * f + o.rz * g, qx = px - other.c.x, qz = pz - other.c.z;
    if (Math.abs(qx * other.fx + qz * other.fz) <= other.hl + .02 && Math.abs(qx * other.rx + qz * other.rz) <= other.hw + .02) { cx += px; cz += pz; n++; }
  }
  if (n) { cx /= n; cz /= n; } else { cx = (a.x + b.x) / 2; cz = (a.z + b.z) / 2; }
  const ax = cx - a.x, az = cz - a.z, bx = cx - b.x, bz = cz - b.z;
  const ia = 1 / a.spec.mass, ib = 1 / b.spec.mass;
  const k = over / (ia + ib);
  a.x -= nx * k * ia; a.z -= nz * k * ia; b.x += nx * k * ib; b.z += nz * k * ib;
  const mass = (tx, tz) => ia + ib + arm(ax, az, tx, tz) ** 2 / a.inertia + arm(bx, bz, tx, tz) ** 2 / b.inertia;
  const vn = (pvx(a, az) - pvx(b, bz)) * nx + (pvz(a, ax) - pvz(b, bx)) * nz;
  if (vn <= 0) return 0;
  const jn = 1.2 * vn / mass(nx, nz);
  push(a, ax, az, -nx * jn, -nz * jn); push(b, bx, bz, nx * jn, nz * jn);
  const tx = -nz, tz = nx;
  const vt = (pvx(a, az) - pvx(b, bz)) * tx + (pvz(a, ax) - pvz(b, bx)) * tz;
  const jt = Math.min(.3 * jn, Math.abs(vt) / mass(tx, tz)) * Math.sign(vt);
  push(a, ax, az, -tx * jt, -tz * jt); push(b, bx, bz, tx * jt, tz * jt);
  refresh(a); refresh(b);
  return vn;
}
