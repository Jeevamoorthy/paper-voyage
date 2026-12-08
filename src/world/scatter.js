import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BIOMES } from './terrain.js';
import { mulberry32, clamp } from '../core/noise.js';

// ---------- geometry factories ----------

function paint(geo, hex, jitter = 0.06, seed = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  const rng = mulberry32(seed);
  for (let i = 0; i < n; i++) {
    const v = 1 + (rng() - 0.5) * jitter * 2;
    arr[i * 3] = c.r * v;
    arr[i * 3 + 1] = c.g * v;
    arr[i * 3 + 2] = c.b * v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

function mergeColored(parts) {
  const geo = mergeGeometries(parts, false);
  geo.computeVertexNormals();
  return geo;
}

function makePine(snowy = false) {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.14, 0.3, 2.6, 6);
  trunk.translate(0, 1.3, 0);
  parts.push(paint(trunk, '#54412c', 0.12, 3));
  const cols = snowy
    ? ['#2b4a3c', '#3b5e4b', '#4a7058', '#dbe6ea']
    : ['#2c5630', '#35653a', '#417a44', '#4b8a4d'];
  const tiers = snowy ? 4 : 3;
  let y = 2.0;
  for (let i = 0; i < tiers; i++) {
    const r = (1.85 - i * 0.42) * (0.94 + Math.sin(i * 2.1) * 0.08);
    const h = 2.3 - i * 0.28;
    const cone = new THREE.ConeGeometry(r, h, 7);
    cone.translate(0, y + h * 0.5, 0);
    parts.push(paint(cone, cols[i], 0.13, 10 + i));
    // snow-laden tips
    if (snowy) {
      const cap = new THREE.ConeGeometry(r * 0.72, h * 0.42, 7);
      cap.translate(0, y + h * 0.72, 0);
      parts.push(paint(cap, '#eef4f7', 0.08, 20 + i));
    }
    y += h * 0.5;
  }
  return mergeColored(parts);
}

function makeBroadleaf(autumnHint = false) {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.18, 0.36, 3.2, 6);
  trunk.translate(0, 1.6, 0);
  parts.push(paint(trunk, '#5a4530', 0.12, 5));
  const branch = new THREE.CylinderGeometry(0.09, 0.16, 1.6, 5);
  branch.rotateZ(0.6);
  branch.translate(0.55, 3.1, 0.1);
  parts.push(paint(branch, '#5a4530', 0.12, 6));
  const branch2 = branch.clone();
  branch2.rotateY(2.2);
  parts.push(paint(branch2, '#5a4530', 0.12, 7));
  const blobs = [
    [0, 4.2, 0, 1.75], [-1.15, 3.7, 0.4, 1.2], [1.1, 3.8, -0.35, 1.25],
    [0.3, 5.0, 0.45, 1.1], [-0.4, 4.6, -0.6, 1.0],
  ];
  const cols = autumnHint
    ? ['#b7782e', '#c98d39', '#9a6428', '#d8a94e', '#a86c2c']
    : ['#47782f', '#528a38', '#3c6a2c', '#5d9640', '#417a33'];
  blobs.forEach((b, i) => {
    const g = new THREE.IcosahedronGeometry(b[3], 0);
    g.scale(1, 0.88, 1);
    g.translate(b[0], b[1], b[2]);
    parts.push(paint(g, cols[i % cols.length], 0.17, 20 + i));
  });
  return mergeColored(parts);
}

function makeGiantTree() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.55, 1.15, 7.5, 8);
  trunk.translate(0, 3.75, 0);
  parts.push(paint(trunk, '#4d3b2a', 0.1, 201));
  // buttress roots
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const root = new THREE.ConeGeometry(0.42, 2.6, 5);
    root.rotateZ(Math.PI * 0.34);
    root.rotateY(a);
    root.translate(Math.cos(a) * 0.9, 0.8, Math.sin(a) * 0.9);
    parts.push(paint(root, '#4d3b2a', 0.1, 202 + i));
  }
  const canopy = [
    [0, 7.8, 0, 3.1], [-2.2, 7.0, 1.0, 2.2], [2.3, 7.2, -0.8, 2.3],
    [0.4, 9.4, 0.6, 2.0], [-1.2, 8.6, -1.6, 1.8],
  ];
  const cols = ['#2f6b34', '#3a7b3c', '#27602e', '#468a44', '#35733a'];
  canopy.forEach((b, i) => {
    const g = new THREE.IcosahedronGeometry(b[3], 1);
    g.scale(1, 0.72, 1);
    g.translate(b[0], b[1], b[2]);
    parts.push(paint(g, cols[i % cols.length], 0.15, 210 + i));
  });
  return mergeColored(parts);
}

// A tapered, drooping palm frond lying along +X with a raised midrib.
function makeFrond(len = 3.1, width = 0.9, droop = 0.9, segs = 5) {
  const pos = [];
  const idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const x = t * len;
    const y = -droop * t * t;
    const w = width * 0.5 * Math.pow(1 - t, 0.7) + 0.02;
    pos.push(x, y, -w, x, y + 0.1 * (1 - t), 0, x, y, w);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 3, b = a + 3;
    idx.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const uv = [];
  for (let i = 0; i <= segs; i++) uv.push(i / segs, 0, i / segs, 0.5, i / segs, 1);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function makePalmFrondTexture() {
  const w = 192, h = 384;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  const rnd = (() => {
    let s = 0x5eed1234;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  })();
  // Leaflets are filled tapering blades, not hairlines: thin strokes made the
  // card read as a dried fern instead of a palm frond.
  const pairs = 54;
  for (let i = 0; i < pairs; i++) {
    const t = i / pairs;
    const y = h - 6 - t * (h - 16);
    const spread = Math.sin(Math.min(1, t * 1.06) * Math.PI * 0.94) * (w * 0.48);
    const rise = 12 + (1 - t) * 16;
    const g = 122 + rnd() * 62;
    const r = 34 + rnd() * 40;
    const b = 26 + rnd() * 30;
    ctx.fillStyle = `rgba(${r | 0},${g | 0},${b | 0},${0.92 + rnd() * 0.08})`;
    for (const sgn of [-1, 1]) {
      const tipX = w * 0.5 + sgn * spread;
      const tipY = y - rise;
      const mx = w * 0.5 + sgn * spread * 0.45;
      const my = y - rise * 0.35;
      const baseW = 2.2 + (1 - t) * 1.6;
      ctx.beginPath();
      ctx.moveTo(w * 0.5, y - baseW);
      ctx.quadraticCurveTo(mx, my - baseW * 0.7, tipX, tipY);
      ctx.quadraticCurveTo(mx, my + baseW * 0.5, w * 0.5, y + baseW);
      ctx.closePath();
      ctx.fill();
    }
  }
  // central rib
  const rib = ctx.createLinearGradient(0, h, 0, 0);
  rib.addColorStop(0, 'rgba(104,80,46,1)');
  rib.addColorStop(0.72, 'rgba(120,100,58,1)');
  rib.addColorStop(1, 'rgba(92,104,48,1)');
  ctx.strokeStyle = rib;
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h);
  ctx.quadraticCurveTo(w * 0.5 + 3, h * 0.5, w * 0.5, 8);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makePalmParts() {
  // ---- trunk: curved, ringed, tapering ------------------------------------
  const trunkParts = [];
  const N = 9;
  for (let i = 0; i < N; i++) {
    const t = i / N;
    const r0 = 0.24 - t * 0.08;
    const r1 = 0.24 - (t + 1 / N) * 0.08;
    const seg = new THREE.CylinderGeometry(r1, r0, 0.98, 7, 1);
    seg.translate(t * t * 0.62, 0.49 + i * 0.94, 0);
    trunkParts.push(paint(seg, i % 2 ? '#6f573b' : '#7b6142', 0.12, 30 + i));
  }
  const crownX = 0.62, crownY = N * 0.94 - 0.1;
  const crown = new THREE.SphereGeometry(0.34, 7, 5);
  crown.scale(1.1, 0.8, 1.1);
  crown.translate(crownX, crownY, 0);
  trunkParts.push(paint(crown, '#6b5338', 0.1, 44));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const nut = new THREE.SphereGeometry(0.16, 5, 4);
    nut.translate(crownX + Math.cos(a) * 0.26, crownY - 0.32, Math.sin(a) * 0.26);
    trunkParts.push(paint(nut, i % 2 ? '#6d5a2c' : '#7c6733', 0.1, 50 + i));
  }
  const trunk = mergeColored(trunkParts);

  // ---- fronds: curved alpha cards -----------------------------------------
  const fronds = [];
  const segs = 5;
  for (let f = 0; f < 14; f++) {
    const a = (f / 14) * Math.PI * 2 + (f % 2) * 0.22;
    const len = 2.55 + (f % 4) * 0.34;
    const droop = 1.15 + (f % 5) * 0.19;
    const pos = [], uv = [], idx = [];
    let v = 0;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const x = t * len;
      const y = 0.95 * t - droop * t * t;
      const w = 0.52 * Math.pow(1 - t, 0.62) + 0.015;
      pos.push(x, y + 0.10, -w, x, y, 0, x, y + 0.10, w);
      uv.push(0, t, 0.5, t, 1, t);
    }
    for (let i = 0; i < segs; i++) {
      const b = i * 3, n = b + 3;
      idx.push(b, n, b + 1, b + 1, n, n + 1, b + 1, n + 1, b + 2, b + 2, n + 1, n + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.rotateZ(-0.42);
    g.rotateY(a);
    g.translate(crownX, crownY, 0);
    fronds.push(g);
  }
  const frond = mergeGeometries(fronds, false);
  frond.computeVertexNormals();
  return { trunk, frond, height: crownY + 1.4 };
}

function makeCactus() {
  const parts = [];
  const body = new THREE.CylinderGeometry(0.44, 0.52, 3.8, 7);
  body.translate(0, 1.9, 0);
  parts.push(paint(body, '#4f7a3c', 0.1, 70));
  const tip = new THREE.SphereGeometry(0.44, 7, 5);
  tip.scale.y = 0.6;
  tip.translate(0, 3.8, 0);
  parts.push(paint(tip, '#578a44', 0.1, 73));
  const arms = [
    [1, 2.3, 0, 0.55], [-1, 2.7, 0.2, 0.75], [1, 1.5, -0.3, -0.35],
  ];
  arms.forEach(([sx, y, z, tilt], i) => {
    const arm = new THREE.CylinderGeometry(0.22, 0.26, 1.2, 6);
    arm.rotateZ(sx * 1.05 + tilt);
    arm.translate(sx * 0.72, y, z);
    parts.push(paint(arm, '#487236', 0.1, 71 + i));
    const up = new THREE.CylinderGeometry(0.2, 0.22, 0.7, 6);
    up.translate(sx * 1.15, y + 0.62, z);
    parts.push(paint(up, '#4f7d3a', 0.1, 74 + i));
  });
  // a flower on the crown
  const bloom = new THREE.IcosahedronGeometry(0.16, 0);
  bloom.translate(0.1, 3.95, 0);
  parts.push(paint(bloom, '#e6c34a', 0.12, 79));
  return mergeColored(parts);
}

function makeDeadTree() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.12, 0.32, 4.2, 5);
  trunk.translate(0, 2.1, 0);
  parts.push(paint(trunk, '#5f564a', 0.12, 90));
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7;
    const br = new THREE.CylinderGeometry(0.06, 0.12, 1.6, 4);
    br.rotateZ(0.9 + i * 0.12);
    br.rotateY(a);
    br.translate(Math.cos(a) * 0.5, 2.9 + i * 0.35, Math.sin(a) * 0.5);
    parts.push(paint(br, '#57503f', 0.12, 91 + i));
  }
  return mergeColored(parts);
}

function makeRock() {
  const parts = [];
  const g = new THREE.DodecahedronGeometry(1, 0);
  g.scale(1.0, 0.66, 0.88);
  parts.push(paint(g, '#7d786e', 0.2, 80));
  const g2 = new THREE.DodecahedronGeometry(0.6, 0);
  g2.scale(1.0, 0.7, 1.0);
  g2.translate(0.75, -0.05, 0.25);
  parts.push(paint(g2, '#6b675f', 0.2, 81));
  return mergeColored(parts);
}

function makeBush() {
  const parts = [];
  const g1 = new THREE.IcosahedronGeometry(0.9, 0);
  g1.scale(1.2, 0.8, 1.1);
  g1.translate(0, 0.55, 0);
  parts.push(paint(g1, '#436f31', 0.17, 90));
  const g2 = new THREE.IcosahedronGeometry(0.62, 0);
  g2.translate(0.62, 0.44, 0.22);
  parts.push(paint(g2, '#51823b', 0.17, 91));
  const g3 = new THREE.IcosahedronGeometry(0.5, 0);
  g3.translate(-0.5, 0.38, -0.2);
  parts.push(paint(g3, '#3c652d', 0.17, 92));
  return mergeColored(parts);
}

function makeFern() {
  const parts = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const frond = new THREE.ConeGeometry(0.3, 1.5, 3, 1, true);
    frond.scale(1, 1, 0.12);
    frond.rotateX(Math.PI * 0.5);
    frond.rotateZ(0.5);
    frond.rotateY(a);
    frond.translate(Math.cos(a) * 0.45, 0.5, Math.sin(a) * 0.45);
    parts.push(paint(frond, i % 2 ? '#3a7a35' : '#2f6a2d', 0.16, 300 + i));
  }
  return mergeColored(parts);
}

function makeDryBush() {
  const parts = [];
  const cols = ['#8f7f4e', '#a8955c', '#7d7145'];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.4;
    const twig = new THREE.ConeGeometry(0.1, 1.05 + (i % 3) * 0.22, 4);
    twig.rotateZ(Math.cos(a) * 0.5);
    twig.rotateX(Math.sin(a) * 0.5);
    twig.translate(Math.cos(a) * 0.28, 0.52, Math.sin(a) * 0.28);
    parts.push(paint(twig, cols[i % 3], 0.16, 350 + i));
  }
  const tuft = new THREE.IcosahedronGeometry(0.32, 0);
  tuft.scale(1.3, 0.7, 1.1);
  tuft.translate(0, 0.5, 0);
  parts.push(paint(tuft, '#97865a', 0.18, 360));
  return mergeColored(parts);
}

function makeAgave() {
  const parts = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const leaf = new THREE.ConeGeometry(0.14, 1.05, 4);
    leaf.scale.z = 0.3;
    leaf.rotateZ(0.72);
    leaf.rotateY(a);
    leaf.translate(Math.cos(a) * 0.22, 0.36, Math.sin(a) * 0.22);
    parts.push(paint(leaf, i % 3 ? '#5c8a4c' : '#6f9a58', 0.14, 370 + i));
  }
  const spike = new THREE.CylinderGeometry(0.035, 0.06, 1.15, 4);
  spike.translate(0, 0.62, 0);
  parts.push(paint(spike, '#c9b46a', 0.1, 380));
  return mergeColored(parts);
}

function makeReed() {  const parts = [];
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4;
    const blade = new THREE.ConeGeometry(0.06, 1.4 + (i % 3) * 0.3, 3);
    blade.rotateZ(Math.sin(a) * 0.22);
    blade.translate(Math.cos(a) * 0.22, 0.7, Math.sin(a) * 0.22);
    parts.push(paint(blade, i % 3 === 0 ? '#8a8a4a' : '#6f7c3d', 0.12, 310 + i));
  }
  return mergeColored(parts);
}

function makeFlower() {
  const parts = [];
  const stem = new THREE.CylinderGeometry(0.018, 0.024, 0.42, 4);
  stem.translate(0, 0.21, 0);
  parts.push(paint(stem, '#4f7a34', 0.1, 320));
  const head = new THREE.IcosahedronGeometry(0.11, 0);
  head.scale(1, 0.6, 1);
  head.translate(0, 0.46, 0);
  parts.push(paint(head, '#f2f0e8', 0.06, 321));
  return mergeColored(parts);
}

function makeLog() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.32, 0.36, 2.6, 7);
  trunk.rotateZ(Math.PI / 2);
  trunk.translate(0, 0.34, 0);
  parts.push(paint(trunk, '#6a5238', 0.12, 330));
  const end = new THREE.CylinderGeometry(0.3, 0.3, 0.06, 7);
  end.rotateZ(Math.PI / 2);
  end.translate(1.32, 0.34, 0);
  parts.push(paint(end, '#9c8158', 0.08, 331));
  return mergeColored(parts);
}

function makeGrassCardTexture() {
  const s = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, s, s);
  const rnd = (() => {
    let seed = 0x1a2b3c4d;
    return () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  })();
  // a fan of blades rooted at the bottom centre
  for (let i = 0; i < 90; i++) {
    const rootX = s * 0.5 + (rnd() - 0.5) * s * 0.42;
    const rootY = s - 2;
    const lean = (rootX - s * 0.5) * 0.9 + (rnd() - 0.5) * 30;
    const h = s * (0.35 + rnd() * 0.62);
    const w = 1.4 + rnd() * 3.2;
    const g = 118 + rnd() * 100;
    const r = 58 + rnd() * 60;
    const b = 40 + rnd() * 50;
    const grad = ctx.createLinearGradient(rootX, rootY, rootX + lean, rootY - h);
    grad.addColorStop(0, `rgba(${r * 0.7 | 0},${g * 0.62 | 0},${b * 0.6 | 0},1)`);
    grad.addColorStop(0.55, `rgba(${r | 0},${g | 0},${b | 0},1)`);
    grad.addColorStop(1, `rgba(${(r + 50) | 0},${(g + 40) | 0},${(b + 30) | 0},1)`);
    ctx.strokeStyle = grad;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(rootX, rootY);
    ctx.quadraticCurveTo(
      rootX + lean * 0.35, rootY - h * 0.55,
      rootX + lean, rootY - h
    );
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Three crossed cards with a grass-clump alpha texture. Far cheaper than a
// modelled blade per tuft, and reads as a dense meadow rather than spikes.
function makeGrassCard() {
  const pos = [], uv = [], idx = [];
  let v = 0;
  for (let p = 0; p < 3; p++) {
    const a = (p / 3) * Math.PI;
    const cx = Math.cos(a) * 0.62, cz = Math.sin(a) * 0.62;
    const w = 0.62;
    pos.push(-cx, 0, -cz, cx, 0, cz, cx, 1.15, cz, -cx, 1.15, -cz);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    v += 4;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function makeGrass() {
  const positions = [];
  const colors = [];
  const base = new THREE.Color('#5d8f3c');
  const tip = new THREE.Color('#a8c274');
  const rng = mulberry32(7);
  for (let b = 0; b < 6; b++) {
    const a = (b / 6) * Math.PI * 2 + rng() * 0.9;
    const lean = 0.14 + rng() * 0.26;
    const h = 0.42 + rng() * 0.68;
    const w = 0.065;
    const dx = Math.cos(a), dz = Math.sin(a);
    const px = Math.cos(a + Math.PI / 2) * w, pz = Math.sin(a + Math.PI / 2) * w;
    const bx = (rng() - 0.5) * 0.22, bz = (rng() - 0.5) * 0.22;
    const v = [
      [bx - px, 0, bz - pz], [bx + px, 0, bz + pz],
      [bx + dx * lean + px * 0.25, h, bz + dz * lean + pz * 0.25],
      [bx - px, 0, bz - pz],
      [bx + dx * lean + px * 0.25, h, bz + dz * lean + pz * 0.25],
      [bx + dx * lean - px * 0.25, h, bz + dz * lean - pz * 0.25],
    ];
    for (let i = 0; i < v.length; i++) {
      positions.push(v[i][0], v[i][1], v[i][2]);
      const c = i >= 2 && i !== 3 ? tip : base;
      colors.push(c.r, c.g, c.b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

// ---------- scatter manager ----------

const TREE_TYPES = {
  pine: { geo: null, scale: [1.2, 2.5], colR: 0.4 },
  snowPine: { geo: null, scale: [1.1, 2.2], colR: 0.36 },
  broadleaf: { geo: null, scale: [1.4, 2.9], colR: 0.55 },
  autumnTree: { geo: null, scale: [1.4, 2.6], colR: 0.5 },
  golden: { geo: null, scale: [1.3, 2.6], colR: 0.5 },
  sakura: { geo: null, scale: [1.2, 2.3], colR: 0.45 },
  copper: { geo: null, scale: [1.3, 2.5], colR: 0.5 },
  giant: { geo: null, scale: [1.7, 2.6], colR: 1.25 },
  palm: { geo: null, scale: [1.0, 2.0], colR: 0.4 },
  cactus: { geo: null, scale: [0.9, 1.8], colR: 0.55 },
  dead: { geo: null, scale: [1.0, 2.2], colR: 0.4 },
  bush: { geo: null, scale: [0.8, 1.8], colR: 0 },
  dryBush: { geo: null, scale: [0.75, 1.7], colR: 0 },
  agave: { geo: null, scale: [0.8, 1.5], colR: 0 },
  rock: { geo: null, scale: [0.7, 3.4], colR: 0.85 },
  fern: { geo: null, scale: [0.9, 1.9], colR: 0 },
  reed: { geo: null, scale: [0.8, 1.6], colR: 0 },
  flower: { geo: null, scale: [0.8, 1.6], colR: 0 },
  log: { geo: null, scale: [0.9, 1.7], colR: 0 },
  phRock: { geo: null, scale: [0.6, 1.3], colR: 0.7 },
  phMoss: { geo: null, scale: [1.0, 2.0], colR: 0 },
  phGazania: { geo: null, scale: [1.0, 1.8], colR: 0 },
  phUrsinia: { geo: null, scale: [1.0, 1.8], colR: 0 },
  phIceplant: { geo: null, scale: [1.0, 1.8], colR: 0 },
  phDeadTrunk: { geo: null, scale: [1.0, 1.8], colR: 0.6 },
  bioMushroom: { geo: null, scale: [0.9, 2.0], colR: 0 },
  bioFern: { geo: null, scale: [0.9, 1.8], colR: 0 },
  bamboo: { geo: null, scale: [0.8, 1.5], colR: 0.3 },
  baobab: { geo: null, scale: [1.0, 1.6], colR: 0.95 },
  crystal: { geo: null, scale: [0.8, 1.8], colR: 0.45 },
  coral: { geo: null, scale: [0.8, 1.7], colR: 0 },
  iceberg: { geo: null, scale: [1.0, 2.2], colR: 2.2 },
  seaArch: { geo: null, scale: [1.0, 1.6], colR: 3.2 },
};

const SCATTER_CFG = {
  [BIOMES.BEACH]: { trees: 92, grass: 0.18, flowers: 0.12, ferns: 0.2, rocks: 1.0 },
  [BIOMES.DESERT]: { trees: 36, grass: 0.16, flowers: 0.03, ferns: 0, rocks: 0.75 },
  [BIOMES.GRASSLAND]: { trees: 54, grass: 1.0, flowers: 0.75, ferns: 0.15, rocks: 0.45 },
  [BIOMES.FOREST]: { trees: 145, grass: 1.0, flowers: 0.25, ferns: 0.55, rocks: 0.4 },
  [BIOMES.JUNGLE]: { trees: 165, grass: 1.0, flowers: 0.45, ferns: 0.95, rocks: 0.25 },
  [BIOMES.TUNDRA]: { trees: 48, grass: 0.55, flowers: 0.04, ferns: 0, rocks: 0.7 },
  [BIOMES.SNOW]: { trees: 32, grass: 0.08, flowers: 0, ferns: 0, rocks: 0.6 },
  [BIOMES.ROCK]: { trees: 28, grass: 0.25, flowers: 0.02, ferns: 0, rocks: 0.95 },
  [BIOMES.SWAMP]: { trees: 92, grass: 0.9, flowers: 0.14, ferns: 0.65, rocks: 0.25 },
  [BIOMES.OCEAN]: { trees: 14, grass: 0, flowers: 0, ferns: 0, rocks: 0.15 },
};

const GRASS_BIOMES = new Set([BIOMES.BEACH, BIOMES.GRASSLAND, BIOMES.FOREST, BIOMES.JUNGLE, BIOMES.TUNDRA, BIOMES.SWAMP, BIOMES.ROCK, BIOMES.DESERT, BIOMES.SNOW]);

const FLOWER_COLORS = ['#f2e9c9', '#f2b25c', '#e5657a', '#b58ada', '#f0d54f', '#e8834d'];

function pickTree(biome, rng) {
  const r = rng();
  switch (biome) {
    case BIOMES.FOREST:
      // Mixed temperate woodland: dark conifers against yellow, copper and
      // pink canopies. The colour break is what makes the treeline read.
      if (r < 0.34) return 'pine';
      if (r < 0.54) return 'broadleaf';
      if (r < 0.67) return 'golden';
      if (r < 0.76) return 'sakura';
      if (r < 0.85) return 'copper';
      if (r < 0.9) return 'autumnTree';
      if (r < 0.95) return 'phMoss';
      return 'bush';
    case BIOMES.JUNGLE:
      if (r < 0.22) return 'giant';
      if (r < 0.48) return 'palm';
      if (r < 0.64) return 'bamboo';
      if (r < 0.78) return 'broadleaf';
      if (r < 0.88) return 'bioMushroom';
      if (r < 0.95) return 'bioFern';
      return 'fern';
    case BIOMES.GRASSLAND:
      if (r < 0.28) return 'broadleaf';
      if (r < 0.38) return 'pine';
      if (r < 0.46) return 'golden';
      if (r < 0.53) return 'sakura';
      if (r < 0.7) return 'bush';
      if (r < 0.82) return 'fern';
      if (r < 0.89) return 'phGazania';
      if (r < 0.95) return 'phUrsinia';
      return 'rock';
    case BIOMES.BEACH:
      // Coconut groves are the signature of a tropical shore, with storm-washed
      // rocks, low vines and only the occasional bleached driftwood log.
      if (r < 0.4) return 'palm';
      if (r < 0.54) return 'rock';
      if (r < 0.556) return 'log';       // rare driftwood (was 16%)
      if (r < 0.7) return 'phIceplant';  // beach morning-glory / vines
      if (r < 0.8) return 'bush';
      if (r < 0.88) return 'fern';
      if (r < 0.94) return 'broadleaf';  // salt-tolerant coastal trees
      return 'palm';
    case BIOMES.DESERT:
      if (r < 0.36) return 'cactus';
      if (r < 0.56) return 'agave';
      if (r < 0.8) return 'dryBush';
      if (r < 0.97) return 'rock';
      return 'dead';
    case BIOMES.TUNDRA:
      if (r < 0.46) return 'pine';
      if (r < 0.6) return 'dead';
      if (r < 0.8) return 'dryBush';
      if (r < 0.9) return 'rock';
      return 'bush';
    case BIOMES.ROCK:
      if (r < 0.28) return 'pine';
      if (r < 0.44) return 'dead';
      if (r < 0.56) return 'crystal';
      if (r < 0.7) return 'dryBush';
      return 'rock';
    case BIOMES.SNOW:
      if (r < 0.52) return 'snowPine';
      if (r < 0.68) return 'dead';
      if (r < 0.76) return 'crystal';
      return 'rock';
    case BIOMES.SWAMP:
      if (r < 0.28) return 'dead';
      if (r < 0.54) return 'broadleaf';
      if (r < 0.72) return 'bush';
      if (r < 0.86) return 'bioMushroom';
      return 'fern';
    default: return null;
  }
}

// GLB/glTF model for each procedural type (falls back to procedural geometry
// when the packs are unavailable). Target height is in metres.
// Per-type canopy tints. Multiplied into the leaf material only, so trunks and
// branches keep their natural bark colour.
const LEAF_TINTS = {
  golden: [1.42, 1.06, 0.34],
  sakura: [1.34, 0.66, 0.84],
  copper: [1.3, 0.7, 0.44],
};

const MODEL_MAP = {
  pine: ['Pine_1', 12],
  snowPine: ['Pine_4', 13],
  broadleaf: ['CommonTree_1', 10],
  autumnTree: ['CommonTree_5', 9.5],
  // Same low-poly canopies, tinted per-instance on the leaf parts only.
  golden: ['CommonTree_1', 11],
  sakura: ['CommonTree_1', 8.5],
  copper: ['CommonTree_5', 10.5],
  giant: ['CommonTree_3', 24],
  dead: ['DeadTree_1', 10],
  bush: ['Bush_Common_Flowers', 1.8],
  // Fern_1 (288 tris) instead of the Poly Haven fern_02 (6,232 tris): the
  // difference is invisible at scatter scale but it used to cost ~311k
  // triangles per chunk at 50 ferns.
  fern: ['Fern_1', 1.4],
  rock: ['Rock_Medium_1', 2.8],
  log: ['dead_tree_trunk', 3.4],
  phRock: ['Rock_Medium_3', 2.6],
  phMoss: ['moss_01', 1.3],
  // Flower_3_Group (755 tris) replaces the 14k–17k Poly Haven flower scans.
  phGazania: ['Flower_3_Group', 1.0],
  phUrsinia: ['Flower_3_Group', 1.05],
  phIceplant: ['Plant_1_Big', 1.1],
  phDeadTrunk: ['dead_tree_trunk_02', 3.8],
  bioMushroom: ['BioMushroom_Cluster', 2.2],
  bioFern: ['BioFern_Glow', 1.9],
  bamboo: ['Bamboo_Cluster', 9.5],
  baobab: ['Baobab_Tree', 16.5],
  crystal: ['Crystal_Cluster', 3.0],
  coral: ['Coral_Cluster', 2.0],
  iceberg: ['Ice_Berg', 8.5],
  seaArch: ['SeaStack_Arch', 16.0],
};

export class Scatter {
  constructor(scene, terrain, chunkManager, models = null) {
    this.terrain = terrain;
    this.cm = chunkManager;
    this.records = new Map();
    this.group = new THREE.Group();
    this.group.name = 'scatter';
    scene.add(this.group);

    TREE_TYPES.pine.geo = makePine(false);
    TREE_TYPES.snowPine.geo = makePine(true);
    TREE_TYPES.broadleaf.geo = makeBroadleaf(false);
    TREE_TYPES.autumnTree.geo = makeBroadleaf(true);
    TREE_TYPES.giant.geo = makeGiantTree();
    TREE_TYPES.palm.geo = null;
    TREE_TYPES.cactus.geo = makeCactus();
    TREE_TYPES.dead.geo = makeDeadTree();
    TREE_TYPES.bush.geo = makeBush();
    TREE_TYPES.dryBush.geo = makeDryBush();
    TREE_TYPES.agave.geo = makeAgave();
    TREE_TYPES.rock.geo = makeRock();
    TREE_TYPES.fern.geo = makeFern();
    TREE_TYPES.reed.geo = makeReed();
    TREE_TYPES.flower.geo = makeFlower();
    TREE_TYPES.log.geo = makeLog();
    this.grassGeo = makeGrassCard();
    this.grassTex = makeGrassCardTexture();

    this.foliageMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.92, metalness: 0,
      side: THREE.DoubleSide, flatShading: true,
    });
    this.timeUniform = { value: 0 };
    this.windUniform = { value: 1 };
    this.snowUniform = { value: 0 };
    this.winterUniform = { value: 0 };
    this.snowLineUniform = { value: 138 };
    this.tornadoUniform = { value: new THREE.Vector4(0, 0, 0, 0) };
    this.playerPosUniform = { value: new THREE.Vector3() };
    this.scatterScale = 1.0;
    this.grassScale = 1.0;
    this.viewMul = 1.0;
    this.nightFactor = 0;
    this.bioMats = [];
    this.foliageMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.timeUniform;
      shader.uniforms.uWind = this.windUniform;
      shader.uniforms.uSnow = this.snowUniform;
      shader.uniforms.uWinter = this.winterUniform;
      shader.uniforms.uSnowLine = this.snowLineUniform;
      shader.uniforms.uTornado = this.tornadoUniform;
      shader.vertexShader = 'uniform float uTime;\nuniform float uWind;\nuniform vec4 uTornado;\nvarying float vLeafY;\nvarying float vWorldY;\nvarying float vNormalUp;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vLeafY = position.y;
        vNormalUp = normalize(mat3(modelMatrix) * normal).y;
        #ifdef USE_INSTANCING
          vWorldY = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).y;
          float ph = instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.29;
          float sway = sin(uTime * 1.3 + ph) * 0.012 + sin(uTime * 2.7 + ph * 1.7) * 0.005;
          transformed.x += sway * max(position.y, 0.0) * uWind;
          transformed.z += sway * 0.55 * max(position.y, 0.0) * uWind;
          vec2 tdxz = uTornado.xy - instanceMatrix[3].xz;
          float tforce = uTornado.w * (1.0 - smoothstep(0.0, uTornado.z, length(tdxz)));
          if (tforce > 0.001) {
            vec2 tang = normalize(vec2(-tdxz.y, tdxz.x) + vec2(0.0001));
            vec2 inw = normalize(tdxz + vec2(0.0001));
            transformed.xz += (tang * 0.55 + inw * 0.8) * tforce * clamp(position.y * 0.16, 0.0, 1.5);
          }
        #else
          vWorldY = (modelMatrix * vec4(transformed, 1.0)).y;
        #endif
        `
      );
      shader.fragmentShader = 'uniform float uSnow;\nuniform float uWinter;\nuniform float uSnowLine;\nvarying float vLeafY;\nvarying float vWorldY;\nvarying float vNormalUp;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float altSnow = uWinter * smoothstep(uSnowLine - 8.0, uSnowLine + 12.0, vWorldY);
        float snowCap = clamp(uSnow + altSnow, 0.0, 1.0) * smoothstep(0.35, 2.8, vLeafY) * 0.85;
        snowCap *= smoothstep(0.02, 0.72, vNormalUp);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.95, 1.0), snowCap);
        `
      );
    };

    this.grassMat = new THREE.MeshStandardMaterial({
      map: this.grassTex,
      roughness: 0.88, metalness: 0,
      alphaTest: 0.42, side: THREE.DoubleSide,
    });
    this.grassMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.timeUniform;
      shader.uniforms.uWind = this.windUniform;
      shader.uniforms.uSnow = this.snowUniform;
      shader.uniforms.uWinter = this.winterUniform;
      shader.uniforms.uSnowLine = this.snowLineUniform;
      shader.uniforms.uTornado = this.tornadoUniform;
      shader.uniforms.uPlayerPos = this.playerPosUniform;
      shader.vertexShader = 'uniform float uTime;\nuniform float uWind;\nuniform vec4 uTornado;\nuniform vec3 uPlayerPos;\nvarying float vLeafY;\nvarying float vWorldY;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vLeafY = position.y;
        #ifdef USE_INSTANCING
          vec4 wPos4 = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
          vWorldY = wPos4.y;
          float ph = instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.29;
          float sway = sin(uTime * 1.9 + ph) * 0.09 + sin(uTime * 3.7 + ph * 1.7) * 0.035;
          float hFac = clamp(position.y * 1.6, 0.0, 1.0);
          transformed.x += sway * hFac * uWind;
          transformed.z += sway * 0.6 * hFac * uWind;
          // Player & vehicle trampling bend
          vec2 pOff = instanceMatrix[3].xz - uPlayerPos.xz;
          float pDist = length(pOff);
          if (pDist < 3.4 && abs(wPos4.y - uPlayerPos.y) < 3.5) {
            float trample = (1.0 - smoothstep(0.4, 3.4, pDist)) * hFac;
            vec2 pDir = normalize(pOff + vec2(0.0001));
            transformed.xz += pDir * trample * 0.9;
            transformed.y -= trample * 0.38;
          }
          vec2 tdxz = uTornado.xy - instanceMatrix[3].xz;
          float tforce = uTornado.w * (1.0 - smoothstep(0.0, uTornado.z, length(tdxz)));
          if (tforce > 0.001) {
            vec2 tang = normalize(vec2(-tdxz.y, tdxz.x) + vec2(0.0001));
            vec2 inw = normalize(tdxz + vec2(0.0001));
            transformed.xz += (tang * 0.8 + inw * 0.5) * tforce * hFac;
          }
        #else
          vWorldY = (modelMatrix * vec4(transformed, 1.0)).y;
        #endif
        `
      );
      shader.fragmentShader = 'uniform float uSnow;\nuniform float uWinter;\nuniform float uSnowLine;\nvarying float vLeafY;\nvarying float vWorldY;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float altSnow = uWinter * smoothstep(uSnowLine - 8.0, uSnowLine + 12.0, vWorldY);
        float snowCap = clamp(uSnow + altSnow, 0.0, 1.0) * smoothstep(0.04, 0.75, vLeafY) * 0.8;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.95, 1.0), snowCap);
        `
      );
    };

    this._n = new THREE.Vector3();
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._v = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._yAxis = new THREE.Vector3(0, 1, 0);
    this._hitBuf = [];
    this._lastChunk = null;

    this.leafMats = [];
    this.barkMats = [];
    this.modelDefs = {};
    if (models) this._buildModelDefs(models);

    // Palm: a modelled trunk plus textured alpha fronds (the pack has no palm,
    // and the old ribbon fronds read as flat slabs up close).
    const palm = makePalmParts();
    this.palmFrondMat = new THREE.MeshStandardMaterial({
      map: makePalmFrondTexture(),
      alphaTest: 0.38,
      side: THREE.DoubleSide,
      roughness: 0.86,
      metalness: 0,
    });
    this._decorateLeaf(this.palmFrondMat, palm.height);
    this.palmBarkMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.9, metalness: 0,
    });
    this.modelDefs.palm = {
      parts: [
        { geo: palm.trunk, mat: this.palmBarkMat },
        { geo: palm.frond, mat: this.palmFrondMat },
      ],
    };
    TREE_TYPES.palm.modelScale = 1 / palm.height;
    TREE_TYPES.palm.modelTarget = palm.height;
    TREE_TYPES.palm.colR = 0.4;

    chunkManager.onAdd((chunk) => this.build(chunk));
    chunkManager.onRemove((chunk) => this.remove(chunk));
  }

  _buildModelDefs(models) {
    for (const [type, [name, target]] of Object.entries(MODEL_MAP)) {
      const m = models[name];
      if (!m) continue;
      const parts = m.parts.map(({ geo, mat }) => {
        const leaf = /leaf|leaves|grass|flower|fern|vine|plant/i.test(mat.name || '');
        if (mat.userData && mat.userData.isBioluminescent) {
          this.bioMats.push(mat);
        }
        if (leaf) {
          this._decorateLeaf(mat, m.height);
        } else {
          // Only reset mat.color to white when a diffuse texture map is present;
          // untextured Blender .glb materials store their color in mat.color!
          if (mat.map && !mat.userData?.isBioluminescent) mat.color.setRGB(1, 1, 1);
          this.barkMats.push(mat);
        }
        return { geo, mat, leaf };
      });
      this.modelDefs[type] = { parts };
      TREE_TYPES[type].modelScale = 1 / m.height;
      TREE_TYPES[type].modelTarget = target;
    }
  }

  // Adds the shared wind sway + seasonal snow cap to a textured leaf material.
  _decorateLeaf(mat, height) {
    const timeU = this.timeUniform;
    const windU = this.windUniform;
    const snowU = this.snowUniform;
    const winterU = this.winterUniform;
    const lineU = this.snowLineUniform;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = timeU;
      shader.uniforms.uWind = windU;
      shader.uniforms.uSnow = snowU;
      shader.uniforms.uWinter = winterU;
      shader.uniforms.uSnowLine = lineU;
      shader.uniforms.uHeight = { value: height };
      shader.uniforms.uTornado = this.tornadoUniform;
      shader.vertexShader = 'uniform float uTime;\nuniform float uWind;\nuniform float uHeight;\nuniform vec4 uTornado;\nvarying float vLeafY;\nvarying float vWorldY;\nvarying float vNormalUp;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vLeafY = clamp(position.y / uHeight, 0.0, 1.0);
        vNormalUp = normalize(mat3(modelMatrix) * normal).y;
        #ifdef USE_INSTANCING
          vWorldY = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).y;
          float ph = instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.29;
          float sway = sin(uTime * 1.3 + ph) * 0.012 + sin(uTime * 2.7 + ph * 1.7) * 0.005;
          transformed.x += sway * position.y * uWind;
          transformed.z += sway * 0.55 * position.y * uWind;
          vec2 tdxz = uTornado.xy - instanceMatrix[3].xz;
          float tforce = uTornado.w * (1.0 - smoothstep(0.0, uTornado.z, length(tdxz)));
          if (tforce > 0.001) {
            vec2 tang = normalize(vec2(-tdxz.y, tdxz.x) + vec2(0.0001));
            vec2 inw = normalize(tdxz + vec2(0.0001));
            transformed.xz += (tang * 0.55 + inw * 0.8) * tforce * clamp(position.y * 0.09, 0.0, 1.6);
          }
        #else
          vWorldY = (modelMatrix * vec4(transformed, 1.0)).y;
        #endif
        `
      );
      shader.fragmentShader = 'uniform float uSnow;\nuniform float uWinter;\nuniform float uSnowLine;\nuniform float uHeight;\nvarying float vLeafY;\nvarying float vWorldY;\nvarying float vNormalUp;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float altSnow = uWinter * smoothstep(uSnowLine - 8.0, uSnowLine + 12.0, vWorldY);
        float hFactor = smoothstep(1.0, 5.0, uHeight);
        float snowCap = clamp(uSnow + altSnow, 0.0, 1.0) * smoothstep(0.35, 0.9, vLeafY) * 0.8;
        snowCap *= smoothstep(0.15, 0.8, vNormalUp) * mix(0.3, 1.0, hFactor);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.96, 1.0), snowCap);
        `
      );
    };
    mat.needsUpdate = true;
    this.leafMats.push(mat);
  }

  _inVolcano(x, z) {
    const list = this.terrain.volcanoes;
    if (!list || list.length === 0) return false;
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      const dx = x - v.x, dz = z - v.z;
      if (dx * dx + dz * dz < v.r * v.r) return true;
    }
    return false;
  }

  _hash(x, z) {
    let h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
    return h - Math.floor(h);
  }

  build(chunk) {
    const key = chunk.cx + ',' + chunk.cz;
    if (this.records.has(key)) return;

    const rng = mulberry32(((chunk.cx * 73856093) ^ (chunk.cz * 19349663) ^ 0x9e3779b9) >>> 0);
    const cs = this.cm.chunkSize;
    const ox = chunk.cx * cs, oz = chunk.cz * cs;
    const cxm = ox + cs * 0.5, czm = oz + cs * 0.5;

    const buckets = {};
    for (const t in TREE_TYPES) buckets[t] = [];
    const grassMats = [], grassCols = [];
    const flowerMats = [], flowerCols = [];
    const colliders = [];
    let treeCount = 0;
    const seasonWinter = this.terrain.winter || 0;

    // ---- trees, rocks, logs, coral & icebergs -------------------------------
    // With the low-poly models below (a tree is 3–6k triangles, a fern 288) the
    // cap can stay high enough for a real forest without blowing the budget.
    const maxProps = Math.floor(96 * this.scatterScale);
    const attempts = Math.floor(560 * this.scatterScale);
    for (let i = 0; i < attempts && treeCount < maxProps; i++) {
      const x = ox + rng() * cs;
      const z = oz + rng() * cs;
      const h = this.cm.sampleHeight(chunk, x, z);
      if (this._inVolcano(x, z)) continue;
      // Keep trunks, bushes and logs out of rivers, ponds and waterfalls.
      if (this.cm.sampleRiver(chunk, x, z) > 0.26) continue;

      // Underwater coral in shallow turquoise waters, icebergs in cold seas
      if (h < 0.55) {
        if (h > -6.5 && h < -1.5 && this.modelDefs.coral && rng() < 0.07) {
          const s = 0.8 + rng() * 1.4;
          this._q.setFromAxisAngle(this._yAxis, rng() * Math.PI * 2);
          this._v.set(x, h - 0.1, z);
          this._s.setScalar(s * TREE_TYPES.coral.modelScale * TREE_TYPES.coral.modelTarget);
          buckets.coral.push(new THREE.Matrix4().compose(this._v, this._q, this._s));
          treeCount++;
        } else if (h < -8.0 && this.modelDefs.iceberg && this.terrain.temperatureAt(x, z, 0) < -0.22 && rng() < 0.025) {
          const s = 1.1 + rng() * 1.6;
          this._q.setFromAxisAngle(this._yAxis, rng() * Math.PI * 2);
          this._v.set(x, -0.35, z);
          this._s.setScalar(s * TREE_TYPES.iceberg.modelScale * TREE_TYPES.iceberg.modelTarget);
          buckets.iceberg.push(new THREE.Matrix4().compose(this._v, this._q, this._s));
          colliders.push({ x, z, y: -2, h: 12, r: 2.8 * s, type: 'iceberg' });
          treeCount++;
        }
        continue;
      }

      // Keep coastal trails/roads clear for Forza-style driving
      if (this.terrain.roadFactor(x, z, h) > 0.32) continue;
      // Mountain mud switchbacks and cultivated fields are kept clear.
      if (h > 52 && this.terrain.mountainRoadFactor(x, z, h) > 0.3) continue;
      if (this.terrain.farmAt(x, z, h) > 0.3) continue;

      const biome = this.terrain.biomeAt(x, z, h);
      const cfg = SCATTER_CFG[biome];
      if (!cfg || !cfg.trees) continue;

      // clumping: thickets in some places, clearings in others
      const clump = this.terrain.nDetail.noise2D(x * 0.006, z * 0.006) * 0.5 + 0.5;
      const density = (cfg.trees / 120) * (0.55 + clump * 0.9);
      if (rng() > density) continue;

      let type = pickTree(biome, rng);
      if (!type) continue;
      // Low-memory mode has no GLB models; keep any model-only type from
      // reaching InstancedMesh(null).
      if (!this.modelDefs[type] && !TREE_TYPES[type].geo) type = 'broadleaf';
      // Semi-arid fringe: as moisture drops toward the desert, broadleaf trees
      // give way to scrub so no green forest crowd grows on the sand.
      if (biome === BIOMES.GRASSLAND || biome === BIOMES.FOREST || biome === BIOMES.JUNGLE) {
        const moist = this.terrain.moistureAt(x, z, h);
        if (moist < 0.02) {
          if (type === 'pine' || type === 'broadleaf' || type === 'autumnTree' || type === 'giant' || type === 'bush' || type === 'fern') {
            const q = rng();
            type = q < 0.55 ? 'dryBush' : (q < 0.85 ? 'agave' : 'rock');
          }
        }
      }
      if (biome === BIOMES.FOREST && seasonWinter > 0.5 && rng() < 0.5) type = 'snowPine';
      const def = TREE_TYPES[type];
      const ny = this.cm.sampleNormalY(chunk, x, z);
      if (ny < (type === 'rock' ? 0.72 : 0.62)) continue;

      let s;
      if (def.modelScale) s = def.modelTarget * (0.74 + rng() * 0.52) * def.modelScale;
      else s = def.scale[0] + rng() * (def.scale[1] - def.scale[0]);
      // Coconut groves mix seedlings, mid palms and very tall mature trees.
      if (type === 'palm') s *= 0.55 + rng() * 1.3;
      this._q.setFromAxisAngle(this._yAxis, rng() * Math.PI * 2);
      // Sink rocks & logs proportional to slope so they never float on hillsides
      const slopeSink = (1 - ny) * 2.2;
      const sink = ((type === 'rock' || type === 'log' || type === 'phDeadTrunk') ? 0.65 : 0.25) + slopeSink;
      this._v.set(x, h - sink, z);
      this._s.set(s * (0.9 + rng() * 0.2), s * (0.88 + rng() * 0.3), s * (0.9 + rng() * 0.2));
      const m = new THREE.Matrix4().compose(this._v, this._q, this._s);
      buckets[type].push(m);
      treeCount++;

      if (def.colR > 0) {
        colliders.push({
          x, z, y: h, h: 26 * s,
          r: Math.max(0.35, def.colR * s * 0.9), type,
        });
      }
    }

    // ---- grass -------------------------------------------------------------
    // Grass cards are only 6 triangles each, so density is cheap; the real cost
    // is alpha overdraw, which the tighter grass view distance in update()
    // controls.
    const maxGrass = Math.floor(14000 * this.grassScale);
    const grassAttempts = Math.floor(18000 * this.grassScale);
    for (let i = 0; i < grassAttempts && grassMats.length < maxGrass; i++) {
      const x = ox + rng() * cs;
      const z = oz + rng() * cs;
      const h = this.cm.sampleHeight(chunk, x, z);
      if (h < 1.6) continue;
      if (this.cm.sampleNormalY(chunk, x, z) < 0.72) continue;
      if (this._inVolcano(x, z)) continue;
      if (this.cm.sampleRiver(chunk, x, z) > 0.3) continue;
      if (this.terrain.roadFactor(x, z, h) > 0.45) continue;
      const biome = this.terrain.biomeAt(x, z, h);
      if (!GRASS_BIOMES.has(biome)) continue;
      const cfg = SCATTER_CFG[biome];
      const clump = this.terrain.nDetail.noise2D(x * 0.045, z * 0.045) * 0.5 + 0.5;
      const farm = this.terrain.farmAt(x, z, h);
      if (farm > 0.3) {
        // crop rows: dense, tall and golden instead of the natural meadow mix
        if (rng() > 0.82 + farm * 0.14) continue;
      } else if (rng() > cfg.grass * (0.35 + clump * 1.1)) continue;
      // A clump card is 1.15 m tall: keep the final tuft at roughly knee height
      // (0.45–0.95 m) so meadows read as grass instead of waist-high reeds.
      const tall = farm > 0.3;
      const s = (tall ? 0.85 : 0.4) + rng() * (tall ? 0.5 : 0.32);
      this._q.setFromAxisAngle(this._yAxis, rng() * Math.PI * 2);
      this._v.set(x, h - 0.04, z);
      this._s.set(s * 2.15, s * (0.95 + rng() * 0.55), s * 2.15);
      grassMats.push(new THREE.Matrix4().compose(this._v, this._q, this._s));
      let tint;
      if (farm > 0.3) tint = [2.15 + rng() * 0.25, 1.72 + rng() * 0.2, 0.5 + rng() * 0.18];
      else if (biome === BIOMES.SWAMP) tint = [0.72, 0.9, 0.58];
      else if (biome === BIOMES.TUNDRA) tint = [0.82, 0.88, 0.72];
      else if (biome === BIOMES.ROCK) tint = [0.78, 0.84, 0.66];
      else if (biome === BIOMES.DESERT) tint = [1.32 + rng() * 0.14, 1.02 + rng() * 0.1, 0.56 + rng() * 0.1];
      else if (biome === BIOMES.BEACH) tint = [1.18 + rng() * 0.14, 1.08 + rng() * 0.12, 0.66 + rng() * 0.12];
      else if (biome === BIOMES.SNOW) tint = [0.92, 0.97, 1.0];
      else {
        const moist = this.terrain.moistureAt(x, z, h);
        const dry = 1 - clamp((moist + 0.06) / 0.14, 0, 1);
        tint = [
          0.92 + rng() * 0.2 + dry * 0.34,
          0.94 + rng() * 0.16 + dry * 0.06,
          0.86 + rng() * 0.2 - dry * 0.3,
        ];
      }
      grassCols.push(tint);
    }

    // ---- flowers -----------------------------------------------------------
    for (let i = 0; i < 650 && flowerMats.length < 220; i++) {
      const x = ox + rng() * cs;
      const z = oz + rng() * cs;
      const h = this.cm.sampleHeight(chunk, x, z);
      if (h < 1.4 || this.cm.sampleNormalY(chunk, x, z) < 0.72) continue;
      if (this._inVolcano(x, z)) continue;
      if (this.cm.sampleRiver(chunk, x, z) > 0.24) continue;
      const biome = this.terrain.biomeAt(x, z, h);
      const cfg = SCATTER_CFG[biome];
      if (!cfg || !cfg.flowers) continue;
      if (rng() > cfg.flowers) continue;
      const s = 0.8 + rng() * 0.9;
      this._q.setFromAxisAngle(this._yAxis, rng() * Math.PI * 2);
      this._v.set(x, h - 0.02, z);
      this._s.set(s, s, s);
      flowerMats.push(new THREE.Matrix4().compose(this._v, this._q, this._s));
      flowerCols.push(FLOWER_COLORS[(rng() * FLOWER_COLORS.length) | 0]);
    }

    // ---- ferns & reeds (planted as tree-type buckets) ----------------------
    for (let i = 0; i < 400; i++) {
      const x = ox + rng() * cs;
      const z = oz + rng() * cs;
      const h = this.cm.sampleHeight(chunk, x, z);
      if (h < 1.2 || this.cm.sampleNormalY(chunk, x, z) < 0.70) continue;
      if (this._inVolcano(x, z)) continue;
      if (this.cm.sampleRiver(chunk, x, z) > 0.24) continue;
      const biome = this.terrain.biomeAt(x, z, h);
      const cfg = SCATTER_CFG[biome];
      if (!cfg) continue;
      const useReed = biome === BIOMES.SWAMP;
      const rate = useReed ? 0.3 : (cfg.ferns || 0);
      if (!rate || rng() > rate) continue;
      const x2 = x, z2 = z;
      const s = 0.8 + rng() * 1.1;
      this._q.setFromAxisAngle(this._yAxis, rng() * Math.PI * 2);
      this._v.set(x2, h - 0.05, z2);
      this._s.set(s, s * (0.8 + rng() * 0.5), s);
      const type = useReed ? 'reed' : 'fern';
      buckets[type].push(new THREE.Matrix4().compose(this._v, this._q, this._s));
    }

    const meshes = {};
    const col = new THREE.Color();
    for (const t in buckets) {
      const mats = buckets[t];
      if (!mats.length) continue;
      const def = TREE_TYPES[t];
      const shadow = t !== 'bush' && t !== 'fern' && t !== 'reed' && t !== 'flower';
      const colors = [];
      for (let i = 0; i < mats.length; i++) {
        let v = 0.86 + rng() * 0.28;
        if (t === 'autumnTree') col.setRGB(1.0, 0.78 + rng() * 0.2, 0.42 + rng() * 0.2);
        else if (t === 'snowPine') col.setRGB(0.92 + rng() * 0.1, 0.96 + rng() * 0.08, 1.0);
        else if (t === 'cactus') col.setRGB(0.86 + rng() * 0.2, 0.95 + rng() * 0.15, 0.8);
        else if (t === 'palm') col.setRGB(0.9 + rng() * 0.2, 1.0, 0.84 + rng() * 0.16);
        else if (t === 'dryBush') col.setRGB(1.0 + rng() * 0.14, 0.9 + rng() * 0.12, 0.66 + rng() * 0.1);
        else if (t === 'agave') col.setRGB(0.86 + rng() * 0.16, 0.98 + rng() * 0.1, 0.8);
        else col.setRGB(v * (0.96 + rng() * 0.1), v, v * (0.88 + rng() * 0.14));
        if (this.terrain.autumn > 0.5 && (t === 'broadleaf' || t === 'bush')) {
          col.lerp(new THREE.Color('#c98a3c'), this.terrain.autumn * 0.6);
        }
        colors.push(col.clone());
      }

      const md = this.modelDefs[t];
      if (md) {
        const list = [];
        const tint = LEAF_TINTS[t];
        for (const part of md.parts) {
          const im = new THREE.InstancedMesh(part.geo, part.mat, mats.length);
          im.castShadow = shadow;
          im.receiveShadow = true;
          for (let i = 0; i < mats.length; i++) {
            im.setMatrixAt(i, mats[i]);
            if (tint && part.leaf) {
              im.setColorAt(i, col.copy(colors[i]).multiply(new THREE.Color(tint[0], tint[1], tint[2])));
            } else {
              im.setColorAt(i, colors[i]);
            }
          }
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;
          im.computeBoundingSphere();
          this.group.add(im);
          list.push(im);
        }
        meshes[t] = list;
        continue;
      }

      const im = new THREE.InstancedMesh(def.geo, this.foliageMat, mats.length);
      im.castShadow = shadow;
      im.receiveShadow = true;
      for (let i = 0; i < mats.length; i++) im.setMatrixAt(i, mats[i]);
      im.instanceMatrix.needsUpdate = true;
      for (let i = 0; i < mats.length; i++) im.setColorAt(i, colors[i]);
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      this.group.add(im);
      meshes[t] = im;
    }

    let grass = null;
    if (grassMats.length) {
      grass = new THREE.InstancedMesh(this.grassGeo, this.grassMat, grassMats.length);
      for (let i = 0; i < grassMats.length; i++) grass.setMatrixAt(i, grassMats[i]);
      for (let i = 0; i < grassCols.length; i++) {
        const c = grassCols[i];
        grass.setColorAt(i, new THREE.Color(c[0], c[1], c[2]));
      }
      if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
      grass.instanceMatrix.needsUpdate = true;
      grass.computeBoundingSphere();
      this.group.add(grass);
    }

    let flowers = null;
    if (flowerMats.length) {
      flowers = new THREE.InstancedMesh(TREE_TYPES.flower.geo, this.foliageMat, flowerMats.length);
      for (let i = 0; i < flowerMats.length; i++) flowers.setMatrixAt(i, flowerMats[i]);
      for (let i = 0; i < flowerCols.length; i++) flowers.setColorAt(i, new THREE.Color(flowerCols[i]));
      if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
      flowers.instanceMatrix.needsUpdate = true;
      flowers.computeBoundingSphere();
      this.group.add(flowers);
    }

    const treeList = [];
    for (const k in meshes) {
      if (Array.isArray(meshes[k])) treeList.push(...meshes[k]);
      else treeList.push(meshes[k]);
    }
    this.records.set(key, { meshes, grass, flowers, chunk, colliders, treeList });
  }

  remove(chunk) {
    const key = chunk.cx + ',' + chunk.cz;
    const rec = this.records.get(key);
    if (!rec) return;
    for (const t in rec.meshes) {
      const arr = Array.isArray(rec.meshes[t]) ? rec.meshes[t] : [rec.meshes[t]];
      for (const m of arr) {
        this.group.remove(m);
        m.dispose();
      }
    }
    if (rec.grass) {
      this.group.remove(rec.grass);
      rec.grass.dispose();
    }
    if (rec.flowers) {
      this.group.remove(rec.flowers);
      rec.flowers.dispose();
    }
    this.records.delete(key);
  }

  // solid trunks/rocks near a point (3x3 chunks)
  collidersNear(x, z, out = this._hitBuf) {
    out.length = 0;
    const cs = this.cm.chunkSize;
    const cx = Math.floor(x / cs), cz = Math.floor(z / cs);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const rec = this.records.get((cx + dx) + ',' + (cz + dz));
        if (!rec) continue;
        for (const c of rec.colliders) {
          const ax = Math.abs(x - c.x), az = Math.abs(z - c.z);
          if (ax > c.r + 6 || az > c.r + 6) continue;
          if (x - c.x > c.r + 6) continue;
          out.push(c);
        }
      }
    }
    return out;
  }

  setSeason(terrain) {
    const w = terrain.winter || 0;
    const a = terrain.autumn || 0;
    this.snowUniform.value = (terrain.snowCover || 0) * 0.9;
    this.winterUniform.value = w;
    this.snowLineUniform.value = terrain.snowLine || 138;
    if (this.foliageMat) {
      this.foliageMat.color.setRGB(1 + a * 0.28 - w * 0.06, 1 - a * 0.14 - w * 0.05, 1 - a * 0.4 - w * 0.03);
    }
    const leafTint = new THREE.Color(
      1 + a * 0.28 - w * 0.06,
      1 - a * 0.14 - w * 0.05,
      1 - a * 0.4 - w * 0.03
    );
    for (const m of this.leafMats) {
      if (m.map) m.color.copy(leafTint);
    }
    const barkTint = new THREE.Color(1 - w * 0.08, 1 - w * 0.07, 1 - w * 0.05);
    for (const m of this.barkMats) {
      if (m.map) m.color.copy(barkTint);
    }
    if (this.grassMat) {
      this.grassMat.color.setRGB(1 + a * 0.25 - w * 0.2, 1 - a * 0.08 - w * 0.1, 1 - a * 0.34 - w * 0.12);
    }
  }

  setTornado(x, z, radius, strength) {
    this.tornadoUniform.value.set(x, z, radius, strength);
  }

  update(dt, time, playerPos, windStrength, terrain, nightFactor = 0) {
    this.timeUniform.value = time;
    this.windUniform.value = 0.45 + windStrength * 1.6;
    this.playerPosUniform.value.copy(playerPos);
    this.nightFactor = nightFactor;

    // Throttle season, bioluminescence, and chunk visibility culling to ~4 Hz
    if (this._lastUpdateTime !== undefined && time - this._lastUpdateTime < 0.25) return;
    this._lastUpdateTime = time;

    for (const bm of this.bioMats) {
      const base = bm.userData.baseEmissiveIntensity || 1.2;
      bm.emissiveIntensity = base * (0.25 + nightFactor * 2.1);
    }
    if (terrain) this.setSeason(terrain);
    const cs = this.cm.chunkSize;
    const px = playerPos.x / cs, pz = playerPos.z / cs;
    // View-distance scaling lets the adaptive perf controller pull props in
    // without rebuilding a single chunk.
    const vm2 = this.viewMul * this.viewMul;
    for (const rec of this.records.values()) {
      const dx = rec.chunk.cx + 0.5 - px;
      const dz = rec.chunk.cz + 0.5 - pz;
      const d2 = dx * dx + dz * dz;
      // NOTE: d2 is measured in chunks (160 m), so a limit of 6.5 means trees
      // fade out at about 410 m — beyond that they are hidden by terrain and
      // fog anyway, but they used to be drawn out past 590 m, which is what put
      // millions of unnecessary triangles on screen.
      if (rec.grass) rec.grass.visible = d2 < 1.6 * vm2;
      if (rec.flowers) rec.flowers.visible = d2 < 10 * vm2;
      const showTrees = d2 < 6.5 * vm2;
      for (const m of rec.treeList) m.visible = showTrees;
    }
  }
}
