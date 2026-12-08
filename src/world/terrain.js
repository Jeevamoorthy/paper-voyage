import * as THREE from 'three';
import { Simplex, fbm, ridged, smoothstep, clamp, lerp, hash2 } from '../core/noise.js';

export const SEA_LEVEL = 0;

export const BIOMES = {
  OCEAN: 0, BEACH: 1, DESERT: 2, GRASSLAND: 3, FOREST: 4,
  JUNGLE: 5, TUNDRA: 6, SNOW: 7, ROCK: 8, SWAMP: 9,
};

export const BIOME_NAMES = ['Ocean', 'Beach', 'Desert', 'Grassland', 'Forest', 'Jungle', 'Tundra', 'Snowfield', 'Highlands', 'Marsh'];

const PALETTE = {
  seabed: '#a8946a', seabedDeep: '#203b47',
  sand: '#e2cfa0', sandWet: '#b3a173',
  grass: '#5f8f3d', grassDry: '#9aa14f',
  grassLush: '#4d7c33', forest: '#37602f', forestMoss: '#4d6f3a',
  jungle: '#28582a', jungleBright: '#3f7a36', tundra: '#8f9a7c',
  snow: '#f1f6f9', snowShade: '#cddbe6', rock: '#7a7467', rockDark: '#4e4a44',
  desert: '#d5a262', desertRed: '#b06a3d', desertPale: '#e8cb90',
  swamp: '#4c613c', reed: '#7e8a4a', dirt: '#7d6647',
  lava: '#2e2523',
};

function lin(hex) {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}
const P = {};
for (const k in PALETTE) P[k] = lin(PALETTE[k]);

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
function shade(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }

export class Terrain {
  constructor(seed = 20261205) {
    this.seed = seed;
    this.nElev = new Simplex(seed);
    this.nChain = new Simplex(seed + 17);
    this.nMount = new Simplex(seed + 43);
    this.nDetail = new Simplex(seed + 71);
    this.nTemp = new Simplex(seed + 97);
    this.nMoist = new Simplex(seed + 131);
    this.nDune = new Simplex(seed + 151);
    this._biomeCache = new Map();
    this._coastCache = new Map();
    this.volcanoes = [];

    // seasons: 0 spring, 1 summer, 2 autumn, 3 winter
    this.seasons = ['Spring', 'Summer', 'Autumn', 'Winter'];
    this.season = 1;
    this.seasonName = 'Summer';
    this.seasonTime = 0;
    this.seasonLength = 150; // seconds per season at 1x
    this.winter = 0;
    this.autumn = 0;
    this.snowLine = 138;
  }

  setSeason(index) {
    this.season = ((index % 4) + 4) % 4;
    this.seasonName = this.seasons[this.season];
  }

  updateSeason(dt, speed = 1) {
    this.seasonTime += dt * speed;
    this.setSeason(Math.floor(this.seasonTime / this.seasonLength) % 4);
    // smooth visual drivers (winter ramps in over the season)
    const p = (this.seasonTime % this.seasonLength) / this.seasonLength;
    const targetWinter = this.season === 3 ? 1 : this.season === 0 ? 0.15 : 0;
    const targetAutumn = this.season === 2 ? 1 : 0;
    this.winter += (targetWinter - this.winter) * (1 - Math.exp(-dt * 0.25));
    this.autumn += (targetAutumn - this.autumn) * (1 - Math.exp(-dt * 0.25));
    this.snowLine = 138 - this.winter * 58;
    this.seasonPhase = p;
  }

  // Smooth winding trail network on walkable land (4m - 65m)
  roadFactor(x, z, h = 10) {
    if (h < 3.5 || h > 68) return 0;
    const warp = this.nDetail.noise2D(x * 0.0018, z * 0.0018) * 1.4;
    const r = Math.abs(this.nChain.noise2D(x * 0.0011 + warp * 0.25, z * 0.0011 - warp * 0.22));
    const band = 1 - smoothstep(0.018, 0.055, r);
    const elevMask = smoothstep(3.5, 8.0, h) * (1 - smoothstep(48.0, 68.0, h));
    return band * elevMask;
  }

  // Raw continental elevation in meters. Sea level = 0.
  heightAt(x, z) {
    const e = fbm(this.nElev, x * 0.00027, z * 0.00027, 5, 2.03, 0.52);
    const chain = ridged(this.nChain, x * 0.00062 + 11.3, z * 0.00062 - 4.7, 4);
    let raw = e * 0.66 + (chain - 0.5) * 0.26;

    let h = (raw - 0.035) * 270;

    // Soften the shoreline so beaches are wide and walkable.
    if (h > 0) {
      const shore = smoothstep(0, 34, h);
      h *= lerp(0.30, 1.0, shore);
      h += fbm(this.nDetail, x * 0.006, z * 0.006, 3) * 2.4 * smoothstep(0.8, 12, h);

      // Mountain ranges grow on high ground.
      const mm = smoothstep(26, 120, h);
      if (mm > 0.001) {
        const r = ridged(this.nMount, x * 0.0021 + 3.1, z * 0.0021 - 9.2, 4);
        h += r * r * 120 * mm;
        h += (r - 0.5) * 16 * mm;
      }
      // Micro relief
      h += fbm(this.nDetail, x * 0.021, z * 0.021, 2) * 0.7 * smoothstep(1.5, 8, h);

      // Coastal trails / dirt roads: gentle flattening on walkable mid-elevation land
      const rf = this.roadFactor(x, z, h);
      if (rf > 0.01) {
        const smoothH = (raw - 0.035) * 270 * lerp(0.30, 1.0, shore);
        h = lerp(h, smoothH + 0.15, rf * 0.55);
      }
    } else {
      // Sea floor: a shallow shelf then a drop-off into deep water. It sits
      // well below the wave troughs so the seabed never surfaces offshore.
      const d = -h;
      h = -(Math.pow(d, 0.98) + 1.15 * smoothstep(0.35, 5.0, d));
      h -= fbm(this.nDetail, x * 0.004, z * 0.004, 2) * 0.8 * smoothstep(0.5, 8, d);
    }
    return h;
  }

  // Cheap 2-octave version used by the shore depth texture.
  heightFast(x, z) {
    const e = fbm(this.nElev, x * 0.00027, z * 0.00027, 3, 2.03, 0.52);
    const chain = ridged(this.nChain, x * 0.00062 + 11.3, z * 0.00062 - 4.7, 3);
    const raw = e * 0.66 + (chain - 0.5) * 0.26;
    let h = (raw - 0.035) * 270;
    if (h > 0) h *= lerp(0.30, 1.0, smoothstep(0, 34, h));
    else {
      const d = -h;
      h = -(Math.pow(d, 0.98) + 1.15 * smoothstep(0.35, 5.0, d));
    }
    return h;
  }

  normalAt(x, z, eps = 1.2, out = new THREE.Vector3()) {
    const hl = this.heightAt(x - eps, z);
    const hr = this.heightAt(x + eps, z);
    const hd = this.heightAt(x, z - eps);
    const hu = this.heightAt(x, z + eps);
    out.set(hl - hr, 2 * eps, hd - hu).normalize();
    return out;
  }

  // Distance to open water, in metres, cached on a 64 m grid. Climate rules
  // use this so deserts never reach the coast and coasts stay mild/humid.
  coastDistance(x, z) {
    const CS = 64;
    const cx = Math.floor(x / CS), cz = Math.floor(z / CS);
    const key = cx * 100003 + cz;
    const cached = this._coastCache.get(key);
    if (cached !== undefined) return cached;

    const px = (cx + 0.5) * CS, pz = (cz + 0.5) * CS;
    let best = 1600;
    if (this.heightFast(px, pz) < 0.6) {
      best = 0;
    } else {
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2;
        const dx = Math.cos(ang), dz = Math.sin(ang);
        for (let r = 64; r < best && r <= 1600; r += 128) {
          if (this.heightFast(px + dx * r, pz + dz * r) < 0.6) {
            best = r;
            break;
          }
        }
      }
    }
    if (this._coastCache.size > 40000) this._coastCache.clear();
    this._coastCache.set(key, best);
    return best;
  }

  // 1 on the shoreline, falling to 0 in the continental interior.
  coastFactor(x, z) {
    return 1 - smoothstep(180, 1150, this.coastDistance(x, z));
  }

  // Regional temperature. Broad belts (~30 km) decide warm/cold, altitude
  // drops it hard, and the sea keeps coasts mild so a tropical shore never
  // freezes. This is what stops tundra and snow appearing at sea level.
  temperatureAt(x, z, h) {
    const belt = fbm(this.nTemp, x * 0.000032 + 31.7, z * 0.000032 - 17.2, 3);
    let t = belt * 0.92 + 0.14;
    const coast = this.coastFactor(x, z);
    // maritime moderation: coasts drift toward a mild positive temperature
    t = lerp(t, 0.24, coast * 0.5);
    // continental interiors swing harder toward their belt
    t += (1 - coast) * belt * 0.16;
    // strong lapse rate: permanent snow only on real high ground
    t -= smoothstep(40, 205, h) * 1.5;
    // winter only bites where it is already cool; the tropics stay tropical
    t -= smoothstep(0.45, 1.0, this.winter) * 0.26 * smoothstep(0.12, -0.6, t);
    return clamp(t, -1, 1);
  }

  // Regional moisture. Coastlines are humid (onshore flow), interiors follow a
  // slow ~17 km aridity field, so deserts are large contiguous regions rather
  // than green-forest holes.
  moistureAt(x, z, h = this.heightAt(x, z)) {
    let m = fbm(this.nMoist, x * 0.00006 - 52.1, z * 0.00006 + 8.4, 3);
    m += this.coastFactor(x, z) * 0.36;
    // high basins sit in rain shadows and dry out
    m -= smoothstep(105, 230, h) * 0.18;
    m += fbm(this.nDetail, x * 0.0016, z * 0.0016, 2) * 0.05;
    return clamp(m, -1, 1);
  }

  biomeAt(x, z, h = this.heightAt(x, z)) {
    if (h < 0.4) return BIOMES.OCEAN;
    if (h < 3.2) return BIOMES.BEACH;
    const t = this.temperatureAt(x, z, h);
    const m = this.moistureAt(x, z, h);
    const coast = this.coastFactor(x, z);

    // coastal strand / dune belt just above the waterline
    if (h < 5.2 && coast > 0.55) return BIOMES.BEACH;

    // permanent snow / ice: cold belts or genuinely high peaks
    if (t < -0.55 || h > this.snowLine + 40) return BIOMES.SNOW;
    if (t < -0.3) return BIOMES.TUNDRA;

    // bare high ground before the snow line
    if (h > 125) return BIOMES.ROCK;

    // Deserts are warm, dry and set back from the water: at least 300 m of
    // green coastal buffer keeps sand off the beach, while the broad moisture
    // field makes each one a single contiguous dry region, never a patch in
    // the middle of a forest.
    if (t > 0.06 && m < -0.08 && h > 7 && h < 112 && this.coastDistance(x, z) > 300) return BIOMES.DESERT;

    // wetlands: flat, wet and low
    if (m > 0.34 && h < 14 && coast < 0.85) return BIOMES.SWAMP;
    if (t > 0.1 && m > 0.2) return BIOMES.JUNGLE;
    // A wide semi-arid steppe band separates desert from forest, so the two
    // never share an abrupt border.
    if (m > 0.04) return BIOMES.FOREST;
    return BIOMES.GRASSLAND;
  }

  biomeNameAt(x, z) {
    return BIOME_NAMES[this.biomeAt(x, z)];
  }

  // Vertex color for a biome (linear RGB array).
  colorAt(x, z, h, slopeFlat = 0.7) {
    const biome = this.biomeAt(x, z, h);
    const n = this.nDetail.noise2D(x * 0.05, z * 0.05) * 0.5 + 0.5;
    const n2 = this.nDune.noise2D(x * 0.013, z * 0.013) * 0.5 + 0.5;
    const n3 = this.nMoist.noise2D(x * 0.006, z * 0.006) * 0.5 + 0.5;
    let c;
    switch (biome) {
      case BIOMES.OCEAN: {
        const depth = smoothstep(0, 60, -h);
        c = mix(P.seabed, P.seabedDeep, depth);
        c = mix(c, P.sandWet, smoothstep(6, 0.4, -h) * 0.6);
        break;
      }
      case BIOMES.BEACH:
        c = mix(P.sand, P.sandWet, smoothstep(2.2, 4.0, h) * 0.6);
        c = mix(c, P.desertPale, n2 * 0.3);
        break;
      case BIOMES.DESERT:
        c = mix(P.desert, P.desertRed, n2 * 0.85);
        c = mix(c, P.desertPale, smoothstep(0.55, 0.92, n) * 0.42); // dune crests
        c = mix(c, P.dirt, smoothstep(0.72, 0.97, n3) * 0.18);      // scrub shadows
        break;
      case BIOMES.GRASSLAND:
        c = mix(P.grass, P.grassDry, n * 0.7);
        c = mix(c, P.grassLush, smoothstep(0.35, 0.75, n3) * 0.35);
        if (n2 > 0.76) c = mix(c, P.dirt, (n2 - 0.76) * 2.0); // bare earth patches
        break;
      case BIOMES.FOREST:
        c = mix(P.forest, P.forestMoss, n * 0.65);
        c = mix(c, P.grass, smoothstep(0.65, 0.95, n3) * 0.28); // sunlit clearings
        c = mix(c, P.dirt, smoothstep(0.82, 0.95, n) * 0.18);
        break;
      case BIOMES.JUNGLE:
        c = mix(P.jungle, P.jungleBright, n * 0.6);
        c = mix(c, P.forestMoss, n3 * 0.35);
        break;
      case BIOMES.TUNDRA:
        c = mix(P.tundra, P.rock, n * 0.45);
        c = mix(c, P.snow, smoothstep(0.62, 0.9, n) * 0.35);
        break;
      case BIOMES.SNOW:
        c = mix(P.snow, P.snowShade, smoothstep(0.3, 0.8, n2) * 0.35);
        c = mix(c, P.rock, smoothstep(160, 190, h) * 0.35);
        break;
      case BIOMES.ROCK:
        c = mix(P.rock, P.rockDark, n2 * 0.65);
        c = mix(c, P.snow, smoothstep(0.7, 0.92, n) * 0.3);
        break;
      case BIOMES.SWAMP:
        c = mix(P.swamp, P.dirt, n * 0.5);
        c = mix(c, P.reed, n3 * 0.35);
        break;
      default:
        c = P.grass;
    }
    // ---- ecotone blending: soften the hard seams between climate bands ----
    if (biome === BIOMES.GRASSLAND || biome === BIOMES.FOREST || biome === BIOMES.JUNGLE || biome === BIOMES.TUNDRA || biome === BIOMES.SWAMP) {
      const tc = this.temperatureAt(x, z, h);
      const mc = this.moistureAt(x, z, h);
      const dryness = 1 - smoothstep(-0.20, 0.10, mc);
      const dry = smoothstep(0.0, 0.22, tc) * dryness * (biome === BIOMES.GRASSLAND ? 0.62 : 0.3);
      c = mix(c, biome === BIOMES.GRASSLAND ? P.desert : P.grassDry, dry);
      const cold = smoothstep(-0.06, -0.32, tc);
      c = mix(c, P.tundra, cold * 0.55);
      const lush = smoothstep(-0.02, 0.2, tc) * smoothstep(0.0, 0.22, mc);
      c = mix(c, P.jungleBright, lush * 0.35);
    } else if (biome === BIOMES.DESERT) {
      const mc = this.moistureAt(x, z, h);
      const verge = smoothstep(-0.1, 0.06, mc);
      c = mix(c, P.grassDry, verge * 0.4);
    } else if (biome === BIOMES.SNOW || biome === BIOMES.TUNDRA) {
      const tc = this.temperatureAt(x, z, h);
      const warm = smoothstep(-0.5, -0.16, tc) * (1 - smoothstep(70, 120, h));
      c = mix(c, P.tundra, warm * 0.4);
    }
    // steep slopes show rock
    const rockiness = clamp((0.72 - slopeFlat) / 0.42, 0, 1);
    if (h > 3 && biome !== BIOMES.BEACH) c = mix(c, P.rockDark, rockiness * 0.85);
    // coastal dirt/cobble road tint
    if (slopeFlat > 0.78) {
      const rf = this.roadFactor(x, z, h);
      if (rf > 0.02) c = mix(c, P.dirt, rf * 0.72);
    }
    // subtle brightness variation
    const v = 0.9 + n * 0.2;
    return shade(c, v * (h > 90 ? 1.06 : 1.0));
  }
}

// ---------------------------------------------------------------------------
// Chunk streaming
// ---------------------------------------------------------------------------

function makeGroundTexture(kind) {
  const s = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const ctx = cv.getContext('2d');
  const rnd = (() => {
    let seed = 0x9e3779b9;
    return () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  })();
  ctx.fillStyle = '#8a8a8a';
  ctx.fillRect(0, 0, s, s);

  if (kind === 'grass') {
    // clumpy base
    for (let i = 0; i < 900; i++) {
      const x = rnd() * s, y = rnd() * s, r = 8 + rnd() * 46;
      const v = 105 + rnd() * 55;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${v},${v},${v},0.30)`);
      g.addColorStop(1, `rgba(${v},${v},${v},0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    // blades
    for (let i = 0; i < 14000; i++) {
      const x = rnd() * s, y = rnd() * s;
      const len = 3 + rnd() * 12;
      const lean = (rnd() - 0.5) * 5;
      const v = 120 + rnd() * 110;
      ctx.strokeStyle = `rgba(${v},${v},${v},${0.20 + rnd() * 0.35})`;
      ctx.lineWidth = 0.6 + rnd() * 0.9;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + lean, y - len);
      ctx.stroke();
    }
  } else if (kind === 'sand') {
    // fine grain
    for (let i = 0; i < 26000; i++) {
      const v = 105 + rnd() * 100;
      ctx.fillStyle = `rgba(${v},${v},${v},${0.10 + rnd() * 0.3})`;
      ctx.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 2, 1 + rnd() * 2);
    }
    // wind ripples
    for (let k = 0; k < 26; k++) {
      const y0 = rnd() * s;
      const amp = 4 + rnd() * 10;
      const freq = 0.008 + rnd() * 0.02;
      ctx.strokeStyle = `rgba(${rnd() > 0.5 ? 210 : 70},${rnd() > 0.5 ? 205 : 68},${rnd() > 0.5 ? 190 : 62},0.10)`;
      ctx.lineWidth = 1.2 + rnd() * 2.4;
      ctx.beginPath();
      for (let x = 0; x <= s; x += 4) {
        const y = y0 + Math.sin(x * freq + k) * amp + Math.sin(x * freq * 2.7) * amp * 0.35;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else if (kind === 'rock') {
    for (let i = 0; i < 700; i++) {
      const x = rnd() * s, y = rnd() * s, r = 10 + rnd() * 70;
      const v = 90 + rnd() * 70;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${v},${v},${v},0.34)`);
      g.addColorStop(1, `rgba(${v},${v},${v},0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    // cracks
    for (let i = 0; i < 260; i++) {
      let x = rnd() * s, y = rnd() * s;
      const v = rnd() > 0.5 ? 45 : 220;
      ctx.strokeStyle = `rgba(${v},${v},${v},0.22)`;
      ctx.lineWidth = 0.7 + rnd() * 1.5;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        x += (rnd() - 0.5) * 34; y += (rnd() - 0.5) * 34;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else {
    // snow: soft drifts + sparkle
    for (let i = 0; i < 500; i++) {
      const x = rnd() * s, y = rnd() * s, r = 12 + rnd() * 80;
      const v = 200 + rnd() * 55;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${v},${v},${v},0.30)`);
      g.addColorStop(1, `rgba(${v},${v},${v},0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = 0; i < 5000; i++) {
      const v = 210 + rnd() * 45;
      ctx.fillStyle = `rgba(${v},${v},${v},${0.2 + rnd() * 0.6})`;
      ctx.fillRect(rnd() * s, rnd() * s, 1, 1);
    }
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}


export class ChunkManager {
  constructor(scene, terrain, { chunkSize = 160, res = 40, radius = 6 } = {}) {
    this.scene = scene;
    this.terrain = terrain;
    this.chunkSize = chunkSize;
    this.res = res;
    this.radius = radius;
    this.chunks = new Map();
    this.queue = [];
    this.listeners = { add: [], remove: [] };
    this.group = new THREE.Group();
    this.group.name = 'terrain';
    scene.add(this.group);

    this.detailTex = {
      grass: makeGroundTexture('grass'),
      sand: makeGroundTexture('sand'),
      rock: makeGroundTexture('rock'),
      snow: makeGroundTexture('snow'),
    };
    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.35,
    });
    this.material.userData.detailTex = this.detailTex;
    this.seasonUniforms = {
      uAutumn: { value: 0 },
      uWinter: { value: 0 },
      uSnowLine: { value: 138 },
      uSpring: { value: 0 },
      uSnowCover: { value: 0 },
      uRain: { value: 0 },
      uCloudCover: { value: 0.35 },
      uCloudTime: { value: 0 },
    };
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.seasonUniforms);
      shader.uniforms.uGrassTex = { value: this.detailTex.grass };
      shader.uniforms.uSandTex = { value: this.detailTex.sand };
      shader.uniforms.uRockTex = { value: this.detailTex.rock };
      shader.uniforms.uSnowTex = { value: this.detailTex.snow };
      shader.vertexShader = 'varying float vTerrH;\nvarying vec3 vTerrWorld;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvTerrH = position.y;\nvTerrWorld = position;'
      );
      shader.fragmentShader = 'varying float vTerrH;\nvarying vec3 vTerrWorld;\nuniform sampler2D uGrassTex;\nuniform sampler2D uSandTex;\nuniform sampler2D uRockTex;\nuniform sampler2D uSnowTex;\nuniform float uAutumn;\nuniform float uWinter;\nuniform float uSnowLine;\nuniform float uSpring;\nuniform float uSnowCover;\nuniform float uRain;\nuniform float uCloudCover;\nuniform float uCloudTime;\nfloat gDetailH;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // --- biome-aware ground detail -------------------------------------
        // Pick a detail texture from the vertex colour itself: green -> grass,
        // warm/bright -> sand, bright neutral -> snow, everything else -> rock.
        vec3 baseCol = diffuseColor.rgb;
        float lum = dot(baseCol, vec3(0.299, 0.587, 0.114));
        float mx = max(max(baseCol.r, baseCol.g), baseCol.b);
        float mn = min(min(baseCol.r, baseCol.g), baseCol.b);
        float sat = mx - mn;
        float grassW = smoothstep(0.008, 0.075, baseCol.g - max(baseCol.r, baseCol.b));
        float snowW = smoothstep(0.60, 0.84, lum) * (1.0 - smoothstep(0.03, 0.14, sat));
        float sandW = smoothstep(0.025, 0.13, baseCol.r - baseCol.b) * (1.0 - grassW) * (1.0 - snowW);
        float rockW = clamp(1.0 - grassW - snowW - sandW, 0.0, 1.0);
        vec2 wuv = vTerrWorld.xz;
        vec3 dGrass = texture2D(uGrassTex, wuv * 0.145).rgb * 0.62
                    + texture2D(uGrassTex, wuv * 0.037).rgb * 0.38;
        vec3 dSand = texture2D(uSandTex, wuv * 0.10).rgb * 0.6
                   + texture2D(uSandTex, wuv * 0.028).rgb * 0.4;
        vec3 dRock = texture2D(uRockTex, wuv * 0.085).rgb * 0.6
                   + texture2D(uRockTex, wuv * 0.021).rgb * 0.4;
        vec3 dSnow = texture2D(uSnowTex, wuv * 0.06).rgb * 0.65
                   + texture2D(uSnowTex, wuv * 0.018).rgb * 0.35;
        vec3 detail = dGrass * grassW + dSand * sandW + dRock * rockW + dSnow * snowW;
        gDetailH = dot(detail, vec3(0.3333));
        // centre the detail around mid-grey, then apply it as a contrast layer
        // so grain reads without washing out the biome colour
        diffuseColor.rgb *= clamp(1.0 + (detail - 0.5) * 2.15, 0.45, 1.55);
        float macro = 0.92 + 0.08 * sin(wuv.x * 0.013) * sin(wuv.y * 0.011);
        diffuseColor.rgb *= macro;
        // --- seasonal tint + crisp snow sparkle ---------------------------
        float snowMask = uWinter * smoothstep(uSnowLine - 9.0, uSnowLine + 10.0, vTerrH);
        float blizzardSnow = uSnowCover * (0.78 + 0.17 * smoothstep(0.0, 300.0, vTerrH));
        float cover = clamp(max(snowMask, blizzardSnow), 0.0, 0.96);
        float snowSparkle = pow(fract(sin(dot(floor(wuv * 6.0), vec2(12.9898, 78.233))) * 43758.5453), 18.0) * 0.65;
        vec3 snowCol = vec3(0.88, 0.93, 0.99) + vec3(snowSparkle);
        diffuseColor.rgb = mix(diffuseColor.rgb, snowCol, cover);
        // dry gold leaves spread over green ground in autumn
        float autumnMask = uAutumn * (1.0 - cover) * smoothstep(0.16, 0.62, diffuseColor.g);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.30, 0.84, 0.42), autumnMask * 0.55);
        // spring flush
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.94, 1.10, 0.86), uSpring * 0.35 * (1.0 - cover));
        // cliff strata bands on high rock
        float strata = sin(vTerrH * 1.45 + wuv.x * 0.04) * 0.5 + 0.5;
        diffuseColor.rgb *= mix(1.0, 0.84 + strata * 0.24, rockW * smoothstep(24.0, 75.0, vTerrH));
        // moving cloud shadows across landscape
        float cs1 = sin(wuv.x * 0.0032 + uCloudTime * 0.09) * cos(wuv.y * 0.0029 + uCloudTime * 0.06);
        float cs2 = sin((wuv.x + wuv.y) * 0.0051 - uCloudTime * 0.04);
        float cloudShad = smoothstep(0.15, 0.78, (cs1 * 0.6 + cs2 * 0.4) * 0.5 + 0.5) * uCloudCover * 0.36;
        diffuseColor.rgb *= (1.0 - cloudShad);
        // rain wetness darkening
        diffuseColor.rgb *= (1.0 - uRain * 0.22);
        `
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.28, uRain * 0.72);
        `
      );
      // Micro-relief: turn the detail height field into a view-space normal
      // perturbation so the grain catches the light at grazing angles instead
      // of averaging into flat colour.
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec3 dnd = vec3(dFdx(gDetailH), dFdy(gDetailH), 0.0);
          normal = normalize(normal + dnd * 7.5);
        }`
      );
    };
    this._v = new THREE.Vector3();
    this._builtThisFrame = 0;
  }

  onAdd(fn) { this.listeners.add.push(fn); }
  onRemove(fn) { this.listeners.remove.push(fn); }

  key(cx, cz) { return cx + ',' + cz; }

  update(pos, budget = 2) {
    const cs = this.chunkSize;
    const pcx = Math.floor(pos.x / cs);
    const pcz = Math.floor(pos.z / cs);
    const R = this.radius;

    // Only rescan/sort chunk grid when player crosses chunk border or queue is empty
    if (pcx !== this._lastPcx || pcz !== this._lastPcz || !this.queue.length) {
      this._lastPcx = pcx;
      this._lastPcz = pcz;
      this.queue.length = 0;
      for (let dz = -R; dz <= R; dz++) {
        for (let dx = -R; dx <= R; dx++) {
          if (dx * dx + dz * dz > (R + 0.5) * (R + 0.5)) continue;
          const cx = pcx + dx, cz = pcz + dz;
          const k = this.key(cx, cz);
          if (this.chunks.has(k) || this._queued?.has(k)) continue;
          this.queue.push({ cx, cz, d: dx * dx + dz * dz });
        }
      }
      this._queued = this._queued || new Set();
      if (this.queue.length > 1) this.queue.sort((a, b) => a.d - b.d);

      // unload far chunks
      const maxD = R + 1.6;
      for (const [k, chunk] of this.chunks) {
        const dx = chunk.cx - pcx, dz = chunk.cz - pcz;
        if (dx * dx + dz * dz > maxD * maxD) {
          this.remove(k, chunk);
        }
      }
    }

    let built = 0;
    while (this.queue.length && built < budget) {
      const item = this.queue.shift();
      this.build(item.cx, item.cz, this.res);
      built++;
    }
  }

  build(cx, cz, resOverride = null) {
    const key = this.key(cx, cz);
    if (this.chunks.has(key)) return;
    const cs = this.chunkSize, res = resOverride || this.res;
    const n = res + 1;
    const step = cs / res;
    const ox = cx * cs, oz = cz * cs;

    const positions = new Float32Array(n * n * 3);
    const normals = new Float32Array(n * n * 3);
    const colors = new Float32Array(n * n * 3);
    const uvs = new Float32Array(n * n * 2);
    const heights = new Float32Array(n * n);
    const indices = [];

    const eps = step * 0.5;
    let minH = Infinity, maxH = -Infinity;

    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const idx = j * n + i;
        const x = ox + i * step;
        const z = oz + j * step;
        const h = this.terrain.heightAt(x, z);
        heights[idx] = h;
        if (h < minH) minH = h;
        if (h > maxH) maxH = h;

        positions[idx * 3] = x;
        positions[idx * 3 + 1] = h;
        positions[idx * 3 + 2] = z;

        const hl = this.terrain.heightAt(x - eps, z);
        const hr = this.terrain.heightAt(x + eps, z);
        const hd = this.terrain.heightAt(x, z - eps);
        const hu = this.terrain.heightAt(x, z + eps);
        let nx = hl - hr, ny = 2 * eps, nz2 = hd - hu;
        const len = Math.hypot(nx, ny, nz2) || 1;
        nx /= len; ny /= len; nz2 /= len;
        normals[idx * 3] = nx;
        normals[idx * 3 + 1] = ny;
        normals[idx * 3 + 2] = nz2;

        const c = this.terrain.colorAt(x, z, h, ny);
        colors[idx * 3] = c[0];
        colors[idx * 3 + 1] = c[1];
        colors[idx * 3 + 2] = c[2];

        uvs[idx * 2] = x / 14;
        uvs[idx * 2 + 1] = z / 14;
      }
    }

    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const a = j * n + i;
        const b = a + 1;
        const c = a + n;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeBoundingSphere();

    const mesh = new THREE.Mesh(geo, this.material);
    mesh.position.set(0, 0, 0);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.group.add(mesh);

    const chunk = { cx, cz, mesh, minH, maxH, heights, res, step, ox, oz };
    this.chunks.set(key, chunk);
    for (const fn of this.listeners.add) fn(chunk);
  }

  remove(key, chunk) {
    this.group.remove(chunk.mesh);
    chunk.mesh.geometry.dispose();
    this.chunks.delete(key);
    for (const fn of this.listeners.remove) fn(chunk);
  }

  heightAt(x, z) { return this.terrain.heightAt(x, z); }

  // Bilinear height & normal sampled directly from the rendered chunk triangle mesh
  // so scattered trees, rocks, and grass never float above coarse LOD peaks.
  sampleHeight(chunk, x, z) {
    const fx = clamp((x - chunk.ox) / chunk.step, 0, chunk.res - 0.0001);
    const fz = clamp((z - chunk.oz) / chunk.step, 0, chunk.res - 0.0001);
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = fx - ix, tz = fz - iz;
    const n = chunk.res + 1;
    const h00 = chunk.heights[iz * n + ix];
    const h10 = chunk.heights[iz * n + ix + 1];
    const h01 = chunk.heights[(iz + 1) * n + ix];
    const h11 = chunk.heights[(iz + 1) * n + ix + 1];
    // Match the mesh diagonal split: (a, c, b) and (b, c, d)
    if (tx + tz <= 1) {
      return h00 + (h10 - h00) * tx + (h01 - h00) * tz;
    }
    return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
  }

  sampleNormalY(chunk, x, z) {
    const fx = clamp((x - chunk.ox) / chunk.step, 0, chunk.res - 0.0001);
    const fz = clamp((z - chunk.oz) / chunk.step, 0, chunk.res - 0.0001);
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const n = chunk.res + 1;
    const h00 = chunk.heights[iz * n + ix];
    const h10 = chunk.heights[iz * n + ix + 1];
    const h01 = chunk.heights[(iz + 1) * n + ix];
    const dx = (h10 - h00) / chunk.step;
    const dz = (h01 - h00) / chunk.step;
    return 1 / Math.sqrt(dx * dx + 1 + dz * dz);
  }

  setSeason(terrain, weather = null, time = 0) {
    this.seasonUniforms.uAutumn.value = terrain.autumn || 0;
    this.seasonUniforms.uWinter.value = terrain.winter || 0;
    this.seasonUniforms.uSnowLine.value = terrain.snowLine || 138;
    this.seasonUniforms.uSpring.value = terrain.season === 0 ? 1 : 0;
    this.seasonUniforms.uSnowCover.value = terrain.snowCover || 0;
    if (weather) {
      this.seasonUniforms.uRain.value = weather.rainIntensity || 0;
      this.seasonUniforms.uCloudCover.value = weather.cloudCover || 0.35;
    }
    this.seasonUniforms.uCloudTime.value = time;
  }

  // Exact interpolation from chunk data is not needed; noise is continuous.
  dispose() {
    for (const [k, c] of this.chunks) this.remove(k, c);
  }
}
