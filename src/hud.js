// Garage menu, race instruments and overlays. Plain DOM + SVG; update() only writes values that changed.
// Built from the same things as the world: blocks, kerb stripes and the paint of the chosen car.
import { track } from './track.js';
import { MAPS, mapById } from './maps.js';
import { SPECS } from './physics.js';
import { PARTS, LEVELS, PRICE, tune, DIFFS, diffOf } from './upgrades.js';
import { Wall, FLIP } from './wall.js';
import './hud.css';
import wide from './assets/fonts/archivo/ArchivoWide-SemiBold.woff2';
import medium from './assets/fonts/barlow-condensed/BarlowCondensed-Medium.ttf';
import semi from './assets/fonts/barlow-condensed/BarlowCondensed-SemiBold.ttf';

// The garage swatches; main should paint the car with PAINTS[paintIndex].hex.
export const PAINTS = [
  { name: 'Carmine', hex: '#e01020', trim: '#fff4e8', glow: '#ff3a2a' },
  { name: 'Pearl', hex: '#f1f4f8', trim: '#ff2d55', glow: '#4fd8ff' },
  { name: 'Graphite', hex: '#2a2e3b', trim: '#b8ff3d', glow: '#8dff3a' },
  { name: 'Sodium', hex: '#ff8a08', trim: '#1b1c24', glow: '#ff9a2a' },
  { name: 'Deep sea', hex: '#0f5cf0', trim: '#ffd62e', glow: '#2ab8ff' },
];
// Power and weight come from SPECS; sprint is the measured 0-100 of the standard car.
const TIPS = ['Turn in, let go of the throttle and press it again to swing into a drift.', 'Hold the other way in a drift to swing straight into the next one.', 'Drifts fill your nitro. Hold Shift to burn it.', 'Tuck in behind a rival: their slipstream pulls you along and fills your nitro.', 'Brake while the car is straight. A tyre that is braking hard has less grip left for the bend.', 'On a wet road you have about a fifth less grip, so brake earlier.', 'Too fast for a bend? Ease off the throttle and the car turns tighter.', 'Close passes and hard hits on rivals fill your nitro too.', 'A full day passes every eight minutes, so the light changes as you race.', 'Long drifts are worth credits. Spend them on parts in the garage.'];
const CARS = [
  { id: 'kestrel', name: 'Kestrel', sprint: 2.6, text: 'A low wedge that goes exactly where you point it. Start here.' },
  { id: 'vanta', name: 'Vanta', sprint: 2.8, text: 'Open cockpit, tall wing and the most grip in fast corners.' },
  { id: 'mako', name: 'Mako', sprint: 3.3, text: 'A square-shouldered muscle car with a long pull on the straights.' },
  { id: 'ronin', name: 'Ronin', sprint: 3.2, text: 'The street coupe built to go sideways. It holds the widest drifts.' },
  { id: 'comet', name: 'Comet', sprint: 2.4, text: 'A long tail, a tall fin and the highest top speed. It would rather grip than slide.' },
  { id: 'dune', name: 'Dune', sprint: 2.7, text: 'A lifted rally truck that jumps off the line and swings in on command.' },
];
const QUALITY = [['auto', 'Auto'], ['ultra', 'Ultra'], ['high', 'High'], ['medium', 'Medium']];
const REVS = 24, TANK = 10, EASE = 'cubic-bezier(.16, 1, .3, 1)';
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** After an entry from opacity 0, Chrome sometimes goes on drawing the element at 0 although its style says 1. A real change of opacity at the end puts that right. */
const move = (el, frames, ms, opts) => {
  const waits = opts?.fill === 'backwards', a = el.animate?.(frames, { duration: ms, easing: EASE, ...opts, ...waits && { fill: 'both' } });
  if (waits) a?.finished.then(() => { a.cancel(); el.style.opacity = .99; setTimeout(() => { el.style.opacity = ''; }, 50); }, () => {});
  return a;
};
const blocks = n => Array.from({ length: n }, (_, i) => `<i style="--i:${i}"></i>`).join('');

const NIGHT = '#120c24';
const lum = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).reduce((y, c, i) => y + [.2126, .7152, .0722][i] * (c <= .04 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4), 0);
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05);
// Each mood's sky as three hard bands, top to horizon: as loud as the game, which the light values alone are not.
const SKIES = {
  rain: ['#17105c', '#2b23a8', '#14d8f0'], storm: ['#0a1433', '#173f73', '#35a9b5'], clear: ['#090c38', '#17278c', '#3f63f0'], dusk: ['#4a1a99', '#f5277f', '#ff8a1f'],
  dawn: ['#1f76e0', '#58b4f5', '#ffc12b'], day: ['#0f5fd6', '#2f95f2', '#8fe3ff'], fog: ['#0f3843', '#1d7480', '#79e0c6'], smog: ['#2a0a4d', '#7414b0', '#ff2bc4'],
};
const skyCss = m => { const [sky, mid, low] = SKIES[m.id] ?? SKIES.dusk; return `--sky:${sky};--mid:${mid};--low:${low};`; };
/** A block skyline of the map's own, the same every time: hashed from its id. */
const skyline = id => {
  let h = [...id].reduce((v, c) => Math.imul(v ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261), d = 'M0 40';
  for (let x = 0; x < 80; x += 10) { h = Math.imul(h ^ h >>> 13, 1540483477) >>> 0; const y = 6 + (h >>> 8) % 27; d += `V${y + 5}h2V${y}h${5 + h % 2}V${y + 4}h${3 - h % 2}`; }
  return `<svg class="town" viewBox="0 0 80 40" preserveAspectRatio="none" aria-hidden="true"><path d="${d}V40Z"/></svg>`;
};

const fmt = t => {
  if (!(t > 0)) return '–:––.––';
  const c = Math.floor(t * 100);
  return `${c / 6000 | 0}:${String((c / 100 | 0) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`;
};
const ordinal = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const radios = (name, items, checked) => items.map(([v, label, extra = '']) =>
  `<label ${extra}><input type="radio" name="${name}" value="${v}"${v == checked ? ' checked' : ''}><span>${label}</span></label>`).join('');

/** A circuit drawn from its corners, turned the same quarter turn as the race map. */
function outline(corners) {
  const n = corners.length, us = corners.map(c => c[1]), vs = corners.map(c => -c[0]), u0 = Math.min(...us), v0 = Math.min(...vs), p = 45;
  const cut = (c, q) => { const l = Math.hypot(q[0] - c[0], q[1] - c[1]), t = Math.min(.5, c[2] * 1.1 / l); return [c[1] + (q[1] - c[1]) * t, -(c[0] + (q[0] - c[0]) * t)].map(Math.round).join(' '); };
  const d = corners.map((c, i) => `${i ? 'L' : 'M'}${cut(c, corners[(i + n - 1) % n])}Q${c[1]} ${-c[0]} ${cut(c, corners[(i + 1) % n])}`).join('') + 'Z';
  return { d, box: `${u0 - p} ${v0 - p} ${Math.max(...us) - u0 + 2 * p} ${Math.max(...vs) - v0 + 2 * p}`, start: cut(corners[0], corners[n - 1]) };
}
const drawn = (m, extra = '') => { const o = outline(m.corners); return `${skyline(m.id)}<svg class="circuit" viewBox="${o.box}" aria-hidden="true"><path class="case" d="${o.d}"/><path class="road" pathLength="1" d="${o.d}"/>${extra && extra(o)}</svg>`; };

function mapParts() {
  // Rotated a quarter turn (u = z, v = -x) so the circuit sits landscape; a rotation keeps left and right honest.
  const { N, X, Z } = track;
  let d = '', u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  for (let i = 0; i < N; i += 3) {
    const u = Z[i], v = -X[i];
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    d += `${i ? 'L' : 'M'}${u.toFixed(1)} ${v.toFixed(1)}`;
  }
  const p = 36;
  return `<svg viewBox="${u0 - p} ${v0 - p} ${u1 - u0 + 2 * p} ${v1 - v0 + 2 * p}" role="img" aria-label="Circuit map">
    <path class="road" d="${d}Z"/><path class="line" d="${d}Z"/>
    <path class="start" d="M${Z[0]} ${-X[0] - 22}v44"/><g data-k="dots"></g></svg>`;
}

const TEMPLATE = () => `
<section class="scr loading" data-scr="loading" aria-label="Loading">
  <div class="track" data-k="loadTrack"></div>
  <div class="load">
    <h2 data-k="loadName">Minato Ring</h2>
    <p class="tip" data-k="tip"></p>
    <p data-k="loadText" role="status">Loading</p><b data-k="loadPct">0%</b>
  </div>
</section>

<section class="scr menu" data-scr="menu" aria-label="Garage">
  <div class="garage">
  <div class="hero">
  <div class="name b"><h1 data-k="carName"></h1></div>
  <div class="car plate">
    <p class="b" data-k="carText"></p>
    <dl class="stats b">
      <dt>Power</dt><dd class="meter" data-k="bKw" aria-hidden="true">${blocks(10)}</dd><dd data-k="kw"></dd>
      <dt>Weight</dt><dd class="meter" data-k="bKg" aria-hidden="true">${blocks(10)}</dd><dd data-k="kg"></dd>
      <dt>0–100 km/h</dt><dd class="meter" data-k="bSprint" aria-hidden="true">${blocks(10)}</dd><dd data-k="sprint"></dd>
      <dt>Drive</dt><dd></dd><dd data-k="drive"></dd>
    </dl>
    <fieldset class="paints b"><legend>Paint <output data-k="paintName"></output></legend>${PAINTS.map((p, i) =>
      `<label title="${p.name}" style="--c:${p.hex}"><input type="radio" name="paint" value="${i}" aria-label="${p.name}"${i ? '' : ' checked'}><span></span></label>`).join('')}</fieldset>
    <fieldset class="tabs b"><legend class="sr">Car</legend>${radios('car', CARS.map(c => [c.id, c.name]), 'kestrel')}</fieldset>
  </div>
  </div>
  <div class="setup plate">
    <button class="ticket b" data-act="maps" data-k="ticket"><span class="sr">Map: </span><i class="art" data-k="ticketArt"></i><span class="on"><b data-k="mapName"></b><em data-k="mapMood"></em></span></button>
    <fieldset class="seg b"><legend>Laps</legend>${radios('laps', [[1, '1'], [3, '3'], [5, '5']], 3)}</fieldset>
    <fieldset class="seg diff b" aria-describedby="diffNote"><legend>Difficulty</legend>${radios('diff', DIFFS.map(d => [d.id, d.name]), 'medium')}<p id="diffNote" data-k="diffNote"></p></fieldset>
    <div class="row b"><button data-act="upgrades">Upgrades <small data-k="credits"></small></button><button data-act="online" data-k="onlineBtn">Online</button></div>
    <button class="primary race-go b" data-act="start">Race</button>
  </div>
  </div>
  <div class="corner"><fieldset class="seg b"><legend class="sr">Picture quality</legend>${radios('quality', QUALITY, 'auto')}</fieldset><button class="sound b" data-act="mute" aria-pressed="false">Sound on</button></div>
</section>

<section class="scr maps" data-scr="maps" aria-label="Maps">
  <header class="b"><h2>Pick a map</h2><fieldset class="seg way"><legend class="sr">Direction</legend>${radios('rev', [[0, 'Forwards'], [1, 'Reversed']], 0)}</fieldset><button class="primary" data-act="closeMaps">Done</button></header>
  <div class="preview b" data-k="preview"></div>
  <fieldset class="cards b"><legend class="sr">Map</legend>${[['Race tracks', true], ['City', false]].map(([title, open]) => `<h3>${title}</h3>` + MAPS.filter(m => !!m.city.circuit === open).map(m => `<label><input type="radio" name="map" value="${m.id}"><span style="${skyCss(m.mood)}"><i class="art">${drawn(m)}</i><b>${m.name}</b><em>${m.mood.name}</em></span></label>`).join('')).join('')}</fieldset>
</section>

<section class="scr upgrades" data-scr="upgrades" aria-label="Upgrades">
  <div class="sheet">
    <h2 class="b" data-k="upTitle"></h2>
    <p class="money b" data-k="upCredits" role="status"></p>
    <ul data-k="parts">${PARTS.map((p, i) => `<li class="b"><div><b>${p.name}</b><span>${p.per} a level</span></div><div class="pips" role="img">${blocks(LEVELS)}</div><button data-buy="${i}"></button></li>`).join('')}</ul>
    <p class="hint b">Finish races and hold long drifts to earn credits.</p>
    <button class="b" data-act="back">Back to garage</button>
  </div>
</section>

<section class="scr online" data-scr="online" aria-label="Online">
  <div class="sheet">
    <h2 class="b" data-k="roomTitle">Race online</h2>
    <p class="b" data-k="roomNote" role="status"></p>
    <form class="enter b" data-k="enter">
      <label class="field">Your name<input name="nick" maxlength="16" autocomplete="off" spellcheck="false"></label>
      <button class="primary" type="button" data-act="hostRoom">Create a room</button>
      <label class="field">Or enter a friend’s room code<span><input name="code" maxlength="7" autocomplete="off" autocapitalize="characters" spellcheck="false"><button type="submit">Join</button></span></label>
      <p class="hint">Players connect directly to each other, so people in your room can see your network address. Play with people you trust.</p>
    </form>
    <div class="lobby" data-k="lobby" hidden>
      <output class="code" data-k="code" aria-label="Room code"></output>
      <ol data-k="people"></ol>
      <button class="primary" data-act="startRoom" data-k="startRoom">Start race</button>
      <button data-act="back">Change car, parts or map</button>
      <button data-act="leaveRoom">Leave room</button>
    </div>
    <button class="b" data-act="back" data-k="enterBack">Back to garage</button>
  </div>
</section>

<section class="scr race" data-scr="race" aria-label="Race instruments">
  <div class="place fly">
    <div class="big"><span class="slot"><b data-k="pos">1</b></span><span data-k="field">/1</span></div>
    <p data-k="lap">Lap 1 of 1</p>
    <div class="kerb" data-k="progress" aria-hidden="true">${blocks(16)}</div>
  </div>
  <dl class="times fly">
    <dt>Lap</dt><dd class="now" data-k="lapTime">0:00.00</dd>
    <dt>Last</dt><dd data-k="lastLap">–:––.––</dd>
    <dt>Best</dt><dd class="best" data-k="bestLap">–:––.––</dd>
  </dl>
  <div class="map fly" data-k="map">${mapParts()}</div>
  <div class="dash fly" role="img" aria-label="Speed, revs, gear and nitro">
    <div class="brake" data-k="brake"><i></i><i></i><i></i><i></i><b>Brake</b></div>
    <div class="revs" data-k="revs">${blocks(REVS)}</div>
    <div class="readout"><b class="gear" data-k="gear">N</b><b class="speed" data-k="speed">0</b><span class="unit">km/h</span></div>
    <div class="nitro" data-k="boost">${blocks(TANK)}</div>
    <p data-k="boostText">Nitro</p>
  </div>
  <div class="tags" data-k="tags" aria-hidden="true"></div>
  <p class="drift" data-k="drift" hidden></p>
  <p class="drift bank" data-k="bank" aria-hidden="true" hidden></p>
  <p class="pop" data-k="pop" role="status" hidden><i></i><b></b></p>
  <div class="wrong" data-k="wrong" role="alert" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 11 8-7 8 7M4 20l8-7 8 7"/></svg>Wrong way</div>
  <div class="count" data-k="count" role="status" aria-live="assertive" hidden><i class="bars"></i><b data-k="countNum"></b><div data-k="lamps"><i></i><i></i><i></i></div></div>
</section>

<section class="scr paused" data-scr="paused" aria-label="Paused">
  <div class="sheet">
    <h2 class="b">Paused</h2>
    <p class="net-only">The race goes on without you.</p>
    <button class="primary b" data-act="resume">Resume</button>
    <button class="solo-only b" data-act="restart">Restart race</button>
    <button class="b" data-act="camera">Change camera</button>
    <button class="sound b" data-act="mute" aria-pressed="false">Sound on</button>
    <button class="b" data-act="menu">Back to garage</button>
    <fieldset class="seg b"><legend>Quality</legend>${radios('quality2', QUALITY, 'auto')}</fieldset>
    <dl class="keys b"><dt>Drive</dt><dd>Arrow keys or WASD</dd><dt>Drift</dt><dd>While turning, tap the throttle off and on, tap the brake, or press Space</dd><dt>Link drifts</dt><dd>Hold the other way</dd><dt>Nitro</dt><dd>Hold Shift. Drifts and slipstream fill it</dd><dt>Other</dt><dd>C camera, R back on track, Esc pause</dd></dl>
  </div>
</section>

<section class="scr finish" data-scr="finish" aria-label="Results">
  <div class="sheet">
    <p class="medal" data-k="medal" aria-hidden="true"></p>
    <h2 class="b" data-k="finishTitle">Finished</h2>
    <p data-k="finishBest"></p>
    <p class="earned" data-k="earned"></p>
    <table><thead class="sr"><tr><th>Place</th><th>Driver</th><th>Time</th></tr></thead><tbody data-k="results"></tbody></table>
    <div class="row"><button class="primary" data-act="restart" data-k="again">Race again</button><button data-act="menu">Back to garage</button></div>
  </div>
</section>`;

export class Hud {
  constructor(root, handlers) {
    this.h = handlers;
    if (typeof FontFace !== 'undefined') {
      for (const [family, src, weight] of [['Cluster Wide', wide, '600'], ['Cluster', medium, '500'], ['Cluster', semi, '600']]) {
        const f = new FontFace(family, `url(${src})`, { weight });
        document.fonts.add(f); f.load().catch(() => {});
      }
    }
    const el = this.el = document.createElement('div');
    el.className = 'hud';
    el.innerHTML = TEMPLATE();
    const canvas = el.appendChild(Object.assign(document.createElement('canvas'), { className: 'wall' }));
    canvas.setAttribute('aria-hidden', 'true');
    root.appendChild(el);
    this.calm = reduced();
    this.wall = new Wall(canvas, { calm: this.calm });
    addEventListener('resize', () => this.wall.resize());
    this.k = {};
    for (const n of el.querySelectorAll('[data-k]')) this.k[n.dataset.k] = n;
    this.cache = {};
    this.sel = { car: 'kestrel', paint: 0, laps: 3, diff: 'medium', quality: 'auto', map: MAPS[0].id, rev: false };
    this.garage = { credits: 0, levels: () => [0, 0, 0, 0] };
    this.muted = false;
    this.dots = [];
    this.current = null;
    this.touch = null;

    el.addEventListener('change', e => this.#change(e.target));
    el.addEventListener('click', e => {
      const b = e.target.closest('button[data-act]');
      if (b) this.#act(b.dataset.act);
      const part = e.target.closest('button[data-buy]'); if (part) { this.h.buy?.(this.sel.car, +part.dataset.buy); this.parts(); }
    });
    el.addEventListener('pointerover', e => { const card = e.target.closest('.cards label'); if (card && !card.contains(e.relatedTarget)) this.#draw(card.querySelector('.road'), 500); });
    this.k.enter.addEventListener('submit', e => { e.preventDefault(); this.h.joinRoom?.(this.k.enter.code.value, this.k.enter.nick.value); });
    // Up and down walk the buttons on the overlay screens; radios already take arrows natively.
    el.addEventListener('keydown', e => {
      const dir = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!dir || e.target.tagName !== 'BUTTON') return;
      const list = [...e.target.closest('.scr').querySelectorAll('button:not(:disabled)')];
      list[(list.indexOf(e.target) + dir + list.length) % list.length].focus();
      e.preventDefault();
    });
    if (matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0 && matchMedia('(hover: none)').matches) this.#buildTouch();
    this.loadMap = MAPS[0]; this.booting = true;
    this.pick({});
    this.screen('loading');
  }

  #set(key, value, apply) {
    if (this.cache[key] === value) return;
    this.cache[key] = value;
    apply(value);
  }
  #text(key, value) { this.#set(key, value, v => { this.k[key].textContent = v; }); }
  #draw(path, ms) { if (!this.calm && path) move(path, [{ strokeDasharray: 1, strokeDashoffset: 1 }, { strokeDasharray: 1, strokeDashoffset: 0 }], ms, { easing: 'ease-in-out' }); }
  /** Counts a number to its new value. */
  #roll(el, to, say, ms = 300, from = el.value_ ?? to) {
    el.value_ = to; const id = el.job_ = (el.job_ ?? 0) + 1, t0 = performance.now();
    if (this.calm || from === to) { el.textContent = say(to); return; }
    const step = () => { if (el.job_ !== id) return; const p = Math.min(1, (performance.now() - t0) / ms); el.textContent = say(from + (to - from) * p); if (p < 1) requestAnimationFrame(step); };
    step(); setTimeout(() => { if (el.job_ === id) el.textContent = say(to); }, ms);
  }
  /** Lights the first n blocks, touching only the ones that change. */
  #light(key, n) {
    const was = this.cache[key] ?? 0; if (was === n) return;
    this.cache[key] = n; const list = this.k[key].children;
    for (let i = Math.min(was, n); i < Math.max(was, n); i++) list[i].classList.toggle('on', i < n);
  }

  #change(input) {
    const { name, value } = input;
    if (name === 'car') this.sel.car = value;
    else if (name === 'paint') this.sel.paint = +value;
    else if (name === 'laps') { this.sel.laps = +value; this.h.picked?.(); return; }
    else if (name === 'diff') { this.sel.diff = value; this.#showDiff(); this.h.picked?.(); return; }
    else if (name === 'map' || name === 'rev') { if (name === 'map') this.sel.map = value; else this.sel.rev = value === '1'; this.#showMap(); this.#preview(); this.h.picked?.(); return; }
    else if (name === 'quality' || name === 'quality2') {
      this.sel.quality = value;
      for (const r of this.el.querySelectorAll(`input[value="${value}"][name^="quality"]`)) r.checked = true;
      this.h.quality?.(value);
      return;
    } else return;
    this.#showCar();
    if (this.current === 'menu') this.#splash(name);
    this.onCar?.(this.sel.car, this.sel.paint); this.h.picked?.();
  }

  /** A new car bursts in where the camera holds it (see its view offset); a new paint sweeps past below. */
  #splash(what) {
    const { hex, trim, glow } = PAINTS[this.sel.paint], wide = innerWidth / innerHeight > 1.15;
    if (what === 'car') this.wall.burst(wide ? .66 : .5, wide ? .58 : .3, [hex, hex, trim, glow]); else this.wall.swipe(hex);
  }

  /** Sets the menu from a saved choice; unknown values are ignored. */
  pick(v) {
    const tick = (name, value) => { const r = [...this.el.querySelectorAll(`input[name="${name}"]`)].find(i => i.value === String(value)); if (r) r.checked = true; return !!r; };
    if (tick('car', v.car)) this.sel.car = v.car; if (tick('paint', v.paint)) this.sel.paint = +v.paint; if (tick('laps', v.laps)) this.sel.laps = +v.laps; if (tick('diff', v.diff)) this.sel.diff = v.diff; if (tick('map', v.map)) this.sel.map = v.map; tick('map', this.sel.map); if (typeof v.rev === 'boolean') { this.sel.rev = v.rev; tick('rev', +v.rev); }
    this.#showCar(); this.#showMap(); this.#showDiff();
  }
  #showDiff() { const d = diffOf(this.sel.diff); this.k.diffNote.textContent = `${d.about}. Prize x${d.pay}.`; }
  #showMap() {
    const m = mapById(this.sel.map), k = this.k;
    k.mapName.textContent = m.name + (this.sel.rev ? ', reversed' : ''); k.mapMood.textContent = m.mood.name;
    k.ticket.style.cssText = skyCss(m.mood); k.ticketArt.innerHTML = drawn(m);
  }
  /** The picker's big picture: only there while the picker is, so the moving dot never runs behind a race. */
  #preview() {
    if (this.current !== 'maps') return;
    const m = mapById(this.sel.map), p = this.k.preview;
    p.style.cssText = skyCss(m.mood);
    p.innerHTML = `<i class="art">${drawn(m, o => this.calm ? `<circle r="24" cx="${o.start.split(' ')[0]}" cy="${o.start.split(' ')[1]}"/>` : `<circle r="24"><animateMotion dur="7s" repeatCount="indefinite" path="${o.d}"/></circle>`)}</i><h3>${m.name}</h3><p>${m.mood.name}, ${m.corners.length} corners${this.sel.rev ? ', reversed' : ''}</p>`;
    this.#draw(p.querySelector('.road'), 900);
  }

  #showCar() {
    const c = CARS.find(x => x.id === this.sel.car), k = this.k, paint = PAINTS[this.sel.paint], st = this.el.style;
    st.setProperty('--paint', paint.hex); st.setProperty('--trim', paint.trim); st.setProperty('--glow', paint.glow); st.setProperty('--on', ratio('#ffffff', paint.hex) >= ratio(NIGHT, paint.hex) ? '#fff' : NIGHT);
    const dull = ratio(paint.hex, NIGHT) < 3;   // Graphite would vanish into the night panels, so its buttons take the glow
    st.setProperty('--fill', dull ? paint.glow : paint.hex); st.setProperty('--fill-on', dull ? NIGHT : ratio('#ffffff', paint.hex) >= ratio(NIGHT, paint.hex) ? '#fff' : NIGHT);
    this.#name(c);
    k.carText.textContent = c.text;
    const base = SPECS[c.id], s = tune(base, this.garage.levels(c.id)), kw = s.power / 1000, sprint = c.sprint * (s.mass / base.mass) / Math.sqrt(s.power / base.power) / Math.sqrt(s.mu / base.mu);
    this.#roll(k.kw, kw, v => `${Math.round(v)} kW`);
    this.#roll(k.kg, s.mass, v => `${Math.round(v)} kg`);
    this.#roll(k.sprint, sprint, v => `${v.toFixed(1)} s`);
    k.drive.textContent = s.drive;
    for (const [key, v] of [['bKw', kw / 900], ['bKg', s.mass / 2000], ['bSprint', sprint / 3.6]]) this.#light(key, Math.round(v * 10));
    this.parts();
    k.paintName.textContent = paint.name;
  }
  /** The old name leaves one way while the new one arrives from the other, letter by letter. */
  #name(c) {
    const h = this.k.carName, old = h.getAttribute('aria-label'); if (old === c.name) return;
    const dir = CARS.findIndex(x => x.name === old) < CARS.indexOf(c) ? 1 : -1;
    const ghost = old && !this.calm && this.current === 'menu' ? h.cloneNode(true) : null;
    h.setAttribute('aria-label', c.name);
    h.replaceChildren(...[...c.name].map(l => Object.assign(document.createElement('span'), { textContent: l })));
    h.parentNode.querySelector('.ghost')?.remove();
    if (!ghost) return;
    move(h, [{ transform: 'scale(1.25)' }, { transform: 'scale(.96)', offset: .7 }, { transform: 'none' }], 320);   // the slam
    ghost.className = 'ghost'; ghost.removeAttribute('data-k'); ghost.setAttribute('aria-hidden', 'true'); h.parentNode.appendChild(ghost);
    [...ghost.children].forEach((l, i) => move(l, [{ transform: 'none', opacity: 1 }, { transform: `translateX(${-60 * dir}px)`, opacity: 0 }], 160, { delay: i * 15, fill: 'both' }));
    [...h.children].forEach((l, i) => move(l, [{ transform: `translateX(${70 * dir}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], 260, { delay: 60 + i * 15, fill: 'backwards' }));
    setTimeout(() => ghost.remove(), 400);
  }

  /** Credits and part levels, wherever they are shown. */
  parts() {
    const { credits, levels } = this.garage, own = levels(this.sel.car), name = CARS.find(c => c.id === this.sel.car).name, money = v => `${Math.round(v).toLocaleString('en')} credits`;
    this.#roll(this.k.credits, credits, money, 500); this.#roll(this.k.upCredits, credits, money, 500); this.k.upTitle.textContent = `Tune ${name}`;
    const before = this.had?.car === this.sel.car ? this.had.levels : own;
    this.had = { car: this.sel.car, levels: [...own] };
    [...this.k.parts.children].forEach((li, i) => {
      const l = own[i], [, pips, b] = li.children, cost = PRICE[l];
      pips.setAttribute('aria-label', `Level ${l} of ${LEVELS}`);
      [...pips.children].forEach((p, n) => p.classList.toggle('on', n < l));
      if (l > before[i] && !this.calm) move(pips.children[l - 1], [{ transform: 'translateY(-46px)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1, offset: .65 }, { transform: 'translateY(-8px)', offset: .82 }, { transform: 'none' }], 420, { easing: 'ease-in' });
      b.textContent = l < LEVELS ? cost.toLocaleString('en') : 'Full'; b.setAttribute('aria-label', l < LEVELS ? `Fit ${PARTS[i].name} level ${l + 1} for ${cost} credits` : `${PARTS[i].name} is at its top level`); b.disabled = !(cost <= credits);
    });
  }

  #act(act) {
    const h = this.h;
    if (act === 'start') h.start?.({ ...this.sel });
    else if (act === 'maps' || act === 'upgrades' || act === 'online') this.screen(act);
    else if (act === 'back' || act === 'closeMaps') { if (this.current === 'upgrades') this.#showCar(); this.screen('menu'); }
    else if (act === 'hostRoom') h.hostRoom?.(this.k.enter.nick.value);
    else if (act === 'mute') {
      this.muted = !this.muted;
      for (const b of this.el.querySelectorAll('.sound')) { b.textContent = this.muted ? 'Sound off' : 'Sound on'; b.setAttribute('aria-pressed', this.muted); }
      h.mute?.(this.muted);
    } else if (act === 'pause') {
      // The interface has no pause handler, so fall back to the key main already listens for.
      if (h.pause) h.pause();
      else dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    } else h[act]?.();
  }

  /** Shuts the wall for a big change: 'race' before loading a map, 'back' before leaving a race. Resolves when the view is hidden. */
  cover(kind = 'back', mapId) {
    if (mapId) this.loadMap = mapById(mapId);
    this.covered = true; this.release?.();
    for (const s of this.el.querySelectorAll('.scr')) s.inert = true;
    const { hex: paint, trim } = PAINTS[this.sel.paint];
    return this.wall.cover(kind, { paint, trim });
  }

  screen(name) {
    if (this.current === name && !this.covered) return;
    const from = this.current, fresh = from !== 'paused' || this.covered; this.current = name; this.covered = false;   // a restart from pause is a new race too
    this.el.dataset.at = name;
    for (const s of this.el.querySelectorAll('.scr')) {
      // Pausing keeps the instruments on screen behind the sheet, inert.
      const on = s.dataset.scr === name || (name === 'paused' && s.dataset.scr === 'race');
      if (!on && s.classList.contains('on')) this.#leave(s);
      if (on) s.classList.remove('out');
      s.classList.toggle('on', on);
      s.inert = s.dataset.scr !== name;
    }
    if (name === 'loading') { const { hex: paint, trim } = PAINTS[this.sel.paint]; this.wall.shut('back', { paint, trim }); this.wall.plain(); this.#loadArt(); }
    else { this.wall.open(); if (from === 'loading') this.booting = false; }
    this.release?.();
    document.activeElement?.blur?.();
    const focus = { menu: 'input[name=car]:checked', paused: '[data-act=resume]', finish: '[data-act=restart]', maps: 'input[name=map]:checked', upgrades: '[data-act=back]', online: this.k.lobby.hidden ? 'input[name=nick]' : '[data-act=startRoom]' }[name];
    if (focus) this.el.querySelector(`.${name} ${focus}`).focus({ preventScroll: true });
    if (name !== 'race' && name !== 'paused') { clearTimeout(this.countTimer); this.k.count.hidden = true; this.k.wrong.hidden = true; this.cache.wrong = false; this.el.classList.remove('counting'); }
    if (name === 'race' && fresh) this.#newRace();
    if (name === 'maps') { this.#preview(); this.el.querySelector('.maps input[name=map]:checked')?.parentNode.scrollIntoView({ block: 'nearest' }); }
    if (name !== 'loading' && name !== 'race') this.#build(this.el.querySelector(`.scr.${name}`), name === 'paused');
  }
  #leave(s) {
    s.classList.add('out'); clearTimeout(s.gone_);
    move(s, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: this.calm ? 'none' : 'translateX(-40px)' }], 120, { fill: 'forwards' });
    s.gone_ = setTimeout(() => { s.classList.remove('out'); for (const a of s.getAnimations?.() ?? []) a.cancel(); if (s.dataset.scr === 'maps' && this.current !== 'maps') this.k.preview.replaceChildren(); }, 120);
  }
  /** A screen arrives in its parts, one after another. */
  #build(s, sideways) {
    for (const a of s.getAnimations?.() ?? []) a.cancel();
    if (this.calm) { move(s, [{ opacity: 0 }, { opacity: 1 }], 120); return; }
    [...s.querySelectorAll('.b')].filter(e => !e.hidden).forEach((e, i) => move(e, [{ opacity: 0, transform: sideways ? 'translateX(-24px)' : 'translateY(24px)' }, { opacity: 1, transform: 'none' }], 220, { delay: Math.min(i, 9) * 30, fill: 'backwards' }));
  }
  #loadArt() {
    const m = this.loadMap, o = outline(m.corners), [x, y] = o.start.split(' ');
    this.k.loadName.textContent = this.booting ? 'Minato Ring' : m.name;
    this.k.loadTrack.innerHTML = `<svg viewBox="${o.box}" aria-hidden="true"><path class="rim" pathLength="1" d="${o.d}"/><path class="bed" pathLength="1" d="${o.d}"/><path class="run" data-k="run" pathLength="1" d="${o.d}"/><rect x="${x - 34}" y="${y - 34}" width="68" height="68"/></svg>`;
    this.k.run = this.k.loadTrack.querySelector('.run'); delete this.cache.load;
    if (this.calm) return;
    const wait = { delay: this.booting ? 0 : FLIP, fill: 'backwards', easing: 'ease-in-out' };   // after the kerb has turned over
    for (const p of this.k.loadTrack.querySelectorAll('.rim, .bed')) move(p, [{ strokeDasharray: 1, strokeDashoffset: 1 }, { strokeDasharray: 1, strokeDashoffset: 0 }], 320, wait);
    for (const p of this.k.loadTrack.querySelectorAll('.run, rect')) move(p, [{ opacity: 0 }, { opacity: 1 }], 120, wait);
  }

  loading(progress01, text) {
    const p = Math.min(1, Math.max(0, progress01 || 0));
    this.#set('load', Math.round(p * 100), v => { this.k.loadPct.textContent = `${v}%`; if (this.k.run) this.k.run.style.strokeDashoffset = 1 - v / 100; });
    if (text) this.#text('loadText', text); if (p < .05) this.#text('tip', TIPS[Math.floor(Math.random() * TIPS.length)]);
  }

  /** Redraws the race map after the circuit changed. */
  drawMap() { this.k.map.innerHTML = mapParts(); this.k.dots = this.k.map.querySelector('[data-k=dots]'); this.dots = []; }

  /** room: null, or { code, hosting, players, me, race, busy }. note explains what is happening or went wrong. */
  room(room, note = '') {
    const k = this.k; k.enter.hidden = k.enterBack.hidden = !!room; k.lobby.hidden = !room; k.roomNote.textContent = note; k.onlineBtn.textContent = room ? `Room ${room.code}` : 'Online'; k.roomTitle.textContent = room ? 'Your room' : 'Race online';
    if (!room) { k.people.replaceChildren(); return; } const m = mapById(room.race.map);
    if (k.code.textContent !== room.code) k.code.replaceChildren(...[...room.code].map((c, i) => { const b = Object.assign(document.createElement('b'), { textContent: c }); b.style.setProperty('--i', i); return b; }));
    const rows = new Map([...k.people.children].map(li => [li.dataset.id, li]));
    k.people.replaceChildren(...room.players.map(p => {
      let li = rows.get(String(p.id));
      if (!li) { li = document.createElement('li'); li.dataset.id = p.id; li.append(document.createElement('b'), document.createElement('span')); if (!this.calm) requestAnimationFrame(() => move(li, [{ opacity: 0, transform: 'translateX(-40px)' }, { opacity: 1, transform: 'none' }], 260)); }
      li.firstChild.textContent = p.name + (p.id === room.me ? ' (you)' : ''); li.lastChild.textContent = CARS.find(c => c.id === p.car).name; return li;
    }));
    k.startRoom.disabled = !room.hosting || room.busy; k.startRoom.textContent = room.busy ? 'Race in progress' : room.hosting ? 'Start race' : 'Waiting for the host to start';
    if (!note) k.roomNote.textContent = `${m.name}${room.race.rev ? ', reversed' : ''}. ${room.race.laps} ${room.race.laps === 1 ? 'lap' : 'laps'}, ${diffOf(room.race.diff).name}. Empty seats get computer drivers.`;
  }

  /** A short call-out in the middle of the screen. */
  pop(text) {
    const p = this.k.pop, [strip, b] = p.children, same = !p.hidden && b.textContent === text;
    clearTimeout(this.popTimer); this.popTimer = setTimeout(() => { p.hidden = true; }, 1300);
    if (same) return;
    b.textContent = text; p.hidden = false;
    for (const el of [p, strip, b]) for (const a of el.getAnimations?.() ?? []) a.cancel();
    if (this.calm) { move(p, [{ opacity: 0 }, { opacity: 1, offset: .1 }, { opacity: 1, offset: .9 }, { opacity: 0 }], 1300, { fill: 'forwards' }); return; }
    move(strip, [{ transform: 'scaleX(0)', transformOrigin: 'left' }, { transform: 'scaleX(1)', transformOrigin: 'left', offset: .12 }, { transform: 'scaleX(1)', transformOrigin: 'right', offset: .86 }, { transform: 'scaleX(0)', transformOrigin: 'right' }], 1300, { fill: 'forwards', easing: 'linear' });
    move(b, [{ opacity: 0, transform: 'scale(1.7)' }, { opacity: 0, transform: 'scale(1.7)', offset: .07 }, { opacity: 1, transform: 'scale(.95)', offset: .16 }, { opacity: 1, transform: 'scale(1)', offset: .22 }, { opacity: 1, transform: 'none', offset: .86 }, { opacity: 0, transform: 'translateX(30px)' }], 1300, { fill: 'forwards', easing: 'linear' });
  }

  /** Names over other players' cars: [{ name, x, y }] in pixels. */
  tags(list) {
    const t = this.k.tags; while (t.children.length < list.length) t.appendChild(document.createElement('span')); while (t.children.length > list.length) t.lastChild.remove();
    list.forEach((o, i) => { const e = t.children[i]; if (e.textContent !== o.name) e.textContent = o.name; e.style.transform = `translate(${o.x.toFixed(1)}px, ${o.y.toFixed(1)}px) translate(-50%, -100%)`; });
  }

  selectCar(cb) {
    this.onCar = cb;
    cb(this.sel.car, this.sel.paint);
  }

  countdown(n) {
    const { count, countNum, lamps } = this.k;
    clearTimeout(this.countTimer);
    count.hidden = false;
    countNum.textContent = n > 0 ? n : 'Go';
    count.classList.toggle('go', n <= 0);
    this.el.classList.toggle('counting', n > 0);   // the instruments wait off screen, then fly in on Go
    [...lamps.children].forEach((l, i) => l.classList.toggle('lit', n <= 0 || i < 4 - n));
    if (!this.calm) move(countNum, [{ opacity: 0, transform: 'scale(2.2)' }, { opacity: 1, transform: 'scale(.92)', offset: .7 }, { opacity: 1, transform: 'none' }], 300);
    if (n <= 0) this.countTimer = setTimeout(() => { count.hidden = true; }, 900);
  }
  #newRace() {
    this.best = 0; this.place = 0; this.gear = null; this.drifting = 0; this.k.drift.hidden = this.k.bank.hidden = this.k.pop.hidden = true;
    delete this.cache.driftPts; delete this.cache.pos; delete this.cache.gear; this.wall.calmDown();
    this.#light('brake', 0); this.k.brake.classList.remove('show', 'now');
  }

  update(d) {
    const k = this.k, c = this.cache;
    const kmh = Math.min(999, Math.round(Math.abs(d.kmh) || 0));
    if (c.kmh !== kmh) { c.kmh = kmh; this.#node('speed').data = kmh; }
    const gear = d.gear < 0 ? 'R' : d.gear === 0 ? 'N' : d.gear;
    if (c.gear !== gear) { c.gear = gear; k.gear.textContent = gear; if (this.gear !== null && !this.calm) move(k.gear, [{ transform: 'scale(1.45)' }, { transform: 'none' }], 180); this.gear = gear; }
    const cue = d.brake >= 1 ? 4 : d.brake > 0 ? Math.ceil(d.brake * 3) : 0;
    if ((c.brake ?? 0) !== cue) { this.#light('brake', cue); k.brake.classList.toggle('show', cue > 0); k.brake.classList.toggle('now', cue === 4); }
    this.#light('revs', Math.round(Math.min(1, Math.max(0, d.rpm01 || 0)) * REVS));
    this.#light('boost', Math.round(Math.min(1, Math.max(0, d.boost || 0)) * TANK));
    if (c.mode !== d.boostMode) { c.mode = d.boostMode; k.boost.classList.toggle('burn', d.boostMode === 'on'); k.boost.classList.toggle('wake', d.boostMode === 'wake'); k.boostText.textContent = d.boostMode === 'wake' ? 'Slipstream' : 'Nitro'; }
    const drift = d.drift || 0;
    if (c.driftPts !== drift) {
      c.driftPts = drift;
      if (drift) { k.drift.textContent = `Drift ${drift.toLocaleString('en')}`; k.drift.className = `drift s${drift < 250 ? 1 : drift < 700 ? 2 : 3}`; }
      else if (this.drifting) this.#bank();
      k.drift.hidden = !drift; this.drifting = drift;
    }
    if (c.pos !== d.position) { c.pos = d.position; this.#slam(d.position); }
    if (c.field !== d.field) { c.field = d.field; k.field.textContent = `/${d.field}`; }
    if (c.lap !== d.lap || c.laps !== d.laps) { c.lap = d.lap; c.laps = d.laps; k.lap.textContent = `Lap ${Math.max(1, Math.min(d.lap, d.laps))} of ${d.laps}`; }
    this.#light('progress', Math.round(Math.min(1, Math.max(0, d.lapS01 || 0)) * 16));
    const time = d.lapTime > 0 ? fmt(d.lapTime) : '0:00.00';
    if (c.lapTime !== time) { c.lapTime = time; this.#node('lapTime').data = time; }
    if (c.lastLap !== d.lastLap) { c.lastLap = d.lastLap; k.lastLap.textContent = fmt(d.lastLap); }
    if (c.bestLap !== d.bestLap) {
      c.bestLap = d.bestLap; k.bestLap.textContent = fmt(d.bestLap);
      if (d.bestLap > 0 && !(d.bestLap >= this.best && this.best)) move(k.bestLap, [{ opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 1, offset: .5 }, { opacity: 0 }], 900, { pseudoElement: '::before', easing: 'linear' });
      this.best = d.bestLap;
    }
    if (c.wrong !== !!d.wrongWay) { c.wrong = !!d.wrongWay; k.wrong.hidden = !c.wrong; }

    const dots = d.dots || [];
    while (this.dots.length < dots.length) {
      const o = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      k.dots.appendChild(o);
      this.dots.push({ c: o });
    }
    for (let i = 0; i < this.dots.length; i++) {
      const o = this.dots[i], p = dots[i];
      const state = !p ? 'off' : p.me ? 'me' : 'it';
      if (o.state !== state) {
        o.state = state;
        o.c.setAttribute('class', state);
        o.c.setAttribute('r', state === 'me' ? 30 : 21);
        if (state === 'me') k.dots.appendChild(o.c); // draw the player on top
      }
      if (!p) continue;
      const u = Math.round(p.z / 3) * 3, v = Math.round(-p.x / 3) * 3;   // under a pixel on the small map, so fewer writes
      if (o.u !== u || o.v !== v) { o.u = u; o.v = v; o.c.setAttribute('transform', `translate(${u} ${v})`); }
    }
  }
  /** The text node of a value that changes all the time: cheaper to write than textContent. */
  #node(key) { const el = this.k[key]; return el.firstChild ?? el.appendChild(document.createTextNode('')); }
  /** The old place is pushed out and the new one slams in. */
  #slam(n) {
    const pos = this.k.pos, was = this.place; this.place = n;
    pos.parentNode.querySelector('.ghost')?.remove();
    const ghost = was && !this.calm ? pos.cloneNode(true) : null;
    pos.textContent = n;
    if (!ghost) return;
    const up = n < was ? -1 : 1;
    ghost.className = 'ghost'; ghost.removeAttribute('data-k'); pos.parentNode.appendChild(ghost);
    move(ghost, [{ transform: 'none', opacity: 1 }, { transform: `translateY(${up * 100}%)`, opacity: 0 }], 200, { fill: 'forwards' });
    move(pos, [{ transform: `translateY(${-up * 100}%) scale(1.3)`, opacity: 0 }, { transform: `translateY(${up * 8}%)`, opacity: 1, offset: .75 }, { transform: 'none', opacity: 1 }], 300);
    setTimeout(() => ghost.remove(), 220);
  }
  /** A finished drift shrinks and flies up to the lap times. */
  #bank() {
    const b = this.k.bank; if (this.calm) return;
    b.textContent = this.k.drift.textContent; b.className = this.k.drift.className + ' bank'; b.hidden = false;
    move(b, [{ transform: 'none', opacity: 1 }, { transform: 'scale(1.15)', opacity: 1, offset: .2 }, { transform: `translate(${innerWidth * .4}px, ${-innerHeight * .62}px) scale(.35)`, opacity: .2 }], 600, { easing: 'cubic-bezier(.6, 0, .9, .6)', fill: 'forwards' });
    clearTimeout(this.bankTimer); this.bankTimer = setTimeout(() => { b.hidden = true; }, 600);
  }

  finish({ results, bestLap, earned = 0, diff, online = false }) {
    const enter = this.current !== 'finish', k = this.k, mine = results.findIndex(r => r.me);
    k.again.textContent = online ? 'Back to room' : 'Race again';
    k.medal.textContent = mine >= 0 ? ordinal(mine + 1) : '';
    k.finishTitle.textContent = mine === 0 ? 'You won' : mine > 0 ? `You finished ${ordinal(mine + 1)}` : 'Finished';
    k.finishBest.textContent = bestLap > 0 ? `Best lap ${fmt(bestLap)}` : '';
    const say = v => earned ? `+${Math.round(v).toLocaleString('en')} credits on ${diffOf(diff).name}` : '';
    k.results.replaceChildren(...results.map((r, i) => {
      const tr = document.createElement('tr');
      if (r.me) tr.className = 'me';
      for (const t of [i + 1, r.name, typeof r.time === 'string' ? r.time : r.time > 0 ? fmt(r.time) : 'Running']) tr.insertCell().textContent = t;
      return tr;
    }));
    this.screen('finish');
    if (!enter) { this.#roll(k.earned, earned, say, 0, earned); return; }   // the online results refresh each second, quietly
    this.#roll(k.earned, earned, say, 900, 0);
    this.wall.finish(mine === 0 && [PAINTS[this.sel.paint].hex, PAINTS[this.sel.paint].trim, PAINTS[this.sel.paint].glow, '#f6f4ff']);
    if (this.calm) return;
    move(k.medal, [{ opacity: 0, transform: 'scale(2)' }, { opacity: 1, transform: 'scale(.93)', offset: .7 }, { opacity: 1, transform: 'none' }], 360, { delay: 250, fill: 'backwards' });
    [...k.results.children].forEach((tr, i) => move(tr, [{ opacity: 0, transform: 'translateX(-60px)' }, { opacity: 1, transform: 'none' }], 260, { delay: 420 + i * 70, fill: 'backwards' }));
  }

  #buildTouch() {
    const t = this.touch = { steer: 0, throttle: 0, brake: 0, handbrake: 0, boost: 0 };
    this.el.classList.add('touch');
    const race = this.el.querySelector('.race');
    race.insertAdjacentHTML('beforeend', `
      <div class="steer" aria-label="Steering: drag left or right"><div class="rail"><i></i></div></div>
      <div class="pedals">
        <button class="pedal" data-p="handbrake">Drift</button><button class="pedal" data-p="boost">Nitro</button>
        <button class="pedal" data-p="brake">Brake</button><button class="pedal gas" data-p="throttle">Gas</button>
      </div>
      <button class="pausebtn" data-act="pause" aria-label="Pause"><i></i><i></i></button>`);
    const zone = race.querySelector('.steer'), knob = zone.querySelector('i');
    let finger = null, origin = 0;
    const steer = v => { t.steer = v; knob.style.transform = `translateX(${v * 56}px)`; };
    const drop = () => { finger = null; steer(0); };
    zone.addEventListener('pointerdown', e => { if (finger !== null) return; finger = e.pointerId; origin = e.clientX; zone.setPointerCapture(finger); });
    zone.addEventListener('pointermove', e => {
      if (e.pointerId !== finger) return;
      const v = Math.max(-1, Math.min(1, (e.clientX - origin) / 70)), m = Math.abs(v);
      steer(m < .1 ? 0 : Math.sign(v) * (m - .1) / .9);
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) zone.addEventListener(ev, e => { if (e.pointerId === finger) drop(); });
    const pedals = [...race.querySelectorAll('.pedal')];
    for (const b of pedals) {
      const set = v => { t[b.dataset.p] = v; b.classList.toggle('down', !!v); };
      b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); set(1); });
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, () => set(0));
    }
    this.release = () => { drop(); for (const b of pedals) { t[b.dataset.p] = 0; b.classList.remove('down'); } };
    addEventListener('blur', this.release);
    document.addEventListener('visibilitychange', this.release);
  }
}
