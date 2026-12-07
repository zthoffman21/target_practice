import test from 'node:test';
import assert from 'node:assert/strict';
import { computeHomography, applyHomography } from '../js/homography.js';
import { createCalibration, isValidQuad } from '../js/calibration.js';
import { getStyle } from '../js/targetSpec.js';
import { scoreShot } from '../js/scoring.js';

// Where a camera looking at the target off-angle would see a point given in target mm.
const camera = computeHomography(
  [[-100, -100], [100, -100], [100, 100], [-100, 100]],
  [[310, 120], [1010, 180], [930, 650], [250, 560]],
);
const seenAt = (x, y) => applyHomography(camera, x, y);
const near = (a, b, tolerance) => Math.abs(a - b) < tolerance;

for (const id of ['round', 'round-2x']) {
  test(`${id}: tapping the four squares maps video points back to target mm`, () => {
    const style = getStyle(id);
    const taps = style.anchors.map(([x, y]) => seenAt(x, y));
    assert.ok(isValidQuad(taps));
    const cal = createCalibration(taps, 1280, 720, style);
    assert.equal(cal.sheets, style.sheets);

    for (const [x, y] of [[0, 0], [13.5, -40], [-60, 75], ...style.anchors]) {
      const [tx, ty] = applyHomography(cal.toTarget, ...seenAt(x * style.scale, y * style.scale));
      assert.ok(near(tx, x * style.scale, 1e-6) && near(ty, y * style.scale, 1e-6), `${x}, ${y}`);
      const [vx, vy] = applyHomography(cal.toVideo, x * style.scale, y * style.scale);
      const [sx, sy] = seenAt(x * style.scale, y * style.scale);
      assert.ok(near(vx, sx, 1e-6) && near(vy, sy, 1e-6));
    }
  });
}

test('a flash on the 4-sheet 9 ring scores 9 through the calibration', () => {
  const style = getStyle('round-2x');
  const cal = createCalibration(style.anchors.map(([x, y]) => seenAt(x, y)), 1280, 720, style);
  const [x, y] = applyHomography(cal.toTarget, ...seenAt(30, 0)); // 30 mm out: 10 ring ends at 22, 9 ring at 44
  assert.equal(scoreShot(x, y, style.id).score, 9);
});

test('a 1-sheet calibration read as 4-sheet would be wrong by the scale, which is why sheets is recorded', () => {
  const small = getStyle('round');
  const taps = small.anchors.map(([x, y]) => seenAt(x, y));
  const wrong = createCalibration(taps, 1280, 720, getStyle('round-2x'));
  const [x] = applyHomography(wrong.toTarget, ...seenAt(40, 0));
  assert.ok(near(x, 80, 1e-6));
});

test('taps out of order are rejected', () => {
  const [tl, tr, br, bl] = getStyle('round-2x').anchors.map(([x, y]) => seenAt(x, y));
  assert.equal(isValidQuad([tl, tr, br, bl]), true);
  assert.equal(isValidQuad([tl, br, tr, bl]), false);
  assert.equal(isValidQuad([tl, bl, br, tr]), false);
});
