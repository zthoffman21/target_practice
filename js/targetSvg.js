// Builds a target's SVG markup in millimetre units, with the target centre at 0,0.
// Shared by the printable target and the on-screen demo so they always match.

import { getStyle, outline } from './targetSpec.js';

const SEAM_GREY = '#888'; // shows on the black art and on white paper

const text = (x, y, size, fill, content, weight = 400, extra = '') =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="middle" dominant-baseline="central" font-family="Arial, sans-serif"${extra}>${content}</text>`;

// The whole target. Show it in a viewBox centred on 0,0 (style.paper is the assembled size).
export function targetSvgMarkup(styleId) {
  const style = getStyle(styleId);
  const half = style.anchorSize / 2;
  let svg = '';

  for (const [x, y] of style.anchors) {
    svg += `<rect x="${x - half}" y="${y - half}" width="${style.anchorSize}" height="${style.anchorSize}" fill="#000"/>`;
  }

  for (const item of style.art) {
    if (item.text !== undefined) {
      svg += text(item.x, item.y, item.size, item.fill, item.text, item.weight);
    } else {
      const paint = item.stroke
        ? `fill="${item.fill ?? 'none'}" stroke="${item.stroke}" stroke-width="${item.width}"`
        : `fill="${item.fill}"`;
      svg += shapeSvg(item.draw, paint);
    }
  }

  // The print carries no title or instructions, only the squares to calibrate on and marked lengths to check its scale.
  const barY = style.anchors[2][1];
  if (style.sheets === 1) {
    svg += `<path d="M-50 ${barY - 2}v4M-50 ${barY}h100M50 ${barY - 2}v4" stroke="#000" stroke-width="0.4" fill="none"/>`;
    svg += text(0, barY + 5, 3.5, '#555', '100 mm');
  } else {
    svg += scaleBars(style, barY) + seamMarks(style);
  }

  return svg;
}

// One printed sheet: a complete <svg> whose viewBox is the sheet, showing only that sheet's part of the target.
// The inner <svg> does the clipping, so several sheets can share a page without clip-path ids.
export function sheetSvgMarkup(styleId, tile) {
  const { view, clip } = tile;
  const box = ({ x, y, width, height }) => [x, y, width, height].map(round);
  const [x, y, width, height] = box(clip);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box(view).join(' ')}">` +
    `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}">${targetSvgMarkup(styleId)}</svg></svg>`
  );
}

// 4-sheet scale bars: 200 mm long with a tick every 100 mm. One runs along the bottom and one down each side,
// so every sheet carries a 100 mm length to measure before cutting, and each bar crosses a seam to check after.
function scaleBars(style, barY) {
  const sideX = Math.abs(style.anchors[0][0]) + style.anchorSize / 4;
  let d = `M-100 ${barY}h200`;
  for (const x of [-100, 0, 100]) d += `M${x} ${barY - 4}v8`;
  let svg = text(-50, barY + 6, 5, '#555', '100 mm') + text(50, barY + 6, 5, '#555', '100 mm');
  for (const x of [-sideX, sideX]) {
    d += `M${x} -100v200`;
    for (const y of [-100, 0, 100]) d += `M${x - 4} ${y}h8`;
    const labelX = x + Math.sign(x) * 6;
    for (const y of [-50, 50]) svg += text(labelX, y, 5, '#555', '100 mm', 400, ` transform="rotate(-90 ${labelX} ${y})"`);
  }
  return `<path d="${d}" stroke="#000" stroke-width="0.8" fill="none"/>` + svg;
}

// Dashed lines along both seams (the cut lines) and short ticks across them every 50 mm. A tile is cut on the
// line, then its half ticks are lined up with the full ticks on the tile underneath.
function seamMarks(style) {
  const [ax, ay] = style.anchors[2];
  const reachX = ax + style.anchorSize / 2 + 5;
  const reachY = ay + style.anchorSize / 2 + 5;
  const lines = `M0 ${-reachY}V${reachY}M${-reachX} 0H${reachX}`;
  let ticks = '';
  for (let y = 50; y < reachY; y += 50) ticks += `M-10 ${y}h20M-10 ${-y}h20`;
  for (let x = 50; x < reachX; x += 50) ticks += `M${x} -10v20M${-x} -10v20`;
  return (
    `<path d="${lines}" stroke="${SEAM_GREY}" stroke-width="0.3" stroke-dasharray="4 2" fill="none"/>` +
    `<path d="${ticks}" stroke="${SEAM_GREY}" stroke-width="0.3" fill="none"/>`
  );
}

function shapeSvg(s, paint) {
  switch (s.shape) {
    case 'circle':
      return `<circle cx="${s.cx}" cy="${s.cy}" r="${s.r}" ${paint}/>`;
    case 'ellipse':
      return `<ellipse cx="${s.cx}" cy="${s.cy}" rx="${s.rx}" ry="${s.ry}" ${paint}/>`;
    case 'stadium':
      return `<rect x="${s.cx - s.w / 2}" y="${s.cy - s.h / 2}" width="${s.w}" height="${s.h}" rx="${s.w / 2}" ry="${s.w / 2}" ${paint}/>`;
    case 'oval':
      return `<polygon points="${outline(s, 180).map(([x, y]) => `${round(x)},${round(y)}`).join(' ')}" ${paint}/>`;
    case 'polygon':
      return `<polygon points="${s.points.map(([x, y]) => `${round(x)},${round(y)}`).join(' ')}" ${paint}/>`;
  }
  return '';
}

const round = (v) => Math.round(v * 100) / 100;
