// All target geometry is in millimetres. Origin is the sheet centre, +x right, +y down.
// target.html prints from these numbers and scoring reads them, so they always agree.

export const PAPER = { width: 215.9, height: 279.4 }; // US Letter

export const ANCHOR_SIZE = 20;

// Anchor square centres, in the order the user taps them during calibration. Shared by every style.
export const ANCHORS = [[-80, -110], [80, -110], [80, 110], [-80, 110]];
export const ANCHOR_NAMES = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];

// Round target scoring rings, innermost first. 10 ring is 22 mm across, each ring adds 11 mm of radius.
export const RINGS = [10, 9, 8, 7, 6, 5].map((score, i) => ({ score, radius: 11 * (i + 1) }));
export const OUTER_RADIUS = RINGS[RINGS.length - 1].radius;

// ---------- Shapes ----------
// circle {cx, cy, r} | ellipse {cx, cy, rx, ry} | oval {cx, cy, rx, ry, n} | stadium {cx, cy, w, h} | polygon {points}
// A stadium is a rectangle with semicircular top and bottom (corner radius = w / 2), like silhouette scoring rings.
// An oval is a superellipse: n = 2 is an ellipse, larger n gives fuller, flatter sides (like a match target).

const circle = (cx, cy, r) => ({ shape: 'circle', cx, cy, r });
const oval = (cx, cy, rx, ry, n) => ({ shape: 'oval', cx, cy, rx, ry, n });
const stadium = (cx, cy, w, h) => {
  // The printed <rect rx=w/2> only matches contains() when the caps fit: keep h >= w.
  if (h < w) throw new Error(`stadium needs h >= w (got ${w}×${h})`);
  return { shape: 'stadium', cx, cy, w, h };
};
const polygon = (points) => ({ shape: 'polygon', points });

export function contains(s, x, y) {
  switch (s.shape) {
    case 'circle':
      return Math.hypot(x - s.cx, y - s.cy) <= s.r;
    case 'ellipse':
      return ((x - s.cx) / s.rx) ** 2 + ((y - s.cy) / s.ry) ** 2 <= 1;
    case 'oval':
      return Math.abs((x - s.cx) / s.rx) ** s.n + Math.abs((y - s.cy) / s.ry) ** s.n <= 1;
    case 'stadium': {
      const r = s.w / 2;
      const dy = Math.max(Math.abs(y - s.cy) - (s.h / 2 - r), 0);
      return Math.hypot(x - s.cx, dy) <= r;
    }
    case 'polygon':
      return pointInPolygon(x, y, s.points);
  }
  return false;
}

// Boundary as a closed list of points (for the camera overlay, the diagram and geometry checks).
export function outline(s, steps = 72) {
  switch (s.shape) {
    case 'circle':
      return arc(s.cx, s.cy, s.r, s.r, 0, 2 * Math.PI, steps);
    case 'ellipse':
      return arc(s.cx, s.cy, s.rx, s.ry, 0, 2 * Math.PI, steps);
    case 'oval': {
      const e = 2 / s.n;
      const pow = (v) => Math.sign(v) * Math.abs(v) ** e;
      return arc(0, 0, 1, 1, 0, 2 * Math.PI, steps).map(([c, d]) => [s.cx + s.rx * pow(c), s.cy + s.ry * pow(d)]);
    }
    case 'stadium': {
      const r = s.w / 2;
      const k = s.h / 2 - r; // half-length of the straight sides
      const half = Math.max(2, Math.round(steps / 2));
      return [
        ...arc(s.cx, s.cy + k, r, r, 0, Math.PI, half), // bottom cap, right → left
        [s.cx - r, s.cy + k],
        ...arc(s.cx, s.cy - k, r, r, Math.PI, 2 * Math.PI, half), // top cap, left → right
        [s.cx + r, s.cy - k],
      ];
    }
    case 'polygon':
      return s.points.map((p) => [...p]); // a copy, so callers can't alter the scoring shape
  }
  return [];
}

function arc(cx, cy, rx, ry, from, to, steps) {
  const pts = [];
  for (let i = 0; i < steps; i++) {
    const t = from + ((to - from) * i) / steps;
    pts.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]);
  }
  return pts;
}

function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// ---------- Styles ----------
// Each style:
//   targets: [{ name, center }]: center is the reference point for that target's group-centre offset
//   zones:   [{ ...shape, score, target, within? }]: the only scoring geometry. target is an index, or null
//            for "nearest target". A zone with `within` only counts when the point is also inside that zone.
//   art:     drawing primitives, in paint order. Shapes reuse the zone objects, so drawing and scoring agree.
//            { draw: shape, fill?, stroke?, width? } | { text, x, y, size, fill, weight? }
//   spread:  demo shot spread (mm, standard deviation) around a random target centre

const label = (x, y, size, fill, text, weight = 400) => ({ text, x, y, size, fill, weight });

function roundStyle() {
  const zones = RINGS.map((ring) => ({ ...circle(0, 0, ring.radius), score: ring.score, target: 0 }));
  const art = [{ draw: zones[0], fill: '#000' }];
  for (const zone of zones) art.push({ draw: zone, stroke: '#000', width: 0.5 });
  for (let i = 1; i < RINGS.length; i++) {
    const r = (RINGS[i - 1].radius + RINGS[i].radius) / 2;
    art.push(label(-r, 0, 4, '#555', RINGS[i].score), label(r, 0, 4, '#555', RINGS[i].score));
  }
  art.push(label(0, 0, 4, '#fff', '10', 700));
  return { id: 'round', name: 'Round', targets: [{ name: 'Target', center: [0, 0] }], zones, art, spread: 25 };
}

// Half width / half height of a ring shape, for placing labels.
function halfSize(s) {
  if (s.shape === 'circle') return [s.r, s.r];
  if (s.shape === 'stadium') return [s.w / 2, s.h / 2];
  return [s.rx, s.ry];
}

// Concentric rings (outermost first, the last is the 10), labelled top/bottom/left/right like a match target.
function ringTarget(zones, art, rings, { line, label: labelColor, centerFill, centerText, maxLabel, within }) {
  for (const ring of rings) ring.within = within;
  zones.push(...rings);
  const center = rings[rings.length - 1];
  const [cx, cy] = [center.cx, center.cy];
  for (const ring of rings.slice(0, -1)) art.push({ draw: ring, stroke: line, width: 0.5 });
  art.push({ draw: center, fill: centerFill });
  for (let i = 0; i < rings.length - 1; i++) {
    const [[ax, ay], [bx, by]] = [halfSize(rings[i]), halfSize(rings[i + 1])];
    const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
    const size = Math.min(maxLabel, (ax - bx) * 0.55);
    const score = rings[i].score;
    art.push(
      label(cx - mx, cy, size, labelColor, score),
      label(cx + mx, cy, size, labelColor, score),
      label(cx, cy - my, size, labelColor, score),
      label(cx, cy + my, size, labelColor, score),
    );
  }
  art.push(label(cx, cy, Math.min(maxLabel, halfSize(center)[0] * 0.45), centerText, '10', 700));
}

function multiStyle() {
  const centers = [[-48, -59.5], [48, -59.5], [0, 0], [-48, 59.5], [48, 59.5]];
  const names = ['Top left', 'Top right', 'Center', 'Bottom left', 'Bottom right'];
  const sizes = [[27, 33, 7], [20, 24.5, 8], [13, 16, 9], [6.5, 8, 10]];
  const zones = [];
  const art = [];
  centers.forEach(([cx, cy], i) => {
    const rings = sizes.map(([rx, ry, score]) => ({ ...oval(cx, cy, rx, ry, 2.3), score, target: i }));
    ringTarget(zones, art, rings, { line: '#000', label: '#555', centerFill: '#000', centerText: '#fff', maxLabel: 3.5 });
  });
  return {
    id: 'multi',
    name: 'Multi (5 targets)',
    targets: centers.map((center, i) => ({ name: names[i], center })),
    zones,
    art,
    spread: 10,
  };
}

// Head-and-shoulders silhouette (after common B-27 style targets), symmetric about x = 0.
// It fills the space between the title and the scale bar, keeping >= 10 mm clear of the calibration squares.
const NECK_SPLIT = [16, -35]; // where the neck flares into the shoulders: hits above count as Head
const HEAD_CENTER = [0, -69];
const TORSO_CENTER = [0, 30];

function bezier(p0, p1, p2, p3, steps) {
  const pts = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push([0, 1].map((k) => u ** 3 * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t ** 3 * p3[k]));
  }
  return pts;
}

// Right half of the outline: head points (top centre → neck split) and torso points (→ bottom corner).
function silhouetteRight() {
  const head = [
    [0, -92.5],
    ...bezier([0, -92.5], [12, -92.5], [19.5, -89.6], [20.2, -80], 10), // crown
    ...bezier([20.2, -80], [20.8, -70], [20.3, -58], [18.5, -50], 10), // side of the head
    ...bezier([18.5, -50], [17, -44], [15.8, -40], NECK_SPLIT, 6), // jaw into the neck
  ];
  const torso = [
    ...bezier(NECK_SPLIT, [16.5, -31], [22, -30], [34, -27.5], 8), // neck flare
    ...bezier([34, -27.5], [48, -24.5], [58, -21], [62, -15], 10), // shoulder slope
    ...bezier([62, -15], [65, -10], [65.7, -4], [65.7, 4], 8), // shoulder
    [65.7, 89],
  ];
  return { head, torso };
}

const mirror = (pts) => pts.map(([x, y]) => [-x, y]).reverse();

function bodyStyle() {
  const { head, torso } = silhouetteRight();
  // Two scoring halves split at the neck (5 points each), plus their union for drawing and the `within` rule.
  const headArea = { ...polygon([...head, ...mirror(head).slice(0, -1)]), score: 5, target: 1 };
  const torsoArea = { ...polygon([NECK_SPLIT, ...torso, ...mirror(torso), [-NECK_SPLIT[0], NECK_SPLIT[1]]]), score: 5, target: 0 };
  const silhouette = polygon([...head, ...torso, ...mirror(torso), ...mirror(head).slice(0, -1)]);
  const zones = [torsoArea, headArea];
  const art = [{ draw: silhouette, fill: '#000' }];
  const colors = { line: '#fff', label: '#fff', centerFill: '#fff', centerText: '#000', within: silhouette };

  const [tx, ty] = TORSO_CENTER;
  const torsoRings = [[100, 112, 7], [74, 84, 8], [48, 56, 9], [24, 30, 10]].map(([w, h, score]) => ({ ...stadium(tx, ty, w, h), score, target: 0 }));
  ringTarget(zones, art, torsoRings, { ...colors, maxLabel: 6 });

  const [hx, hy] = HEAD_CENTER;
  const headRings = [[17.5, 8], [11.5, 9], [5.5, 10]].map(([r, score]) => ({ ...circle(hx, hy, r), score, target: 1 }));
  ringTarget(zones, art, headRings, { ...colors, maxLabel: 3.2 });

  return {
    id: 'body',
    name: 'Body silhouette',
    targets: [
      { name: 'Torso', center: TORSO_CENTER },
      { name: 'Head', center: HEAD_CENTER },
    ],
    zones,
    art,
    silhouette,
    spread: 18,
  };
}

export const STYLES = Object.fromEntries([roundStyle(), multiStyle(), bodyStyle()].map((s) => [s.id, s]));
export const DEFAULT_STYLE = 'round';

export function getStyle(id) {
  return Object.hasOwn(STYLES, id) ? STYLES[id] : STYLES[DEFAULT_STYLE];
}
