import * as THREE from 'three';
import { smoothstep } from '../core/noise.js';

// Six directional Gerstner waves. Shared between GPU (visuals) and CPU (buoyancy).
export const WAVES = [
  { dir: [0.94, 0.34], amp: 1.45, len: 96, chop: 0.62, speed: 1.0 },
  { dir: [0.72, -0.69], amp: 0.95, len: 63, chop: 0.55, speed: 1.05 },
  { dir: [-0.38, 0.92], amp: 0.62, len: 41, chop: 0.5, speed: 1.12 },
  { dir: [0.27, -0.96], amp: 0.38, len: 27, chop: 0.45, speed: 1.2 },
  { dir: [-0.88, -0.48], amp: 0.24, len: 17, chop: 0.35, speed: 1.3 },
  { dir: [0.55, 0.84], amp: 0.14, len: 11, chop: 0.3, speed: 1.4 },
];

const TWO_PI = Math.PI * 2;
const G = 9.81;

const vertexShader = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uAmp;
uniform float uChoppy;
uniform float uSurge;
uniform vec4 uWaveA[6];   // dirx, dirz, amp, wavelength
uniform vec4 uTsunami;    // cx, cz, dx, dz
uniform float uTsunamiAmp;
uniform sampler2D uShore;
uniform vec2 uShoreOrigin;
uniform float uShoreSize;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vCrest;
varying float vAmpSum;
varying float vTsunami;

void main() {
  vec3 baseWorld = (modelMatrix * vec4(position, 1.0)).xyz;

  // shallow-water attenuation: calmer lapping waves near the beach, full
  // swell in open water. Also stops troughs exposing the sea floor.
  vec2 suv = (baseWorld.xz - uShoreOrigin) / uShoreSize + 0.5;
  float shoreH = -80.0;
  if (suv.x > 0.0 && suv.x < 1.0 && suv.y > 0.0 && suv.y < 1.0) {
    shoreH = texture2D(uShore, suv).r;
  }
  float depthC = max(0.0, -shoreH);
  float shoal = 0.18 + 0.82 * smoothstep(0.6, 12.0, depthC);

  vec3 disp = vec3(0.0);
  vec3 nrm = vec3(0.0, 1.0, 0.0);
  float ampSum = 0.0;

  for (int i = 0; i < 6; i++) {
    vec2 d = normalize(uWaveA[i].xy);
    float amp = uWaveA[i].z * uAmp * shoal;
    float k = 6.28318530718 / uWaveA[i].w;
    float w = sqrt(9.81 * k) * (0.55 + 0.45 * uChoppy);
    float phase = k * dot(d, baseWorld.xz) - w * uTime;
    float s = sin(phase);
    float c = cos(phase);
    float q = uChoppy * 0.85 / (k * amp * 6.0 + 0.0001);
    q = min(q, 1.1);

    disp.x += q * amp * d.x * c;
    disp.z += q * amp * d.y * c;
    disp.y += amp * s;

    nrm.x -= d.x * amp * k * c;
    nrm.z -= d.y * amp * k * c;
    ampSum += amp;
  }

  vNormal = normalize(nrm);
  vCrest = disp.y / max(ampSum, 0.001);
  vAmpSum = ampSum;
  vWorld = baseWorld + disp;
  vWorld.y += uSurge;

  // Travelling tsunami swell integrated into the sea surface
  float tWave = 0.0;
  if (uTsunamiAmp > 0.01) {
    vec2 rel = baseWorld.xz - uTsunami.xy;
    float along = dot(rel, uTsunami.zw);
    float across = length(rel - uTsunami.zw * along);
    float envAlong = exp(-(along * along) / (48.0 * 48.0));
    float envAcross = 1.0 - smoothstep(180.0, 520.0, across);
    // Tsunami inland reach scales with wave height: larger waves climb farther and can swallow mountains
    float maxReach = max(14.0, uTsunamiAmp * 1.65);
    float waterMask = smoothstep(maxReach, -1.0, shoreH);
    float crestShape = envAlong * envAcross * max(shoal, 0.45) * waterMask;
    tWave = uTsunamiAmp * crestShape;
    // Forward curl on the upper face so it forms an overhanging barrel wave
    float curlPush = uTsunamiAmp * 0.55 * smoothstep(0.35, 1.0, crestShape) * step(-20.0, along);
    vWorld.xz += uTsunami.zw * curlPush;
    vWorld.y += tWave;
  }
  vTsunami = tWave;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

const fragmentShader = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uFogDensity;
uniform vec3 uFogColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uCameraPos;
uniform vec3 uMoonDir;
uniform float uRain;
uniform float uChoppy;
uniform float uFlash;
uniform float uNight;
uniform float uStorm;
uniform float uSurge;
uniform sampler2D uShore;
uniform vec2 uShoreOrigin;
uniform float uShoreSize;

varying vec3 vWorld;
varying vec3 vNormal;
varying float vCrest;
varying float vAmpSum;
varying float vTsunami;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// smooth value noise so foam reads as soft organic patches, not squares
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  vec2 p = vWorld.xz;
  vec3 V = normalize(uCameraPos - vWorld);
  vec3 N = normalize(vNormal);

  // fine ripples (cheap procedural normals)
  float t = uTime;
  float wave1 = sin(p.x * 0.62 + t * 2.2) * 0.5 + sin(p.y * 0.71 - t * 1.8) * 0.5;
  float wave2 = sin(p.x * 1.7 - t * 3.1 + p.y * 0.6) * 0.5 + sin(p.y * 2.3 + t * 2.7) * 0.5;
  float wave3 = sin((p.x + p.y) * 3.9 - t * 5.0) * 0.5;
  float wave4 = sin(p.x * 7.3 + p.y * 4.1 - t * 7.4) * 0.5 + sin(p.y * 9.1 - p.x * 3.7 + t * 8.6) * 0.5;
  float rippleAmp = 0.045 + uRain * 0.05;
  N.x += (wave1 * 0.42 + wave2 * 0.3 + wave3 * 0.2 + wave4 * 0.12) * rippleAmp;
  N.z += (wave2 * 0.42 - wave1 * 0.26 + wave3 * 0.22 + wave4 * 0.1) * rippleAmp;
  N = normalize(N);

  // shore height -> water depth / shallow gradient
  vec2 suv = (vWorld.xz - uShoreOrigin) / uShoreSize + 0.5;
  float shoreH = -80.0;
  if (suv.x > 0.0 && suv.x < 1.0 && suv.y > 0.0 && suv.y < 1.0) {
    shoreH = texture2D(uShore, suv).r;
  }
  float depth = max(0.0, -shoreH);
  float shallowT = 1.0 - smoothstep(0.0, 26.0, depth);

  // reflected sky
  vec3 R = reflect(-V, N);
  float up = clamp(R.y, 0.0, 1.0);
  vec3 skyRefl = mix(uSkyHorizon, uSkyTop, pow(up, 0.55));
  float fres = 0.022 + 0.68 * pow(1.0 - max(dot(N, V), 0.0), 5.0);

  vec3 body = mix(uDeep, uShallow, shallowT);
  // storm turns the whole body toward cold slate, shallows included
  body = mix(body, vec3(0.030, 0.062, 0.072), uStorm * 0.78);
  // light scattering through crests
  float sss = pow(max(dot(N, uSunDir), 0.0), 1.5) * smoothstep(-0.2, 0.9, vCrest);
  body += uSunColor * sss * vec3(0.06, 0.16, 0.13) * (0.4 + uChoppy);

  vec3 col = mix(body, skyRefl, clamp(fres, 0.0, 0.78));

  // caustic shimmer and turquoise glow in the shallows
  float caA = vnoise(p * 1.8 + vec2(t * 0.55, -t * 0.42));
  float caB = vnoise(p * 3.4 - vec2(t * 0.38, t * 0.61));
  float caustic = pow(max(caA * caB, 0.0), 2.2);
  float shallowBand = smoothstep(0.3, 2.6, depth) * (1.0 - smoothstep(14.0, 28.0, depth));
  float sunUp0 = smoothstep(-0.06, 0.2, uSunDir.y);
  col += uSunColor * caustic * shallowBand * 0.24 * sunUp0;
  col += uShallow * shallowBand * 0.04;

  // sun specular (two lobes)
  vec3 H = normalize(V + uSunDir);
  float ndh = max(dot(N, H), 0.0);
  float spec = pow(ndh, 1400.0) * 18.0 + pow(ndh, 120.0) * 0.22;
  float sunUp = smoothstep(-0.08, 0.2, uSunDir.y);
  col += uSunColor * spec * sunUp * (1.0 - uStorm * 0.8);
  // glitter points riding the wave normals
  float glint = pow(vnoise(p * 24.0 + vec2(t * 2.1, -t * 1.7)), 3.0) * pow(ndh, 22.0);
  col += uSunColor * glint * 0.35 * sunUp * (1.0 - uStorm * 0.85);
  col += uFlash * vec3(0.32, 0.38, 0.45);

  // crest whitecaps
  float capNoise = vnoise(p * 0.34 + vec2(t * 0.07, -t * 0.05)) * 0.6
                 + vnoise(p * 0.12 + vec2(-t * 0.04, t * 0.03)) * 0.4;
  float crestFoam = smoothstep(0.78, 1.0, vCrest) * smoothstep(0.5, 2.0, vAmpSum) * 0.42 * capNoise;
  crestFoam *= smoothstep(0.55, 0.94, capNoise);

  // shoreline foam: lace at the waterline plus breakers rolling up the shelf
  float foamNoise = vnoise(p * 1.5 + vec2(t * 0.25, -t * 0.18));
  float foamNoise2 = vnoise(p * 4.2 + vec2(-t * 0.55, t * 0.42));
  float grain = foamNoise * 0.62 + foamNoise2 * 0.38;

  float swashLine = smoothstep(0.3, 1.0, sin(uTime * 1.15 + p.x * 0.05 + p.y * 0.04));
  float edgeFoam = smoothstep(-1.7, -0.02, shoreH) * (1.0 - smoothstep(0.15, 1.15, shoreH));
  edgeFoam *= 0.45 + 0.55 * grain;
  edgeFoam *= 0.5 + 0.5 * swashLine;

  float bandPhase = uTime * 2.2 - depth * 6.4 + (grain - 0.5) * 3.6;
  float breaker = smoothstep(0.62, 0.97, sin(bandPhase));
  breaker *= smoothstep(0.3, 2.4, depth) * (1.0 - smoothstep(6.5, 13.0, depth));
  breaker *= 0.3 + 0.7 * grain;
  breaker *= 0.34;

  float shoreFoam = clamp(max(edgeFoam * 0.42, breaker * 0.55), 0.0, 1.0);
  float foam = clamp(crestFoam * 0.75 + shoreFoam, 0.0, 1.0);
  // tsunami surge: the whole sea rises and churns, so add broad foam streaks
  float surgeFoam = smoothstep(0.15, 2.4, uSurge) * (0.25 + 0.75 * grain) * 0.55;
  foam = clamp(foam + surgeFoam, 0.0, 1.0);
  float foamSpeckle = vnoise(p * 1.2 + vec2(t * 0.3, -t * 0.25));
  foam *= 0.65 + 0.35 * foamSpeckle;
  col = mix(col, vec3(0.88, 0.94, 0.97), foam * 0.52 * (1.0 - uStorm * 0.3));

  // rain sparkle / surface agitation
  col += uRain * 0.02 * (vnoise(p * 8.0 + vec2(t * 2.0, -t * 1.6)) - 0.5);

  // storm: darken and desaturate the water body
  col = mix(col, col * vec3(0.34, 0.43, 0.48) + vec3(0.01, 0.016, 0.02), uStorm * 0.72);

  // night: deep blue water with a broad moon path + bioluminescent plankton
  col = mix(col, col * vec3(0.16, 0.23, 0.4) + vec3(0.004, 0.01, 0.024), uNight * 0.92);
  vec3 Hm = normalize(V + uMoonDir);
  float moonSpec = pow(max(dot(N, Hm), 0.0), 90.0) * 0.5 * uNight;
  col += vec3(0.55, 0.68, 1.0) * moonSpec;
  float bioGlow = uNight * (foam * 0.7 + smoothstep(0.55, 1.0, vCrest) * 0.35 + smoothstep(1.0, 10.0, vTsunami) * 0.5);
  float bioPatch = vnoise(p * 0.45 + vec2(t * 0.15, -t * 0.12));
  col += vec3(0.10, 0.85, 0.95) * bioGlow * smoothstep(0.35, 0.85, bioPatch) * 0.85;

  // distance fog
  float dist = length(uCameraPos - vWorld);
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class Ocean {
  constructor(scene, terrain, renderer) {
    this.scene = scene;
    this.terrain = terrain;
    this.time = 0;

    this.amp = 1.0;
    this.choppy = 1.0;
    this.rain = 0;
    this.storm = 0;
    this.flash = 0;
    this.surge = 0;
    this.tsunamiVec = new THREE.Vector4(0, 0, 1, 0);
    this.tsunamiAmp = 0;

    const size = 2800;
    const seg = 320;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);

    const waveA = WAVES.map((w) => {
      const l = Math.hypot(w.dir[0], w.dir[1]) || 1;
      return new THREE.Vector4(w.dir[0] / l, w.dir[1] / l, w.amp, w.len);
    });

    // Shore / depth texture
    this.S = 128;
    this.shoreSize = 1700;
    this.shoreOrigin = new THREE.Vector2(0, 0);
    this.shoreData = new Float32Array(this.S * this.S).fill(-50);
    this.shoreTex = new THREE.DataTexture(this.shoreData, this.S, this.S, THREE.RedFormat, THREE.FloatType);
    this.shoreTex.minFilter = THREE.LinearFilter;
    this.shoreTex.magFilter = THREE.LinearFilter;
    this.shoreTex.wrapS = this.shoreTex.wrapT = THREE.ClampToEdgeWrapping;
    this.shoreTex.needsUpdate = true;
    this._shoreRow = 0;
    this._shoreCentered = false;

    this.uniforms = {
      uTime: { value: 0 },
      uAmp: { value: 1 },
      uChoppy: { value: 1 },
      uSurge: { value: 0 },
      uWaveA: { value: waveA },
      uTsunami: { value: this.tsunamiVec },
      uTsunamiAmp: { value: 0 },
      uFogDensity: { value: 0.0012 },
      uFogColor: { value: new THREE.Color('#9dc4d8') },
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.2) },
      uSunColor: { value: new THREE.Color('#fff3d6') },
      uSkyTop: { value: new THREE.Color('#3f79b8') },
      uSkyHorizon: { value: new THREE.Color('#cfe4f2') },
      uDeep: { value: new THREE.Color('#04283c') },
      uShallow: { value: new THREE.Color('#1f9aa6') },
      uCameraPos: { value: new THREE.Vector3() },
      uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
      uRain: { value: 0 },
      uFlash: { value: 0 },
      uNight: { value: 0 },
      uStorm: { value: 0 },
      uShore: { value: this.shoreTex },
      uShoreOrigin: { value: this.shoreOrigin },
      uShoreSize: { value: this.shoreSize },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
      side: THREE.DoubleSide,
      transparent: false,
    });

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
  }

  setEnvironment({ sunDir, sunColor, skyTop, skyHorizon, fogColor, fogDensity, night, moonDir }) {
    const u = this.uniforms;
    if (sunDir) u.uSunDir.value.copy(sunDir);
    if (sunColor) u.uSunColor.value.copy(sunColor);
    if (skyTop) u.uSkyTop.value.copy(skyTop);
    if (skyHorizon) u.uSkyHorizon.value.copy(skyHorizon);
    if (fogColor) u.uFogColor.value.copy(fogColor);
    if (fogDensity !== undefined) u.uFogDensity.value = fogDensity;
    if (night !== undefined) u.uNight.value = night;
    if (moonDir) u.uMoonDir.value.copy(moonDir);
  }

  setState(amp, choppy, rain, storm = 0) {
    this.amp = amp;
    this.choppy = choppy;
    this.rain = rain;
    this.storm = storm;
  }

  // CPU version — used for buoyancy. Returns height and wave normal.
  sample(x, z, out = { height: 0, nx: 0, ny: 1, nz: 0 }) {
    const t = this.time;
    let h = 0, dhx = 0, dhz = 0;
    const A = this.amp;
    // match the GPU's shallow-water attenuation
    const floor = this.terrain.heightFast(x, z);
    const shoal = 0.18 + 0.82 * smoothstep(0.6, 12.0, Math.max(0, -floor));
    for (let i = 0; i < WAVES.length; i++) {
      const w = WAVES[i];
      const dl = Math.hypot(w.dir[0], w.dir[1]);
      const dx = w.dir[0] / dl, dz = w.dir[1] / dl;
      const amp = w.amp * A * shoal;
      const k = TWO_PI / w.len;
      const omega = Math.sqrt(G * k) * (0.55 + 0.45 * this.choppy);
      const phase = k * (dx * x + dz * z) - omega * t;
      const s = Math.sin(phase);
      const c = Math.cos(phase);
      h += amp * s;
      dhx += dx * amp * k * c;
      dhz += dz * amp * k * c;
    }
    let tH = 0;
    if (this.tsunamiAmp > 0.01) {
      const rx = x - this.tsunamiVec.x;
      const rz = z - this.tsunamiVec.y;
      const along = rx * this.tsunamiVec.z + rz * this.tsunamiVec.w;
      const across = Math.hypot(rx - this.tsunamiVec.z * along, rz - this.tsunamiVec.w * along);
      const envAlong = Math.exp(-(along * along) / (48 * 48));
      const envAcross = 1 - smoothstep(180, 520, across);
      const maxReach = Math.max(14.0, this.tsunamiAmp * 1.65);
      const waterMask = smoothstep(maxReach, -1.0, floor);
      tH = this.tsunamiAmp * envAlong * envAcross * Math.max(shoal, 0.45) * waterMask;
      const dAlong = -2 * along / (48 * 48) * tH;
      dhx += this.tsunamiVec.z * dAlong;
      dhz += this.tsunamiVec.w * dAlong;
    }
    out.height = h + this.surge + tH;
    out.nx = -dhx; out.ny = 1; out.nz = -dhz;
    const l = Math.hypot(out.nx, out.ny, out.nz) || 1;
    out.nx /= l; out.ny /= l; out.nz /= l;
    return out;
  }

  setTsunami(cx, cz, dx, dz, amp) {
    this.tsunamiVec.set(cx, cz, dx, dz);
    this.tsunamiAmp = amp;
    this.uniforms.uTsunamiAmp.value = amp;
  }

  update(dt, cameraPos) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    this.uniforms.uAmp.value = this.amp;
    this.uniforms.uChoppy.value = this.choppy;
    this.uniforms.uRain.value = this.rain;
    this.uniforms.uStorm.value = this.storm;
    this.uniforms.uSurge.value = this.surge;
    this.uniforms.uCameraPos.value.copy(cameraPos);
    this.uniforms.uFlash.value = this.flash;

    // follow the player, snapped to avoid vertex swimming
    this.mesh.position.x = Math.round(cameraPos.x / 7) * 7;
    this.mesh.position.z = Math.round(cameraPos.z / 7) * 7;

    this.updateShore(cameraPos.x, cameraPos.z, 8);
  }

  updateShore(px, pz, rowsPerFrame) {
    const S = this.S, size = this.shoreSize;
    const half = size / 2;
    const cx = Math.round(px / (size * 0.25)) * (size * 0.25);
    const cz = Math.round(pz / (size * 0.25)) * (size * 0.25);

    if (!this._shoreCentered || Math.abs(cx - this.shoreOrigin.x) > size * 0.22 || Math.abs(cz - this.shoreOrigin.y) > size * 0.22) {
      this.shoreOrigin.set(cx, cz);
      this.uniforms.uShoreOrigin.value.copy(this.shoreOrigin);
      // rewrite every row over the next frames, but fill with far sea now
      this.shoreData.fill(-50);
      this._shoreRow = 0;
      this._shoreCentered = true;
      rowsPerFrame = S; // one-time full rebuild
    }

    const data = this.shoreData;
    for (let r = 0; r < rowsPerFrame; r++) {
      const j = this._shoreRow;
      const wz = this.shoreOrigin.y + (j / (S - 1) - 0.5) * size;
      for (let i = 0; i < S; i++) {
        const wx = this.shoreOrigin.x + (i / (S - 1) - 0.5) * size;
        data[j * S + i] = this.terrain.heightFast(wx, wz);
      }
      this._shoreRow = (j + 1) % S;
    }
    this.shoreTex.needsUpdate = true;
  }
}
