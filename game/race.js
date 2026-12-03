// race.js — game entry: state machine, input, main loop, camera, particles.
// States: title -> countdown -> racing -> finished. `?demo=1` runs an autopilot
// attract mode (the player car drives itself); `?laps=N` sets the lap count.
import { buildTrack } from './track.js';
import { Car, RIVALS, PLAYER_STYLE, separateCars, clamp } from './car.js';
import { SoundEngine } from './audio.js';
import { Renderer, formatTime } from './render.js';

const canvas = document.getElementById('game');
const params = new URLSearchParams(location.search);
const DEMO_MODE = params.get('demo') === '1';
const TOTAL_LAPS = clamp(parseInt(params.get('laps') || '3', 10) || 3, 1, 5);

function loadBestLap() {
  try {
    const v = window.localStorage.getItem('emberline-best-lap');
    return v === null ? null : parseFloat(v);
  } catch (err) {
    return null;
  }
}

function saveBestLap(t) {
  try {
    window.localStorage.setItem('emberline-best-lap', String(t));
  } catch (err) {
    // Storage may be unavailable; the race still counts.
  }
}

class Race {
  constructor() {
    this.track = buildTrack();
    this.renderer = new Renderer(canvas);
    this.sound = new SoundEngine();
    this.totalLaps = TOTAL_LAPS;
    this.state = 'title';
    this.cars = [];
    this.player = null;
    this.raceTime = 0;
    this.countdownLeft = 0;
    this.countdownStep = 3;
    this.goFlash = 0;
    this.flashText = '';
    this.flashTimer = 0;
    this.titleTime = 0;
    this.particles = [];
    this.skidMarks = [];
    this.camera = { x: 1450, y: 950, zoom: 0.45 };
    this.keys = {};
    this.savedBest = loadBestLap();
    this.lastTimestamp = 0;
    this.prevLapCount = 0;
    this.finalLapAnnounced = false;
    this.buildField();
    this.bindInput();
  }

  buildField() {
    this.cars = [];
    this.player = new Car(PLAYER_STYLE, this.track, true);
    this.player.reset(5, this.totalLaps);
    this.cars.push(this.player);
    RIVALS.forEach((style, i) => {
      const car = new Car(style, this.track, false);
      car.reset(i, this.totalLaps);
      this.cars.push(car);
    });
  }

  bindInput() {
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.repeat) return;
      this.keys[e.code] = true;
      this.sound.ensure();
      if (e.code === 'Enter') {
        if (this.state === 'title') this.startRace();
        else if (this.state === 'finished') this.startRace();
      }
      if (e.code === 'KeyR' && this.state !== 'title') this.startRace();
      if (e.code === 'KeyM') this.sound.toggleMute();
    });
    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });
    window.addEventListener('blur', () => {
      this.keys = {};
    });
    canvas.addEventListener('mousedown', () => {
      this.sound.ensure();
      if (this.state === 'title') this.startRace();
      else if (this.state === 'finished') this.startRace();
    });
  }

  startRace() {
    this.buildField();
    this.particles = [];
    this.skidMarks = [];
    this.raceTime = 0;
    this.countdownLeft = 3.0;
    this.countdownStep = 3;
    this.goFlash = 0;
    this.flashText = '';
    this.flashTimer = 0;
    this.prevLapCount = 0;
    this.finalLapAnnounced = false;
    this.state = 'countdown';
    this.camera.x = this.player.x;
    this.camera.y = this.player.y;
    this.camera.zoom = 1.0;
    this.sound.ensure();
    this.sound.countdownTick(false);
  }

  playerInput() {
    const k = this.keys;
    const up = k['ArrowUp'] || k['KeyW'];
    const down = k['ArrowDown'] || k['KeyS'];
    const left = k['ArrowLeft'] || k['KeyA'];
    const right = k['ArrowRight'] || k['KeyD'];
    return {
      throttle: up ? 1 : 0,
      brake: !!down,
      steer: (left ? -1 : 0) + (right ? 1 : 0),
      handbrake: !!k['Space'],
    };
  }

  standings() {
    return [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
  }

  positionOf(car) {
    return this.standings().indexOf(car) + 1;
  }

  spawnSmoke(car) {
    const rx = car.x - Math.cos(car.angle) * 16;
    const ry = car.y - Math.sin(car.angle) * 16;
    const side = Math.random() < 0.5 ? -1 : 1;
    const px = Math.cos(car.angle + Math.PI / 2);
    const py = Math.sin(car.angle + Math.PI / 2);
    this.particles.push({
      x: rx + px * side * 10 + (Math.random() - 0.5) * 6,
      y: ry + py * side * 10 + (Math.random() - 0.5) * 6,
      vx: -car.vx * 0.15 + (Math.random() - 0.5) * 30,
      vy: -car.vy * 0.15 + (Math.random() - 0.5) * 30,
      life: 0.7 + Math.random() * 0.4,
      max: 1.1,
      size: 7 + Math.random() * 6,
      kind: 'smoke',
    });
    if (this.particles.length > 420) this.particles.splice(0, this.particles.length - 420);
  }

  spawnDust(car) {
    this.particles.push({
      x: car.x + (Math.random() - 0.5) * 30,
      y: car.y + (Math.random() - 0.5) * 30,
      vx: (Math.random() - 0.5) * 40,
      vy: (Math.random() - 0.5) * 40,
      life: 0.5 + Math.random() * 0.3,
      max: 0.8,
      size: 5 + Math.random() * 5,
      kind: 'smoke',
    });
  }

  spawnEmberBurst(x, y) {
    for (let i = 0; i < 42; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 60 + Math.random() * 180;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.6 + Math.random() * 0.7,
        max: 1.3,
        size: 2 + Math.random() * 3,
        kind: 'ember',
      });
    }
  }

  updateSkids(car, dt) {
    const rx = car.x - Math.cos(car.angle) * 16;
    const ry = car.y - Math.sin(car.angle) * 16;
    if (car.drifting) {
      if (car.skidX !== undefined) {
        this.skidMarks.push({ x1: car.skidX, y1: car.skidY, x2: rx, y2: ry, life: 1 });
        if (this.skidMarks.length > 800) this.skidMarks.splice(0, this.skidMarks.length - 800);
      }
      car.skidX = rx;
      car.skidY = ry;
      this.spawnSmoke(car);
    } else {
      car.skidX = undefined;
      car.skidY = undefined;
    }
    if (car.offTrack && Math.abs(car.speed) > 120 && Math.random() < 0.5) {
      this.spawnDust(car);
    }
  }

  update(dt) {
    this.titleTime += dt;
    if (this.goFlash > 0) this.goFlash -= dt;
    if (this.flashTimer > 0) this.flashTimer -= dt;

    if (this.state === 'title') {
      // Slow orbit over the whole circuit behind the title.
      const cx = 1450 + Math.cos(this.titleTime * 0.07) * 320;
      const cy = 950 + Math.sin(this.titleTime * 0.05) * 200;
      this.camera.x += (cx - this.camera.x) * dt * 0.8;
      this.camera.y += (cy - this.camera.y) * dt * 0.8;
      this.camera.zoom = 0.45;
      if (DEMO_MODE && this.titleTime > 0.8) this.startRace();
      return;
    }

    if (this.state === 'countdown') {
      this.countdownLeft -= dt;
      const step = Math.ceil(this.countdownLeft);
      if (step < this.countdownStep && step >= 1) {
        this.countdownStep = step;
        this.sound.countdownTick(false);
      }
      if (this.countdownLeft <= 0) {
        this.state = 'racing';
        this.goFlash = 0.9;
        this.sound.countdownTick(true);
        const s = this.track.pointAt(this.track.startIndex);
        this.spawnEmberBurst(s.x, s.y);
      }
      return;
    }

    // racing or finished: the cars keep driving.
    if (this.state === 'racing') this.raceTime += dt;
    const playerInput = DEMO_MODE
      ? this.player.aiInput(dt, this.player.progress)
      : this.playerInput();
    this.player.step(dt, playerInput, this.state === 'racing' ? this.raceTime : null, this.player.progress);
    for (const car of this.cars) {
      if (car.isPlayer) continue;
      const input = car.aiInput(dt, this.player.progress);
      car.step(dt, input, this.state === 'racing' ? this.raceTime : null, this.player.progress);
    }
    separateCars(this.cars);
    for (const car of this.cars) this.updateSkids(car, dt);

    // Lap announcements and the finish.
    if (this.state === 'racing') {
      if (this.player.lapTimes.length > this.prevLapCount) {
        this.prevLapCount = this.player.lapTimes.length;
        if (this.player.finished) {
          this.state = 'finished';
          this.sound.fanfare();
          if (this.player.bestLap !== null) {
            if (this.savedBest === null || this.player.bestLap < this.savedBest) {
              this.savedBest = this.player.bestLap;
              saveBestLap(this.player.bestLap);
            }
          }
        } else if (this.player.currentLap() === this.totalLaps && !this.finalLapAnnounced) {
          this.finalLapAnnounced = true;
          this.flashText = 'FINAL LAP';
          this.flashTimer = 1.6;
        } else {
          this.flashText = 'LAP ' + this.player.currentLap();
          this.flashTimer = 1.2;
        }
      }
      this.sound.setEngine(Math.abs(this.player.speed) / 540, true);
      this.sound.setSkid(this.player.drifting ? this.player.slip / 300 : 0);
    }

    // Particles and skid marks age.
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 1 - 1.5 * dt;
      p.vy *= 1 - 1.5 * dt;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.skidMarks.length - 1; i >= 0; i--) {
      this.skidMarks[i].life -= dt * 0.12;
      if (this.skidMarks[i].life <= 0) this.skidMarks.splice(i, 1);
    }

    // Camera follows the player with a little lookahead, easing out at speed.
    const speedFactor = clamp(Math.abs(this.player.speed) / 540, 0, 1);
    const lookX = this.player.x + this.player.vx * 0.22;
    const lookY = this.player.y + this.player.vy * 0.22;
    const ck = 1 - Math.exp(-5 * dt);
    this.camera.x += (lookX - this.camera.x) * ck;
    this.camera.y += (lookY - this.camera.y) * ck;
    this.camera.zoom = 1.02 - speedFactor * 0.14;
    const hw = this.renderer.W / 2 / this.camera.zoom;
    const hh = this.renderer.H / 2 / this.camera.zoom;
    const t = this.track;
    this.camera.x = clamp(this.camera.x, t.layerX + hw - 60, t.layerX + t.layerW - hw + 60);
    this.camera.y = clamp(this.camera.y, t.layerY + hh - 60, t.layerY + t.layerH - hh + 60);
  }

  render() {
    const r = this.renderer;
    r.drawWorld(this.track, this.cars, this.particles, this.skidMarks, this.camera);
    if (this.state === 'title') {
      r.drawTitle(this);
    } else if (this.state === 'countdown') {
      r.drawHUD(this);
      r.drawCountdown(this);
    } else if (this.state === 'racing') {
      r.drawHUD(this);
      if (this.goFlash > 0) r.drawGoFlash();
    } else if (this.state === 'finished') {
      r.drawResults(this);
    }
  }

  loop(ts) {
    const dt = Math.min((ts - this.lastTimestamp) / 1000 || 0.016, 0.05);
    this.lastTimestamp = ts;
    this.update(dt);
    this.render();
    requestAnimationFrame((t) => this.loop(t));
  }

  start() {
    requestAnimationFrame((t) => this.loop(t));
  }
}

const race = new Race();
race.start();

// Small read-only hook for play-testing: never changes the race.
window.__emberline = {
  race,
  state() {
    return {
      state: race.state,
      lap: race.player.currentLap(),
      lapsDone: race.player.lapTimes.length,
      speed: Math.round(race.player.speed),
      progress: Math.round(race.player.progress),
      raceTime: Math.round(race.raceTime * 100) / 100,
      position: race.positionOf(race.player),
      finished: race.player.finished,
      lapTimes: race.player.lapTimes.map((t) => Math.round(t * 100) / 100),
    };
  },
};
