import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const QUALITY_PRESETS = {
  low: {
    label: 'Low',
    pixelRatioCap: 1.0,
    bloom: false,
    shadows: false,
    scatterScale: 0.35,
    grassScale: 0.25,
    iblInterval: 10.0,
  },
  medium: {
    label: 'Medium',
    pixelRatioCap: 1.25,
    bloom: false,
    bloomStrength: 0.22,
    shadows: true,
    scatterScale: 0.75,
    grassScale: 0.65,
    iblInterval: 20.0,
  },
  high: {
    label: 'High',
    pixelRatioCap: 1.5,
    bloom: true,
    bloomStrength: 0.34,
    shadows: true,
    scatterScale: 1.0,
    grassScale: 1.0,
    iblInterval: 2.0,
  },
  ultra: {
    label: 'Ultra',
    pixelRatioCap: 1.75,
    bloom: true,
    bloomStrength: 0.42,
    shadows: true,
    scatterScale: 1.35,
    grassScale: 1.35,
    iblInterval: 1.0,
  },
};

export class PostFX {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.quality = 'high';
    this.preset = QUALITY_PRESETS.high;

    const w = window.innerWidth;
    const h = window.innerHeight;
    this.composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(w, h),
      0.34, // strength
      0.55, // radius
      0.86  // threshold (only bright sun glints, lava, lanterns, bio-glow)
    );
    this.composer.addPass(this.bloomPass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
  }

  setQuality(name) {
    const p = QUALITY_PRESETS[name] || QUALITY_PRESETS.high;
    this.quality = name;
    this.preset = p;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, p.pixelRatioCap));
    this.renderer.shadowMap.enabled = p.shadows;
    this.bloomPass.enabled = p.bloom;
    if (p.bloomStrength !== undefined) this.bloomPass.strength = p.bloomStrength;
    this.resize(window.innerWidth, window.innerHeight);
  }

  resize(w, h) {
    const pr = Math.min(window.devicePixelRatio || 1, this.preset.pixelRatioCap);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
  }

  render(nightFactor = 0, boostFactor = 0) {
    // Slightly warmer/stronger bloom at night for bioluminescence & lanterns
    if (this.bloomPass.enabled) {
      const base = this.preset.bloomStrength || 0.34;
      this.bloomPass.strength = base + nightFactor * 0.16 + boostFactor * 0.08;
    }
    if (!this.preset.bloom) {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.composer.render();
    }
  }
}
