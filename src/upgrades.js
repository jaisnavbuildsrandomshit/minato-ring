// Credits, parts and what they do to a car. Kept in this browser only.
export const PARTS = [
  { id: 'engine', name: 'Engine', text: 'More power', per: '+6% power' },
  { id: 'tyres', name: 'Tyres', text: 'More grip', per: '+2.5% grip' },
  { id: 'weight', name: 'Weight', text: 'Lighter body', per: '−3.5% weight' },
  { id: 'boost', name: 'Nitro', text: 'Stronger, longer nitro', per: '+10% power and tank' },
];
export const LEVELS = 3, PRICE = [800, 1800, 3600];
// Difficulty: pace scales each rival's PACE, up is the rivals' part levels, pay scales the prize. Tune the game here.
export const DIFFS = [
  { id: 'easy', name: 'Easy', pace: .76, up: [0, 0, 0, 0], pay: .6, about: 'Gentle rivals in standard cars' },
  { id: 'medium', name: 'Medium', pace: .875, up: [0, 0, 0, 0], pay: 1, about: 'Quick rivals in standard cars' },
  { id: 'hard', name: 'Hard', pace: .91, up: [1, 1, 1, 1], pay: 1.5, about: 'Fast rivals in tuned cars' },
  { id: 'insane', name: 'Insane', pace: .94, up: [3, 3, 3, 3], pay: 2.2, about: 'The fastest rivals, in fully tuned cars' },
];
/** Anything unknown, from storage or a stranger, is Medium. */
export const diffOf = id => DIFFS.find(d => d.id === id) ?? DIFFS[1];
export const PACE = [.95, .91, .87, .83, .79];   // share of the racing-line speed each rival dares, by grid seat
const KEY = 'minato-ring', int = (v, lo, hi, d) => Number.isInteger(v) && v >= lo && v <= hi ? v : d;

/** Levels as four small whole numbers, whatever was stored or sent. */
export const cleanLevels = v => Array.from({ length: PARTS.length }, (_, i) => int(v?.[i], 0, LEVELS, 0));
export const cleanName = v => typeof v === 'string' ? v.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim().slice(0, 16) : '';

const tuned = new Map();
/** The same object for the same car and levels, since rivals cache their speed plan by it. */
export function tune(spec, levels) {
  const [e, t, w, b] = cleanLevels(levels), key = [spec.name, e, t, w, b].join(); if (!(e + t + w + b)) return spec;
  if (!tuned.has(key)) tuned.set(key, Object.freeze({ ...spec, power: spec.power * (1 + .06 * e), mu: spec.mu * (1 + .025 * t), mass: spec.mass * (1 - .035 * w), nitro: 1 + .1 * b, tank: 1 + .1 * b }));
  return tuned.get(key);
}

export function readSave(text) {
  let v; try { v = JSON.parse(text); } catch { /* first visit or damaged: start fresh */ } v = v && typeof v === 'object' ? v : {};
  return { credits: int(v.credits, 0, 1e9, 0), up: Object.fromEntries(Object.entries(v.up && typeof v.up === 'object' ? v.up : {}).slice(0, 20).map(([k, l]) => [k, cleanLevels(l)])), name: cleanName(v.name), pick: v.pick && typeof v.pick === 'object' ? v.pick : {}, auto: ['Ultra', 'High', 'Medium'].includes(v.auto?.[0]) && v.auto[1] >= .5 && v.auto[1] <= 1 ? [v.auto[0], v.auto[1]] : ['Ultra', 1] };
}
const stored = () => { try { return localStorage.getItem(KEY); } catch { return null; } };   // storage can be blocked; the game still plays
export const save = readSave(stored());
export const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* not saved this time */ } };

export const levelsOf = car => save.up[car] ??= cleanLevels();
export function buy(car, part) { const l = levelsOf(car), cost = PRICE[l[part]]; if (!(cost <= save.credits)) return false; save.credits -= cost; l[part]++; keep(); return true; }
/** place counts from 0. */
export const prize = (place, laps, length, style, diff) => Math.round((([1000, 700, 500, 350, 250, 180][place] ?? 180) * laps * length / 8000 + style / 12) * diffOf(diff).pay);
