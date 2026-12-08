import { WEATHER_STATES } from '../world/weather.js';
import { hash2 } from '../core/noise.js';

const $ = (id) => document.getElementById(id);

class Minimap {
  constructor(canvas, terrain, landmarks, quests) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.terrain = terrain;
    this.landmarks = landmarks;
    this.quests = quests;

    this.S = 92;
    this.range = 2000;
    this.off = document.createElement('canvas');
    this.off.width = this.off.height = this.S;
    this.octx = this.off.getContext('2d');
    this.image = this.octx.createImageData(this.S, this.S);
    this.timer = 0;
    this.lastX = 1e9;
    this.lastZ = 1e9;
    this.css = canvas.width / this.S;

    // Pre-bake vignette overlay once instead of creating RadialGradient every draw
    const W = canvas.width;
    this.vignette = document.createElement('canvas');
    this.vignette.width = this.vignette.height = W;
    const vctx = this.vignette.getContext('2d');
    const grd = vctx.createRadialGradient(W / 2, W / 2, W * 0.3, W / 2, W / 2, W * 0.72);
    grd.addColorStop(0, 'rgba(0,0,0,0)');
    grd.addColorStop(1, 'rgba(2,8,12,0.55)');
    vctx.fillStyle = grd;
    vctx.fillRect(0, 0, W, W);
  }

  renderMap(playerPos) {
    const S = this.S, range = this.range, half = range / 2;
    const data = this.image.data;
    const step = range / S;
    const ox = playerPos.x - half, oz = playerPos.z - half;
    for (let j = 0; j < S; j++) {
      const wz = oz + j * step;
      for (let i = 0; i < S; i++) {
        const wx = ox + i * step;
        const h = this.terrain.heightFast(wx, wz);
        let r, g, b;
        if (h < 0) {
          const d = Math.min(1, -h / 75);
          r = 14 + (1 - d) * 26; g = 52 + (1 - d) * 92; b = 70 + (1 - d) * 78;
        } else if (h < 3) {
          r = 198; g = 184; b = 142;
        } else if (h < 55) {
          const t = Math.min(1, h / 55);
          const v = 0.9 + hash2(i, j, 3) * 0.12;
          r = 62 + t * 26; g = 105 + t * 10; b = 58 + t * 6;
          r *= v; g *= v; b *= v;
        } else if (h < 95) {
          r = 104; g = 104; b = 78;
        } else if (h < 135) {
          r = 118; g = 114; b = 105;
        } else {
          r = 228; g = 234; b = 236;
        }
        // subtle contour lines
        if (h > 0 && Math.abs((h % 25) - 12.5) < 0.9) {
          r *= 0.9; g *= 0.9; b *= 0.9;
        }
        const idx = (j * S + i) * 4;
        data[idx] = r; data[idx + 1] = g; data[idx + 2] = b; data[idx + 3] = 255;
      }
    }
    this.octx.putImageData(this.image, 0, 0);
    this.lastX = playerPos.x;
    this.lastZ = playerPos.z;
  }

  toMap(x, z, playerPos) {
    const S = this.S;
    const half = this.range / 2;
    return [
      (x - playerPos.x + half) / this.range * this.canvas.width,
      (z - playerPos.z + half) / this.range * this.canvas.height,
    ];
  }

  draw(playerPos, heading, time) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    if (time - this.timer > 0.55 || Math.abs(playerPos.x - this.lastX) > 26 || Math.abs(playerPos.z - this.lastZ) > 26) {
      this.timer = time;
      this.renderMap(playerPos);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.off, 0, 0, W, W);
    ctx.drawImage(this.vignette, 0, 0, W, W);

    // landmarks
    for (const def of this.landmarks.defs.values()) {
      if (!def) continue;
      const [mx, my] = this.toMap(def.x, def.z, playerPos);
      if (mx < 6 || my < 6 || mx > W - 6 || my > W - 6) continue;
      ctx.save();
      ctx.translate(mx, my);
      if (def.type === 'dock') {
        ctx.fillStyle = '#8ff0ff';
        ctx.fillRect(-4, -4, 8, 8);
      } else if (def.type === 'village') {
        ctx.fillStyle = '#ffb15e';
        ctx.beginPath(); ctx.arc(0, 0, 4.4, 0, Math.PI * 2); ctx.fill();
      } else if (def.type === 'dungeon') {
        ctx.fillStyle = '#b691ff';
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-3.6, -3.6, 7.2, 7.2);
      } else if (def.type === 'lighthouse') {
        ctx.fillStyle = '#fff1cd';
        ctx.beginPath(); ctx.arc(0, 0, 3.4, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(220,210,190,0.6)';
        ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    // quest target + guide line
    const target = this.quests?.targetPos?.();
    if (target) {
      const [tx, ty] = this.toMap(target.x, target.z, playerPos);
      ctx.save();
      ctx.strokeStyle = 'rgba(143,240,255,0.5)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.moveTo(W / 2, W / 2);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.restore();

      if (tx > 0 && ty > 0 && tx < W && ty < W) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 3);
        ctx.save();
        ctx.strokeStyle = `rgba(143,240,255,${0.5 + pulse * 0.4})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(tx, ty, 9 + pulse * 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#d8fbff';
        ctx.beginPath(); ctx.arc(tx, ty, 3.2, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }

    // player arrow
    ctx.save();
    ctx.translate(W / 2, W / 2);
    ctx.rotate(-heading + Math.PI);
    ctx.fillStyle = '#fff8e6';
    ctx.strokeStyle = 'rgba(6,18,26,0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }
}

export class HUD {
  constructor({ terrain, landmarks, quests, sound, onStart }) {
    this.terrain = terrain;
    this.landmarks = landmarks;
    this.quests = quests;
    this.sound = sound;
    this.onStart = onStart;
    this.started = false;

    this.minimap = new Minimap($('minimap'), terrain, landmarks, quests);
    this.compassCanvas = document.createElement('canvas');
    this.compassCanvas.width = 600;
    this.compassCanvas.height = 60;
    this.compassCanvas.style.width = '300px';
    this.compassCanvas.style.height = '30px';
    $('compassStrip').appendChild(this.compassCanvas);
    this.cctx = this.compassCanvas.getContext('2d');

    this.lastQuestText = '';
    this.lastWeather = '';
    this.lastBiome = '';
    this.lastPrompt = '';
    this.alertText = '';
    this.muted = false;
    this.lastSpeedText = '';

    $('muteBtn').addEventListener('click', () => this.toggleMute());
    $('helpBtn').addEventListener('click', () => this.toggleHelp());
    $('helpClose').addEventListener('click', () => this.toggleHelp(false));
    $('startBtn').addEventListener('click', () => this.start());

    this._toastTimers = [];
  }

  showLoading(p, text) {
    const pct = Math.round(p * 100);
    $('loadFill').style.width = pct + '%';
    $('loadPct').textContent = pct + '%';
    if (text) document.querySelector('.load-sub').textContent = text;
  }

  finishLoading() {
    const l = $('loading');
    l.classList.add('fade');
    setTimeout(() => l.classList.add('hidden'), 800);
    $('intro').classList.remove('hidden');
    requestAnimationFrame(() => $('intro').classList.add('fade-in'));
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.sound.init();
    $('intro').classList.add('fade');
    $('hud').classList.remove('hidden');
    setTimeout(() => $('intro').classList.add('hidden'), 900);
    if (this.onStart) this.onStart();
  }

  toggleMute() {
    this.muted = !this.muted;
    this.sound.setMuted(this.muted);
    $('muteBtn').textContent = this.muted ? '✕' : '♪';
    this.toast(this.muted ? 'Sound off' : 'Sound on');
  }

  toggleHelp(force) {
    const el = $('help');
    const show = force !== undefined ? force : el.classList.contains('hidden');
    el.classList.toggle('hidden', !show);
  }

  toast(text, gold = false) {
    const stack = $('toastStack');
    const el = document.createElement('div');
    el.className = 'toast' + (gold ? ' gold' : '');
    el.textContent = text;
    stack.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 600);
    }, 2800);
    while (stack.children.length > 3) stack.firstChild.remove();
  }

  setAlert(text) {
    if (text === this.alertText) return;
    this.alertText = text || '';
    const el = $('alert');
    el.textContent = this.alertText;
    el.classList.toggle('show', !!text);
  }

  setPrompt(text) {
    if (text === this.lastPrompt) return;
    this.lastPrompt = text;
    const el = $('prompt');
    if (text) {
      el.innerHTML = `<b>E</b>${text}`;
      el.classList.add('show');
    } else {
      el.classList.remove('show');
    }
  }

  updateClock(hours) {
    const h = Math.floor(hours);
    const m = Math.floor((hours - h) * 60);
    $('clockText').textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    const icon = hours >= 6 && hours < 8 ? '🌅' : hours >= 8 && hours < 18 ? '☀' : hours >= 18 && hours < 20 ? '🌇' : '☾';
    $('clockIcon').textContent = icon;
  }

  drawCompass(heading, questTarget, playerPos) {
    const ctx = this.cctx;
    const W = 600, H = 60;
    ctx.clearRect(0, 0, W, H);
    const deg = (heading * 180 / Math.PI + 360) % 360;
    const pxPerDeg = 5.5;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const base = Math.round(deg / 5) * 5;
    for (let d = -48; d <= 48; d += 5) {
      const a = base + d;
      const x = W / 2 + (a - deg) * pxPerDeg;
      if (x < -20 || x > W + 20) continue;
      const norm = ((a % 360) + 360) % 360;
      const cardinal = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[norm];
      if (cardinal) {
        ctx.fillStyle = norm === 0 ? 'rgba(232,194,124,0.95)' : 'rgba(242,233,214,0.82)';
        ctx.font = norm % 90 === 0 ? '600 21px Segoe UI, sans-serif' : '600 16px Segoe UI, sans-serif';
        ctx.fillText(cardinal, x, H / 2 - 1);
      } else if (norm % 15 === 0) {
        ctx.fillStyle = 'rgba(242,233,214,0.45)';
        ctx.fillRect(x - 0.5, H / 2 - 9, 1, 18);
      } else {
        ctx.fillStyle = 'rgba(242,233,214,0.24)';
        ctx.fillRect(x - 0.5, H / 2 + 2, 1, 7);
      }
    }
    // quest marker on the tape
    if (questTarget) {
      const ang = Math.atan2(questTarget.x - playerPos.x, questTarget.z - playerPos.z);
      let qd = (ang * 180 / Math.PI + 360) % 360;
      let delta = ((qd - deg + 540) % 360) - 180;
      delta = Math.max(-46, Math.min(46, delta));
      const x = W / 2 + delta * pxPerDeg;
      ctx.fillStyle = '#7fe3d4';
      ctx.beginPath();
      ctx.moveTo(x, 56);
      ctx.lineTo(x - 5, 47);
      ctx.lineTo(x + 5, 47);
      ctx.closePath();
      ctx.fill();
    }
  }

  update(state) {
    if (!this.started) return;
    const { player, weather, time, quests } = state;

    // speed
    const kmh = Math.abs(player.speed) * 3.6;
    const knots = Math.abs(player.speed) * 1.94384;
    const isBoat = player.mode === 'boat';
    const isPlane = player.mode === 'plane';
    const val = isBoat ? Math.round(knots) : Math.round(kmh);
    if (String(val) !== this.lastSpeedText) {
      $('speedValue').textContent = val;
      this.lastSpeedText = String(val);
    }
    $('speedUnit').textContent = isBoat ? 'kn' : 'km/h';
    $('vesselMode').textContent = isBoat
      ? 'SAIL · PAPER BOAT'
      : isPlane
        ? `FLY · PAPER PLANE · ${Math.max(0, Math.round(player.position.y))}m`
        : 'DRIVE · RALLY BUGGY';
    $('vesselHint').textContent = isBoat
      ? 'W/S sail · F launch plane · G quality'
      : isPlane
        ? 'W/S pitch · A/D bank · F land · SHIFT boost'
        : 'W/S drive · SPACE drift · F launch plane';
    const maxRef = isBoat ? 29 : isPlane ? 46 : 38;
    $('speedBar').style.width = Math.min(100, (Math.abs(player.speed) / maxRef) * 100) + '%';

    this.updateClock(state.sky.timeOfDay);

    // weather
    const cfg = WEATHER_STATES[weather.stateName];
    if (cfg && cfg.name !== this.lastWeather) {
      this.lastWeather = cfg.name;
      $('weatherIcon').textContent = cfg.icon;
      $('weatherText').textContent = cfg.name;
    }

    // biome
    const bn = this.terrain.biomeNameAt(player.position.x, player.position.z);
    const alt = Math.max(0, this.terrain.heightAt(player.position.x, player.position.z));
    const text = player.mode === 'boat' ? `${bn} coast` : bn;
    if (text !== this.lastBiome) {
      this.lastBiome = text;
      $('biomeLabel').textContent = `${this.terrain.seasonName} · ${text}${alt > 2 ? ' · ' + Math.round(alt) + ' m' : ''}`;
    }

    // coins + quest
    $('coinText').textContent = quests.coins;
    let qText = 'Finding a harbour…';
    let qDist = '—';
    let qReward = '';
    if (quests.state === 'pickup' && quests.origin) {
      qText = `Collect cargo at ${quests.origin.name}`;
      qDist = this.dist(quests.distanceTo(player.position));
    } else if (quests.state === 'deliver' && quests.destination) {
      qText = `Deliver cargo to ${quests.destination.name}`;
      qDist = this.dist(quests.distanceTo(player.position));
      qReward = '◈ ' + quests.reward;
    }
    if (qText !== this.lastQuestText) {
      this.lastQuestText = qText;
      $('questTitle').textContent = qText;
    }
    $('questDist').textContent = qDist;
    $('questReward').textContent = qReward;

    this.setAlert(weather.alert || '');

    this.minimap.draw(player.position, player.heading, time);
    $('mapCoords').textContent = `${Math.round(player.position.x)}, ${Math.round(player.position.z)}`;
    this.drawCompass(player.heading, quests.targetPos(), player.position);
  }

  dist(d) {
    if (!isFinite(d)) return '—';
    if (d > 999) return (d / 1000).toFixed(1) + ' km';
    return Math.round(d) + ' m';
  }
}
