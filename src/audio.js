// All sound is synthesised with WebAudio. Engine = looped buffers of firing pulses per rev band, on and off load,
// crossfaded and pitch-shifted by rpm, then driven through a waveshaper and exhaust resonances.

const IDLE = 1000, SPAN = 7800;                     // rpm = IDLE + rpm01 * SPAN
const BANDS = [1700, 2900, 4800, 7600];             // rpm each loop is synthesised at
const num = (v, lo = 0, hi = 1, d = 0) => Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const rnd = () => Math.random() * 2 - 1;
const mtof = m => 440 * 2 ** ((m - 69) / 12);

// Eight firings per 720 degrees, uneven in strength and timing so half orders give it a voice.
const AMP = [1.12, .86, 1.0, .74, 1.08, .92, .8, .98];
const LAG = [0, .06, -.03, .09, .01, -.05, .07, -.02];

function engineLoop(ctx, rpm, load) {
  const sr = ctx.sampleRate, cycles = Math.max(8, Math.round(1.3 * rpm / 120));
  const len = Math.round(cycles * 120 / rpm * sr), buf = ctx.createBuffer(1, len, sr), out = buf.getChannelData(0);
  const step = len / (cycles * 8);                    // samples per firing, so the loop closes exactly
  const tail = Math.min(sr * .03, step * 3.5) | 0;
  for (let f = 0; f < cycles * 8; f++) {
    const c = f % 8, start = Math.round((f + LAG[c] + rnd() * (load ? .015 : .06)) * step);
    let amp = AMP[c] * (1 + rnd() * (load ? .07 : .28)), noise = load ? .55 : .3;
    if (!load && Math.random() < .025) { amp *= 2.2; noise = 1.6; } // overrun pop
    const f1 = (load ? 190 : 150) * (1 + rnd() * .04) + rpm * .012, f2 = f1 * 2.7;
    const d1 = sr * (load ? .0042 : .0032), d2 = d1 * .45, dn = sr * (load ? .0016 : .0009), rise = sr * .00025;
    let lp = 0;
    for (let i = 0; i < tail; i++) {
      lp += (rnd() - lp) * (load ? .55 : .22);
      const env = Math.min(1, i / rise) * (1 - i / tail);
      const s = Math.sin(6.2832 * f1 * i / sr) * Math.exp(-i / d1) + .5 * Math.sin(6.2832 * f2 * i / sr) * Math.exp(-i / d2) + noise * lp * Math.exp(-i / dn);
      out[(start + i + len) % len] += amp * env * s;  // wrapped, so there is no seam
    }
  }
  let mean = 0, sq = 0;
  for (let i = 0; i < len; i++) mean += out[i];
  mean /= len;
  for (let i = 0; i < len; i++) { out[i] -= mean; sq += out[i] * out[i]; }
  const g = (load ? .24 : .16) / Math.sqrt(sq / len);
  for (let i = 0; i < len; i++) out[i] *= g;
  return buf;
}

function makeBuffer(ctx, seconds, fill, channels = 1) {
  const b = ctx.createBuffer(channels, ctx.sampleRate * seconds | 0, ctx.sampleRate);
  for (let c = 0; c < channels; c++) fill(b.getChannelData(c), ctx.sampleRate);
  return b;
}
const curve = fn => Float32Array.from({ length: 2049 }, (_, i) => fn(i / 1024 - 1));

export class Audio {
  // ctx is only passed by tests (OfflineAudioContext); in the game it is made on the first gesture.
  constructor(ctx = null) {
    this.ctx = null;
    this.given = ctx;
    this.muted = false;
    this.last = { throttle: 0, t: 0 };
    this.duck = 0;
  }

  unlock() {
    if (!this.ctx) {
      const C = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!this.given && !C) return;
      this.ctx = this.given || new C({ latencyHint: 'interactive' });
      this.#build();
    }
    if (!this.given && this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  #node(type, props = {}, to) {
    const n = this.ctx[`create${type}`]();
    for (const [k, v] of Object.entries(props)) {
      if (n[k] instanceof AudioParam) n[k].value = v; else n[k] = v;
    }
    if (to) n.connect(to);
    return n;
  }
  #gain(v, to) { return this.#node('Gain', { gain: v }, to); }
  #filter(type, frequency, Q, to, gain = 0) { return this.#node('BiquadFilter', { type, frequency, Q, gain }, to); }
  #loop(buffer, to, offset = 0) {
    const s = this.#node('BufferSource', { buffer, loop: true }, to);
    s.start(0, offset % buffer.duration);
    return s;
  }
  #set(param, v, tc = .04) { if (Math.abs(v - (param.last ?? 1e9)) < 1e-4 + Math.abs(v) * .003) return; param.last = v; param.setTargetAtTime(v, this.ctx.currentTime, tc); }

  #build() {
    const ctx = this.ctx;
    // master: glue compressor, then a soft clipper that cannot exceed 0.95
    this.out = this.#gain(this.muted ? 0 : 1, ctx.destination);
    const clip = this.#node('WaveShaper', { curve: curve(x => .95 * Math.tanh(1.6 * x) / Math.tanh(1.6)), oversample: 'none' }, this.out);
    const comp = this.#node('DynamicsCompressor', { threshold: -12, knee: 8, ratio: 6, attack: .004, release: .18 }, clip);
    const mix = this.mix = this.#gain(.22, comp);

    // tunnel: one short generated room, everything mechanical can be sent to it
    const ir = makeBuffer(ctx, 1.1, (d, sr) => { for (let i = 0; i < d.length; i++) d[i] = rnd() * Math.exp(-i / (sr * .22)); }, 2);
    this.wet = this.#gain(0, mix);
    const verb = this.#node('Convolver', { buffer: ir }, this.wet);

    this.noise = makeBuffer(ctx, 3, d => { for (let i = 0; i < d.length; i++) d[i] = rnd(); });
    const drops = makeBuffer(ctx, 3.7, (d, sr) => {
      for (let n = 0; n < 900; n++) {
        const at = Math.random() * d.length | 0, a = Math.random() ** 3, tau = sr * (.0004 + Math.random() * .0016);
        for (let i = 0; i < tau * 5; i++) d[(at + i) % d.length] += a * rnd() * Math.exp(-i / tau);
      }
    });
    const bed = (type, f, Q, to = mix, buffer = this.noise, offset = Math.random() * 3) => {
      const gain = this.#gain(0, to), filter = this.#filter(type, f, Q, gain);
      this.#loop(buffer, filter, offset);
      return { gain: gain.gain, f: filter.frequency };
    };

    // engine
    const eng = this.engine = this.#gain(.75, mix);
    eng.connect(verb);
    const tone = this.tone = this.#filter('lowpass', 1800, .6, eng);
    const top = this.#filter('peaking', 2100, 1.4, tone, 3);
    const mid = this.#filter('peaking', 520, 2.2, top, 5);
    const low = this.#filter('peaking', 135, 1.1, mid, 5);
    const dc = this.#filter('highpass', 45, .7, low);
    const shaper = this.#node('WaveShaper', { curve: curve(x => Math.tanh(1.7 * x + .25 * x * x)), oversample: '2x' }, dc);
    const drive = this.drive = this.#gain(.9, shaper);
    // exhaust pipe: a damped feedback delay
    const pipe = this.#node('Delay', { delayTime: .0071 });
    const damp = this.#filter('lowpass', 1600, .5, null);
    const fb = this.#gain(.34);
    drive.connect(pipe); pipe.connect(damp); damp.connect(fb); fb.connect(pipe); damp.connect(dc);

    this.on = BANDS.map(rpm => engineLoop(ctx, rpm, true));
    this.bands = BANDS.map((rpm, i) => [this.on[i], engineLoop(ctx, rpm, false)].map(buffer => {
      const gain = this.#gain(0, drive), src = this.#loop(buffer, gain, Math.random());
      return { gain: gain.gain, rate: src.playbackRate };
    }));
    this.intake = bed('bandpass', 700, 1.6, eng);

    // hybrid motor whine
    this.whineGain = this.#gain(0, mix);
    this.whine = [['sine', 1], ['triangle', 2.51]].map(([type, ratio]) => {
      const o = this.#node('Oscillator', { type, frequency: 300 * ratio }, this.#gain(ratio > 1 ? .35 : 1, this.whineGain));
      o.start();
      return { f: o.frequency, ratio };
    });

    // tyres, air, weather, city
    this.squeal = [bed('bandpass', 920, 11), bed('bandpass', 1380, 14)];
    this.scrub = bed('bandpass', 2400, .8);
    this.roll = bed('lowpass', 220, .7);
    this.wind = bed('bandpass', 500, .5);
    this.rain = bed('highpass', 3200, .4);
    this.patter = bed('highpass', 900, .5, mix, drops, 0);
    this.spray = bed('bandpass', 2700, .6);
    this.city = bed('lowpass', 170, .9);
    const hum = this.#gain(.006, mix);
    for (const f of [99.6, 100.3]) this.#node('Oscillator', { type: 'sine', frequency: f }, hum).start();

    // rivals: four voices on the shared on-load loop
    this.voices = Array.from({ length: 4 }, (_, i) => {
      const pan = this.#node('StereoPanner', {}, mix), gain = this.#gain(0, pan), lp = this.#filter('lowpass', 1500, .7, gain);
      const src = this.#loop(this.on[2], this.#node('WaveShaper', { curve: curve(x => Math.tanh(2 * x)) }, lp), i * .31);
      const whoosh = this.#gain(0, pan), band = this.#filter('bandpass', 800, .8, whoosh);
      this.#loop(this.noise, band, i * .7);
      return { pan: pan.pan, gain: gain.gain, lp: lp.frequency, rate: src.playbackRate, whoosh: whoosh.gain, band: band.frequency };
    });

    // music bus
    this.music = this.#gain(.2, mix);
    this.step = 0;
    this.next = 0;
  }

  update(state = {}, others = []) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const r = num(state.rpm01), th = num(state.throttle), v = Math.abs(num(state.speed, -200, 200)), slide = num(state.slide);
    const boost = num(+state.boost), rain = num(state.rain), tunnel = num(+state.tunnel);
    const rpm = IDLE + r * SPAN;

    // equal-power crossfade between the two nearest bands (in log rpm), and between load sets
    let i = 0;
    while (i < BANDS.length - 2 && rpm > BANDS[i + 1]) i++;
    const x = num(Math.log(rpm / BANDS[i]) / Math.log(BANDS[i + 1] / BANDS[i]));
    const loadOn = Math.sin(th * Math.PI / 2), loadOff = Math.cos(th * Math.PI / 2);
    this.bands.forEach((pair, b) => {
      const w = b === i ? Math.cos(x * Math.PI / 2) : b === i + 1 ? Math.sin(x * Math.PI / 2) : 0;
      pair.forEach((voice, off) => {
        this.#set(voice.gain, w * (off ? loadOff : loadOn), .03);
        this.#set(voice.rate, num(rpm / BANDS[b], .4, 2.4, 1), .025);
      });
    });
    const cut = t < this.duck ? .25 : 1;
    this.#set(this.engine.gain, (.42 + .24 * r + .2 * th) * cut, .025);
    this.#set(this.drive.gain, .7 + .7 * th, .05);
    this.#set(this.tone.frequency, 900 + 2600 * r + 3200 * th, .05);
    this.#set(this.intake.gain, th * th * (.04 + .22 * r), .06);
    this.#set(this.intake.f, 350 + 2300 * r, .05);

    const whine = 260 + v * 17;
    for (const w of this.whine) this.#set(w.f, whine * w.ratio, .05);
    this.#set(this.whineGain.gain, num(v / 25) * (.006 + .012 * th) + boost * .05, .08);

    // turbo flutter: a quick lift from high load
    if (this.last.throttle > .6 && th < .2 && r > .45 && t - this.last.t > .7) { this.#flutter(r); this.last.t = t; }
    this.last.throttle = th;

    const sq = slide * slide * num(v / 12);
    this.squeal.forEach((s, n) => {
      this.#set(s.gain, sq * (n ? .16 : .26), .05);
      this.#set(s.f, (n ? 1380 : 920) * (1 + .12 * slide + .02 * Math.sin(t * (23 + n * 11))), .03);
    });
    this.#set(this.scrub.gain, slide * num(v / 20) * .12, .05);
    const fast = num(v / 85);
    this.#set(this.roll.gain, num(v / 40) * .22);
    this.#set(this.roll.f, 120 + v * 5);
    this.#set(this.wind.gain, fast ** 2 * .32 * (1 - .4 * tunnel), .1);
    this.#set(this.wind.f, 300 + v * 11, .1);
    this.#set(this.rain.gain, rain * .045 * (1 - .9 * tunnel), .2);
    this.#set(this.patter.gain, rain * (.14 + .1 * fast) * (1 - tunnel), .2);
    this.#set(this.spray.gain, rain * num(v / 45) * .14, .1);
    this.#set(this.spray.f, 1800 + v * 25, .1);
    this.#set(this.city.gain, .16 * (1 - .5 * tunnel), .3);
    this.#set(this.wet.gain, tunnel * .55, .15);

    const near = [...(others || [])].sort((a, b) => a.dist - b.dist);
    this.voices.forEach((vo, n) => {
      const o = near[n];
      if (!o) { this.#set(vo.gain, 0, .1); this.#set(vo.whoosh, 0, .1); return; }
      const dist = num(o.dist, 0, 500, 500), closing = num(o.closing, -120, 120), rr = num(o.rpm01);
      // Doppler: closing speed is positive while the gap shrinks
      const doppler = 343 / (343 - closing);
      this.#set(vo.pan, num(o.pan, -1, 1), .05);
      this.#set(vo.rate, num((IDLE + rr * SPAN) / BANDS[2] * doppler, .3, 3, 1), .05);
      this.#set(vo.gain, .5 / (1 + (dist / 9) ** 2) + .02 * num(1 - dist / 120), .06);
      this.#set(vo.lp, 500 + 4000 / (1 + dist / 20), .08);
      this.#set(vo.whoosh, num(1 - dist / 16) ** 2 * num(Math.abs(closing) / 30) * .4, .04);
      this.#set(vo.band, 800 * doppler, .05);
    });

    this.#schedule(t);
  }

  // one-shot noise or tone with its own envelope; nodes are freed when the source ends
  #burst({ at = this.ctx.currentTime, dur = .1, gain = .2, type = 'bandpass', f = 1000, Q = 1, f1 = f, to = this.mix, attack = .004 }) {
    const g = this.#gain(0, to), flt = this.#filter(type, f, Q, g);
    const src = this.#node('BufferSource', { buffer: this.noise, loop: true }, flt);
    flt.frequency.setValueAtTime(f, at);
    flt.frequency.exponentialRampToValueAtTime(f1, at + dur);
    this.#env(g.gain, at, dur, gain, attack);
    src.start(at, Math.random() * 2.5, dur + .05);
    src.onended = () => g.disconnect();
  }
  #tone({ at = this.ctx.currentTime, dur = .1, gain = .2, type = 'sine', f = 440, f1 = f, to = this.mix, attack = .004 }) {
    const g = this.#gain(0, to), o = this.#node('Oscillator', { type }, g);
    o.frequency.setValueAtTime(f, at);
    o.frequency.exponentialRampToValueAtTime(f1, at + dur);
    this.#env(g.gain, at, dur, gain, attack);
    o.start(at); o.stop(at + dur + .05);
    o.onended = () => g.disconnect();
  }
  #env(param, at, dur, peak, attack) {
    param.setValueAtTime(0, at);
    param.linearRampToValueAtTime(peak, at + attack);
    param.exponentialRampToValueAtTime(.0001, at + dur);
    param.linearRampToValueAtTime(0, at + dur + .02);
  }

  #flutter(r) {
    let at = this.ctx.currentTime + .02;
    this.#burst({ at, dur: .22, gain: .12, f: 3800, f1: 1500, Q: 1.2 }); // blow-off
    for (let n = 0; n < 7; n++) {
      at += .045 + n * .006;
      this.#burst({ at, dur: .04, gain: .2 * r * (1 - n / 9), f: 2100 - n * 120, f1: 900, Q: 3 });
    }
  }

  shift() {
    if (!this.ctx) return;
    const at = this.ctx.currentTime;
    this.duck = at + .07;
    this.#set(this.engine.gain, .12, .008);
    this.#burst({ at: at + .05, dur: .09, gain: .3, type: 'lowpass', f: 1400, f1: 200 });
    this.#tone({ at: at + .05, dur: .1, gain: .22, f: 120, f1: 55 });
  }

  hit(strength01) {
    if (!this.ctx) return;
    const s = num(strength01);
    if (!s) return;
    this.#burst({ dur: .12 + .35 * s, gain: .9 * s, type: 'lowpass', f: 3000, f1: 160 });
    this.#tone({ dur: .2 + .2 * s, gain: .7 * s, f: 110, f1: 38 });
    for (const f of [410, 1130, 2270]) this.#tone({ dur: .08 + .25 * s, gain: .09 * s, type: 'triangle', f: f * (1 + rnd() * .08), f1: f * .94 });
  }

  /** Boost lighting up; stage 1 to 3. */
  boost(stage) {
    if (!this.ctx) return;
    this.#burst({ dur: .5 + .15 * stage, gain: .22 + .08 * stage, type: 'bandpass', f: 500, f1: 2600 + 700 * stage });
    if (stage > 1) this.#tone({ dur: .35, gain: .12, f: 440 * stage, f1: 660 * stage });
  }

  /** Thunder, some seconds after the flash. */
  thunder(delay) {
    if (!this.ctx) return; const at = this.ctx.currentTime + delay;
    this.#burst({ at, dur: 2.6, gain: .5, type: 'lowpass', f: 420, f1: 60, attack: .05 }); this.#burst({ at: at + .25, dur: 1.4, gain: .3, type: 'lowpass', f: 900, f1: 90, attack: .02 });
  }

  beep(high) {
    if (!this.ctx) return;
    const f = high ? 1320 : 660, dur = high ? .55 : .18;
    this.#tone({ dur, gain: .22, f });
    this.#tone({ dur, gain: .07, f: f * 2.001 });
  }

  click() {
    if (!this.ctx) return;
    this.#tone({ dur: .035, gain: .12, f: 1900, f1: 900, attack: .001 });
    this.#burst({ dur: .02, gain: .08, type: 'highpass', f: 4000, attack: .001 });
  }

  // 100 bpm, four bars of Am F Dm E, scheduled a fifth of a second ahead from update()
  #schedule(t) {
    const tick = .15; // sixteenth at 100 bpm
    if (this.next < t) this.next = t + .05;
    const to = this.music;
    while (this.next < t + .2) {
      const at = this.next, s = this.step % 16, bar = (this.step / 16 | 0) % 4;
      const root = [45, 41, 38, 40][bar], third = bar === 0 || bar === 2 ? 3 : 4;
      if (s % 8 === 0 || (s === 10 && bar % 2)) this.#tone({ at, dur: .28, gain: .8, f: 120, f1: 40, to });
      if (s % 8 === 4) { this.#burst({ at, dur: .2, gain: .35, f: 1800, Q: .7, to }); this.#tone({ at, dur: .12, gain: .2, type: 'triangle', f: 200, f1: 140, to }); }
      if (s % 2 === 0) this.#burst({ at, dur: s % 4 === 2 ? .09 : .035, gain: .09, type: 'highpass', f: 7500, to });
      if (s % 2 === 0) this.#tone({ at, dur: .24, gain: .2, type: 'sawtooth', f: mtof(root - (s === 14 ? -12 : 0) - 12), to: this.#bassBus(), attack: .008 });
      if (s === 0) for (const n of [0, third, 7]) for (const d of [.997, 1.003]) this.#tone({ at, dur: 2.38, gain: .035, type: 'sawtooth', f: mtof(root + 12 + n) * d, to: this.#padBus(), attack: .5 });
      if (s % 4 === 3 && bar > 1) this.#tone({ at, dur: .3, gain: .05, type: 'triangle', f: mtof(root + 24 + [0, third, 7, 12][s >> 2]), to });
      this.next += tick;
      this.step++;
    }
  }
  #bassBus() { return this.bassBus ||= this.#filter('lowpass', 420, 4, this.music); }
  #padBus() { return this.padBus ||= this.#filter('lowpass', 950, .7, this.music); }

  setMuted(b) {
    this.muted = !!b;
    if (this.ctx) this.#set(this.out.gain, this.muted ? 0 : 1, .02);
  }
  suspend() { if (this.ctx && !this.given) this.ctx.suspend().catch(() => {}); }
  resume() { if (this.ctx && !this.given) this.ctx.resume().catch(() => {}); }
}
