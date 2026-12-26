import test from 'node:test';
import assert from 'node:assert/strict';
import { MOOD } from '../src/maps.js';
import { DAY, startOf, skyAt } from '../src/sky.js';

const bright = m => m.sun[2][0] * .3 + m.sun[2][1] * .5 + m.sun[2][2] * .2;
test('a race starts in the light its map promises', () => {
  for (const own of Object.values(MOOD)) { const m = skyAt(own, startOf(own)); assert.ok(Math.abs(bright(m) - bright(own)) < .35 * bright(own) + .05, `${own.id}: ${bright(m)} for ${bright(own)}`); assert.ok(Math.abs(m.rain - (own.rain ?? 0)) < .15, `${own.id}: rain ${m.rain}`); }
});
test('a full day flows without a jump, and the light is out when sun and moon change places', () => {
  for (const own of Object.values(MOOD)) {
    let last = skyAt(own, 0), top = 0; const step = .1 / DAY;       // every tenth of a second
    for (let t = step; t < 1 + step; t += step) {
      const m = skyAt(own, t), turned = Math.abs(Math.atan2(Math.sin(m.sun[0] - last.sun[0]), Math.cos(m.sun[0] - last.sun[0]))) + Math.abs(m.sun[1] - last.sun[1]);
      if (turned > .02) assert.ok(bright(m) < .02 && bright(last) < .02, `${own.id} ${t.toFixed(3)}: light jumps ${turned.toFixed(2)} rad while it shines ${bright(m).toFixed(2)}`);
      for (const k of ['sky', 'amb', 'fog', 'cloud']) m[k].forEach((v, i) => assert.ok(Number.isFinite(v) && v >= 0 && Math.abs(v - last[k][i]) < .05 + .03 * v, `${own.id} ${k} at ${t}`));
      assert.ok(m.lamps >= 0 && m.rain >= 0 && Math.abs(m.rain - last.rain) < .03); top = Math.max(top, bright(m)); last = m;
    }
    assert.ok(top > .4, `${own.id}: brightest ${top}`);
  }
});
