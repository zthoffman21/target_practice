import { getStyle, outline } from './targetSpec.js';
import { computeStats, statsByTarget } from './scoring.js';

// A colour token from css/style.css, so the canvases follow the theme.
export function cssVar(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

// Clean top-down drawing of the target with numbered hits and group centres (crosses):
// one cross for the round target, one per target with 2+ shots for multi-target styles.
// Round keeps its original drawing; other styles draw the printed art, so the picture matches the scoring.
export function drawTargetDiagram(canvas, shots, styleId) {
  const style = getStyle(styleId);
  const cw = canvas.clientWidth;
  const ch = canvas.clientHeight;
  if (!cw || !ch) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(ch * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);

  const { k, ox, oy } = style.base === 'round' ? drawRound(ctx, cw, ch, shots, style) : drawStyle(ctx, cw, ch, shots, style);
  const X = (x) => ox + x * k;
  const Y = (y) => oy + y * k;

  const shotColor = cssVar('--shot', '#1f6b4a');
  const lastColor = cssVar('--shot-last', '#c0271f');
  const shotInk = cssVar('--shot-ink', '#fff');
  const dot = Math.max(6, 2.5 * k);
  ctx.font = `700 ${Math.round(dot * 1.1)}px ${cssVar('--text', 'system-ui, sans-serif')}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  shots.forEach((s, i) => {
    ctx.fillStyle = i === shots.length - 1 ? lastColor : shotColor;
    ctx.beginPath();
    ctx.arc(X(s.x), Y(s.y), dot, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = shotInk;
    ctx.stroke();
    ctx.fillStyle = shotInk;
    ctx.fillText(i + 1, X(s.x), Y(s.y) + 0.5);
  });

  const crosses =
    style.targets.length === 1
      ? shots.length > 1
        ? [{ center: style.targets[0].center, stats: computeStats(shots, style.targets[0].center) }]
        : []
      : statsByTarget(shots, style.id).filter((row) => row.stats.count > 1);
  for (const { center, stats } of crosses) {
    const x = X(stats.mpi.x + center[0]);
    const y = Y(stats.mpi.y + center[1]);
    const a = dot * 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - a, y);
    ctx.lineTo(x + a, y);
    ctx.moveTo(x, y - a);
    ctx.lineTo(x, y + a);
    ctx.strokeStyle = shotInk; // a light halo under the dark cross, so it reads on the black bull too
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle = cssVar('--group', '#1d2327');
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
}

// Round target: the original diagram (square view centred on the bull, numbered rings, 9 px minimum labels).
function drawRound(ctx, cw, ch, shots, style) {
  const rings = style.zones; // circles, innermost (the 10) first
  const size = Math.min(cw, ch);
  const pad = 8 * style.scale;
  let extent = rings[rings.length - 1].r + pad;
  for (const s of shots) extent = Math.max(extent, Math.abs(s.x) + pad, Math.abs(s.y) + pad);
  const k = size / (2 * extent);
  const ox = cw / 2;
  const oy = ch / 2;
  const circle = (x, y, r) => {
    ctx.beginPath();
    ctx.arc(ox + x * k, oy + y * k, r, 0, Math.PI * 2);
  };

  ctx.fillStyle = cssVar('--paper', '#fff');
  ctx.fillRect(ox - size / 2, oy - size / 2, size, size);
  ctx.fillStyle = '#111';
  circle(0, 0, rings[0].r * k);
  ctx.fill();
  ctx.strokeStyle = '#222';
  ctx.lineWidth = 1;
  for (const ring of rings) {
    circle(0, 0, ring.r * k);
    ctx.stroke();
  }

  ctx.fillStyle = '#666';
  ctx.font = `${Math.max(9, 4 * style.scale * k)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 1; i < rings.length; i++) {
    const r = ((rings[i - 1].r + rings[i].r) / 2) * k;
    ctx.fillText(rings[i].score, ox - r, oy);
    ctx.fillText(rings[i].score, ox + r, oy);
  }
  return { k, ox, oy };
}

// Other styles: the printed art (same primitives as the scoring), framed to fit the art plus any shots outside it.
function drawStyle(ctx, cw, ch, shots, style) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const grow = (x, y) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const item of style.art) {
    if (item.draw) for (const [x, y] of outline(item.draw)) grow(x, y);
    else {
      grow(item.x - item.size / 2, item.y - item.size / 2);
      grow(item.x + item.size / 2, item.y + item.size / 2);
    }
  }
  for (const s of shots) grow(s.x, s.y);
  const pad = 8 * style.scale;
  const k = Math.min(cw / (x1 - x0 + 2 * pad), ch / (y1 - y0 + 2 * pad));
  const ox = cw / 2 - ((x0 + x1) / 2) * k;
  const oy = ch / 2 - ((y0 + y1) / 2) * k;
  const X = (x) => ox + x * k;
  const Y = (y) => oy + y * k;

  ctx.fillStyle = cssVar('--paper', '#fff');
  ctx.fillRect(X(x0 - pad), Y(y0 - pad), (x1 - x0 + 2 * pad) * k, (y1 - y0 + 2 * pad) * k);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const item of style.art) {
    if (item.text !== undefined) {
      const px = item.size * k;
      if (px < 6) continue; // too small to read at this scale
      ctx.fillStyle = recolor(item.fill);
      ctx.font = `${item.weight ?? 400} ${px}px system-ui, sans-serif`;
      ctx.fillText(item.text, X(item.x), Y(item.y));
      continue;
    }
    ctx.beginPath();
    outline(item.draw, 120).forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
    ctx.closePath();
    if (item.fill) {
      ctx.fillStyle = recolor(item.fill);
      ctx.fill();
    }
    if (item.stroke) {
      ctx.strokeStyle = recolor(item.stroke);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  return { k, ox, oy };
}

// The diagram is the print on white paper: keep its black and white, soften pure black lines slightly.
const recolor = (c) => (c === '#000' ? '#111' : c);

// A small line chart of one number per session, oldest on the left. values: numbers or null (a gap).
// max: top of the scale. active: index of the point to mark with a guide line.
// Returns the x position of each point in CSS pixels, for finding the point under the pointer.
export function drawTrend(canvas, values, { max, format, active = -1 }) {
  const cw = canvas.clientWidth;
  const ch = canvas.clientHeight;
  if (!cw || !ch) return [];
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(ch * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);

  const ink = cssVar('--green-d', '#17523a');
  const muted = cssVar('--soft', '#6a6654');
  const rule = cssVar('--edge', '#cfc5a9');
  const signal = cssVar('--red', '#c0271f');
  const bg = cssVar('--card', '#fffdf7');
  const left = 40;
  const right = cw - 12;
  const top = 10;
  const bottom = ch - 10;
  const X = (i) => (values.length === 1 ? (left + right) / 2 : left + ((right - left) * i) / (values.length - 1));
  const Y = (v) => bottom - ((bottom - top) * v) / max;

  ctx.font = `500 12px ${cssVar('--text', 'system-ui, sans-serif')}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 1;
  for (const v of [0, max / 2, max]) {
    ctx.strokeStyle = rule;
    ctx.beginPath();
    ctx.moveTo(left, Math.round(Y(v)) + 0.5);
    ctx.lineTo(right, Math.round(Y(v)) + 0.5);
    ctx.stroke();
    ctx.fillStyle = muted;
    ctx.fillText(format(v), left - 8, Y(v));
  }

  if (active >= 0 && values[active] != null) {
    ctx.strokeStyle = muted;
    ctx.beginPath();
    ctx.moveTo(Math.round(X(active)) + 0.5, top);
    ctx.lineTo(Math.round(X(active)) + 0.5, bottom);
    ctx.stroke();
  }

  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  let pen = false;
  values.forEach((v, i) => {
    if (v == null) {
      pen = false;
      return;
    }
    if (pen) ctx.lineTo(X(i), Y(v));
    else ctx.moveTo(X(i), Y(v));
    pen = true;
  });
  ctx.stroke();

  values.forEach((v, i) => {
    if (v == null) return;
    const marked = i === active;
    ctx.beginPath();
    ctx.arc(X(i), Y(v), marked ? 6 : 4, 0, Math.PI * 2);
    ctx.fillStyle = marked ? signal : ink;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = bg; // a ring of the background keeps close points apart
    ctx.stroke();
  });
  return values.map((_, i) => X(i));
}
