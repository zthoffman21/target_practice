// Builds the target's SVG markup in millimetre units (viewBox "0 0 PAPER.width PAPER.height").
// Shared by the printable target and the on-screen demo so they always match.

import { PAPER, ANCHOR_SIZE, ANCHORS, RINGS } from './targetSpec.js';

export function targetSvgMarkup() {
  const cx = PAPER.width / 2;
  const cy = PAPER.height / 2;
  const text = (x, y, size, fill, content, weight = 400) =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="middle" dominant-baseline="central" font-family="Arial, sans-serif">${content}</text>`;
  let svg = '';

  for (const [x, y] of ANCHORS) {
    svg += `<rect x="${cx + x - ANCHOR_SIZE / 2}" y="${cy + y - ANCHOR_SIZE / 2}" width="${ANCHOR_SIZE}" height="${ANCHOR_SIZE}" fill="#000"/>`;
  }

  svg += `<circle cx="${cx}" cy="${cy}" r="${RINGS[0].radius}" fill="#000"/>`;
  for (const ring of RINGS) {
    svg += `<circle cx="${cx}" cy="${cy}" r="${ring.radius}" fill="none" stroke="#000" stroke-width="0.5"/>`;
  }
  for (let i = 1; i < RINGS.length; i++) {
    const r = (RINGS[i - 1].radius + RINGS[i].radius) / 2;
    svg += text(cx - r, cy, 4, '#555', RINGS[i].score) + text(cx + r, cy, 4, '#555', RINGS[i].score);
  }
  svg += text(cx, cy, 4, '#fff', '10', 700);

  const topY = cy + ANCHORS[0][1];
  svg += text(cx, topY - 3, 6, '#000', 'LASER TARGET', 700);
  svg += text(cx, topY + 5, 3.5, '#555', 'Calibrate: tap the black squares top-left, top-right, bottom-right, bottom-left');

  const barY = cy + ANCHORS[2][1];
  svg += `<path d="M${cx - 50} ${barY - 2}v4M${cx - 50} ${barY}h100M${cx + 50} ${barY - 2}v4" stroke="#000" stroke-width="0.4" fill="none"/>`;
  svg += text(cx, barY + 5, 3.5, '#555', 'Scale check: this bar is 100 mm');

  return svg;
}
