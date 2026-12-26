import { test } from 'node:test'; import assert from 'node:assert/strict';
import { upsideDown } from '../src/vox.js';

test('turning the scene upside down matches scaling it, and turning back restores it', () => {
  const m = () => ({ elements: Array.from({ length: 16 }, (_, i) => i + 1) }), child = { matrixWorld: m(), children: [] }, still = { still: true, matrixWorld: m(), children: [] }, root = { matrixWorld: m(), children: [child, still] };
  upsideDown(root);
  const flipped = m().elements.map((v, i) => i % 4 === 1 ? -v : v);       // diag(1, -1, 1) * M, column major
  assert.deepEqual(root.matrixWorld.elements, flipped); assert.deepEqual(child.matrixWorld.elements, flipped); assert.deepEqual(still.matrixWorld.elements, m().elements);
  upsideDown(root); assert.deepEqual(child.matrixWorld.elements, m().elements);
});
