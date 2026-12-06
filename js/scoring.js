import { RINGS } from './targetSpec.js';

// x, y in target mm. 0 means a miss.
export function scoreFor(x, y) {
  const r = Math.hypot(x, y);
  const ring = RINGS.find((ring) => r <= ring.radius);
  return ring ? ring.score : 0;
}

export function computeStats(shots) {
  const count = shots.length;
  if (!count) return null;
  let total = 0;
  let mx = 0;
  let my = 0;
  for (const s of shots) {
    total += s.score;
    mx += s.x;
    my += s.y;
  }
  mx /= count;
  my /= count;

  let group = 0;
  for (let i = 0; i < count; i++) {
    for (let j = i + 1; j < count; j++) {
      group = Math.max(group, Math.hypot(shots[i].x - shots[j].x, shots[i].y - shots[j].y));
    }
  }
  const meanRadius = shots.reduce((sum, s) => sum + Math.hypot(s.x - mx, s.y - my), 0) / count;

  return { count, total, average: total / count, group, mpi: { x: mx, y: my }, meanRadius };
}
