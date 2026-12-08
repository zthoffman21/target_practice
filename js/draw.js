import { getStyle, outline } from './targetSpec.js';
import { computeStats, statsByTarget } from './scoring.js';

// Clean top-down drawing of the target with numbered hits and group centres (blue crosses):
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

  const dot = Math.max(6, 2.5 * k);
  ctx.font = `600 ${Math.round(dot * 1.1)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  shots.forEach((s, i) => {
    ctx.fillStyle = i === shots.length - 1 ? '#e5383b' : '#f0a500';
    ctx.beginPath();
    ctx.arc(X(s.x), Y(s.y), dot, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#000';
    ctx.stroke();
    ctx.fillStyle = '#000';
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

  ctx.fillStyle = '#f4f1ea';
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

  ctx.fillStyle = '#f4f1ea';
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

// The diagram sits on cream paper: keep the print's black and white, soften pure black lines slightly.
const recolor = (c) => (c === '#000' ? '#111' : c);
