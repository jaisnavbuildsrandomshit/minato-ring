// Arcade car model. No imports. SI units; yaw 0 faces +Z, forward = (sin, cos), right = (-cos, sin).
// Positive yawRate turns LEFT; steer/steerAngle positive turns RIGHT.
// The steering asks for a turn rate the tyres can always deliver, so the car never washes out or spins by itself; a drift is a mode the driver chooses.
export const DT = 1 / 120;
const G = 9.81, HALF = 9;   // HALF mirrors track.js (physics has no imports)
const RED = 8000, IDLE = 1000, GEARS = [0, 14, 25, 37, 50, 64, 80];                    // speeds (m/s) where the gearbox changes, for the sound and the dial
const PUSH = 15, BURN = 1 / 4.2;                                                       // nitro: push (m/s²) and share of the tank used per second

const spec = o => Object.freeze({ launch: 14, slide: 1, nitro: 1, tank: 1, ...o });
// launch: hardest pull from rest (m/s²); mu: grip; cla: extra grip at speed; slide: how far the tail hangs out
export const SPECS = Object.freeze({
  kestrel: spec({ name: 'Kestrel', mass: 1480, power: 480e3, drive: 'AWD', radius: .40, length: 4.56, width: 2.24, mu: 1.07, cda: .92, cla: 1.6 }),
  vanta: spec({ name: 'Vanta', mass: 1290, power: 500e3, drive: 'RWD', launch: 12.5, radius: .40, length: 4.80, width: 2.24, mu: 1.11, cda: 1.08, cla: 2.8 }),
  mako: spec({ name: 'Mako', mass: 1720, power: 640e3, drive: 'RWD', launch: 13, radius: .43, length: 4.80, width: 2.24, mu: 1.02, cda: 1.0, cla: 1.4, slide: 1.1 }),
  ronin: spec({ name: 'Ronin', mass: 1330, power: 470e3, drive: 'RWD', launch: 12.5, radius: .40, length: 4.56, width: 2.40, mu: 1.06, cda: .98, cla: 1.8, slide: 1.25 }),
  comet: spec({ name: 'Comet', mass: 1390, power: 620e3, drive: 'AWD', launch: 15, radius: .40, length: 5.20, width: 2.24, mu: 1.08, cda: .98, cla: 2.4, slide: .85 }),
  dune: spec({ name: 'Dune', mass: 1590, power: 520e3, drive: 'AWD', launch: 15.5, radius: .48, length: 4.24, width: 2.24, mu: 1.05, cda: 1.05, cla: 1.4, slide: 1.12 }),
});

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const unit = v => v > 0 ? (v < 1 ? +v : 1) : 0;                 // NaN -> 0
const signed = v => v > 0 ? unit(v) : -unit(-v);
const turnTo = a => Math.atan2(Math.sin(a), Math.cos(a));

/** Sideways grip in m/s² at a given speed. The rival drivers plan with the same number. */
export const gripAt = (s, V) => s.mu * (22 + .0015 * s.cla * V * V);
/** Pull in m/s² at full throttle, air drag included. */
export const pullAt = (s, V) => Math.min(s.launch, .92 * s.power / s.mass / Math.max(V, 1)) - 1.07 * s.cda * V * V / s.mass;

export class Car {
  constructor(s, x = 0, z = 0, yaw = 0) {
    this.spec = s;
    this.input = { steer: 0, throttle: 0, brake: 0, handbrake: 0, boost: 0 };
    this.guide = 0;                                             // rad to the right the road wants us to turn, set by the game for its players
    this.x = x; this.z = z; this.yaw = yaw;
    this.vx = this.vz = this.yawRate = this.speed = this.steerAngle = 0;
    this.maxTurn = 1; this.rpm = IDLE; this.gear = 1;
    this.pitch = this.roll = this.heave = 0; this.boost = 1;
    this.nitro = 0; this.nitroT = 0; this.wake = 0;             // nitro burning, and for how long; wake 0..1: how deep in another car's slipstream
    this.flick = true;                                          // a tap of the throttle may start a drift; computer drivers turn this off
    this._tap = this._dab = this._lift = this._flip = this._cut = this._held = 0; this.drift = 0; this._side = 0; this._out = 0;      // drift 0..1; side +1 = sliding through a right turn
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
    this._dab = jab ? .2 : brake > .1 && throttle > .3 ? .15 : Math.max(0, this._dab - DT);       // a dab just before turning in counts too
    if (!back && throttle > .3 && this._dab && Math.abs(steerIn) > .25 && !this._side) this._tap = .3; else this._tap = Math.max(0, this._tap - DT);
    if (!this._side && !back && u > 11 && Math.abs(steerIn) > .25 && (hand > .5 || this._tap)) { this._side = Math.sign(steerIn); this._out = this._flip = 0; this._hv += 1.1; }
    const into = st * this._side; if (this._tap || this._side && throttle > .3) brake = 0;
    if (this._side) {
      this._out = u < 8 || inp.brake > .3 && throttle < .3 ? this._out + DT * 2 : throttle < .1 && !hand || into < .1 && into > -.35 && !hand ? this._out + DT : 0; if (this._out > .3) this._side = 0;
      this._flip = into < -.35 ? this._flip + DT : 0; if (this._side && this._flip > .24) { this._side *= -1; this._flip = 0; this._hv += .9; }
    }
    const D = this.drift = clamp(this.drift + (this._side ? 7 : -4) * DT, 0, 1); if (this._side) this._was = this._side; const side = this._was ?? 1, lean = st * side;

    // nitro: burns while the button is held. Sliding fills the tank, so does a rival's slipstream
    this.nitro = unit(inp.boost) > 0 && throttle > .05 && inp.brake < .3 && !back && this.boost > (this.nitro ? 0 : .04) ? 1 : 0; this.nitroT = this.nitro ? this.nitroT + DT : 0;
    if (this.nitro) this.boost = Math.max(0, this.boost - DT * BURN / s.tank);
    else if (Math.abs(u) > 3) this.boost = Math.min(1, this.boost + DT * (.02 + (D > .5 ? .22 : 0) + .09 * this.wake));

    // along the car
    const dir = back ? -1 : 1, moving = Math.min(1, V), grip = gripAt(s, V);
    let a = throttle * (back ? (u > -14 ? 11 : 0) : Math.max(0, pullAt(s, V) + 1.07 * s.cda * V * V / s.mass)) * dir * (1 - .12 * D); this._cut = Math.max(0, this._cut - DT); if (this._cut) a *= .25;      // the engine lets go for a moment while it changes gear
    if (this.nitro) a += PUSH * Math.min(1, .55 + this.nitroT * .6) * s.nitro * throttle * Math.max(0, 1 - V / 118);
    a -= Math.sign(u) * moving * (1.07 * s.cda * u * u / s.mass * (1 - .5 * this.wake) + brake * 27 + (D < .1 ? hand * 9 : 0) + (throttle < .05 ? 2.4 : 0) + Math.abs(st) * V * .03 * (1 - D) + D * 1.8 * Math.max(0, lean));

    // turning
    const path = V > 2 ? Math.atan2(vx, vz) : this.yaw, slip = turnTo(path - this.yaw); this.maxTurn = Math.min(.18 * Math.abs(u), grip * (1 + .15 * brake - .05 * throttle * fast) / Math.max(Math.abs(u), 4));      // the brakes load the nose, the throttle lifts it
    let want = -st * this.maxTurn * (u < 0 ? -1 : 1), swing = 0;
    if (Math.abs(slip) > .5 && u > 4 && D < .1) want += slip * 3;                                                       // knocked sideways: come back round
    want -= clamp(this.guide, -.4, .4) * 2.4 * (1 - Math.min(1, Math.abs(steerIn) * 1.6)) * (u > 6 ? 1 - D : 0);       // hands off, the car follows the road
    if (D > 0) {
      swing = -side * grip * (lean > 0 ? .7 + .68 * lean : .7 + lean) / Math.max(V, 8);                                 // the path bends tighter than plain grip allows
      const angle = side * s.slide * (lean > 0 ? .24 + .42 * lean + .08 * hand : .24 * (1 + lean)) * (this._side ? 1 : 0);
      want += (swing * (this._side ? 1 : 0) + clamp((slip - angle) * 5.5, -3.8, 3.8) - want) * D;
    }
    this.yawRate += (want - this.yawRate) * Math.min(1, (16 - 5 * Math.max(fast, D)) * DT); this.yaw += this.yawRate * DT;      // a slide swings with weight behind it

    // push along the nose (along the path while drifting), then let the tyres pull the path round to the nose without losing speed
    const f = this.yaw + slip * D; vx += Math.sin(f) * a * DT; vz += Math.cos(f) * a * DT;
    sy = Math.sin(this.yaw); cy = Math.cos(this.yaw); u = vx * sy + vz * cy; let v = -vx * cy + vz * sy; const v0 = v, now = Math.hypot(u, v);
    v -= clamp(v * (1 - Math.exp(-9 * DT)), -grip * 1.15 * DT, grip * 1.15 * DT) * (1 - (this._side ? D : 0)); if (now > 6 && Math.abs(u) > now * .7) u = Math.sign(u) * Math.sqrt(now * now - v * v);
    vx = u * sy - v * cy; vz = u * cy + v * sy;
    if (this._side) { const e = swing * D * DT, c = Math.cos(e), n = Math.sin(e), x = vx; vx = x * c + vz * n; vz = vz * c - x * n; }
    if (throttle === 0 && now < .15) vx = vz = u = v = 0;
    const sp = Math.hypot(vx, vz); if (sp > 115) { vx *= 115 / sp; vz *= 115 / sp; }
    this.vx = vx; this.vz = vz; this.x += vx * DT; this.z += vz * DT; this.speed = u;

    // what the eye and ear get: gears, wheels, body lean
    const k = Math.abs(u); let g = 1; while (g < 6 && k > GEARS[g] * (g < this.gear ? .9 : 1)) g++; if (!back) { if (g > this.gear && k > 5) this._cut = .11; this.gear = g; }
    const rev = clamp(IDLE + (RED - IDLE) * (back ? k / 14 : .32 * (g > 1) + (.97 - .32 * (g > 1)) * (k - (g > 1 ? GEARS[g - 1] * .86 : 0)) / (GEARS[g] - (g > 1 ? GEARS[g - 1] * .86 : 0))) + (k < 4 ? throttle * 3600 : 0) + (this.nitro ? 350 : 0), IDLE, RED); this.rpm += (rev - this.rpm) * .12;
    this.steerAngle = clamp(st * (.12 + .4 / (1 + k * .06)) * (1 - D) + (slip * -.8 + st * .1) * D, -.6, .6);
    const spinUp = throttle > .9 && !back && k < 10 && k > .3 ? .55 : 0, lock = brake > .8 && k > 8 ? .45 : 0;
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

/** dist(x, z) -> { lat, tx, tz } (track.locate). Pushes the car off the barriers; returns impact speed. */
export function hitWalls(car, dist) {
  const s = car.spec, hl = s.length / 2, hw = s.width / 2;
  const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
  const centre = dist(car.x, car.z);
  if (Math.abs(centre.lat) < HALF - Math.hypot(hl, hw) - .3) return 0;
  let impact = 0, deep = 0, ox = 0, oz = 0;
  for (let i = 0; i < 4; i++) {
    const f = i < 2 ? hl : -hl, g = i & 1 ? hw : -hw;
    const rx = f * sy - g * cy, rz = f * cy + g * sy;
    const p = dist(car.x + rx, car.z + rz), pen = Math.abs(p.lat) - HALF;
    if (!(pen > 0)) continue;
    const side = Math.sign(p.lat), nx = -p.tz * side, nz = p.tx * side;   // outward
    if (pen > deep) { deep = pen; ox = -nx * pen; oz = -nz * pen; }
    const vn = pvx(car, rz) * nx + pvz(car, rx) * nz;
    if (vn <= 0) continue;
    const an = arm(rx, rz, nx, nz), jn = 1.05 * vn / (1 / s.mass + an * an / car.inertia);
    push(car, rx, rz, -nx * jn, -nz * jn);
    const tx = -nz, tz = nx, vt = pvx(car, rz) * tx + pvz(car, rx) * tz, at = arm(rx, rz, tx, tz);
    const jt = Math.min(.06 * jn, Math.abs(vt) / (1 / s.mass + at * at / car.inertia)) * Math.sign(vt);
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
