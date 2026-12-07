// Procedural WebAudio soundscape — no asset files.
export class Sound {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.muted = false;
    this.master = null;
    this.nodes = {};
  }

  init() {
    if (this.ready) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.85;
    this.master.connect(this.ctx.destination);

    // shared noise buffer
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;

    // wind
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = buf; windSrc.loop = true;
    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'bandpass'; windFilter.frequency.value = 520; windFilter.Q.value = 0.7;
    const windGain = this.ctx.createGain(); windGain.gain.value = 0.03;
    windSrc.connect(windFilter).connect(windGain).connect(this.master);
    windSrc.start();
    this.nodes.wind = { gain: windGain, filter: windFilter };

    // waves / water
    const waveSrc = this.ctx.createBufferSource();
    waveSrc.buffer = buf; waveSrc.loop = true;
    const waveFilter = this.ctx.createBiquadFilter();
    waveFilter.type = 'lowpass'; waveFilter.frequency.value = 420; waveFilter.Q.value = 0.4;
    const waveGain = this.ctx.createGain(); waveGain.gain.value = 0.06;
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.13;
    const lfoGain = this.ctx.createGain(); lfoGain.gain.value = 0.025;
    lfo.connect(lfoGain).connect(waveGain.gain);
    waveSrc.connect(waveFilter).connect(waveGain).connect(this.master);
    waveSrc.start(); lfo.start();
    this.nodes.waves = { gain: waveGain, filter: waveFilter };

    // rain
    const rainSrc = this.ctx.createBufferSource();
    rainSrc.buffer = buf; rainSrc.loop = true;
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'highpass'; rainFilter.frequency.value = 1800;
    const rainGain = this.ctx.createGain(); rainGain.gain.value = 0;
    rainSrc.connect(rainFilter).connect(rainGain).connect(this.master);
    rainSrc.start();
    this.nodes.rain = { gain: rainGain };

    // car engine
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth'; osc.frequency.value = 55;
    const osc2 = this.ctx.createOscillator();
    osc2.type = 'square'; osc2.frequency.value = 27;
    const engFilter = this.ctx.createBiquadFilter();
    engFilter.type = 'lowpass'; engFilter.frequency.value = 340;
    const engGain = this.ctx.createGain(); engGain.gain.value = 0;
    osc.connect(engFilter); osc2.connect(engFilter);
    engFilter.connect(engGain).connect(this.master);
    osc.start(); osc2.start();
    this.nodes.engine = { osc, osc2, gain: engGain, filter: engFilter };

    this.ready = true;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.85;
  }

  update(dt, state) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const { mode, speed, weather, nearWater } = state;
    const wind = weather?.wind ?? 0.3;
    const rain = weather?.rainIntensity ?? 0;
    const storm = weather?.storm ?? 0;

    const targetWind = 0.02 + wind * 0.05 + Math.min(0.05, Math.abs(speed) * 0.0013) + storm * 0.03;
    this.nodes.wind.gain.gain.setTargetAtTime(targetWind, t, 0.4);
    this.nodes.wind.filter.frequency.setTargetAtTime(420 + Math.abs(speed) * 14 + storm * 500, t, 0.5);
    this.nodes.waves.gain.gain.setTargetAtTime((nearWater ? 0.07 : 0.015) + Math.abs(speed) * 0.001, t, 0.5);
    this.nodes.rain.gain.gain.setTargetAtTime(rain * 0.1, t, 0.8);

    if (mode === 'car') {
      const f = 48 + Math.min(120, Math.abs(speed) * 3.2);
      this.nodes.engine.osc.frequency.setTargetAtTime(f, t, 0.12);
      this.nodes.engine.osc2.frequency.setTargetAtTime(f * 0.5, t, 0.12);
      this.nodes.engine.gain.gain.setTargetAtTime(0.018 + Math.min(0.035, Math.abs(speed) * 0.0012), t, 0.2);
      this.nodes.engine.filter.frequency.setTargetAtTime(220 + Math.abs(speed) * 22, t, 0.2);
    } else {
      this.nodes.engine.gain.gain.setTargetAtTime(0.0, t, 0.3);
    }
  }

  thunder(delay = 0.5) {
    if (!this.ready) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(600, t);
    filt.frequency.exponentialRampToValueAtTime(90, t + 2.4);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.8);
    src.connect(filt).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + 3);
  }

  rumble() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer; src.loop = true;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass'; filt.frequency.value = 140;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.45, t + 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 6);
    src.connect(filt).connect(g).connect(this.master);
    src.start(t); src.stop(t + 6.2);
  }

  note(freq, dur = 0.18, type = 'sine', vol = 0.14, delay = 0) {
    if (!this.ready) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  sfx(name) {
    if (!this.ready) return;
    switch (name) {
      case 'pickup':
        this.note(523, 0.14, 'triangle', 0.12);
        this.note(784, 0.2, 'triangle', 0.1, 0.09);
        break;
      case 'deliver':
        this.note(523, 0.16, 'sine', 0.14);
        this.note(659, 0.16, 'sine', 0.14, 0.1);
        this.note(784, 0.3, 'sine', 0.14, 0.2);
        this.note(1047, 0.4, 'sine', 0.09, 0.3);
        break;
      case 'treasure':
        this.note(392, 0.2, 'triangle', 0.12);
        this.note(587, 0.2, 'triangle', 0.12, 0.12);
        this.note(880, 0.5, 'triangle', 0.1, 0.24);
        break;
      case 'splash':
        this.note(180, 0.25, 'sine', 0.1);
        break;
      case 'transform':
        this.note(330, 0.2, 'triangle', 0.1);
        this.note(494, 0.28, 'triangle', 0.09, 0.1);
        break;
      default:
        break;
    }
  }
}
