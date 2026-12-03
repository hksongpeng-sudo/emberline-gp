// track.js — Emberline Circuit: centreline geometry, static paint layer, queries.
// The track is a closed Catmull-Rom loop sampled into a dense polyline. Every
// lookup (nearest sample, curvature ahead, off-track test) runs on that polyline.
const CONTROL_POINTS = [
  [500, 1300], [950, 1480], [1500, 1500], [2050, 1440], [2400, 1240],
  [2520, 950], [2380, 700], [2100, 560], [1750, 470], [1400, 430],
  [1080, 500], [850, 700], [700, 950], [780, 1180], [620, 1380], [420, 1420],
];

const SAMPLES_PER_SEGMENT = 24;
const TRACK_HALF_WIDTH = 62;

function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    (2 * p1)
    + (-p0 + p2) * t
    + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
    + (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

function sampleCentreline(points, perSegment) {
  const xs = [];
  const ys = [];
  const n = points.length;
  for (let s = 0; s < n; s++) {
    const p0 = points[(s - 1 + n) % n];
    const p1 = points[s];
    const p2 = points[(s + 1) % n];
    const p3 = points[(s + 2) % n];
    for (let k = 0; k < perSegment; k++) {
      const t = k / perSegment;
      xs.push(catmullRom(p0[0], p1[0], p2[0], p3[0], t));
      ys.push(catmullRom(p0[1], p1[1], p2[1], p3[1], t));
    }
  }
  return { xs, ys };
}

function tracePath(ctx, xs, ys) {
  ctx.beginPath();
  ctx.moveTo(xs[0], ys[0]);
  for (let i = 1; i < xs.length; i++) ctx.lineTo(xs[i], ys[i]);
  ctx.closePath();
}

export function buildTrack() {
  const { xs, ys } = sampleCentreline(CONTROL_POINTS, SAMPLES_PER_SEGMENT);
  const count = xs.length;
  const angles = new Array(count);
  const curvature = new Array(count);
  const cumLen = new Array(count);
  let totalLength = 0;
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    angles[i] = Math.atan2(ys[j] - ys[i], xs[j] - xs[i]);
    cumLen[i] = totalLength;
    totalLength += Math.hypot(xs[j] - xs[i], ys[j] - ys[i]);
  }
  for (let i = 0; i < count; i++) {
    const prev = (i - 1 + count) % count;
    const next = (i + 1) % count;
    let d = angles[next] - angles[prev];
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const seg = Math.hypot(xs[next] - xs[i], ys[next] - ys[i])
      + Math.hypot(xs[i] - xs[prev], ys[i] - ys[prev]);
    curvature[i] = d / Math.max(seg, 0.001);
  }

  // Start/finish sits on the long bottom straight, near control point (1500, 1500).
  let startIndex = 0;
  let startBest = Infinity;
  for (let i = 0; i < count; i++) {
    const d = Math.hypot(xs[i] - 1500, ys[i] - 1500);
    if (d < startBest) { startBest = d; startIndex = i; }
  }

  const track = {
    name: 'Emberline Circuit',
    xs, ys, angles, curvature, cumLen,
    count, totalLength,
    halfWidth: TRACK_HALF_WIDTH,
    startIndex,
    defaultLaps: 3,
    layer: null,
    layerX: 0,
    layerY: 0,
    layerW: 0,
    layerH: 0,

    pointAt(i) {
      const k = ((i % count) + count) % count;
      return { x: xs[k], y: ys[k], angle: angles[k] };
    },

    nearest(x, y, hint) {
      const n = count;
      let best = -1;
      let bestD = Infinity;
      const scan = (i) => {
        const dx = x - xs[i];
        const dy = y - ys[i];
        const d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = i; }
      };
      if (typeof hint === 'number' && hint >= 0) {
        for (let k = -64; k <= 64; k++) scan((hint + k + n) % n);
      } else {
        for (let i = 0; i < n; i++) scan(i);
      }
      const i = best;
      const tx = Math.cos(angles[i]);
      const ty = Math.sin(angles[i]);
      const lateral = tx * (y - ys[i]) - ty * (x - xs[i]);
      return { index: i, dist: Math.sqrt(bestD), lateral };
    },

    curvatureAhead(index, ahead) {
      let worst = 0;
      for (let k = 0; k < ahead; k++) {
        const c = Math.abs(curvature[(index + k) % count]);
        if (c > worst) worst = c;
      }
      return worst;
    },

    gridSlot(slot) {
      const row = Math.floor(slot / 2);
      const col = slot % 2;
      const idx = startIndex - 12 - row * 18;
      const p = this.pointAt(idx);
      const px = Math.cos(p.angle + Math.PI / 2);
      const py = Math.sin(p.angle + Math.PI / 2);
      const side = col === 0 ? -30 : 30;
      return { x: p.x + px * side, y: p.y + py * side, angle: p.angle };
    },
  };

  paintStaticLayer(track);
  return track;
}

function paintStaticLayer(track) {
  const { xs, ys, count } = track;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < count; i++) {
    if (xs[i] < minX) minX = xs[i];
    if (ys[i] < minY) minY = ys[i];
    if (xs[i] > maxX) maxX = xs[i];
    if (ys[i] > maxY) maxY = ys[i];
  }
  const margin = 260;
  const ox = Math.floor(minX - margin);
  const oy = Math.floor(minY - margin);
  const w = Math.ceil(maxX - minX + margin * 2);
  const h = Math.ceil(maxY - minY + margin * 2);
  const layer = document.createElement('canvas');
  layer.width = w;
  layer.height = h;
  const ctx = layer.getContext('2d');
  ctx.translate(-ox, -oy);

  // Ash plain ground.
  const ground = ctx.createLinearGradient(0, oy, 0, oy + h);
  ground.addColorStop(0, '#241b13');
  ground.addColorStop(0.55, '#1d1610');
  ground.addColorStop(1, '#241a12');
  ctx.fillStyle = ground;
  ctx.fillRect(ox, oy, w, h);

  // Ash speckle, deterministic so the picture never changes between runs.
  const rng = mulberry32(20261203);
  for (let i = 0; i < 2600; i++) {
    const x = ox + rng() * w;
    const y = oy + rng() * h;
    const r = 1 + rng() * 2.4;
    ctx.fillStyle = rng() < 0.5 ? 'rgba(255, 120, 40, 0.05)' : 'rgba(0, 0, 0, 0.16)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Glowing ember cracks in the infield.
  ctx.lineCap = 'round';
  for (let i = 0; i < 14; i++) {
    let x = ox + 200 + rng() * (w - 400);
    let y = oy + 200 + rng() * (h - 400);
    const near = track.nearest(x, y, -1);
    if (near.dist < track.halfWidth + 130) continue;
    ctx.strokeStyle = 'rgba(255, 96, 20, 0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      x += (rng() - 0.5) * 90;
      y += (rng() - 0.5) * 90;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Basalt rocks clear of the racing line.
  for (let i = 0; i < 46; i++) {
    const x = ox + 120 + rng() * (w - 240);
    const y = oy + 120 + rng() * (h - 240);
    const near = track.nearest(x, y, -1);
    if (near.dist < track.halfWidth + 90) continue;
    const r = 8 + rng() * 22;
    ctx.fillStyle = '#100d0a';
    ctx.beginPath();
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      const rr = r * (0.7 + rng() * 0.5);
      const px = x + Math.cos(a) * rr;
      const py = y + Math.sin(a) * rr;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.beginPath();
    ctx.arc(x - r * 0.25, y - r * 0.3, r * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }

  // Runoff, asphalt, edge lines, centre dashes.
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  tracePath(ctx, xs, ys);
  ctx.strokeStyle = '#33291d';
  ctx.lineWidth = track.halfWidth * 2 + 96;
  ctx.stroke();
  tracePath(ctx, xs, ys);
  ctx.strokeStyle = '#f2ede2';
  ctx.lineWidth = track.halfWidth * 2 + 4;
  ctx.stroke();
  tracePath(ctx, xs, ys);
  ctx.strokeStyle = '#2e2a28';
  ctx.lineWidth = track.halfWidth * 2 - 6;
  ctx.stroke();
  tracePath(ctx, xs, ys);
  ctx.strokeStyle = '#38332e';
  ctx.lineWidth = track.halfWidth * 2 - 22;
  ctx.stroke();
  tracePath(ctx, xs, ys);
  ctx.strokeStyle = 'rgba(216, 205, 184, 0.45)';
  ctx.lineWidth = 3;
  ctx.setLineDash([26, 34]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Red/white curbs on the outside of the corners.
  for (let i = 0; i < count; i++) {
    if (Math.abs(track.curvature[i]) < 0.0016) continue;
    if (i % 2 !== 0) continue;
    const p = track.pointAt(i);
    const nx = Math.cos(p.angle + Math.PI / 2);
    const ny = Math.sin(p.angle + Math.PI / 2);
    const side = track.curvature[i] > 0 ? 1 : -1;
    const ex = p.x + nx * side * (track.halfWidth + 2);
    const ey = p.y + ny * side * (track.halfWidth + 2);
    ctx.strokeStyle = (Math.floor(i / 2) % 2 === 0) ? '#c93326' : '#e8e2d4';
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.moveTo(ex - nx * side * 6, ey - ny * side * 6);
    ctx.lineTo(ex + nx * side * 7, ey + ny * side * 7);
    ctx.stroke();
  }

  // Start/finish chequered band.
  const s = track.pointAt(track.startIndex);
  const sx = Math.cos(s.angle + Math.PI / 2);
  const sy = Math.sin(s.angle + Math.PI / 2);
  const cols = 8;
  const rows = 2;
  const cellW = (track.halfWidth * 2) / cols;
  const cellH = 9;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f2ede2' : '#141210';
      const bx = s.x + sx * (-track.halfWidth + c * cellW) - Math.cos(s.angle) * (r * cellH);
      const by = s.y + sy * (-track.halfWidth + c * cellW) - Math.sin(s.angle) * (r * cellH);
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(s.angle);
      ctx.fillRect(0, 0, cellW + 1, cellH + 1);
      ctx.restore();
    }
  }

  // Start gantry with the circuit name.
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(s.angle);
  ctx.fillStyle = '#141210';
  ctx.fillRect(-8, -track.halfWidth - 26, 16, 26);
  ctx.fillRect(-8, track.halfWidth, 16, 26);
  ctx.fillStyle = '#ff5a14';
  ctx.fillRect(-8, -track.halfWidth - 26, 16, 10);
  ctx.fillStyle = '#f2ede2';
  ctx.font = 'bold 15px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('EMBERLINE', 0, -track.halfWidth - 14);
  ctx.restore();

  // Corner names, painted on the asphalt.
  paintCornerName(ctx, track, 'ASH STRAIGHT', 1500, 1500, 0.5);
  paintCornerName(ctx, track, 'HAIRPIN', 700, 950, 0.5);
  paintCornerName(ctx, track, 'EMBER ESSES', 1750, 470, 0.42);

  // Tyre stacks guarding the hairpin.
  const hair = track.nearest(700, 950, -1);
  for (let k = 0; k < 5; k++) {
    const p = track.pointAt(hair.index + 6 + k * 4);
    const nx = Math.cos(p.angle + Math.PI / 2);
    const ny = Math.sin(p.angle + Math.PI / 2);
    drawTyreStack(ctx, p.x + nx * (track.halfWidth + 26), p.y + ny * (track.halfWidth + 26));
  }

  track.layer = layer;
  track.layerX = ox;
  track.layerY = oy;
  track.layerW = w;
  track.layerH = h;
}

function paintCornerName(ctx, track, text, x, y, alpha) {
  const near = track.nearest(x, y, -1);
  const p = track.pointAt(near.index);
  let angle = p.angle;
  if (Math.cos(angle) < 0) angle += Math.PI;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(angle);
  ctx.fillStyle = `rgba(242, 237, 226, ${alpha})`;
  ctx.font = 'bold 26px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function drawTyreStack(ctx, x, y) {
  for (let k = 0; k < 3; k++) {
    ctx.fillStyle = k % 2 === 0 ? '#17161a' : '#1e1c20';
    ctx.beginPath();
    ctx.arc(x, y - k * 7, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3a363e';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}
