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

// One point per session on the given style, oldest first, for the History trend:
// { id, date, count, average (score per shot), group (mm, or null when no target has 2 shots) }.
export function trendPoints(sessions, styleId) {
  const style = getStyle(styleId);
  return sessions
    .filter((s) => s.style === style.id && s.shots.length)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((s) => {
      const stats = computeStats(s.shots);
      return { id: s.id, date: s.date, count: stats.count, average: stats.average, group: sessionGroup(s.shots, style) };
    });
}

// One target: the group of all shots. Several targets: the mean of the groups of the targets with 2 or more shots,
// because a group across different aiming points says nothing.
function sessionGroup(shots, style) {
  if (style.targets.length === 1) return shots.length > 1 ? computeStats(shots).group : null;
  const groups = statsByTarget(shots, style.id)
    .filter((row) => row.stats.count > 1)
    .map((row) => row.stats.group);
  return groups.length ? groups.reduce((sum, g) => sum + g, 0) / groups.length : null;
}

// ---------- Shooting modes ----------

// Whether a detected flash becomes a shot. Free shoot: always. Timed: only while a round is on, from Start to its end
// (a shot during the stand-by wait is recorded, as an early one); a flash before Start or after the round is dropped.
export const acceptsShot = (mode, timerState) => mode !== 'timed' || timerState !== 'idle';

// An early shot: fired in a timed round's stand-by wait, before the beep. It scores nothing.
export const isEarly = (shot) => !!shot.timed && shot.t == null;

// What a score box shows for a shot: its points, E for an early shot, M for a miss.
// (An early shot saved before early shots scored nothing still has points, and shows them.)
export const shotMark = (shot) => (shot.score ? String(shot.score) : isEarly(shot) ? 'E' : 'M');

// ---------- Score card ----------

// The page's shots as score-card rows: one row per string, one column per shot.
// columns: the longest string, and at least minColumns. time: the string's last timed shot, or null.
// A string's shots are taken in firing order whatever target they hit, as the page totals do.
export function cardRows(shots, minColumns = 5) {
  const rows = [];
  for (const s of shots) {
    let row = rows[rows.length - 1];
    if (!row || row.string !== s.string) {
      row = { string: s.string, timed: !!s.timed, called: s.called ?? null, scores: [], marks: [], total: 0, time: null };
      rows.push(row);
    }
    row.scores.push(s.score);
    row.marks.push(shotMark(s));
    row.total += s.score;
    if (s.called != null) row.called = s.called;
    if (s.t != null) row.time = s.t;
  }
  return { columns: Math.max(minColumns, ...rows.map((r) => r.scores.length)), rows };
}

// The score boxes shown over the camera for the current string.
// A timed round of five shots or fewer gets one box per shot of the count (null: not fired yet). A longer one, like
// free shoot, shows the latest five with a count of the earlier ones.
// Free fire, a string past its count, or a longer count: the latest `window` shots, with `earlier` counting the ones before.
export function stringBoxes(shots, { timed = false, shotCount = 5, window = 5 } = {}) {
  const scores = shots.map((s) => s.score);
  const all = shots.map(shotMark);
  const total = scores.reduce((sum, v) => sum + v, 0);
  const pad = (list, n) => [...list, ...Array(n - list.length).fill(null)];
  if (timed && shotCount <= window && scores.length <= shotCount) {
    return { boxes: pad(scores, shotCount), marks: pad(all, shotCount), earlier: 0, total };
  }
  const shown = scores.slice(-window);
  return { boxes: pad(shown, window), marks: pad(all.slice(-window), window), earlier: scores.length - shown.length, total };
}
