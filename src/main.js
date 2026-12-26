// Ties everything together: loading, garage, race rules, input, camera, effects and automatic quality.
import * as THREE from 'three';
import './hud.css';
import { track, setTrack, at, locate } from './track.js';
import { MAPS, mapById, gripOf } from './maps.js';
import { skyAt, startOf, DAY } from './sky.js';
import { reseedSigns } from './signs.js';
import { buildWorld, bakeLight, inTunnel } from './world.js';
import { Renderer, QUALITY, PUFFS } from './render.js';
import { NCARS } from './shaders.js';
import { loadCar, CarModel } from './cars.js';
import { Car, SPECS, DT, hitWalls, hitCars, wakeOf, setRoad, gripAt } from './physics.js';
import { Driver, learn, brakeCue } from './ai.js';
import { save, keep, buy, levelsOf, tune, prize, diffOf, PACE } from './upgrades.js';
import { Room } from './net.js';
import { Hud, PAINTS } from './hud.js';
import { Audio } from './audio.js';

const $ = id => document.getElementById(id), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), ease = (dt, k) => 1 - Math.exp(-dt * k);
const fail = m => { $('fail').style.display = 'grid'; $('fail').textContent = m; $('ui').style.display = 'none'; };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const GRID = ['ronin', 'comet', 'vanta', 'mako', 'dune'], NAMES = ['R. Okabe', 'Lindqvist', 'M. Adeyemi', 'Sato J.', 'Varga', 'Ilves'];

const audio = new Audio(), cam = new THREE.PerspectiveCamera(58, 1, .15, 3000), keys = new Set();
let R, hud, mode = 'loading', cars = [], hero, race = null, pick = { id: 'kestrel', paint: 0 }, view = 0, autoQ = true, time = 0, orbit = 0, shake = 0, puffs = [], fade = 0, place = {};

// ---------- maps ----------
async function loadMap(id, rev) {
  const m = mapById(id); if (place.id === m.id && place.rev === rev) return;
  mode = 'busy'; hud.screen('loading'); hud.loading(.04, `Building ${m.name}`); R.cpu = null; await new Promise(r => setTimeout(r, 30));
  reseedSigns(); if (place.id || rev || m !== MAPS[0]) { setTrack(m, rev); setRoad(gripOf(m)); learn(); }   // the first map is ready from the start
  const w = buildWorld(m, rev); let lit = .25, ready; const up = new Promise(r => { ready = r; }), baked = bakeLight(w.lights, p => hud.loading(lit = .25 + p * .55), ready); await Promise.race([up, baked]); R.setMood(skyAt(m.mood, startOf(m.mood))); R.addWorld(w); hud.drawMap(); place = { id: m.id, rev, mood: m.mood, garage: w.garage }; R.cubeReady = false; const shaders = place.warm = R.warm(cam);
  hud.loading(lit, 'Lighting the streets'); R.setLight(await baked); hud.loading(.85, 'Warming up'); await shaders;
}

// ---------- garage and grid ----------
async function makeCar(id, paint, s, lat, isHero, up) {
  const data = loadCar(id), p = at(s), body = new Car(tune(SPECS[id], up), p.x - p.tz * lat, p.z + p.tx * lat, Math.atan2(p.tx, p.tz)), model = new CarModel(data, R.U, isHero);
  model.setPaint(paint); R.scene.add(model.group); return { id, body, model, hint: -1, s: 0, lat: 0, prog: 0, lapStart: 0, best: Infinity, last: 0, lap: 0, done: 0, dist: 0 };
}
function clearCars() { for (const c of cars) R.scene.remove(c.model.group); cars = []; puffs = []; }
let job = 0, turn = 0;
async function garage(id = pick.id, paint = pick.paint) {
  pick = { id, paint }; const n = ++job;
  if (mode === 'menu' && hero?.id === id) { hero.model.setPaint(paint); return; }
  const c = await makeCar(id, paint, place.garage, 1.5, true); if (n !== job || mode === 'race') { R.scene.remove(c.model.group); return; }
  clearCars(); cars = [c]; hero = c; R.cubeReady = false; for (let i = 0; i < 120; i++) c.body.step();
}
/** seats: online only, the grid the host drew up: [{ id, name, car, paint, up, ai }]. */
async function startRace({ car = pick.id, laps = 3, quality, map = place.id, rev = place.rev, diff = hud.sel.diff, seats } = {}) {
  const n = ++turn; audio.unlock(); mode = 'busy'; await hud.cover('race', map); if (n !== turn) return; if (quality) setQuality(quality); job++; await loadMap(map, rev); mode = 'busy'; pick.id = car; const grid = [], mine = seats ? seats.findIndex(p => p.id === room.id) : NCARS - 1;
  for (let i = 0; i < NCARS; i++) { const p = seats?.[i] ?? (i === mine ? { car, paint: pick.paint, up: levelsOf(car) } : { car: GRID[i], paint: (pick.paint + 1 + i % 4) % PAINTS.length, up: diffOf(diff).up }); grid.push(Object.assign(await makeCar(p.car, p.paint, track.length - 9 - i * 9, i % 2 ? 3 : -3, i === mine, p.up), { seat: i, id: p.id, human: !!seats && !p.ai, name: i === mine ? 'You' : seats ? p.name : NAMES[i] })); }
  clearCars(); cars = grid; hero = cars[mine];
  cars.forEach((c, i) => { c.driver = null; if (c !== hero && seats && (c.human || !room.hosting)) c.remote = [c.body.x, c.body.z, c.body.yaw, 0, 0, 0, 0, 0]; else if (c !== hero) hire(c, diff); const q = locate(c.body.x, c.body.z); c.hint = q.i; c.s = q.s; c.prog = q.s - track.length; });
  race = { laps, map, rev, diff, t: -3.6, shown: 9, results: [], wrong: 0, style: 0, slide: 0, calm: 0, online: !!seats, hold: !!seats }; $('ui').firstChild.classList.toggle('net', !!seats); mode = 'race'; view = 0; R.cubeReady = false; camReady = false; hud.screen('race'); audio.resume();
}
const hire = (c, diff = race.diff) => { c.remote = null; c.human = false; c.driver = new Driver(c.body, { seed: 11 + c.seat * 7 }); c.driver.pace = PACE[c.seat % PACE.length] * diffOf(diff).pace; };
const toMenu = async (screen = 'menu') => { rememberAuto(); if (race?.online && room) { if (room.hosting) { room.waiting = null; room.all({ t: 'end' }); room.set({ busy: false }); } else room.send({ t: 'quit' }); } const n = ++turn; if (race) { mode = 'busy'; await hud.cover('back'); if (n !== turn) return; } mode = 'menu'; race = null; hero = null; hud.parts(); hud.screen(screen); await garage(); };
const ended = () => race?.online || room ? toMenu('online') : startRace({ laps: race?.laps, diff: race?.diff });
function pause(on) { if (on && mode === 'race') { mode = 'paused'; hud.screen('paused'); if (race.online) keys.clear(); else audio.suspend(); } else if (!on && mode === 'paused') { mode = 'race'; hud.screen('race'); audio.resume(); } }

// ---------- online ----------
let room = null; addEventListener('pagehide', () => { leaveRoom(); if (race) rememberAuto(); });
const me = () => ({ name: save.name || 'Player', car: pick.id, paint: pick.paint, up: levelsOf(pick.id) }), terms = () => ({ map: hud.sel.map, rev: hud.sel.rev, laps: hud.sel.laps, diff: hud.sel.diff });
const showRoom = note => hud.room(room && { code: room.code, hosting: room.hosting, players: room.players, me: room.id, race: room.race, busy: room.busy }, note);
const wireOn = {
  room: () => showRoom(),
  go: m => startRace({ ...m, seats: m.grid }).then(() => room?.send({ t: 'ready' })).catch(e => console.error(e)),
  start: () => { if (race) race.hold = false; },
  ready: id => { room.waiting?.delete(id); begin(); },
  state: (who, s) => { const c = cars.find(k => k.seat === who || k.id === who); if (c?.remote) { c.remote = s; c.quiet = 0; const lead = .06; s[0] += s[3] * lead; s[1] += s[4] * lead; if (Math.hypot(s[0] - c.body.x, s[1] - c.body.z) > 14) { c.body.x = s[0]; c.body.z = s[1]; c.hint = -1; } } pump(); },   // shortcut: assumes 60 ms of delay; measure it per player if far-apart players see cars lag
  done: (who, t) => { const c = cars.find(k => k.seat === who || k.id === who); if (!race || !c || c === hero || !(t > 5)) return; c.done = t; if (!race.results.includes(c)) race.results.push(c); if (room.hosting) room.all({ t: 'done', seat: c.seat, time: t }); if (mode === 'finish') results(); },
  left: id => { room.waiting?.delete(id); const c = race && cars.find(k => k.id === id); if (c?.remote) { hud.pop(`${c.name} left`); hire(c); } begin(); },
  end: () => { if (race?.online) { race.hold = false; for (const c of cars) if (c.remote) hire(c); } },
  lost: why => { room?.leave(); room = null; showRoom(why); if (race?.online) { wireOn.end(); hud.pop('Room closed'); } },
};
async function enter(name, go, wait) {
  if (room) return; save.name = String(name).trim().slice(0, 16); keep(); const r = room = new Room(wireOn, me(), terms()); hud.room(null, wait);
  try { await go(r); if (room === r) showRoom(); } catch (e) { r.leave(); if (room === r) room = null; hud.room(null, e.message); }
}
function leaveRoom() { room?.leave(); room = null; showRoom(); }
function startRoom() {
  if (!room?.hosting || room.busy) return; const people = room.players.map(p => ({ ...p, ai: false })), used = new Set(people.map(p => p.name)), spare = NAMES.filter(n => !used.has(n)), bots = Array.from({ length: NCARS - people.length }, (_, i) => ({ id: `ai${i}`, name: spare[i] ?? `Rival ${i + 1}`, car: GRID[i % GRID.length], paint: (i + 1) % PAINTS.length, up: diffOf(room.race.diff).up, ai: true }));
  const grid = [...bots, ...people.sort(() => Math.random() - .5)]; room.set({ busy: true }); room.waiting = new Set([...room.links.keys(), room.id]); const run = room.run = {}, m = { ...room.race, grid };
  room.all({ t: 'go', ...m }); startRace({ ...m, seats: grid }).then(() => { room?.waiting?.delete(room.id); begin(); }); setTimeout(() => { if (room?.run === run && room.waiting && !room.waiting.has(room.id)) { room.waiting.clear(); begin(); } }, 45000);   // nobody can hold the grid up for ever
}
function begin() { if (room?.hosting && room.waiting?.size === 0 && race?.hold) { room.waiting = null; race.hold = false; room.all({ t: 'start' }); } }
/** Follow another player's car: run on from its last message and ease out the error. */
function follow(c) {
  const b = c.body, s = c.remote, k = Math.min(1, DT * 9); c.quiet = race.hold ? 0 : (c.quiet ?? 0) + DT;
  if (c.quiet > .5) { s[3] *= .98; s[4] *= .98; s[5] *= .9; if (c.quiet > 5 && (room?.hosting || !room)) return hire(c); }   // gone silent: coast to a stop, then a computer driver takes over
  s[0] += s[3] * DT; s[1] += s[4] * DT; s[2] += s[5] * DT; const dy = Math.atan2(Math.sin(s[2] - b.yaw), Math.cos(s[2] - b.yaw));
  b.vx = s[3]; b.vz = s[4]; b.yawRate = s[5]; b.x += s[3] * DT + (s[0] - b.x) * k; b.z += s[4] * DT + (s[1] - b.z) * k; b.yaw += s[5] * DT + dy * k; b.speed = b.vx * Math.sin(b.yaw) + b.vz * Math.cos(b.yaw); b.steerAngle = s[6]; b.input.brake = s[7] & 1; b.nitro = s[7] & 2 ? 1 : 0;
  const slip = Math.abs(b.vx * -Math.cos(b.yaw) + b.vz * Math.sin(b.yaw)); b.rpm = 2500 + 5200 * ((Math.abs(b.speed) % 17) / 17); b.wheels.forEach((w, i) => { w.spin += b.speed / b.spec.radius * DT; w.steer = i < 2 ? s[6] : 0; w.slide = i > 1 ? clamp((slip - 2.5) / 6, 0, 1) : 0; });
}
const wire = c => { const b = c.body; return [b.x, b.z, b.yaw, b.vx, b.vz, b.yawRate, b.steerAngle].map(v => Math.round(v * 1000) / 1000).concat((b.input.brake > .1 ? 1 : 0) | (b.nitro ? 2 : 0)); };
let beat = 0;
function talk() { if (!race.online || !room || ++beat % 6) return; if (room.hosting) room.all({ t: 'w', c: cars.map(c => [c.seat, c.remote ? c.remote.map(v => Math.round(v * 1000) / 1000) : wire(c)]) }); else room.send({ t: 's', s: wire(hero) }); }
/** A hidden tab gets no frames, so messages from the others keep its race moving. */
let pumped = 0; function pump() { if (!document.hidden || !race?.online) return; const now = performance.now(); let n = Math.min(1, (now - Math.max(pumped, last)) / 1000); pumped = now; for (; n >= DT; n -= DT) step(); }
setInterval(pump, 1000);

// ---------- input ----------
const map = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd', Space: 'h', ShiftLeft: 'b', ShiftRight: 'b' };
const fresh = new Set(), gone = new Set();      // a key pressed and let go between two frames still counts for one
addEventListener('keydown', e => {
  if (mode === 'paused' && e.code === 'Escape') { pause(false); return; } if (mode !== 'race') return; const k = map[e.code]; if (k) { keys.add(k); fresh.add(k); gone.delete(k); e.preventDefault(); } if (e.repeat) return;
  if (e.code === 'Escape' || e.code === 'KeyP') pause(true); if (e.code === 'KeyC') view = (view + 1) % 3; if (e.code === 'KeyR') respawn(hero);
});
addEventListener('keyup', e => { const k = map[e.code]; if (fresh.has(k)) gone.add(k); else keys.delete(k); }); addEventListener('blur', () => keys.clear());
document.addEventListener('visibilitychange', () => { if (document.hidden) { keys.clear(); pause(true); } });
function drive(inp) {
  const t = hud.touch ?? {}, p = [...(navigator.getGamepads?.() ?? [])].find(g => g?.connected), ax = p ? p.axes[0] : 0, b = i => p?.buttons[i]?.value ?? 0, k = c => keys.has(c) ? 1 : 0;
  inp.steer = clamp(k('r') - k('l') + (t.steer || 0) + (Math.abs(ax) > .1 ? ax : 0), -1, 1); inp.throttle = Math.max(k('u'), t.throttle || 0, b(7)); inp.brake = Math.max(k('d'), t.brake || 0, b(6)); inp.handbrake = Math.max(k('h'), t.handbrake ? 1 : 0, b(0)); inp.boost = Math.max(k('b'), t.boost ? 1 : 0, b(5));
  const v = hero.body.speed, p1 = at(hero.s + 3 + v * .22), a = Math.atan2(p1.tx, p1.tz) - hero.body.yaw; hero.body.guide = hero.along > 0 ? -Math.atan2(Math.sin(a), Math.cos(a)) : 0;      // where the road goes next
  const car = hero.body, pace = Math.hypot(car.vx, car.vz), q = at(hero.s + pace * .3), r = at(hero.s + pace * .6), bend = Math.abs(q.k) > Math.abs(r.k) ? q : r;
  car.over = hero.along > 0 ? clamp((pace - Math.sqrt(.74 * gripAt(car.spec, pace) * (1 / Math.max(Math.abs(bend.k), 1e-4) + .25 * bend.half))) / 4, 0, 1) : 0;      // too fast for that bend; pace is along the path, a sliding nose reads a third less
  fresh.clear(); for (const c of gone) keys.delete(c); gone.clear();
}
function respawn(c) { const q = locate(c.body.x, c.body.z), p = at(q.s), b = c.body; b.x = p.x; b.z = p.z; b.yaw = Math.atan2(p.tx, p.tz); b.vx = p.tx * 3; b.vz = p.tz * 3; b.yawRate = 0; }

// ---------- simulation: fixed 120 Hz, so handling is the same at any frame rate ----------
const probeFor = c => (x, z) => locate(x, z, c.hint);
function step() {
  if (!race.hold) race.t += DT; const go = race.t >= 0; talk();
  race.bodies ??= cars.map(k => k.body);
  for (const c of cars) {
    const inp = c.body.input; if (!c.remote) c.body.wake += (wakeOf(c.body, race.bodies) - c.body.wake) * .04;
    if (c.remote) follow(c); else {
    if (c.driver) { c.tick = (c.tick ?? 0) + 1; if (c.tick % 2 === 0) c.driver.update(DT * 2, race.bodies); } else if (c.done) { (c.auto ??= new Driver(c.body, { skill: .4, seed: 3 })).update(DT, race.bodies); inp.throttle *= .6; } else if (mode === 'paused') Object.assign(inp, { steer: 0, throttle: 0, brake: 0, handbrake: 0, boost: 0 }); else drive(inp);
    if (!go) { inp.throttle = 0; inp.brake = 0; inp.handbrake = 1; c.body.vx = c.body.vz = c.body.yawRate = 0; }
    c.body.step(); c.near ??= probeFor(c); const hit = hitWalls(c.body, c.near); if (hit > .8) impact(c, hit, null); }
    const q = locate(c.body.x, c.body.z, c.hint); let ds = q.s - c.s; if (ds > track.length / 2) ds -= track.length; if (ds < -track.length / 2) ds += track.length; c.hint = q.i; c.s = q.s; c.lat = q.lat; c.prog += ds; c.along = c.body.vx * q.tx + c.body.vz * q.tz;
    const lap = Math.floor(c.prog / track.length); if (go && lap > c.lap) { const t = race.t - c.lapStart; c.lap = lap; c.last = t; c.best = Math.min(c.best, t); c.lapStart = race.t; if (lap >= race.laps && !c.done && !(c.remote && c.human)) { c.done = race.t; race.results.push(c); if (race.online && room && !c.remote) room.send({ t: 'done', time: race.t, seat: c.seat }); if (c === hero) finish(); } else if (c === hero) audio.beep(true); }
  }
  for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) { if (cars[i].remote && cars[j].remote) continue; const h = hitCars(cars[i].body, cars[j].body); if (h > .8 && (cars[i] === hero || cars[j] === hero)) { impact(cars[i], h, cars[j]); const o = cars[i] === hero ? cars[j] : cars[i]; if (h > 5 && go && !hero.done && race.t - (o.struck ?? -9) > 4) { o.struck = race.t; style('Big hit', 150, .15); } o.touched = race.touched = race.t; } }
  if (go && !hero.done) flair();
}
function style(text, points, boost) { race.style += points; hero.body.boost = Math.min(1, hero.body.boost + boost); hud.pop(text); }
/** Points for long drifts, close passes and well-timed boost. */
function flair() {
  const b = hero.body, v = Math.hypot(b.vx, b.vz);
  if (b.drift > .5 && v > 9 && hero.along > 0) { race.slide += DT * v * (1.5 + Math.abs(b.steerAngle) * 3); race.calm = 0; }
  else if (race.slide && (race.calm += DT) > .5) { const n = Math.round(race.slide / 10) * 10; race.slide = 0; if (n >= 50 && race.t - (race.touched ?? -9) > 1) style(n > 600 ? `Huge drift, ${n}` : `Drift, ${n}`, n, 0); }
  if (b.nitro && !race.nitro && race.t - (race.lit ?? -9) > .6) { race.lit = race.t; audio.boost(1); } race.nitro = b.nitro;
  race.tow = b.wake > .6 ? (race.tow ?? 0) + DT : 0; if (race.tow > .5 && race.t - (race.towed ?? -9) > 6) { race.towed = race.t; hud.pop('Slipstream'); }
  for (const c of cars) { if (c === hero) continue; let gap = c.s - hero.s; if (gap > track.length / 2) gap -= track.length; if (gap < -track.length / 2) gap += track.length; const side = Math.abs(c.lat - hero.lat); if (c.gap > 0 && gap <= 0 && gap > -4 && side < 3.5 && hero.along - (c.along ?? 0) > 6 && race.t - (c.touched ?? -9) > 1.2) style('Near miss', 100, .12); c.gap = gap; }
}
function impact(c, v, other) {
  if (time - (c.hitAt ?? -1) < .09) return; c.hitAt = time; const near = c === hero || other === hero; if (near) { audio.hit(clamp(v / 14, .05, 1)); shake = Math.min(1, shake + v / 16); }
  const b = c.body, fx = Math.sin(b.yaw), fz = Math.cos(b.yaw), side = other ? Math.sign((other.body.x - b.x) * -fz + (other.body.z - b.z) * fx) : Math.sign(c.lat);
  for (let i = 0; i < Math.min(26, 5 + v * 2); i++) puffs.push({ x: b.x - fz * side * 1.05 + fx * (Math.random() * 4 - 2), y: .4 + Math.random() * .4, z: b.z + fx * side * 1.05 + fz * (Math.random() * 4 - 2), vx: b.vx * .6 + (Math.random() - .5) * 7, vy: 1 + Math.random() * 4, vz: b.vz * .6 + (Math.random() - .5) * 7, r: .04 + Math.random() * .05, g: 0, l: .35 + Math.random() * .4, t: 0, spark: 1, c: Math.random() < .5 ? [1, .5, .12] : [1, .8, .35] });
}
function finish() {
  const n = race.results.filter(c => c.done <= hero.done).length - 1; mode = 'finish'; race.earned = prize(n, race.laps, track.length, race.style, race.diff); save.credits += race.earned; keep(); hud.garage.credits = save.credits; results(); hud.screen('finish'); audio.beep(n === 0);
}
function results() {
  race.results.sort((a, b) => a.done - b.done); const rest = cars.filter(c => !c.done).sort((a, b) => b.prog - a.prog), est = c => race.t + (race.laps * track.length - c.prog) / Math.max(20, c.prog / race.t);
  hud.finish({ earned: race.earned, diff: race.diff, online: race.online, results: [...race.results.map(c => ({ name: c.name, time: c.done, me: c === hero })), ...rest.map(c => ({ name: c.name, time: est(c), me: false }))], bestLap: hero.best });
}

// ---------- spray, tyre smoke and sparks ----------
function effects(dt) {
  for (const c of cars) { const b = c.body, v = Math.abs(b.speed), fx = Math.sin(b.yaw), fz = Math.cos(b.yaw); if (Math.hypot(b.x - cam.position.x, b.z - cam.position.z) > 90) continue;
    c.spray = (c.spray ?? 0) + dt * clamp((v - 8) * 2.2, 0, 110) * (inTunnel(c.s) ? .3 : 1); const slide = Math.max(b.wheels[2].slide, b.wheels[3].slide); c.smoke = (c.smoke ?? 0) + dt * (slide > .35 && v > 4 ? 120 * slide : 0);
    const wheel = (i, o) => { const back = Math.random() * dt; puffs.push({ x: b.x + fz * (i ? -.95 : .95) - fx * 1.5 - b.vx * back, y: .16, z: b.z - fx * (i ? -.95 : .95) - fz * 1.5 - b.vz * back, vx: b.vx * o.k + (Math.random() - .5) * 1.4, vy: o.up * (.5 + Math.random()), vz: b.vz * o.k + (Math.random() - .5) * 1.4, t: 0, spark: 0, ...o }); };
    const g = c.model.u.uGlow.value, haze = [.55 + g.x * .45, .55 + g.y * .45, .55 + g.z * .45], wet = R.U.uRain.value * R.U.uDamp.value;
    for (; c.spray > 1; c.spray--) if (Math.random() < wet) wheel(Math.random() < .5, { k: .55, up: 1.2 + v * .03, r: .02 + Math.random() * .035, g: .05, l: .3 + Math.random() * .25, fall: 9, c: [.62, .72, .85] }); for (; c.smoke > 1; c.smoke--) wheel(Math.random() < .5, { k: .22, up: 1, r: .05 + Math.random() * .07, g: .24, l: .5 + Math.random() * .6, c: haze });
    if (b.nitro) for (const e of [-.42, .42]) for (let i = 0, n = Math.min(6, Math.ceil(dt * 150)); i < n; i++) puffs.push({ x: b.x - fx * (b.spec.length / 2 + .1 + i / n * .5) - fz * e, y: .46 + (Math.random() - .5) * .1, z: b.z - fz * (b.spec.length / 2 + .1 + i / n * .5) + fx * e, vx: b.vx - fx * (5 + Math.random() * 9) + Math.random() - .5, vy: Math.random() * .8, vz: b.vz - fz * (5 + Math.random() * 9) + Math.random() - .5, r: .12 + .03 * Math.min(1, b.nitroT), g: -.25, l: .11 + .08 * Math.min(1, b.nitroT), t: 0, spark: 1, flame: 1, c: i % 3 ? [.2, .6, 1] : [.75, .5, 1] }); }
  if (puffs.length > PUFFS) puffs.splice(0, puffs.length - PUFFS); let n = 0; const P = R.puffP.array, Q = R.puffQ.array;
  puffs = puffs.filter(p => (p.t += dt) < p.l);
  for (const p of puffs) { p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.flame) { /* burns straight back */ } else if (p.spark) { p.vy -= 9.8 * dt; if (p.y < .03) { p.y = .03; p.vy *= -.4; } } else { p.vx *= 1 - dt * 2.2; p.vz *= 1 - dt * 2.2; p.vy -= (p.fall ?? 0) * dt; } p.r = Math.max(.01, p.r + p.g * dt); const left = 1 - p.t / p.l; P.set([p.x, p.y, p.z, p.r * 2 * Math.min(1, left * 2.2, p.t * 25 + .3)], n * 4); Q.set([...p.c, p.spark], n * 4); n++; }
  R.puffs.instanceCount = n; R.puffP.needsUpdate = R.puffQ.needsUpdate = true;
}

// ---------- camera ----------
const eye = new THREE.Vector3(), look = new THREE.Vector3(), want = new THREE.Vector3(), aim = new THREE.Vector3(); let camYaw = 0, camReady = false, lean = 0, aside = 0;
// the garage camera follows the open screen: [angle from the nose, sway, distance, height, look height, look forward]
const VIEWS = { menu: [.62, .5, 1, 1.5, .62, 0], upgrades: [1.05, .06, .66, .8, .5, 1.1], online: [.22, .1, .95, .8, .6, 0], maps: [.7, .25, 1.5, 11, .3, 0] }, rig = [...VIEWS.menu];
function camera(dt) {
  if (mode === 'busy' && race) return;      // hold still while the wall closes over the race
  const b = hero.body, v = Math.abs(b.speed), v01 = clamp(v / 85, 0, 1);
  if (mode === 'menu' || mode === 'busy') { orbit += dt * (calm ? 0 : .055); (calm ? VIEWS.menu : VIEWS[hud.current] ?? VIEWS.menu).forEach((v, i) => rig[i] += (v - rig[i]) * ease(dt, 6)); const [turned, sway, near, high, low, ahead] = rig, a = turned + Math.sin(orbit) * sway, asp = innerWidth / innerHeight, wide = asp > 1.15, d = 6.2 * near * Math.max(1, (wide ? 1.75 : 1.05) / asp); eye.set(b.x + Math.sin(b.yaw + a) * d, high + .3 * Math.sin(orbit * .7), b.z + Math.cos(b.yaw + a) * d); look.set(b.x + Math.sin(b.yaw) * ahead, low, b.z + Math.cos(b.yaw) * ahead); cam.position.copy(eye); cam.up.set(0, 1, 0); cam.lookAt(look); cam.fov = 44; cam.setViewOffset(innerWidth, innerHeight, wide ? -innerWidth * .16 : 0, wide ? 0 : innerHeight * .2, innerWidth, innerHeight); return; }
  if (mode !== 'finish') { aside = 0; if (cam.view?.enabled) cam.clearViewOffset(); }
  if (mode === 'finish') { orbit += dt * .22; aside += ((innerWidth > innerHeight ? .18 : 0) - aside) * ease(dt, 2.5); cam.setViewOffset(innerWidth, innerHeight, -innerWidth * aside, 0, innerWidth, innerHeight);      // beside the results, not behind them
    cam.position.x += b.vx * dt; cam.position.z += b.vz * dt; look.x += b.vx * dt; look.z += b.vz * dt; eye.set(b.x + Math.sin(b.yaw + 2.6 + orbit) * 8, 2, b.z + Math.cos(b.yaw + 2.6 + orbit) * 8); cam.position.lerp(eye, ease(dt, 2.5)); look.lerp(want.set(b.x, .8, b.z), ease(dt, 8)); cam.up.set(0, 1, 0); cam.lookAt(look); cam.fov += (50 - cam.fov) * ease(dt, 2); cam.updateProjectionMatrix(); return; }
  const travel = v > 3 && b.speed > 0 ? Math.atan2(b.vx, b.vz) : b.yaw; let slip = travel - b.yaw; slip = Math.atan2(Math.sin(slip), Math.cos(slip)); const target = b.yaw + clamp(slip, -.8, .8) * .72;      // in a slide the camera looks where the car is going, not where it points
   let d = target - camYaw; d = Math.atan2(Math.sin(d), Math.cos(d)); camYaw = camReady ? camYaw + d * ease(dt, 6.4) : b.yaw;
  const s = Math.sin(camYaw), c = Math.cos(camYaw), far = [5.7, 8.4][view] ?? 0, up = [2.02, 3.1][view] ?? 0, burn = Math.min(1, b.nitroT * 2.5), amp = calm ? 0 : shake * .16 + v01 * v01 * .014 + burn * .012, j = k => (Math.sin(time * 41 + k * 9) + Math.sin(time * 67.3 + k * 5)) * .5 * amp;
  if (view === 2) { const S = Math.sin(b.yaw), C = Math.cos(b.yaw); const up = hero.model.meta.eye; eye.set(b.x + S * 1.25, up + b.heave + j(1) * .4, b.z + C * 1.25); aim.set(eye.x + S * 20, up - .17 - b.pitch * 12, eye.z + C * 20); cam.position.copy(eye); look.copy(aim); }
  else { const back = far + v01 * 1.5 + clamp(b._ax * .055, -.7, .5) + burn * .8 - b.drift * .2; cam.userData.back = camReady && cam.userData.back ? cam.userData.back + (back - cam.userData.back) * ease(dt, 3) : back; eye.set(b.x - s * cam.userData.back, up - v01 * .2 + j(1), b.z - c * cam.userData.back); const q = locate(eye.x, eye.z, hero.hint), m = q.half + .1; if (Math.abs(q.lat) > m) { const e = q.lat - Math.sign(q.lat) * m; eye.x += q.tz * e; eye.z -= q.tx * e; } cam.position.copy(eye); cam.position.x += j(2); aim.set(b.x + s * 8, 1.22 - v01 * .1, b.z + c * 8); look.copy(aim); }
  lean += ((calm ? 0 : clamp(b.yawRate * v * .0028, -.035, .035)) - lean) * ease(dt, 4); cam.up.set(Math.cos(camYaw) * lean, 1, -Math.sin(camYaw) * lean); cam.lookAt(look); const fov = (view === 2 ? 70 : 60) + v01 * (calm ? 4 : 19) + (calm ? 0 : burn * 9); cam.fov += (fov - cam.fov) * (camReady ? ease(dt, 4) : 1); cam.updateProjectionMatrix(); camReady = true; shake *= Math.exp(-dt * 5);
}

// ---------- automatic quality ----------
const gov = { t: 0, n: 0, wait: 2 };
function setQuality(name) { gov.tried = false; gov.top = null; name = name[0].toUpperCase() + name.slice(1); autoQ = name === 'Auto'; R.setQuality(autoQ ? save.auto[0] : name); if (autoQ && save.auto[1] < 1) { R.scale = save.auto[1]; R.resize(); } gov.wait = 1.5; gov.t = gov.n = 0; }
/** What ran well this time is where Auto starts next time, one step up so a bad day is not for ever. */
function rememberAuto() { if (!autoQ || !R?.qName) return; save.auto = R.scale > .85 && R.qName !== 'Ultra' ? [R.qName === 'Medium' ? 'High' : 'Ultra', 1] : [R.qName, R.scale]; keep(); }
function govern(dt) {
  if (!autoQ || document.hidden) return; if (gov.wait > 0) { gov.wait -= dt; return; } gov.t += dt; if (++gov.n < 45 && gov.t < .9) return; const ms = gov.t / gov.n * 1000; gov.t = gov.n = 0; const q = R.q; let s = R.scale;
  // the screen rounds frames up to 16.7 or 33.3 ms, so one step down may show nothing: go on until it runs smoothly. If even the lowest setting changed nothing, the browser itself is holding frames back (low battery), so go back to the sharp picture
  if (ms < 20.5) gov.top = null; else if (gov.top && R.qName === 'Medium' && s < q.min + .03) { const { ms: before, q: name, s: scale } = gov.top; gov.top = null; if (ms > before * .93) { gov.wait = gov.hold = Math.min(900, (gov.hold ?? 45) * 2); R.setQuality(name); R.scale = scale; R.resize(); return; } }
  if (ms > 20.5) s *= clamp(Math.sqrt(17 / ms), .75, .95); else if (ms < 15.2 || (ms < 17.2 && gov.calm > 5)) s *= 1.06; gov.calm = ms < 17.2 ? (gov.calm ?? 0) + 1 : 0;
  const down = { Ultra: 'High', High: 'Medium' }[R.qName]; if (ms > 20.5 && (down || s > q.min)) gov.top ??= { ms, s: R.scale, q: R.qName };
  if (down && (s < q.min - .02 || ms > 38)) { R.setQuality(down); if (ms < 38) { R.scale = .86; R.resize(); } gov.wait = .6; return; }   // starts at the top and steps down, since a 60 Hz screen hides spare speed
  if (s > 1.05 && R.qName === 'Medium' && gov.calm > 6 && !gov.tried) { gov.tried = true; R.setQuality('High'); R.scale = .8; R.resize(); gov.wait = 1; return; }
  s = clamp(s, q.min, 1); if (Math.abs(s - R.scale) > .03) { R.scale = s; R.resize(); gov.wait = .35; }
}

// ---------- sky ----------
const bolt = { t: 6, f: 0 };
function sky(dt, live) {
  const m = skyAt(place.mood, startOf(place.mood) + Math.max(0, race?.t ?? 0) / DAY); R.setMood(m);
  if (m.bolts > .5 && live && !calm && (bolt.t -= dt) < 0) { bolt.t = 7 + Math.random() * 11; bolt.f = 1; audio.thunder(.3 + Math.random() * 1.6); }
  if ((bolt.f *= Math.exp(-dt * 7)) > .01) for (const [k, s] of [['uAmb', 14], ['uSky', .25], ['uCloud', 1.6]]) { const v = R.U[k].value; v.x += bolt.f * s; v.y += bolt.f * s * 1.1; v.z += bolt.f * s * 1.4; }      // one flash that fades, never a flicker
}

// ---------- frame ----------
let last = 0, acc = 0;
function frame(now) {
  requestAnimationFrame(frame); const raw = Math.max(0, now - last) / 1000; last = now; const dt = Math.min(raw, .1); if (!hero || !R.cpu || game.hold) return; if (raw < .25) govern(raw); tick(dt);      // the first frame can carry a time from before start-up ended
}
function tick(dt) {
  if (mode !== 'paused') time += dt; const live = mode === 'race' || mode === 'finish' || mode === 'paused' && race.online;
  if (live) { acc = Math.min(acc + dt, .1); while (acc >= DT) { step(); acc -= DT; } effects(dt); } else if (mode === 'menu') { puffs = []; R.puffs.instanceCount = 0; }
  const b = hero.body, ahead = live ? acc : 0; for (const c of cars) { const k = c.body; c.at = [k.x, k.z, k.yaw]; k.x += k.vx * ahead; k.z += k.vz * ahead; k.yaw += k.yawRate * ahead; }      // draw every car where it is now, not where the last whole step left it
  camera(live || mode !== 'paused' ? dt : 0); fade += (1 - fade) * ease(dt, 4);
  cars.forEach(c => { c.model.pose(c.body, cam.position); c.model.u.uBrake.value += ((c.body.input.brake > .1 || (race && race.t < 0) ? 1 : 0) - c.model.u.uBrake.value) * ease(dt, 25); });
  const order = [hero, ...cars.filter(c => c !== hero)]; for (let i = 0; i < NCARS; i++) { const c = order[i], A = R.U.uCarA.value[i], B = R.U.uCarB.value[i]; if (!c) { B.w = 0; continue; } A.set(c.body.x, c.body.z, Math.sin(c.body.yaw), Math.cos(c.body.yaw)); B.set(c.model.u.uBrake.value, c.body.spec.length / 2, (mode === 'menu' ? .55 : 1) * R.U.uHead.value, 1); }
  sky(dt, live);
  R.U.uTime.value = time; R.U.uLap.value = track.length; R.U.uVel.value.set(b.vx, 0, b.vz); const roof = inTunnel(hero.s) && live; R.U.uAmt.value += ((roof ? .12 : 1) * R.rain - R.U.uAmt.value) * ease(dt, 5);
  if (live) report(dt); R.render(cam, b, Math.max(dt, .001), { wet: view === 2 && live ? Math.min(1, R.rain) : 0, fade }); for (const c of cars) [c.body.x, c.body.z, c.body.yaw] = c.at;
}
const tag = new THREE.Vector3();
function report(dt) {
  const b = hero.body, sorted = [...cars].sort((x, y) => (y.done ? 1e9 - y.done : y.prog) - (x.done ? 1e9 - x.done : x.prog)); race.wrong = hero.along < -3 ? race.wrong + dt : 0; const n = race.t < 0 ? Math.ceil(-race.t) : 0;
  if (race.hold && (race.nag = (race.nag ?? 0) - dt) <= 0) { race.nag = 1.2; hud.pop('Waiting for the others'); }
  if (mode === 'finish' && race.online && (race.poll = (race.poll ?? 0) + dt) > 1) { race.poll = 0; results(); }
  hud.tags(race.online ? cars.filter(c => c.human && c !== hero && Math.hypot(c.body.x - b.x, c.body.z - b.z) < 120).map(c => { tag.set(c.body.x, 1.75, c.body.z).project(cam); return { name: c.name, x: (tag.x + 1) / 2 * innerWidth, y: (1 - tag.y) / 2 * innerHeight, z: tag.z }; }).filter(o => o.z < 1) : []);
  if (n !== race.shown && n <= 3) { race.shown = n; hud.countdown(n); audio.beep(n === 0); } const rpm01 = clamp(b.rpm / 8000, 0, 1); if (b.gear !== race.gear) { if (race.gear > 0 && b.gear > race.gear) audio.shift(); race.gear = b.gear; }
  if (mode === 'race') hud.update({ kmh: Math.abs(b.speed) * 3.6, gear: b.gear, rpm01, boost: b.boost, boostMode: b.nitro ? 'on' : b.wake > .5 ? 'wake' : '', drift: race.slide > 50 ? Math.round(race.slide / 10) * 10 : 0, lap: clamp(hero.lap + 1, 1, race.laps), laps: race.laps, position: sorted.indexOf(hero) + 1, field: cars.length, lapTime: Math.max(0, race.t - hero.lapStart), lastLap: hero.last, bestLap: Number.isFinite(hero.best) ? hero.best : 0, wrongWay: race.wrong > 1, brake: hero.along > 0 ? brakeCue(b, hero.hint) : 0, lapS01: hero.s / track.length, dots: cars.map(c => ({ s01: c.s / track.length, x: c.body.x, z: c.body.z, me: c === hero })) });
  const others = cars.filter(c => c !== hero).map(c => { const dx = c.body.x - b.x, dz = c.body.z - b.z, dist = Math.hypot(dx, dz), closing = -(dx * (c.body.vx - b.vx) + dz * (c.body.vz - b.vz)) / (dist + .1); return { dist, pan: clamp((dx * -Math.cos(camYaw) + dz * Math.sin(camYaw)) / (dist + 1), -1, 1), rpm01: clamp(c.body.rpm / 8000, 0, 1), closing }; }).filter(o => o.dist < 80);
  if (R.frame % 2) audio.update({ rpm01, throttle: b.input.throttle, speed: Math.abs(b.speed), slide: Math.max(...b.wheels.map(w => w.slide)), boost: b.nitro ? .9 : 0, rain: Math.min(1.4, R.rain), tunnel: inTunnel(hero.s) ? 1 : 0 }, others);
}

// ---------- start ----------
async function boot() {
  const probe = document.createElement('canvas').getContext('webgl2'); if (!probe) return fail('This game needs WebGL 2. Turn on hardware acceleration in your browser settings, or try a current version of Chrome, Edge, Firefox or Safari.');
  hud = new Hud($('ui'), { start: startRace, pause: () => pause(true), resume: () => pause(false), restart: ended, menu: () => toMenu(room ? 'online' : 'menu'), buy: (car, part) => { if (buy(car, part)) { hud.garage.credits = save.credits; if (hero && mode === 'menu') { hero.body.spec = tune(SPECS[car], levelsOf(car)); } room?.update(me()); } },
    picked: () => { save.pick = { ...hud.sel }; keep(); if (room) { room.update({ ...me(), car: hud.sel.car, paint: hud.sel.paint, up: levelsOf(hud.sel.car) }); if (room.hosting) room.set({ race: terms() }); } },
    hostRoom: name => enter(name, r => r.host(), 'Opening a room'), joinRoom: (code, name) => enter(name, r => r.join(code), 'Joining'), leaveRoom, startRoom, quality: setQuality, mute: m => audio.setMuted(m), camera: () => { view = (view + 1) % 3; } });
  hud.garage = { credits: save.credits, levels: levelsOf }; hud.pick(save.pick); hud.k.enter.nick.value = save.name; pick = { id: hud.sel.car, paint: hud.sel.paint };
  hud.screen('loading'); hud.loading(.02, 'Opening the garage'); await new Promise(r => setTimeout(r)); R = new Renderer($('view')); R.textures(); setQuality('Auto'); R.addSketch(); const car = new CarModel(loadCar(pick.id), R.U, true); R.scene.add(car.group); R.warm(cam); R.scene.remove(car.group); const first = mapById(hud.sel.map); await loadMap(first.id, hud.sel.rev); await garage(); hud.loading(.95, 'Warming up'); await R.warm(cam); mode = 'menu'; tick(.016); hud.loading(1, 'Ready'); hud.screen('menu'); hud.selectCar((id, paint) => garage(id, paint)); last = performance.now(); requestAnimationFrame(frame);
  (async () => { for (const id of Object.keys(SPECS)) { loadCar(id); await new Promise(r => setTimeout(r, 60)); } })();   // the rest while the player looks around
  addEventListener('resize', () => R.resize());
  $('view').addEventListener('webglcontextlost', e => { e.preventDefault(); fail('The graphics driver reset. Reload the page to keep racing.'); });
}
globalThis.game = { track, at, MAPS, loadMap, get room() { return room; }, get hud() { return hud; }, save, Driver, get R() { return R; }, get hero() { return hero; }, get cars() { return cars; }, get race() { return race; }, get mode() { return mode; }, cam, tick, startRace, toMenu, setQuality, QUALITY, setView: v => { view = v; } };   // for tests and the console
boot().catch(e => { console.error(e); fail(`The game could not start: ${e.message}`); });
