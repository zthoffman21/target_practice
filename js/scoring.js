import { getStyle, contains } from './targetSpec.js';

// x, y in target mm. Returns { score, target }: score 0 is a miss; target is the index into style.targets
// the shot belongs to (the zone's target, or the nearest target centre for misses and shared zones).
export function scoreShot(x, y, styleId) {
  const style = getStyle(styleId);
  let best = null;
  for (const zone of style.zones) {
    if (!contains(zone, x, y)) continue;
    if (zone.within && !contains(zone.within, x, y)) continue;
    if (!best || zone.score > best.score) best = zone;
  }
  const target = best?.target ?? nearestTarget(style, x, y);
  return { score: best ? best.score : 0, target };
}

export function scoreFor(x, y, styleId) {
  return scoreShot(x, y, styleId).score;
}

function nearestTarget(style, x, y) {
  let index = 0;
  let bestD = Infinity;
  style.targets.forEach(({ center: [cx, cy] }, i) => {
    const d = Math.hypot(x - cx, y - cy);
    if (d < bestD) {
      bestD = d;
      index = i;
    }
  });
  return index;
}

// center: the target's aim point; mpi (group centre) is reported relative to it.
export function computeStats(shots, center = [0, 0]) {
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

  return { count, total, average: total / count, group, mpi: { x: mx - center[0], y: my - center[1] }, meanRadius };
}

// Stats per target, for styles with several targets: [{ index, name, center, stats }] for targets with shots.
export function statsByTarget(shots, styleId) {
  const style = getStyle(styleId);
  return style.targets
    .map((t, index) => {
      const own = shots.filter((s) => s.target === index);
      return { index, name: t.name, center: t.center, stats: computeStats(own, t.center) };
    })
    .filter((row) => row.stats);
}
