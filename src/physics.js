// Four-wheel planar car model. No imports. SI units; yaw 0 faces +Z, forward = (sin, cos), right = (-cos, sin).
// Positive yawRate turns LEFT; steer/steerAngle positive turns RIGHT.
export const DT = 1 / 120;
const SUB = 4, H = DT / SUB, G = 9.81, RHO = 1.225, HALF = 9;   // HALF mirrors track.js (physics has no imports)
const V0 = 3;                       // slip denominator floor, keeps tyres calm at a crawl
const PEAK_K = .09, PEAK_A = .12;   // slip ratio and tan(slip angle) at peak grip
const MF_C = 1.4, MF_B = Math.tan(Math.PI / (2 * MF_C));        // curve peaks at 1, tails off to 0.81
const EFF = .9, IDLE = 1000, RED = 8000, LOCK = .6, RPM = 30 / Math.PI;
const BOOST_W = [0, 180e3, 290e3, 420e3], BURN = [0, 1 / 4, 1 / 3.4, 1 / 2.6];   // boost stages: normal, perfect second tap, double tap on a full bar
export const PERFECT = [.8, 1.25], DOUBLE = .3;   // seconds after the first tap
const DRIFT_MIN = .10, DRIFT_MAX = .66;   // body angle held with the wheel centred / at full lock, rad

const spec = o => Object.freeze({
  wheelbase: 2.795, final: 3.5, gears: Object.freeze([3.2, 2.25, 1.72, 1.4, 1.18, 1.02]), reverse: 3.0,
  brake: 9500, shift: .14, slide: 1, nitro: 1, tank: 1, ...o,
});
export const SPECS = Object.freeze({
  kestrel: spec({ name: 'Kestrel', mass: 1480, power: 480e3, torque: 720, drive: 'AWD', front: .4, track: 1.96, radius: .385, length: 4.36, width: 2.20,
    wf: .50, h: .45, roll: .54, mu: 1.07, rearGrip: 1.05, cda: .92, cla: 1.6, aeroF: .43, tc: .13, lsd: .06 }),
  vanta: spec({ name: 'Vanta', mass: 1290, power: 560e3, torque: 760, drive: 'RWD', front: 0, track: 2.09, radius: .397, length: 4.62, width: 2.36,
    wf: .46, h: .42, roll: .53, mu: 1.10, rearGrip: 1.08, cda: 1.1, cla: 3.4, aeroF: .41, tc: .15, lsd: .1 }),
  mako: spec({ name: 'Mako', mass: 1720, power: 620e3, torque: 900, drive: 'AWD', front: .45, track: 2.00, radius: .404, length: 4.53, width: 2.22, wheelbase: 2.965,
    wf: .54, h: .48, roll: .60, mu: 1.07, rearGrip: 1.07, cda: 1.0, cla: 1.5, aeroF: .43, tc: .12, lsd: .06 }),
  ronin: spec({ name: 'Ronin', mass: 1330, power: 500e3, torque: 740, drive: 'RWD', front: 0, track: 2.14, radius: .400, length: 4.50, width: 2.34,
    wf: .48, h: .43, roll: .56, mu: 1.09, rearGrip: 1.09, cda: .98, cla: 2.2, aeroF: .42, tc: .09, lsd: .1, slide: 1.18 }),
  comet: spec({ name: 'Comet', mass: 1390, power: 735e3, torque: 980, drive: 'AWD', front: .3, track: 2.02, radius: .393, length: 4.95, width: 2.24,
    wf: .47, h: .40, roll: .53, mu: 1.12, rearGrip: 1.09, cda: .98, cla: 3.0, aeroF: .42, tc: .13, lsd: .08, slide: .85 }),
  dune: spec({ name: 'Dune', mass: 1590, power: 520e3, torque: 860, drive: 'AWD', front: .42, track: 2.12, radius: .450, length: 4.40, width: 2.32,
    wf: .52, h: .54, roll: .55, mu: 1.08, rearGrip: 1.05, cda: 1.12, cla: 1.5, aeroF: .43, tc: .13, lsd: .08, slide: 1.1 }),
});

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const unit = v => v > 0 ? (v < 1 ? +v : 1) : 0;                 // NaN -> 0
const signed = v => v > 0 ? unit(v) : -unit(-v);
// magic formula divided by slip: force per unit of normalised slip
const secant = x => x > 1e-6 ? Math.sin(MF_C * Math.atan(MF_B * x)) / x : MF_C * MF_B;
// torque curve over rpm fraction: (0, .8) (.66, 1) (1, .8)
const curve = x => x < .66 ? .8 + .2 * Math.max(x, 0) / .66 : 1 - .2 * (Math.min(x, 1) - .66) / .34;

export class Car {
  constructor(s, x = 0, z = 0, yaw = 0) {
    this.spec = s;
    this.input = { steer: 0, throttle: 0, brake: 0, handbrake: 0, boost: 0 };
    this.x = x; this.z = z; this.yaw = yaw;
    this.vx = this.vz = this.yawRate = this.speed = this.steerAngle = 0;
    this.maxSteer = LOCK; this.rpm = IDLE; this.gear = 1;
    this.pitch = this.roll = this.heave = 0; this.boost = 1;
    this.nitro = 0; this.nitroT = 0; this._press = false; this._full = false; this._late = false;   // boost stage 0..3, seconds in it
    this._tap = 0; this.drift = 0; this._side = 0;            // 0..1 how much of a held slide we are in; +1 = sliding through a right turn
    this.a = s.wheelbase * (1 - s.wf); this.b = s.wheelbase * s.wf;   // CG to front / rear axle
    this.inertia = s.mass * 1.7;
    this.wheels = [0, 1, 2, 3].map(i => ({ spin: 0, omega: 0, steer: 0, load: s.mass * G * (i < 2 ? s.wf : 1 - s.wf) / 2, slipRatio: 0, slipAngle: 0, slide: 0 }));
    this._steer = this._ax = this._ay = this._shift = this._hold = this._pv = this._rv = this._hv = 0;
  }

  step() {
    const s = this.spec, inp = this.input, m = s.mass, L = s.wheelbase, w = this.wheels;
    const steerIn = signed(inp.steer), hand = unit(inp.handbrake);
    let throttle = unit(inp.throttle), brake = unit(inp.brake);
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    let u = this.vx * sy + this.vz * cy, v = -this.vx * cy + this.vz * sy, r = this.yawRate;

    // gearbox direction: hold brake at a standstill for reverse, throttle to go forward again
    if (this.gear > 0) {
      this._hold = brake > .5 && throttle < .1 && Math.abs(u) < .6 ? this._hold + DT : 0;
      if (this._hold > .3) { this.gear = -1; this._hold = 0; }
    } else if (throttle > .1 && brake < .5 && u > -.6) this.gear = 1;
    if (this.gear < 0) { const t = throttle; throttle = brake; brake = t; }
    const dir = this.gear < 0 ? -1 : 1;
    // a tap of the brake while accelerating into a turn throws the car into a drift instead of slowing it
    if (this.gear > 0 && throttle > .3 && brake > .1 && Math.abs(steerIn) > .3 && u > 14 && this.drift < .05) this._tap = .3;
    else this._tap = Math.max(0, this._tap - DT);
    const kick = this._tap > 0 && Math.abs(steerIn) > .15;
    if (throttle > .3 && (kick || this.drift > .05)) brake = 0;

    // steering: rate limit, reach falls with speed by available grip, gentle countersteer and yaw damping
    const df = .5 * RHO * (u * u + v * v);
    const ayMax = s.mu * (G + df * s.cla / m);
    const rate = (Math.abs(steerIn) < Math.abs(this._steer) || steerIn * this._steer < 0 ? 7 : 4.5) * DT;
    this._steer += clamp(steerIn - this._steer, -rate, rate);
    this.maxSteer = Math.min(LOCK, Math.atan(L * ayMax / Math.max(u * u, 1)) + .05);
    let delta = this._steer * this.maxSteer;
    if (u > 5) {
      const beta = Math.atan2(v, u), over = Math.max(0, Math.abs(beta) - .045);
      const lim = ayMax / u, ref = clamp(-u * Math.tan(delta) / L, -lim, lim);
      const excess = r - clamp(r, Math.min(0, ref) - .08, Math.max(0, ref) + .08);
      delta += clamp(Math.sign(beta) * over * 1.3 + excess * .16, -.4, .4);
    }
    // drift: handbrake or a big power slide starts it, throttle keeps it, steering sets the angle, countersteer or lifting ends it
    const V = Math.hypot(u, v), slipNow = V > 3 ? Math.atan2(v, u) : 0;
    if (u > 7 && this.gear > 0) {
      if ((hand || kick && this.drift < .05) && Math.abs(steerIn) > .15) this._side = Math.sign(steerIn);
      else if (this.drift < .05) this._side = Math.abs(slipNow) > .42 && throttle > .4 && steerIn * slipNow < 0 ? -Math.sign(slipNow) : 0;
    } else this._side = 0;
    const into = this._steer * this._side, held = this._side && brake < .3 && into > -.45 && (hand || kick || (throttle > .15 && slipNow * -this._side > .07));
    this.drift = clamp(this.drift + (held ? 6 : this._side && Math.abs(slipNow) > .07 ? 0 : -2.6) * DT, 0, 1);   // stays with the driver until the car is straight
    if (!this.drift) this._side = 0;
    const D = this.drift;
    let assist = 0;
    if (D > 0) {
      const target = !held ? 0 : -this._side * (into > 0 ? DRIFT_MIN + (DRIFT_MAX * s.slide - DRIFT_MIN) * into : DRIFT_MIN * (1 + into));
      const course = -1.2 * (this._ay * Math.cos(slipNow) - this._ax * Math.sin(slipNow)) / Math.max(V, 5);     // how fast the path itself is turning
      assist = D * clamp((course + (target - slipNow) * 3.4 - r) * 7, -9, 9);
      const roll = Math.atan2(v - this.a * r, Math.max(u, 1));                                             // front wheels follow the path, plus the driver's input
      delta += (roll + this._steer * .14 - delta) * D;
    }
    this.steerAngle = delta = clamp(delta, -LOCK, LOCK);

    // gearbox
    const ratios = s.gears, groundRpm = Math.abs(u) / s.radius * RPM * s.final;
    if (this._shift > 0) this._shift -= DT;
    else if (this.gear > 0) {
      const g = this.gear;
      if (g < ratios.length && groundRpm * ratios[g - 1] > RED * .93) { this.gear++; this._shift = s.shift; }
      else if (g > 1 && groundRpm * ratios[g - 2] < RED * (throttle > .9 ? .84 : .7)) { this.gear--; this._shift = s.shift; }
    }
    const overall = (this.gear < 0 ? s.reverse : ratios[this.gear - 1]) * s.final;
    const nFront = s.front > 0, shareF = s.front * (1 - .75 * D), shareR = 1 - shareF;
    const wheelRpm = ((w[2].omega + w[3].omega) * .5 * shareR + (w[0].omega + w[1].omega) * .5 * shareF) * dir * overall * RPM;
    const rpm = clamp(Math.max(wheelRpm, IDLE + throttle * 3200), IDLE, RED);
    this.rpm += (rpm - this.rpm) * .25;

    // boost: a tap lights it and it burns until empty, or until the driver brakes or lifts
    const press = unit(inp.boost) > 0, tapped = press && !this._press; this._press = press; this.nitroT += DT;
    if (tapped && throttle > 0 && this.gear > 0) {
      const t = this.nitroT;
      if (!this.nitro && this.boost > .04) { this.nitro = 1; this.nitroT = 0; this._full = this.boost > .97; this._late = false; }
      else if (this.nitro === 1 && !this._late) {
        if (t < DOUBLE && this._full) { this.nitro = 3; this.nitroT = 0; }
        else if (t > PERFECT[0] && t < PERFECT[1]) { this.nitro = 2; this.nitroT = 0; }
        else if (t >= DOUBLE) this._late = true;      // one try per boost
      }
    }
    if (this.nitro && (this.boost <= 0 || throttle < .05 || brake > .3 || this.gear < 0)) { this.nitro = 0; this.nitroT = 0; }
    const boosting = this.nitro > 0;
    let drive = 0;
    if (this._shift <= 0 && !hand && wheelRpm < RED) {
      const we = rpm / RPM;
      drive = throttle * Math.min(s.torque * curve(rpm / RED), s.power / we);
      if (this.gear < 0 && u < -12) drive = 0;
      if (!D && u > 5) drive *= clamp(1 - (Math.abs(slipNow) - .08) * 6, .2, 1);     // slides happen when asked for, not by accident
    }
    if (throttle < .05 && wheelRpm > IDLE * 1.3) drive -= .09 * s.torque * Math.min(wheelRpm, RED) / RED;  // engine braking
    const axleT = drive * overall * EFF * dir;
    if (boosting) this.boost = Math.max(0, this.boost - DT * BURN[this.nitro] / s.tank);
    else if (Math.abs(u) > 3) this.boost = Math.min(1, this.boost + DT * (this.drift > .5 && Math.abs(u) > 8 ? .2 : brake > .1 ? .16 : throttle < .1 ? .06 : 0));

    const push = boosting ? BOOST_W[this.nitro] * s.nitro * throttle / Math.max(V, 26) / m : 0;     // straight from the jets, so it never spins the wheels
    for (let n = 0; n < SUB; n++) {
      const q = .5 * RHO * (u * u + v * v), down = q * s.cla;
      const long = m * this._ax * s.h / L, latF = m * this._ay * s.h / s.track;
      const front = m * G * s.wf + down * s.aeroF - long, rear = m * G * (1 - s.wf) + down * (1 - s.aeroF) + long;
      let Ff = 0, Fr = 0, T = 0;
      for (let i = 0; i < 4; i++) {
        const wh = w[i], isF = i < 2, side = i & 1 ? 1 : -1;
        const px = isF ? this.a : -this.b, py = side * s.track / 2;
        const Fz = wh.load = Math.max(0, (isF ? front : rear) / 2 - side * latF * (isF ? s.roll : 1 - s.roll));
        const d = isF ? delta : 0, cd = Math.cos(d), sd = Math.sin(d);
        const up = u + py * r, vp = v - px * r;
        const vl = up * cd + vp * sd, vs = -up * sd + vp * cd;
        const R = s.radius, den = Math.max(Math.abs(vl), V0);
        const share = isF ? shareF : shareR, driven = share > 0;
        const I = 1.2 + (driven ? .15 * overall * overall * share / 2 : 0);
        let om = wh.omega;
        const kap = (om * R - vl) / den, tan = vs / den;
        const sx = kap / PEAK_K, sz = tan / PEAK_A, sig = Math.hypot(sx, sz);
        const mu = s.mu * (isF ? 1 : s.rearGrip) * Math.max(.7, 1 - .07 * (Fz / (m * G / 4) - 1));
        const max = mu * Fz;
        const perSlip = max * secant(Math.abs(sx));
        let fx = perSlip * sx;
        // friction ellipse: drive and brake force eat into side grip but leave enough to hold a powered slide
        let fy = -max * secant(Math.abs(sz)) * sz * Math.sqrt(1 - .3 * Math.min(1, (fx / Math.max(max, 1)) ** 2)) * (isF ? 1 : (1 - .45 * hand) * (1 - .22 * D));
        // never push harder than would cancel the sideways slip within this sub-step
        const cap = Math.max(Fz / G, 1) * Math.abs(vs) / H;
        fy = clamp(fy, -cap, cap);

        // wheel spin, implicit in the tyre's own stiffness so it cannot ring
        const k = perSlip / PEAK_K * R / den, inertia = I + H * k * R * R;
        let nw = om + H * ((driven ? axleT * share / 2 : 0) - fx * R) / inertia;
        const tb = brake * s.brake * (isF ? .31 : .19) + (isF ? 0 : hand * 4000);
        if (tb > 0) { const dw = H * tb / inertia; nw = nw > dw ? nw - dw : nw < -dw ? nw + dw : 0; }
        if (brake > 0 && !(hand && !isF) && Math.abs(vl) > 3) {      // ABS
          const lim = vl * (1 - PEAK_K * 1.1) / R;
          if (vl > 0 ? nw < lim : nw > lim) nw = lim;
        }
        if (driven && throttle > 0 && !hand) {                       // traction control, loose enough to drift the RWD
          const lim = (vl + dir * (s.tc + (isF ? 0 : .22 * D)) * den) / R;
          if (dir > 0 ? nw > lim : nw < lim) nw = lim;
        }
        fx += k * (nw - om) * R;
        const tot = Math.hypot(fx, fy);
        if (tot > max) { const c = max / tot; fx *= c; fy *= c; }
        wh.omega = nw; wh.spin += nw * H;
        wh.steer = d; wh.slipRatio = kap; wh.slipAngle = Math.atan(tan);
        wh.slide = Math.abs(vl) + Math.abs(vs) + Math.abs(nw * R) < 2 ? 0 : clamp((sig - 1) / 2, 0, 1);

        const bf = fx * cd - fy * sd, br = fx * sd + fy * cd;
        Ff += bf; Fr += br; T += py * bf - px * br;
      }
      // limited slip: pull each driven axle's wheels together
      for (let i = nFront ? 0 : 2; i < 4; i += 2) {
        const d = (w[i].omega - w[i + 1].omega) * s.lsd / 2;
        w[i].omega -= d; w[i + 1].omega += d;
      }
      const roll = .013 * m * G * clamp(u, -1, 1);
      Ff -= q * s.cda * u / Math.max(Math.hypot(u, v), 1e-9) + roll;
      Fr -= q * s.cda * 1.6 * v / Math.max(Math.hypot(u, v), 1e-9);
      const ax = Ff / m + push, ay = Fr / m;
      this._ax += (ax - this._ax) * H / .08;
      this._ay += (ay - this._ay) * H / .08;
      const du = (ax - r * v) * H, dv = (ay + r * u) * H;
      u += du; v += dv;
      r += (T / this.inertia + assist) * H;
    }

    // a held drift keeps most of its speed and bends the path tighter than the tyres alone would
    const held2 = D * (held && throttle > .3 ? 1 : 0);
    if (held2 > 0) {
      const now = Math.hypot(u, v), k = now < V ? (now + .75 * held2 * (V - now)) / Math.max(now, 1) : 1, e = -.2 * held2 * (this._ay * Math.cos(slipNow) - this._ax * Math.sin(slipNow)) / Math.max(V, 5) * DT;
      const c = Math.cos(e) * k, n = Math.sin(e) * k, u0 = u; u = c * u + n * v; v = c * v - n * u0;
    }

    // park: kill residual creep so a stopped car stays put
    if (throttle === 0 && Math.abs(u) < .08 && Math.abs(v) < .08 && Math.abs(r) < .03) {
      u = v = r = 0; this._ax = this._ay = 0;
      for (let i = 0; i < 4; i++) w[i].omega = 0;
    }
    const sp = Math.hypot(u, v);
    if (sp > 115) { u *= 115 / sp; v *= 115 / sp; }
    r = clamp(r, -7, 7);

    // u, v are in the body frame as it is after this step, so convert with the new yaw
    this.yaw += r * DT; this.yawRate = r; this.speed = u;
    const s1 = Math.sin(this.yaw), c1 = Math.cos(this.yaw);
    this.vx = u * s1 - v * c1; this.vz = u * c1 + v * s1;
    this.x += this.vx * DT; this.z += this.vz * DT;

    // body pose springs. +pitch = nose down, +roll = left side up (three.js rotation.x / rotation.z)
    this._pv += ((-this._ax * .0035 - this.pitch) * 90 - this._pv * 13) * DT; this.pitch += this._pv * DT;
    this._rv += ((-this._ay * .0045 - this.roll) * 90 - this._rv * 13) * DT; this.roll += this._rv * DT;
    this._hv += ((-.5 * RHO * sp * sp * s.cla / 4e5 - this.heave) * 90 - this._hv * 13) * DT; this.heave += this._hv * DT;
  }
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
    const an = arm(rx, rz, nx, nz), jn = 1.15 * vn / (1 / s.mass + an * an / car.inertia);
    push(car, rx, rz, -nx * jn, -nz * jn);
    const tx = -nz, tz = nx, vt = pvx(car, rz) * tx + pvz(car, rx) * tz, at = arm(rx, rz, tx, tz);
    const jt = Math.min(.25 * jn, Math.abs(vt) / (1 / s.mass + at * at / car.inertia)) * Math.sign(vt);
    push(car, rx, rz, -tx * jt, -tz * jt);
    if (vn > impact) impact = vn;
  }
  car.x += ox; car.z += oz;
  if (deep > 0) refresh(car);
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
