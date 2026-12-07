// Builds a target's SVG markup in millimetre units (viewBox "0 0 PAPER.width PAPER.height").
// Shared by the printable target and the on-screen demo so they always match.

import { PAPER, ANCHOR_SIZE, ANCHORS, getStyle, outline } from './targetSpec.js';

export function targetSvgMarkup(styleId) {
  const style = getStyle(styleId);
  const cx = PAPER.width / 2;
  const cy = PAPER.height / 2;
  const text = (x, y, size, fill, content, weight = 400) =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="middle" dominant-baseline="central" font-family="Arial, sans-serif">${content}</text>`;
  let svg = '';

  for (const [x, y] of ANCHORS) {
    svg += `<rect x="${cx + x - ANCHOR_SIZE / 2}" y="${cy + y - ANCHOR_SIZE / 2}" width="${ANCHOR_SIZE}" height="${ANCHOR_SIZE}" fill="#000"/>`;
  }

  for (const item of style.art) {
    if (item.text !== undefined) {
      svg += text(cx + item.x, cy + item.y, item.size, item.fill, item.text, item.weight);
    } else {
      const paint = item.stroke
        ? `fill="${item.fill ?? 'none'}" stroke="${item.stroke}" stroke-width="${item.width}"`
        : `fill="${item.fill}"`;
      svg += shapeSvg(item.draw, cx, cy, paint);
    }
  }

  const topY = cy + ANCHORS[0][1];
  svg += text(cx, topY - 3, 6, '#000', 'LASER TARGET', 700);
  svg += text(cx, topY + 5, 3.5, '#555', 'Calibrate: tap the black squares top-left, top-right, bottom-right, bottom-left');

  const barY = cy + ANCHORS[2][1];
  svg += `<path d="M${cx - 50} ${barY - 2}v4M${cx - 50} ${barY}h100M${cx + 50} ${barY - 2}v4" stroke="#000" stroke-width="0.4" fill="none"/>`;
  svg += text(cx, barY + 5, 3.5, '#555', 'Scale check: this bar is 100 mm');

  return svg;
}

function shapeSvg(s, ox, oy, paint) {
  switch (s.shape) {
    case 'circle':
      return `<circle cx="${ox + s.cx}" cy="${oy + s.cy}" r="${s.r}" ${paint}/>`;
    case 'ellipse':
      return `<ellipse cx="${ox + s.cx}" cy="${oy + s.cy}" rx="${s.rx}" ry="${s.ry}" ${paint}/>`;
    case 'stadium':
      return `<rect x="${ox + s.cx - s.w / 2}" y="${oy + s.cy - s.h / 2}" width="${s.w}" height="${s.h}" rx="${s.w / 2}" ry="${s.w / 2}" ${paint}/>`;
    case 'oval':
      return `<polygon points="${outline(s, 180).map(([x, y]) => `${round(ox + x)},${round(oy + y)}`).join(' ')}" ${paint}/>`;
    case 'polygon':
      return `<polygon points="${s.points.map(([x, y]) => `${round(ox + x)},${round(oy + y)}`).join(' ')}" ${paint}/>`;
  }
  return '';
}

const round = (v) => Math.round(v * 100) / 100;
