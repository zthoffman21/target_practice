import test from 'node:test';
import assert from 'node:assert/strict';
import { cardRows, stringBoxes } from '../js/scoring.js';

// The numbers in the boxes; what each box shows (marks: E, M or the points) is tested in mode.test.js.
const numbers = (...args) => { const { marks, ...rest } = stringBoxes(...args); return rest; };
const shot = (string, score, extra = {}) => ({ x: 0, y: 0, score, target: 0, string, t: null, split: null, timed: false, called: null, ...extra });

test('card rows: one row per string, at least five columns', () => {
  const card = cardRows([shot(1, 10), shot(1, 8), shot(2, 9, { timed: true, t: 1.2 }), shot(2, 0, { timed: true, t: 1.9 })]);
  assert.equal(card.columns, 5);
  assert.deepEqual(card.rows.map((r) => [r.string, r.timed, r.scores, r.total, r.time]), [
    [1, false, [10, 8], 18, null],
    [2, true, [9, 0], 9, 1.9],
  ]);
});

test('card rows: the card widens to the longest string', () => {
  const card = cardRows(Array.from({ length: 12 }, () => shot(1, 7)));
  assert.equal(card.columns, 12);
  assert.equal(card.rows[0].total, 84);
});

test('card rows: an empty page has no rows; a called target and early shots are kept', () => {
  assert.deepEqual(cardRows([]), { columns: 5, rows: [] });
  // an early shot (timed, no time yet) and shots on different targets of a Multi sheet stay in the one row, in firing order
  const card = cardRows([shot(3, 6, { timed: true }), shot(3, 10, { timed: true, t: 0.8, target: 2, called: 2 }), shot(3, 0, { timed: true, t: 1.5, target: 4, called: 2 })]);
  assert.deepEqual(card.rows[0].scores, [6, 10, 0]);
  assert.equal(card.rows[0].called, 2);
  assert.equal(card.rows[0].total, 16);
  assert.equal(card.rows[0].time, 1.5);
});

test('score boxes: a timed string has one box per shot of the count', () => {
  assert.deepEqual(numbers([], { timed: true, shotCount: 5 }), { boxes: [null, null, null, null, null], earlier: 0, total: 0 });
  assert.deepEqual(numbers([shot(1, 10), shot(1, 0)], { timed: true, shotCount: 3 }), { boxes: [10, 0, null], earlier: 0, total: 10 });
});

test('score boxes: free fire, a string past its count, and a long count show the latest five', () => {
  assert.deepEqual(numbers([], {}), { boxes: [null, null, null, null, null], earlier: 0, total: 0 });
  assert.deepEqual(numbers([shot(1, 9), shot(1, 8)], {}), { boxes: [9, 8, null, null, null], earlier: 0, total: 17 });
  const eight = [10, 9, 8, 7, 6, 5, 4, 3].map((v) => shot(1, v));
  assert.deepEqual(numbers(eight, {}), { boxes: [7, 6, 5, 4, 3], earlier: 3, total: 52 });
  assert.deepEqual(numbers(eight.slice(0, 6), { timed: true, shotCount: 5 }), { boxes: [9, 8, 7, 6, 5], earlier: 1, total: 45 });
  assert.deepEqual(numbers([shot(1, 9)], { timed: true, shotCount: 20 }), { boxes: [9, null, null, null, null], earlier: 0, total: 9 });
});
