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
    this.nRiver = new Simplex(seed + 173);
    this.nRiver2 = new Simplex(seed + 197);
    this.nPool = new Simplex(seed + 211);
    this.nFarm = new Simplex(seed + 229);
    this._biomeCache = new Map();
    this._coastCache = new Map();
    this.volcanoes = [];
    // Scratch records: hydro is queried thousands of times per chunk, so it
    // must not allocate.
    this._hydro = { q: 9, mask: 0, depth: 0, profile: 0, carve: 0, surf: 0, widen: 1 };
    this._hydroOut = { mask: 0, surf: 0, depth: 0, profile: 0 };

    // River network (computed on demand, cached)
    this._riverNetwork = null;
    this._riverGridSize = 64; // metres per grid cell for river tracing
    this._riverSources = null;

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

  // Mud switchback road on the flanks of the big massifs. The band follows a
  // contour line (phase is a function of elevation), so the cut wraps around the
  // mountain, flattens into a bench and ends on the summit rest area.
  mountainRoadFactor(x, z, h) {
    if (h < 52 || h > 208) return 0;
    const warp = this.nDetail.noise2D(x * 0.0031, z * 0.0031) * 9.0
      + this.nDetail.noise2D(x * 0.011, z * 0.011) * 2.4;
    const phase = (h + warp) * 0.17;
    const band = Math.abs(Math.sin(phase));
    const line = 1 - smoothstep(0.1, 0.28, band);
    if (line < 0.01) return 0;
    const pick = this.nChain.noise2D(x * 0.0009 + 5.7, z * 0.0009 - 2.1) * 0.5 + 0.5;
    const chosen = smoothstep(0.46, 0.62, pick);
    const elev = smoothstep(52, 70, h) * (1 - smoothstep(180, 208, h));
    return line * chosen * elev;
  }

  // Cultivated farmland: broad, humid, nearly flat lowland. Fields never climb
  // the mountains and never reach the beach.
  farmAt(x, z, h) {
    if (h < 3.6 || h > 46) return 0;
    const patch = this.nFarm.noise2D(x * 0.0026 + 7.3, z * 0.0026 - 3.1) * 0.5 + 0.5;
    if (patch < 0.5) return 0;
    const cd = this.coastDistance(x, z);
    if (cd < 120 || cd > 1400) return 0;
    const m = this.moistureAt(x, z, h);
    if (m < -0.05) return 0;
    const gate = smoothstep(-0.05, 0.14, m)
      * smoothstep(3.8, 6.5, h) * (1 - smoothstep(26, 46, h));
    return smoothstep(0.5, 0.66, patch) * gate;
  }

  // River / pond profile. Two level-set noise fields carve meandering channels;
  // a third noise widens them into pools and mountain tarns. Because the level
  // sets cross hills and valleys, the water surface follows the terrain down
  // from the heights to the sea, and steep sections turn into white water.
  _hydroProfile(x, z, hBase) {
    const o = this._hydro;
    o.q = 9; o.mask = 0; o.depth = 0; o.profile = 0; o.carve = 0; o.surf = 0; o.widen = 1;
    const gate = smoothstep(0.3, 3.2, hBase) * (1 - smoothstep(150, 195, hBase));
    if (gate <= 0.002) return o;

    const a = fbm(this.nRiver, x * 0.00115 + 13.1, z * 0.00115 - 7.3, 3);
    const b = fbm(this.nRiver2, x * 0.00095 - 21.7, z * 0.00095 + 4.9, 3);
    // fbm is centred on zero, so the channel follows its zero crossing.
    let q = Math.min(Math.abs(a) / 0.009, Math.abs(b) / 0.0075);
    if (q > 5.2) return o;

    const pool = this.nPool.noise2D(x * 0.0016, z * 0.0016) * 0.5 + 0.5;
    const widen = 1 + smoothstep(0.62, 0.88, pool) * 2.4;
    q /= widen;
    if (q >= 1) return o;

    // Deserts keep dry washes rather than flowing rivers; high peaks thin out.
    const dryField = fbm(this.nMoist, x * 0.00006 - 52.1, z * 0.00006 + 8.4, 2);
    const moist = dryField + this.coastFactor(x, z) * 0.4;
    const wet = smoothstep(-0.5, -0.05, moist);
    const arid = 1 - smoothstep(-0.18, 0.02, moist);
    const strength = gate * wet * (1 - arid * 0.92);
    if (strength < 0.02) return o;

    const depth = (0.95 + widen * 0.22 + smoothstep(70, 160, hBase) * 0.9) * strength;
    o.q = q;
    o.widen = widen;
    o.depth = depth;
    o.profile = 1 - smoothstep(0.8, 1.0, q);
    o.mask = 1 - smoothstep(0.76, 0.985, q);
    o.carve = depth * o.profile;
    o.surf = hBase - depth + 0.8;
    return o;
  }

  // River mask 0..1 at a world point (used by scatter / colouring).
  riverMaskAt(x, z) {
    const h = this.heightAt(x, z);
    if (h < 0.3) return 0;
    return this._hydroProfile(x, z, h).mask;
  }

  // Water surface for a vertex whose carved height is already known.
  hydroAt(x, z, hCarved) {
    const p = this._hydroProfile(x, z, hCarved);
    const out = this._hydroOut;
    out.mask = p.mask;
    out.depth = p.depth;
    out.profile = p.profile;
    out.surf = hCarved + p.carve - p.depth + 0.8;
    return out;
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

      // High peaks open out into flat rest areas, so a trail can end on top
      // instead of on a needle.
      if (h > 118) {
        const flat = smoothstep(118, 168, h) * 0.55;
        h = lerp(h, 118 + (h - 118) * 0.42, flat);
      }

      // Mud switchback road: a bench cut into the contour of the massif.
      if (h > 52 && h < 208) {
        const warp = this.nDetail.noise2D(x * 0.0031, z * 0.0031) * 9.0
          + this.nDetail.noise2D(x * 0.011, z * 0.011) * 2.4;
        const phase = (h + warp) * 0.17;
        const line = 1 - smoothstep(0.1, 0.28, Math.abs(Math.sin(phase)));
        if (line > 0.01) {
          const pick = this.nChain.noise2D(x * 0.0009 + 5.7, z * 0.0009 - 2.1) * 0.5 + 0.5;
          const chosen = smoothstep(0.46, 0.62, pick);
          const elev = smoothstep(52, 70, h) * (1 - smoothstep(180, 208, h));
          const road = line * chosen * elev;
          if (road > 0.01) {
            const ring = (Math.round(phase / Math.PI) * Math.PI) / 0.17 - warp;
            h = lerp(h, ring, road * 0.62);
          }
        }
      }

      // Coastal trails / dirt roads: gentle flattening on walkable mid-elevation land
      const rf = this.roadFactor(x, z, h);
      if (rf > 0.01) {
        const smoothH = (raw - 0.035) * 270 * lerp(0.30, 1.0, shore);
        h = lerp(h, smoothH + 0.15, rf * 0.55);
      }

      // Rivers and ponds are carved last so the water surface follows the
      // final (already road-graded) terrain.
      const hy = this._hydroProfile(x, z, h);
      if (hy.carve > 0.004) h -= hy.carve;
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
    // Maritime moderation. This is what makes small islands feel like one
    // climate all over: every point is close to the sea, so the whole island
    // drifts toward the same mild coastal temperature instead of flipping
    // between tropical shore and alpine peak.
    t = lerp(t, 0.22 + belt * 0.1, coast * 0.62);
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
    m += this.coastFactor(x, z) * 0.4;
    // high basins sit in rain shadows and dry out
    m -= smoothstep(105, 230, h) * 0.18;
    m += fbm(this.nDetail, x * 0.0016, z * 0.0016, 2) * 0.05;
    return clamp(m, -1, 1);
  }

  // ---- River Network -------------------------------------------------------
  // Computes a river network by tracing flow from mountain sources downhill.
  // Sources: high elevation (>100m) with sufficient precipitation/moisture.
  // Flow follows steepest descent. Accumulates flow as tributaries merge.
  // Returns a grid of { flowX, flowZ, flowAccum, width, depth, isWaterfall, fallHeight }.
  _computeRiverNetwork() {
    const TRACE_GS = 16; // Fine grid for tracing (16m cells)
    const STORAGE_GS = this._riverGridSize; // 64m for storage
    const MAX_DIST = 16000; // max trace distance in metres (increased from 8000)
    const MIN_SOURCE_H = 70; // minimum source elevation (lowered from 80)
    const MIN_SOURCE_MOIST = -0.25; // minimum moisture for source (lowered from -0.2)
    const MIN_FLOW_TO_RENDER = 0.3; // minimum accumulated flow to render as river

    // 1. Find river sources on high mountains
    const sources = [];
    const sourceSpacing = 1000; // minimum distance between sources (reduced from 1500)
    const checked = new Set();

    // Sample potential source locations on high ground
    for (let z = -12000; z <= 12000; z += sourceSpacing) {
      for (let x = -12000; x <= 12000; x += sourceSpacing) {
        const h = this.heightAt(x, z);
        if (h < MIN_SOURCE_H) continue;

        const m = this.moistureAt(x, z, h);
        if (m < MIN_SOURCE_MOIST) continue;

        // Check if too close to existing source (use storage grid)
        const gx = Math.round(x / STORAGE_GS), gz = Math.round(z / STORAGE_GS);
        const key = `${gx},${gz}`;
        if (checked.has(key)) continue;

        // Verify it's a local high point (ridge/peak)
        const n = this.normalAt(x, z, 10, new THREE.Vector3());
        if (n.y < 0.2) continue; // not a peak/ridge (lowered from 0.3)

        sources.push({ x, z, h, m, gx, gz, flow: 1.0 });
        checked.add(key);
      }
    }

    // 2. Trace flow from each source downhill
    const grid = new Map(); // key -> { flowX, flowZ, flowAccum, width, depth, isWaterfall, fallHeight }

    for (let si = 0; si < sources.length; si++) {
      const src = sources[si];
      let x = src.x, z = src.z;
      let flowAccum = src.flow;
      let dist = 0;
      let prevH = src.h;
      let stuckCount = 0;

      // Track current storage grid cell
      let curGx = Math.round(x / STORAGE_GS);
      let curGz = Math.round(z / STORAGE_GS);

      // Add starting cell (storage grid)
      let key = `${curGx},${curGz}`;
      const h0 = this.heightAt(x, z);
      grid.set(key, {
        flowX: 0, flowZ: 0, flowAccum, width: 2, depth: 0.5,
        isWaterfall: false, fallHeight: 0, h: h0
      });

      while (dist < MAX_DIST) {
        const h = this.heightAt(x, z);
        if (h <= 0.2) break; // reached ocean

        // Compute gradient (steepest descent) at current position
        const eps = 4.0;
        const hl = this.heightAt(x - eps, z);
        const hr = this.heightAt(x + eps, z);
        const hd = this.heightAt(x, z - eps);
        const hu = this.heightAt(x, z + eps);

        const dx = hl - hr;
        const dz = hd - hu;
        const gradLen = Math.hypot(dx, dz);

        // Flow direction (normalized)
        const flowX = gradLen > 0.001 ? dx / gradLen : 0;
        const flowZ = gradLen > 0.001 ? dz / gradLen : 0;

        let step = TRACE_GS * 0.5;
        if (gradLen < 0.001) {
          // Flat - add some noise to keep flowing
          const nudge = this.nDetail.noise2D(x * 0.01, z * 0.01) * 0.01;
          x += dx * 0.01 + nudge;
          z += dz * 0.01;
          stuckCount++;
          if (stuckCount > 20) break;
        } else {
          stuckCount = 0;
          // Step downhill
          step = Math.min(TRACE_GS * 0.5, gradLen * 50);
          x += flowX * step;
          z += flowZ * step;
        }

        // Check if we've crossed into a NEW storage grid cell
        const newGx = Math.round(x / STORAGE_GS);
        const newGz = Math.round(z / STORAGE_GS);
        const cellChanged = (newGx !== curGx) || (newGz !== curGz);

        const slope = Math.max(0, prevH - h);
        const isWaterfall = slope > 2.0; // steep drop = waterfall (lowered from 3.0)
        const fallHeight = isWaterfall ? slope : 0;

        // Accumulate flow - much higher rate for realistic river sizes
        flowAccum += 0.15;

        if (cellChanged) {
          // We've entered a new storage cell - check for merges and add cell
          curGx = newGx;
          curGz = newGz;
          key = `${curGx},${curGz}`;

          // Check if another source already visited this cell
          const existing = grid.get(key);
          if (existing) {
            // Merge flows
            existing.flowAccum += flowAccum * 0.5;
            existing.flowX = (existing.flowX * existing.flowAccum + flowX * flowAccum) / existing.flowAccum;
            existing.flowZ = (existing.flowZ * existing.flowAccum + flowZ * flowAccum) / existing.flowAccum;
            break; // stop tracing this source, it merged
          }

          // Width and depth from accumulated flow
          const width = Math.max(2, Math.min(40, 2 + flowAccum * 8));
          const depth = Math.max(0.5, Math.min(8, 0.5 + flowAccum * 2));

          grid.set(key, {
            flowX: dx / (gradLen || 1),
            flowZ: dz / (gradLen || 1),
            flowAccum,
            width,
            depth,
            isWaterfall,
            fallHeight,
            h
          });
        }

        prevH = h;
        dist += step || TRACE_GS * 0.5;

        // Stop if flow is too small
        if (flowAccum < 0.05) break;
      }
    }

    // 3. Post-process: widen rivers downstream where flow accumulates
    for (const [key, cell] of grid) {
      if (cell.flowAccum < MIN_FLOW_TO_RENDER) continue;
      // Width/depth already set during tracing
    }

    this._riverNetwork = grid;
    this._riverSources = sources;
    return grid;
  }

  // Get river data at a world position (uses 64m storage grid)
  riverDataAt(x, z) {
    if (!this._riverNetwork) this._computeRiverNetwork();
    const GS = this._riverGridSize; // 64m
    const gx = Math.round(x / GS);
    const gz = Math.round(z / GS);
    const key = `${gx},${gz}`;
    return this._riverNetwork.get(key) || null;
  }

  // Check if a position has a river (for scatter exclusion, etc.)
  hasRiverAt(x, z) {
    const data = this.riverDataAt(x, z);
    return data && data.flowAccum >= 0.3;
  }

  // Get river surface height at a position (for water mesh)
  riverSurfaceAt(x, z) {
    const data = this.riverDataAt(x, z);
    if (!data) return null;
    return data.h - data.depth + 0.3; // water surface slightly above bed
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

    // Deserts only exist deep inside very large landmasses: warm, dry, at
    // least ~950 m from any open water (so no sand beside a beach or river
    // mouth) and never on the small islands. A broad moisture field makes each
    // one a single contiguous dry region rather than a patch inside forest.
    const cd = this.coastDistance(x, z);
    if (t > 0.06 && m < -0.12 && h > 12 && h < 112 && cd > 950 && coast < 0.22) return BIOMES.DESERT;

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
        // wind ripples + damp patches so the sand is not a flat colour field
        {
          const ripple = Math.sin(x * 0.86 + z * 0.38 + n2 * 6.2) * 0.5 + 0.5;
          const damp = smoothstep(0.58, 0.92, n2) * (1 - smoothstep(1.4, 3.4, h));
          c = mix(c, P.sandWet, ripple * 0.16 + damp * 0.34);
          c = mix(c, P.desertPale, smoothstep(0.72, 0.95, n) * 0.18);
        }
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
        // wind-drift shading + a faint blue in the hollows reads as deep snow
        c = mix(c, P.snowShade, smoothstep(0.55, 0.9, n) * 0.26);
        if (n3 > 0.78) c = mix(c, [0.88, 0.94, 1.0], (n3 - 0.78) * 0.9);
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
    // river beds: wet pebbles and dark silt under the water ribbon
    // Use new river network for consistent bed coloring
    if (h > 0.3 && h < 200) {
      const rdata = this.riverDataAt(x, z);
      if (rdata && rdata.flowAccum >= 0.3) {
        const bank = mix(P.sandWet, P.dirt, 0.55);
        const profile = 1 - smoothstep(0.8, 1.0, rdata.flowAccum / 5);
        c = mix(c, bank, clamp(profile, 0, 1) * 0.55);
        c = mix(c, [0.26, 0.25, 0.22], 0.72);
      }
    }
    // Cultivated fields. Terrain vertices are ~4 m apart, so crop strips are
    // painted at field scale (10-20 m) rather than true row scale; alternating
    // ripe and young crops is what reads from the air.
    if (h > 3.4 && h < 48) {
      const farm = this.farmAt(x, z, h);
      if (farm > 0.03) {
        const phase = (x * 0.23 + z * 0.075) * 2.6 + n3 * 1.1;
        const band = Math.sin(phase) * 0.5 + 0.5;
        const strip = smoothstep(0.47, 0.53, band);
        const cropA = [1.05, 0.86, 0.28];   // ripe wheat
        const cropB = [0.3, 0.54, 0.17];    // young green crop
        const crop = mix(cropA, cropB, strip);
        const soil = [0.44, 0.32, 0.18];
        c = mix(c, mix(soil, crop, 0.82), farm * 0.94);
      }
    }
    // mountain mud switchback roads
    if (h > 52 && h < 208) {
      const mr = this.mountainRoadFactor(x, z, h);
      if (mr > 0.03) c = mix(c, P.dirt, mr * 0.92);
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


// Tiling ripple texture for river / pond water. Cheap, canvas-only, animated
// by scrolling the UV offset in setSeason().
function makeRiverTexture() {
  const s = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const ctx = cv.getContext('2d');
  const rnd = (() => {
    let seed = 0x1f3d5b79;
    return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  })();
  ctx.fillStyle = '#8fb9c2';
  ctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 220; i++) {
    const y = rnd() * s;
    const x = rnd() * s;
    const w = 14 + rnd() * 70;
    ctx.strokeStyle = `rgba(${190 + rnd() * 60 | 0},${220 + rnd() * 35 | 0},${230 + rnd() * 25 | 0},${0.16 + rnd() * 0.3})`;
    ctx.lineWidth = 0.7 + rnd() * 1.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + w * 0.5, y + (rnd() - 0.5) * 6, x + w, y + (rnd() - 0.5) * 3);
    ctx.stroke();
  }
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(70,105,118,${0.05 + rnd() * 0.12})`;
    const x = rnd() * s, y = rnd() * s, r = 6 + rnd() * 26;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.35, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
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

    // River water with flow-direction UVs for animated Gerstner-like waves along flow
    // uv = flow UV (x=along flow, y=across flow), uv1 = width/depth (x=width, y=depth)
    this.riverMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      roughness: 0.08,
      metalness: 0.02,
      envMapIntensity: 1.3,
      side: THREE.DoubleSide,
      depthWrite: true,
      onBeforeCompile: (shader) => {
        shader.uniforms.uRiverTime = { value: 0 };
        shader.uniforms.uFlowSpeed = { value: 1.0 };
        shader.uniforms.uSunDir = { value: new THREE.Vector3(0.5, 1, 0.3).normalize() };
        shader.uniforms.uSunColor = { value: new THREE.Color(1, 0.95, 0.85) };
        shader.uniforms.uDeepColor = { value: new THREE.Color(0.15, 0.35, 0.55) };
        shader.uniforms.uShallowColor = { value: new THREE.Color(0.35, 0.65, 0.85) };
        shader.uniforms.uFoamColor = { value: new THREE.Color(0.95, 0.95, 1.0) };

        // Add varyings for flow UV and world position
        shader.vertexShader = `
          varying vec2 vFlowUV;
          varying vec2 vFlowWH;
          varying vec3 vWorldPos;
        ` + shader.vertexShader;

        shader.vertexShader = shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vFlowUV = uv;
          vFlowWH = uv1;
          vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
        `
        );

        // Flow-based Gerstner waves in vertex shader
        shader.vertexShader = shader.vertexShader.replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          // Gerstner-like waves along flow direction
          float flowU = vFlowUV.x;
          float flowV = abs(vFlowUV.y);
          float width = vFlowWH.x;
          float depth = vFlowWH.y;
          float isWaterfall = step(0.5, depth);

          if (isWaterfall < 0.5 && width > 0.1) {
            // Wave parameters scaled by river size
            float waveAmp = 0.08 * depth * (1.0 + flowU * 0.1);
            float waveLen = 4.0 + width * 2.0;
            float waveSpeed = uFlowSpeed * (1.5 + flowU * 0.5);

            // Primary wave along flow
            float phase1 = (flowU / waveLen) * 6.2831853 - uRiverTime * waveSpeed;
            float wave1 = sin(phase1) * waveAmp;

            // Secondary cross wave
            float phase2 = (flowV / (waveLen * 0.6)) * 6.2831853 - uRiverTime * waveSpeed * 1.3;
            float wave2 = sin(phase2) * waveAmp * 0.4;

            // Combine waves - strongest in center, fade at edges
            float edgeFalloff = 1.0 - smoothstep(0.3, 1.0, flowV / max(width * 0.5, 0.5));
            float dispY = (wave1 + wave2) * edgeFalloff;

            // Apply displacement
            transformed.y += dispY;

            // Adjust normal for waves (use objectNormal which is the standard varying)
            float dPhase1 = cos(phase1) * waveAmp * (6.2831853 / waveLen);
            float dPhase2 = cos(phase2) * waveAmp * 0.4 * (6.2831853 / (waveLen * 0.6));
            objectNormal.x -= dPhase1 * normal.x * edgeFalloff;
            objectNormal.z -= dPhase1 * normal.z * edgeFalloff;
          }
        `
        );

        // Fragment shader for water coloring
        shader.fragmentShader = `
          varying vec2 vFlowUV;
          varying vec2 vFlowWH;
          varying vec3 vWorldPos;
          uniform float uRiverTime;
          uniform float uFlowSpeed;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          uniform vec3 uDeepColor;
          uniform vec3 uShallowColor;
          uniform vec3 uFoamColor;
        ` + shader.fragmentShader;

        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          // River water shading
          float flowU = vFlowUV.x;
          float flowV = abs(vFlowUV.y);
          float width = vFlowWH.x;
          float depth = vFlowWH.y;

          // Base color from vertex color (set by CPU based on depth/flow)
          vec3 baseColor = diffuseColor.rgb;

          // Depth-based color blend
          float depthFactor = smoothstep(0.5, 4.0, depth);
          vec3 waterColor = mix(uShallowColor, uDeepColor, depthFactor);

          // Foam from vertex color (white areas)
          float foam = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - 0.5;
          foam = clamp(foam * 2.0, 0.0, 1.0);

          // Specular highlights
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float NdotH = max(dot(normal, normalize(viewDir + uSunDir)), 0.0);
          float spec = pow(NdotH, 32.0) * (1.0 - foam) * 0.8;

          // Fresnel for edge glow
          float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 3.0) * 0.3;

          vec3 finalColor = mix(waterColor, baseColor, 0.6) + uFoamColor * foam + uSunColor * spec + vec3(fresnel);
          diffuseColor.rgb = finalColor;

          // Opacity based on depth and foam
          float opacity = mix(0.75, 0.95, depthFactor) * (1.0 - foam * 0.2);
          gl_FragColor.a *= opacity;
        `
        );
      }
    });

    // Waterfall material - vertical falling water with foam
    this.waterfallMaterial = new THREE.MeshStandardMaterial({
      vertexColors: false,
      transparent: true,
      opacity: 0.85,
      roughness: 0.1,
      metalness: 0.0,
      envMapIntensity: 1.5,
      side: THREE.DoubleSide,
      depthWrite: true,
      onBeforeCompile: (shader) => {
        shader.uniforms.uTime = { value: 0 };
        shader.uniforms.uSunDir = { value: new THREE.Vector3(0.5, 1, 0.3).normalize() };
        shader.uniforms.uSunColor = { value: new THREE.Color(1, 0.95, 0.85) };
        shader.uniforms.uFoamColor = { value: new THREE.Color(1.0, 1.0, 1.0) };
        shader.uniforms.uWaterColor = { value: new THREE.Color(0.4, 0.7, 0.95) };

        shader.vertexShader = `
          varying vec2 vUv;
          varying vec3 vWorldPos;
          varying vec3 vNormal;
        ` + shader.vertexShader;

        shader.vertexShader = shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vUv = uv;
          vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
          vNormal = normalMatrix * normal;
        `
        );

        // Add wave distortion to waterfall in vertex shader
        shader.vertexShader = shader.vertexShader.replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          // Waterfall ripple
          float ripple = sin(vUv.y * 20.0 + uTime * 8.0) * sin(vUv.x * 10.0 + uTime * 5.0) * 0.05;
          transformed.x += vNormal.x * ripple;
          transformed.z += vNormal.z * ripple;
        `
        );

        shader.fragmentShader = `
          varying vec2 vUv;
          varying vec3 vWorldPos;
          varying vec3 vNormal;
          uniform float uTime;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          uniform vec3 uFoamColor;
          uniform vec3 uWaterColor;
        ` + shader.fragmentShader;

        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          // Waterfall: white foam with water color, animated
          float foamPattern = sin(vUv.y * 30.0 + uTime * 12.0) * sin(vUv.x * 15.0 - uTime * 8.0) * 0.5 + 0.5;
          float foam = smoothstep(0.4, 0.8, foamPattern);
          foam *= smoothstep(0.1, 0.9, vUv.y); // more foam at bottom

          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float NdotH = max(dot(vNormal, normalize(viewDir + uSunDir)), 0.0);
          float spec = pow(NdotH, 16.0) * 0.6;

          vec3 color = mix(uWaterColor, uFoamColor, foam) + uSunColor * spec;
          diffuseColor.rgb = color;

          float opacity = mix(0.6, 0.95, foam);
          gl_FragColor.a *= opacity;
        `
        );
      }
    });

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
        diffuseColor.rgb *= clamp(1.0 + (detail - 0.5) * 2.9, 0.42, 1.62);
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

  update(pos, dt, time, budget = 2, timeBudgetMs = 8) {
    const t0 = performance.now();
    const cs = this.chunkSize;
    const pcx = Math.floor(pos.x / cs);
    const pcz = Math.floor(pos.z / cs);
    const R = this.radius;

    // Update river/waterfall material time uniforms
    if (this.riverMaterial && this.riverMaterial.uniforms && this.riverMaterial.uniforms.uTime) {
      this.riverMaterial.uniforms.uTime.value = time;
    }
    if (this.waterfallMaterial && this.waterfallMaterial.uniforms && this.waterfallMaterial.uniforms.uTime) {
      this.waterfallMaterial.uniforms.uTime.value = time;
    }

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
      // Never let a single frame absorb an unbounded world-build spike.
      if (performance.now() - t0 > timeBudgetMs) break;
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
    const riverMask = new Float32Array(n * n);
    const riverSurf = new Float32Array(n * n);
    const indices = [];

    let minH = Infinity, maxH = -Infinity;
    let riverCells = 0;

    // River data arrays for new network-based system
    const riverFlowX = new Float32Array(n * n);
    const riverFlowZ = new Float32Array(n * n);
    const riverFlowAccum = new Float32Array(n * n);
    const riverWidth = new Float32Array(n * n);
    const riverDepth = new Float32Array(n * n);
    const riverIsWaterfall = new Float32Array(n * n);
    const riverFallHeight = new Float32Array(n * n);
    const riverBedHeight = new Float32Array(n * n);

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

        // Get river data from new network
        const rdata = this.terrain.riverDataAt(x, z);
        if (rdata && rdata.flowAccum >= 0.3) {
          riverMask[idx] = 1.0;
          riverFlowX[idx] = rdata.flowX;
          riverFlowZ[idx] = rdata.flowZ;
          riverFlowAccum[idx] = rdata.flowAccum;
          riverWidth[idx] = rdata.width;
          riverDepth[idx] = rdata.depth;
          riverIsWaterfall[idx] = rdata.isWaterfall ? 1.0 : 0.0;
          riverFallHeight[idx] = rdata.fallHeight;
          riverBedHeight[idx] = rdata.h - rdata.depth;
          riverSurf[idx] = rdata.h - rdata.depth + 0.3;
          riverCells++;
        } else {
          riverMask[idx] = 0;
          riverSurf[idx] = h;
        }

        uvs[idx * 2] = x / 14;
        uvs[idx * 2 + 1] = z / 14;
      }
    }

    // Normals from the height grid (central differences) instead of four extra
    // heightAt() calls per vertex: the river carve made those calls 5x the
    // whole chunk cost. Interior vertices match the old result closely and
    // chunk borders still line up because both sides sample the same field.
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const idx = j * n + i;
        const iL = i > 0 ? i - 1 : i;
        const iR = i < res ? i + 1 : i;
        const jD = j > 0 ? j - 1 : j;
        const jU = j < res ? j + 1 : j;
        const dx = (heights[j * n + iR] - heights[j * n + iL]) / ((iR - iL) * step || 1);
        const dz = (heights[jU * n + i] - heights[jD * n + i]) / ((jU - jD) * step || 1);
        let nx = -dx, ny = 1, nz2 = -dz;
        const len = Math.hypot(nx, ny, nz2) || 1;
        nx /= len; ny /= len; nz2 /= len;
        normals[idx * 3] = nx;
        normals[idx * 3 + 1] = ny;
        normals[idx * 3 + 2] = nz2;

        const c = this.terrain.colorAt(ox + i * step, oz + j * step, heights[idx], ny);
        colors[idx * 3] = c[0];
        colors[idx * 3 + 1] = c[1];
        colors[idx * 3 + 2] = c[2];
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

    let riverMesh = null;
    let waterfallMesh = null;
    if (riverCells > 2) {
      // Build river mesh with flow-direction UVs for shader-based flow animation
      // uv = flow UV (x=along flow, y=across flow), uv1 = width/depth (x=width, y=depth)
      const wp = new Float32Array(n * n * 3);
      const wc = new Float32Array(n * n * 3);
      const wuv = new Float32Array(n * n * 2); // flow UV
      const wuv1 = new Float32Array(n * n * 2); // width/depth
      const wnormal = new Float32Array(n * n * 3);
      const widx = [];
      const waterfallVerts = [];
      const waterfallUvs = [];
      const waterfallIdx = [];

      // First pass: compute water surface height at each vertex
      // Water surface follows the river bed with proper depth
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const idx = j * n + i;
          if (riverMask[idx] > 0) {
            // Water surface = bed height + depth
            wp[idx * 3] = ox + i * step;
            wp[idx * 3 + 1] = riverBedHeight[idx] + riverDepth[idx] + 0.15;
            wp[idx * 3 + 2] = oz + j * step;

            // Flow UV: use world position projected along flow direction
            // u = distance along flow, v = distance across flow
            const fx = riverFlowX[idx];
            const fz = riverFlowZ[idx];
            const flowLen = Math.hypot(fx, fz);
            if (flowLen > 0.001) {
              // Project world position onto flow direction
              const u = (ox + i * step) * fx + (oz + j * step) * fz;
              const v = (ox + i * step) * -fz + (oz + j * step) * fx;
              wuv[idx * 2] = u * 0.05;      // along flow (for wave animation)
              wuv[idx * 2 + 1] = v * 0.2;   // across flow (for wave falloff)
            } else {
              wuv[idx * 2] = (ox + i * step) * 0.05;
              wuv[idx * 2 + 1] = (oz + j * step) * 0.05;
            }
            wuv1[idx * 2] = riverWidth[idx] * 0.1;  // width for shader
            wuv1[idx * 2 + 1] = riverDepth[idx] * 0.3;  // depth for shader

            // Water color based on depth and flow speed
            const depth = riverDepth[idx];
            const flowSpeed = riverFlowAccum[idx] * 0.5;
            const isFall = riverIsWaterfall[idx] > 0.5;
            const fallH = riverFallHeight[idx];

            if (isFall) {
              // Waterfall: white/foamy
              wc[idx * 3] = 0.95;
              wc[idx * 3 + 1] = 0.95;
              wc[idx * 3 + 2] = 1.0;
            } else {
              // Normal river: depth-based color with foam on fast flow
              const foam = Math.min(1.0, flowSpeed * 0.8 + depth * 0.1);
              wc[idx * 3] = 0.25 + foam * 0.4;
              wc[idx * 3 + 1] = 0.5 + foam * 0.35;
              wc[idx * 3 + 2] = 0.85 + foam * 0.15;
            }

            // Normal for water surface (mostly flat, slight ripple)
            wnormal[idx * 3] = -fx * 0.1;
            wnormal[idx * 3 + 1] = 1.0;
            wnormal[idx * 3 + 2] = -fz * 0.1;
          } else {
            wp[idx * 3] = ox + i * step;
            wp[idx * 3 + 1] = heights[idx];
            wp[idx * 3 + 2] = oz + j * step;
            wc[idx * 3] = 0;
            wc[idx * 3 + 1] = 0;
            wc[idx * 3 + 2] = 0;
            wuv[idx * 2] = 0;
            wuv[idx * 2 + 1] = 0;
            wuv1[idx * 2] = 0;
            wuv1[idx * 2 + 1] = 0;
            wnormal[idx * 3] = 0;
            wnormal[idx * 3 + 1] = 1;
            wnormal[idx * 3 + 2] = 0;
          }
        }
      }

      // Build waterfall geometry separately for vertical drops
      for (let j = 0; j < res; j++) {
        for (let i = 0; i < res; i++) {
          const a = j * n + i;
          const b = a + 1;
          const c = a + n;
          const d = c + 1;

          const avgMask = (riverMask[a] + riverMask[b] + riverMask[c] + riverMask[d]) * 0.25;
          if (avgMask < 0.3) continue;

          // Check for waterfall in this quad
          const hasFall = riverIsWaterfall[a] > 0.5 || riverIsWaterfall[b] > 0.5 ||
                          riverIsWaterfall[c] > 0.5 || riverIsWaterfall[d] > 0.5;

          if (hasFall) {
            // Create vertical waterfall strips
            const fx = riverFlowX[a];
            const fz = riverFlowZ[a];
            const fallH = Math.max(riverFallHeight[a], riverFallHeight[b], riverFallHeight[c], riverFallHeight[d]);
            const bedH = Math.min(riverBedHeight[a], riverBedHeight[b], riverBedHeight[c], riverBedHeight[d]);
            const w = (riverWidth[a] + riverWidth[b] + riverWidth[c] + riverWidth[d]) * 0.25;

            // Add two vertical strips (upstream and downstream edges)
            for (let side = 0; side < 2; side++) {
              const baseIdx = waterfallVerts.length / 3;
              const offset = side === 0 ? -w * 0.5 : w * 0.5;
              const px = ox + (i + 0.5) * step;
              const pz = oz + (j + 0.5) * step;
              const perpX = -fz * offset;
              const perpZ = fx * offset;

              // Top of waterfall
              waterfallVerts.push(px + perpX, bedH + fallH + 0.2, pz + perpZ);
              waterfallUvs.push(0, 0);
              // Bottom of waterfall
              waterfallVerts.push(px + perpX, bedH + 0.2, pz + perpZ);
              waterfallUvs.push(0, 1);
              // Top (other edge)
              waterfallVerts.push(px - perpX, bedH + fallH + 0.2, pz - perpZ);
              waterfallUvs.push(1, 0);
              // Bottom (other edge)
              waterfallVerts.push(px - perpX, bedH + 0.2, pz - perpZ);
              waterfallUvs.push(1, 1);

              waterfallIdx.push(baseIdx, baseIdx + 2, baseIdx + 1);
              waterfallIdx.push(baseIdx + 1, baseIdx + 2, baseIdx + 3);
            }
          }

          // Regular river triangles
          widx.push(a, c, b, b, c, d);
        }
      }

      if (widx.length) {
        const wg = new THREE.BufferGeometry();
        wg.setAttribute('position', new THREE.BufferAttribute(wp, 3));
        wg.setAttribute('color', new THREE.BufferAttribute(wc, 3));
        wg.setAttribute('uv', new THREE.BufferAttribute(wuv, 2));
        wg.setAttribute('uv1', new THREE.BufferAttribute(wuv1, 2));
        wg.setAttribute('normal', new THREE.BufferAttribute(wnormal, 3));
        wg.setIndex(widx);
        wg.computeBoundingSphere();
        riverMesh = new THREE.Mesh(wg, this.riverMaterial);
        riverMesh.receiveShadow = true;
        riverMesh.castShadow = false;
        riverMesh.renderOrder = 2;
        riverMesh.matrixAutoUpdate = false;
        riverMesh.updateMatrix();
        this.group.add(riverMesh);
      }

      if (waterfallVerts.length > 0) {
        const wfg = new THREE.BufferGeometry();
        wfg.setAttribute('position', new THREE.Float32BufferAttribute(waterfallVerts, 3));
        wfg.setAttribute('uv', new THREE.Float32BufferAttribute(waterfallUvs, 2));
        wfg.setIndex(waterfallIdx);
        wfg.computeVertexNormals();
        wfg.computeBoundingSphere();
        waterfallMesh = new THREE.Mesh(wfg, this.waterfallMaterial);
        waterfallMesh.receiveShadow = true;
        waterfallMesh.castShadow = false;
        waterfallMesh.renderOrder = 3;
        waterfallMesh.matrixAutoUpdate = false;
        waterfallMesh.updateMatrix();
        this.group.add(waterfallMesh);
      }
    }

    const chunk = { cx, cz, mesh, riverMesh, waterfallMesh, riverMask, riverSurf, minH, maxH, heights, res, step, ox, oz };
    this.chunks.set(key, chunk);
    for (const fn of this.listeners.add) fn(chunk);
  }

  remove(key, chunk) {
    this.group.remove(chunk.mesh);
    chunk.mesh.geometry.dispose();
    if (chunk.riverMesh) {
      this.group.remove(chunk.riverMesh);
      chunk.riverMesh.geometry.dispose();
    }
    if (chunk.waterfallMesh) {
      this.group.remove(chunk.waterfallMesh);
      chunk.waterfallMesh.geometry.dispose();
    }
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

  // Bilinear river mask from a chunk (lets scatter keep trunks/grass out of
  // the water without re-running the hydro noise per prop).
  sampleRiver(chunk, x, z) {
    const fx = clamp((x - chunk.ox) / chunk.step, 0, chunk.res - 0.0001);
    const fz = clamp((z - chunk.oz) / chunk.step, 0, chunk.res - 0.0001);
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = fx - ix, tz = fz - iz;
    const n = chunk.res + 1;
    const m00 = chunk.riverMask[iz * n + ix];
    const m10 = chunk.riverMask[iz * n + ix + 1];
    const m01 = chunk.riverMask[(iz + 1) * n + ix];
    const m11 = chunk.riverMask[(iz + 1) * n + ix + 1];
    if (tx + tz <= 1) return m00 + (m10 - m00) * tx + (m01 - m00) * tz;
    return m11 + (m01 - m11) * (1 - tx) + (m10 - m11) * (1 - tz);
  }

  setSeason(terrain, weather = null, time = 0) {
    if (this.riverTex) {
      this.riverTex.offset.set(time * 0.012, time * 0.0045);
    }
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
