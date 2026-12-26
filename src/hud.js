// Garage menu, race instruments and overlays. Plain DOM + SVG; update() only writes values that changed.
import { track } from './track.js';
import { MAPS, mapById } from './maps.js';
import { SPECS } from './physics.js';
import { PARTS, LEVELS, PRICE, tune } from './upgrades.js';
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
const TIPS = ['Turn in, let go of the throttle and press it again to swing into a drift.', 'Hold the other way in a drift to swing straight into the next one.', 'Drifts fill your nitro. Hold Shift to burn it.', 'Tuck in behind a rival: their slipstream pulls you along and fills your nitro.', 'Brake into a bend and the car turns harder.', 'Close passes and hard hits on rivals fill your nitro too.', 'A full day passes every eight minutes, so the light changes as you race.', 'Long drifts are worth credits. Spend them on parts in the garage.'];
const CARS = [
  { id: 'kestrel', name: 'Kestrel', sprint: 2.1, text: 'A low wedge that goes exactly where you point it. Start here.' },
  { id: 'vanta', name: 'Vanta', sprint: 2.3, text: 'Open cockpit, tall wing and the most grip in fast corners.' },
  { id: 'mako', name: 'Mako', sprint: 2.2, text: 'A square-shouldered muscle car with a long pull on the straights.' },
  { id: 'ronin', name: 'Ronin', sprint: 2.3, text: 'The street coupe built to go sideways. It holds the widest drifts.' },
  { id: 'comet', name: 'Comet', sprint: 1.9, text: 'A long tail, a tall fin and the highest top speed. It would rather grip than slide.' },
  { id: 'dune', name: 'Dune', sprint: 1.9, text: 'A lifted rally truck that jumps off the line and swings in on command.' },
];
const QUALITY = [['auto', 'Auto'], ['ultra', 'Ultra'], ['high', 'High'], ['medium', 'Medium']];
const REDLINE = .88;

const fmt = t => {
  if (!(t > 0)) return '–:––.––';
  const c = Math.floor(t * 100);
  return `${c / 6000 | 0}:${String((c / 100 | 0) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`;
};
const ordinal = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const radios = (name, items, checked) => items.map(([v, label, extra = '']) =>
  `<label ${extra}><input type="radio" name="${name}" value="${v}"${v == checked ? ' checked' : ''}><span>${label}</span></label>`).join('');

// Rev sweep: 270 degrees, clockwise from lower left, in a 400 unit box.
const ang = v => 135 + 270 * v;
const pt = (v, r) => { const a = ang(v) * Math.PI / 180; return `${(200 + r * Math.cos(a)).toFixed(1)} ${(200 + r * Math.sin(a)).toFixed(1)}`; };
const arc = (a, b, r) => `M${pt(a, r)}A${r} ${r} 0 ${(b - a) * 270 > 180 ? 1 : 0} 1 ${pt(b, r)}`;

function dialSvg() {
  let ticks = '';
  for (let i = 0; i <= 45; i++) {
    const v = i / 45, major = i % 5 === 0;
    ticks += `<path class="tick${major ? ' major' : ''}${v > REDLINE ? ' red' : ''}" d="M${pt(v, 168)}L${pt(v, major ? 150 : 160)}"/>`;
    if (major) { const [x, y] = pt(v, 129).split(' '); ticks += `<text class="num${v > REDLINE ? ' red' : ''}" x="${x}" y="${+y + 7}">${i / 5}</text>`; }
  }
  return `<svg viewBox="0 0 400 400" aria-hidden="true">
    <circle class="face" cx="200" cy="200" r="196"/><circle class="bezel" cx="200" cy="200" r="196"/>
    <path class="rail" d="${arc(0, 1, 179)}"/>
    <path class="zone" d="${arc(REDLINE, 1, 190)}"/>
    <path class="fill" data-k="fill" pathLength="100" d="${arc(0, REDLINE, 179)}"/>
    <path class="fill over" data-k="over" pathLength="100" d="${arc(REDLINE, 1, 179)}"/>
    ${ticks}
    <g data-k="needle" transform="rotate(${ang(0)} 200 200)"><path class="needle" d="M344 197.6L389 199V201L344 202.4Z"/></g>
    <g class="shift" data-k="shift"><rect x="166" y="104" width="20" height="7"/><rect x="190" y="104" width="20" height="7"/><rect x="214" y="104" width="20" height="7"/></g>
    <g class="speed"><text data-k="d0" x="130" y="214"></text><text data-k="d1" x="200" y="214"></text><text data-k="d2" x="270" y="214">0</text></g>
    <text class="unit" x="200" y="242">km/h</text>
    <text class="gearlabel" x="200" y="272">Gear</text>
    <text class="gear" data-k="gear" x="200" y="318">N</text>
    <rect class="boostrail" x="140" y="342" width="120" height="6"/>
    <rect class="boost" data-k="boost" x="140" y="342" width="120" height="6"/>
    <text class="unit" data-k="boostText" x="200" y="370">Nitro</text>
  </svg>`;
}

/** Outline of a circuit from its corners, for the map cards. Same quarter turn as the race map. */
function outline(corners) {
  const n = corners.length, us = corners.map(c => c[1]), vs = corners.map(c => -c[0]), u0 = Math.min(...us), v0 = Math.min(...vs), p = 45;
  const cut = (c, q) => { const l = Math.hypot(q[0] - c[0], q[1] - c[1]), t = Math.min(.5, c[2] * 1.1 / l); return `${(c[1] + (q[1] - c[1]) * t).toFixed(0)} ${(-(c[0] + (q[0] - c[0]) * t)).toFixed(0)}`; };
  return `<svg viewBox="${u0 - p} ${v0 - p} ${Math.max(...us) - u0 + 2 * p} ${Math.max(...vs) - v0 + 2 * p}" aria-hidden="true"><path d="${corners.map((c, i) => `${i ? 'L' : 'M'}${cut(c, corners[(i + n - 1) % n])}Q${c[1]} ${-c[0]} ${cut(c, corners[(i + 1) % n])}`).join('')}Z"/></svg>`;
}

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
  <div class="load">
    <p class="tip" data-k="tip"></p>
    <p data-k="loadText" role="status">Loading</p><b data-k="loadPct">0%</b>
    <div class="bar"><i data-k="loadBar"></i></div>
  </div>
</section>

<section class="scr menu" data-scr="menu" aria-label="Garage">
  <div class="garage">
  <div class="car plate">
    <fieldset class="tabs"><legend class="sr">Car</legend>${radios('car', CARS.map(c => [c.id, c.name]), 'kestrel')}</fieldset>
    <h1 data-k="carName"></h1>
    <p data-k="carText"></p>
    <dl class="stats">
      <dt>Power</dt><dd><i data-k="bKw"></i></dd><dd data-k="kw"></dd>
      <dt>Weight</dt><dd><i data-k="bKg"></i></dd><dd data-k="kg"></dd>
      <dt>0–100 km/h</dt><dd><i data-k="bSprint"></i></dd><dd data-k="sprint"></dd>
      <dt>Drive</dt><dd class="none"></dd><dd data-k="drive"></dd>
    </dl>
  </div>
  <div class="setup plate">
    <fieldset class="paints"><legend>Paint <output data-k="paintName"></output></legend>${PAINTS.map((p, i) =>
      `<label title="${p.name}" style="--c:${p.hex}"><input type="radio" name="paint" value="${i}" aria-label="${p.name}"${i ? '' : ' checked'}><span></span></label>`).join('')}</fieldset>
    <fieldset class="seg"><legend>Laps</legend>${radios('laps', [[1, '1'], [3, '3'], [5, '5']], 3)}</fieldset>
    <div class="picks"><button data-act="maps"><span>Map</span><b data-k="mapName"></b></button><button data-act="upgrades"><span>Upgrades</span><b data-k="credits"></b></button></div>
    <div class="row"><button class="primary" data-act="start">Race</button><button data-act="online" data-k="onlineBtn">Online</button></div>
  </div>
  </div>
  <div class="corner"><fieldset class="seg"><legend class="sr">Picture quality</legend>${radios('quality', QUALITY, 'auto')}</fieldset><button class="sound" data-act="mute" aria-pressed="false">Sound on</button></div>
</section>

<section class="scr maps" data-scr="maps" aria-label="Maps">
  <header><h2>Pick a map</h2><fieldset class="seg way"><legend class="sr">Direction</legend>${radios('rev', [[0, 'Forwards'], [1, 'Reversed']], 0)}</fieldset><button class="primary" data-act="closeMaps">Done</button></header>
  <fieldset class="cards"><legend class="sr">Map</legend>${[['Race tracks', true], ['City', false]].map(([title, open]) => `<h3>${title}</h3>` + MAPS.filter(m => !!m.city.circuit === open).map(m => `<label><input type="radio" name="map" value="${m.id}"><span>${outline(m.corners)}<b>${m.name}</b><em>${m.mood.name}</em></span></label>`).join('')).join('')}</fieldset>
</section>

<section class="scr upgrades" data-scr="upgrades" aria-label="Upgrades">
  <div class="sheet">
    <h2 data-k="upTitle"></h2>
    <p data-k="upCredits" role="status"></p>
    <ul data-k="parts">${PARTS.map((p, i) => `<li><div><b>${p.name}</b><span>${p.per} a level</span></div><i class="pips" role="img"></i><button data-buy="${i}"></button></li>`).join('')}</ul>
    <p class="hint">Finish races and hold long drifts to earn credits.</p>
    <button data-act="back">Back to garage</button>
  </div>
</section>

<section class="scr online" data-scr="online" aria-label="Online">
  <div class="sheet">
    <h2 data-k="roomTitle">Race online</h2>
    <p data-k="roomNote" role="status"></p>
    <form class="enter" data-k="enter">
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
    <button data-act="back" data-k="enterBack">Back to garage</button>
  </div>
</section>

<section class="scr race" data-scr="race" aria-label="Race instruments">
  <div class="place plate">
    <div><b data-k="pos">1</b><span data-k="field">/ 1</span></div>
    <p data-k="lap">Lap 1 of 1</p>
    <div class="bar"><i data-k="progress"></i></div>
  </div>
  <dl class="times plate">
    <dt>Lap</dt><dd class="now" data-k="lapTime">0:00.00</dd>
    <dt>Last</dt><dd data-k="lastLap">–:––.––</dd>
    <dt>Best</dt><dd data-k="bestLap">–:––.––</dd>
  </dl>
  <div class="map plate" data-k="map">${mapParts()}</div>
  <div class="dial" role="img" aria-label="Speed, revs, gear and nitro">${dialSvg()}</div>
  <div class="tags" data-k="tags" aria-hidden="true"></div>
  <p class="drift" data-k="drift" hidden></p>
  <p class="pop" data-k="pop" role="status" hidden></p>
  <div class="wrong" data-k="wrong" role="alert" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 21V10a5 5 0 0 1 10 0v7m-4-4 4 4 4-4"/></svg>Wrong way</div>
  <div class="count" data-k="count" role="status" aria-live="assertive" hidden><b data-k="countNum"></b><div data-k="lamps"><i></i><i></i><i></i></div></div>
</section>

<section class="scr paused" data-scr="paused" aria-label="Paused">
  <div class="sheet">
    <h2>Paused</h2>
    <p class="net-only">The race goes on without you.</p>
    <button class="primary" data-act="resume">Resume</button>
    <button class="solo-only" data-act="restart">Restart race</button>
    <button data-act="camera">Change camera</button>
    <button class="sound" data-act="mute" aria-pressed="false">Sound on</button>
    <button data-act="menu">Back to garage</button>
    <fieldset class="seg"><legend>Quality</legend>${radios('quality2', QUALITY, 'auto')}</fieldset>
    <dl class="keys"><dt>Drive</dt><dd>Arrow keys or WASD</dd><dt>Drift</dt><dd>While turning, tap the throttle off and on, tap the brake, or press Space</dd><dt>Link drifts</dt><dd>Hold the other way</dd><dt>Nitro</dt><dd>Hold Shift. Drifts and slipstream fill it</dd><dt>Other</dt><dd>C camera, R back on track, Esc pause</dd></dl>
  </div>
</section>

<section class="scr finish" data-scr="finish" aria-label="Results">
  <div class="sheet">
    <h2 data-k="finishTitle">Finished</h2>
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
    root.appendChild(el);
    this.k = {};
    for (const n of el.querySelectorAll('[data-k]')) this.k[n.dataset.k] = n;
    this.cache = {};
    this.sel = { car: 'kestrel', paint: 0, laps: 3, quality: 'auto', map: MAPS[0].id, rev: false };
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
    this.k.enter.addEventListener('submit', e => { e.preventDefault(); this.h.joinRoom?.(this.k.enter.code.value, this.k.enter.nick.value); });
    // Up and down walk the buttons on the overlay screens; radios already take arrows natively.
    el.addEventListener('keydown', e => {
      const dir = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!dir || e.target.tagName !== 'BUTTON') return;
      const list = [...e.target.closest('.scr').querySelectorAll('button')];
      list[(list.indexOf(e.target) + dir + list.length) % list.length].focus();
      e.preventDefault();
    });
    if (matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0 && matchMedia('(hover: none)').matches) this.#buildTouch();
    this.pick({});
    this.screen('loading');
  }

  #set(key, value, apply) {
    if (this.cache[key] === value) return;
    this.cache[key] = value;
    apply(value);
  }
  #text(key, value) { this.#set(key, value, v => { this.k[key].textContent = v; }); }

  #change(input) {
    const { name, value } = input;
    if (name === 'car') this.sel.car = value;
    else if (name === 'paint') this.sel.paint = +value;
    else if (name === 'laps') { this.sel.laps = +value; this.h.picked?.(); return; }
    else if (name === 'map' || name === 'rev') { if (name === 'map') this.sel.map = value; else this.sel.rev = value === '1'; this.#showMap(); this.h.picked?.(); return; }
    else if (name === 'quality' || name === 'quality2') {
      this.sel.quality = value;
      for (const r of this.el.querySelectorAll(`input[value="${value}"][name^="quality"]`)) r.checked = true;
      this.h.quality?.(value);
      return;
    } else return;
    this.#showCar();
    this.onCar?.(this.sel.car, this.sel.paint); this.h.picked?.();
  }

  /** Sets the menu from a saved choice; unknown values are ignored. */
  pick(v) {
    const tick = (name, value) => { const r = [...this.el.querySelectorAll(`input[name="${name}"]`)].find(i => i.value === String(value)); if (r) r.checked = true; return !!r; };
    if (tick('car', v.car)) this.sel.car = v.car; if (tick('paint', v.paint)) this.sel.paint = +v.paint; if (tick('laps', v.laps)) this.sel.laps = +v.laps; if (tick('map', v.map)) this.sel.map = v.map; tick('map', this.sel.map); if (typeof v.rev === 'boolean') { this.sel.rev = v.rev; tick('rev', +v.rev); }
    this.#showCar(); this.#showMap();
  }
  #showMap() { const m = mapById(this.sel.map); this.k.mapName.textContent = m.name + (this.sel.rev ? ', reversed' : ''); }

  #showCar() {
    const c = CARS.find(x => x.id === this.sel.car), k = this.k;
    k.carName.textContent = c.name;
    k.carText.textContent = c.text;
    const base = SPECS[c.id], s = tune(base, this.garage.levels(c.id)), kw = s.power / 1000, sprint = c.sprint * (s.mass / base.mass) / Math.sqrt(s.power / base.power) / Math.sqrt(s.mu / base.mu);
    k.kw.textContent = `${Math.round(kw)} kW`;
    k.kg.textContent = `${Math.round(s.mass)} kg`;
    k.sprint.textContent = `${sprint.toFixed(1)} s`;
    k.drive.textContent = s.drive;
    k.bKw.style.transform = `scaleX(${kw / 900})`;
    k.bKg.style.transform = `scaleX(${s.mass / 2000})`;
    k.bSprint.style.transform = `scaleX(${sprint / 2.6})`;
    this.parts();
    k.paintName.textContent = PAINTS[this.sel.paint].name;
  }

  /** Credits and part levels, wherever they are shown. */
  parts() {
    const { credits, levels } = this.garage, own = levels(this.sel.car), name = CARS.find(c => c.id === this.sel.car).name, money = `${credits.toLocaleString('en')} credits`;
    this.k.credits.textContent = money; this.k.upCredits.textContent = money; this.k.upTitle.textContent = `Tune ${name}`;
    [...this.k.parts.children].forEach((li, i) => {
      const l = own[i], [, pips, b] = li.children, cost = PRICE[l]; pips.setAttribute('aria-label', `Level ${l} of ${LEVELS}`); pips.replaceChildren(...Array.from({ length: LEVELS }, (_, n) => Object.assign(document.createElement('i'), { className: n < l ? 'on' : '' })));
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

  screen(name) {
    if (this.current === name) return;
    this.current = name;
    for (const s of this.el.querySelectorAll('.scr')) {
      // Pausing keeps the instruments on screen behind the sheet, inert.
      const on = s.dataset.scr === name || (name === 'paused' && s.dataset.scr === 'race');
      s.classList.toggle('on', on);
      s.inert = s.dataset.scr !== name;
    }
    this.release?.();
    document.activeElement?.blur?.();
    const focus = { menu: 'input[name=car]:checked', paused: '[data-act=resume]', finish: '[data-act=restart]', maps: 'input[name=map]:checked', upgrades: '[data-act=back]', online: this.k.lobby.hidden ? 'input[name=nick]' : '[data-act=startRoom]' }[name];
    if (focus) this.el.querySelector(`.${name} ${focus}`).focus({ preventScroll: true });
    if (name !== 'race' && name !== 'paused') { clearTimeout(this.countTimer); this.k.count.hidden = true; this.k.wrong.hidden = true; this.cache.wrong = false; }
  }

  loading(progress01, text) {
    const p = Math.min(1, Math.max(0, progress01 || 0));
    this.#set('load', Math.round(p * 100), v => { this.k.loadPct.textContent = `${v}%`; this.k.loadBar.style.transform = `scaleX(${v / 100})`; });
    if (text) this.#text('loadText', text); if (p < .05) this.#text('tip', TIPS[Math.floor(Math.random() * TIPS.length)]);
  }

  /** Redraws the race map after the circuit changed. */
  drawMap() { this.k.map.innerHTML = mapParts(); this.k.dots = this.k.map.querySelector('[data-k=dots]'); this.dots = []; }

  /** room: null, or { code, hosting, players, me, race, busy }. note explains what is happening or went wrong. */
  room(room, note = '') {
    const k = this.k; k.enter.hidden = k.enterBack.hidden = !!room; k.lobby.hidden = !room; k.roomNote.textContent = note; k.onlineBtn.textContent = room ? `Room ${room.code}` : 'Online'; k.roomTitle.textContent = room ? 'Your room' : 'Race online';
    if (!room) return; const m = mapById(room.race.map);
    k.code.textContent = room.code; k.people.replaceChildren(...room.players.map(p => { const li = document.createElement('li'), b = document.createElement('b'), s = document.createElement('span'); b.textContent = p.name + (p.id === room.me ? ' (you)' : ''); s.textContent = CARS.find(c => c.id === p.car).name; li.append(b, s); return li; }));
    k.startRoom.disabled = !room.hosting || room.busy; k.startRoom.textContent = room.busy ? 'Race in progress' : room.hosting ? 'Start race' : 'Waiting for the host to start';
    if (!note) k.roomNote.textContent = `${m.name}${room.race.rev ? ', reversed' : ''}. ${room.race.laps} ${room.race.laps === 1 ? 'lap' : 'laps'}. Empty seats get computer drivers.`;
  }

  /** A short call-out in the middle of the screen. */
  pop(text) { const p = this.k.pop; p.textContent = text; p.hidden = false; p.style.animation = 'none'; void p.offsetWidth; p.style.animation = ''; clearTimeout(this.popTimer); this.popTimer = setTimeout(() => { p.hidden = true; }, 1300); }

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
    [...lamps.children].forEach((l, i) => l.classList.toggle('lit', n <= 0 || i < 4 - n));
    countNum.style.animation = 'none';
    void countNum.offsetWidth; // restart the entry animation; a few times per race, not per frame
    countNum.style.animation = '';
    if (n <= 0) this.countTimer = setTimeout(() => { count.hidden = true; }, 900);
  }

  update(d) {
    const k = this.k;
    const kmh = String(Math.min(999, Math.round(Math.abs(d.kmh) || 0)));
    this.#set('kmh', kmh, v => { const p = v.padStart(3, ' '); k.d0.textContent = p[0].trim(); k.d1.textContent = p[1].trim(); k.d2.textContent = p[2]; });
    this.#text('gear', d.gear < 0 ? 'R' : d.gear === 0 ? 'N' : d.gear);
    const rpm = Math.round(Math.min(1, Math.max(0, d.rpm01 || 0)) * 250) / 250;
    this.#set('rpm', rpm, v => {
      k.needle.setAttribute('transform', `rotate(${ang(v)} 200 200)`);
      k.fill.style.strokeDashoffset = 100 - Math.min(1, v / REDLINE) * 100;
      k.over.style.strokeDashoffset = 100 - Math.max(0, (v - REDLINE) / (1 - REDLINE)) * 100;
    });
    // Shift lamps light in steps and stay solid: no strobing.
    this.#set('shiftN', rpm > .93 ? 3 : rpm > .89 ? 2 : rpm > .84 ? 1 : 0, v => k.shift.setAttribute('class', `shift n${v}`));
    this.#set('boost', Math.round(Math.min(1, Math.max(0, d.boost || 0)) * 120), v => { k.boost.style.transform = `scaleX(${v / 120})`; });
    this.#set('boostMode', d.boostMode, v => { k.boost.setAttribute('class', `boost ${v}`); k.boostText.textContent = v === 'wake' ? 'Slipstream' : 'Nitro'; });
    this.#set('driftPts', d.drift || 0, v => { k.drift.hidden = !v; k.drift.textContent = v ? `Drift ${v.toLocaleString('en')}` : ''; });
    this.#text('pos', d.position);
    this.#text('field', `/ ${d.field}`);
    this.#set('lapN', `${Math.min(d.lap, d.laps)}/${d.laps}`, () => { k.lap.textContent = `Lap ${Math.max(1, Math.min(d.lap, d.laps))} of ${d.laps}`; });
    this.#set('prog', Math.round((d.lapS01 || 0) * 200), v => { k.progress.style.transform = `scaleX(${v / 200})`; });
    this.#text('lapTime', d.lapTime > 0 ? fmt(d.lapTime) : '0:00.00');
    this.#text('lastLap', fmt(d.lastLap));
    this.#text('bestLap', fmt(d.bestLap));
    this.#set('wrong', !!d.wrongWay, v => { k.wrong.hidden = !v; });

    const dots = d.dots || [];
    while (this.dots.length < dots.length) {
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      k.dots.appendChild(c);
      this.dots.push({ c });
    }
    for (let i = 0; i < this.dots.length; i++) {
      const o = this.dots[i], p = dots[i];
      const state = !p ? 'off' : p.me ? 'me' : 'it';
      if (o.state !== state) {
        o.state = state;
        o.c.setAttribute('class', state);
        o.c.setAttribute('r', state === 'me' ? 22 : 15);
        if (state === 'me') k.dots.appendChild(o.c); // draw the player on top
      }
      if (!p) continue;
      const u = Math.round(p.z), v = Math.round(-p.x);
      if (o.u !== u || o.v !== v) { o.u = u; o.v = v; o.c.setAttribute('transform', `translate(${u} ${v})`); }
    }
  }

  finish({ results, bestLap, earned = 0, online = false }) {
    this.k.earned.textContent = earned ? `+${earned.toLocaleString('en')} credits` : ''; this.k.again.textContent = online ? 'Back to room' : 'Race again';
    const mine = results.findIndex(r => r.me);
    this.k.finishTitle.textContent = mine === 0 ? 'You won' : mine > 0 ? `You finished ${ordinal(mine + 1)}` : 'Finished';
    this.k.finishBest.textContent = bestLap > 0 ? `Best lap ${fmt(bestLap)}` : '';
    this.k.results.replaceChildren(...results.map((r, i) => {
      const tr = document.createElement('tr');
      if (r.me) tr.className = 'me';
      for (const t of [i + 1, r.name, typeof r.time === 'string' ? r.time : r.time > 0 ? fmt(r.time) : 'Running']) tr.insertCell().textContent = t;
      return tr;
    }));
    this.screen('finish');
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
