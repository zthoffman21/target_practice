import { computeHomography } from './homography.js';

// points: the 4 anchor centres in video pixels, in the order of style.anchors.
// sheets records which size of target was calibrated: the two sizes have different anchors.
export function createCalibration(points, width, height, style) {
  return {
    points,
    width,
    height,
    sheets: style.sheets,
    toTarget: computeHomography(points, style.anchors),
    toVideo: computeHomography(style.anchors, points),
  };
}

// True when the taps form a convex quad going clockwise on screen (TL, TR, BR, BL).
export function isValidQuad(points) {
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[(i + 1) % 4];
    const [cx, cy] = points[(i + 2) % 4];
    if ((bx - ax) * (cy - by) - (by - ay) * (cx - bx) <= 0) return false;
  }
  return true;
}

let snapCanvas = null; // made on first use, so this module also loads where there is no document

// Moves a rough tap onto the centroid of the dark anchor square under it.
export function snapToAnchor(video, x, y) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const r = Math.round(Math.max(vw, vh) * 0.06);
  const x0 = Math.max(0, Math.round(x - r));
  const y0 = Math.max(0, Math.round(y - r));
  const w = Math.min(vw, Math.round(x + r)) - x0;
  const h = Math.min(vh, Math.round(y + r)) - y0;
  if (w < 4 || h < 4) return [x, y];

  snapCanvas ??= document.createElement('canvas');
  snapCanvas.width = w;
  snapCanvas.height = h;
  const ctx = snapCanvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, x0, y0, w, h, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;

  const lum = new Float32Array(w * h);
  let lo = 255;
  let hi = 0;
  for (let i = 0; i < lum.length; i++) {
    const v = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    lum[i] = v;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (hi - lo < 40) return [x, y];
  const thr = (lo + hi) / 2;

  // Seed from the dark pixel closest to the tap, then flood fill that blob.
  const tx = x - x0;
  const ty = y - y0;
  let seed = -1;
  let best = Infinity;
  for (let i = 0; i < lum.length; i++) {
    if (lum[i] >= thr) continue;
    const d = (i % w - tx) ** 2 + (((i / w) | 0) - ty) ** 2;
    if (d < best) {
      best = d;
      seed = i;
    }
  }
  if (seed < 0) return [x, y];

  const seen = new Uint8Array(w * h);
  const stack = [seed];
  seen[seed] = 1;
  let n = 0;
  let sx = 0;
  let sy = 0;
  while (stack.length) {
    const i = stack.pop();
    const cx = i % w;
    const cy = (i / w) | 0;
    n++;
    sx += cx;
    sy += cy;
    const neighbours = [cx > 0 ? i - 1 : -1, cx < w - 1 ? i + 1 : -1, cy > 0 ? i - w : -1, cy < h - 1 ? i + w : -1];
    for (const j of neighbours) {
      if (j >= 0 && !seen[j] && lum[j] < thr) {
        seen[j] = 1;
        stack.push(j);
      }
    }
  }
  if (n < 9) return [x, y];
  return [x0 + sx / n + 0.5, y0 + sy / n + 0.5];
}
