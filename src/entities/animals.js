import * as THREE from 'three';
import { mulberry32, clamp, lerp } from '../core/noise.js';
import { BIOMES } from '../world/terrain.js';
import { cloneRiggedModel } from '../world/models.js';

const UP = new THREE.Vector3(0, 1, 0);

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.78, flatShading: false, ...opts });
}

function makeBird() {
  const g = new THREE.Group();
  const bodyMat = mat('#3f4750', { side: THREE.DoubleSide });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 5), bodyMat);
  body.scale.set(0.8, 0.75, 2.1);
  g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 6, 5), mat('#e8e4da'));
  head.position.set(0, 0.08, 0.44);
  g.add(head);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.28, 5), mat('#e0a84a'));
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, 0.07, 0.62);
  g.add(beak);
  const wingGeo = new THREE.BufferGeometry();
  wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0.2, 1.5, 0.05, -0.1, 0, 0, -0.35,
  ], 3));
  wingGeo.computeVertexNormals();
  const wl = new THREE.Mesh(wingGeo, bodyMat);
  const wr = new THREE.Mesh(wingGeo, bodyMat);
  wr.scale.x = -1;
  g.add(wl, wr);
  g.userData.wings = [wl, wr];
  g.scale.setScalar(1.4);
  return g;
}

function makeDeer() {
  const g = new THREE.Group();
  const fur = mat('#8a6040');
  const dark = mat('#5c3f2a');
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.72, 0.66), fur);
  body.position.y = 1.0;
  body.castShadow = true;
  g.add(body);
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.75, 0.3), fur);
  neck.position.set(0, 1.45, 0.55);
  neck.rotation.x = -0.35;
  g.add(neck);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.6), fur);
  head.position.set(0, 1.78, 0.78);
  g.add(head);
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.18), dark);
  nose.position.set(0, 1.74, 1.06);
  g.add(nose);
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.22, 4), dark);
    ear.position.set(sx * 0.14, 1.98, 0.7);
    ear.rotation.z = sx * 0.35;
    g.add(ear);
    for (let a = 0; a < 3; a++) {
      const tine = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.4, 4), mat('#d8c9a8'));
      tine.position.set(sx * 0.16, 2.1 + a * 0.08, 0.66 - a * 0.1);
      tine.rotation.z = sx * (0.5 + a * 0.25);
      tine.rotation.x = -0.2;
      g.add(tine);
    }
  }
  const legs = [];
  const legGeo = new THREE.BoxGeometry(0.16, 0.9, 0.16);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, dark);
      leg.position.set(sx * 0.5, 0.45, sz * 0.32);
      leg.castShadow = true;
      g.add(leg);
      legs.push(leg);
    }
  }
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.1), mat('#e8ddc8'));
  tail.position.set(0, 1.25, -0.38);
  g.add(tail);
  g.userData.legs = legs;
  g.scale.setScalar(1.15);
  return g;
}

function makeFish() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.8, 5), mat('#7fa8b8', { metalness: 0.5, roughness: 0.35 }));
  body.rotation.x = -Math.PI / 2;
  g.add(body);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.34, 4), mat('#c9dbe2', { metalness: 0.4, roughness: 0.3 }));
  tail.rotation.x = Math.PI / 2;
  tail.position.z = -0.5;
  g.add(tail);
  g.scale.setScalar(1.4);
  return g;
}

function makeWhale() {
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: '#3b4f5a', roughness: 0.52, flatShading: false });
  const belly = new THREE.MeshStandardMaterial({ color: '#cfd9d5', roughness: 0.68, flatShading: false });

  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), skin);
  body.scale.set(2.8, 2.1, 9.6);
  body.position.y = 0.9;
  g.add(body);

  const under = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 7), belly);
  under.scale.set(2.4, 1.2, 7.6);
  under.position.set(0, -0.2, 0.4);
  g.add(under);

  const head = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), skin);
  head.scale.set(2.2, 1.7, 3.4);
  head.position.set(0, 1.0, 6.8);
  g.add(head);

  const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.7, 5), skin);
  dorsal.scale.z = 0.35;
  dorsal.rotation.x = -0.35;
  dorsal.position.set(0, 3.1, -1.6);
  g.add(dorsal);

  for (const sx of [-1, 1]) {
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.55, 4.8, 5), skin);
    fin.scale.z = 0.3;
    fin.rotation.z = sx * 1.08;
    fin.rotation.x = 0.42;
    fin.position.set(sx * 2.6, 0.4, 1.6);
    g.add(fin);
  }

  const tail = new THREE.Group();
  tail.position.set(0, 0.9, -8.4);
  const fluke = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 5), skin);
  fluke.scale.set(4.4, 0.3, 1.8);
  fluke.position.z = -1.4;
  tail.add(fluke);
  g.add(tail);
  g.userData.tail = tail;

  const spout = new THREE.Mesh(
    new THREE.ConeGeometry(0.55, 5.2, 6, 1, true),
    new THREE.MeshBasicMaterial({ color: '#eaf6ff', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })
  );
  spout.position.set(0, 5.4, 6.3);
  g.add(spout);
  g.userData.spout = spout;
  g.scale.setScalar(1.25);
  return g;
}

function makeDolphin() {
  const g = new THREE.Group();
  const skin = mat('#5d7f90', { roughness: 0.5 });
  const belly = mat('#e0e9e7', { roughness: 0.7 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), skin);
  body.scale.set(0.7, 0.7, 2.3);
  g.add(body);
  const under = new THREE.Mesh(new THREE.SphereGeometry(1, 7, 5), belly);
  under.scale.set(0.58, 0.42, 1.9);
  under.position.y = -0.24;
  g.add(under);
  const snout = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.9, 6), skin);
  snout.rotation.x = Math.PI / 2;
  snout.position.set(0, 0.02, 2.2);
  g.add(snout);
  const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.72, 4), skin);
  dorsal.scale.z = 0.3;
  dorsal.position.set(0, 0.75, -0.25);
  g.add(dorsal);
  const tail = new THREE.Group();
  tail.position.set(0, 0, -2.0);
  const fluke = new THREE.Mesh(new THREE.SphereGeometry(1, 6, 4), skin);
  fluke.scale.set(0.85, 0.12, 0.5);
  fluke.position.z = -0.3;
  tail.add(fluke);
  g.add(tail);
  g.userData.tail = tail;
  return g;
}

function makeRay() {
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: '#2e3f4a', roughness: 0.7, side: THREE.DoubleSide, flatShading: true });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 5), skin);
  body.scale.set(0.55, 0.16, 1.5);
  g.add(body);

  const wingGeo = new THREE.BufferGeometry();
  wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0.9, 3.8, 0, 0.15, 0, 0, -1.1,
  ], 3));
  wingGeo.computeVertexNormals();
  const wr = new THREE.Mesh(wingGeo, skin);
  const wl = new THREE.Mesh(wingGeo, skin);
  wl.scale.x = -1;
  g.add(wr, wl);
  g.userData.wings = [wl, wr];

  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.06, 3.4, 4), skin);
  tail.rotation.x = Math.PI / 2;
  tail.position.z = -2.4;
  g.add(tail);
  g.scale.setScalar(1.3);
  return g;
}

function makeGreatBird() {
  const g = makeBird();
  g.scale.setScalar(3.6);
  const crest = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.55, 4), mat('#b8442e'));
  crest.position.set(0, 0.3, 0.34);
  crest.rotation.x = -0.55;
  g.add(crest);
  return g;
}

// ---- dinosaurs -------------------------------------------------------------

function makeSauropod() {
  const g = new THREE.Group();
  const skin = mat('#5d6b4f', { roughness: 0.88 });
  const belly = mat('#9aa07f', { roughness: 0.9 });
  const dark = mat('#49543e', { roughness: 0.9 });

  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 14), skin);
  body.scale.set(2.5, 2.6, 5.0);
  body.position.y = 4.4;
  body.castShadow = true;
  g.add(body);
  const under = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), belly);
  under.scale.set(2.1, 1.6, 4.4);
  under.position.set(0, 3.5, 0.2);
  g.add(under);

  // long neck (several tapering segments)
  const neck = new THREE.Group();
  neck.position.set(0, 5.4, 3.9);
  let ny = 0, nz = 0, segLen = 1.5;
  for (let i = 0; i < 5; i++) {
    const r = 0.72 - i * 0.09;
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r, segLen, 7), skin);
    seg.rotation.x = 0.38;
    seg.position.set(0, ny + 0.6, nz + 0.55);
    neck.add(seg);
    ny += 1.1; nz += 0.7;
  }
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.62, 7, 6), skin);
  head.scale.set(0.85, 0.8, 1.5);
  head.position.set(0, ny + 0.5, nz + 1.2);
  neck.add(head);
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.3, 0.8), dark);
  jaw.position.set(0, ny + 0.18, nz + 1.35);
  neck.add(jaw);
  g.add(neck);
  g.userData.neck = neck;

  // four pillar legs
  const legs = [];
  const legGeo = new THREE.CylinderGeometry(0.55, 0.42, 4.0, 7);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, skin);
      leg.position.set(sx * 1.5, 2.0, sz * 2.9);
      leg.castShadow = true;
      g.add(leg);
      legs.push(leg);
    }
  }
  g.userData.legs = legs;

  // tail
  const tail = new THREE.Group();
  tail.position.set(0, 4.0, -4.7);
  for (let i = 0; i < 4; i++) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.6 - i * 0.13, 0.5 - i * 0.12, 1.6, 6), skin);
    seg.rotation.x = Math.PI / 2;
    seg.position.set(0, 0, -0.8 - i * 1.45);
    tail.add(seg);
  }
  g.add(tail);
  g.userData.tail = tail;
  g.scale.setScalar(1.0);
  return g;
}

function makeStego() {
  const g = new THREE.Group();
  const skin = mat('#6f6a4a', { roughness: 0.9 });
  const plateMat = mat('#8f6a44', { roughness: 0.85 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), skin);
  body.scale.set(1.9, 1.8, 4.0);
  body.position.y = 3.1;
  body.castShadow = true;
  g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.58, 6, 5), skin);
  head.scale.set(0.8, 0.8, 1.5);
  head.position.set(0, 3.0, 4.2);
  g.add(head);
  // back plates
  for (let i = 0; i < 6; i++) {
    const plate = new THREE.Mesh(new THREE.ConeGeometry(0.85, 1.8, 4), plateMat);
    plate.scale.z = 0.28;
    plate.position.set(0, 4.5 + Math.sin(i) * 0.15, 2.2 - i * 1.25);
    plate.rotation.z = Math.PI;
    g.add(plate);
  }
  const legs = [];
  const legGeo = new THREE.CylinderGeometry(0.38, 0.3, 2.2, 6);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, skin);
      leg.position.set(sx * 1.15, 1.1, sz * 2.2);
      leg.castShadow = true;
      g.add(leg);
      legs.push(leg);
    }
  }
  g.userData.legs = legs;
  const tail = new THREE.Group();
  tail.position.set(0, 3.0, -3.8);
  const tseg = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.2, 2.6, 6), skin);
  tseg.rotation.x = Math.PI / 2;
  tseg.position.z = -1.2;
  tail.add(tseg);
  for (const sx of [-1, 1]) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.9, 4), plateMat);
    spike.rotation.z = sx * 1.0;
    spike.position.set(sx * 0.4, 0.25, -1.9);
    tail.add(spike);
  }
  g.add(tail);
  g.userData.tail = tail;
  return g;
}

function makeRaptor() {
  const g = new THREE.Group();
  const skin = mat('#7a5a3c', { roughness: 0.82 });
  const stripe = mat('#4b3626', { roughness: 0.85 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), skin);
  body.scale.set(0.7, 0.8, 1.7);
  body.position.y = 1.6;
  body.castShadow = true;
  g.add(body);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 0.9, 5), skin);
  neck.position.set(0, 2.05, 1.15);
  neck.rotation.x = 0.55;
  g.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.4, 6, 5), skin);
  head.scale.set(0.8, 0.75, 1.5);
  head.position.set(0, 2.35, 1.75);
  g.add(head);
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.6), stripe);
  jaw.position.set(0, 2.18, 1.9);
  g.add(jaw);
  for (let i = 0; i < 3; i++) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.1, 0.25), stripe);
    band.position.set(0, 1.72, 0.6 - i * 0.55);
    g.add(band);
  }
  const legs = [];
  const thighGeo = new THREE.CylinderGeometry(0.17, 0.24, 0.9, 5);
  const shinGeo = new THREE.CylinderGeometry(0.1, 0.14, 1.1, 5);
  for (const sx of [-1, 1]) {
    const thigh = new THREE.Mesh(thighGeo, skin);
    thigh.position.set(sx * 0.5, 1.15, -0.1);
    g.add(thigh);
    const shin = new THREE.Mesh(shinGeo, skin);
    shin.position.set(sx * 0.5, 0.55, 0.15);
    g.add(shin);
    legs.push(thigh, shin);
  }
  g.userData.legs = legs;
  const tail = new THREE.Group();
  tail.position.set(0, 1.55, -1.5);
  for (let i = 0; i < 3; i++) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.2 - i * 0.05, 0.25 - i * 0.06, 1.1, 5), skin);
    seg.rotation.x = Math.PI / 2;
    seg.position.z = -0.45 - i * 0.95;
    tail.add(seg);
  }
  g.add(tail);
  g.userData.tail = tail;
  const arms = [];
  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.6, 4), skin);
    arm.position.set(sx * 0.5, 1.65, 0.9);
    arm.rotation.x = -0.9;
    g.add(arm);
    arms.push(arm);
  }
  g.userData.arms = arms;
  g.scale.setScalar(1.15);
  return g;
}

function makeCrab() {
  const g = new THREE.Group();
  const shell = mat('#c0552e', { roughness: 0.7 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.35, 7, 5), shell);
  body.scale.set(1.35, 0.5, 0.9);
  body.position.y = 0.14;
  g.add(body);
  const claws = [];
  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.28, 4), shell);
    arm.position.set(sx * 0.42, 0.14, 0.24);
    arm.rotation.z = sx * 0.9;
    g.add(arm);
    const claw = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.24, 4), shell);
    claw.position.set(sx * 0.55, 0.2, 0.34);
    claw.rotation.z = sx * 1.4;
    g.add(claw);
    claws.push(claw);
  }
  const legs = [];
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.3, 3), shell);
      leg.position.set(sx * 0.36, 0.08, -0.1 + i * 0.18);
      leg.rotation.z = sx * 1.1;
      g.add(leg);
      legs.push(leg);
    }
  }
  g.userData.legs = legs;
  g.userData.claws = claws;
  return g;
}

function makeButterfly() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.16, 3), mat('#2a2620'));
  g.add(body);
  const wingGeo = new THREE.BufferGeometry();
  wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0.02, 0.16, 0.02, 0.09, 0.13, 0, -0.04,
  ], 3));
  wingGeo.computeVertexNormals();
  const wmat = new THREE.MeshBasicMaterial({ color: '#f0c24a', side: THREE.DoubleSide, transparent: true, opacity: 0.95 });
  const wl = new THREE.Mesh(wingGeo, wmat);
  const wr = new THREE.Mesh(wingGeo, wmat);
  wr.scale.x = -1;
  g.add(wl, wr);
  g.userData.wings = [wl, wr];
  g.userData.color = new THREE.Color();
  return g;
}

export class Wildlife {
  constructor(scene, terrain, ocean, wildlifeModels = null) {
    this.scene = scene;
    this.terrain = terrain;
    this.ocean = ocean;
    this.wildlifeModels = wildlifeModels;
    this.rng = mulberry32(5150);
    this.time = 0;

    this.birds = [];
    this.deer = [];
    this.fish = [];

    // three flocks
    for (let f = 0; f < 3; f++) {
      const flock = { center: new THREE.Vector3(), angle: this.rng() * Math.PI * 2, radius: 40 + this.rng() * 40, alt: 30 + this.rng() * 30, members: [] };
      for (let i = 0; i < 6; i++) {
        const b = makeBird();
        b.userData.phase = this.rng() * Math.PI * 2;
        b.userData.offset = i / 6 * Math.PI * 2;
        b.userData.flap = 7 + this.rng() * 3;
        scene.add(b);
        flock.members.push(b);
        this.birds.push(b);
      }
      this._relocateFlock(flock, new THREE.Vector3(0, 0, 0));
      this._flocks = this._flocks || [];
      this._flocks.push(flock);
    }

    this.mixers = [];
    // Herd animals outnumber predators; wolves and foxes are solitary.
    const landKeys = [
      'stag', 'deer', 'deer', 'horse', 'stag', 'deer',
      'fox', 'deer', 'deer', 'wolf', 'horse', 'fox', 'deer', 'stag',
      'deer', 'deer', 'wolf', 'deer',
    ];
    for (let i = 0; i < landKeys.length; i++) {
      let d = null;
      const key = landKeys[i];
      const entry = wildlifeModels && wildlifeModels[key];
      if (entry) {
        d = cloneRiggedModel(entry);
        if (d) {
          const legs = [];
          d.traverse((o) => {
            if (o.isMesh && /^Leg_/.test(o.name)) legs.push(o);
          });
          d.userData.legs = legs;
          if (entry.animations && entry.animations.length > 0) {
            const mixer = new THREE.AnimationMixer(d);
            const idleClip = entry.animations.find((c) => /idle/i.test(c.name)) || entry.animations[0];
            const walkClip = entry.animations.find((c) => /walk/i.test(c.name)) || idleClip;
            const runClip = entry.animations.find((c) => /gallop|run/i.test(c.name)) || walkClip;
            d.userData.actions = {
              idle: mixer.clipAction(idleClip),
              walk: mixer.clipAction(walkClip),
              run: mixer.clipAction(runClip),
            };
            d.userData.activeAnim = 'idle';
            d.userData.actions.idle.play();
            d.userData.mixer = mixer;
            this.mixers.push(mixer);
          }
          d.scale.setScalar(key === 'fox' ? 0.9 : 1.05);
        }
      }
      if (!d) d = makeDeer();
      d.visible = false;
      d.userData.species = key;
      d.userData.predator = key === 'wolf' || key === 'fox';
      d.userData.state = 'idle';
      d.userData.timer = this.rng() * 3;
      d.userData.target = new THREE.Vector3();
      d.userData.legPhase = this.rng() * 10;
      scene.add(d);
      this.deer.push(d);
    }

    for (let i = 0; i < 12; i++) {
      const fKey = i % 2 === 0 ? 'fish_tang' : 'fish_clown';
      let f = (wildlifeModels && wildlifeModels[fKey]) ? cloneRiggedModel(wildlifeModels[fKey]) : null;
      if (f) f.scale.setScalar(0.55);
      else f = makeFish();
      f.visible = false;
      f.userData.timer = this.rng() * 6;
      f.userData.t = 0;
      f.userData.active = false;
      f.userData.start = new THREE.Vector3();
      f.userData.dir = new THREE.Vector3();
      scene.add(f);
      this.fish.push(f);
    }

    // --- ocean life -------------------------------------------------------
    this.whales = [];
    for (let i = 0; i < 3; i++) {
      let w = null;
      if (wildlifeModels && wildlifeModels.whale) {
        w = cloneRiggedModel(wildlifeModels.whale);
        if (w) {
          w.userData.tail = w.getObjectByName('Tail') || w;
          const spout = new THREE.Mesh(
            new THREE.ConeGeometry(0.55, 5.2, 8, 1, true),
            new THREE.MeshBasicMaterial({ color: '#eaf6ff', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })
          );
          spout.position.set(0, 5.2, 6.2);
          w.add(spout);
          w.userData.spout = spout;
          w.scale.setScalar(1.25);
        }
      }
      if (!w) w = makeWhale();
      w.visible = false;
      w.userData.center = null;
      scene.add(w);
      this.whales.push(w);
    }

    this.dolphinPods = [];
    for (let p = 0; p < 3; p++) {
      const pod = { center: null, angle: 0, radius: 24, phase: this.rng() * 10, members: [] };
      for (let i = 0; i < 5; i++) {
        let d = null;
        if (wildlifeModels && wildlifeModels.dolphin) {
          d = cloneRiggedModel(wildlifeModels.dolphin);
          if (d) d.userData.tail = d.getObjectByName('Tail') || d;
        }
        if (!d) d = makeDolphin();
        d.visible = false;
        scene.add(d);
        pod.members.push(d);
      }
      this.dolphinPods.push(pod);
    }

    this.rays = [];
    for (let i = 0; i < 4; i++) {
      const r = makeRay();
      r.visible = false;
      r.userData.center = null;
      scene.add(r);
      this.rays.push(r);
    }

    this.greatBirds = [];
    for (let i = 0; i < 3; i++) {
      const b = makeGreatBird();
      b.visible = false;
      b.userData.center = null;
      scene.add(b);
      this.greatBirds.push(b);
    }

    // Dinosaurs are intentionally not spawned. The meshes/functions remain in
    // the module (harmless) but nothing is added to the scene or updated.
    this.scatter = null;
    this._colliderBuf = [];
    this.dinos = [];

    // --- beach crabs ------------------------------------------------------
    this.crabs = [];
    for (let i = 0; i < 8; i++) {
      const c = makeCrab();
      c.visible = false;
      c.userData.timer = this.rng() * 2;
      c.userData.dir = this.rng() * Math.PI * 2;
      c.userData.phase = this.rng() * 10;
      scene.add(c);
      this.crabs.push(c);
    }

    // --- butterflies ------------------------------------------------------
    this.butterflies = [];
    const bflyCols = ['#f0c24a', '#e2607a', '#7fb3e8', '#f2e6c9', '#c58ae0'];
    for (let i = 0; i < 16; i++) {
      const b = makeButterfly();
      b.visible = false;
      b.userData.base = new THREE.Vector3();
      b.userData.phase = this.rng() * 10;
      b.userData.r = 2 + this.rng() * 6;
      b.userData.timer = this.rng() * 3;
      b.userData.color.set(bflyCols[(this.rng() * bflyCols.length) | 0]);
      b.userData.wings[0].material = b.userData.wings[0].material.clone();
      b.userData.wings[1].material = b.userData.wings[1].material.clone();
      b.userData.wings[0].material.color.copy(b.userData.color);
      b.userData.wings[1].material.color.copy(b.userData.color);
      b.scale.setScalar(1.4 + this.rng() * 0.9);
      scene.add(b);
      this.butterflies.push(b);
    }
  }

  // deepest water we can find around the player (null if none)
  _findWater(playerPos, minDepth, reach = 400) {
    let best = null, bestH = 0;
    for (let i = 0; i < 18; i++) {
      const a = this.rng() * Math.PI * 2;
      const r = 90 + this.rng() * reach;
      const x = playerPos.x + Math.cos(a) * r;
      const z = playerPos.z + Math.sin(a) * r;
      const h = this.terrain.heightAt(x, z);
      if (h < -minDepth) return { x, z };
      if (h < bestH) { bestH = h; best = { x, z }; }
    }
    return bestH < -1.5 ? best : null;
  }

  _updateWhales(dt, time, playerPos) {
    for (const w of this.whales) {
      const u = w.userData;
      if (!u.center) {
        const spot = this._findWater(playerPos, 12, 280);
        if (!spot) { w.visible = false; continue; }
        u.center = { x: spot.x, z: spot.z };
        u.radius = 55 + this.rng() * 45;
        u.angle = this.rng() * Math.PI * 2;
        u.phase = this.rng() * Math.PI * 2;
        u.speed = 2.0 + this.rng() * 1.4;
        w.visible = true;
      }
      if (Math.hypot(u.center.x - playerPos.x, u.center.z - playerPos.z) > 680) {
        const spot = this._findWater(playerPos, 10, 280);
        if (spot) { u.center.x = spot.x; u.center.z = spot.z; }
      }
      u.center.x += Math.sin(time * 0.03 + u.phase) * dt * 2.4;
      u.center.z += Math.cos(time * 0.026 + u.phase * 1.3) * dt * 2.4;
      u.angle += dt * u.speed / u.radius;

      const x = u.center.x + Math.cos(u.angle) * u.radius;
      const z = u.center.z + Math.sin(u.angle) * u.radius;
      const surf = this.ocean.sample(x, z).height;
      const roll = Math.sin(time * 0.35 + u.phase);
      w.position.set(x, surf - 2.2 + roll * 0.45, z);
      w.rotation.y = -u.angle;
      w.rotation.z = Math.sin(time * 0.4 + u.phase) * 0.05;
      u.tail.rotation.x = Math.sin(time * 1.25 + u.phase) * 0.32;

      const blow = Math.max(0, Math.sin(time * 0.5 + u.phase) - 0.82) / 0.18;
      u.spout.material.opacity = blow * 0.75;
      u.spout.scale.set(1 + blow * 0.8, 0.3 + blow * 1.5, 1 + blow * 0.8);
      w.visible = Math.hypot(x - playerPos.x, z - playerPos.z) < 950;
    }
  }

  _updateDolphins(dt, time, playerPos) {
    for (const pod of this.dolphinPods) {
      if (!pod.center) {
        const spot = this._findWater(playerPos, 5, 220);
        if (!spot) { for (const m of pod.members) m.visible = false; continue; }
        pod.center = { x: spot.x, z: spot.z };
        pod.radius = 22 + this.rng() * 26;
        pod.angle = this.rng() * Math.PI * 2;
        pod.phase = this.rng() * 10;
      }
      if (Math.hypot(pod.center.x - playerPos.x, pod.center.z - playerPos.z) > 560) {
        const spot = this._findWater(playerPos, 4, 220);
        if (spot) { pod.center.x = spot.x; pod.center.z = spot.z; }
      }
      pod.angle += dt * 0.42;
      pod.center.x += Math.sin(time * 0.04 + pod.phase) * dt * 1.6;
      pod.center.z += Math.cos(time * 0.033 + pod.phase) * dt * 1.6;

      for (let i = 0; i < pod.members.length; i++) {
        const m = pod.members[i];
        const off = i * 0.4;
        const a = pod.angle - off;
        const rr = pod.radius + (i % 2) * 4;
        const x = pod.center.x + Math.cos(a) * rr;
        const z = pod.center.z + Math.sin(a) * rr;
        const surf = this.ocean.sample(x, z).height;
        const leap = Math.sin(time * 1.15 + pod.phase + off * 1.7);
        const up = Math.max(0, leap);
        m.position.set(x, surf + 0.15 + up * 1.5, z);
        m.rotation.y = -a;
        m.rotation.x = -Math.cos(time * 1.15 + pod.phase + off * 1.7) * (up > 0 ? 0.6 : 0.15);
        m.userData.tail.rotation.x = Math.sin(time * 6 + off) * 0.55;
        m.visible = true;
      }
    }
  }

  _updateRays(dt, time, playerPos) {
    for (const r of this.rays) {
      const u = r.userData;
      if (!u.center) {
        const spot = this._findWater(playerPos, 6, 240);
        if (!spot) { r.visible = false; continue; }
        u.center = { x: spot.x, z: spot.z };
        u.radius = 30 + this.rng() * 40;
        u.angle = this.rng() * Math.PI * 2;
        u.phase = this.rng() * 10;
      }
      if (Math.hypot(u.center.x - playerPos.x, u.center.z - playerPos.z) > 480) {
        const spot = this._findWater(playerPos, 5, 240);
        if (spot) { u.center.x = spot.x; u.center.z = spot.z; }
      }
      u.angle += dt * 0.2;
      const x = u.center.x + Math.cos(u.angle) * u.radius;
      const z = u.center.z + Math.sin(u.angle) * u.radius;
      const surf = this.ocean.sample(x, z).height;
      r.position.set(x, surf - 0.45 + Math.sin(time * 0.5 + u.phase) * 0.15, z);
      r.rotation.y = -u.angle;
      const flap = Math.sin(time * 1.4 + u.phase) * 0.3;
      u.wings[0].rotation.z = -flap;
      u.wings[1].rotation.z = flap;
      r.visible = true;
    }
  }

  _updateGreatBirds(dt, time, playerPos) {
    for (const b of this.greatBirds) {
      const u = b.userData;
      if (!u.center) {
        u.center = { x: playerPos.x + (this.rng() - 0.5) * 500, z: playerPos.z + (this.rng() - 0.5) * 500 };
        u.radius = 120 + this.rng() * 160;
        u.angle = this.rng() * Math.PI * 2;
        u.alt = 90 + this.rng() * 90;
        u.phase = this.rng() * 10;
      }
      if (Math.hypot(u.center.x - playerPos.x, u.center.z - playerPos.z) > 900) {
        u.center.x = playerPos.x + (this.rng() - 0.5) * 500;
        u.center.z = playerPos.z + (this.rng() - 0.5) * 500;
      }
      u.angle += dt * (0.09 + 0.04 * Math.sin(u.phase));
      const x = u.center.x + Math.cos(u.angle) * u.radius;
      const z = u.center.z + Math.sin(u.angle) * u.radius;
      const y = u.alt + Math.sin(time * 0.25 + u.phase) * 9;
      b.position.set(x, y, z);
      b.rotation.y = -u.angle + Math.PI / 2;
      const flap = Math.sin(time * 1.15 + u.phase) * 0.42;
      b.userData.wings[0].rotation.z = flap;
      b.userData.wings[1].rotation.z = -flap;
      b.visible = Math.hypot(x - playerPos.x, z - playerPos.z) < 1300;
    }
  }

  _relocateFlock(flock, playerPos) {
    const angle = this.rng() * Math.PI * 2;
    const dist = 120 + this.rng() * 180;
    const x = playerPos.x + Math.cos(angle) * dist;
    const z = playerPos.z + Math.sin(angle) * dist;
    const h = this.terrain.heightAt(x, z);
    flock.center.set(x, Math.max(h, 0) + flock.alt, z);
    flock.radius = 40 + this.rng() * 50;
    flock.angle = this.rng() * Math.PI * 2;
  }

  _visiblePredatorNear(x, z, radius) {
    for (const d of this.deer) {
      if (!d.visible || !d.userData.predator) continue;
      if (Math.hypot(d.position.x - x, d.position.z - z) < radius) return true;
    }
    return false;
  }

  _visiblePreyNear(x, z, radius) {
    for (const d of this.deer) {
      if (!d.visible || d.userData.predator) continue;
      if (Math.hypot(d.position.x - x, d.position.z - z) < radius) return true;
    }
    return false;
  }

  _spawnWildNear(playerPos) {
    // Pick one free slot. Predators are always spawned alone; prey come in
    // groups of two or three.
    const free = this.deer.filter((x) => !x.visible);
    if (!free.length) return;
    const lead = free[Math.floor(this.rng() * free.length)];
    const predator = lead.userData.predator;
    const key = lead.userData.species;

    // Caves act as dens: when the player is near one, wildlife spawns around its
    // mouth instead of at random. Herbivores gather in twos and threes; a wolf
    // or fox hunts alone.
    if (this.landmarks) {
      let cave = null, caveD = 200 * 200;
      for (const def of this.landmarks.defs.values()) {
        if (!def || def.type !== 'cave') continue;
        const dd = (def.x - playerPos.x) ** 2 + (def.z - playerPos.z) ** 2;
        if (dd < caveD) { caveD = dd; cave = def; }
      }
      if (cave) {
        for (let i = 0; i < 8; i++) {
          const a = this.rng() * Math.PI * 2;
          const r = 10 + this.rng() * 16;
          const x = cave.x + Math.cos(a) * r;
          const z = cave.z + Math.sin(a) * r;
          const h = this.terrain.heightAt(x, z);
          if (h < 4 || this.terrain.riverMaskAt(x, z) > 0.2) continue;
          const biome = this.terrain.biomeAt(x, z, h);
          if (biome === BIOMES.SNOW || biome === BIOMES.OCEAN || biome === BIOMES.BEACH
            || biome === BIOMES.DESERT || biome === BIOMES.ROCK) continue;

          if (predator) {
            if (this._visiblePredatorNear(x, z, key === 'wolf' ? 260 : 130)) continue;
            lead.position.set(x, h, z);
            lead.visible = true;
            lead.userData.state = 'idle';
            lead.userData.timer = 1 + this.rng() * 4;
            lead.userData.speed = 1.1 + this.rng() * 0.6;
            return;
          }
          if (this._visiblePreyNear(x, z, 8)) continue;
          const groupSize = 2 + (this.rng() < 0.5 ? 1 : 0);
          let placed = 0;
          for (const member of [lead, ...free]) {
            if (placed >= groupSize) break;
            if (member.visible || member.userData.predator) continue;
            const mA = this.rng() * Math.PI * 2;
            const mR = placed === 0 ? 0 : 2 + this.rng() * 3.5;
            const mx = x + Math.cos(mA) * mR;
            const mz = z + Math.sin(mA) * mR;
            const mh = this.terrain.heightAt(mx, mz);
            if (mh < 3) continue;
            member.position.set(mx, mh, mz);
            member.visible = true;
            member.userData.state = 'idle';
            member.userData.timer = 1 + this.rng() * 4;
            member.userData.speed = 1.0 + this.rng() * 0.6;
            placed++;
          }
          return;
        }
      }
    }

    for (let i = 0; i < 14; i++) {
      const a = this.rng() * Math.PI * 2;
      const r = predator ? 70 + this.rng() * 180 : 45 + this.rng() * 120;
      const x = playerPos.x + Math.cos(a) * r;
      const z = playerPos.z + Math.sin(a) * r;
      const h = this.terrain.heightAt(x, z);
      if (h < 4 || h > 95) continue;
      if (this.terrain.riverMaskAt(x, z) > 0.2) continue;
      const biome = this.terrain.biomeAt(x, z, h);
      if (biome === BIOMES.SNOW || biome === BIOMES.ROCK || biome === BIOMES.OCEAN
        || biome === BIOMES.BEACH || biome === BIOMES.DESERT) continue;

      if (predator) {
        // Solitary: never beside another predator, never beside prey.
        if (this._visiblePredatorNear(x, z, key === 'wolf' ? 260 : 130)) continue;
        if (this._visiblePreyNear(x, z, 110)) continue;
        lead.position.set(x, h, z);
        lead.visible = true;
        lead.userData.state = 'idle';
        lead.userData.timer = 1 + this.rng() * 4;
        lead.userData.speed = 1.1 + this.rng() * 0.6;
        return;
      }

      // Prey: keep the herd away from predators and other herds.
      if (this._visiblePredatorNear(x, z, 150)) continue;
      let tooClose = false;
      for (const other of this.deer) {
        if (other.visible && Math.hypot(other.position.x - x, other.position.z - z) < 14) { tooClose = true; break; }
      }
      if (tooClose) continue;

      const groupSize = 2 + (this.rng() < 0.5 ? 1 : 0); // 2 or 3
      let placed = 0;
      for (const member of [lead, ...free]) {
        if (placed >= groupSize) break;
        if (member.visible || member.userData.predator) continue;
        const mA = this.rng() * Math.PI * 2;
        const mR = placed === 0 ? 0 : 2.6 + this.rng() * 4.5;
        const mx = x + Math.cos(mA) * mR;
        const mz = z + Math.sin(mA) * mR;
        const mh = this.terrain.heightAt(mx, mz);
        if (mh < 3 || this.terrain.riverMaskAt(mx, mz) > 0.2) continue;
        member.position.set(mx, mh, mz);
        member.visible = true;
        member.userData.state = 'idle';
        member.userData.timer = 1 + this.rng() * 4;
        member.userData.speed = 1.0 + this.rng() * 0.6;
        placed++;
      }
      return;
    }
  }

  // solid creature bodies the player can bump into
  collidersNear(x, z, out = this._colliderBuf) {
    // caller owns the buffer so scatter/landmark/wildlife hits can share one list
    for (const d of this.dinos) {
      if (!d.visible) continue;
      const u = d.userData;
      const dx = Math.abs(x - d.position.x), dz = Math.abs(z - d.position.z);
      if (dx > 12 || dz > 12) continue;
      out.push({
        x: d.position.x, z: d.position.z,
        r: u.radius * u.scale, y: d.position.y,
        h: u.height * u.scale, type: 'dino',
      });
    }
    for (const d of this.deer) {
      if (!d.visible) continue;
      const dx = Math.abs(x - d.position.x), dz = Math.abs(z - d.position.z);
      if (dx > 4 || dz > 4) continue;
      out.push({
        x: d.position.x, z: d.position.z, r: 0.75, y: d.position.y, h: 2.0,
        type: d.userData.predator ? 'predator' : 'deer',
      });
    }
    return out;
  }

  _landSpotNear(playerPos, minR, maxR, minH = 3.5, maxH = 120, allowBeach = false) {
    for (let i = 0; i < 24; i++) {
      const a = this.rng() * Math.PI * 2;
      const r = minR + this.rng() * (maxR - minR);
      const x = playerPos.x + Math.cos(a) * r;
      const z = playerPos.z + Math.sin(a) * r;
      const h = this.terrain.heightAt(x, z);
      if (h < minH || h > maxH) continue;
      const b = this.terrain.biomeAt(x, z, h);
      if (b === BIOMES.OCEAN) continue;
      if (b === BIOMES.BEACH && !allowBeach) continue;
      return { x, z, h, biome: b };
    }
    return null;
  }

  // avoid trunks/rocks while stomping around
  _avoidScatter(pos, radius) {
    if (!this.scatter) return;
    const hits = this.scatter.collidersNear(pos.x, pos.z, this._scatterBuf || (this._scatterBuf = []));
    for (const c of hits) {
      const dx = pos.x - c.x, dz = pos.z - c.z;
      const min = c.r + radius;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min || d2 < 1e-5) continue;
      const d = Math.sqrt(d2);
      pos.x = c.x + (dx / d) * min;
      pos.z = c.z + (dz / d) * min;
    }
  }

  _updateDinos(dt, time, playerPos) {
    for (const d of this.dinos) {
      const u = d.userData;
      const far = Math.hypot(d.position.x - playerPos.x, d.position.z - playerPos.z);

      if (!d.visible) {
        const spot = this._landSpotNear(playerPos, 70, 300);
        if (!spot) continue;
        d.position.set(spot.x, spot.h, spot.z);
        u.state = 'idle';
        u.timer = 1 + this.rng() * 3;
        d.visible = true;
      }
      if (far > 420) { d.visible = false; continue; }

      u.timer -= dt;
      const distToPlayer = Math.hypot(d.position.x - playerPos.x, d.position.z - playerPos.z);
      const fleeing = distToPlayer < 26 + u.radius * 2;

      if (fleeing) {
        u.state = 'flee';
        u.target.set(
          d.position.x + (d.position.x - playerPos.x),
          0,
          d.position.z + (d.position.z - playerPos.z)
        );
      } else if (u.timer <= 0) {
        u.state = this.rng() < 0.6 ? 'walk' : 'idle';
        u.timer = u.state === 'walk' ? 4 + this.rng() * 6 : 2 + this.rng() * 4;
        const a = this.rng() * Math.PI * 2;
        const r = 14 + this.rng() * 38;
        u.target.set(d.position.x + Math.cos(a) * r, 0, d.position.z + Math.sin(a) * r);
      }

      let moveSpeed = 0;
      if (u.state === 'walk' || u.state === 'flee') {
        const dx = u.target.x - d.position.x;
        const dz = u.target.z - d.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 1.4) {
          const targetYaw = Math.atan2(dx, dz);
          let dy = targetYaw - d.rotation.y;
          while (dy > Math.PI) dy -= Math.PI * 2;
          while (dy < -Math.PI) dy += Math.PI * 2;
          const turn = (u.state === 'flee' ? 3.4 : 1.2) * dt;
          d.rotation.y += clamp(dy, -turn, turn);
          moveSpeed = u.walkSpeed * (u.state === 'flee' ? 2.1 : 1);
          const nx = d.position.x + Math.sin(d.rotation.y) * moveSpeed * dt;
          const nz = d.position.z + Math.cos(d.rotation.y) * moveSpeed * dt;
          // don't wade into the sea and don't climb cliffs
          const nh = this.terrain.heightAt(nx, nz);
          const hereH = this.terrain.heightAt(d.position.x, d.position.z);
          if (nh > 1.5 && nh - hereH < 5) {
            d.position.x = nx;
            d.position.z = nz;
          } else {
            u.state = 'idle';
            u.timer = 0.6 + this.rng() * 1.5;
          }
        } else if (u.state === 'walk') {
          u.state = 'idle';
          u.timer = 2 + this.rng() * 3;
        }
      }

      this._avoidScatter(d.position, u.radius * u.scale);
      const h = this.terrain.heightAt(d.position.x, d.position.z);
      d.position.y = h;
      const n = this.terrain.normalAt(d.position.x, d.position.z, 1.6 * u.scale);
      d.quaternion.setFromUnitVectors(UP, n).multiply(
        new THREE.Quaternion().setFromAxisAngle(UP, d.rotation.y)
      );

      const gait = moveSpeed > 0.1 ? (u.state === 'flee' ? 6.2 : 2.6) : 0.6;
      u.legPhase += dt * gait;
      const amp = moveSpeed > 0.1 ? (u.state === 'flee' ? 0.55 : 0.3) : 0.05;
      u.legs.forEach((leg, i) => {
        leg.rotation.x = Math.sin(u.legPhase + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI * 0.5 : 0)) * amp;
      });
      if (u.tail) {
        u.tail.rotation.y = Math.sin(u.legPhase * 0.5 + u.phase) * 0.16;
        u.tail.rotation.x = Math.sin(u.legPhase * 0.5 + u.phase) * 0.06;
      }
      if (u.neck) {
        u.neck.rotation.x = Math.sin(time * 0.6 + u.phase) * 0.05;
        u.neck.rotation.y = Math.sin(time * 0.33 + u.phase) * 0.12;
      }
    }
  }

  _updateCrabs(dt, time, playerPos) {
    let active = 0;
    for (const c of this.crabs) if (c.visible) active++;
    if (active < 5 && this.time % 0.4 < dt) {
      const target = this._landSpotNear(playerPos, 12, 80, 0.5, 4.5, true)
        || this._landSpotNear(playerPos, 8, 60, 0.5, 9, false);
      if (target) {
        const c = this.crabs.find((x) => !x.visible);
        if (c) {
          c.position.set(target.x, target.h + 0.05, target.z);
          c.visible = true;
          c.userData.timer = this.rng() * 2;
          c.userData.dir = this.rng() * Math.PI * 2;
        }
      }
    }

    for (const c of this.crabs) {
      if (!c.visible) continue;
      const u = c.userData;
      if (c.position.distanceTo(playerPos) > 90) { c.visible = false; continue; }
      u.timer -= dt;
      const distP = Math.hypot(c.position.x - playerPos.x, c.position.z - playerPos.z);
      if (distP < 9) u.dir = Math.atan2(c.position.x - playerPos.x, c.position.z - playerPos.z);
      else if (u.timer <= 0) {
        u.timer = 0.8 + this.rng() * 2.2;
        u.dir += (this.rng() - 0.5) * 1.6;
      }
      const step = (distP < 9 ? 3.2 : 1.1) * dt;
      const nx = c.position.x + Math.sin(u.dir) * step;
      const nz = c.position.z + Math.cos(u.dir) * step;
      const nh = this.terrain.heightAt(nx, nz);
      if (nh > 0.3 && nh < 5) {
        c.position.x = nx;
        c.position.z = nz;
      } else {
        u.dir += Math.PI * (0.6 + this.rng() * 0.8);
      }
      c.position.y = this.terrain.heightAt(c.position.x, c.position.z) + 0.06;
      c.rotation.y = u.dir + Math.PI * 0.5;
      u.phase += dt * (distP < 9 ? 16 : 7);
      u.legs.forEach((leg, i) => {
        leg.rotation.x = Math.sin(u.phase + i * 1.9) * 0.5;
      });
      u.claws.forEach((claw, i) => {
        claw.rotation.z = (i ? 1 : -1) * (1.4 + Math.sin(u.phase * 0.9 + i) * 0.25);
      });
    }
  }

  _updateButterflies(dt, time, playerPos) {
    for (const b of this.butterflies) {
      const u = b.userData;
      if (!b.visible) {
        const spot = this._landSpotNear(playerPos, 8, 85, 1.3, 70, true);
        if (!spot) continue;
        u.base.set(spot.x, spot.h + 1.0, spot.z);
        b.visible = true;
        u.phase = this.rng() * 10;
        u.r = 2 + this.rng() * 5;
      }
      u.timer -= dt;
      if (u.timer <= 0) {
        u.timer = 1.5 + this.rng() * 3;
        const spot = this._landSpotNear(playerPos, 8, 85, 1.3, 70, true);
        if (spot) u.base.set(spot.x, spot.h + 1.1, spot.z);
      }
      const a = u.phase + time * (0.9 + (u.r % 1));
      const x = u.base.x + Math.cos(a) * u.r + Math.sin(time * 2.3 + u.phase) * 0.4;
      const z = u.base.z + Math.sin(a * 0.9) * u.r + Math.cos(time * 1.9 + u.phase) * 0.4;
      const h = this.terrain.heightAt(x, z);
      if (h < 1.2) { u.timer = 0; continue; }
      b.position.set(x, Math.max(u.base.y, h + 0.8) + Math.sin(time * 3.1 + u.phase) * 0.35, z);
      b.rotation.y = -a;
      const flap = Math.sin(time * 16 + u.phase) * 1.05;
      u.wings[0].rotation.z = flap;
      u.wings[1].rotation.z = -flap;
    }
  }

  update(dt, time, playerPos, weather) {
    this.time = time;
    const storm = weather ? weather.storm : 0;

    // Birds
    for (const flock of this._flocks) {
      const dc = flock.center.distanceTo(playerPos);
      if (dc > 430) this._relocateFlock(flock, playerPos);
      flock.angle += dt * (0.12 + storm * 0.1);
      flock.center.x += Math.sin(time * 0.05 + flock.angle) * dt * 3;
      flock.center.z += Math.cos(time * 0.05 + flock.angle) * dt * 3;
      flock.center.y += Math.sin(time * 0.3) * dt * 0.6;
      for (const b of flock.members) {
        const a = flock.angle + b.userData.offset;
        const x = flock.center.x + Math.cos(a) * flock.radius;
        const z = flock.center.z + Math.sin(a) * flock.radius;
        const y = flock.center.y + Math.sin(a * 2 + b.userData.phase) * 3.5;
        b.position.set(x, y, z);
        // face tangent
        b.rotation.y = -a + Math.PI / 2;
        b.rotation.z = Math.sin(a) * 0.18;
        const flap = Math.sin(time * b.userData.flap + b.userData.phase);
        const wl = b.userData.wings[0], wr = b.userData.wings[1];
        wl.rotation.z = flap * 0.55 - 0.1;
        wr.rotation.z = -flap * 0.55 + 0.1;
        b.visible = true;
      }
    }

    // Deer (with reactive flee from player & tornadoes)
    const tor = weather && weather.tornado && weather.tornado.active ? weather.tornado : null;
    if (this.time % 0.5 < dt && this.deer.filter((d) => d.visible).length < 10) {
      this._spawnWildNear(playerPos);
    }
    for (const d of this.deer) {
      if (!d.visible) continue;
      const dd = d.position.distanceTo(playerPos);
      if (dd > 280) { d.visible = false; continue; }
      const u = d.userData;
      u.timer -= dt;
      if (!u._groundInit) {
        const hHere = this.terrain.heightAt(d.position.x, d.position.z);
        if (this.terrain.biomeAt(d.position.x, d.position.z, hHere) === BIOMES.OCEAN) { d.visible = false; continue; }
      }

      const torDist = tor ? Math.hypot(d.position.x - tor.center.x, d.position.z - tor.center.y) : Infinity;
      const fleeing = torDist < 180 || dd < 24;
      if (torDist < 180) {
        u.state = 'walk';
        u.target.set(d.position.x + (d.position.x - tor.center.x), 0, d.position.z + (d.position.z - tor.center.y));
      } else if (dd < 24) {
        u.state = 'walk';
        u.target.set(d.position.x + (d.position.x - playerPos.x), 0, d.position.z + (d.position.z - playerPos.z));
      } else if (u.timer <= 0) {
        u.state = Math.random() < 0.55 ? 'walk' : 'idle';
        u.timer = u.state === 'walk' ? 2.5 + this.rng() * 4 : 1.2 + this.rng() * 3;
        const a = this.rng() * Math.PI * 2;
        const r = 8 + this.rng() * 22;
        u.target.set(d.position.x + Math.cos(a) * r, 0, d.position.z + Math.sin(a) * r);
        if (!u.predator) {
          // Herd cohesion: prey drift with the closest member of their group so
          // the 2-3 spawned deer stay together instead of wandering apart.
          let mate = null, md = 30;
          for (const o of this.deer) {
            if (o === d || !o.visible || o.userData.predator) continue;
            const od = Math.hypot(o.position.x - d.position.x, o.position.z - d.position.z);
            if (od < md) { md = od; mate = o; }
          }
          if (mate) {
            u.target.set(
              mate.position.x + (this.rng() - 0.5) * 7,
              0,
              mate.position.z + (this.rng() - 0.5) * 7
            );
          }
        } else {
          // Hunters and prey never share ground: a wolf/fox that drifts toward
          // a herd turns and ranges away.
          for (const o of this.deer) {
            if (!o.visible || o.userData.predator) continue;
            const od = Math.hypot(o.position.x - d.position.x, o.position.z - d.position.z);
            if (od < 70) {
              u.state = 'walk';
              u.target.set(d.position.x + (d.position.x - o.position.x) * 2, 0, d.position.z + (d.position.z - o.position.z) * 2);
              break;
            }
          }
        }
      }
      let walkSpeed = 0;
      if (u.state === 'walk') {
        const dx = u.target.x - d.position.x;
        const dz = u.target.z - d.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 1.2) {
          const targetYaw = Math.atan2(dx, dz);
          let dy = targetYaw - d.rotation.y;
          while (dy > Math.PI) dy -= Math.PI * 2;
          while (dy < -Math.PI) dy += Math.PI * 2;
          d.rotation.y += clamp(dy, -2.8 * dt, 2.8 * dt);
          walkSpeed = fleeing ? u.speed * 4.8 : u.speed * 1.45;
          const nx = d.position.x + Math.sin(d.rotation.y) * walkSpeed * dt;
          const nz = d.position.z + Math.cos(d.rotation.y) * walkSpeed * dt;
          const nh = this.terrain.heightAt(nx, nz);
          if (nh > 1.2) {
            d.position.x = nx;
            d.position.z = nz;
          } else {
            // Turn away from water instead of running in place
            d.rotation.y += Math.PI * 0.75;
            const a = d.rotation.y;
            u.target.set(d.position.x + Math.sin(a) * 18, 0, d.position.z + Math.cos(a) * 18);
          }
        } else {
          u.state = 'idle';
          u.timer = 1.5 + this.rng() * 2;
        }
      }
      // Animal-to-animal separation so two animals never overlap/run in the same spot
      for (const other of this.deer) {
        if (other === d || !other.visible) continue;
        const sx = d.position.x - other.position.x, sz = d.position.z - other.position.z;
        const sd = Math.hypot(sx, sz);
        if (sd > 0.001 && sd < 4.5) {
          const push = (4.5 - sd) * 0.5;
          d.position.x += (sx / sd) * push;
          d.position.z += (sz / sd) * push;
        }
      }
      if (walkSpeed > 0.05 || !u._groundInit) {
        u._groundInit = true;
        const h = this.terrain.heightAt(d.position.x, d.position.z);
        d.position.y = h;
        const n = this.terrain.normalAt(d.position.x, d.position.z, 1.2);
        this._tmpQuat = this._tmpQuat || new THREE.Quaternion();
        this._tmpQuat.setFromAxisAngle(UP, d.rotation.y);
        d.quaternion.setFromUnitVectors(UP, n).multiply(this._tmpQuat);
      }
      // Tornado suction: pull, spin, and lift deer into the vortex!
      if (tor && torDist < (tor.suctionRadius || 110)) {
        const pull = (1 - torDist / (tor.suctionRadius || 110)) * tor.strength;
        const tx = tor.center.x - d.position.x, tz = tor.center.y - d.position.z;
        const len = Math.hypot(tx, tz) || 1;
        d.position.x += ((tx / len) * 14 + (-tz / len) * 24) * pull * dt;
        d.position.z += ((tz / len) * 14 + (tx / len) * 24) * pull * dt;
        d.position.y += pull * 26;
        d.rotation.y += pull * 8 * dt;
      }
      u.legPhase += dt * (3 + walkSpeed * 4);
      u.legs.forEach((leg, i) => {
        leg.rotation.x = Math.sin(u.legPhase + i * 1.7) * 0.5 * (walkSpeed > 0 ? 1 : 0.15);
      });
      if (u.mixer && u.actions) {
        const desiredAnim = walkSpeed <= 0.05 ? 'idle' : fleeing ? 'run' : 'walk';
        if (u.activeAnim !== desiredAnim) {
          const prev = u.actions[u.activeAnim];
          const next = u.actions[desiredAnim];
          if (prev) prev.fadeOut(0.25);
          if (next) next.reset().fadeIn(0.25).play();
          u.activeAnim = desiredAnim;
        }
        u.mixer.update(dt * (desiredAnim === 'run' ? 1.1 : desiredAnim === 'walk' ? 0.95 : 0.7));
      }
      if (u.neck) u.neck.rotation.x = Math.sin(time * 1.2 + u.legPhase * 0.1) * 0.08;
    }

    // Fish
    for (const f of this.fish) {
      const u = f.userData;
      if (u.active) {
        u.t += dt;
        const k = u.t / 1.4;
        if (k >= 1) {
          u.active = false;
          f.visible = false;
          u.timer = 2 + this.rng() * 7;
          continue;
        }
        f.position.copy(u.start).addScaledVector(u.dir, u.t * 5.5);
        f.position.y += Math.sin(k * Math.PI) * 2.2;
        f.rotation.z = (0.5 - k) * 1.6;
        f.rotation.y = Math.atan2(u.dir.x, u.dir.z);
      } else {
        u.timer -= dt;
        if (u.timer <= 0 && Math.hypot(playerPos.x - f.position.x, playerPos.z - f.position.z) < 90) {
          const a = this.rng() * Math.PI * 2;
          const r = 8 + this.rng() * 34;
          const x = playerPos.x + Math.cos(a) * r;
          const z = playerPos.z + Math.sin(a) * r;
          if (this.terrain.heightAt(x, z) < -2) {
            const w = this.ocean.sample(x, z);
            u.start.set(x, w.height - 0.4, z);
            const da = this.rng() * Math.PI * 2;
            u.dir.set(Math.cos(da), 0, Math.sin(da));
            u.t = 0;
            u.active = true;
            f.position.copy(u.start);
            f.visible = true;
          } else {
            u.timer = 1.5;
          }
        }
      }
    }

    this._updateWhales(dt, time, playerPos);
    this._updateDolphins(dt, time, playerPos);
    this._updateRays(dt, time, playerPos);
    this._updateGreatBirds(dt, time, playerPos);
    this._updateCrabs(dt, time, playerPos);
    this._updateButterflies(dt, time, playerPos);
  }
}
