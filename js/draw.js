import { RINGS, OUTER_RADIUS } from './targetSpec.js';
import { computeStats } from './scoring.js';

// Clean top-down drawing of the target with numbered hits and the group centre (blue cross).
export function drawTargetDiagram(canvas, shots) {
  const cw = canvas.clientWidth;
  const ch = canvas.clientHeight;
  if (!cw || !ch) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(ch * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);

  const size = Math.min(cw, ch);
  let extent = OUTER_RADIUS + 8;
  for (const s of shots) extent = Math.max(extent, Math.abs(s.x) + 8, Math.abs(s.y) + 8);
  const k = size / (2 * extent);
  const ox = cw / 2;
  const oy = ch / 2;
  const circle = (x, y, r) => {
    ctx.beginPath();
    ctx.arc(ox + x * k, oy + y * k, r, 0, Math.PI * 2);
  };

  ctx.fillStyle = '#f4f1ea';
  ctx.fillRect(ox - size / 2, oy - size / 2, size, size);
  ctx.fillStyle = '#111';
  circle(0, 0, RINGS[0].radius * k);
  ctx.fill();
  ctx.strokeStyle = '#222';
  ctx.lineWidth = 1;
  for (const ring of RINGS) {
    circle(0, 0, ring.radius * k);
    ctx.stroke();
  }

  ctx.fillStyle = '#666';
  ctx.font = `${Math.max(9, 4 * k)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 1; i < RINGS.length; i++) {
    const r = ((RINGS[i - 1].radius + RINGS[i].radius) / 2) * k;
    ctx.fillText(RINGS[i].score, ox - r, oy);
    ctx.fillText(RINGS[i].score, ox + r, oy);
  }

  const dot = Math.max(6, 2.5 * k);
  ctx.font = `600 ${Math.round(dot * 1.1)}px system-ui, sans-serif`;
  shots.forEach((s, i) => {
    ctx.fillStyle = i === shots.length - 1 ? '#e5383b' : '#f0a500';
    circle(s.x, s.y, dot);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#000';
    ctx.stroke();
    ctx.fillStyle = '#000';
    ctx.fillText(i + 1, ox + s.x * k, oy + s.y * k + 0.5);
  });

  if (shots.length > 1) {
    const { mpi } = computeStats(shots);
    const x = ox + mpi.x * k;
    const y = oy + mpi.y * k;
    const a = dot * 1.4;
    ctx.strokeStyle = '#1e88e5';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x - a, y);
    ctx.lineTo(x + a, y);
    ctx.moveTo(x, y - a);
    ctx.lineTo(x, y + a);
    ctx.stroke();
  }
}
