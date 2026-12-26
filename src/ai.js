// Rival drivers: a shared racing line, a per-car speed profile, pure-pursuit steering, traffic and recovery.
import { HALF, track, wrap, at, locate } from './track.js';
import { gripAt, brakeAt, pullAt, SPECS } from './physics.js';

let N, ds, X, Z, TX, TZ;
const MARGIN = 1.9;      // how close to the wall a driver plans to put the middle of the car; the racing line itself takes only a tenth of the extra width in bends, the rest is room to slide
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const mod = i => ((i % N) + N) % N;

// lateral offset (metres right of centre) that minimises curvature, coarse to fine
function relax() {
  const { N, X, Z, TX, TZ } = track, E = track.W.map(w => HALF - MARGIN + .1 * (w - HALF)), o = new Float64Array(N), px = Float64Array.from(X), pz = Float64Array.from(Z);      // px, pz: where the line runs now; all local, which runs much faster
  for (const k of [24, 12, 6, 3, 1]) for (let it = 0; it < 250; it++) for (let i = 0; i < N; i++) {
    const a = i < k ? i - k + N : i - k, b = i + k >= N ? i + k - N : i + k, c = i < 2 * k ? i - 2 * k + N : i - 2 * k, d = i + 2 * k >= N ? i + 2 * k - N : i + 2 * k;
    const tx = (4 * (px[a] + px[b]) - px[c] - px[d]) / 6 - px[i], tz = (4 * (pz[a] + pz[b]) - pz[c] - pz[d]) / 6 - pz[i]; let w = o[i] + .7 * (-tx * TZ[i] + tz * TX[i]); const e = E[i]; w = o[i] = w < -e ? -e : w > e ? e : w;
    px[i] = X[i] - TZ[i] * w; pz[i] = Z[i] + TX[i] * w;
  }
  return Float32Array.from(o);
}
export let line;
let curv;            // curvature of the racing line itself
const bends = () => Float64Array.from({ length: N }, (_, i) => {
  const p = j => { j = mod(j); return [X[j] - TZ[j] * line[j], Z[j] + TX[j] * line[j]]; };
  const [ax, az] = p(i - 4), [bx, bz] = p(i), [cx, cz] = p(i + 4);
  const d = Math.hypot(bx - ax, bz - az) * Math.hypot(cx - bx, cz - bz) * Math.hypot(cx - ax, cz - az);
  return Math.abs(2 * ((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / d);
});

/** Target speed per sample: grip in the bend, then braking (backward) and power (forward) passes with the grip the bend leaves over. */
function profile(s, brakesOnly) {
  const v = new Float32Array(N), base = .86 * gripAt(s, 0), extra = .86 * (gripAt(s, 1) - gripAt(s, 0)), left = j => Math.sqrt(1 - Math.min(.96, (v[j] * v[j] * curv[j] / gripAt(s, v[j])) ** 2));
  for (let i = 0; i < N; i++) v[i] = Math.min(100, Math.sqrt(base / Math.max(curv[i] - extra, 1e-4)));
  for (let n = 2 * N; n >= 0; n--) { const i = mod(n), j = mod(n + 1); v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * ds * .8 * brakeAt(s, v[j]) * left(j))); }
  if (brakesOnly) return v;
  for (let n = 0; n <= 2 * N; n++) { const i = mod(n), j = mod(n - 1); v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * ds * Math.max(pullAt(s, v[j]), 0) * left(j))); }
  return v;
}
const profiles = new Map();
const profileFor = s => profiles.get(s) || profiles.set(s, profile(s)).get(s);
/** 0 to 1: how soon this car must brake for what lies ahead. 1 means now, .25 about .85 s from now. */
export function brakeCue(car, i) {
  const v = car.speed, k = Math.sqrt(car.spec.mu / SPECS.kestrel.mu); if (v < 14) return 0;
  for (let n = 0; n < 4; n++) if (v > line.limit[mod(i + Math.round((.25 + n * .25) * v / ds))] * k * .98) return 1 - n / 4;
  return 0;
}
/** Works out the racing line for the current track. Call after setTrack. line.speed is the target speed (m/s) per sample for a middling car; Drivers build their own per spec. line.limit is the fastest a car may be there and still brake in time. */
export function learn() { ({ N, ds, X, Z, TX, TZ } = track); line = relax(); curv = bends(); profiles.clear(); line.speed = profile(SPECS.kestrel); line.limit = profile(SPECS.kestrel, true); }
learn();

export class Driver {
  constructor(car, { skill = .8, seed = 1 } = {}) {
    this.car = car; car.flick = false;
    let h = (seed * 2654435761) >>> 0;
    const rnd = () => ((h = (Math.imul(h ^ (h >>> 15), 2246822519) + 1) >>> 0) / 4294967296);
    this.pace = .9 + .09 * clamp(skill, 0, 1) + (rnd() - .5) * .015;
    this.lane = (rnd() - .5) * .9;          // personal line bias, metres
    this.look = 5 + rnd() * 1.5;
    this.speed = profileFor(car.spec);
    this.offset = 0; this.stuck = 0; this.back = 0; this.hint = -1;
  }

  update(dt, cars = []) {
    const car = this.car, inp = car.input, me = locate(car.x, car.z, this.hint);
    this.hint = me.i;
    const v = car.speed, sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
    if (inp.handbrake) this.stuck = 0;   // held on the grid by the game (this driver never pulls it), so not stuck
    inp.handbrake = 0; inp.boost = 0;

    // heading error to the track, positive = the track points to our right
    const err = Math.atan2(-me.tx * cy + me.tz * sy, me.tx * sy + me.tz * cy);
    if (this.back > 0) {
      this.back -= dt;
      inp.throttle = 0; inp.brake = 1;
      inp.steer = Math.abs(err) > .25 ? -Math.sign(err) : clamp(me.lat * .2, -1, 1);
      if (this.back <= 0) { this.stuck = -1; inp.brake = 0; }
      return;
    }
    const slow = Math.abs(v) < 2 || (Math.abs(err) > 1.9 && v < 6);    // negative = grace period after reversing
    this.stuck = slow ? this.stuck + dt : Math.min(this.stuck + dt, 0);
    if (this.stuck > 1.4) { this.back = 1.6; this.stuck = 0; }

    const ld = this.look + .42 * Math.max(v, 0);
    const ts = mod(Math.round((me.s + ld) / ds));
    const edge = track.W[ts] - MARGIN, base = clamp(line[ts] + this.lane, -edge, edge);

    // traffic
    let want = 0, limit = 1e9;
    for (const o of cars) {
      if (o === car) continue;
      const dx = o.x - car.x, dz = o.z - car.z;
      if (dx * dx + dz * dz > 1600) continue;
      const them = locate(o.x, o.z, me.i);
      let gap = wrap(them.s - me.s); if (gap > track.length / 2) gap -= track.length;
      const side = them.lat - me.lat, reach = 9 + Math.max(0, v - o.speed) * 1.2;
      if (gap > 4.8 && gap < reach && Math.abs(them.lat - (base + this.offset)) < 3) {
        const pass = them.lat > 0 ? them.lat - 3.2 : them.lat + 3.2;
        want = pass - base;
        if (gap < 5.5 + Math.max(0, v - o.speed) * .5 && Math.abs(side) < 2.3) limit = Math.min(limit, Math.max(o.speed, 0) + (gap - 4.8) + .5);
      } else if (Math.abs(gap) <= 4.8 && Math.abs(side) < 3.4) {
        want = them.lat - (side > 0 ? 3.4 : -3.4) - base;     // alongside: keep a lane
      }
    }
    this.offset += clamp(want - this.offset, -5 * dt, 5 * dt);
    const lat = clamp(base + this.offset, .4 - edge, edge - .4);

    // pure pursuit: ask for the turn that passes through the aim point
    const p = at(me.s + ld), dx = p.x - p.tz * lat - car.x, dz = p.z + p.tx * lat - car.z;
    const f = dx * sy + dz * cy, r = -dx * cy + dz * sy;
    const eta = Math.atan2(r, f);
    inp.steer = Math.abs(eta) > 1.6 ? Math.sign(eta) : clamp(2 * Math.sin(eta) / Math.max(Math.hypot(f, r), 3) * Math.max(v, 3) / Math.max(car.maxTurn, .2), -1, 1);

    // speed
    let target = Math.min(this.speed[mod(me.i + 1)], this.speed[mod(me.i + Math.round(Math.max(v, 0) * .2 / ds) + 1)]) * this.pace;
    target *= 1 - Math.min(.2, Math.abs(this.offset) * .05);      // off the ideal line, so ease off
    target *= 1 - clamp((Math.abs(me.lat - line[me.i] - this.lane - this.offset) - 1) * .08, 0, .3);      // knocked wide: slow down until it is back where it planned to be
    if (Math.abs(eta) > .8) target = Math.min(target, 9);
    target = Math.min(target, limit);
    const e = target - v;
    const throttle = clamp(e * .6 + .25, 0, 1);
    inp.brake = v > 2 ? clamp((-e - .4) * .35, 0, 1) : 0;
    inp.throttle = inp.brake > 0 ? 0 : throttle;
    inp.boost = e > (car.nitro ? 5 : 12) && v > 28 && Math.abs(inp.steer) < (car.nitro ? .3 : .12) && car.boost > (car.nitro ? .02 : .5) ? 1 : 0;
  }
}
