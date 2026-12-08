import test from 'node:test';
import assert from 'node:assert/strict';
import { STYLES, ANCHORS, ANCHOR_SIZE, getStyle, styleId } from '../js/targetSpec.js';
import { scoreShot } from '../js/scoring.js';

const bases = Object.keys(STYLES);

test('styleId names the 1-sheet and 4-sheet versions', () => {
  assert.equal(styleId('round', 1), 'round');
  assert.equal(styleId('round', 4), 'round-2x');
  assert.equal(styleId('body', '4'), 'body-2x'); // dropdown values are strings
});

test('getStyle finds both sizes and falls back to round', () => {
  for (const base of bases) {
    assert.equal(getStyle(base).sheets, 1);
    const big = getStyle(styleId(base, 4));
    assert.equal(big.base, base);
    assert.equal(big.sheets, 4);
    assert.equal(big.scale, 2);
  }
  assert.equal(getStyle('nope').id, 'round');
  assert.equal(getStyle('nope-2x').id, 'round');
  assert.equal(getStyle(undefined).id, 'round');
});

test('the Target list holds only the 1-sheet designs', () => {
  assert.deepEqual(bases, ['round', 'multi', 'body']);
});

test('4-sheet anchors are the 1-sheet anchors at twice the size', () => {
  const big = getStyle('round-2x');
  assert.deepEqual(big.anchors, [[-160, -220], [160, -220], [160, 220], [-160, 220]]);
  assert.equal(big.anchorSize, 40);
  assert.deepEqual(getStyle('round').anchors, ANCHORS);
  assert.equal(getStyle('round').anchorSize, ANCHOR_SIZE);
});

test('making the 4-sheet styles leaves the 1-sheet styles as they were', () => {
  assert.deepEqual(ANCHORS, [[-80, -110], [80, -110], [80, 110], [-80, 110]]);
  assert.deepEqual(STYLES.round.zones.map((z) => z.r), [11, 22, 33, 44, 55, 66]);
  assert.deepEqual(STYLES.multi.targets[0].center, [-48, -59.5]);
  assert.deepEqual(STYLES.body.targets.map((t) => t.center), [[0, 30], [0, -69]]);
  // The neck split is a vertex shared by the head and torso polygons.
  assert.deepEqual(STYLES.body.zones[0].points[0], [16, -35]);
  assert.deepEqual(getStyle('body-2x').zones[0].points[0], [32, -70]);
});

test('a 4-sheet style keeps shared shapes shared', () => {
  const body = getStyle('body-2x');
  const ringsInside = body.zones.filter((z) => z.within);
  assert.ok(ringsInside.length > 0);
  for (const zone of ringsInside) assert.equal(zone.within, body.silhouette);
  assert.equal(body.art[0].draw, body.silhouette);
  assert.notEqual(body.silhouette, STYLES.body.silhouette);

  // Every drawn ring is the scoring zone itself, as on the 1-sheet styles.
  for (const base of bases) {
    const big = getStyle(styleId(base, 4));
    const drawnZones = (style) => style.art.filter((item) => style.zones.includes(item.draw)).length;
    assert.equal(drawnZones(big), drawnZones(STYLES[base]));
    assert.ok(drawnZones(big) > 0);
  }
});

test('a shot scores the same on the 4-sheet target as at half the distance on the 1-sheet target', () => {
  for (const base of bases) {
    const big = styleId(base, 4);
    let hits = 0;
    for (let x = -100; x <= 100; x += 3.7) {
      for (let y = -130; y <= 130; y += 3.7) {
        const small = scoreShot(x, y, base);
        assert.deepEqual(scoreShot(2 * x, 2 * y, big), small, `${base} at ${x}, ${y}`);
        if (small.score) hits++;
      }
    }
    assert.ok(hits > 100, `${base}: the grid should land on scoring zones`);
  }
});

test('4-sheet rings are twice as wide', () => {
  assert.equal(scoreShot(21, 0, 'round').score, 9);
  assert.equal(scoreShot(21, 0, 'round-2x').score, 10);
  assert.equal(scoreShot(131, 0, 'round-2x').score, 5);
  assert.equal(scoreShot(133, 0, 'round-2x').score, 0);
});

test('4-sheet art text and line widths are doubled, the wording is not', () => {
  for (const base of bases) {
    const small = STYLES[base].art;
    const big = getStyle(styleId(base, 4)).art;
    assert.equal(big.length, small.length);
    small.forEach((item, i) => {
      if (item.text !== undefined) {
        assert.equal(big[i].text, item.text);
        assert.deepEqual([big[i].x, big[i].y, big[i].size], [item.x * 2, item.y * 2, item.size * 2]);
      } else if (item.width) {
        assert.equal(big[i].width, item.width * 2);
      }
    });
  }
});

test('the multi target numbers 1–5 print clear of the rings, the squares and the paper edge', () => {
  for (const id of ['multi', 'multi-2x']) {
    const style = getStyle(id);
    const numbers = style.art.filter((item) => item.weight === 700 && item.fill === '#000');
    assert.deepEqual(numbers.map((n) => n.text), [1, 2, 3, 4, 5]);
    for (const n of numbers) {
      const [hw, hh] = [n.size * 0.4, n.size * 0.5]; // generous box around one bold digit
      const corners = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh], [0, 0]].map(([dx, dy]) => [n.x + dx, n.y + dy]);
      for (const [x, y] of corners) {
        assert.equal(scoreShot(x, y, id).score, 0, `${id} number ${n.text} overlaps a ring`);
        assert.ok(Math.abs(x) < style.paper.width / 2 - 10 && Math.abs(y) < style.paper.height / 2 - 10, `${id} number ${n.text} near the edge`);
      }
      for (const [ax, ay] of style.anchors) {
        const gap = Math.max(Math.abs(n.x - ax) - hw, Math.abs(n.y - ay) - hh) - style.anchorSize / 2;
        assert.ok(gap >= 10 * style.scale, `${id} number ${n.text} is ${gap} mm from a square`);
      }
    }
  }
});
