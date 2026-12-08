import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSession } from '../js/storage.js';

const session = (style, shots) => ({ id: 'abc', date: '2026-12-07T10:00:00.000Z', style, shots });
const shot = (x, y, extra = {}) => ({ x, y, score: 0, string: 1, t: null, split: null, timed: false, ...extra });

test('a 4-sheet session keeps its style id and its shots in mm', () => {
  const saved = normalizeSession(session('body-2x', [shot(0, 60, { score: 10, target: 0 }), shot(0, -138, { score: 10, target: 1 })]));
  assert.equal(saved.style, 'body-2x');
  assert.deepEqual(saved.shots.map((s) => [s.x, s.y, s.score, s.target]), [[0, 60, 10, 0], [0, -138, 10, 1]]);
});

test('a shot saved without a target is placed using the 4-sheet geometry', () => {
  // The 4-sheet body's head centre is at y = -138.
  const saved = normalizeSession(session('body-2x', [shot(0, -138)]));
  assert.equal(saved.shots[0].target, 1);
  // The same point on the multi styles belongs to different targets at the two sizes.
  assert.equal(normalizeSession(session('multi', [shot(-90, -110)])).shots[0].target, 0);
  assert.equal(normalizeSession(session('multi-2x', [shot(-40, -40)])).shots[0].target, 2);
  assert.equal(normalizeSession(session('multi', [shot(-40, -40)])).shots[0].target, 0);
});

test('sessions from before target styles, or with an unknown style, are round', () => {
  assert.equal(normalizeSession(session(undefined, [])).style, 'round');
  assert.equal(normalizeSession(session('hexagon-2x', [])).style, 'round');
  assert.equal(normalizeSession(session('round', [])).style, 'round');
});

test('something that is not a session is dropped', () => {
  assert.equal(normalizeSession(null), null);
  assert.equal(normalizeSession({ id: 'x' }), null);
});

test('a called target is kept; a missing or out-of-range one becomes null', () => {
  const saved = normalizeSession(session('multi', [shot(0, 0, { called: 2 }), shot(0, 0, { called: 5 }), shot(0, 0), shot(0, 0, { called: '1' })]));
  assert.deepEqual(saved.shots.map((s) => s.called), [2, null, null, null]);
});
