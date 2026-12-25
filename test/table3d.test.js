import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from '../public/three.min.js';

test('the trimmed 3D library has everything the table uses', async () => {
  const code = await readFile(new URL('../public/table3d.js', import.meta.url), 'utf8');
  const missing = [...new Set(code.match(/THREE\.\w+/g))].filter((name) => !(name.slice(6) in THREE));
  assert.deepEqual(missing, []);
});
