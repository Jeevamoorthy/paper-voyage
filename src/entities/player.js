import * as THREE from 'three';
import { clamp, lerp } from '../core/noise.js';

const UP = new THREE.Vector3(0, 1, 0);

function tris(list) {
  const arr = [];
  for (const t of list) for (const v of t) arr.push(v[0], v[1], v[2]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  g.computeVertexNormals();
  return g;
}

function makePaperBoat() {
  const g = new THREE.Group();

  const bow = [0, 0.62, 1.5];
  const stern = [0, 0.58, -1.28];
  const port = [-0.92, 0.5, -0.1];
  const stbd = [0.92, 0.5, -0.1];
  const keelF = [0, -0.24, 0.85];
  const keelB = [0, -0.2, -0.62];

  const hull = tris([
    // port side
    [bow, port, keelF], [port, keelB, keelF], [port, stern, keelB],
    // starboard side
    [bow, keelF, stbd], [stbd, keelF, keelB], [stbd, keelB, stern],
    // transom
    [stern, port, keelB], [stern, keelB, stbd],
    // inner floor
    [keelF, keelB, port], [keelF, port, stbd], [keelF, stbd, keelB],
    // bow deck fold
    [bow, keelF, port], [bow, stbd, keelF],
  ]);
  const paper = new THREE.MeshStandardMaterial({
    color: '#f6f2e6', roughness: 0.68, metalness: 0.02,
    side: THREE.DoubleSide, flatShading: true, emissive: '#1b1a17', emissiveIntensity: 0.4,
  });
  const hullMesh = new THREE.Mesh(hull, paper);
  hullMesh.castShadow = true; hullMesh.receiveShadow = true;
  g.add(hullMesh);

  // folded sail
  const sailGeo = tris([
    [[0, 1.72, -0.02], [-0.5, 0.56, -0.3], [0.5, 0.56, -0.3]],
    [[0, 1.72, -0.02], [0.5, 0.56, -0.3], [0.22, 0.56, 0.18]],
  ]);
  const sail = new THREE.Mesh(sailGeo, paper);
  sail.castShadow = true;
  g.add(sail);

  // crease lines
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(hull, 18),
    new THREE.LineBasicMaterial({ color: '#bdb3a0', transparent: true, opacity: 0.55 })
  );
  g.add(edges);
  const sailEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(sailGeo, 18),
    new THREE.LineBasicMaterial({ color: '#bdb3a0', transparent: true, opacity: 0.5 })
  );
  g.add(sailEdges);

  // little lantern at the stern
  const lantern = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 8, 6),
    new THREE.MeshStandardMaterial({ color: '#ffd27a', emissive: '#ffb347', emissiveIntensity: 2.4 })
  );
  lantern.position.set(0, 0.62, -0.95);
  g.add(lantern);
  const lanternLight = new THREE.PointLight(0xffc06a, 3.2, 16, 2);
  lanternLight.position.copy(lantern.position);
  g.add(lanternLight);

  g.userData.nightLight = lanternLight;
  g.userData.lantern = lantern;
  return g;
}

function makeToyCar() {
  const g = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({ color: '#d33a2c', roughness: 0.32, metalness: 0.35 });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#f3ede0', roughness: 0.5, metalness: 0.05 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#22262b', roughness: 0.5, metalness: 0.2 });
  const glassMat = new THREE.MeshStandardMaterial({ color: '#8fd0e0', roughness: 0.15, metalness: 0.4, emissive: '#183038', emissiveIntensity: 0.4 });
  const tireMat = new THREE.MeshStandardMaterial({ color: '#1c1d20', roughness: 0.95 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#c9c3b4', roughness: 0.4, metalness: 0.6 });
  const headMat = new THREE.MeshStandardMaterial({ color: '#fff6d0', emissive: '#fff2c0', emissiveIntensity: 2.6 });

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.34, 2.5), bodyMat);
  chassis.position.y = 0.52;
  chassis.castShadow = true; chassis.receiveShadow = true;
  g.add(chassis);

  const lower = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.18, 2.2), darkMat);
  lower.position.y = 0.3;
  g.add(lower);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.5, 1.16), trimMat);
  cabin.position.set(0, 0.9, -0.12);
  cabin.castShadow = true;
  g.add(cabin);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.34, 0.06), glassMat);
  windshield.position.set(0, 0.94, 0.48);
  windshield.rotation.x = -0.12;
  g.add(windshield);

  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.3, 0.06), glassMat);
  rearGlass.position.set(0, 0.94, -0.72);
  g.add(rearGlass);

  // side windows
  for (const sx of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.3, 0.86), glassMat);
    w.position.set(sx * 0.55, 0.94, -0.12);
    g.add(w);
  }

  const wheels = [];
  const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.2, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.22, 8);
  rimGeo.rotateZ(Math.PI / 2);
  for (const sx of [-1, 1]) {
    for (const sz of [-0.85, 0.85]) {
      const w = new THREE.Mesh(wheelGeo, tireMat);
      w.position.set(sx * 0.72, 0.28, sz);
      w.castShadow = true;
      g.add(w);
      const rim = new THREE.Mesh(rimGeo, rimMat);
      rim.position.set(sx * 0.74, 0.28, sz);
      g.add(rim);
      wheels.push(w);
    }
  }

  // bumpers + lights
  const front = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.14, 0.12), darkMat);
  front.position.set(0, 0.36, 1.26);
  g.add(front);
  for (const sx of [-1, 1]) {
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), headMat);
    light.position.set(sx * 0.44, 0.58, 1.28);
    g.add(light);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.05), new THREE.MeshStandardMaterial({ color: '#e03a2a', emissive: '#e03a2a', emissiveIntensity: 1.8 }));
    tail.position.set(sx * 0.44, 0.6, -1.26);
    g.add(tail);
  }

  const spotlight = new THREE.SpotLight(0xfff1c9, 0, 55, 0.5, 0.5, 1.4);
  spotlight.position.set(0, 0.7, 1.1);
  const target = new THREE.Object3D();
  target.position.set(0, -0.5, 22);
  g.add(target);
  spotlight.target = target;
  g.add(spotlight);

  g.userData.wheels = wheels;
  g.userData.nightLight = spotlight;
  return g;
}

function makePaperPlane() {
  const g = new THREE.Group();
  const paper = new THREE.MeshStandardMaterial({
    color: '#faf6eb', roughness: 0.58, metalness: 0.02,
    side: THREE.DoubleSide, flatShading: true,
  });
  const keelGeo = tris([
    [[0, 0.05, 2.0], [0, -0.32, 0.8], [0, 0.14, -1.4]],
    [[0, -0.32, 0.8], [0, -0.22, -1.3], [0, 0.14, -1.4]],
  ]);
  const keel = new THREE.Mesh(keelGeo, paper);
  keel.castShadow = true;
  g.add(keel);

  const lGeo = tris([
    [[0, 0.05, 2.0], [0.2, 0.08, -1.35], [1.65, 0.22, -1.2]],
    [[0.2, 0.08, -1.35], [1.82, 0.48, -1.28], [1.65, 0.22, -1.2]],
  ]);
  const rGeo = tris([
    [[0, 0.05, 2.0], [-1.65, 0.22, -1.2], [-0.2, 0.08, -1.35]],
    [[-0.2, 0.08, -1.35], [-1.65, 0.22, -1.2], [-1.82, 0.48, -1.28]],
  ]);
  const wl = new THREE.Mesh(lGeo, paper);
  const wr = new THREE.Mesh(rGeo, paper);
  wl.castShadow = true; wr.castShadow = true;
  g.add(wl, wr);
  g.userData.wingL = wl;
  g.userData.wingR = wr;

  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 8, 6),
    new THREE.MeshStandardMaterial({ color: '#ffd27a', emissive: '#ffae42', emissiveIntensity: 2.5 })
  );
  beacon.position.set(0, 0.08, -1.35);
  g.add(beacon);
  const light = new THREE.PointLight(0xffc06a, 2.5, 18, 2);
  light.position.copy(beacon.position);
  g.add(light);
  g.userData.nightLight = light;
  return g;
}

class Contrail {
  constructor(scene) {
    this.max = 48;
    this.points = [];
    this._pool = [];
    this.timer = 0;
    const maxVerts = this.max * 2;
    this.geo = new THREE.BufferGeometry();
    this.positions = new Float32Array(maxVerts * 3);
    this.colors = new Float32Array(maxVerts * 4);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 4));
    const idx = [];
    for (let i = 0; i < this.max - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
    this.geo.setIndex(idx);
    this.mat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  update(dt, active, p1, p2, speed) {
    if (!active) {
      this.mesh.visible = false;
      this.points.length = 0;
      return;
    }
    this.mesh.visible = true;
    this.timer -= dt;
    // age + recycle in place (no per-frame array allocation)
    for (let i = this.points.length - 1; i >= 0; i--) {
      const p = this.points[i];
      p.age += dt;
      if (p.age >= 1.2) {
        this.points.splice(i, 1);
        this._pool.push(p);
      }
    }
    if (this.timer <= 0 && speed > 10) {
      this.timer = 0.035;
      let p = this._pool.pop();
      if (!p) p = { p1: new THREE.Vector3(), p2: new THREE.Vector3(), age: 0 };
      p.p1.copy(p1); p.p2.copy(p2); p.age = 0;
      this.points.push(p);
      if (this.points.length > this.max) this._pool.push(this.points.shift());
    }
    const n = this.points.length;
    if (n < 2) { this.mesh.visible = false; return; }
    for (let i = 0; i < n; i++) {
      const p = this.points[i];
      const a = 0.35 * (1 - p.age / 1.2);
      const idx = i * 2;
      this.positions[idx * 3] = p.p1.x;
      this.positions[idx * 3 + 1] = p.p1.y;
      this.positions[idx * 3 + 2] = p.p1.z;
      this.positions[idx * 3 + 3] = p.p2.x;
      this.positions[idx * 3 + 4] = p.p2.y;
      this.positions[idx * 3 + 5] = p.p2.z;
      this.colors[idx * 4] = 0.9; this.colors[idx * 4 + 1] = 0.96; this.colors[idx * 4 + 2] = 1.0; this.colors[idx * 4 + 3] = a;
      this.colors[idx * 4 + 4] = 0.9; this.colors[idx * 4 + 5] = 0.96; this.colors[idx * 4 + 6] = 1.0; this.colors[idx * 4 + 7] = a;
    }
    this.geo.setDrawRange(0, (n - 1) * 6);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}

function dropletTexture() {
  const size = 64;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(240,250,255,0.85)');
  g.addColorStop(1, 'rgba(230,248,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

class Wake {
  constructor(scene) {
    this.max = 64;
    this.points = [];
    this._pool = [];
    this.timer = 0;
    const maxVerts = this.max * 2;
    this.geo = new THREE.BufferGeometry();
    this.positions = new Float32Array(maxVerts * 3);
    this.colors = new Float32Array(maxVerts * 4);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 4));
    const idx = [];
    for (let i = 0; i < this.max - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
    this.geo.setIndex(idx);
    this.mat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false,
      side: THREE.DoubleSide, blending: THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.scratch = { height: 0, nx: 0, ny: 1, nz: 0 };
  }

  push(x, z, y, width) {
    let p = this._pool.pop();
    if (!p) p = { x: 0, z: 0, y: 0, width: 0, age: 0 };
    p.x = x; p.z = z; p.y = y; p.width = width; p.age = 0;
    this.points.push(p);
    if (this.points.length > this.max) this._pool.push(this.points.shift());
  }

  update(dt, playerPos, heading, speed, ocean, mode) {
    if (mode !== 'boat' || speed < 2.2) {
      this.mesh.visible = false;
      if (this.points.length) {
        for (const p of this.points) this._pool.push(p);
        this.points.length = 0;
      }
      return;
    }
    this.mesh.visible = true;
    this.timer -= dt;
    for (let i = this.points.length - 1; i >= 0; i--) {
      const p = this.points[i];
      p.age += dt;
      if (p.age >= 2.6) {
        this.points.splice(i, 1);
        this._pool.push(p);
      }
    }
    if (this.timer <= 0) {
      this.timer = 0.05;
      const fx = Math.sin(heading), fz = Math.cos(heading);
      const bx = playerPos.x - fx * 1.15;
      const bz = playerPos.z - fz * 1.15;
      const s = ocean.sample(bx, bz, this.scratch);
      this.push(bx, bz, s.height + 0.04, 0.16 + speed * 0.022);
    }
    const n = this.points.length;
    if (n < 2) { this.mesh.visible = false; return; }
    const dirX = Math.sin(heading), dirZ = Math.cos(heading);
    const px = Math.cos(heading), pz = -Math.sin(heading);
    for (let i = 0; i < n; i++) {
      const p = this.points[i];
      const w = p.width * (0.4 + Math.min(1, p.age * 1.4)) * (1 + p.age * 0.4);
      const a = 0.3 * (1 - p.age / 2.6);
      const idx = i * 2;
      this.positions[idx * 3] = p.x + px * w;
      this.positions[idx * 3 + 1] = p.y;
      this.positions[idx * 3 + 2] = p.z + pz * w;
      this.positions[idx * 3 + 3] = p.x - px * w;
      this.positions[idx * 3 + 4] = p.y;
      this.positions[idx * 3 + 5] = p.z - pz * w;
      this.colors[idx * 4] = 0.92; this.colors[idx * 4 + 1] = 0.97; this.colors[idx * 4 + 2] = 1.0; this.colors[idx * 4 + 3] = a;
      this.colors[idx * 4 + 4] = 0.92; this.colors[idx * 4 + 5] = 0.97; this.colors[idx * 4 + 6] = 1.0; this.colors[idx * 4 + 7] = a;
    }
    this.geo.setDrawRange(0, (n - 1) * 6);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}

export class Player {
  constructor(scene, terrain, ocean, vehicleModels = null) {
    this.scene = scene;
    this.terrain = terrain;
    this.ocean = ocean;

    this.root = new THREE.Group();
    scene.add(this.root);

    this.boat = (vehicleModels && vehicleModels.paper_boat) ? vehicleModels.paper_boat.clone() : makePaperBoat();
    if (!this.boat.userData.nightLight) {
      const l = new THREE.PointLight(0xffc06a, 3.2, 16, 2);
      l.position.set(0, 0.7, -1.1);
      this.boat.add(l);
      this.boat.userData.nightLight = l;
    }

    if (vehicleModels && vehicleModels.rally_car) {
      this.car = vehicleModels.rally_car.clone();
      this.car.scale.setScalar(1.85);
      const wheels = [];
      this.car.traverse((o) => {
        if (o.isMesh && /^Wheel_(FL|FR|RL|RR)$/.test(o.name)) wheels.push(o);
      });
      this.car.userData.wheels = wheels;
      const spot = new THREE.SpotLight(0xfff1c9, 0, 65, 0.5, 0.5, 1.4);
      spot.position.set(0, 0.7, 1.2);
      const tgt = new THREE.Object3D();
      tgt.position.set(0, -0.5, 24);
      this.car.add(tgt);
      spot.target = tgt;
      this.car.add(spot);
      this.car.userData.nightLight = spot;
    } else {
      this.car = makeToyCar();
      this.car.scale.setScalar(2.0);
    }

    if (vehicleModels && vehicleModels.paper_plane) {
      this.plane = vehicleModels.paper_plane.clone();
      this.plane.scale.setScalar(1.35);
      this.plane.traverse((o) => {
        if (o.name === 'Wing_L') this.plane.userData.wingL = o;
        if (o.name === 'Wing_R') this.plane.userData.wingR = o;
      });
      const pl = new THREE.PointLight(0xffc06a, 2.5, 18, 2);
      pl.position.set(0, 0.1, -1.35);
      this.plane.add(pl);
      this.plane.userData.nightLight = pl;
    } else {
      this.plane = makePaperPlane();
      this.plane.scale.setScalar(1.35);
    }

    this.root.add(this.boat);
    this.root.add(this.car);
    this.root.add(this.plane);

    this.mode = 'boat';
    this._bindModels();

    this.position = new THREE.Vector3(0, 0, 0);
    this.heading = 0;
    this.pitch = 0;
    this.roll = 0;
    this.vy = 0;
    this.airborne = false;
    this.speed = 0;
    this.maxSpeed = 16;
    this.velocity = new THREE.Vector3();
    this.wake = new Wake(scene);
    this.contrailL = new Contrail(scene);
    this.contrailR = new Contrail(scene);
    this._wingTipL = new THREE.Vector3();
    this._wingTipR = new THREE.Vector3();

    this.nightFactor = 0;
    this.switchAnim = 1;
    this.wheelSpin = 0;
    this.bobPhase = Math.random() * 10;
    this.scatter = null;
    this.landmarks = null;
    this.wildlife = null;
    this._hitBuf = [];
    this._collideBuf = [];
    this.impactFlash = 0;
    this.windPush = new THREE.Vector2();
    this.spin = 0;

    this._qYaw = new THREE.Quaternion();
    this._qTilt = new THREE.Quaternion();
    this._qPitch = new THREE.Quaternion();
    this._qRoll = new THREE.Quaternion();
    this._leanQ = new THREE.Quaternion();
    this._q = new THREE.Quaternion();
    this._axisX = new THREE.Vector3(1, 0, 0);
    this._axisZ = new THREE.Vector3(0, 0, 1);
    this._wave = { height: 0, nx: 0, ny: 1, nz: 0 };
    this._normal = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._cEndL = new THREE.Vector3();
    this._cEndR = new THREE.Vector3();

    // switch flash ring
    const ringGeo = new THREE.RingGeometry(0.8, 1.05, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color: '#fff6dc', transparent: true, opacity: 0, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    scene.add(this.ring);
    this.ringT = 0;

    this.spray = this._makeSpray();
  }

  _makeSpray() {
    const count = 120;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    const life = new Float32Array(count);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: '#e9f6ff', size: 0.24, transparent: true, opacity: 0.75,
      depthWrite: false, sizeAttenuation: true, map: dropletTexture(), alphaTest: 0.05,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    this.scene.add(points);
    return { points, pos, vel, life, count, geo, mat, cursor: 0 };
  }

  emitSpray(n, x, y, z, strength = 1) {
    const s = this.spray;
    for (let i = 0; i < n; i++) {
      const idx = s.cursor % s.count;
      s.cursor++;
      s.pos[idx * 3] = x + (Math.random() - 0.5) * 1.6;
      s.pos[idx * 3 + 1] = y + Math.random() * 0.4;
      s.pos[idx * 3 + 2] = z + (Math.random() - 0.5) * 1.6;
      s.vel[idx * 3] = (Math.random() - 0.5) * 3.5 * strength;
      s.vel[idx * 3 + 1] = (1.5 + Math.random() * 3) * strength;
      s.vel[idx * 3 + 2] = (Math.random() - 0.5) * 3.5 * strength;
      s.life[idx] = 0.7 + Math.random() * 0.5;
    }
  }

  _updateSpray(dt) {
    const s = this.spray;
    let any = false;
    for (let i = 0; i < s.count; i++) {
      if (s.life[i] <= 0) continue;
      any = true;
      s.life[i] -= dt;
      s.vel[i * 3 + 1] -= 9.8 * dt;
      s.pos[i * 3] += s.vel[i * 3] * dt;
      s.pos[i * 3 + 1] += s.vel[i * 3 + 1] * dt;
      s.pos[i * 3 + 2] += s.vel[i * 3 + 2] * dt;
      if (s.life[i] <= 0) s.pos[i * 3 + 1] = -999;
    }
    s.geo.attributes.position.needsUpdate = true;
    s.points.visible = any;
  }

  get speedKmh() { return Math.abs(this.speed) * 3.6; }
  get isBoat() { return this.mode === 'boat'; }

  // ---------------------------------------------------------------------
  // Vehicle switching without shader recompiles
  //
  // Three.js bakes the *number* of scene lights into every material shader.
  // The old code hid whole vehicle groups, which hid their Point/Spot lights,
  // so every boat<->car<->plane swap changed the light count and forced a
  // full-scene shader rebuild — the long freeze while transforming.
  //
  // Now every vehicle group (and its light) stays in the scene forever; only
  // the meshes are hidden. The light count never changes, so switching is
  // just a couple of boolean writes and a tiny scale animation.
  // ---------------------------------------------------------------------
  _bindModels() {
    this._models = {
      boat: [this.boat, 1],
      car: [this.car, 1.85],
      plane: [this.plane, 1.35],
    };
    for (const key in this._models) {
      const m = this._models[key][0];
      m.visible = true;
      const meshes = [];
      m.traverse((o) => { if (o.isMesh) meshes.push(o); });
      m.userData.meshes = meshes;
      // inactive lights keep contributing to the shader light count but emit nothing
      if (m.userData.nightLight) m.userData.nightLight.intensity = 0;
    }
    this._setActiveModel(this.mode);
  }

  _showMeshes(model, on) {
    const list = model.userData.meshes;
    if (!list) return;
    for (let i = 0; i < list.length; i++) list[i].visible = on;
  }

  _setActiveModel(mode, prev = null) {
    if (!this._models) return;
    for (const key in this._models) {
      const m = this._models[key][0];
      m.visible = true; // keep child lights active so the shader light count is stable
      this._showMeshes(m, key === mode || key === prev);
      m.scale.setScalar(this._models[key][1]);
    }
  }

  // used by the loading screen: compile every vehicle mesh + light combination once
  showAllForCompile() {
    if (!this._models) return;
    for (const key in this._models) {
      const m = this._models[key][0];
      m.visible = true;
      this._showMeshes(m, true);
      m.scale.setScalar(this._models[key][1]);
    }
  }

  applySwitchVisibility() { this._setActiveModel(this.mode, this._prevMode); }


  switchMode(mode, silent = false) {
    if (this.mode === mode) return;
    this._prevMode = this.mode;
    this.mode = mode;
    this.switchAnim = 0;
    this.ringT = 1;
    this.ring.position.set(this.position.x, this.position.y + 0.4, this.position.z);
    if (!silent) {
      this.emitSpray(mode === 'car' ? 24 : 30, this.position.x, this.position.y + 0.3, this.position.z, 1.2);
      if (this.onSwitch) this.onSwitch(mode);
    }
  }

  launchPlane() {
    if (this.mode === 'plane') {
      const gh = this.terrain.heightAt(this.position.x, this.position.z);
      this.switchMode(gh > -0.6 ? 'car' : 'boat');
      return;
    }
    this.switchMode('plane');
    this.speed = Math.max(this.speed, 22);
    this.vy = Math.max(this.vy, 9.5);
    this.pitch = 0.22;
    this.roll = 0;
    this.position.y += 1.6;
  }

  placeAt(x, z) {
    const h = this.terrain.heightAt(x, z);
    const mode = h > -0.55 ? 'car' : 'boat';
    this.position.set(x, h, z);
    this.mode = mode;
    this._prevMode = null;
    this.switchAnim = 1;
    this._setActiveModel(mode);
    this.speed = 0;
    this.vy = 0;
    this.pitch = 0;
    this.roll = 0;
    this.airborne = false;
    this.velocity.set(0, 0, 0);
    if (mode === 'boat') {
      const s = this.ocean.sample(x, z, this._wave);
      this.position.y = s.height + 0.2;
    }
  }

  applyImpulse(dx, dz, force) {
    this.velocity.x += dx * force;
    this.velocity.z += dz * force;
    this.speed += force * 0.35;
    this.emitSpray(30, this.position.x, this.position.y + 0.5, this.position.z, 1.6);
  }

  // steady wind pull (tornado). Sucks, spins, and lifts Boat, Car, AND Paper Plane!
  addWindPush(dx, dz, tx, tz, force) {
    const strength = 5.5 + force * 18;
    const ax = dx * 0.55 + tx * 1.15;
    const az = dz * 0.55 + tz * 1.15;
    const len = Math.hypot(ax, az) || 1;
    const blend = 0.32;
    this.windPush.x += ((ax / len) * strength - this.windPush.x) * blend;
    this.windPush.y += ((az / len) * strength - this.windPush.y) * blend;
    this.spin += force * 0.075;
    // Vortex updraft lifts the player into the air!
    if (force > 0.28) {
      this.vy = Math.max(this.vy, force * 11.5);
      if (this.mode === 'car') this.airborne = true;
      if (this.mode === 'plane') {
        this.roll += force * 0.09;
        this.pitch = clamp(this.pitch + force * 0.02, -0.78, 0.72);
      }
    }
    if (Math.random() < 0.45) {
      this.emitSpray(3, this.position.x, this.position.y + 0.6, this.position.z, 0.9 + force);
    }
  }

  // push the player out of solid trunks, rocks, huts, sea stacks...
  _resolveCollisions(dt) {
    const hits = this._collideBuf;
    hits.length = 0;
    if (this.scatter) this.scatter.collidersNear(this.position.x, this.position.z, hits);
    if (this.landmarks && this.landmarks.collidersNear) this.landmarks.collidersNear(this.position.x, this.position.z, hits);
    if (this.wildlife && this.wildlife.collidersNear) this.wildlife.collidersNear(this.position.x, this.position.z, hits);

    const selfR = this.mode === 'car' ? 1.5 : 1.15;
    let worst = 0, nx = 0, nz = 0;
    for (const c of hits) {
      // ignore things the player is flying over (or below)
      if (c.y !== undefined) {
        const top = c.y + (c.h || 6);
        if (this.position.y > top - 0.4 || this.position.y < c.y - 6) continue;
      }
      const dx = this.position.x - c.x;
      const dz = this.position.z - c.z;
      const min = c.r + selfR;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min || d2 < 1e-6) continue;
      const d = Math.sqrt(d2);
      const push = min - d;
      const ux = dx / d, uz = dz / d;
      this.position.x += ux * push;
      this.position.z += uz * push;
      if (push > worst) { worst = push; nx = ux; nz = uz; }
    }
    if (worst > 0.001) {
      // Non-sticky normal-projected sliding: preserve tangential momentum!
      const vn = this.velocity.x * nx + this.velocity.z * nz;
      if (vn < 0) {
        const restitution = 0.22;
        this.velocity.x -= nx * vn * (1 + restitution);
        this.velocity.z -= nz * vn * (1 + restitution);
      }
      const fwdX = Math.sin(this.heading), fwdZ = Math.cos(this.heading);
      const fwdProj = this.velocity.x * fwdX + this.velocity.z * fwdZ;
      const impact = Math.min(1, Math.abs(vn) / 18);
      this.speed = lerp(this.speed, fwdProj, 0.55) * (0.94 - impact * 0.12);
      this.impactFlash = Math.min(1, this.impactFlash + impact * 0.6);
      if (impact > 0.18 && Math.random() < 0.6) {
        this.emitSpray(6, this.position.x + nx * 0.8, this.position.y + 0.4, this.position.z + nz * 0.8, 0.8 + impact);
      }
    }
    if (this.impactFlash > 0) this.impactFlash *= Math.exp(-dt * 5);
  }

  update(dt, input, weather, time) {
    const t = this.terrain;
    const groundH = t.heightAt(this.position.x, this.position.z);

    // water <-> land transformation with smooth cross-morph & momentum preservation
    if (this.mode === 'boat' && groundH > -0.25) {
      this.switchMode('car');
      this.vy = Math.max(0, this.vy);
    } else if (this.mode === 'car' && groundH < -1.35 && !this.airborne) {
      this.switchMode('boat');
    }

    const throttle = input.throttle;
    // screen-right is -X when facing +Z, so invert the raw steer axis
    const steer = -input.steer;
    const boost = input.boost;
    const brake = input.brake;
    const yawTrim = -(input.yawTrim || 0);

    let maxSpeed;
    if (this.mode === 'plane') {
      // --- 6-DOF Paper Plane Aerodynamics ---
      const targetMax = boost ? 46 : 31;
      const thrust = boost ? 22 : (brake ? -10 : 8);
      this.speed += (thrust - (this.speed - 16) * 0.35) * dt;
      // Gravity accelerates dives and slows climbs
      this.speed -= Math.sin(this.pitch) * 14.0 * dt;
      this.speed = clamp(this.speed, 6.5, targetMax);

      // Pitch (W = dive/faster, S = pull up/climb) & Roll (A/D = bank)
      const targetRoll = steer * 0.88;
      this.roll = lerp(this.roll, targetRoll, 1 - Math.exp(-dt * 5.2));
      this.pitch = clamp(this.pitch - throttle * 1.15 * dt, -0.78, 0.72);
      if (throttle === 0) this.pitch = lerp(this.pitch, -0.02, 1 - Math.exp(-dt * 1.4));

      // Gentle stall recovery if airspeed drops too low
      if (this.speed < 11) {
        this.pitch = lerp(this.pitch, -0.35, 1 - Math.exp(-dt * 2.5));
      }

      // Bank-coupled turn + Q/E yaw trim
      this.heading += (Math.sin(this.roll) * 1.55 + yawTrim * 0.9) * dt;

      const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading);

      // Aerodynamic lift + thermals + ground effect over ocean
      const lift = clamp(this.speed / 22, 0.25, 1.4) * 9.8 + sp * this.speed * 0.45;
      const thermal = this.landmarks && this.landmarks.getThermalAt ? this.landmarks.getThermalAt(this.position.x, this.position.z) : 0;
      const waveSurf = this.ocean.sample(this.position.x, this.position.z, this._wave).height;
      const surfH = Math.max(groundH, waveSurf);
      const altAboveSurf = this.position.y - surfH;
      const groundEffect = altAboveSurf < 3.5 ? (1 - altAboveSurf / 3.5) * 6.5 : 0;

      const targetVy = sp * this.speed + (lift - 9.8) * 0.55 + thermal * 0.55 + groundEffect * 0.35;
      this.vy = lerp(this.vy, targetVy, 1 - Math.exp(-dt * 3.8));

      // Wind drift from weather
      const windX = weather ? Math.cos(weather.windDir || 0.4) * weather.wind * 3.5 : 0;
      const windZ = weather ? Math.sin(weather.windDir || 0.4) * weather.wind * 3.5 : 0;

      this.velocity.x = fx * cp * this.speed + windX;
      this.velocity.z = fz * cp * this.speed + windZ;
      this.position.y += this.vy * dt;

      // Ground-effect wave spray when skimming water
      if (waveSurf > groundH && altAboveSurf < 2.6 && Math.random() < dt * 28) {
        this.emitSpray(2, this.position.x, waveSurf + 0.15, this.position.z, 0.9);
      }

      // Touchdown transitions
      if (this.position.y <= surfH + 0.35) {
        if (waveSurf > groundH - 0.3) {
          this.position.y = waveSurf + 0.25;
          this.vy = 0;
          this.switchMode('boat');
        } else {
          this.position.y = groundH + 0.25;
          this.vy = 0;
          this.switchMode('car');
        }
      }
    } else if (this.mode === 'boat') {
      maxSpeed = boost ? 29 : 18;
      const target = throttle > 0 ? maxSpeed : throttle < 0 ? -5.5 : 0;
      const accelRate = throttle !== 0 ? 1.45 : 0.65;
      this.speed += (target - this.speed) * (1 - Math.exp(-dt * accelRate));
      const turn = steer * (0.65 + 0.4 * Math.min(1, Math.abs(this.speed) / 14));
      this.heading += turn * dt * (this.speed < -0.2 ? -1 : 1);
      // wind/current drift
      const cur = Math.sin(time * 0.07) * 0.28;
      this.velocity.x = Math.sin(this.heading) * this.speed + Math.cos(this.heading) * cur;
      this.velocity.z = Math.cos(this.heading) * this.speed - Math.sin(this.heading) * cur;
    } else {
      maxSpeed = boost ? 38 : 24;
      const rf = t.roadFactor ? t.roadFactor(this.position.x, this.position.z, groundH) : 0;
      const offroad = groundH < 2.4 && rf < 0.25;
      const limit = maxSpeed * (offroad ? 0.78 : rf > 0.3 ? 1.12 : 1.0);
      if (throttle > 0) this.speed += (limit - this.speed) * (1 - Math.exp(-dt * 1.8));
      else if (throttle < 0) this.speed += (-limit * 0.34 - this.speed) * (1 - Math.exp(-dt * 2.0));
      else this.speed *= Math.exp(-dt * 1.05);
      if (brake) this.speed *= Math.exp(-dt * 3.4);
      this.speed = clamp(this.speed, -limit * 0.5, limit);

      // steering with speed
      const steerRate = 1.85 * clamp(Math.abs(this.speed) / 7, 0.2, 1.25);
      this.heading += steer * steerRate * dt * Math.sign(this.speed || 1) * (brake ? 1.45 : 1);
      this.heading += steer * dt * 0.55 * Math.sign(this.speed || 1);

      // slope gravity
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      const hAhead = t.heightAt(this.position.x + fx * 3, this.position.z + fz * 3);
      const slope = (hAhead - groundH) / 3;
      if (!this.airborne) this.speed -= slope * dt * 24;

      // lateral slip (Forza drift feel)
      const slip = steer * Math.abs(this.speed) * (brake ? 0.075 : 0.025);
      this.velocity.x = fx * this.speed + Math.cos(this.heading) * slip;
      this.velocity.z = fz * this.speed - Math.sin(this.heading) * slip;

      // wheels
      this.wheelSpin += this.speed * dt * 2.4;
      if (this.car.userData.wheels) {
        for (const w of this.car.userData.wheels) w.rotation.x = this.wheelSpin;
      }
    }

    // integrate
    const prevX = this.position.x, prevZ = this.position.z;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.position.x += this.velocity.y * 0; // reserve
    this.velocity.x *= Math.exp(-dt * 0.02);
    this.velocity.z *= Math.exp(-dt * 0.02);

    this._resolveCollisions(dt);

    // tornado / gale drag + vertical vortex lift
    if (this.windPush.lengthSq() > 1e-5) {
      this.position.x += this.windPush.x * dt;
      this.position.z += this.windPush.y * dt;
      this.heading += this.spin * dt;
      this.velocity.x += this.windPush.x * 0.18;
      this.velocity.z += this.windPush.y * 0.18;
      if (this.vy > 0.2 && this.mode === 'boat') {
        this.position.y += this.vy * dt;
        this.vy -= 14 * dt;
      }
      this.windPush.multiplyScalar(Math.exp(-dt * 1.1));
      this.spin *= Math.exp(-dt * 1.6);
      if (this.windPush.length() > 22) this.windPush.setLength(22);
    }

    // Non-sticky shoreline sliding for the boat (never snap back to prevX/prevZ)
    if (this.mode === 'boat') {
      const gh = t.heightAt(this.position.x, this.position.z);
      const surf = this.ocean.sample(this.position.x, this.position.z, this._wave).height;
      if (gh > surf - 0.32) {
        t.normalAt(this.position.x, this.position.z, 1.5, this._normal);
        const nx = this._normal.x, nz = this._normal.z;
        const len = Math.hypot(nx, nz) || 1;
        const ux = nx / len, uz = nz / len;
        this.position.x += ux * 0.35;
        this.position.z += uz * 0.35;
        const vn = this.velocity.x * ux + this.velocity.z * uz;
        if (vn < 0) {
          this.velocity.x -= ux * vn * 1.15;
          this.velocity.z -= uz * vn * 1.15;
          this.speed *= 0.88;
        }
      }
    }

    // surface height & orientation
    if (this.mode === 'plane') {
      this.root.position.copy(this.position);
      this._qYaw.setFromAxisAngle(UP, this.heading);
      this._qPitch.setFromAxisAngle(this._axisX, -this.pitch);
      this._qRoll.setFromAxisAngle(this._axisZ, -this.roll);
      this._q.copy(this._qYaw).multiply(this._qPitch).multiply(this._qRoll);
      this.root.quaternion.slerp(this._q, 1 - Math.exp(-dt * 9));

      // Subtle wing flex under speed & bank
      const flex = Math.sin(time * 14) * 0.012 * (this.speed / 30) + Math.abs(this.roll) * 0.05;
      if (this.plane.userData.wingL) this.plane.userData.wingL.rotation.z = flex;
      if (this.plane.userData.wingR) this.plane.userData.wingR.rotation.z = -flex;
    } else if (this.mode === 'boat') {
      const s = this.ocean.sample(this.position.x, this.position.z, this._wave);
      const floor = t.heightAt(this.position.x, this.position.z);
      const targetY = Math.max(s.height + 0.2, floor + 0.32);
      if (this.position.y > targetY + 0.4 && this.vy > -2) {
        // airborne from a tornado or wave jump
        this.vy -= 16 * dt;
        this.position.y = Math.max(targetY, this.position.y + this.vy * dt);
      } else {
        this.position.y = lerp(this.position.y, targetY, 1 - Math.exp(-dt * 12));
        this.vy = 0;
      }
      // bobbing
      this.bobPhase += dt * (1.4 + Math.abs(this.speed) * 0.05);
      const bob = Math.sin(this.bobPhase) * 0.045;
      this.root.position.set(this.position.x, this.position.y + bob, this.position.z);

      this._normal.set(s.nx, s.ny, s.nz);
      this._qYaw.setFromAxisAngle(UP, this.heading);
      this._qTilt.setFromUnitVectors(UP, this._normal);
      this._q.copy(this._qTilt).multiply(this._qYaw);
      // bow lift with speed
      const pitch = -this.speed * 0.006;
      this._qPitch.setFromAxisAngle(this._axisX, pitch);
      this._q.multiply(this._qPitch);
      this.root.quaternion.slerp(this._q, 1 - Math.exp(-dt * 4.5));
      // gentle roll into turns
      this._qRoll.setFromAxisAngle(this._axisZ, -steer * Math.min(1, Math.abs(this.speed) / 16) * 0.12);
      this.root.quaternion.multiply(this._qRoll);

      if (Math.abs(this.speed) > 3 && Math.random() < dt * 14) {
        const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
        this.emitSpray(2, this.position.x + fx * 1.4, this.position.y + 0.15, this.position.z + fz * 1.4, 0.5 + Math.abs(this.speed) / 26);
      }
    } else {
      // Car suspension, gravity & airtime (never glued to cliffs)
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      const px = Math.cos(this.heading), pz = -Math.sin(this.heading);
      const targetH = Math.max(
        t.heightAt(this.position.x, this.position.z),
        t.heightAt(this.position.x + fx * 1.3, this.position.z + fz * 1.3),
        t.heightAt(this.position.x - fx * 1.3, this.position.z - fz * 1.3),
        t.heightAt(this.position.x + px * 1.0, this.position.z + pz * 1.0),
        t.heightAt(this.position.x - px * 1.0, this.position.z - pz * 1.0)
      ) + 0.14;

      const prevY = this.position.y;
      const rise = (targetH - prevY);
      // Launch into air when cresting a ridge fast
      if (!this.airborne && prevY > targetH + 0.35) {
        this.airborne = true;
        this.vy = Math.max(this.vy, Math.min(8, Math.abs(this.speed) * 0.18));
      }
      if (this.airborne || this.position.y > targetH + 0.22) {
        this.airborne = true;
        this.vy -= 22.0 * dt;
        this.position.y += this.vy * dt;
        if (this.position.y <= targetH) {
          if (this.vy < -6) this.emitSpray(10, this.position.x, targetH + 0.2, this.position.z, 1.1);
          this.position.y = targetH;
          this.vy = 0;
          this.airborne = false;
        }
      } else {
        this.vy = rise / Math.max(dt, 0.001);
        this.vy = clamp(this.vy, -12, 14);
        this.position.y = lerp(this.position.y, targetH, 1 - Math.exp(-dt * 18));
        this.airborne = false;
      }

      this.root.position.copy(this.position);
      t.normalAt(this.position.x, this.position.z, 2.1, this._normal);
      this._qYaw.setFromAxisAngle(UP, this.heading);
      this._qTilt.setFromUnitVectors(UP, this._normal);
      this._q.copy(this._qTilt).multiply(this._qYaw);
      this.root.quaternion.slerp(this._q, 1 - Math.exp(-dt * (this.airborne ? 2.5 : 8)));
      // body lean
      this._leanQ.setFromAxisAngle(this._axisZ, -steer * Math.min(1, Math.abs(this.speed) / 18) * 0.09);
      this.root.quaternion.multiply(this._leanQ);
    }

    // Smooth cross-morph animation between Boat, Car, and Paper Plane.
    // Only meshes are toggled: the groups (and their lights) stay visible so
    // no shader permutation is rebuilt during a transform.
    if (this.switchAnim < 1) {
      this.switchAnim = Math.min(1, this.switchAnim + dt * 2.4);
      const t = this.switchAnim;
      const easeIn = 1 - Math.pow(1 - t, 3);
      const easeOut = Math.max(0, 1 - t * 1.4);
      const models = this._models;
      for (const k in models) {
        const [mdl, base] = models[k];
        if (k === this.mode) {
          this._showMeshes(mdl, true);
          mdl.scale.setScalar(base * (0.25 + 0.75 * easeIn + Math.sin(t * Math.PI) * 0.12));
        } else if (k === this._prevMode && easeOut > 0.01) {
          this._showMeshes(mdl, true);
          mdl.scale.setScalar(base * easeOut);
        } else {
          this._showMeshes(mdl, false);
          mdl.scale.setScalar(base);
        }
      }
      if (this.switchAnim >= 1) this._prevMode = null;
    } else {
      this._setActiveModel(this.mode);
    }

    // ring effect
    if (this.ringT > 0) {
      this.ringT = Math.max(0, this.ringT - dt * 2.2);
      const s = 1 + (1 - this.ringT) * 7;
      this.ring.scale.setScalar(s);
      this.ring.material.opacity = this.ringT * 0.55;
    }

    // night lights — every light stays in the scene, only intensity changes
    const nf = this.nightFactor;
    this.boat.userData.nightLight.intensity = this.mode === 'boat' ? 1.2 + nf * 6 : 0;
    this.plane.userData.nightLight.intensity = this.mode === 'plane' ? 1.0 + nf * 5 : 0;
    this.car.userData.nightLight.intensity = this.mode === 'car' ? nf * 90 : 0;

    // Wingtip contrails for Paper Plane
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = Math.cos(this.heading), rz = -Math.sin(this.heading);
    this._wingTipL.set(this.position.x + rx * 2.1 - fx * 1.4, this.position.y + 0.35, this.position.z + rz * 2.1 - fz * 1.4);
    this._wingTipR.set(this.position.x - rx * 2.1 - fx * 1.4, this.position.y + 0.35, this.position.z - rz * 2.1 - fz * 1.4);
    this._cEndL.copy(this._wingTipL); this._cEndL.y += 0.08;
    this._cEndR.copy(this._wingTipR); this._cEndR.y += 0.08;
    this.contrailL.update(dt, this.mode === 'plane', this._wingTipL, this._cEndL, this.speed);
    this.contrailR.update(dt, this.mode === 'plane', this._wingTipR, this._cEndR, this.speed);

    this.wake.update(dt, this.position, this.heading, Math.abs(this.speed), this.ocean, this.mode);
    this._updateSpray(dt);

    // submersion safety
    if (this.mode === 'car') {
      const gh = t.heightAt(this.position.x, this.position.z);
      if (gh < -1.2) this.position.y = Math.max(this.position.y, -0.4);
    }
  }
}
