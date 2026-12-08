import * as THREE from 'three';
import { clamp, lerp, mulberry32 } from '../core/noise.js';

export const WEATHER_STATES = {
  clear: {
    name: 'Clear skies', icon: '☀', cloudCover: 0.2, rain: 0, storm: 0, fog: 0,
    waveAmp: 0.72, choppy: 0.72, wind: 0.35, duration: [80, 150], weight: 5,
    alert: null,
  },
  breezy: {
    name: 'Fresh breeze', icon: '🌤', cloudCover: 0.42, rain: 0, storm: 0.05, fog: 0,
    waveAmp: 1.0, choppy: 1.0, wind: 0.7, duration: [70, 130], weight: 4,
    alert: null,
  },
  overcast: {
    name: 'Overcast', icon: '☁', cloudCover: 0.82, rain: 0, storm: 0.12, fog: 0.05,
    waveAmp: 1.15, choppy: 1.05, wind: 0.55, duration: [60, 110], weight: 3,
    alert: null,
  },
  rain: {
    name: 'Rain', icon: '🌧', cloudCover: 0.9, rain: 0.75, storm: 0.25, fog: 0.12,
    waveAmp: 1.3, choppy: 1.15, wind: 0.8, duration: [55, 100], weight: 3,
    alert: null,
  },
  storm: {
    name: 'Storm', icon: '⛈', cloudCover: 1.0, rain: 1.0, storm: 1.0, fog: 0.2,
    waveAmp: 2.15, choppy: 1.45, wind: 1.0, duration: [55, 95], weight: 2,
    alert: 'STORM FRONT — high seas. Brace for waves.',
  },
  fog: {
    name: 'Sea fog', icon: '🌫', cloudCover: 0.55, rain: 0.05, storm: 0.1, fog: 1.0,
    waveAmp: 0.55, choppy: 0.6, wind: 0.15, duration: [45, 80], weight: 2,
    alert: 'DENSE FOG — visibility low.',
  },
  blizzard: {
    name: 'Blizzard', icon: '🌨', cloudCover: 1.0, rain: 0, snow: 1.0, storm: 0.24, fog: 0.7,
    waveAmp: 1.75, choppy: 1.3, wind: 1.0, duration: [50, 90], weight: 2,
    alert: 'BLIZZARD — whiteout. Stay near the coast.',
  },
};

const keys = Object.keys(WEATHER_STATES);

const NUMERIC = ['cloudCover', 'rain', 'snow', 'storm', 'fog', 'waveAmp', 'choppy', 'wind'];

const rainVert = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
uniform vec3 uCam;
attribute float aSeed;
attribute float aTip;
varying float vAlpha;
void main() {
  vec3 p = position;
  float speed = 26.0 + aSeed * 22.0;
  p.y = mod(p.y - uTime * speed, 105.0);
  // wind slant
  p.x += p.y * 0.22;
  p.z += p.y * 0.08;
  p.x += aTip * 0.9;
  p.y += aTip * 2.4;
  vec3 world = p + uCam;
  vec4 mv = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = length(p.xz);
  vAlpha = uIntensity * smoothstep(110.0, 30.0, dist) * (0.4 + aSeed * 0.6);
}
`;
const rainFrag = /* glsl */ `
precision highp float;
uniform vec3 uColor;
varying float vAlpha;
void main() {
  gl_FragColor = vec4(uColor, vAlpha * 0.55);
}
`;

class Rain {
  constructor(scene) {
    const count = 5200;
    const pos = new Float32Array(count * 2 * 3);
    const seed = new Float32Array(count * 2);
    const tip = new Float32Array(count * 2);
    const rng = mulberry32(4242);
    for (let i = 0; i < count; i++) {
      const x = (rng() - 0.5) * 190;
      const y = rng() * 105;
      const z = (rng() - 0.5) * 190;
      const s = rng();
      for (let k = 0; k < 2; k++) {
        const idx = i * 2 + k;
        pos[idx * 3] = x; pos[idx * 3 + 1] = y; pos[idx * 3 + 2] = z;
        seed[idx] = s;
        tip[idx] = k;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aTip', new THREE.BufferAttribute(tip, 1));
    this.uniforms = {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uColor: { value: new THREE.Color('#cfe4ef') },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: rainVert,
      fragmentShader: rainFrag,
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new THREE.LineSegments(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }
  update(dt, camPos, intensity) {
    this.uniforms.uTime.value += dt;
    this.uniforms.uCam.value.copy(camPos);
    this.mesh.position.set(0, 0, 0);
    this.uniforms.uIntensity.value = intensity;
    this.mesh.visible = intensity > 0.02;
  }
}

// ---------------------------------------------------------------------------
// Snow — drifting flakes for blizzards and winter weather
// ---------------------------------------------------------------------------

const snowVert = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
uniform vec3 uCam;
attribute float aSeed;
varying float vA;
void main() {
  vec3 p = position;
  float fall = 3.5 + aSeed * 5.0;
  p.y = mod(p.y - uTime * fall, 120.0);
  p.x += sin(uTime * 0.8 + aSeed * 41.0) * 5.0 + uTime * 2.4;
  p.z += cos(uTime * 0.6 + aSeed * 23.0) * 4.0 + uTime * 0.8;
  p.x = mod(p.x + 100.0, 200.0) - 100.0;
  p.z = mod(p.z + 100.0, 200.0) - 100.0;
  vec3 world = p + uCam;
  vec4 mv = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp((1.1 + aSeed * 2.6) * (115.0 / max(1.0, -mv.z)), 1.0, 8.0) * clamp(uIntensity, 0.0, 1.0);
  vA = smoothstep(130.0, 30.0, length(p.xz)) * clamp(uIntensity, 0.0, 1.0);
}
`;

const snowFrag = /* glsl */ `
precision highp float;
uniform vec3 uColor;
varying float vA;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(uColor, vA * (1.0 - d * 1.8) * 0.95);
}
`;

class Snow {
  constructor(scene) {
    const count = 7000;
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    const rng = mulberry32(77123);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rng() - 0.5) * 200;
      pos[i * 3 + 1] = rng() * 120;
      pos[i * 3 + 2] = (rng() - 0.5) * 200;
      seed[i] = rng();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.uniforms = {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uColor: { value: new THREE.Color('#f2f8fc') },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: snowVert,
      fragmentShader: snowFrag,
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new THREE.Points(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  update(dt, camPos, intensity) {
    this.uniforms.uTime.value += dt;
    this.uniforms.uCam.value.copy(camPos);
    this.uniforms.uIntensity.value = intensity;
    this.mesh.visible = intensity > 0.02;
  }
}

// ---------------------------------------------------------------------------
// Tornado — a wandering funnel that drags the player in
// ---------------------------------------------------------------------------

const funnelVert = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying float vY;
varying float vSwirl;
void main() {
  vUv = uv;
  vY = uv.y;
  vec3 p = position;
  float h = uv.y;

  // helical twist so the skin reads as spinning around the axis
  float twist = h * 3.2 + uTime * 1.5;
  float cs = cos(twist), sn = sin(twist);
  float sx = p.x * cs - p.z * sn;
  float sz = p.x * sn + p.z * cs;

  // lean and wobble grow with height, like a real funnel bending into the cloud
  float bend = h * h;
  sx += sin(uTime * 0.68 + h * 3.6) * (1.2 + bend * 30.0);
  sz += cos(uTime * 0.61 + h * 3.1) * (1.2 + bend * 24.0);

  // breathing radius
  float puff = 1.0 + 0.055 * sin(uTime * 2.0 + h * 9.0);
  sx *= puff; sz *= puff;

  vSwirl = sin(uv.x * 16.0 + uTime * 5.0 - h * 22.0);
  vec4 mv = modelViewMatrix * vec4(sx, p.y, sz, 1.0);
  gl_Position = projectionMatrix * mv;
}
`;

const funnelFrag = /* glsl */ `
precision highp float;
uniform vec3 uDark;
uniform vec3 uLight;
uniform float uOpacity;
uniform float uTime;
varying vec2 vUv;
varying float vY;
varying float vSwirl;
void main() {
  // two counter-rotating streak layers make a wispy, spinning skin
  float flow = sin(vUv.x * 30.0 + uTime * 8.2 - vY * 34.0) * 0.5 + 0.5;
  float flow2 = sin(vUv.x * 11.0 - uTime * 5.4 + vY * 9.0) * 0.5 + 0.5;
  float flow3 = sin(vUv.x * 47.0 + uTime * 13.0 - vY * 58.0) * 0.5 + 0.5;
  float streak = flow * 0.48 + flow2 * 0.3 + flow3 * 0.22;
  streak = pow(streak, 1.35);
  float hot = smoothstep(0.3, 0.97, streak * 0.7 + vY * 0.44);
  vec3 col = mix(uDark, uLight, hot);
  // side shading gives the funnel volume instead of a flat cut-out
  col *= 0.66 + 0.34 * sin(vUv.x * 6.283 + 1.4);

  // fade out into the storm cloud at the top and hide the hard base rim
  float topFade = smoothstep(1.0, 0.55, vY);
  float bottomFade = smoothstep(0.0, 0.06, vY);
  float alpha = (0.09 + streak * 0.27 + vSwirl * 0.03) * uOpacity;
  alpha *= topFade * bottomFade * (0.55 + 0.45 * smoothstep(0.0, 0.34, vY));
  // denser dust near the ground
  alpha *= 1.0 + (1.0 - smoothstep(0.0, 0.14, vY)) * 0.45;
  gl_FragColor = vec4(col, alpha);
}
`;

class Tornado {
  constructor(scene) {
    this.scene = scene;
    const geo = new THREE.CylinderGeometry(34, 2.8, 215, 56, 40, true);
    this.uniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uDark: { value: new THREE.Color('#3a424b') },
      uLight: { value: new THREE.Color('#98a3ad') },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: funnelVert,
      fragmentShader: funnelFrag,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.funnel = new THREE.Mesh(geo, mat);
    this.funnel.visible = false;
    this.funnel.frustumCulled = false;
    scene.add(this.funnel);

    // dust/debris ring at the base
    const count = 900;
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    const rng = mulberry32(3636);
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = 3 + rng() * 36;
      const y = rng() * 30;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = Math.sin(a) * r;
      seed[i] = rng();
    }
    const dp = new THREE.BufferGeometry();
    dp.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    dp.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.debrisUniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color('#9db0b8') },
    };
    const dmat = new THREE.ShaderMaterial({
      uniforms: this.debrisUniforms,
      vertexShader: /* glsl */ `
        uniform float uTime;
        attribute float aSeed;
        varying float vA;
        void main() {
          vec3 p = position;
          float a = uTime * (1.2 + aSeed) + aSeed * 6.28;
          float r = length(p.xz);
          p.x = cos(a) * r;
          p.z = sin(a) * r;
          p.y = mod(p.y + uTime * (4.0 + aSeed * 8.0), 26.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (4.0 + aSeed * 7.0) * (210.0 / max(1.0, -mv.z));
          vA = smoothstep(140.0, 24.0, -mv.z);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          if (d > 0.5) discard;
          float soft = 1.0 - smoothstep(0.12, 0.5, d);
          gl_FragColor = vec4(uColor, vA * uOpacity * soft * 0.55);
        }
      `,
      transparent: true,
      depthWrite: false,
    });
    this.debris = new THREE.Points(dp, dmat);
    this.debris.frustumCulled = false;
    this.debris.visible = false;
    scene.add(this.debris);

    this.active = false;
    this.life = 0;
    this.angle = 0;
    this.fade = 0;
    this.center = new THREE.Vector2();
    this.dir = new THREE.Vector2(1, 0);
    this.coreHeight = 165;
    this.strength = 1;
  }

  start(playerPos) {
    this.active = true;
    this.life = 0;
    this.fade = 0;
    const a = Math.random() * Math.PI * 2;
    const d = 170 + Math.random() * 160;
    this.center.set(playerPos.x + Math.cos(a) * d, playerPos.z + Math.sin(a) * d);
    this.dir.set(Math.cos(a + 0.7), Math.sin(a + 0.7));
    this.funnel.rotation.y = Math.random() * Math.PI * 2;
    this.strength = 0.7 + Math.random() * 1.15;
    this.suctionRadius = 85 + Math.random() * 85;
    this.driftSpeed = (7 + Math.random() * 14) * (0.8 + this.strength * 0.3);
    this.maxLife = 36 + Math.random() * 22;
  }

  update(dt, playerPos, terrain, ocean, onPush) {
    if (!this.active) return;
    this.life += dt;
    this.fade = Math.min(1, this.fade + dt * 0.8);
    const fadeOut = Math.min(1, Math.max(0, ((this.maxLife || 46) - this.life) / 6));
    const op = this.fade * fadeOut;

    this.uniforms.uTime.value += dt;
    this.uniforms.uOpacity.value = op;
    this.debrisUniforms.uTime.value += dt;
    this.debrisUniforms.uOpacity.value = op;

    this.angle += dt * 0.12;
    const driftSpeed = this.driftSpeed || (7.5 * this.strength);
    this.center.x += this.dir.x * driftSpeed * dt;
    this.center.y += this.dir.y * driftSpeed * dt;
    // gentle wander
    this.dir.x += Math.sin(this.life * 0.5) * dt * 0.1;
    this.dir.y += Math.cos(this.life * 0.44) * dt * 0.1;
    const dl = this.dir.length() || 1;
    this.dir.x /= dl; this.dir.y /= dl;

    if (Math.hypot(this.center.x - playerPos.x, this.center.y - playerPos.z) > 620) {
      const a = Math.atan2(playerPos.z - this.center.y, playerPos.x - this.center.x);
      this.center.set(playerPos.x - Math.cos(a) * 380, playerPos.z - Math.sin(a) * 380);
    }

    const groundH = terrain ? terrain.heightAt(this.center.x, this.center.y) : 0;
    let seaH = 0;
    if (ocean) seaH = ocean.sample(this.center.x, this.center.y).height;
    const baseY = Math.max(groundH, seaH) - 3;
    const yaw = this.life * 0.9;
    this.funnel.position.set(this.center.x, baseY, this.center.y);
    this.funnel.rotation.y = yaw;
    this.funnel.scale.set(this.strength, this.strength, this.strength);
    this.funnel.visible = true;
    this.debris.position.set(this.center.x, baseY + 1, this.center.y);
    this.debris.visible = true;

    const dx = playerPos.x - this.center.x;
    const dz = playerPos.z - this.center.y;
    const dist = Math.hypot(dx, dz);
    const rad = this.suctionRadius || 120;
    if (dist < rad) {
      const force = (1 - dist / rad) * this.strength * op;
      // Pull INWARD (-ux, -uz) toward funnel and swirl counter-clockwise (-uz, ux)
      const ux = dist > 0.001 ? dx / dist : 1;
      const uz = dist > 0.001 ? dz / dist : 0;
      if (onPush) onPush(-ux, -uz, force, -uz, ux);
    }

    if (this.life > (this.maxLife || 46)) {
      this.active = false;
      this.funnel.visible = false;
      this.debris.visible = false;
    }
  }
}

// ---------------------------------------------------------------------------
// Tsunami — a travelling wall of water
// ---------------------------------------------------------------------------

const tsunamiVert = /* glsl */ `
varying vec3 vPos;
varying float vH;
varying float vDist;
void main() {
  vPos = position;
  vH = position.y;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDist = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;
const tsunamiFrag = /* glsl */ `
precision highp float;
uniform vec3 uDeep;
uniform vec3 uLight;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uTime;
uniform float uFade;
varying vec3 vPos;
varying float vH;
varying float vDist;
void main() {
  float crest = smoothstep(1.0, 30.0, vH);
  float bands = 0.5 + 0.5 * sin(vPos.y * 0.55 - uTime * 3.2 + vPos.x * 0.045);
  float streaks = sin(vPos.x * 0.11 + vPos.y * 0.8 - uTime * 2.2) * 0.5 + 0.5;
  vec3 col = mix(uDeep, uLight, crest * 0.9 + bands * 0.1);
  // churned foam along the lip and in vertical runs down the face
  float lip = smoothstep(0.8, 0.99, crest);
  float foam = lip * (0.55 + 0.45 * streaks);
  foam += smoothstep(0.6, 1.0, bands * streaks) * crest * 0.34;
  col = mix(col, vec3(0.94, 0.97, 0.98), clamp(foam, 0.0, 1.0) * 0.9);
  // the base swallows light
  col *= 0.55 + crest * 0.5;
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));
  float alpha = (0.72 + crest * 0.28) * uFade;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

class Tsunami {
  constructor(scene) {
    this.scene = scene;
    // A curved wall: 1100 wide, 70 deep, 30 tall.
    const geo = new THREE.PlaneGeometry(1200, 90, 96, 24);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = y; // becomes depth after rotation
      // profile: a steep face with a rounded crest
      const t = clamp((z + 45) / 90, 0, 1); // 0 back, 1 front
      const profile = Math.exp(-Math.pow((t - 0.62) * 5.2, 2));
      const height = profile * 34 + Math.sin(x * 0.05) * 1.6 + Math.sin(x * 0.11) * 0.8;
      pos.setY(i, height);
      pos.setZ(i, z * 0.75);
    }
    geo.computeVertexNormals();
    this.uniforms = {
      uDeep: { value: new THREE.Color('#073a4b') },
      uLight: { value: new THREE.Color('#63c3d1') },
      uFogColor: { value: new THREE.Color('#9fb4c4') },
      uFogDensity: { value: 0.0015 },
      uTime: { value: 0 },
      uFade: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: tsunamiVert,
      fragmentShader: tsunamiFrag,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    this.active = false;
    this.dir = new THREE.Vector2(1, 0);
    this.center = new THREE.Vector2();
    this.speed = 34;
    this.life = 0;
    this.fade = 0;
    this.origin = new THREE.Vector2();
  }

  start(playerPos, dirAngle) {
    this.active = true;
    this.life = 0;
    this.fade = 0;
    this.isMega = Math.random() < 0.22;
    this.speed = this.isMega ? 36 + Math.random() * 18 : 22 + Math.random() * 20;
    this.waveHeight = this.isMega ? 58 + Math.random() * 34 : 18 + Math.random() * 22;
    const widthScale = this.isMega ? 1.15 + Math.random() * 0.45 : 0.65 + Math.random() * 0.65;
    this.mesh.scale.set(widthScale, this.waveHeight / 34, 1);
    this.dir.set(Math.cos(dirAngle), Math.sin(dirAngle));
    // spawn 620m away, and travel toward the player
    this.center.set(playerPos.x, playerPos.z).addScaledVector(this.dir, -620);
    this.origin.copy(this.center);
    this.mesh.rotation.y = -dirAngle + Math.PI / 2;
    // The ocean shader itself renders the real curling tsunami wave — no separate stick mesh!
    this.mesh.visible = false;
  }

  update(dt, playerPos, onHit, terrain = null) {
    if (!this.active) return;
    this.life += dt;
    this.fade = Math.min(1, this.fade + dt * 1.2);
    this.uniforms.uTime.value += dt;

    // Terrain-reactive breaking: if the wavefront hits high land/mountains, it breaks and dissipates!
    const centerGround = terrain ? terrain.heightFast(this.center.x, this.center.y) : -10;
    const landBlock = centerGround > 6 ? Math.max(0, 1 - (centerGround - 6) / 18) : 1;
    if (centerGround > 18) this.life += dt * 4.5; // rapidly collapses against mountains

    this.uniforms.uFade.value = this.fade * Math.min(1, Math.max(0, (26 - this.life) / 6)) * landBlock;

    if (this.scene.fog) {
      this.uniforms.uFogColor.value.copy(this.scene.fog.color);
      this.uniforms.uFogDensity.value = this.scene.fog.density ?? 0.0015;
    }

    this.center.addScaledVector(this.dir, this.speed * dt);
    this.mesh.position.set(this.center.x, -6, this.center.y);

    // Terrain-aware wavefront: break & drop the tsunami mesh wherever mountains block it
    if (terrain) {
      const pos = this.mesh.geometry.attributes.position;
      const basePos = this._baseY || (this._baseY = Float32Array.from(pos.array, (_, idx) => (idx % 3 === 1 ? pos.array[idx] : 0)));
      const cosR = Math.cos(this.mesh.rotation.y);
      const sinR = Math.sin(this.mesh.rotation.y);
      const sx = this.mesh.scale.x || 1;
      const sy = this.mesh.scale.y || 1;
      for (let i = 0; i < pos.count; i++) {
        const lx = pos.getX(i) * sx;
        const lz = pos.getZ(i);
        const wx = this.center.x + lx * cosR + lz * sinR;
        const wz = this.center.y - lx * sinR + lz * cosR;
        const th = terrain.heightFast(wx, wz);
        const origY = basePos[i * 3 + 1];
        const mask = th > 8 ? Math.max(0, 1 - (th - 8) / 14) : 1;
        pos.setY(i, origY * mask - (1 - mask) * 18 / Math.max(sy, 0.2));
      }
      pos.needsUpdate = true;
    }

    // Carry the player along the wavefront (both along-wave and across-wave)
    const rx = playerPos.x - this.center.x;
    const rz = playerPos.z - this.center.y;
    const along = Math.abs(rx * this.dir.x + rz * this.dir.y);
    const across = Math.hypot(rx - this.dir.x * (rx * this.dir.x + rz * this.dir.y), rz - this.dir.y * (rx * this.dir.x + rz * this.dir.y));
    const maxW = 450 * (this.mesh.scale.x || 1);
    if (along < 48 && across < maxW && landBlock > 0.15) {
      const push = clamp(1 - along / 48, 0, 1) * landBlock;
      onHit(push, this.dir, this.speed);
    }
    if (this.life > 26 || this.center.distanceTo(this.origin) > 1400) {
      this.active = false;
      this.mesh.visible = false;
    }
  }
}

// ---------------------------------------------------------------------------

export class Weather {
  constructor(scene, sky, ocean) {
    this.scene = scene;
    this.sky = sky;
    this.ocean = ocean;
    this.rng = mulberry32(99173);

    this.target = { ...WEATHER_STATES.clear };
    this.current = { ...WEATHER_STATES.clear };
    for (const k of NUMERIC) {
      this.target[k] = this.target[k] ?? 0;
      this.current[k] = this.target[k];
    }

    this.stateName = 'clear';
    this.stateLabel = WEATHER_STATES.clear.name;
    this.timeLeft = 70;
    this.flash = 0;
    this.flashDir = 0;
    this.thunderCallback = null;
    this.alert = null;
    this.alertTime = 0;
    this.tsunamiCooldown = 90;
    this.onTsunami = null;
    this.tornadoCooldown = 55;
    this.onTornadoPush = null;
    this.windDir = 0.4;

    this.rain = new Rain(scene);
    this.snow = new Snow(scene);
    this.tsunami = new Tsunami(scene);
    this.tornado = new Tornado(scene);

    // 3D Forked Lightning Bolt
    const boltGeo = new THREE.BufferGeometry();
    boltGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12 * 3), 3));
    this.boltMat = new THREE.LineBasicMaterial({
      color: '#d8eeff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.bolt = new THREE.Line(boltGeo, this.boltMat);
    this.bolt.frustumCulled = false;
    this.bolt.visible = false;
    scene.add(this.bolt);
  }

  _strikeLightning(playerPos) {
    const a = this.rng() * Math.PI * 2;
    const dist = 90 + this.rng() * 260;
    let x = playerPos.x + Math.cos(a) * dist;
    let z = playerPos.z + Math.sin(a) * dist;
    const pos = this.bolt.geometry.attributes.position.array;
    const groundY = Math.max(0, this.ocean?.terrain?.heightFast(x, z) || 0);
    const topY = groundY + 260;
    for (let i = 0; i < 12; i++) {
      const t = i / 11;
      const jitter = (1 - t) * (i === 0 ? 0 : 18);
      pos[i * 3] = x + (this.rng() - 0.5) * jitter;
      pos[i * 3 + 1] = lerp(topY, groundY, t);
      pos[i * 3 + 2] = z + (this.rng() - 0.5) * jitter;
    }
    this.bolt.geometry.attributes.position.needsUpdate = true;
    this.bolt.visible = true;
    this.boltMat.opacity = 1.0;
  }

  get rainIntensity() { return this.current.rain; }
  get snowIntensity() { return this.current.snow || 0; }
  get storm() { return this.current.storm; }
  get fogIntensity() { return this.current.fog; }
  get cloudCover() { return this.current.cloudCover; }
  get waveAmp() { return this.current.waveAmp; }
  get choppy() { return this.current.choppy; }
  get wind() { return this.current.wind; }

  setWeather(name, immediate = false) {
    if (!WEATHER_STATES[name] || name === this.stateName) return;
    this.stateName = name;
    const s = WEATHER_STATES[name];
    this.target = { ...s };
    for (const k of NUMERIC) this.target[k] = this.target[k] ?? 0;
    this.stateLabel = s.name;
    this.timeLeft = s.duration[0] + this.rng() * (s.duration[1] - s.duration[0]);
    if (s.alert) {
      this.alert = s.alert;
      this.alertTime = 7;
    }
    if (immediate) {
      for (const k of NUMERIC) this.current[k] = s[k];
    }
  }

  nextWeather() {
    // Weighted pick, biased away from repeating the current state.
    let total = 0;
    const opts = [];
    for (const k of keys) {
      if (k === this.stateName) continue;
      const w = WEATHER_STATES[k].weight;
      opts.push([k, w]);
      total += w;
    }
    let r = this.rng() * total;
    for (const [k, w] of opts) {
      r -= w;
      if (r <= 0) { this.setWeather(k); return; }
    }
    this.setWeather(opts[0][0]);
  }

  spawnTsunami(playerPos) {    if (this.tsunami.active) return;
    // prefer a direction with open water so the wave doesn't start behind a hill
    let bestA = this.rng() * Math.PI * 2, bestDepth = Infinity;
    const terrain = this.ocean && this.ocean.terrain;
    if (terrain) {
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        const x = playerPos.x + Math.cos(a) * 620;
        const z = playerPos.z + Math.sin(a) * 620;
        const h = terrain.heightFast(x, z);
        if (h < bestDepth) { bestDepth = h; bestA = a; }
      }
    }
    // center the wave out along the chosen seaward line and roll it inward
    this.tsunami.start(playerPos, bestA + Math.PI);
    this.alert = this.tsunami.isMega
      ? 'MEGA-TSUNAMI — SEEK THE HIGHEST PEAKS!'
      : 'TSUNAMI — climb high or hold on!';
    this.alertTime = 9;
    this.tsunamiCooldown = 150;
    if (this.onTsunami) this.onTsunami();
  }

  spawnTornado(playerPos) {
    if (this.tornado.active) return;
    this.tornado.start(playerPos);
    this.alert = 'TORNADO — steer clear of the funnel!';
    this.alertTime = 9;
    this.tornadoCooldown = 140;
    if (this.onTornado) this.onTornado();
  }

  update(dt, cameraPos, playerPos) {
    // state timer
    this.timeLeft -= dt;
    if (this.timeLeft <= 0) this.nextWeather();

    // smooth weather parameters
    const rate = 0.22 * dt;
    for (const k of NUMERIC) {
      const target = this.target[k];
      let d = target - this.current[k];
      const step = Math.sign(d) * Math.min(Math.abs(d), Math.abs(d) * rate + 0.02 * dt);
      this.current[k] += step;
    }
    // chop follows wave amplitude a little
    this.current.choppy = clamp(this.current.choppy, 0.4, 1.6);

    this.ocean.setState(this.current.waveAmp, this.current.choppy, this.current.rain, this.current.storm);

    // lightning during storms
    if (this.current.storm > 0.55) {
      if (this.rng() < dt * (0.45 + this.current.storm * 0.5)) {
        this.flash = 1;
        this._strikeLightning(playerPos);
        if (this.thunderCallback) this.thunderCallback(0.4 + this.rng() * 0.8);
      }
    }
    this.flash *= Math.exp(-dt * 7.5);
    if (this.flash < 0.01) this.flash = 0;
    if (this.bolt.visible) {
      this.boltMat.opacity *= Math.exp(-dt * 12);
      if (this.boltMat.opacity < 0.03) this.bolt.visible = false;
    }
    this.windDir += dt * 0.015;
    this.ocean.flash = this.flash;

    this.rain.update(dt, cameraPos, this.current.rain);
    this.rain.mesh.position.set(0, 0, 0);
    this.snow.update(dt, cameraPos, this.current.snow || 0);

    // tsunami lifecycle
    this.tsunamiCooldown -= dt;
    if (this.current.storm > 0.85 && this.tsunamiCooldown < 0 && !this.tsunami.active && this.rng() < dt * 0.06) {
      this.spawnTsunami(playerPos);
    }
    this.tsunami.update(dt, playerPos, (push, dir, waveSpd) => {
      if (this.onTsunamiPush) this.onTsunamiPush(push, dir, waveSpd);
    }, this.ocean?.terrain);
    if (this.tsunami.active) {
      this.ocean.setTsunami(
        this.tsunami.center.x, this.tsunami.center.y,
        this.tsunami.dir.x, this.tsunami.dir.y,
        (this.tsunami.waveHeight || 22) * 0.7 * this.tsunami.uniforms.uFade.value
      );
    } else {
      this.ocean.setTsunami(0, 0, 1, 0, 0);
    }

    // tornadoes spin up in strong storms
    this.tornadoCooldown -= dt;
    if (this.current.storm > 0.8 && this.tornadoCooldown < 0 && !this.tornado.active && this.rng() < dt * 0.05) {
      this.spawnTornado(playerPos);
    }
    this.tornado.update(dt, playerPos, this.ocean.terrain, this.ocean, (dx, dz, force, tx, tz) => {
      if (this.onTornadoPush) this.onTornadoPush(dx, dz, force, tx, tz);
    });

    if (this.alertTime > 0) this.alertTime -= dt;
    else this.alert = null;

    return this.flash;
  }
}
