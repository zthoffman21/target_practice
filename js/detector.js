// Finds laser flashes by comparing each frame to a slowly updated background.
// A pixel's signal is the largest of: brightness increase, red-dominance increase, green-dominance increase,
// so red and green lasers both work without configuration.

const PROC_WIDTH = 480;
const COOLDOWN_MS = 300; // one laser pulse = one shot
const STUCK_MS = 1000; // a "spot" that never goes away is scenery, not a shot
const SETTLE_MS = 500; // ignore shots right after a big scene change (camera bumped, lights changed)

export function thresholdFor(sensitivity) {
  return Math.round(10 + (100 - sensitivity) * 1.4);
}

export class LaserDetector {
  constructor(video, { onShot, onLevel } = {}) {
    this.video = video;
    this.onShot = onShot;
    this.onLevel = onLevel;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.threshold = thresholdFor(60);
    this.region = null;
    this.mask = null;
    this.maskArea = 0;
    this.background = null;
    this.debugCanvas = null;
    this.debugImage = null;
    this.running = false;
    this.armed = true;
    this.lastShot = -Infinity;
    this.quietUntil = 0;
    this.candidateSince = null;
  }

  setSensitivity(sensitivity) {
    this.threshold = thresholdFor(sensitivity);
  }

  // points: quad in video pixels to watch, or null for the whole frame.
  setRegion(points) {
    this.region = points;
    this.mask = null;
    this.background = null;
  }

  start() {
    this.background = null;
    if (this.running) return;
    this.running = true;
    this.schedule();
  }

  stop() {
    this.running = false;
  }

  schedule() {
    if (!this.running) return;
    const next = () => {
      try {
        this.process();
      } catch (err) {
        console.error(err);
      }
      this.schedule();
    };
    if ('requestVideoFrameCallback' in this.video) this.video.requestVideoFrameCallback(next);
    else requestAnimationFrame(next);
  }

  process() {
    const vw = this.video.videoWidth;
    const vh = this.video.videoHeight;
    if (!vw || !vh) return;
    const w = Math.min(PROC_WIDTH, vw);
    const h = Math.round((vh * w) / vw);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.mask = null;
      this.background = null;
    }
    if (!this.mask) this.buildMask(w, h, w / vw);

    this.ctx.drawImage(this.video, 0, 0, w, h);
    const px = this.ctx.getImageData(0, 0, w, h).data;
    const n = w * h;

    let bg = this.background;
    if (!bg) {
      bg = this.background = new Float32Array(n * 3);
      for (let i = 0, p = 0, q = 0; i < n; i++, p += 4, q += 3) {
        bg[q] = px[p];
        bg[q + 1] = px[p + 1];
        bg[q + 2] = px[p + 2];
      }
      return;
    }

    const debug = this.prepareDebug(w, h);
    const T = this.threshold;
    const mask = this.mask;
    let count = 0;
    let weight = 0;
    let sx = 0;
    let sy = 0;
    let peak = 0;
    for (let i = 0, p = 0, q = 0; i < n; i++, p += 4, q += 3) {
      if (!mask[i]) {
        if (debug) {
          debug[p] = 20;
          debug[p + 1] = 20;
          debug[p + 2] = 40;
        }
        continue;
      }
      const r = px[p];
      const g = px[p + 1];
      const b = px[p + 2];
      const br = bg[q];
      const bgg = bg[q + 1];
      const bb = bg[q + 2];
      const bright = (r + g + b - br - bgg - bb) / 3;
      const red = r - Math.max(g, b) - (br - Math.max(bgg, bb));
      const green = g - Math.max(r, b) - (bgg - Math.max(br, bb));
      const s = Math.max(bright, red, green);
      if (s > peak) peak = s;
      if (s > T) {
        const wt = s - T + 1;
        count++;
        weight += wt;
        sx += (i % w) * wt;
        sy += ((i / w) | 0) * wt;
      }
      if (debug) {
        if (s > T) {
          debug[p] = 255;
          debug[p + 1] = 40;
          debug[p + 2] = 40;
        } else {
          const v = Math.max(0, Math.min(255, s * 3));
          debug[p] = v;
          debug[p + 1] = v;
          debug[p + 2] = v;
        }
      }
    }
    if (debug) this.debugCanvas.getContext('2d').putImageData(this.debugImage, 0, 0);
    this.onLevel?.(Math.round(peak), T);

    const now = performance.now();
    const tooBig = count > Math.max(20, this.maskArea * 0.01);
    const candidate = !tooBig && (count >= 2 || peak > 2 * T);
    if (tooBig) this.quietUntil = now + SETTLE_MS;

    if (candidate) {
      if (this.armed && now - this.lastShot > COOLDOWN_MS && now > this.quietUntil) {
        this.armed = false;
        this.lastShot = now;
        const scale = vw / w;
        this.onShot?.((sx / weight + 0.5) * scale, (sy / weight + 0.5) * scale);
      }
      this.candidateSince ??= now;
    } else {
      this.candidateSince = null;
      if (now - this.lastShot > COOLDOWN_MS) this.armed = true;
    }

    // Follow slow lighting changes, but never learn the laser spot itself into the background.
    let rate = 0.05;
    if (tooBig) rate = 0.3;
    else if (candidate) rate = now - this.candidateSince > STUCK_MS ? 0.1 : 0;
    if (rate) {
      for (let i = 0, p = 0, q = 0; i < n; i++, p += 4, q += 3) {
        bg[q] += (px[p] - bg[q]) * rate;
        bg[q + 1] += (px[p + 1] - bg[q + 1]) * rate;
        bg[q + 2] += (px[p + 2] - bg[q + 2]) * rate;
      }
    }
  }

  buildMask(w, h, scale) {
    const mask = (this.mask = new Uint8Array(w * h));
    const poly = this.region?.map(([x, y]) => [x * scale, y * scale]);
    let area = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const inside = !poly || pointInPolygon(x + 0.5, y + 0.5, poly);
        mask[y * w + x] = inside ? 1 : 0;
        if (inside) area++;
      }
    }
    this.maskArea = area;
  }

  prepareDebug(w, h) {
    if (!this.debugCanvas) return null;
    if (this.debugCanvas.width !== w || this.debugCanvas.height !== h || !this.debugImage) {
      this.debugCanvas.width = w;
      this.debugCanvas.height = h;
      this.debugImage = new ImageData(w, h);
      this.debugImage.data.fill(255);
    }
    return this.debugImage.data;
  }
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
