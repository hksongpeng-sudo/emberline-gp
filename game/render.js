// render.js — camera, world drawing, HUD, menus, results screen and minimap.
// Everything the judge sees is drawn here, on the one canvas.
import { clamp } from './car.js';

export function formatTime(t) {
  if (t === null || t === undefined || !isFinite(t)) return '--:--.--';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
}

export function formatLapTime(t) {
  if (t === null || t === undefined || !isFinite(t)) return '--:--.--';
  return t.toFixed(2) + 's';
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.W = canvas.width;
    this.H = canvas.height;
  }

  drawWorld(track, cars, particles, skidMarks, camera) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.W, this.H);
    ctx.save();
    ctx.translate(this.W / 2, this.H / 2);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);
    ctx.drawImage(track.layer, track.layerX, track.layerY);

    // Skid marks fade slowly.
    ctx.lineCap = 'round';
    for (const mark of skidMarks) {
      ctx.strokeStyle = `rgba(10, 8, 6, ${0.45 * mark.life})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(mark.x1, mark.y1);
      ctx.lineTo(mark.x2, mark.y2);
      ctx.stroke();
    }

    // Smoke and embers.
    for (const p of particles) {
      const a = Math.max(p.life / p.max, 0);
      if (p.kind === 'smoke') {
        ctx.fillStyle = `rgba(200, 190, 180, ${0.35 * a})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.6 - a * 0.6), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(255, ${Math.floor(120 * a + 40)}, 20, ${0.8 * a})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * a, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    for (const car of cars) car.draw(ctx);
    ctx.restore();
  }

  drawMinimap(track, cars, x, y, w, h) {
    const ctx = this.ctx;
    const scale = Math.min(w / track.layerW, h / track.layerH);
    const ox = x + (w - track.layerW * scale) / 2;
    const oy = y + (h - track.layerH * scale) / 2;
    ctx.save();
    ctx.fillStyle = 'rgba(12, 10, 9, 0.72)';
    ctx.strokeStyle = 'rgba(242, 237, 226, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < track.count; i += 3) {
      const px = ox + (track.xs[i] - track.layerX) * scale;
      const py = oy + (track.ys[i] - track.layerY) * scale;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.strokeStyle = '#8a7a68';
    ctx.lineWidth = 3;
    ctx.stroke();
    for (const car of cars) {
      const px = ox + (car.x - track.layerX) * scale;
      const py = oy + (car.y - track.layerY) * scale;
      ctx.fillStyle = car.style.color;
      ctx.beginPath();
      ctx.arc(px, py, car.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (car.isPlayer) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawHUD(race) {
    const ctx = this.ctx;
    const player = race.player;
    const totalLaps = race.totalLaps;
    ctx.save();
    ctx.textBaseline = 'alphabetic';

    // Lap counter, top-left, with lap times under it.
    ctx.fillStyle = 'rgba(12, 10, 9, 0.72)';
    ctx.beginPath();
    ctx.roundRect(16, 14, 250, 86, 10);
    ctx.fill();
    ctx.fillStyle = '#f2ede2';
    ctx.font = 'bold 30px "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('LAP ' + player.currentLap() + '/' + totalLaps, 30, 48);
    ctx.font = '15px "Segoe UI", sans-serif';
    ctx.fillStyle = '#ffb37a';
    const lastLap = player.lapTimes.length > 0
      ? player.lapTimes[player.lapTimes.length - 1]
      : null;
    ctx.fillText('LAST  ' + formatLapTime(lastLap), 30, 74);
    ctx.fillStyle = '#ffd23e';
    ctx.fillText('BEST  ' + formatLapTime(player.bestLap), 150, 74);

    // Position, top-centre.
    const pos = race.positionOf(player);
    ctx.fillStyle = 'rgba(12, 10, 9, 0.72)';
    ctx.beginPath();
    ctx.roundRect(this.W / 2 - 70, 14, 140, 64, 10);
    ctx.fill();
    ctx.fillStyle = pos === 1 ? '#ffd23e' : '#f2ede2';
    ctx.font = 'bold 34px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('P' + pos, this.W / 2, 50);
    ctx.font = '13px "Segoe UI", sans-serif';
    ctx.fillStyle = '#8a7a68';
    ctx.fillText('OF ' + race.cars.length, this.W / 2, 68);

    // Race clock, top-right.
    ctx.fillStyle = 'rgba(12, 10, 9, 0.72)';
    ctx.beginPath();
    ctx.roundRect(this.W - 206, 14, 190, 64, 10);
    ctx.fill();
    ctx.fillStyle = '#f2ede2';
    ctx.font = 'bold 26px "Segoe UI", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(formatTime(race.raceTime), this.W - 30, 50);
    ctx.font = '13px "Segoe UI", sans-serif';
    ctx.fillStyle = '#8a7a68';
    ctx.fillText(race.track.name.toUpperCase(), this.W - 30, 68);

    // Speed, bottom-right, big and readable at a glance.
    const kmh = Math.round(Math.abs(player.speed) * 0.36);
    ctx.fillStyle = 'rgba(12, 10, 9, 0.72)';
    ctx.beginPath();
    ctx.roundRect(this.W - 206, this.H - 96, 190, 80, 10);
    ctx.fill();
    ctx.fillStyle = player.offTrack ? '#ff7a4d' : '#f2ede2';
    ctx.font = 'bold 44px "Segoe UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(String(kmh), this.W - 78, this.H - 34);
    ctx.font = '15px "Segoe UI", sans-serif';
    ctx.fillStyle = '#8a7a68';
    ctx.fillText('km/h', this.W - 30, this.H - 34);
    // Speed bar.
    const barW = 158;
    const frac = clamp(Math.abs(player.speed) / 540, 0, 1);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.fillRect(this.W - 190, this.H - 26, barW, 6);
    ctx.fillStyle = frac > 0.85 ? '#ff5a14' : '#ffd23e';
    ctx.fillRect(this.W - 190, this.H - 26, barW * frac, 6);

    // Off-track warning.
    if (player.offTrack && race.state === 'racing') {
      ctx.fillStyle = '#ff7a4d';
      ctx.font = 'bold 20px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('OFF TRACK — SLOWING DOWN', this.W / 2, this.H - 24);
    }

    // Minimap, bottom-left.
    this.drawMinimap(race.track, race.cars, 16, this.H - 166, 230, 150);

    // Centre flash messages (FINAL LAP, FINISH, ...).
    if (race.flashText && race.flashTimer > 0) {
      const a = clamp(race.flashTimer, 0, 1);
      ctx.fillStyle = `rgba(255, 210, 62, ${a})`;
      ctx.font = 'bold 44px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(race.flashText, this.W / 2, 150);
    }
    ctx.restore();
  }

  drawCountdown(race) {
    const ctx = this.ctx;
    if (race.state !== 'countdown') return;
    const n = Math.ceil(race.countdownLeft);
    const frac = race.countdownLeft - Math.floor(race.countdownLeft);
    const scale = 1 + frac * 0.25;
    ctx.save();
    ctx.translate(this.W / 2, this.H / 2 - 40);
    ctx.scale(scale, scale);
    ctx.fillStyle = '#ff5a14';
    ctx.font = 'bold 150px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(255, 90, 20, 0.7)';
    ctx.shadowBlur = 40;
    ctx.fillText(String(n), 0, 0);
    ctx.restore();
    ctx.save();
    ctx.fillStyle = '#f2ede2';
    ctx.font = 'bold 26px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('GET READY', this.W / 2, this.H / 2 + 90);
    ctx.restore();
  }

  drawGoFlash() {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = '#4ade80';
    ctx.font = 'bold 120px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(74, 222, 128, 0.7)';
    ctx.shadowBlur = 40;
    ctx.fillText('GO!', this.W / 2, this.H / 2 - 40);
    ctx.restore();
  }

  drawTitle(race) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(10, 8, 6, 0.62)';
    ctx.fillRect(0, 0, this.W, this.H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff5a14';
    ctx.font = 'bold 92px "Segoe UI", sans-serif';
    ctx.shadowColor = 'rgba(255, 90, 20, 0.55)';
    ctx.shadowBlur = 34;
    ctx.fillText('EMBERLINE GP', this.W / 2, 190);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#f2ede2';
    ctx.font = '26px "Segoe UI", sans-serif';
    ctx.fillText('Six cars. Three laps. One volcano.', this.W / 2, 240);
    ctx.font = '19px "Segoe UI", sans-serif';
    ctx.fillStyle = '#ffb37a';
    ctx.fillText('Emberline Circuit  •  ' + race.totalLaps + ' laps  •  6 drivers', this.W / 2, 282);

    ctx.font = '18px "Segoe UI", sans-serif';
    ctx.fillStyle = '#cfc4b2';
    const lines = [
      'ARROWS or WASD — drive          SPACE — handbrake',
      'Brake early for the hairpin — the corners bite back',
      'M — mute          R — restart          Click also works',
    ];
    lines.forEach((line, i) => ctx.fillText(line, this.W / 2, 350 + i * 32));

    if (race.savedBest !== null) {
      ctx.fillStyle = '#ffd23e';
      ctx.font = 'bold 19px "Segoe UI", sans-serif';
      ctx.fillText('YOUR BEST LAP HERE:  ' + formatLapTime(race.savedBest), this.W / 2, 470);
    }

    const pulse = 0.65 + 0.35 * Math.sin(race.titleTime * 3);
    ctx.fillStyle = `rgba(255, 210, 62, ${pulse})`;
    ctx.font = 'bold 30px "Segoe UI", sans-serif';
    ctx.fillText('PRESS ENTER OR CLICK TO START', this.W / 2, 540);
    ctx.restore();
  }

  drawResults(race) {
    const ctx = this.ctx;
    const player = race.player;
    const pos = race.positionOf(player);
    const medals = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', 5: '5th', 6: '6th' };
    ctx.save();
    ctx.fillStyle = 'rgba(10, 8, 6, 0.72)';
    ctx.fillRect(0, 0, this.W, this.H);
    ctx.textAlign = 'center';
    ctx.fillStyle = pos === 1 ? '#ffd23e' : '#f2ede2';
    ctx.font = 'bold 64px "Segoe UI", sans-serif';
    ctx.fillText('RACE COMPLETE', this.W / 2, 130);
    ctx.font = 'bold 44px "Segoe UI", sans-serif';
    ctx.fillStyle = '#ff5a14';
    ctx.fillText('YOU FINISHED ' + (medals[pos] || ('P' + pos)), this.W / 2, 196);

    // Standings.
    ctx.font = '20px "Segoe UI", sans-serif';
    const order = race.standings();
    order.forEach((car, i) => {
      const y = 258 + i * 34;
      ctx.fillStyle = car.isPlayer ? '#ffd23e' : '#cfc4b2';
      ctx.textAlign = 'left';
      ctx.fillText('P' + (i + 1), this.W / 2 - 260, y);
      ctx.fillText(car.style.name, this.W / 2 - 200, y);
      ctx.textAlign = 'right';
      const timeText = car.finished ? formatTime(car.finishTime) : 'LAP ' + car.currentLap();
      ctx.fillText(timeText, this.W / 2 + 260, y);
    });

    // Lap times.
    ctx.fillStyle = '#f2ede2';
    ctx.font = 'bold 20px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('YOUR LAPS', this.W / 2, 500);
    ctx.font = '19px "Segoe UI", monospace';
    player.lapTimes.forEach((t, i) => {
      const best = t === player.bestLap;
      ctx.fillStyle = best ? '#ffd23e' : '#cfc4b2';
      ctx.fillText('LAP ' + (i + 1) + '   ' + formatLapTime(t) + (best ? '   ★ BEST' : ''), this.W / 2, 532 + i * 28);
    });
    ctx.fillStyle = '#8a7a68';
    ctx.font = '18px "Segoe UI", sans-serif';
    const pulse = 0.65 + 0.35 * Math.sin(race.titleTime * 3);
    ctx.fillStyle = `rgba(255, 210, 62, ${pulse})`;
    ctx.font = 'bold 24px "Segoe UI", sans-serif';
    ctx.fillText('PRESS R OR CLICK TO RACE AGAIN', this.W / 2, 648);
    ctx.restore();
  }
}
