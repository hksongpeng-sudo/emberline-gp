// car.js — car physics, AI rivals, car painting, and car-to-car separation.
// One Car class serves the player and the AI: the only difference is where the
// input comes from (keyboard in race.js, the racing line here).
export const PLAYER_STYLE = { name: 'YOU', color: '#ff6a1a', dark: '#9a3412', number: '07' };

export const RIVALS = [
  { name: 'VEX', color: '#9b6bff', dark: '#5b34b8', number: '11' },
  { name: 'JUNO', color: '#2dd4bf', dark: '#0f766e', number: '23' },
  { name: 'MARLOW', color: '#facc15', dark: '#a16207', number: '44' },
  { name: 'SABLE', color: '#e8e2d4', dark: '#78716c', number: '56' },
  { name: 'KIP', color: '#4ade80', dark: '#166534', number: '88' },
];

const MAX_SPEED = 540;
const MAX_REVERSE = 170;

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function normAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class Car {
  constructor(style, track, isPlayer) {
    this.style = style;
    this.track = track;
    this.isPlayer = isPlayer;
    this.x = 0;
    this.y = 0;
    this.angle = 0;
    this.speed = 0;
    this.vx = 0;
    this.vy = 0;
    this.slip = 0;
    this.drifting = false;
    this.offTrack = false;
    this.progress = 0;
    this.distance = 0;
    this.lineOffset = 0;
    this.lastIndex = 0;
    this.nearIndex = 0;
    this.nearDist = 0;
    this.lapStartTime = 0;
    this.lapTimes = [];
    this.bestLap = null;
    this.finished = false;
    this.finishTime = null;
    this.aiOffset = 0;
    this.aiOffsetTarget = 0;
    this.aiRetargetTimer = 0;
    this.stuckTimer = 0;
    this.totalLaps = track.defaultLaps;
  }

  reset(slot, totalLaps) {
    const spot = this.track.gridSlot(slot);
    this.totalLaps = totalLaps;
    this.x = spot.x;
    this.y = spot.y;
    this.angle = spot.angle;
    this.speed = 0;
    this.vx = 0;
    this.vy = 0;
    this.slip = 0;
    this.drifting = false;
    this.offTrack = false;
    const near = this.track.nearest(this.x, this.y, -1);
    this.lastIndex = near.index;
    this.nearIndex = near.index;
    this.nearDist = near.dist;
    const n = this.track.count;
    this.lineOffset = (this.track.startIndex - near.index + n) % n;
    this.progress = -this.lineOffset;
    this.distance = 0;
    this.lapStartTime = 0;
    this.lapTimes = [];
    this.bestLap = null;
    this.finished = false;
    this.finishTime = null;
    this.aiOffset = (slot % 2 === 0 ? -26 : 26);
    this.aiOffsetTarget = this.aiOffset;
    this.aiRetargetTimer = 2 + slot;
    this.stuckTimer = 0;
  }

  currentLap() {
    if (this.progress < 0) return 1;
    return Math.min(Math.floor(this.progress / this.track.count) + 1, this.totalLaps);
  }

  step(dt, input, raceTime, playerProgress) {
    const track = this.track;
    // --- longitudinal speed ---
    const topSpeed = this.offTrack ? 250 : MAX_SPEED;
    if (input.throttle > 0) this.speed += 470 * input.throttle * dt;
    if (input.brake) {
      if (this.speed > 20) this.speed -= 820 * dt;
      else this.speed -= 300 * dt;
    }
    if (input.throttle <= 0 && !input.brake) {
      this.speed -= Math.sign(this.speed) * 120 * dt;
    }
    this.speed -= this.speed * 0.12 * dt;
    if (this.offTrack) this.speed -= this.speed * 0.9 * dt;
    this.speed = clamp(this.speed, -MAX_REVERSE, topSpeed);
    if (Math.abs(this.speed) < 4 && input.throttle <= 0 && !input.brake) this.speed = 0;

    // --- steering ---
    const speedFactor = Math.min(Math.abs(this.speed) / MAX_SPEED, 1);
    let turnRate = 3.0 * (0.45 + 0.55 * (1 - speedFactor * 0.55));
    if (input.handbrake) turnRate *= 1.35;
    const steerAuthority = Math.min(1, Math.abs(this.speed) / 60 + 0.15);
    this.angle += input.steer * turnRate * dt * (this.speed >= 0 ? 1 : -1) * steerAuthority;
    this.angle = normAngle(this.angle);

    // --- velocity follows the heading, with a slide that decays by grip ---
    const fx = Math.cos(this.angle);
    const fy = Math.sin(this.angle);
    const desiredVx = fx * this.speed;
    const desiredVy = fy * this.speed;
    const grip = input.handbrake ? 2.2 : (this.offTrack ? 4.0 : 8.0);
    const k = 1 - Math.exp(-grip * dt);
    this.vx += (desiredVx - this.vx) * k;
    this.vy += (desiredVy - this.vy) * k;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.slip = Math.hypot(this.vx - desiredVx, this.vy - desiredVy);
    this.drifting = this.slip > 60 && Math.abs(this.speed) > 200;

    // --- progress along the centreline ---
    const prevProgress = this.progress;
    const near = track.nearest(this.x, this.y, this.lastIndex);
    let delta = near.index - this.lastIndex;
    const n = track.count;
    if (delta > n / 2) delta -= n;
    if (delta < -n / 2) delta += n;
    if (Math.abs(delta) < 40) {
      this.lastIndex = near.index;
      this.distance += delta;
      this.progress = this.distance - this.lineOffset;
    } else {
      this.lastIndex = near.index;
    }
    this.nearIndex = near.index;
    this.nearDist = near.dist;
    this.offTrack = Math.abs(near.lateral) > track.halfWidth - 6;

    // --- lap crossings and finish ---
    if (!this.finished && raceTime !== null) {
      const prevLapMark = Math.floor(prevProgress / n);
      const newLapMark = Math.floor(this.progress / n);
      if (newLapMark > prevLapMark && this.progress > 0) {
        const lapTime = raceTime - this.lapStartTime;
        this.lapTimes.push(lapTime);
        if (this.bestLap === null || lapTime < this.bestLap) this.bestLap = lapTime;
        this.lapStartTime = raceTime;
        if (newLapMark >= this.totalLaps) {
          this.finished = true;
          this.finishTime = raceTime;
        }
      }
    }

    // --- stuck or beached: put the car back on the line ---
    if (Math.abs(this.speed) < 6 && (input.throttle > 0 || this.isPlayer)) {
      this.stuckTimer += dt;
    } else {
      this.stuckTimer = 0;
    }
    if (this.stuckTimer > 3 || near.dist > 520) {
      const p = track.pointAt(near.index);
      this.x = p.x;
      this.y = p.y;
      this.angle = p.angle;
      this.speed = 0;
      this.vx = 0;
      this.vy = 0;
      this.lastIndex = near.index;
      this.stuckTimer = 0;
    }
  }

  aiInput(dt, playerProgress) {
    const track = this.track;
    this.aiRetargetTimer -= dt;
    if (this.aiRetargetTimer <= 0) {
      this.aiRetargetTimer = 3 + Math.random() * 4;
      this.aiOffsetTarget = (Math.random() - 0.5) * 64;
    }
    this.aiOffset += (this.aiOffsetTarget - this.aiOffset) * dt * 0.4;

    const lookAhead = 60 + Math.abs(this.speed) * 0.55;
    const stepPx = track.totalLength / track.count;
    const aheadIdx = this.nearIndex + Math.max(3, Math.round(lookAhead / stepPx));
    const target = track.pointAt(aheadIdx);
    const nx = Math.cos(target.angle + Math.PI / 2);
    const ny = Math.sin(target.angle + Math.PI / 2);
    const tx = target.x + nx * this.aiOffset;
    const ty = target.y + ny * this.aiOffset;
    const desired = Math.atan2(ty - this.y, tx - this.x);
    const steer = clamp(normAngle(desired - this.angle) * 2.2, -1, 1);

    const curve = track.curvatureAhead(this.nearIndex, 26);
    let targetSpeed = MAX_SPEED;
    if (curve > 0.006) targetSpeed = 290;
    else if (curve > 0.003) targetSpeed = 370;
    else if (curve > 0.0015) targetSpeed = 460;
    if (this.offTrack) targetSpeed = Math.min(targetSpeed, 240);

    // Rubber band: the field stays close for the whole race.
    const gap = playerProgress - this.progress;
    targetSpeed *= clamp(1 + gap * 0.00012, 0.9, 1.1);

    return {
      throttle: this.speed < targetSpeed ? 1 : 0,
      brake: this.speed > targetSpeed + 45,
      steer,
      handbrake: false,
    };
  }

  draw(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.angle);
    // Soft shadow.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(1, 3, 24, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    // Wheels.
    ctx.fillStyle = '#0c0b0d';
    ctx.fillRect(12, -14, 9, 6);
    ctx.fillRect(12, 8, 9, 6);
    ctx.fillRect(-16, -14, 9, 6);
    ctx.fillRect(-16, 8, 9, 6);
    // Rear wing and front wing.
    ctx.fillStyle = this.style.dark;
    ctx.fillRect(-25, -14, 5, 28);
    ctx.fillRect(20, -14, 4, 28);
    // Body: a long nose, a wide middle, a tapered tail.
    ctx.fillStyle = this.style.color;
    ctx.beginPath();
    ctx.moveTo(23, -7);
    ctx.lineTo(10, -11);
    ctx.lineTo(-14, -11);
    ctx.lineTo(-21, -7);
    ctx.lineTo(-21, 7);
    ctx.lineTo(-14, 11);
    ctx.lineTo(10, 11);
    ctx.lineTo(23, 7);
    ctx.closePath();
    ctx.fill();
    // Nose stripe and engine cover.
    ctx.fillStyle = this.style.dark;
    ctx.fillRect(12, -3, 10, 6);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.font = 'bold 9px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.style.number, -8, 0);
    // Cockpit and helmet.
    ctx.fillStyle = '#141210';
    ctx.beginPath();
    ctx.ellipse(1, 0, 8, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath();
    ctx.arc(2, 0, 3, 0, Math.PI * 2);
    ctx.fill();
    // Headlights.
    ctx.fillStyle = 'rgba(255, 240, 180, 0.9)';
    ctx.fillRect(22, -6, 2, 3);
    ctx.fillRect(22, 3, 2, 3);
    ctx.restore();
  }
}

export function separateCars(cars) {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = 36;
      if (d > 0.01 && d < min) {
        const push = (min - d) / 2;
        const nx = dx / d;
        const ny = dy / d;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
      }
    }
  }
}
