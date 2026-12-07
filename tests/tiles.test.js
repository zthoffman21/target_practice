import test from 'node:test';
import assert from 'node:assert/strict';
import { STYLES, PAPER, OVERLAP, SEAM_MARGIN, getStyle, styleId, sheetTiles } from '../js/targetSpec.js';
import { targetSvgMarkup, sheetSvgMarkup } from '../js/targetSvg.js';

const near = (a, b) => Math.abs(a - b) < 1e-6;
const right = (r) => r.x + r.width;
const bottom = (r) => r.y + r.height;

// The printed content: everything out to the outer edges of the anchor squares.
function contentBox(style) {
  const [x, y] = style.anchors[2];
  return { x: x + style.anchorSize / 2, y: y + style.anchorSize / 2 };
}

test('a 1-sheet style prints as one whole sheet centred on the target', () => {
  const [tile, ...rest] = sheetTiles(STYLES.round);
  assert.equal(rest.length, 0);
  assert.deepEqual(tile.view, { x: -PAPER.width / 2, y: -PAPER.height / 2, width: PAPER.width, height: PAPER.height });
  assert.deepEqual(tile.clip, tile.view);
  assert.deepEqual(tile.cut, []);
});

test('a 4-sheet style prints as four Letter sheets in reading order', () => {
  const tiles = sheetTiles(getStyle('round-2x'));
  assert.deepEqual(tiles.map((t) => t.name), ['top-left', 'top-right', 'bottom-left', 'bottom-right']);
  for (const { view } of tiles) assert.deepEqual([view.width, view.height], [PAPER.width, PAPER.height]);
});

test('every tile leaves the printer margin clear on all four paper edges', () => {
  assert.ok(SEAM_MARGIN >= 12);
  for (const { view, clip, name } of sheetTiles(getStyle('round-2x'))) {
    assert.ok(clip.x - view.x >= SEAM_MARGIN - 1e-6, name);
    assert.ok(clip.y - view.y >= SEAM_MARGIN - 1e-6, name);
    assert.ok(right(view) - right(clip) >= SEAM_MARGIN - 1e-6, name);
    assert.ok(bottom(view) - bottom(clip) >= SEAM_MARGIN - 1e-6, name);
  }
});

test('each tile prints OVERLAP past both seams', () => {
  for (const { clip, col, row, name } of sheetTiles(getStyle('round-2x'))) {
    assert.ok(near(col ? clip.x : right(clip), col ? -OVERLAP : OVERLAP), name);
    assert.ok(near(row ? clip.y : bottom(clip), row ? -OVERLAP : OVERLAP), name);
  }
});

test('the four tiles together cover all the printed content of every style', () => {
  for (const base of Object.keys(STYLES)) {
    const style = getStyle(styleId(base, 4));
    const box = contentBox(style);
    assert.deepEqual(box, { x: 180, y: 240 });
    const [tl, tr, bl, br] = sheetTiles(style);
    assert.ok(tl.clip.x <= -box.x && tl.clip.y <= -box.y);
    assert.ok(right(tr.clip) >= box.x && tr.clip.y <= -box.y);
    assert.ok(bl.clip.x <= -box.x && bottom(bl.clip) >= box.y);
    assert.ok(right(br.clip) >= box.x && bottom(br.clip) >= box.y);
    // The outer content edge sits further from the paper edge than a typical inkjet bottom margin (12.7 mm).
    assert.ok(-box.x - tl.view.x > 12.7 && -box.y - tl.view.y > 12.7);
    assert.ok(right(br.view) - box.x > 12.7 && bottom(br.view) - box.y > 12.7);
  }
});

test('the assembled size matches the tiles', () => {
  const style = getStyle('round-2x');
  const [tl, , , br] = sheetTiles(style);
  assert.ok(near(style.paper.width, right(br.view) - tl.view.x));
  assert.ok(near(style.paper.height, bottom(br.view) - tl.view.y));
});

test('the upper and left tiles are the ones cut, so they lie on top', () => {
  const cuts = Object.fromEntries(sheetTiles(getStyle('round-2x')).map((t) => [t.name, t.cut]));
  assert.deepEqual(cuts, { 'top-left': ['right', 'bottom'], 'top-right': ['bottom'], 'bottom-left': ['right'], 'bottom-right': [] });
});

test('no print carries instructions, only marked 100 mm lengths; seam marks are on the 4-sheet print alone', () => {
  for (const base of Object.keys(STYLES)) {
    const small = targetSvgMarkup(base);
    assert.ok(!small.includes('stroke-dasharray'));
    for (const wording of ['Sheet', 'Calibrate', 'Scale check']) assert.ok(!small.includes(wording), wording);
    assert.equal(small.split('>100 mm<').length - 1, 1);

    const big = targetSvgMarkup(styleId(base, 4));
    assert.ok(big.includes('stroke-dasharray'));
    for (const wording of ['Sheet', 'Calibrate', 'Scale check']) assert.ok(!big.includes(wording), wording);
    // Every 100 mm length of the three scale bars is marked: two halves each.
    assert.equal(big.split('>100 mm<').length - 1, 6);
  }
});

test('a printed sheet is an svg of the sheet with the tile clipped inside it', () => {
  const style = getStyle('round-2x');
  const [tl] = sheetTiles(style);
  const svg = sheetSvgMarkup(style.id, tl);
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-193.9 -257.4 215.9 279.4">'));
  assert.ok(svg.includes('<svg x="-181.9" y="-245.4" width="191.9" height="255.4" viewBox="-181.9 -245.4 191.9 255.4">'));
  assert.ok(!svg.includes('clip-path'));
});
