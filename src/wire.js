// What may arrive from another player's browser, and how it is made safe to use.
import { cleanLevels, cleanName, diffOf } from './upgrades.js';
import { MAPS } from './maps.js';
import { SPECS } from './physics.js';

export const SEATS = 6;
export const num = (v, lim) => Number.isFinite(v) ? Math.min(lim, Math.max(-lim, v)) : 0, seat = v => Number.isInteger(v) && v >= 0 && v < SEATS ? v : -1;
export const cleanCode = v => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
export const cleanPlayer = (p, id) => ({ id: String(id).slice(0, 64), name: cleanName(p?.name) || 'Player', car: Object.hasOwn(SPECS, p?.car) ? p.car : 'kestrel', paint: Number.isInteger(p?.paint) && p.paint >= 0 && p.paint < 5 ? p.paint : 0, up: cleanLevels(p?.up) });
export const cleanRace = m => ({ map: MAPS.some(k => k.id === m?.map) ? m.map : MAPS[0].id, rev: m?.rev === true, laps: [1, 3, 5].includes(m?.laps) ? m.laps : 3, diff: diffOf(m?.diff).id });
/** x, z, yaw, vx, vz, yaw rate, steer, flags (1 brake, 2 boost, 4 reverse). Null unless every number is usable. */
export const cleanState = s => Array.isArray(s) && s.length === 8 && s.every(Number.isFinite) ? [num(s[0], 2000), num(s[1], 2000), s[2] % (2 * Math.PI), num(s[3], 120), num(s[4], 120), num(s[5], 7), num(s[6], .7), s[7] & 7] : null;
