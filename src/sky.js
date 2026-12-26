// The time of day: 0 midnight, .25 sunrise, .5 noon, .75 sunset. A race starts at its map's own hour and the clock runs from there.
import { MOOD } from './maps.js';

export const DAY = 480;      // seconds from one midnight to the next
const TOP = 1.1, clamp = v => Math.min(1, Math.max(0, v)), smooth = (a, b, v) => { v = clamp((v - a) / (b - a)); return v * v * (3 - 2 * v); }, mix = (a, b, k) => a + (b - a) * k;
const blend = (a, b, k) => Math.sqrt(a) * (1 - k) + Math.sqrt(b) * k, tone = (a, b, k) => a.map((v, i) => blend(v, b[i], k) ** 2);
const COLOURS = ['fog', 'amb', 'sky', 'horizon', 'glow', 'cloud'], NUMBERS = { fogD: 1, wet: 1, damp: 1, rain: 0, lamps: 1, exposure: 1.5, bolts: 0 };
// what each map's sky does after dark, and how much of the sun its clouds hold back
const NIGHT = { dusk: 'rain', dawn: 'clear', day: 'clear' }, OVER = { rain: .7, storm: .9, fog: .8, smog: .5 };

const height = t => TOP * Math.sin((t - .25) * 2 * Math.PI);
/** The hour a map starts at: the one where the sun stands as high as its mood asks. */
export function startOf(mood) { if (!NIGHT[mood.id]) return .92; const a = Math.asin(mood.sun[1] / TOP) / (2 * Math.PI); return mood.id === 'dusk' ? .75 - a : .25 + a; }

function under(m, own, k) {      // the same hour with this map's weather over it
  if (!k) return m; const grey = c => { const l = c[0] * .3 + c[1] * .5 + c[2] * .2; return c.map((v, i) => mix(v, l * [.92, 1, 1.12][i], k * .85)); };
  return { ...m, sky: grey(m.sky), horizon: grey(m.horizon).map(v => v * (1 - k * .4)), fog: grey(m.fog), cloud: grey(m.cloud).map(v => v * (1 - k * .5)), amb: grey(m.amb).map(v => v * (1 - k * .25)), fogD: Math.max(m.fogD ?? 1, own.fogD ?? 1), sun: [0, 0, m.sun[2].map(v => v * (1 - k * .85))], wet: own.wet, damp: own.damp, rain: own.rain, bolts: own.bolts };
}
/** The mood a map has at time t: colours, weather and where the light comes from. */
export function skyAt(own, t) {
  const start = startOf(own), night = MOOD[NIGHT[own.id] ?? own.id], [dawn, day, dusk] = ['dawn', 'day', 'dusk'].map(k => under(MOOD[k], own, OVER[own.id] ?? 0));
  const keys = [[0, night], [.20, night], [.30, dawn], [.36, dawn], [.44, day], [.60, day], [.675, dusk], [.71, dusk], [.80, night], [1, night]]; t -= Math.floor(t);
  const i = Math.max(0, keys.findIndex(k => k[0] > t) - 1), [ta, a] = keys[i], [tb, b] = keys[i + 1], k = smooth(ta, tb, t), out = {};
  for (const c of COLOURS) out[c] = tone(a[c] ?? [0, 0, 0], b[c] ?? [0, 0, 0], k); for (const n in NUMBERS) out[n] = mix(a[n] ?? NUMBERS[n], b[n] ?? NUMBERS[n], k);
  // one light at a time: the sun has faded out before it sets, and only then does the moon come up
  const up = height(t), turn = (t - start) * 2 * Math.PI, sunlit = a === night ? b.sun[2] : b === night ? a.sun[2] : tone(a.sun[2], b.sun[2], k), moon = night.sun;
  if (up > .1) out.sun = [(NIGHT[own.id] ? own.sun[0] : moon[0]) + turn, up, sunlit.map(v => v * smooth(.1, .3, up))];
  else { const m = smooth(.775, .815, t < .5 ? t + 1 : t) * (1 - smooth(.19, .23, t > .5 ? t - 1 : t)); out.sun = [moon[0], moon[1], moon[2].map(v => v * m)]; }
  return out;
}
