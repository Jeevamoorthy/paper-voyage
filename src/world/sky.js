import * as THREE from 'three';
import { clamp, smoothstep, lerp } from '../core/noise.js';

const skyVert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`;

const skyFrag = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uCloudColor;
uniform vec3 uCameraPos;
uniform float uTime;
uniform float uCover;
uniform float uStorm;
uniform float uFlash;
uniform float uNight;
uniform float uFogAmount;
varying vec3 vDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm2(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return v;
}

float cloudShape(vec2 uv) {
  // warp the fbm so it reads as puffy cumulus instead of streaks
  vec2 w = vec2(fbm2(uv * 0.7 + 11.3), fbm2(uv * 0.7 - 7.7)) - 0.5;
  return fbm2(uv + w * 0.55);
}

float clouds(vec3 d, float height, float scale, float speed, float cover, out float density) {
  density = 0.0;
  if (d.y < 0.012) return 0.0;
  vec3 p = uCameraPos + d * (height / max(d.y, 0.012));
  vec2 uv = p.xz / scale + vec2(uTime * speed, uTime * speed * 0.35);
  float n = cloudShape(uv);
  // erode thin edges for crisper puffs
  n -= fbm2(uv * 2.9 + 3.1) * 0.14;
  float m = smoothstep(1.0 - cover, 1.0 - cover + 0.24, n);
  // fade clouds out at the horizon so they don't smear
  m *= smoothstep(0.05, 0.16, d.y);
  density = m;
  return m;
}

void main() {
  vec3 d = normalize(vDir);
  float elev = clamp(d.y, -1.0, 1.0);

  // base gradient
  float t = pow(clamp(elev, 0.0, 1.0), 0.42);
  vec3 col = mix(uHorizon, uZenith, t);

  // horizon haze band
  float haze = exp(-max(elev, 0.0) * 10.0);
  col = mix(col, uHorizon * 1.04, haze * 0.45);

  // sun disc + glow
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunColor * pow(sd, 420.0) * 2.2;
  col += uSunColor * pow(sd, 18.0) * 0.18;
  float disc = smoothstep(0.99955, 0.99985, sd);
  col += uSunColor * disc * 7.0;

  // moon
  float md = max(dot(d, uMoonDir), 0.0);
  col += vec3(0.82, 0.87, 0.98) * smoothstep(0.9993, 0.9996, md) * 1.7 * uNight;
  col += vec3(0.35, 0.45, 0.7) * pow(md, 60.0) * 0.16 * uNight;

  // cloud layers
  float den1, den2, den3;
  float c1 = clouds(d, 1500.0, 640.0, 0.0034, uCover * 0.92, den1);
  float c2 = clouds(d, 820.0, 300.0, 0.0058, uCover * 0.62, den2);
  float c3 = clouds(d, 3600.0, 1600.0, 0.0022, uCover * 0.46, den3);
  float cd = clamp(c1 * 0.86 + c2 * 0.56 + c3 * 0.17, 0.0, 1.0);
  float shadowSide = smoothstep(-0.25, 0.55, dot(d, uSunDir));
  vec3 cloudCol = mix(uCloudColor * 0.62, uCloudColor * 1.12, shadowSide);
  // dense cores read heavier, thin edges stay bright
  float core = smoothstep(0.45, 0.95, cd);
  cloudCol = mix(cloudCol, uCloudColor * 0.68 + uHorizon * 0.04, core * 0.4);
  cloudCol = mix(cloudCol, uCloudColor * 0.4, uStorm * 0.7);
  // bottom of clouds lit by horizon at sunset
  cloudCol += uHorizon * 0.1 * (1.0 - shadowSide);
  // silver lining where the sun grazes a puff
  cloudCol += uSunColor * pow(shadowSide, 4.0) * smoothstep(0.05, 0.5, cd) * 0.07;
  col = mix(col, cloudCol, cd * 0.94);

  // stars only in clear night gaps, never through cloud
  if (uNight > 0.3) {
    vec3 sd3 = d * 240.0;
    vec3 cell = floor(sd3);
    float star = step(0.9972, hash21(cell.xz + cell.y * 17.0));
    float twinkle = 0.65 + 0.35 * sin(uTime * 3.0 + hash21(cell.xy) * 40.0);
    float vis = smoothstep(-0.02, 0.22, elev) * smoothstep(0.5, 0.95, uNight);
    col += vec3(0.9, 0.94, 1.0) * star * twinkle * vis * (1.0 - cd * 0.94) * 0.85;

    // Aurora Borealis curtains in clear night sky
    if (elev > 0.04) {
      vec2 auv = d.xz / max(0.18, d.y + 0.12) * 1.4 + vec2(uTime * 0.025, -uTime * 0.015);
      float cur = sin(auv.x * 3.2 + fbm2(auv * 1.6) * 4.5) * 0.5 + 0.5;
      float band = smoothstep(0.5, 0.94, cur) * smoothstep(0.05, 0.3, elev) * (1.0 - smoothstep(0.6, 0.96, elev));
      vec3 aurCol = mix(vec3(0.12, 0.92, 0.56), vec3(0.45, 0.35, 0.98), fbm2(auv * 2.2 + 7.1));
      // vertical curtain rays, like the real thing
      float rays = 0.55 + 0.45 * sin(auv.x * 13.0 + fbm2(auv * 4.2) * 9.0);
      float lower = smoothstep(0.08, 0.3, elev) * (1.0 - smoothstep(0.34, 0.62, elev))
        * smoothstep(0.62, 0.9, sin(auv.x * 2.1 + fbm2(auv * 1.1) * 5.0) * 0.5 + 0.5);
      col += aurCol * band * rays * uNight * (1.0 - cd * 0.75) * 1.05;
      col += vec3(0.25, 0.95, 0.62) * lower * uNight * (1.0 - cd * 0.75) * 0.5;
    }
  }

  // storm darkening + lightning
  col = mix(col, col * 0.42 + uHorizon * 0.06, uStorm * 0.55);
  col += uFlash * vec3(0.55, 0.62, 0.78) * (0.35 + cd);

  // whole-sky fog tint near horizon
  col = mix(col, uHorizon, uFogAmount * exp(-max(elev, 0.0) * 5.0) * 0.6);
  col = mix(col, uHorizon, smoothstep(0.0, -0.25, elev) * 0.85);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function makeMeteorTexture() {
  const w = 256, h = 32;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  const g = ctx.createLinearGradient(0, h / 2, w, h / 2);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.72, 'rgba(210,232,255,0.55)');
  g.addColorStop(0.95, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // soften the vertical edges into a teardrop
  const mask = ctx.createLinearGradient(0, 0, 0, h);
  mask.addColorStop(0, 'rgba(0,0,0,0)');
  mask.addColorStop(0.5, 'rgba(0,0,0,1)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Sky {
  constructor(scene, renderer, { lowEnd = false } = {}) {
    this.scene = scene;
    this.renderer = renderer;
    this.timeOfDay = 9.2; // hours
    this.dayLength = 24 * 60; // seconds per full day (24 min)
    this.timeScale = 1;

    this.sunDir = new THREE.Vector3(0.3, 0.8, 0.2);
    this.moonDir = new THREE.Vector3(-0.3, -0.8, -0.2);
    this.sunColor = new THREE.Color('#fff3d6');
    this.zenith = new THREE.Color('#1f5fa8');
    this.horizon = new THREE.Color('#bedcf1');
    this.fogColor = new THREE.Color('#cfe4f2');
    this.cloudColor = new THREE.Color('#f4f7fb');
    this.night = 0;
    this.weatherFog = 0;

    this.uniforms = {
      uSunDir: { value: this.sunDir },
      uMoonDir: { value: this.moonDir },
      uZenith: { value: this.zenith },
      uHorizon: { value: this.horizon },
      uSunColor: { value: this.sunColor },
      uCloudColor: { value: this.cloudColor },
      uCameraPos: { value: new THREE.Vector3() },
      uTime: { value: 0 },
      uCover: { value: 0.35 },
      uStorm: { value: 0 },
      uFlash: { value: 0 },
      uNight: { value: 0 },
      uFogAmount: { value: 0.15 },
    };

    const geo = new THREE.SphereGeometry(4200, 32, 20);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: skyVert,
      fragmentShader: skyFrag,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
    scene.add(this.mesh);

    // Falling stars. Sprites ride in the sky shell and streak across on clear
    // nights; they are cheap and never touch the scene light count.
    this._meteorTex = makeMeteorTexture();
    this.meteors = [];
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this._meteorTex,
        color: 0xd8ecff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.visible = false;
      sp.renderOrder = -9;
      sp.scale.set(170, 20, 1);
      scene.add(sp);
      this.meteors.push({
        sp,
        timer: 5 + i * 8 + Math.random() * 12,
        t: 1,
        dur: 1.2,
        start: new THREE.Vector3(),
        dir: new THREE.Vector3(),
        angle: 0,
      });
    }

    // Lights
    this.sun = new THREE.DirectionalLight(0xfff0d0, 2.6);
    // IMPORTANT: never toggle castShadow at runtime. Doing so changes the
    // NUM_DIR_LIGHT_SHADOWS define and recompiles every material in the world.
    this.sun.castShadow = !lowEnd;
    const smSize = lowEnd ? 512 : 1024;
    this.sun.shadow.mapSize.set(smSize, smSize);
    this.sun.shadow.camera.left = -70;
    this.sun.shadow.camera.right = 70;
    this.sun.shadow.camera.top = 70;
    this.sun.shadow.camera.bottom = -70;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 320;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.6;
    scene.add(this.sun);
    scene.add(this.sun.target);

    this.hemi = new THREE.HemisphereLight(0xa9d1ff, 0x4a4433, 0.7);
    scene.add(this.hemi);

    this.ambient = new THREE.AmbientLight(0xffffff, 0.16);
    scene.add(this.ambient);

    scene.fog = new THREE.FogExp2(this.fogColor.getHex(), 0.0014);

    this._dayZenith = new THREE.Color('#1f5fa8');
    this._dayHorizon = new THREE.Color('#bedcf1');
    this._nightZenith = new THREE.Color('#050a16');
    this._nightHorizon = new THREE.Color('#101c31');
    this._duskZenith = new THREE.Color('#2e3b66');
    this._duskHorizon = new THREE.Color('#ff8a4a');
    this._sunDay = new THREE.Color('#fff3d6');
    this._sunDusk = new THREE.Color('#ff9a52');
    this._sunNight = new THREE.Color('#9fb6e8');

    // Live sky IBL via PMREMGenerator (skip on 1-2GB / low-end devices to save VRAM)
    this._lowEnd = lowEnd;
    if (!lowEnd) {
      this._pmrem = new THREE.PMREMGenerator(renderer);
      this._pmrem.compileEquirectangularShader();
      this._envScene = new THREE.Scene();
      this._envMesh = new THREE.Mesh(new THREE.SphereGeometry(20, 16, 10), mat);
      this._envScene.add(this._envMesh);
    }
    this._envRT = null;
    this._lastEnvUpdate = -999;
    this.iblInterval = 18.0;
  }

  updateEnvironment(time) {
    if (this._lowEnd || !this._pmrem) return;
    if (time - this._lastEnvUpdate < this.iblInterval) return;
    this._lastEnvUpdate = time;
    const prevPos = this.uniforms.uCameraPos.value.clone();
    this.uniforms.uCameraPos.value.set(0, 0, 0);
    const nextRT = this._pmrem.fromScene(this._envScene, 0.04);
    this.uniforms.uCameraPos.value.copy(prevPos);
    if (this._envRT) this._envRT.dispose();
    this._envRT = nextRT;
    this.scene.environment = nextRT.texture;
    this.scene.environmentIntensity = 0.55;
  }

  _updateMeteors(dt, cameraPos, weather) {
    const cloud = weather ? (weather.cloudCover || 0) : 0;
    const visible = this.night > 0.35 && cloud < 0.62;
    for (const m of this.meteors) {
      if (m.t < 1) {
        m.t = Math.min(1, m.t + dt / m.dur);
        const p = m.t;
        m.sp.position.copy(m.start).addScaledVector(m.dir, p * 760);
        m.sp.material.opacity = Math.sin(Math.PI * p) * 0.95 * this.night * (1 - cloud * 0.7);
        const sc = 1 - p * 0.35;
        m.sp.scale.set(170 * sc, 20 * sc, 1);
        m.sp.material.rotation = m.angle;
        m.sp.visible = m.sp.material.opacity > 0.01;
        if (m.t >= 1) {
          m.sp.visible = false;
          m.timer = 6 + Math.random() * 22;
        }
        continue;
      }
      m.sp.visible = false;
      m.timer -= dt;
      if (m.timer > 0 || !visible) continue;
      const theta = Math.random() * Math.PI * 2;
      const elev = 0.35 + Math.random() * 0.4;
      m.start.set(
        Math.cos(theta) * Math.cos(elev),
        Math.sin(elev),
        Math.sin(theta) * Math.cos(elev)
      ).multiplyScalar(2450).add(cameraPos);
      const across = theta + 1.15 + Math.random() * 0.5;
      m.dir.set(Math.cos(across) * 0.82, -0.72 - Math.random() * 0.2, Math.sin(across) * 0.82).normalize();
      // screen-space tilt is approximate: the camera yaw is unknown here, but
      // a shallow diagonal streak reads correctly from any heading.
      m.angle = -0.35 - Math.random() * 0.4;
      m.t = 0;
      m.dur = 0.9 + Math.random() * 0.6;
      m.sp.visible = true;
    }
  }

  get hours() { return this.timeOfDay; }

  setHour(h) { this.timeOfDay = ((h % 24) + 24) % 24; }

  update(dt, cameraPos, weather, flash = 0) {
    this.timeOfDay = (this.timeOfDay + (dt * 24 / this.dayLength) * this.timeScale) % 24;
    const angle = ((this.timeOfDay - 6) / 24) * Math.PI * 2;
    const elev = Math.sin(angle);
    this.sunDir.set(Math.cos(angle) * 0.82, elev, Math.cos(angle) * 0.38).normalize();
    this.moonDir.copy(this.sunDir).multiplyScalar(-1);
    this.moonDir.x += 0.18;
    this.moonDir.normalize();

    const day = smoothstep(-0.08, 0.22, elev);
    const dusk = smoothstep(0.35, 0.0, Math.abs(elev)) * smoothstep(-0.22, 0.02, elev);
    this.night = 1 - smoothstep(-0.16, 0.08, elev);

    this.zenith.copy(this._nightZenith).lerp(this._dayZenith, day);
    this.horizon.copy(this._nightHorizon).lerp(this._dayHorizon, day);
    this.zenith.lerp(this._duskZenith, dusk * 0.55);
    this.horizon.lerp(this._duskHorizon, dusk * 0.75);
    this.sunColor.copy(this._sunNight).lerp(this._sunDay, day);
    this.sunColor.lerp(this._sunDusk, dusk * 0.8);

    // weather tint
    const rain = weather.rainIntensity;
    const storm = weather.storm;
    const foggy = weather.fogIntensity;
    const grey = new THREE.Color('#5a6672');
    this.zenith.lerp(grey, storm * 0.66 + rain * 0.3);
    this.horizon.lerp(new THREE.Color('#8b96a1'), storm * 0.52 + rain * 0.25);
    if (foggy > 0) {
      const fc = new THREE.Color('#c8d3da');
      this.zenith.lerp(fc, foggy * 0.7);
      this.horizon.lerp(fc, foggy * 0.9);
    }
    const snow = weather.snowIntensity || 0;
    if (snow > 0) {
      this.zenith.lerp(new THREE.Color('#7c8894'), snow * 0.55);
      this.horizon.lerp(new THREE.Color('#a3aeb7'), snow * 0.6);
    }

    this.fogColor.copy(this.horizon).lerp(this.zenith, 0.18);
    this.fogColor.lerp(new THREE.Color('#5d6a76'), storm * 0.45);
    this.fogColor.lerp(new THREE.Color('#b7c1c9'), snow * 0.3);
    this.weatherFog = foggy;

    const u = this.uniforms;
    u.uCameraPos.value.copy(cameraPos);
    u.uTime.value += dt;
    u.uSunDir.value.copy(this.sunDir);
    u.uMoonDir.value.copy(this.moonDir);
    u.uZenith.value.copy(this.zenith);
    u.uHorizon.value.copy(this.horizon);
    u.uSunColor.value.copy(this.sunColor);
    u.uCloudColor.value.copy(this.cloudColor);
    u.uCover.value = weather.cloudCover;
    u.uStorm.value = storm;
    u.uFlash.value = flash;
    u.uNight.value = this.night;
    u.uFogAmount.value = 0.12 + foggy * 0.7;

    this.mesh.position.copy(cameraPos);
    this._updateMeteors(dt, cameraPos, weather);

    // sun light follows the player for tight shadows
    this.sun.position.copy(cameraPos).addScaledVector(this.sunDir, 220);
    this.sun.target.position.copy(cameraPos);
    this.sun.target.updateMatrixWorld();
    const sunStrength = smoothstep(-0.05, 0.18, elev);
    const moonStrength = smoothstep(0.02, 0.3, this.moonDir.y) * this.night;
    const stormDim = Math.max(0.1, 1 - storm * 0.78 - rain * 0.28 - snow * 0.4);
    // at night the key light is moonlight, coming from the moon
    if (this.moonDir.y > this.sunDir.y) {
      this.sun.position.copy(cameraPos).addScaledVector(this.moonDir, 220);
    }
    this.sun.target.position.copy(cameraPos);
    this.sun.target.updateMatrixWorld();
    this.sun.intensity = (0.12 + sunStrength * 2.9) * stormDim + moonStrength * 0.62 * (1 - storm * 0.5);
    this.sun.color.copy(this.sunColor).lerp(new THREE.Color('#9fb6e8'), this.night * 0.85);
    // castShadow is fixed at construction to avoid mid-flight shader rebuilds

    this.hemi.intensity = (0.22 + day * 0.66) * (1 - storm * 0.3 - snow * 0.15);
    this.hemi.color.copy(this.zenith).lerp(new THREE.Color('#ffffff'), 0.3 + day * 0.1);
    this.hemi.groundColor.setHex(0x4a4433).lerp(new THREE.Color('#1a2130'), this.night * 0.8);
    this.ambient.intensity = 0.1 + day * 0.12;

    const fogDensity = 0.0011 + rain * 0.0005 + storm * 0.00016 + foggy * foggy * 0.009 + snow * 0.0016 + this.night * 0.0004;
    this.scene.fog.color.copy(this.fogColor);
    this.scene.fog.density = fogDensity;
    this.fogDensity = fogDensity;
  }
}
