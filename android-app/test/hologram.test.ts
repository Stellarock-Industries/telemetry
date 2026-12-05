import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODELS, meshFor, meshRadius, pickModel, project } from '../src/core/hologram';
import { ICONS, isIcon } from '../src/core/icons';

test('every model is a closed set of edges that point at real vertices', () => {
  for (const m of MODELS) {
    const mesh = meshFor(m); assert.ok(mesh.v.length >= 8 && mesh.e.length >= 12, m);
    for (const [a, b] of mesh.e) { assert.ok(Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= 0 && a < mesh.v.length && b < mesh.v.length && a !== b, m + ' edge ' + a + ',' + b); }
    for (const p of mesh.v) for (const c of p) assert.ok(Number.isFinite(c), m);
    assert.ok(meshRadius(mesh) > 0.5 && meshRadius(mesh) < 4, m + ' radius ' + meshRadius(mesh));
  }
});
test('projection stays on the canvas at every angle and splits front from back', () => {
  for (const m of MODELS) for (const yaw of [0, 1, 2, 3, 4, 5, 6]) {
    const P = project(meshFor(m), yaw, 0.42, 400, 300);
    for (const [x, y] of P.points) { assert.ok(x > -20 && x < 420 && y > -20 && y < 320, `${m} yaw ${yaw}: ${x},${y}`); }
    assert.ok(P.near.startsWith('M') && P.far.startsWith('M'), m);
  }
  const a = project(meshFor('fighter'), 1, 0.4, 300, 300), b = project(meshFor('fighter'), 1, 0.4, 300, 300); assert.deepEqual(a, b);
});
test('ships map to a sensible model by name, and unknown ships always get the same one', () => {
  assert.equal(pickModel('Aegis Gladius'), 'interceptor'); assert.equal(pickModel('AEGS_Hammerhead'), 'gunship'); assert.equal(pickModel('Anvil Hornet F7A Mk2'), 'fighter');
  assert.equal(pickModel('Drake Cutlass Red'), 'medic'); assert.equal(pickModel('Argo MOLE'), 'miner'); assert.equal(pickModel('Crusader Hercules Starlifter C2'), 'freighter');
  assert.equal(pickModel('Anvil Carrack'), 'explorer'); assert.equal(pickModel('Tumbril Cyclone'), 'rover'); assert.equal(pickModel(undefined, null, ''), 'fighter');
  assert.equal(pickModel('Mystery Ship 9000'), pickModel('Mystery Ship 9000')); assert.ok((MODELS as readonly string[]).includes(pickModel('zzz unknown')));
});
test('icons are plain path data', () => {
  assert.ok(isIcon('gear')); assert.ok(!isIcon('nope')); assert.ok(!isIcon('__proto__')); assert.ok(!isIcon(undefined));
  for (const [id, paths] of Object.entries(ICONS)) for (const d of paths) assert.match(d, /^[MmLlHhVvCcSsAaZz0-9 .\-,]+$/, id);
});
