// The Wall: one canvas of voxel blocks that slams shut and falls open. It runs only while it moves.
export const COVER = 420, OPEN = 520;
export const FLIP = 250;
const SWEEP = 700, PARTY = 1800, FADE = 150, BURST = 600, SWIPE = 350, clamp = v => v < 0 ? 0 : v > 1 ? 1 : v;
const back = p => p <= 0 ? 0 : p >= 1 ? 1 : 1 + 2.4 * (p - 1) ** 3 + 1.4 * (p - 1) ** 2;   // small overshoot
const rgb = (hex, k) => `rgb(${[1, 3, 5].map(i => Math.min(255, parseInt(hex.slice(i, i + 2), 16) * k) | 0)})`;

export class Wall {
  /** env is what the browser gives; tests pass their own. */
  constructor(canvas, env = {}) {
    this.c = canvas; this.g = canvas.getContext('2d');
    this.env = { now: () => performance.now(), frame: f => requestAnimationFrame(f), later: (f, ms) => setTimeout(f, ms), stop: id => clearTimeout(id), size: () => [innerWidth, innerHeight, Math.min(2, devicePixelRatio || 1)], calm: false, ...env };
    this.state = 'open'; this.kind = 'back'; this.flat = false; this.paint = '#e01020'; this.trim = '#fff4e8'; this.job = null; this.bits = null;
    this.resize(); canvas.hidden = true;
  }
  resize() {
    const [w, h, r] = this.env.size(), S = this.S = Math.ceil(Math.max(36, w / 24) * r);
    this.c.width = Math.ceil(w * r); this.c.height = Math.ceil(h * r);
    const cols = this.cols = Math.ceil(this.c.width / S), rows = this.rows = Math.ceil(this.c.height / S);
    this.cells = Array.from({ length: cols * rows }, (_, i) => { const x = i % cols, y = i / cols | 0; return { x, y, s: 0, front: (x / cols + y / rows) / 2, late: Math.random() * 40, tone: .94 + Math.random() * .12 }; });
    if (this.state === 'closed') this.#solid();
  }
  #band(o) { return this.kind === 'race' && Math.abs(o.y + .5 - this.rows / 2) <= 1; }   // the kerb through the middle
  #colour(o) {
    if (this.kind === 'sweep') return this.paint;
    if (this.kind === 'finish') return (o.x + o.y) % 2 ? '#f6f4ff' : '#120c24';
    if (this.#band(o) && !(o.night ?? this.flat)) return (o.x + o.y) % 4 < 2 ? this.paint : this.trim;
    return '#120c24';
  }
  #block(o, s, drop = 0, tall = 1) {
    const g = this.g, S = this.S, w = S * s, x = Math.round(o.x * S + (S - w) / 2), y = Math.round(o.y * S + (S - w * tall) / 2 + drop * S), n = Math.ceil(w), h = Math.ceil(w * tall), e = Math.max(2, S >> 4), c = this.#colour(o);
    if (n < 1) return;
    g.fillStyle = rgb(c, o.tone); g.fillRect(x, y, n, h);
    g.fillStyle = 'rgba(255,255,255,.11)'; g.fillRect(x, y, n, e);
    g.fillStyle = 'rgba(0,0,0,.34)'; g.fillRect(x, y + h - e, n, e); g.fillRect(x + n - e, y + e, e, Math.max(0, h - 2 * e));
  }
  /** Redraws one cell, only if it changed. */
  #put(o, s, drop) {
    if (o.s === s) return;
    o.s = s; this.g.clearRect(o.x * this.S, o.y * this.S, this.S, this.S); this.#block(o, s, drop);
  }
  #solid() { this.g.clearRect(0, 0, this.c.width, this.c.height); for (const o of this.cells) { o.s = 1; this.#block(o, 1); } }
  #clear() { this.g.clearRect(0, 0, this.c.width, this.c.height); for (const o of this.cells) o.s = 0; this.c.hidden = true; this.anim?.cancel(); }

  /** Runs draw(ms) each frame and ends by the clock, so a hidden page or stalled frames cannot leave it stuck. */
  #run(ms, draw, end) {
    this.#end();
    return new Promise(done => {
      const t0 = this.env.now(), job = this.job = { done, end };
      job.timer = this.env.later(() => { if (this.job === job) this.#end(true); }, ms);
      const step = () => {
        if (this.job !== job) return;
        const t = this.env.now() - t0;
        if (t >= ms) return this.#end(true);
        draw?.(t); this.env.frame(step);
      };
      if (draw) this.env.frame(step);
    });
  }
  /** Finishes the move in hand: to its end state if it ran out, otherwise left as it is for the next to take over. */
  #end(reached) {
    const job = this.job; if (!job) return;
    this.job = null; this.env.stop(job.timer); if (reached) job.end(); job.done();
  }
  #begin(kind, colours) { this.kind = kind; Object.assign(this, colours); this.flat = false; for (const o of this.cells) o.night = undefined; this.c.hidden = false; }
  /** Turns the kerb blocks over one after another, to night or back. */
  #turn(night) {
    return t => { for (const o of this.cells) if (this.#band(o)) { const p = clamp((t - o.x / this.cols * (FLIP - 100)) / 100); o.night = p < .5 ? !night : night; this.g.fillStyle = '#06030f'; this.g.fillRect(o.x * this.S, o.y * this.S, this.S, this.S); this.#block(o, 1, 0, Math.abs(1 - 2 * p)); } };   // over a backing, so the view never shows through
  }
  #turned(flat) { this.flat = flat; for (const o of this.cells) o.night = undefined; this.#solid(); }
  /** The loading map wants a plain wall behind it. */
  plain() {
    if (this.state !== 'closed' || this.kind !== 'race' || this.flat) return;
    if (this.env.calm) return this.#turned(true);
    this.#run(FLIP, this.#turn(true), () => this.#turned(true));
  }

  /** Closed at once, for the first screen. */
  shut(kind = 'back', colours) { if (this.state === 'closed' || this.state === 'covering') return; this.#end(); this.#begin(kind, colours); this.state = 'closed'; this.anim?.cancel(); this.#solid(); }
  cover(kind = 'back', colours) {
    if (this.state === 'closed') return Promise.resolve();
    this.calmDown();
    this.#begin(kind, colours); this.state = 'covering';
    const end = () => { this.state = 'closed'; this.anim?.cancel(); this.#solid(); };
    if (this.env.calm) { this.#solid(); this.#fade(0, 1); return this.#run(FADE, null, end); }
    for (const o of this.cells) { o.base = o.s; o.s = -1; }
    return this.#run(COVER, t => { for (const o of this.cells) this.#put(o, Math.max(o.base, back((t - o.front * (COVER - 180) - o.late) / 140))); }, end);
  }
  open() {
    if (this.state === 'open') return Promise.resolve();
    this.state = 'opening';
    if (this.flat) {   // the kerb comes back first
      if (this.env.calm) this.#turned(false);
      else return this.#run(FLIP, this.#turn(false), () => this.#turned(false)).then(() => this.state === 'opening' && !this.flat ? this.open() : undefined);
    }
    const end = () => { this.state = 'open'; this.#clear(); };
    if (this.env.calm) { this.#fade(1, 0); return this.#run(FADE, null, end); }
    for (const o of this.cells) o.base = o.s;
    return this.#run(OPEN, t => { for (const o of this.cells) { const p = clamp((t - o.front * (OPEN - 220) - o.late) / 180), s = Math.min(o.base, 1 - p * p); this.#put(o, s, (1 - s) / 2); } }, end);
  }
  #fade(from, to) { this.anim = this.c.animate?.([{ opacity: from }, { opacity: to }], { duration: FADE, fill: 'forwards' }); }   // not a CSS transition: reduced motion turns those off

  /** Extras over an open view. Nothing waits for them, and a new one starts from a clean canvas. */
  #extra(kind, colours, ms, draw) {
    if (this.state !== 'open' || this.env.calm) return;
    this.calmDown(); this.#begin(kind, colours); this.#run(ms, draw, () => this.#clear());
  }
  #bits(n, colours, place) { return Array.from({ length: n }, () => ({ w: this.S * (.14 + Math.random() * .22), c: colours[Math.random() * colours.length | 0], vx: 0, g: 0, ...place() })); }
  #fly(bits, s) {
    for (const b of bits) { const x = b.x + b.vx * s, y = b.y + b.vy * s + b.g * s * s / 2; this.g.fillStyle = b.c; this.g.fillRect(x, y, b.w, b.w); this.g.fillStyle = 'rgba(0,0,0,.3)'; this.g.fillRect(x, y + b.w, b.w, b.w / 4); }
  }
  /** A chequered band crosses the view; with colours for confetti it rains blocks too. */
  finish(confetti) {
    const { width: W, height: H } = this.c, reach = this.cols + this.rows * .35 + 7;
    const bits = confetti && this.#bits(90, confetti, () => ({ x: Math.random() * W, y: -Math.random() * H * .7, vy: H * (.45 + Math.random() * .5) }));
    this.#extra('finish', null, bits ? PARTY : SWEEP, t => {
      const head = t / SWEEP * reach - 1;
      if (bits) { this.g.clearRect(0, 0, W, H); for (const o of this.cells) o.s = 0; }
      for (const o of this.cells) { const k = o.x + o.y * .35; this.#put(o, clamp(Math.min(head - k, k - head + 6))); }
      if (bits) this.#fly(bits, t / 1000);
    });
  }
  /** Blocks thrown out from a point, given as shares of the view. */
  burst(x, y, colours) {
    const { width: W, height: H } = this.c, bits = this.#bits(60, colours, () => { const a = Math.random() * 7, v = H * (.25 + Math.random() * .75); return { x: x * W, y: y * H, vx: Math.cos(a) * v * 1.3, vy: Math.sin(a) * v - H * .45, g: H * 3 }; });
    this.#extra('back', null, BURST, t => { this.g.clearRect(0, 0, W, H); this.#fly(bits, t / 1000); });
  }
  /** One row of blocks in a new paint crosses the lower third. */
  swipe(paint) {
    this.#extra('sweep', { paint }, SWIPE, t => { const row = Math.floor(this.rows * .78), head = t / SWIPE * (this.cols + 7); for (const o of this.cells) if (o.y === row) this.#put(o, clamp(Math.min(head - o.x, o.x - head + 7))); });
  }
  /** Drops any extra still in the air. */
  calmDown() { if (this.state === 'open' && this.job) { this.#end(); this.#clear(); } }
}
