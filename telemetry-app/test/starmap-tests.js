'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const math = require('../renderer/starmap-math');

const jsonPath = path.resolve(__dirname, '../renderer/starmap-data.json');
const jsPath = path.resolve(__dirname, '../renderer/starmap-data.js');
const threePath = path.resolve(__dirname, '../renderer/vendor/three/three-atlas.min.js');

let failed = 0;
function t(name, fn) {
  try {
    fn();
    console.log('PASS ' + name);
  } catch (e) {
    failed++;
    console.log('FAIL ' + name + '\n   ' + (e.stack || e));
  }
}

const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
const idx = math.buildLookupIndex(data);

t('starmap-data.json and starmap-data.js exist and match', () => {
  assert.ok(fs.existsSync(jsPath), 'starmap-data.js missing');
  assert.ok(fs.existsSync(threePath), 'three-atlas.min.js missing');
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(jsPath, 'utf8'), sandbox);
  assert.strictEqual(sandbox.window.STARMAP_DATA.version, data.version);
  assert.deepStrictEqual(Object.keys(data.systems).sort(), ['nyx', 'pyro', 'stanton']);
});

t('Stanton, Pyro, and Nyx contain real planetary bodies and rings', () => {
  const names = (sid) => new Set(data.systems[sid].objects.map((o) => o.name));
  for (const p of ['Hurston', 'Crusader', 'ArcCorp', 'microTech']) {
    assert.ok(names('stanton').has(p), 'Missing Stanton planet ' + p);
  }
  for (const p of ['Pyro I', 'Monox', 'Bloom', 'Pyro IV', 'Pyro V', 'Terminus']) {
    assert.ok(names('pyro').has(p), 'Missing Pyro planet ' + p);
  }
  for (const p of ['Nyx I', 'Levski', 'Pyro Gateway', 'Stanton Gateway']) {
    assert.ok(names('nyx').has(p), 'Missing Nyx object ' + p);
  }
  assert.ok(data.systems.stanton.rings.some((r) => r.name === 'Aaron Halo' && r.inner === 19000000000));
  assert.ok(data.systems.nyx.rings.some((r) => r.name === 'Glaciem Ring'));
  assert.ok(data.systems.nyx.rings.some((r) => r.name === 'Keeger Belt'));
});

t('Hurston to Crusader distance matches game-file 31,924,060 km', () => {
  const objs = data.systems.stanton.objects;
  const hurston = objs.find((o) => o.name === 'Hurston');
  const crusader = objs.find((o) => o.name === 'Crusader');
  const distKm = Math.round(math.distanceMeters(hurston, crusader) / 1000);
  assert.strictEqual(distKm, 31924060);
});

t('toSceneCoords converts meters to Gm with Z-up -> Y-up mapping', () => {
  const p = math.toSceneCoords(12850457093, -2664960000, 500000000);
  assert.ok(Math.abs(p.x - 12.850457093) < 1e-6);
  assert.ok(Math.abs(p.y - 0.5) < 1e-6);
  assert.ok(Math.abs(p.z - 2.66496) < 1e-6);
});

t('computeProceduralOMs generates 6 OMs at size * subPointRadiusMultiplier', () => {
  const hurston = data.systems.stanton.objects.find((o) => o.name === 'Hurston');
  const oms = math.computeProceduralOMs(hurston);
  assert.strictEqual(oms.length, 6);
  const expectedMeters = hurston.size * hurston.qt.sub;
  assert.strictEqual(expectedMeters, 1500000);
  for (const om of oms) {
    assert.strictEqual(Math.round(math.distanceMeters(hurston, om)), expectedMeters);
  }
});

t('matchTelemetryLocation resolves real Stanton, Pyro, and Nyx hierarchies', () => {
  const m1 = math.matchTelemetryLocation(data, idx, { location: 'Stanton › Hurston › Everus Harbor' });
  assert.strictEqual(m1.sysId, 'stanton');
  assert.strictEqual(m1.obj.name, 'Everus Harbor');
  assert.strictEqual(m1.anchorObj.name, 'Hurston');

  const m2 = math.matchTelemetryLocation(data, idx, { location: 'Pyro › Bloom › Orbituary' });
  assert.strictEqual(m2.sysId, 'pyro');
  assert.strictEqual(m2.obj.name, 'Orbituary');
  assert.strictEqual(m2.anchorObj.name, 'Bloom');

  const m3 = math.matchTelemetryLocation(data, idx, { location: 'Nyx › Levski' });
  assert.strictEqual(m3.sysId, 'nyx');
  assert.strictEqual(m3.obj.name, 'Levski');
});

t('Three.js IIFE bundle exposes WebGLRenderer and OrbitControls', () => {
  const code = fs.readFileSync(threePath, 'utf8');
  assert.ok(code.includes('THREE_ATLAS'));
  assert.ok(code.includes('OrbitControls'));
});

if (failed > 0) process.exit(1);
console.log('All starmap tests passed.');
