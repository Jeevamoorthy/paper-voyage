import * as THREE from 'three';

const SAVE_KEY = 'paper-voyage-save-v1';

function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) { /* ignore */ }
  return { coins: 0, deliveries: 0, best: 0 };
}

export class Quests {
  constructor(scene, landmarks, player, audio) {
    this.scene = scene;
    this.landmarks = landmarks;
    this.player = player;
    this.audio = audio;
    this.time = 0;

    this.save = loadSave();
    this.coins = this.save.coins || 0;
    this.deliveries = this.save.deliveries || 0;

    this.state = 'idle'; // idle -> pickup -> deliver
    this.origin = null;
    this.destination = null;
    this.cargo = false;
    this.reward = 0;
    this.distance = 0;
    this.nearTarget = false;
    this.onEvent = () => {};
    this.lastMessage = '';

    // cargo crate
    this.crate = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: '#a5794a', roughness: 0.9 });
    const label = new THREE.MeshStandardMaterial({ color: '#efe6d2', roughness: 0.9 });
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.9), wood);
    b.castShadow = true;
    this.crate.add(b);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.12, 0.94), label);
    band.position.y = 0.18;
    this.crate.add(band);
    this.crate.visible = false;
    scene.add(this.crate);

    // target beacon
    this.beacon = new THREE.Group();
    const beamMat = new THREE.MeshBasicMaterial({
      color: '#7fe4ff', transparent: true, opacity: 0.055,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.7, 90, 12, 1, true), beamMat);
    beam.position.y = 45;
    this.beacon.add(beam);
    const ringGeo = new THREE.RingGeometry(2.2, 2.7, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.beaconRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color: '#9ff0ff', transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.beacon.add(this.beaconRing);
    this.beacon.visible = false;
    scene.add(this.beacon);
    this._beamMat = beamMat;
  }

  saveProgress() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        coins: this.coins,
        deliveries: this.deliveries,
        best: this.save.best || 0,
      }));
    } catch (e) { /* ignore */ }
  }

  targetPos() {
    if (this.state === 'pickup' && this.origin) {
      return { x: this.origin.seaward.x, z: this.origin.seaward.z };
    }
    if (this.state === 'deliver' && this.destination) {
      return { x: this.destination.seaward.x, z: this.destination.seaward.z };
    }
    return null;
  }

  targetName() {
    if (this.state === 'pickup') return this.origin?.name || 'the dock';
    if (this.state === 'deliver') return this.destination?.name || 'the destination dock';
    return '';
  }

  distanceTo(pos) {
    const t = this.targetPos();
    if (!t) return Infinity;
    return Math.hypot(t.x - pos.x, t.z - pos.z);
  }

  nearestDockTo(pos, exclude = null) {
    let best = null, bestD = Infinity;
    for (const d of this.landmarks.getDocks()) {
      if (!d.seaward || d === exclude) continue;
      const dd = (d.seaward.x - pos.x) ** 2 + (d.seaward.z - pos.z) ** 2;
      if (dd < bestD) { bestD = dd; best = d; }
    }
    return best ? { dock: best, dist: Math.sqrt(bestD) } : null;
  }

  beginFrom(playerPos) {
    const near = this.nearestDockTo(playerPos);
    if (!near) return;
    this.origin = near.dock;
    this.state = 'pickup';
    this.cargo = false;
    this.reward = 0;
    this.emit('quest', { text: `Collect the cargo at ${near.dock.name}` });
  }

  // Contracts follow the player: if you sail/drive far away from the current
  // pickup or drop-off, the marker relocates to the nearest sensible harbour
  // instead of sending you back across the map.
  retarget(playerPos) {
    if (this.state === 'pickup' && this.origin) {
      const cur = Math.hypot(this.origin.seaward.x - playerPos.x, this.origin.seaward.z - playerPos.z);
      if (cur > 1200) {
        const near = this.nearestDockTo(playerPos);
        if (near && near.dist < cur - 450) {
          this.origin = near.dock;
          this.emit('quest', { text: `Cargo redirected — collect it at ${near.dock.name}` });
        }
      }
    } else if (this.state === 'deliver' && this.destination) {
      const cur = Math.hypot(this.destination.seaward.x - playerPos.x, this.destination.seaward.z - playerPos.z);
      if (cur > 1700) {
        const near = this.nearestDockTo(playerPos, this.origin);
        const originDist = Math.hypot(this.origin?.seaward?.x - playerPos.x || 0, this.origin?.seaward?.z - playerPos.z || 0);
        if (near && near.dist < cur - 500 && near.dist > 220 && near.dist < originDist + 400) {
          this.destination = near.dock;
          this.distance = near.dist;
          this.reward = Math.round(60 + near.dist * 0.14);
          this.emit('quest', { text: `New drop-off: ${near.dock.name}` });
        }
      }
    }
  }

  chooseDestination() {
    const docks = this.landmarks.getDocks().filter((d) => d !== this.origin && d.seaward);
    if (!docks.length) return null;
    const px = this.player.position.x, pz = this.player.position.z;
    // prefer 350-1500 m away, else the farthest
    let best = null, bestScore = -Infinity;
    for (const d of docks) {
      const dist = Math.hypot(d.seaward.x - px, d.seaward.z - pz);
      let score = -Math.abs(dist - 780);
      if (dist < 280) score -= 900;
      if (dist > 2100) score -= 400;
      if (score > bestScore) { bestScore = score; best = d; }
    }
    return best;
  }

  interact(playerPos, pressed) {
    if (!pressed) return;
    const t = this.targetPos();
    if (!t) return;
    const dist = Math.hypot(t.x - playerPos.x, t.z - playerPos.z);

    if (this.state === 'pickup' && dist < 22) {
      this.cargo = true;
      this.crate.visible = true;
      this.destination = this.chooseDestination();
      if (!this.destination) {
        this.emit('warn', { text: 'No other harbour in range yet — explore further.' });
        return;
      }
      const dd = Math.hypot(this.destination.seaward.x - playerPos.x, this.destination.seaward.z - playerPos.z);
      this.reward = Math.round(60 + dd * 0.14);
      this.state = 'deliver';
      this.emit('pickup', { text: `Cargo loaded. Deliver to ${this.destination.name}`, reward: this.reward });
    } else if (this.state === 'deliver' && dist < 22) {
      this.cargo = false;
      this.crate.visible = false;
      this.coins += this.reward;
      this.deliveries++;
      this.save.best = Math.max(this.save.best || 0, this.reward);
      this.saveProgress();
      this.emit('deliver', { text: `Delivered! +${this.reward} coins`, coins: this.coins, deliveries: this.deliveries });
      const arrived = this.destination;
      this.origin = arrived;
      this.state = 'pickup';
      this.destination = null;
      this.reward = 0;
      // pick up next cargo at the dock we just reached
      setTimeout(() => this.emit('quest', { text: `Collect the next cargo at ${this.origin.name}` }), 1200);
    }
  }

  emit(type, data) {
    if (this.onEvent) this.onEvent(type, data);
  }

  update(dt, time, playerPos, pressed) {
    this.time = time;
    if (this.state === 'idle') {
      if (this.landmarks.getDocks().length) {
        this.beginFrom(playerPos);
      }
      return;
    }

    this.retarget(playerPos);
    const dist = this.distanceTo(playerPos);
    this.nearTarget = dist < 22;
    this.interact(playerPos, pressed);

    // beacon
    const t = this.targetPos();
    if (t) {
      const w = this.player.isBoat ? this.player.ocean.sample(t.x, t.z).height : this.player.terrain.heightAt(t.x, t.z);
      this.beacon.position.set(t.x, Math.max(0, w), t.z);
      this.beacon.visible = true;
      const pulse = 0.5 + Math.sin(time * 2.4) * 0.5;
      this._beamMat.opacity = 0.1 + pulse * 0.12;
      this.beaconRing.scale.setScalar(1 + pulse * 0.5);
      this.beaconRing.material.opacity = 0.35 + pulse * 0.35;
    } else {
      this.beacon.visible = false;
    }

    // cargo follows the player
    if (this.cargo) {
      this.crate.visible = true;
      const p = this.player.position;
      const off = this.player.isBoat ? 0.95 : 0.35;
      this.crate.position.set(p.x, p.y + off, p.z);
      this.crate.rotation.y = this.player.heading + Math.sin(time * 2) * 0.05;
      if (!this.player.isBoat) this.crate.position.y += 1.45;
    }
  }
}
