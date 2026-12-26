import test from 'node:test';
import assert from 'node:assert/strict';
import { Wall, COVER, OPEN } from '../src/wall.js';

/** A wall on a clock we turn by hand. frames: false is a hidden page, which gets timers but no frames. */
function rig({ frames = true, calm = false } = {}) {
  let t = 0, jobs = [], id = 0;
  const later = (f, ms) => { jobs.push({ f, at: t + ms, id: ++id }); return id; };
  const g = { clearRect() {}, fillRect() {} }, canvas = { getContext: () => g, style: {}, width: 0, height: 0 };
  const wall = new Wall(canvas, { now: () => t, later, stop: x => { jobs = jobs.filter(j => j.id !== x); }, frame: f => { if (frames) later(f, 16); }, size: () => [1366, 768, 1], calm });
  const pass = async ms => { const end = t + ms; for (;;) { const j = jobs.filter(x => x.at <= end).sort((a, b) => a.at - b.at)[0]; if (!j) break; jobs = jobs.filter(x => x !== j); t = j.at; j.f(); } t = end; await null; };
  return { wall, canvas, pass, jobs: () => jobs.length };
}
const watch = p => { const s = { done: false }; p.then(() => { s.done = true; }); return s; };

for (const [name, opts] of [['with frames', {}], ['without frames', { frames: false }], ['with reduced motion', { calm: true }]]) test(`cover and open finish ${name}`, async () => {
  const { wall, canvas, pass, jobs } = rig(opts), a = watch(wall.cover('race'));
  await pass(COVER + 1); assert.ok(a.done); assert.equal(wall.state, 'closed'); assert.equal(canvas.hidden, false);
  const b = watch(wall.open()); await pass(OPEN + 1); assert.ok(b.done); assert.equal(wall.state, 'open'); assert.equal(canvas.hidden, true);
  await pass(100); assert.equal(jobs(), 0, 'idle once it stops');
});

test('a call during a move takes over and nothing waits for ever', async () => {
  const { wall, pass, jobs } = rig();
  const first = watch(wall.cover()); await pass(100);
  const open = watch(wall.open()); await pass(100); assert.ok(first.done);
  const again = watch(wall.cover('back')); await pass(50); assert.ok(open.done);
  wall.resize(); await pass(COVER); assert.ok(again.done); assert.equal(wall.state, 'closed');
  wall.shut(); const same = watch(wall.cover()); await null; assert.ok(same.done);
  wall.open(); await pass(OPEN + 100); wall.finish(['#fff']); await pass(200); const over = watch(wall.cover()); await pass(COVER + 1); assert.ok(over.done);
  await pass(3000); assert.equal(wall.state, 'closed'); assert.equal(jobs(), 0);
});
