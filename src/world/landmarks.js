import * as THREE from 'three';
import { mulberry32, clamp, hash2 } from '../core/noise.js';
import { buildKit } from './models.js';

const CELL = 820;

// ---------- shared materials & geometries ----------
const M = {
  wood: new THREE.MeshStandardMaterial({ color: '#8a6540', roughness: 0.9 }),
  darkWood: new THREE.MeshStandardMaterial({ color: '#5d4330', roughness: 0.95 }),
  thatch: new THREE.MeshStandardMaterial({ color: '#b08a4e', roughness: 1, flatShading: true }),
  plaster: new THREE.MeshStandardMaterial({ color: '#ddd2ba', roughness: 0.95 }),
  plasterDS: new THREE.MeshStandardMaterial({ color: '#ddd2ba', roughness: 0.95, side: THREE.DoubleSide }),
  stone: new THREE.MeshStandardMaterial({ color: '#8b8577', roughness: 0.95 }),
  stoneDark: new THREE.MeshStandardMaterial({ color: '#5f5a50', roughness: 1 }),
  metal: new THREE.MeshStandardMaterial({ color: '#3a3f45', roughness: 0.6, metalness: 0.7 }),
  red: new THREE.MeshStandardMaterial({ color: '#a83232', roughness: 0.8 }),
  cloth: new THREE.MeshStandardMaterial({ color: '#c2683c', roughness: 1 }),
  glass: new THREE.MeshStandardMaterial({ color: '#ffd27a', emissive: '#ffb347', emissiveIntensity: 2.2, roughness: 0.2 }),
  fire: new THREE.MeshStandardMaterial({ color: '#ff7a2a', emissive: '#ff8c2a', emissiveIntensity: 3.2, roughness: 0.5 }),
  basalt: new THREE.MeshStandardMaterial({ color: '#6e655b', roughness: 0.96, flatShading: true }),
  basaltDark: new THREE.MeshStandardMaterial({ color: '#4c4640', roughness: 1, flatShading: true }),
  lava: new THREE.MeshStandardMaterial({ color: '#ff5c1e', emissive: '#ff3c00', emissiveIntensity: 2.4, roughness: 0.55, flatShading: true }),
};

const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 10),
  cone: new THREE.ConeGeometry(1, 1, 9),
  sphere: new THREE.SphereGeometry(1, 10, 8),
  plane: new THREE.PlaneGeometry(1, 1),
};

function box(parent, mat, w, h, d, x, y, z, ry = 0) {
  const m = new THREE.Mesh(G.box, mat);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = true; m.receiveShadow = true;
  parent.add(m);
  return m;
}
function cyl(parent, mat, rTop, rBot, h, x, y, z, seg = 10) {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  parent.add(m);
  return m;
}
function cone(parent, mat, r, h, x, y, z) {
  const m = new THREE.Mesh(G.cone, mat);
  m.scale.set(r, h, r);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

const labelCache = new Map();
function makeLabel(text, color = '#ffe9b8') {
  const key = text + color;
  let entry = labelCache.get(key);
  if (!entry) {
    const cv = document.createElement('canvas');
    cv.width = 512; cv.height = 128;
    const ctx = cv.getContext('2d');
    ctx.font = 'bold 62px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 16;
    ctx.fillStyle = color;
    ctx.fillText(text, 256, 68);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.88 });
    entry = { mat, tex };
    labelCache.set(key, entry);
  }
  const sp = new THREE.Sprite(entry.mat);
  sp.scale.set(9, 2.25, 1);
  return sp;
}

// ---------- landmark builders ----------

// The kit has no gable piece, so the triangular ends under the roof are closed
// with a plaster triangle and timber barge boards. The roof ridge runs along Z.
function addGables(hut) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    -2.72, 2.66, 0,
    2.72, 2.66, 0,
    0, 6.78, 0,
  ], 3));
  g.computeVertexNormals();
  for (const sz of [-1, 1]) {
    const tri = new THREE.Mesh(g, M.plasterDS);
    tri.position.z = sz * 2.98;
    tri.castShadow = true;
    tri.receiveShadow = true;
    hut.add(tri);

    // barge boards following the two roof slopes
    for (const sx of [-1, 1]) {
      const rake = new THREE.Mesh(G.box, M.darkWood);
      rake.scale.set(4.94, 0.26, 0.16);
      rake.position.set(sx * 1.36, 4.72, sz * 3.0);
      rake.rotation.z = -sx * 0.988;
      rake.castShadow = true;
      hut.add(rake);
    }
  }
}

// Modular cottage built from the Medieval Village MegaKit (4 x 6 m, one storey).
function housePlacements(rng) {
  const p = [];
  for (const fx of [-1, 1]) for (const fz of [-2, 0, 2]) p.push({ name: 'Floor_Brick', x: fx, z: fz, y: 0.02 });
  // wall pieces are authored with their exterior on +Z
  p.push({ name: 'Wall_Plaster_Door_Flat', x: -1, z: -3, ry: Math.PI });
  p.push({ name: 'Wall_Plaster_Window_Wide_Flat', x: 1, z: -3, ry: Math.PI });
  p.push({ name: 'Wall_Plaster_Window_Wide_Flat2', x: -1, z: 3, ry: 0 });
  p.push({ name: 'Wall_Plaster_Straight', x: 1, z: 3, ry: 0 });
  for (const zz of [-2, 0, 2]) {
    p.push({ name: 'Wall_Plaster_WoodGrid', x: -2, z: zz, ry: -Math.PI / 2 });
    p.push({ name: zz === 0 ? 'Wall_Plaster_Window_Wide_Flat2' : 'Wall_Plaster_Straight', x: 2, z: zz, ry: Math.PI / 2 });
  }
  for (const cx of [-2, 2]) for (const cz of [-3, 3]) p.push({ name: 'Corner_Exterior_Wood', x: cx, z: cz });
  // window openings are filled by the shutter piece, otherwise you see inside
  p.push({ name: 'WindowShutters_Wide_Flat_Open', x: 1, z: -3, ry: Math.PI });
  p.push({ name: 'WindowShutters_Wide_Flat_Open', x: -1, z: 3, ry: 0 });
  p.push({ name: 'WindowShutters_Wide_Flat_Open', x: 2, z: 0, ry: Math.PI / 2 });
  p.push({ name: 'Roof_RoundTiles_4x6', y: 3.12 });
  p.push({ name: 'Prop_Chimney', x: 1.2, y: 3.5, z: -1.3 });
  p.push({ name: 'Stairs_Exterior_Straight', x: -1, z: -4.15, y: 0 });
  // creeping vines break up the plaster
  if (rng() < 0.8) p.push({ name: 'Prop_Vine1', x: -2.24, z: -1.3 + rng() * 0.6, y: 0.1, ry: -Math.PI / 2 });
  if (rng() < 0.6) p.push({ name: 'Prop_Vine2', x: -2.24, z: 1.0 + rng() * 0.8, y: 0.1, ry: -Math.PI / 2 });
  if (rng() < 0.4) p.push({ name: 'Prop_Vine1', x: 1.3, z: 3.24, y: 0.1, ry: 0 });
  return p;
}

function buildVillage(group, terrain, x, z, rng, kit = null) {
  const h = terrain.heightAt(x, z);
  group.position.set(x, h, z);
  const huts = 3 + ((rng() * 4) | 0);
  const houses = [];
  for (let i = 0; i < huts; i++) {
    const a = (i / huts) * Math.PI * 2 + rng() * 0.5;
    const r = 9 + rng() * 10;
    const hx = Math.cos(a) * r, hz = Math.sin(a) * r;
    // keep the floor at ground level; the stone plinth bridges the slope below
    const hh = terrain.heightAt(x + hx, z + hz);
    const hut = new THREE.Group();
    hut.position.set(hx, hh - h - 0.06, hz);
    // door wall faces the campfire
    hut.rotation.y = Math.atan2(hx, hz) + (rng() - 0.5) * 0.5;

    if (kit) {
      const parts = buildKit(kit, housePlacements(rng));
      for (const { geo, mat } of parts) {
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        hut.add(mesh);
      }
      // stone plinth hides the gap on uneven ground
      const base = new THREE.Mesh(G.box, M.stone);
      base.scale.set(4.2, 1.7, 6.2);
      base.position.y = -0.8;
      base.receiveShadow = true;
      hut.add(base);
      addGables(hut);
    } else {
      const w = 4.5 + rng() * 2.5, d = 4.5 + rng() * 2.5, bh = 2.8;
      box(hut, M.plaster, w, bh, d, 0, bh / 2, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        box(hut, M.darkWood, 0.28, bh, 0.28, (sx * w) / 2, bh / 2, (sz * d) / 2);
      }
      const roof = cone(hut, M.thatch, Math.max(w, d) * 0.82, 2.6, 0, bh + 1.25, 0);
      roof.rotation.y = Math.PI / 8;
      box(hut, M.darkWood, 1.1, 1.9, 0.15, 0, 0.95, d / 2 + 0.02);
      const win = box(hut, M.glass, 0.7, 0.6, 0.1, w * 0.28, bh * 0.62, d / 2 + 0.03);
      win.scale.z = 0.1;
    }
    group.add(hut);
    houses.push({ x: x + hx, z: z + hz, r: 4.4 });
  }

  // village props
  if (kit) {
    const propDefs = [
      ['Prop_Wagon', 5.0, 4.6, 0.6],
      ['Prop_Crate', -3.6, 2.6, 0.3],
      ['Prop_Crate', -4.3, 2.0, 1.1],
      ['Prop_WoodenFence_Single', 5.5, 7.2, 0],
      ['Prop_WoodenFence_Extension1', 7.3, 7.2, 0],
      ['Prop_WoodenFence_Extension2', 9.1, 7.2, 0],
    ];
    const placements = propDefs.map(([name, px, pz, ry]) => ({
      name, x: px, z: pz, y: terrain.heightAt(x + px, z + pz) - h, ry,
    }));
    const parts = buildKit(kit, placements);
    for (const { geo, mat } of parts) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }

  // campfire
  const fire = new THREE.Group();
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const s = new THREE.Mesh(G.sphere, M.stone);
    s.scale.setScalar(0.42 + rng() * 0.18);
    s.position.set(Math.cos(a) * 1.5, 0.15, Math.sin(a) * 1.5);
    fire.add(s);
  }
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.6, 7), M.fire);
  flame.position.y = 0.85;
  fire.add(flame);
  group.add(fire);
  // No dynamic PointLight: adding/removing landmark lights changes the global
  // light count and forces every material in the scene to recompile. The flame
  // itself is emissive, which reads well at night without the cost.

  const label = makeLabel('VILLAGE');
  label.position.set(0, 14, 0);
  group.add(label);

  group.userData.animated = (t) => {
    flame.scale.y = 0.85 + Math.sin(t * 9.3) * 0.15;
  };
  return { type: 'village', x, z, radius: 34, houses };
}

function buildDock(group, terrain, x, z, dir, rng) {
  const h = terrain.heightAt(x, z);
  group.position.set(x, h, z);
  group.rotation.y = Math.atan2(dir.x, dir.z);

  // pier deck extends along +Z (local)
  const len = 26;
  const deck = box(group, M.wood, 4.2, 0.32, len, 0, 1.5, len / 2 - 2);
  deck.receiveShadow = true;
  for (let i = 0; i < 7; i++) {
    const pz = -1 + (i / 6) * (len - 2);
    for (const sx of [-1, 1]) {
      const post = cyl(group, M.darkWood, 0.22, 0.26, 6.0, sx * 1.9, 0.6, pz, 6);
      post.castShadow = true;
    }
  }
  // railing posts
  for (let i = 0; i < 5; i++) {
    const pz = 2 + (i / 4) * (len - 6);
    for (const sx of [-1, 1]) {
      box(group, M.darkWood, 0.16, 1.1, 0.16, sx * 2.0, 1.5, pz);
    }
  }
  // crates
  const crate1 = box(group, M.wood, 1.2, 1.0, 1.2, -0.8, 2.2, 4.0, 0.2);
  const crate2 = box(group, M.darkWood, 0.9, 0.9, 0.9, -0.6, 2.9, 4.1, -0.4);
  crate1.castShadow = crate2.castShadow = true;
  // lamp post at the end
  const post = cyl(group, M.darkWood, 0.12, 0.12, 3.4, 1.8, 3.2, len - 4, 6);
  const lamp = new THREE.Mesh(G.sphere, M.glass);
  lamp.scale.setScalar(0.32);
  lamp.position.set(1.8, 4.9, len - 4);
  group.add(lamp);
  // glow only (no PointLight) so streaming docks never rebuild shaders

  // flag
  const flagPole = cyl(group, M.metal, 0.06, 0.06, 5, -1.7, 3.9, 3, 5);
  const flag = new THREE.Mesh(G.plane, M.cloth);
  flag.scale.set(2.2, 1.2, 1);
  flag.position.set(-0.6, 5.4, 3);
  flag.rotation.y = Math.PI / 2;
  group.add(flag);

  const label = makeLabel('DOCK', '#bfe8ff');
  label.position.set(0, 11, 8);
  group.add(label);

  // mooring buoy bobbing at the end of the pier
  const buoy = new THREE.Group();
  const buoyY = -h + 0.25;
  buoy.position.set(0, buoyY, len + 6);
  cyl(buoy, M.red, 0.46, 0.62, 1.2, 0, 0.25, 0, 8);
  cyl(buoy, M.plaster, 0.5, 0.54, 0.4, 0, 0.78, 0, 8);
  cone(buoy, M.red, 0.36, 0.8, 0, 1.35, 0);
  group.add(buoy);

  group.userData.animated = (t) => {
    flag.rotation.y = Math.PI / 2 + Math.sin(t * 2.2) * 0.22;
    buoy.position.y = buoyY + Math.sin(t * 1.35) * 0.28;
    buoy.rotation.z = Math.sin(t * 1.1) * 0.12;
  };

  const seaward = new THREE.Vector3(x + dir.x * 22, 0, z + dir.z * 22);
  return { type: 'dock', x, z, radius: 16, seaward, dir };
}

function buildLighthouse(group, terrain, x, z, rng) {
  const h = terrain.heightAt(x, z);
  group.position.set(x, h, z);
  const base = cyl(group, M.stoneDark, 4.4, 5.0, 2.2, 0, 1.1, 0, 12);
  const bands = 5;
  let y = 2.2;
  for (let i = 0; i < bands; i++) {
    const hh = 3.4;
    const r0 = 3.3 - i * 0.35;
    const glow = i % 2 === 0;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r0 - 0.22, r0, hh, 12), glow ? M.red : M.plaster);
    m.position.y = y + hh / 2;
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
    y += hh;
  }
  // gallery
  cyl(group, M.stoneDark, 3.0, 2.4, 0.6, 0, y + 0.3, 0, 14);
  // lantern room
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 2.4, 12), M.glass);
  glass.position.y = y + 1.8;
  group.add(glass);
  const roof = cone(group, M.red, 2.8, 2.2, 0, y + 4.1, 0);
  roof.castShadow = true;

  // rotating beam only; a PointLight here used to recompile the whole scene
  // whenever a lighthouse streamed in

  // rotating beam
  const beamGeo = new THREE.ConeGeometry(7, 130, 18, 1, true);
  beamGeo.rotateZ(Math.PI / 2);
  beamGeo.translate(65, 0, 0);
  const beamMat = new THREE.MeshBasicMaterial({
    color: '#ffe3a3', transparent: true, opacity: 0.055,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.y = y + 1.8;
  group.add(beam);
  const beam2 = beam.clone();
  beam2.rotation.y = Math.PI;
  group.add(beam2);

  const label = makeLabel('LIGHTHOUSE', '#ffd9a0');
  label.position.set(0, 26, 0);
  group.add(label);

  group.userData.animated = (t) => {
    beam.rotation.y = t * 0.55;
    beam2.rotation.y = t * 0.55 + Math.PI;
  };
  return { type: 'lighthouse', x, z, radius: 18 };
}

function buildDungeon(group, terrain, x, z, rng) {
  const h = terrain.heightAt(x, z);
  group.position.set(x, h - 0.4, z);
  group.rotation.y = rng() * Math.PI * 2;

  // stone platform
  box(group, M.stoneDark, 16, 1.2, 14, 0, 0.3, 0);
  // arch pillars
  for (const sx of [-1, 1]) {
    box(group, M.stone, 2.2, 7.5, 2.2, sx * 4.2, 4.2, 0);
    box(group, M.stoneDark, 2.6, 0.6, 2.6, sx * 4.2, 8.1, 0);
  }
  box(group, M.stone, 11, 1.8, 2.4, 0, 8.9, 0);
  // inner darkness
  const portal = new THREE.Mesh(
    new THREE.PlaneGeometry(6.4, 7.4),
    new THREE.MeshBasicMaterial({ color: '#05060a', transparent: true, opacity: 0.97 })
  );
  portal.position.set(0, 4.1, 0.6);
  group.add(portal);
  // glowing runes
  const runeMat = new THREE.MeshBasicMaterial({ color: '#57f0d0', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  for (let i = 0; i < 6; i++) {
    const rune = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.07, 6, 10), runeMat);
    rune.position.set(-4.2 + (i % 2) * 8.4, 1.6 + (i * 1.1), 1.25);
    rune.rotation.z = rng() * Math.PI;
    group.add(rune);
  }
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshBasicMaterial({
    color: '#43e0c8', transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  glow.position.set(0, 3.6, 0.8);
  group.add(glow);
  // additive glow plane replaces a dynamic PointLight

  // steps
  for (let i = 0; i < 4; i++) box(group, M.stoneDark, 9 - i * 0.6, 0.45, 1.6, 0, 0.2 + i * 0.45, 8 + i * 1.5);

  const label = makeLabel('ANCIENT VAULT', '#7fffdf');
  label.position.set(0, 13, 0);
  group.add(label);

  group.userData.animated = (t) => {
    glow.material.opacity = 0.16 + Math.sin(t * 2.2) * 0.07;
    runeMat.opacity = 0.65 + Math.sin(t * 4.0) * 0.25;
  };
  group.userData.dungeon = true;
  return { type: 'dungeon', x, z, radius: 12, object: group };
}

function buildCave(group, terrain, x, z, rng) {
  const h = terrain.heightAt(x, z);
  group.position.set(x, h - 0.3, z);
  group.rotation.y = rng() * Math.PI * 2;

  // A craggy rock mound with a mouth on +Z. The mouth is left open by skipping
  // the boulders in that arc, then framed with jambs and a lintel.
  const N = 22;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const dz = Math.sin(a);
    if (dz > 0.5) continue; // entrance gap
    const rr = 5.2 + rng() * 3.4;
    const s = 1.9 + rng() * 2.8;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), i % 3 ? M.basalt : M.stoneDark);
    rock.position.set(Math.cos(a) * rr, 1.0 + rng() * 4.2, dz * rr);
    rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
    rock.scale.y = 0.85 + rng() * 0.6;
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
  }
  // flanking shoulders frame the mouth
  for (const sx of [-1, 1]) {
    const big = new THREE.Mesh(new THREE.DodecahedronGeometry(3.4, 0), M.basaltDark);
    big.position.set(sx * 5.2, 2.4, 3.6);
    big.rotation.set(rng() * 2, rng() * 3, rng() * 2);
    big.scale.set(1.05, 1.35, 1);
    big.castShadow = true;
    big.receiveShadow = true;
    group.add(big);
  }
  // crown so the top reads as a solid hillside
  for (let i = 0; i < 10; i++) {
    const s = 3.2 + rng() * 2.8;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), M.basaltDark);
    rock.position.set((rng() - 0.5) * 6.4, 6.4 + rng() * 3.0, (rng() - 0.5) * 6.4);
    rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
  }
  // entrance frame
  for (const sx of [-1, 1]) {
    box(group, M.stoneDark, 1.8, 5.0, 1.8, sx * 2.9, 2.4, 5.0);
  }
  box(group, M.stoneDark, 8.0, 1.7, 2.1, 0, 5.1, 5.0);

  const portal = new THREE.Mesh(
    new THREE.PlaneGeometry(5.2, 4.9),
    new THREE.MeshBasicMaterial({ color: '#04060a', transparent: true, opacity: 0.98 })
  );
  portal.position.set(0, 2.35, 4.2);
  group.add(portal);

  // faint warm glow from the depths (emissive geometry, never a PointLight)
  const ember = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 2.6),
    new THREE.MeshBasicMaterial({
      color: '#ff9a4a', transparent: true, opacity: 0.16,
      blending: THREE.AdditiveBlending, depthWrite: false,
    })
  );
  ember.position.set(0, 1.1, 4.35);
  group.add(ember);

  // damp moss and ferns around the mouth
  const mossMat = new THREE.MeshStandardMaterial({ color: '#3f6b34', roughness: 1, flatShading: true });
  for (let i = 0; i < 7; i++) {
    const a = (rng() - 0.5) * 2.4;
    const r = 5.6 + rng() * 1.8;
    const patch = new THREE.Mesh(new THREE.SphereGeometry(0.5 + rng() * 0.9, 6, 4), mossMat);
    patch.position.set(Math.sin(a) * r, 0.1 + rng() * 0.3, Math.cos(a) * r);
    patch.scale.y = 0.35;
    group.add(patch);
  }

  const label = makeLabel('CAVERN', '#d8c9a6');
  label.position.set(0, 13.2, 0);
  group.add(label);

  group.userData.animated = (t) => {
    ember.material.opacity = 0.1 + Math.sin(t * 1.7) * 0.05;
  };
  group.userData.cave = true;
  return { type: 'cave', x, z, radius: 10, object: group };
}

function buildRuins(group, terrain, x, z, rng) {
  const h = terrain.heightAt(x, z);
  group.position.set(x, h, z);
  for (let i = 0; i < 7; i++) {
    const a = rng() * Math.PI * 2;
    const r = 4 + rng() * 10;
    const px = Math.cos(a) * r, pz = Math.sin(a) * r;
    const hh = terrain.heightAt(x + px, z + pz) - h;
    const height = 1.5 + rng() * 5;
    const col = cyl(group, M.stone, 0.55, 0.7, height, px, hh + height / 2, pz, 8);
    col.rotation.z = (rng() - 0.5) * 0.18;
    col.rotation.x = (rng() - 0.5) * 0.18;
  }
  const broken = box(group, M.stone, 6, 0.7, 2.6, 0, 1.4, 0, rng());
  broken.rotation.z = 0.12;
  const label = makeLabel('OLD RUINS', '#e8dcc0');
  label.position.set(0, 9, 0);
  group.add(label);
  return { type: 'ruins', x, z, radius: 18 };
}

// soft radial puff used for volcanic smoke
let puffTex = null;
function getPuffTexture() {
  if (puffTex) return puffTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 3, 64, 64, 62);
  g.addColorStop(0, 'rgba(224,222,218,0.95)');
  g.addColorStop(0.4, 'rgba(160,158,158,0.5)');
  g.addColorStop(1, 'rgba(120,120,126,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  puffTex = new THREE.CanvasTexture(cv);
  return puffTex;
}

function buildVolcano(group, terrain, x, z, rng) {
  const peak = Math.max(0, terrain.heightAt(x, z));
  // the flank rises straight out of the sea floor so the mountain never floats
  group.position.set(x, 0, z);

  const seg = 32, rings = 14;
  const R = 74 + peak * 0.55;
  const H = peak + 82;

  // build the flank as a ring lattice so we can jitter ridges without cracks
  const grid = [];
  const ringRad = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    ringRad.push(R * (1 - 0.78 * t));
  }
  const positions = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const y = H * Math.pow(t, 0.82) - 16 * (1 - t);
    const row = [];
    for (let s = 0; s < seg; s++) {
      const a = (s / seg) * Math.PI * 2;
      const ridge = 1
        + Math.sin(a * 3 + t * 4.5) * 0.09 * (1 - t * 0.4)
        + Math.sin(a * 7 - t * 2.0) * 0.05
        + (rng() - 0.5) * 0.06;
      const rad = ringRad[r] * ridge;
      const vx = Math.cos(a) * rad, vz = Math.sin(a) * rad;
      // never let the flank sink below the terrain it grows out of, or ridges
      // poke through the cone as bright slivers
      const th = terrain.heightAt(x + vx, z + vz);
      const base = r === 0
        ? th - 14.0
        : Math.max(y + (rng() - 0.5) * 1.6 * (1 - t), th + 0.5);
      row.push({ x: vx, y: base, z: vz });
    }
    grid.push(row);
  }

  const verts = [], cols = [], idx = [];
  const colLow = new THREE.Color('#6b5849');
  const colHigh = new THREE.Color('#332a29');
  const ash = new THREE.Color('#867163');
  const grass = new THREE.Color();
  const cTmp = new THREE.Color();
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const c = colLow.clone().lerp(colHigh, t);
    for (let s = 0; s < seg; s++) {
      const p = grid[r][s];
      verts.push(p.x, p.y, p.z);
      // weathered ash streaks and patches so the flank isn't a flat brown
      const ang = (s / seg) * Math.PI * 2;
      const grain = Math.abs(Math.sin(s * 12.9898 + r * 78.233) * 43758.5453) % 1;
      const streak = Math.sin(ang * 9 + t * 11) * 0.5 + Math.sin(ang * 23 - t * 4) * 0.3;
      cTmp.copy(c);
      cTmp.lerp(ash, 0.24 + grain * 0.22 + streak * 0.1);
      // vegetation creeps up the lowest slopes so the cone grows out of the hills
      if (p.y < 34) {
        const gc = terrain.colorAt(x + p.x, z + p.z, p.y, 0.85);
        grass.setRGB(gc[0], gc[1], gc[2]);
        cTmp.lerp(grass, Math.max(0, 1 - p.y / 34) * 0.68);
      }
      cTmp.multiplyScalar(0.9 + grain * 0.16);
      cols.push(cTmp.r, cTmp.g, cTmp.b);
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < seg; s++) {
      const s2 = (s + 1) % seg;
      const a = r * seg + s, b = r * seg + s2;
      const c = (r + 1) * seg + s, d = (r + 1) * seg + s2;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mountainMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.94, metalness: 0.04, flatShading: false,
  });
  const mountain = new THREE.Mesh(geo, mountainMat);
  mountain.castShadow = true; mountain.receiveShadow = true;
  group.add(mountain);
  // props must not be scattered inside the cone footprint or they bristle
  // through the flank as bright shards
  if (terrain.volcanoes && !terrain.volcanoes.some((v) => v.x === x && v.z === z)) {
    terrain.volcanoes.push({ x, z, r: R * 0.97 });
  }

  // Solid caldera floor + boiling magma pool (never hollow)
  const craterR = ringRad[rings];
  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(craterR * 0.88, craterR * 1.15, 14, seg, 2, false),
    M.basaltDark
  );
  wall.position.y = H - 8;
  group.add(wall);

  const lavaMat = new THREE.MeshStandardMaterial({
    color: '#ff6a24', emissive: '#ff3300', emissiveIntensity: 2.8, roughness: 0.35, flatShading: false,
  });
  const pool = new THREE.Mesh(new THREE.CircleGeometry(craterR * 0.84, seg), lavaMat);
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = H - 0.9;
  group.add(pool);

  // Craggy caldera rim boulders
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + rng() * 0.3;
    const crag = new THREE.Mesh(new THREE.DodecahedronGeometry(2.8 + rng() * 2.5, 1), M.basaltDark);
    crag.scale.set(1.3, 0.8 + rng() * 0.7, 1.1);
    crag.position.set(Math.cos(a) * craterR * 0.96, H + 0.4, Math.sin(a) * craterR * 0.96);
    crag.rotation.set(rng() * 2, rng() * 2, rng() * 2);
    crag.castShadow = true; crag.receiveShadow = true;
    group.add(crag);
  }

  // glowing crater rim, visible from below as a hot outline
  const rimMat = new THREE.MeshBasicMaterial({
    color: '#ff5a14', transparent: true, opacity: 0.85, depthWrite: false,
  });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(craterR * 1.04, Math.max(1.2, craterR * 0.055), 6, 28), rimMat);
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = H - 0.6;
  group.add(rim);

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(craterR * 0.48, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), lavaMat
  );
  dome.scale.y = 0.35;
  dome.position.y = H - 6.5;
  group.add(dome);

  // glowing lava runs down the flank
  const up = new THREE.Vector3(0, 1, 0);
  const flowCount = 3 + ((rng() * 2) | 0);
  for (let i = 0; i < flowCount; i++) {
    const a = rng() * Math.PI * 2;
    const t0 = 0.94, t1 = 0.28 + rng() * 0.22;
    const rad0 = ringRad[Math.round(rings * t0)] || craterR;
    const rad1 = ringRad[Math.round(rings * t1)] || R * 0.6;
    const p0 = new THREE.Vector3(Math.cos(a) * rad0 * 1.02, H * Math.pow(t0, 0.82) - 16 * (1 - t0), Math.sin(a) * rad0 * 1.02);
    const p1 = new THREE.Vector3(Math.cos(a) * rad1 * 1.02, H * Math.pow(t1, 0.82) - 16 * (1 - t1), Math.sin(a) * rad1 * 1.02);
    const dir = p1.clone().sub(p0);
    const len = dir.length();
    const flow = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 1.55, len, 6), lavaMat);
    flow.position.copy(p0).add(p1).multiplyScalar(0.5);
    flow.quaternion.setFromUnitVectors(up, dir.normalize());
    flow.scale.z = 0.34;
    group.add(flow);
    const blob = new THREE.Mesh(G.sphere, lavaMat);
    blob.scale.set(2.1, 0.75, 2.1);
    blob.position.copy(p1);
    group.add(blob);
  }

  // dark outcrops break up the smooth flank
  for (let i = 0; i < 16; i++) {
    const t = 0.14 + rng() * 0.68;
    const a = rng() * Math.PI * 2;
    const rr = R * (1 - 0.78 * t) * 1.01;
    const y = H * Math.pow(t, 0.82) - 16 * (1 - t);
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), M.basalt);
    rock.scale.set(2.5 + rng() * 4.5, 2 + rng() * 3.5, 2.5 + rng() * 4.5);
    rock.position.set(Math.cos(a) * rr, y, Math.sin(a) * rr);
    rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
    rock.castShadow = true; rock.receiveShadow = true;
    group.add(rock);
  }

  // volcanic glow is emissive geometry + smoke; no dynamic PointLight

  // smoke column
  const puffs = [];
  const smokeTex = getPuffTexture();
  for (let i = 0; i < 7; i++) {
    const sm = new THREE.SpriteMaterial({
      map: smokeTex, transparent: true, opacity: 0, depthWrite: false, color: '#b9b4ae', fog: true,
    });
    const sp = new THREE.Sprite(sm);
    sp.position.set(0, H, 0);
    group.add(sp);
    puffs.push({ sp, phase: i / 7 });
  }

  // embers
  const emberMat = new THREE.MeshBasicMaterial({ color: '#ffb066', transparent: true, opacity: 0.9 });
  const embers = [];
  for (let i = 0; i < 22; i++) {
    const em = new THREE.Mesh(G.sphere, emberMat);
    em.scale.setScalar(0.5 + rng() * 0.7);
    group.add(em);
    embers.push({
      m: em, phase: rng(),
      a: rng() * Math.PI * 2,
      r: rng() * craterR * 0.8,
      speed: 0.08 + rng() * 0.11,
      drift: (rng() - 0.5) * 2.2,
    });
  }

  group.userData.animated = (t) => {
    glow.intensity = 34 + Math.sin(t * 2.3) * 9 + Math.sin(t * 5.7) * 4;
    lavaMat.emissiveIntensity = 2.3 + Math.sin(t * 1.6) * 0.45;
    rimMat.opacity = 0.68 + Math.sin(t * 1.9) * 0.2;
    for (let i = 0; i < puffs.length; i++) {
      const { sp, phase } = puffs[i];
      const p = (t * 0.055 + phase) % 1;
      sp.position.set(
        Math.sin(t * 0.4 + phase * 6) * (5 + p * 16),
        H + 3 + p * p * 42,
        Math.cos(t * 0.33 + phase * 5) * (4 + p * 12)
      );
      const sc = 10 + p * 34;
      sp.scale.set(sc, sc, 1);
      sp.material.opacity = Math.sin(Math.PI * Math.min(1, p * 1.15)) * 0.55;
    }
    for (let i = 0; i < embers.length; i++) {
      const e = embers[i];
      const p = (t * e.speed + e.phase) % 1;
      const a = e.a + t * 0.25;
      e.m.position.set(
        Math.cos(a) * e.r * (1 + p * 0.6) + e.drift * p,
        H - 6 + p * (18 + e.r),
        Math.sin(a) * e.r * (1 + p * 0.6)
      );
      e.m.scale.setScalar((0.4 + (1 - p) * 0.7) * (1 - p * 0.3));
      e.m.visible = p < 0.92;
    }
  };

  const label = makeLabel('VOLCANO', '#ffb98a');
  label.position.set(0, H + 26, 0);
  group.add(label);
  return { type: 'volcano', x, z, radius: 90 };
}

function makeWorldTreeBarkTexture() {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 512;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#4a3120';
  ctx.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 180; i++) {
    const x = (i * 37) % 256;
    const w = 2 + (i % 5);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(28,18,10,0.45)' : i % 3 === 1 ? 'rgba(92,66,44,0.35)' : 'rgba(48,74,34,0.22)';
    ctx.fillRect(x, 0, w, 512);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeLeafClusterTexture() {
  const s = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, s, s);
  let seed = 0x1234567;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  // Twigs
  ctx.strokeStyle = '#3f2b1c';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(s / 2, s); ctx.lineTo(s / 2, s * 0.25); ctx.stroke();
  for (let i = 0; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo(s / 2, s * (0.35 + i * 0.07));
    ctx.lineTo(s * (0.2 + rnd() * 0.6), s * (0.15 + i * 0.07));
    ctx.stroke();
  }
  // 140 individual overlapping leaves
  for (let i = 0; i < 140; i++) {
    const ang = rnd() * Math.PI * 2;
    const rad = Math.pow(rnd(), 0.6) * (s * 0.42);
    const lx = s / 2 + Math.cos(ang) * rad;
    const ly = s * 0.48 + Math.sin(ang) * rad * 0.9;
    const g = 90 + (rnd() * 85) | 0;
    const r = 28 + (rnd() * 40) | 0;
    const b = 22 + (rnd() * 28) | 0;
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rnd() * Math.PI * 2);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, 12 + rnd() * 10, 5 + rnd() * 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildWorldTree(group, terrain, x, z, rng) {
  const gy = terrain.heightAt(x, z);
  group.position.set(x, gy - 6, z);

  const barkTex = makeWorldTreeBarkTexture();
  const leafTex = makeLeafClusterTexture();
  const barkMat = new THREE.MeshStandardMaterial({ map: barkTex, roughness: 0.94 });
  const rootMat = new THREE.MeshStandardMaterial({ map: barkTex, color: '#8a7a6e', roughness: 0.96 });
  const leafMat = new THREE.MeshStandardMaterial({
    map: leafTex, alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.82,
  });
  const vineMat = new THREE.MeshStandardMaterial({
    color: '#7cffea', emissive: '#2be8c8', emissiveIntensity: 1.5, roughness: 0.4,
  });

  // High-res fluted organic trunk (170m tall)
  const trunkGeo = new THREE.CylinderGeometry(8.5, 24, 155, 24, 14);
  const tPos = trunkGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const vx = tPos.getX(i), vy = tPos.getY(i), vz = tPos.getZ(i);
    const a = Math.atan2(vz, vx);
    const t = (vy + 77.5) / 155;
    const flute = 1 + Math.sin(a * 7 + t * 2.5) * 0.14 * (1 - t * 0.6) + Math.cos(a * 13 - t * 4) * 0.05;
    tPos.setX(i, vx * flute + Math.sin(t * 3.1) * 2.5);
    tPos.setZ(i, vz * flute + Math.cos(t * 2.7) * 2.0);
  }
  trunkGeo.computeVertexNormals();
  const trunk = new THREE.Mesh(trunkGeo, barkMat);
  trunk.position.y = 76;
  trunk.castShadow = true; trunk.receiveShadow = true;
  group.add(trunk);

  // Massive organic buttress roots curving into the earth
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + rng() * 0.2;
    const rLen = 46 + rng() * 18;
    const root = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 6.8, rLen, 12, 6), rootMat);
    root.position.set(Math.cos(a) * 22, 16, Math.sin(a) * 22);
    root.rotation.z = -Math.cos(a) * 0.68;
    root.rotation.x = Math.sin(a) * 0.68;
    root.castShadow = true; root.receiveShadow = true;
    group.add(root);
  }

  // Instanced alpha-cutout leaf cluster cards (650+ multi-height asymmetric canopy clusters)
  const cardGeo = new THREE.PlaneGeometry(24, 24);
  const leafTransforms = [];
  const leafColors = [];
  const dummy = new THREE.Object3D();
  const cPalette = [new THREE.Color('#2d6e35'), new THREE.Color('#3b863e'), new THREE.Color('#4ca046'), new THREE.Color('#64ab42')];

  for (let tier = 0; tier < 5; tier++) {
    const ty = 52 + tier * 27;
    const boughs = 5 + tier * 2;
    for (let i = 0; i < boughs; i++) {
      const a = (i / boughs) * Math.PI * 2 + tier * 0.72 + (rng() - 0.5) * 0.35;
      const reach = 26 + Math.sin(tier * 0.9 + 0.4) * 24 + rng() * 18;
      const bough = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 3.4, reach, 10), barkMat);
      bough.position.set(Math.cos(a) * reach * 0.45, ty, Math.sin(a) * reach * 0.45);
      bough.rotation.z = -Math.cos(a) * (1.0 + rng() * 0.25);
      bough.rotation.x = Math.sin(a) * (1.0 + rng() * 0.25);
      bough.castShadow = true;
      group.add(bough);

      // Scatter 16 angled leaf-card clusters along & around each bough
      for (let k = 0; k < 16; k++) {
        const offA = a + (rng() - 0.5) * 0.75;
        const offR = reach * (0.45 + rng() * 0.65);
        dummy.position.set(Math.cos(offA) * offR, ty + 3 + (rng() - 0.3) * 20, Math.sin(offA) * offR);
        dummy.rotation.set((rng() - 0.5) * 1.1, rng() * Math.PI * 2, (rng() - 0.5) * 1.1);
        const sc = 0.75 + rng() * 0.95;
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        leafTransforms.push(dummy.matrix.clone());
        leafColors.push(cPalette[(i + k + tier) % cPalette.length]);
      }

      if (i % 2 === 0 && tier >= 2) {
        const vine = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.05, 24 + rng() * 18, 6), vineMat);
        vine.position.set(Math.cos(a) * reach * 0.84, ty - 14, Math.sin(a) * reach * 0.84);
        group.add(vine);
      }
    }
  }

  // Asymmetric irregular crown dome
  for (let i = 0; i < 65; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.pow(rng(), 0.65) * 44;
    dummy.position.set(Math.cos(a) * r, 165 + rng() * 34, Math.sin(a) * r);
    dummy.rotation.set((rng() - 0.5) * 1.0, rng() * Math.PI * 2, (rng() - 0.5) * 1.0);
    dummy.scale.setScalar(0.95 + rng() * 1.05);
    dummy.updateMatrix();
    leafTransforms.push(dummy.matrix.clone());
    leafColors.push(cPalette[i % cPalette.length]);
  }

  const leafInst = new THREE.InstancedMesh(cardGeo, leafMat, leafTransforms.length);
  leafInst.castShadow = true;
  leafInst.receiveShadow = true;
  for (let i = 0; i < leafTransforms.length; i++) {
    leafInst.setMatrixAt(i, leafTransforms[i]);
    leafInst.setColorAt(i, leafColors[i]);
  }
  leafInst.instanceMatrix.needsUpdate = true;
  if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
  group.add(leafInst);

  const label = makeLabel('ELBAF WORLD TREE', '#b6ffcf');
  label.position.set(0, 210, 0);
  group.add(label);

  return {
    type: 'worldtree', x, z, radius: 24,
    thermal: { x, z, r: 90, lift: 19 },
  };
}

function buildSeaStacks(group, terrain, x, z, rng) {
  group.position.set(x, 0, z);
  const count = 4 + ((rng() * 4) | 0);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rng() * 0.7;
    const r = 4 + rng() * 20;
    const px = Math.cos(a) * r, pz = Math.sin(a) * r;
    const floor = terrain.heightAt(x + px, z + pz);
    if (floor > -1.5) continue;
    const top = 5 + rng() * 18;
    const height = top - floor + 4;
    const g = new THREE.DodecahedronGeometry(1, 0);
    g.scale(2.6 + rng() * 4.5, height * 0.5, 2.2 + rng() * 3.6);
    const m = new THREE.Mesh(g, M.basalt);
    m.position.set(px, floor + height * 0.5 - 2, pz);
    m.rotation.set((rng() - 0.5) * 0.2, rng() * Math.PI, (rng() - 0.5) * 0.2);
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
  }
  // low foamy rocks at the waterline
  for (let i = 0; i < 3; i++) {
    const a = rng() * Math.PI * 2;
    const px = Math.cos(a) * (12 + rng() * 16);
    const pz = Math.sin(a) * (12 + rng() * 16);
    const m = new THREE.Mesh(G.sphere, M.basaltDark);
    m.scale.set(2.4 + rng() * 2, 1.3 + rng() * 0.8, 2.2 + rng() * 2);
    m.position.set(px, 0.1, pz);
    group.add(m);
  }
  const label = makeLabel('SEA STACKS', '#cfe6ea');
  label.position.set(0, 22, 0);
  group.add(label);
  return { type: 'stacks', x, z, radius: 26 };
}

// ---------- manager ----------

export class Landmarks {
  constructor(scene, terrain, kit = null) {
    this.scene = scene;
    this.terrain = terrain;
    this.kit = kit;
    this.cells = new Map();       // built cell groups
    this.defs = new Map();        // cell -> landmark definition (persistent)
    this.docks = new Map();       // key -> dock definition (persistent)
    this.group = new THREE.Group();
    this.group.name = 'landmarks';
    scene.add(this.group);
    this.time = 0;
    this.active = [];
  }

  key(cx, cz) { return cx + ',' + cz; }

  cellOf(x, z) { return [Math.floor(x / CELL), Math.floor(z / CELL)]; }

  // deterministic roll for a cell
  rollCell(cx, cz) {
    const key = this.key(cx, cz);
    if (this.defs.has(key)) return this.defs.get(key);
    const rng = mulberry32(((cx * 374761393) ^ (cz * 668265263) ^ 0x51ed270b) >>> 0);
    const roll = rng();
    const centerX = (cx + 0.5) * CELL;
    const centerZ = (cz + 0.5) * CELL;
    let def = null;

    // Look for a coastal spot (for docks and lighthouses)
    const coast = this.findCoast(rng, centerX, centerZ);
    if (coast && roll < 0.52) {
      const isDock = roll < 0.36;
      def = isDock
        ? { type: 'dock', x: coast.x, z: coast.z, dir: coast.dir }
        : { type: 'lighthouse', x: coast.x, z: coast.z };
    } else if (roll < 0.60) {
      const spot = this.findFlat(rng, centerX, centerZ, 6, 80);
      if (spot) def = { type: 'ruins', x: spot.x, z: spot.z };
    } else if (roll < 0.67) {
      // Caves sit on mid-elevation slopes, set back from the shore.
      const spot = this.findFlat(rng, centerX, centerZ, 12, 95);
      if (spot && this.terrain.coastDistance(spot.x, spot.z) > 260) def = { type: 'cave', x: spot.x, z: spot.z };
    } else if (roll < 0.78) {
      const spot = this.findFlat(rng, centerX, centerZ, 4, 70);
      if (spot) def = { type: 'village', x: spot.x, z: spot.z };
    } else if (roll < 0.88) {
      const spot = this.findFlat(rng, centerX, centerZ, 10, 90);
      if (spot) def = { type: 'dungeon', x: spot.x, z: spot.z };
    } else if (roll < 0.94) {
      const spot = this.findShallow(rng, centerX, centerZ);
      if (spot) def = { type: 'stacks', x: spot.x, z: spot.z };
    } else {
      const spot = this.findFlat(rng, centerX, centerZ, 3, 80);
      if (spot) def = { type: 'ruins', x: spot.x, z: spot.z };
    }
    if (!def) {
      const spot = this.findFlat(rng, centerX, centerZ, 2, 110);
      if (spot) def = { type: 'ruins', x: spot.x, z: spot.z };
    }
    if (def) {
      def.cell = key;
      def.name = this.nameFor(def);
      this.defs.set(key, def);
      if (def.type === 'dock') {
        const seaward = { x: def.x + def.dir.x * 20, z: def.z + def.dir.z * 20 };
        def.seaward = seaward;
        this.docks.set(key, def);
      }
    } else {
      this.defs.set(key, null);
    }
    return def;
  }

  nameFor(def) {
    const A = ['Gull', 'Salt', 'Amber', 'Coral', 'Mist', 'Drift', 'Harbor', 'Lantern', 'Willow', 'Copper', 'North', 'Tide'];
    const B = ['Reach', 'Haven', 'Point', 'Cove', 'Rest', 'Bay', 'Landing', 'Shoal', 'Watch', 'Moor'];
    const rng = mulberry32((def.x * 31 + def.z * 17) | 0);
    const n = A[(rng() * A.length) | 0] + ' ' + B[(rng() * B.length) | 0];
    if (def.type === 'dock') return n + ' Dock';
    if (def.type === 'lighthouse') return n + ' Light';
    if (def.type === 'village') return n + ' Village';
    if (def.type === 'dungeon') return n + ' Vault';
    if (def.type === 'volcano') return n + ' Peak';
    if (def.type === 'stacks') return n + ' Stacks';
    if (def.type === 'cave') return n + ' Cavern';
    return n + ' Ruins';
  }

  findCoast(rng, cx, cz) {
    let best = null;
    for (let i = 0; i < 46; i++) {
      const x = cx + (rng() - 0.5) * CELL * 0.86;
      const z = cz + (rng() - 0.5) * CELL * 0.86;
      const h = this.terrain.heightAt(x, z);
      if (h < 1.2 || h > 8) continue;
      // find the direction with the deepest water nearby
      let bestDir = null, bestDepth = 999;
      for (let a = 0; a < 12; a++) {
        const ang = (a / 12) * Math.PI * 2;
        const dx = Math.cos(ang), dz = Math.sin(ang);
        const hh = this.terrain.heightAt(x + dx * 62, z + dz * 62);
        if (hh < bestDepth) { bestDepth = hh; bestDir = { x: dx, z: dz }; }
      }
      if (bestDepth < -4.5) {
        const score = -bestDepth - Math.abs(h - 2.2) * 2;
        if (!best || score > best.score) best = { x, z, h, dir: bestDir, score };
      }
    }
    return best;
  }

  findFlat(rng, cx, cz, minH, maxH) {
    let best = null;
    for (let i = 0; i < 34; i++) {
      const x = cx + (rng() - 0.5) * CELL * 0.8;
      const z = cz + (rng() - 0.5) * CELL * 0.8;
      const h = this.terrain.heightAt(x, z);
      if (h < minH || h > maxH) continue;
      const n = this.terrain.normalAt(x, z, 2.5);
      if (n.y < 0.93) continue;
      if (!best || h < best.h) best = { x, z, h };
    }
    return best;
  }

  findPeak(rng, cx, cz, minH) {
    let best = null;
    for (let i = 0; i < 40; i++) {
      const x = cx + (rng() - 0.5) * CELL * 0.8;
      const z = cz + (rng() - 0.5) * CELL * 0.8;
      const h = this.terrain.heightAt(x, z);
      if (h < minH) continue;
      const n = this.terrain.normalAt(x, z, 4);
      if (n.y < 0.7) continue;
      if (!best || h > best.h) best = { x, z, h };
    }
    return best;
  }

  findShallow(rng, cx, cz) {
    let best = null;
    for (let i = 0; i < 30; i++) {
      const x = cx + (rng() - 0.5) * CELL * 0.9;
      const z = cz + (rng() - 0.5) * CELL * 0.9;
      const h = this.terrain.heightAt(x, z);
      if (h > -2.5 || h < -22) continue;
      const score = Math.abs(h + 9);
      if (!best || score < best.score) best = { x, z, h, score };
    }
    return best;
  }

  // Put a colossal World Tree (Elbaf-style) on nearby high land so it anchors the horizon.
  plantWorldTreeNear(pos) {
    const [pcx, pcz] = this.cellOf(pos.x, pos.z);
    for (let ring = 1; ring <= 2; ring++) {
      for (let dz = -ring; dz <= ring; dz++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          const cx = pcx + dx, cz = pcz + dz;
          const key = this.key(cx, cz);
          if (this.defs.has(key)) continue;
          const rng = mulberry32(((cx * 2654435761) ^ (cz * 2246822519) ^ 0x1337beef) >>> 0);
          const spot = this.findPeak(rng, (cx + 0.5) * CELL, (cz + 0.5) * CELL, 12);
          if (!spot) continue;
          const def = { type: 'worldtree', x: spot.x, z: spot.z, cell: key };
          def.name = 'Elbaf World Tree';
          this.defs.set(key, def);
          return def;
        }
      }
    }
    return null;
  }

  // Put a volcano in an unrolled nearby cell so there is always one on the skyline.
  plantVolcanoNear(pos) {
    const [pcx, pcz] = this.cellOf(pos.x, pos.z);
    for (let ring = 1; ring <= 2; ring++) {
      for (let dz = -ring; dz <= ring; dz++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          const cx = pcx + dx, cz = pcz + dz;
          const key = this.key(cx, cz);
          if (this.defs.has(key)) continue;
          const rng = mulberry32(((cx * 374761393) ^ (cz * 668265263) ^ 0x51ed270b) >>> 0);
          const spot = this.findPeak(rng, (cx + 0.5) * CELL, (cz + 0.5) * CELL, 14);
          if (!spot) continue;
          const def = { type: 'volcano', x: spot.x, z: spot.z, cell: key };
          def.name = this.nameFor(def);
          this.defs.set(key, def);
          return def;
        }
      }
    }
    return null;
  }

  ensureAround(pos, radiusCells = 2) {
    const [pcx, pcz] = this.cellOf(pos.x, pos.z);
    for (let dz = -radiusCells; dz <= radiusCells; dz++) {
      for (let dx = -radiusCells; dx <= radiusCells; dx++) {
        const cx = pcx + dx, cz = pcz + dz;
        const key = this.key(cx, cz);
        if (this.cells.has(key)) continue;
        const def = this.rollCell(cx, cz);
        if (!def) { this.cells.set(key, null); continue; }
        this.spawn(def, key);
      }
    }
    // unload far cells
    for (const [key, entry] of this.cells) {
      if (!entry) continue;
      const [cx, cz] = key.split(',').map(Number);
      if (Math.abs(cx - pcx) > radiusCells + 2 || Math.abs(cz - pcz) > radiusCells + 2) {
        this.group.remove(entry.group);
        this.active = this.active.filter((a) => a.entry !== entry);
        this.cells.delete(key);
      }
    }
  }

  spawn(def, key) {
    const group = new THREE.Group();
    let info;
    const rng = mulberry32((def.x * 7919 + def.z * 104729) | 0);
    switch (def.type) {
      case 'dock': info = buildDock(group, this.terrain, def.x, def.z, def.dir, rng); break;
      case 'village': info = buildVillage(group, this.terrain, def.x, def.z, rng, this.kit); break;
      case 'lighthouse': info = buildLighthouse(group, this.terrain, def.x, def.z, rng); break;
      case 'dungeon': info = buildDungeon(group, this.terrain, def.x, def.z, rng); break;
      case 'cave': info = buildCave(group, this.terrain, def.x, def.z, rng); break;
      case 'worldtree': info = buildWorldTree(group, this.terrain, def.x, def.z, rng); break;
      case 'stacks': info = buildSeaStacks(group, this.terrain, def.x, def.z, rng); break;
      default: info = buildRuins(group, this.terrain, def.x, def.z, rng); break;
    }
    // Sky Rings / Thermal Updrafts for Paper Plane flight
    if (info && (info.type === 'volcano' || info.type === 'stacks' || info.type === 'lighthouse' || info.type === 'worldtree')) {
      const ringGeo = new THREE.TorusGeometry(8.5, 0.42, 8, 24);
      const ringMat = new THREE.MeshStandardMaterial({
        color: '#88f0ff', emissive: '#44d8ff', emissiveIntensity: 1.8, roughness: 0.25,
      });
      const skyRing = new THREE.Mesh(ringGeo, ringMat);
      const baseH = this.terrain.heightAt(def.x, def.z);
      const ringY = Math.max(baseH, 0) + (info.type === 'worldtree' ? 195 : info.type === 'volcano' ? 75 : 42);
      skyRing.position.set(def.x, ringY, def.z);
      skyRing.rotation.y = rng() * Math.PI;
      group.add(skyRing);
      info.skyRing = { x: def.x, y: ringY, z: def.z, r: 9.5, mesh: skyRing, cooldown: 0 };
      if (!info.thermal) {
        info.thermal = { x: def.x, z: def.z, r: info.type === 'volcano' ? 65 : 38, lift: info.type === 'volcano' ? 16 : 9 };
      }
    }

    const entry = { def, group, info, key };
    this.group.add(group);
    this.cells.set(key, entry);
    this.active.push(entry);
    return entry;
  }

  // Public world-object registry for quests
  getDocks() {
    return [...this.docks.values()];
  }

  nearestDock(pos, excludeKey = null) {
    let best = null, bestD = Infinity;
    for (const [key, d] of this.docks) {
      if (key === excludeKey) continue;
      const sx = d.seaward ? d.seaward.x : d.x;
      const sz = d.seaward ? d.seaward.z : d.z;
      const dd = (sx - pos.x) ** 2 + (sz - pos.z) ** 2;
      if (dd < bestD) { bestD = dd; best = d; }
    }
    return best;
  }

  // solid landmark volumes (visual meshes are not physics meshes)
  collidersNear(x, z, out = []) {
    for (const entry of this.active) {
      const inf = entry.info;
      if (!inf) continue;
      if (inf.type === 'village' && inf.houses) {
        for (const hs of inf.houses) {
          const ax = Math.abs(x - hs.x), az = Math.abs(z - hs.z);
          if (ax > hs.r + 5 || az > hs.r + 5) continue;
          out.push({ x: hs.x, z: hs.z, r: hs.r, y: this.terrain.heightAt(hs.x, hs.z), h: 8.5, type: 'house' });
        }
        continue;
      }
      let r = 0, h = 10;
      switch (inf.type) {
        case 'lighthouse': r = 4.2; h = 26; break;
        case 'dungeon': r = 8.5; h = 14; break;
        case 'cave': r = 9.5; h = 11; break;
        case 'village': r = 6.5; h = 7; break;
        case 'ruins': r = 4.5; h = 7; break;
        case 'stacks': r = 9; h = 46; break;
        case 'volcano': r = 56; h = 110; break;
        case 'worldtree': r = 22; h = 165; break;
        default: continue; // docks are left open for mooring
      }
      const ax = Math.abs(x - inf.x), az = Math.abs(z - inf.z);
      if (ax > r + 5 || az > r + 5) continue;
      const gy = this.terrain.heightAt(inf.x, inf.z);
      out.push({ x: inf.x, z: inf.z, r, y: gy, h, type: inf.type });
    }
    return out;
  }

  // Closest interactable within radius. Returns { def, entry, distance }.
  interactNear(pos, maxDist = 9) {
    let best = null, bestD = maxDist * maxDist;
    for (const entry of this.active) {
      if (!entry) continue;
      const d = entry.def;
      const dx = d.x - pos.x, dz = d.z - pos.z;
      const dd = dx * dx + dz * dz;
      if (dd < bestD) { bestD = dd; best = entry; }
    }
    return best ? { entry: best, def: best.def, distance: Math.sqrt(bestD) } : null;
  }

  // Thermal updrafts (volcanoes, sea stacks, lighthouses) for Paper Plane lift
  getThermalAt(x, z) {
    let lift = 0;
    for (const entry of this.active) {
      const th = entry.info && entry.info.thermal;
      if (!th) continue;
      const d = Math.hypot(x - th.x, z - th.z);
      if (d < th.r) lift += th.lift * (1 - d / th.r);
    }
    return lift;
  }

  checkSkyRings(pos, dt) {
    let hit = 0;
    for (const entry of this.active) {
      const sr = entry.info && entry.info.skyRing;
      if (!sr) continue;
      if (sr.cooldown > 0) { sr.cooldown -= dt; sr.mesh.visible = sr.cooldown <= 0; continue; }
      sr.mesh.rotation.y += dt * 0.6;
      const d = Math.hypot(pos.x - sr.x, pos.y - sr.y, pos.z - sr.z);
      if (d < sr.r) {
        sr.cooldown = 25;
        sr.mesh.visible = false;
        hit += 50;
      }
    }
    return hit;
  }

  update(dt, time, playerPos) {
    this.time = time;
    if (!this._lastCellCheck || (this.time - this._lastCellCheck) > 1.2) {
      this.ensureAround(playerPos, 2);
      this._lastCellCheck = this.time;
    }
    for (const entry of this.active) {
      const anim = entry.group.userData.animated;
      if (anim) anim(time);
    }
  }
}
