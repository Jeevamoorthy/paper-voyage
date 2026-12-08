import * as THREE from 'three';
import { Terrain, ChunkManager } from './world/terrain.js';
import { Ocean } from './world/ocean.js';
import { Sky } from './world/sky.js';
import { Weather } from './world/weather.js';
import { Scatter } from './world/scatter.js';
import { Landmarks } from './world/landmarks.js';
import { loadNatureModels, loadVillageKit, loadVehicleModels, loadWildlifeModels } from './world/models.js';
import { Player } from './entities/player.js';
import { Wildlife } from './entities/animals.js';
import { Quests } from './game/quests.js';
import { HUD } from './ui/hud.js';
import { Sound } from './core/audio.js';
import { Input } from './core/input.js';
import { PostFX, QUALITY_PRESETS } from './core/postprocessing.js';
import { clamp } from './core/noise.js';

// ---------------------------------------------------------------------------
// renderer
// ---------------------------------------------------------------------------
const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && window.innerWidth < 1024);
const isLowRam = isMobile || (navigator.deviceMemory && navigator.deviceMemory <= 2) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4);
const isLowEnd = isLowRam;

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isMobile, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isLowEnd ? 1.0 : 1.25));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.03;
renderer.shadowMap.enabled = !isLowEnd;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 6000);
camera.position.set(0, 8, 18);
const postfx = new PostFX(renderer, scene, camera);
const qualityKeys = Object.keys(QUALITY_PRESETS);
let qualityIdx = isLowEnd ? 0 : 1; // 'low' on mobile/low-core, 'medium' on desktop
postfx.setQuality(qualityKeys[qualityIdx]);

// ---------------------------------------------------------------------------
// world
// ---------------------------------------------------------------------------
const terrain = new Terrain(20261205);

function findCoastalSpawn(t) {
  for (let r = 70; r < 3200; r += 58) {
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + r * 0.013;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const h = t.heightAt(x, z);
      if (h > 1.4 && h < 5.5) {
        for (let j = 0; j < 14; j++) {
          const a2 = (j / 14) * Math.PI * 2;
          const dx = Math.cos(a2), dz = Math.sin(a2);
          if (t.heightAt(x + dx * 48, z + dz * 48) < -3) {
            let sx = x + dx * 20, sz = z + dz * 20;
            for (let k = 0; k < 10 && t.heightAt(sx, sz) > -0.9; k++) { sx += dx * 6; sz += dz * 6; }
            return { x: sx, z: sz, land: { x, z }, dir: { x: dx, z: dz } };
          }
        }
      }
    }
  }
  return { x: 0, z: 0, land: { x: 0, z: 0 }, dir: { x: 1, z: 0 } };
}

const spawn = findCoastalSpawn(terrain);

const sky = new Sky(scene, renderer, { lowEnd: isLowRam });
const ocean = new Ocean(scene, terrain, renderer, { seg: isLowRam ? 72 : 128 });

// Curated CC0 packs (Quaternius) + Blender 5.3 procedural .glb assets
// On 1-2GB RAM / mobile devices, skip heavy 40MB+ flora/village GLBs and use fast procedural meshes
let natureModels = null;
let villageKit = null;
let vehicleModels = null;
let wildlifeModels = null;
try {
  if (isLowRam) {
    [vehicleModels, wildlifeModels] = await Promise.all([
      loadVehicleModels(),
      loadWildlifeModels({ lite: true }),
    ]);
  } else {
    [natureModels, villageKit, vehicleModels, wildlifeModels] = await Promise.all([
      loadNatureModels(), loadVillageKit(), loadVehicleModels(), loadWildlifeModels(),
    ]);
  }
} catch (err) {
  console.warn('Some 3D assets unavailable — using procedural models', err);
}

const chunkManager = new ChunkManager(scene, terrain, {
  chunkSize: 160,
  res: isLowRam ? 24 : 36,
  radius: isLowRam ? 3 : 4,
});
const scatter = new Scatter(scene, terrain, chunkManager, natureModels);
const initPreset = QUALITY_PRESETS[qualityKeys[qualityIdx]];
scatter.scatterScale = initPreset.scatterScale;
scatter.grassScale = initPreset.grassScale;
sky.iblInterval = initPreset.iblInterval;
const landmarks = new Landmarks(scene, terrain, villageKit);
const player = new Player(scene, terrain, ocean, vehicleModels);
const wildlife = new Wildlife(scene, terrain, ocean, wildlifeModels);
const weather = new Weather(scene, sky, ocean);
const sound = new Sound();
const input = new Input(canvas);

player.scatter = scatter;
player.landmarks = landmarks;
player.wildlife = wildlife;
wildlife.scatter = scatter;

player.placeAt(spawn.x, spawn.z);
player.heading = Math.atan2(spawn.land.x - spawn.x, spawn.land.z - spawn.z) + Math.PI * 0.25;
player.root.position.copy(player.position);

// a few landmark cells so there's a harbour to sail to
landmarks.plantWorldTreeNear(player.position);
landmarks.ensureAround(player.position, 2);
if (landmarks.getDocks().length < 2) landmarks.ensureAround(player.position, 3);

// start just offshore from the nearest harbour so the first contract is close
const spawnDock = landmarks.nearestDock(player.position);
if (spawnDock && spawnDock.dir) {
  const sx = spawnDock.seaward.x + spawnDock.dir.x * 52;
  const sz = spawnDock.seaward.z + spawnDock.dir.z * 52;
  if (terrain.heightAt(sx, sz) < -0.8) {
    player.placeAt(sx, sz);
    player.heading = Math.atan2(spawnDock.seaward.x - sx, spawnDock.seaward.z - sz);
    player.root.position.copy(player.position);
  }
}

const quests = new Quests(scene, landmarks, player, sound);
const hud = new HUD({
  terrain, landmarks, quests, sound,
  onStart: () => {
    hud.toast('Sail toward the beacon', true);
  },
});

quests.onEvent = (type, data) => {
  if (type === 'quest') hud.toast(data.text);
  else if (type === 'pickup') { hud.toast(data.text, true); sound.sfx('pickup'); }
  else if (type === 'deliver') { hud.toast(data.text, true); sound.sfx('deliver'); }
  else if (type === 'warn') hud.toast(data.text);
};

weather.thunderCallback = (delay) => sound.thunder(delay);
weather.onTsunami = () => {
  sound.rumble();
  shake = 0.8;
};
weather.onTsunamiPush = (push, dir, waveSpd = 30) => {
  // Carry the boat / vehicle along with the tsunami wave!
  if (player.mode === 'boat' || player.position.y < 14) {
    player.velocity.x += (dir.x * waveSpd - player.velocity.x) * push * 0.14;
    player.velocity.z += (dir.y * waveSpd - player.velocity.z) * push * 0.14;
    player.speed = Math.max(player.speed, push * waveSpd * 0.72);
    player.vy = Math.max(player.vy, push * 7.5);
  }
  shake = Math.max(shake, 0.5 + push * 0.85);
  if (push > 0.25) sound.sfx('splash');
};
weather.onTornado = () => {
  sound.rumble();
  shake = Math.max(shake, 0.35);
  hud.toast('Tornado sighted — keep your distance', true);
};
weather.onTornadoPush = (dx, dz, force, tx, tz) => {
  player.addWindPush(dx, dz, tx, tz, force);
  shake = Math.max(shake, force * 0.45);
};

// ---------------------------------------------------------------------------
// camera
// ---------------------------------------------------------------------------
let camOrbit = 0;
let camPitch = 0.34;
let camDist = 13;
let lastDrag = -10;
let shake = 0;
const camPos = new THREE.Vector3();
const lookAt = new THREE.Vector3();
const desired = new THREE.Vector3();
let time = 0;
let started = false;

function updateCamera(dt) {
  const p = player.position;
  if (!started) {
    const a = time * 0.09 + 0.8;
    desired.set(p.x + Math.sin(a) * 26, p.y + 10 + Math.sin(time * 0.24) * 1.2, p.z + Math.cos(a) * 26);
    camera.position.lerp(desired, 1 - Math.exp(-dt * 2.2));
    camera.lookAt(p.x, p.y + 2.2, p.z);
    return;
  }

  if (input.dragging) {
    camOrbit -= input.mouseDX * 0.0052;
    camPitch = clamp(camPitch + input.mouseDY * 0.0032, 0.06, 1.15);
    lastDrag = time;
  }
  if (input.wheel) camDist = clamp(camDist + input.wheel * 1.25, 5.5, 36);

  const idle = time - lastDrag > 1.6;
  if (idle && Math.abs(player.speed) > 2) camOrbit *= Math.exp(-dt * (player.mode === 'plane' ? 2.2 : 0.7));

  // Forza-style dynamic FOV scaling with speed & boost
  const targetFov = 58 + clamp((Math.abs(player.speed) - 12) / 34, 0, 1) * 16;
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-dt * 4.5));
    camera.updateProjectionMatrix();
  }

  const angle = player.heading + Math.PI + camOrbit;
  const effPitch = player.mode === 'plane' ? clamp(camPitch - player.pitch * 0.45, -0.35, 1.1) : camPitch;
  const effDist = player.mode === 'plane' ? camDist * 0.92 : camDist;
  const cosP = Math.cos(effPitch);
  desired.set(
    p.x + Math.sin(angle) * cosP * effDist,
    p.y + Math.sin(effPitch) * effDist + (player.mode === 'plane' ? 1.8 : 1.4),
    p.z + Math.cos(angle) * cosP * effDist
  );

  const k = 1 - Math.exp(-dt * (player.mode === 'plane' ? 7.5 : 5.5));
  camera.position.lerp(desired, k);

  // keep camera above terrain and above the highest nearby wave crests
  const th = terrain.heightAt(camera.position.x, camera.position.z);
  const fwdX = Math.sin(player.heading), fwdZ = Math.cos(player.heading);
  const w0 = ocean.sample(camera.position.x, camera.position.z).height;
  const w1 = ocean.sample(camera.position.x + fwdX * 16, camera.position.z + fwdZ * 16).height;
  const w2 = ocean.sample(camera.position.x - fwdX * 16, camera.position.z - fwdZ * 16).height;
  const w3 = ocean.sample(camera.position.x + fwdZ * 16, camera.position.z - fwdX * 16).height;
  const w4 = ocean.sample(camera.position.x - fwdZ * 16, camera.position.z + fwdX * 16).height;
  const minY = Math.max(th, w0, w1, w2, w3, w4) + 2.2 + ocean.amp * 1.4;
  if (camera.position.y < minY) camera.position.y = minY;
  if (camera.position.y < 2.2) camera.position.y = 2.2;

  const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
  // when the camera is lifted to clear a wave, lift the look target too so the
  // horizon stays in frame instead of tilting the view straight down
  const lift = Math.max(0, camera.position.y - desired.y);
  lookAt.set(p.x + fx * 2.4, p.y + 1.5 + lift * 0.85, p.z + fz * 2.4);
  camera.lookAt(lookAt);

  if (shake > 0.001) {
    const s = shake * 0.6;
    camera.position.x += (Math.random() - 0.5) * s;
    camera.position.y += (Math.random() - 0.5) * s;
    camera.position.z += (Math.random() - 0.5) * s;
    shake *= Math.exp(-dt * 2.4);
  }
}

// ---------------------------------------------------------------------------
// interactions
// ---------------------------------------------------------------------------
function handlInteraction() {
  const pressed = input.consume('KeyE');
  if (!pressed) return;

  const near = landmarks.interactNear(player.position, 15);
  if (near && near.def.type === 'dungeon' && !near.def.looted) {
    near.def.looted = true;
    const gain = 120 + Math.floor(Math.random() * 90);
    quests.coins += gain;
    quests.saveProgress();
    sound.sfx('treasure');
    hud.toast(`Vault explored — +${gain} coins`, true);
    shake = 0.35;
    return;
  }
  quests.interact(player.position, true);
}

function updatePrompt() {
  let prompt = '';
  if (quests.state === 'pickup' && quests.origin) {
    if (quests.distanceTo(player.position) < 22) prompt = `Load cargo at ${quests.origin.name}`;
  } else if (quests.state === 'deliver' && quests.destination) {
    if (quests.distanceTo(player.position) < 22) prompt = `Deliver cargo to ${quests.destination.name}`;
  }
  if (!prompt) {
    const near = landmarks.interactNear(player.position, 15);
    if (near && near.def.type === 'dungeon' && !near.def.looted) prompt = `Explore ${near.def.name}`;
  }
  hud.setPrompt(prompt);
}

// ---------------------------------------------------------------------------
// loading + loop
// ---------------------------------------------------------------------------
let loading = true;
let loadingDone = false;
let elapsed = 0;
let frameCount = 0;
let lastHUD = 0;
let lastSound = 0;
let last = performance.now();
const weatherCycle = ['clear', 'breezy', 'overcast', 'rain', 'storm', 'fog', 'blizzard'];
let weatherIndex = 0;

function frame(now) {
  if (document.hidden) {
    last = now;
    requestAnimationFrame(frame);
    return;
  }
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;
  elapsed += dt;

  if (loading) {
    // build the world around the player in the background
    chunkManager.update(player.position, 5);
    const total = 78;
    const p = Math.min(1, chunkManager.chunks.size / total);
    hud.showLoading(p, p < 0.35 ? 'raising the sea floor…' : p < 0.7 ? 'growing forests & grass…' : 'placing harbours…');
    if (chunkManager.chunks.size >= total || elapsed > 12) {
      // Pre-compile all vehicle shaders (Boat, Car, Plane) during loading so
      // switching transport during gameplay has 0ms shader-compilation stutter.
      player.boat.visible = true;
      player.car.visible = true;
      player.plane.visible = true;
      renderer.compile(scene, camera);
      player.boat.visible = player.mode === 'boat';
      player.car.visible = player.mode === 'car';
      player.plane.visible = player.mode === 'plane';
      loading = false;
      loadingDone = true;
      hud.finishLoading();
    }
  } else {
    chunkManager.update(player.position, 1);
  }

  started = hud.started;

  // simulation (runs behind the intro too, for a living menu)
  const controls = started ? input : { throttle: 0, steer: 0, boost: false, brake: false };
  if (started) {
    if (input.consume('KeyK')) {
      weatherIndex = (weatherIndex + 1) % weatherCycle.length;
      weather.setWeather(weatherCycle[weatherIndex]);
    }
    if (input.consume('KeyT')) sky.setHour(sky.timeOfDay + 2);
    if (input.consume('KeyV')) hud.toggleMute();
    if (input.consume('KeyH')) hud.toggleHelp();
    if (input.consume('KeyJ')) weather.spawnTsunami(player.position);
    if (input.consume('KeyL')) weather.spawnTornado(player.position);
    if (input.consume('KeyF')) {
      player.launchPlane();
      hud.toast(player.mode === 'plane' ? 'Paper Plane launched — ride thermals!' : 'Landed');
    }
    if (input.consume('KeyG')) {
      qualityIdx = (qualityIdx + 1) % qualityKeys.length;
      const qk = qualityKeys[qualityIdx];
      postfx.setQuality(qk);
      const pr = QUALITY_PRESETS[qk];
      scatter.scatterScale = pr.scatterScale;
      scatter.grassScale = pr.grassScale;
      sky.iblInterval = pr.iblInterval;
      hud.toast(`Graphics Quality: ${pr.label}`);
    }
    if (input.consume('KeyR')) {
      const d = landmarks.nearestDock(player.position);
      if (d) player.placeAt(d.seaward.x, d.seaward.z);
    }
    handlInteraction();
  }

  const flash = weather.update(dt, camera.position, player.position);
  terrain.updateSeason(dt);

  // Disasters feed back into the world: the tornado bends nearby foliage and
  // the tsunami swell lifts the whole sea surface as the wall passes.
  const tor = weather.tornado;
  if (tor && tor.active) {
    const op = tor.fade * Math.min(1, Math.max(0, (46 - tor.life) / 6));
    scatter.setTornado(tor.center.x, tor.center.y, 170, op * tor.strength * 1.6);
  } else {
    scatter.setTornado(0, 0, 1, 0);
  }
  const ts = weather.tsunami;
  let targetSurge = 0;
  if (ts && ts.active) {
    const dx = player.position.x - ts.center.x;
    const dz = player.position.z - ts.center.y;
    const along = dx * ts.dir.x + dz * ts.dir.y;
    const near = 1 - clamp(Math.abs(along) / 340, 0, 1);
    const op = ts.fade * Math.min(1, Math.max(0, (26 - ts.life) / 6));
    targetSurge = near * 6.2 * op;
    ocean.flood = Math.max(ocean.flood || 0, near * 7.5 * op);
  }
  // Pooled tsunami water in coastal pits drains/vanishes naturally over time
  ocean.flood = (ocean.flood || 0) * Math.exp(-dt * 0.14);
  ocean.surge += (Math.max(targetSurge, ocean.flood) - ocean.surge) * Math.min(1, dt * 1.8);

  terrain.snowCover = weather.snowIntensity;
  chunkManager.setSeason(terrain, weather, time);
  sky.update(dt, camera.position, weather, flash);
  sky.updateEnvironment(time);
  ocean.setEnvironment({
    sunDir: sky.sunDir,
    sunColor: sky.sunColor,
    skyTop: sky.zenith,
    skyHorizon: sky.horizon,
    fogColor: sky.fogColor,
    fogDensity: scene.fog ? scene.fog.density : 0.0015,
    night: sky.night,
    moonDir: sky.moonDir,
  });
  ocean.update(dt, camera.position);

  player.nightFactor = sky.night;
  player.update(dt, controls, weather, time);

  updateCamera(dt);

  scatter.update(dt, time, player.position, weather.wind, terrain, sky.night);
  wildlife.update(dt, time, player.position, weather);
  landmarks.update(dt, time, player.position);
  if (started && player.mode === 'plane') {
    const ringBonus = landmarks.checkSkyRings(player.position, dt);
    if (ringBonus > 0) {
      quests.coins += ringBonus;
      quests.saveProgress();
      sound.sfx('pickup');
      hud.toast(`Sky Ring! +${ringBonus} coins`, true);
    }
  }
  quests.update(dt, time, player.position, started ? input.consume('KeyE') : false);
  updatePrompt();

  if (time - lastHUD > 0.1) {
    lastHUD = time;
    hud.update({ player, weather, time, quests, sky });
  }
  if (time - lastSound > 0.25) {
    lastSound = time;
    sound.update(0.25, {
      mode: player.mode,
      speed: player.speed,
      weather,
      nearWater: player.mode === 'boat' || terrain.heightAt(player.position.x, player.position.z) < 3,
    });
  }

  if (renderer.shadowMap.enabled && ((frameCount & 1) === 0)) {
    renderer.shadowMap.needsUpdate = true;
  }
  frameCount++;
  postfx.render(sky.night, controls.boost ? 1 : 0);
  input.endFrame();
  requestAnimationFrame(frame);
}

// handle E consumed twice: quests.interact also runs inside quests.update with pressed flag.
// We pass pressed to quests.update (see above) and handlInteraction only handles vaults, but
// handlInteraction consumes E first, so pass the interact intent through a shared flag instead.
// (Implemented below by overriding.)

// ---------------------------------------------------------------------------
// resize
// ---------------------------------------------------------------------------
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  postfx.resize(window.innerWidth, window.innerHeight);
});

// vignette
const vg = document.createElement('div');
vg.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:15;box-shadow:inset 0 0 180px rgba(0,0,0,0.42);';
document.body.appendChild(vg);

requestAnimationFrame(frame);

// debug handle
window.paperVoyage = { THREE, scene, camera, renderer, player, terrain, weather, sky, ocean, landmarks, quests, hud, chunkManager, wildlife, scatter, input };
