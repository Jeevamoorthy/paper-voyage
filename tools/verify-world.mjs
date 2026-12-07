import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { Terrain, BIOMES } from '../src/world/terrain.js';

const t = new Terrain(20261205);
const validBiomes = new Set(Object.values(BIOMES));

for (let i = 0; i < 500; i++) {
  const x = (i * 137.5) % 4000 - 2000;
  const z = (i * 293.1) % 4000 - 2000;
  const h = t.heightAt(x, z);
  assert.ok(Number.isFinite(h), `heightAt(${x}, ${z}) is finite`);
  const b = t.biomeAt(x, z, h);
  assert.ok(validBiomes.has(b), `biomeAt(${x}, ${z}) valid`);
  const rf = t.roadFactor(x, z, h);
  assert.ok(rf >= 0 && rf <= 1, `roadFactor in [0,1]: ${rf}`);
  const n = t.normalAt(x, z);
  assert.ok(Math.abs(n.length() - 1) < 1e-3, 'normalAt is unit length');
}

// Verify Blender 5.3 .glb outputs exist
const expectedGlbs = [
  'vehicles/paper_plane.glb',
  'vehicles/paper_boat.glb',
  'vehicles/rally_car.glb',
  'nature_extra/BioMushroom_Cluster.glb',
  'nature_extra/BioFern_Glow.glb',
  'nature_extra/Bamboo_Cluster.glb',
  'nature_extra/Baobab_Tree.glb',
  'nature_extra/Crystal_Cluster.glb',
  'nature_extra/Coral_Cluster.glb',
  'nature_extra/Ice_Berg.glb',
  'nature_extra/SeaStack_Arch.glb',
  'wildlife/stag.glb',
  'wildlife/eagle.glb',
];
for (const rel of expectedGlbs) {
  const p = path.resolve('public/assets/models', rel);
  assert.ok(fs.existsSync(p), `Missing GLB: ${rel}`);
  assert.ok(fs.statSync(p).size > 500, `Empty GLB: ${rel}`);
}

console.log('verify-world: ALL CHECKS PASSED (500 terrain samples, 13 Blender GLBs)');
