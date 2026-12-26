// The Wall: one canvas of voxel blocks that slams shut and falls open. It runs only while it moves.
export const COVER = 420, OPEN = 520;
const SWEEP = 700, PARTY = 1800, FADE = 150, clamp = v => v < 0 ? 0 : v > 1 ? 1 : v;
const back = p => p <= 0 ? 0 : p >= 1 ? 1 : 1 + 2.4 * (p - 1) ** 3 + 1.4 * (p - 1) ** 2;   // small overshoot
const rgb = (hex, k) => `rgb(${[1, 3, 5].map(i => Math.min(255, parseInt(hex.slice(i, i + 2), 16) * k) | 0)})`;

export class Wall {
  /** env is what the browser gives; tests pass their own. */
  constructor(canvas, env = {}) {
    this.c = canvas; this.g = canvas.getContext('2d');
    this.env = { now: () => performance.now(), frame: f => requestAnimationFrame(f), later: (f, ms) => setTimeout(f, ms), stop: id => clearTimeout(id), size: () => [innerWidth, innerHeight, Math.min(2, devicePixelRatio || 1)], calm: false, ...env };
    this.state = 'open'; this.kind = 'back'; this.paint = '#e01020'; this.trim = '#fff4e8'; this.job = null; this.bits = null;
    this.resize(); canvas.hidden = true;
  }
  resize() {
    const [w, h, r] = this.env.size(), S = this.S = Math.ceil(Math.max(36, w / 24) * r);
    this.c.width = Math.ceil(w * r); this.c.height = Math.ceil(h * r);
    const cols = this.cols = Math.ceil(this.c.width / S), rows = this.rows = Math.ceil(this.c.height / S);
    this.cells = Array.from({ length: cols * rows }, (_, i) => { const x = i % cols, y = i / cols | 0; return { x, y, s: 0, front: (x / cols + y / rows) / 2, late: Math.random() * 40, tone: .94 + Math.random() * .12 }; });
    if (this.state === 'closed') this.#solid();
  }
  #colour(o) {
    if (this.kind === 'finish') return (o.x + o.y) % 2 ? '#f6f4ff' : '#120c24';
    if (this.kind === 'race' && Math.abs(o.y + .5 - this.rows / 2) <= 1) return (o.x + o.y) % 4 < 2 ? this.paint : this.trim;   // kerb band
    return '#120c24';
  }
  #block(o, s, drop = 0) {
    const g = this.g, S = this.S, w = S * s, x = Math.round(o.x * S + (S - w) / 2), y = Math.round(o.y * S + (S - w) / 2 + drop * S), n = Math.ceil(w), e = Math.max(2, S >> 4), c = this.#colour(o);
    if (n < 1) return;
    g.fillStyle = rgb(c, o.tone); g.fillRect(x, y, n, n);
    g.fillStyle = 'rgba(255,255,255,.11)'; g.fillRect(x, y, n, e);
    g.fillStyle = 'rgba(0,0,0,.34)'; g.fillRect(x, y + n - e, n, e); g.fillRect(x + n - e, y + e, e, n - 2 * e);
  }
  /** Redraws one cell, only if it changed. */
  #put(o, s, drop) {
    if (o.s === s) return;
    o.s = s; this.g.clearRect(o.x * this.S, o.y * this.S, this.S, this.S); this.#block(o, s, drop);
  }
  #solid() { this.g.clearRect(0, 0, this.c.width, this.c.height); for (const o of this.cells) { o.s = 1; this.#block(o, 1); } }
  #clear() { this.g.clearRect(0, 0, this.c.width, this.c.height); for (const o of this.cells) o.s = 0; this.c.hidden = true; this.c.style.opacity = ''; }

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
  #begin(kind, colours) { this.kind = kind; Object.assign(this, colours); this.c.hidden = false; }

  /** Closed at once, for the first screen. */
  shut(kind = 'back', colours) { if (this.state === 'closed' || this.state === 'covering') return; this.#end(); this.#begin(kind, colours); this.state = 'closed'; this.c.style.opacity = ''; this.#solid(); }
  cover(kind = 'back', colours) {
    if (this.state === 'closed') return Promise.resolve();
    this.#begin(kind, colours); this.state = 'covering';
    const end = () => { this.state = 'closed'; this.c.style.transition = ''; this.#solid(); };
    if (this.env.calm) { this.#solid(); this.#fade(0, 1); return this.#run(FADE, null, end); }
    for (const o of this.cells) { o.base = o.s; o.s = -1; }
    return this.#run(COVER, t => { for (const o of this.cells) this.#put(o, Math.max(o.base, back((t - o.front * (COVER - 180) - o.late) / 140))); }, end);
  }
  open() {
    if (this.state === 'open') return Promise.resolve();
    this.state = 'opening';
    const end = () => { this.state = 'open'; this.#clear(); };
    if (this.env.calm) { this.#fade(1, 0); return this.#run(FADE, null, end); }
    for (const o of this.cells) o.base = o.s;
    return this.#run(OPEN, t => { for (const o of this.cells) { const p = clamp((t - o.front * (OPEN - 220) - o.late) / 180), s = Math.min(o.base, 1 - p * p); this.#put(o, s, (1 - s) / 2); } }, end);
  }
  #fade(from, to) { const s = this.c.style; s.transition = 'none'; s.opacity = from; void this.c.offsetWidth; s.transition = `opacity ${FADE}ms linear`; s.opacity = to; }

  /** A chequered band crosses the view; with colours for confetti it rains blocks too. Nothing waits for it. */
  finish(confetti) {
    if (this.state !== 'open' || this.env.calm) return;
    this.#begin('finish'); const { width: W, height: H } = this.c, S = this.S;
    const bits = confetti && Array.from({ length: 90 }, () => ({ x: Math.random() * W, y: -Math.random() * H * .7, v: H * (.45 + Math.random() * .5), w: S * (.14 + Math.random() * .22), c: confetti[Math.random() * confetti.length | 0] }));
    const reach = this.cols + this.rows * .35 + 7;
    this.#run(bits ? PARTY : SWEEP, t => {
      const head = t / SWEEP * reach - 1;
      if (bits) { this.g.clearRect(0, 0, W, H); for (const o of this.cells) o.s = 0; }
      for (const o of this.cells) { const k = o.x + o.y * .35; this.#put(o, clamp(Math.min(head - k, k - head + 6))); }
      if (bits) for (const b of bits) { const y = b.y + b.v * t / 1000; this.g.fillStyle = b.c; this.g.fillRect(b.x, y, b.w, b.w); this.g.fillStyle = 'rgba(0,0,0,.3)'; this.g.fillRect(b.x, y + b.w, b.w, b.w / 4); }
    }, () => this.#clear());
  }
  /** Drops any sweep or confetti still in the air. */
  calmDown() { if (this.state === 'open' && this.job) { this.#end(); this.#clear(); } }
}
