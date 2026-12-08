import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptsShot, shotMark, cardRows, stringBoxes } from '../js/scoring.js';
import { DEFAULT_SETTINGS } from '../js/storage.js';

test('free shoot records every shot', () => {
  for (const timerState of ['idle', 'waiting', 'running']) assert.equal(acceptsShot('free', timerState), true);
});

test('timed records only while a round is on', () => {
  assert.equal(acceptsShot('timed', 'idle'), false, 'before Start and after the round ends');
  assert.equal(acceptsShot('timed', 'waiting'), true, 'during the stand-by wait: logged as early');
  assert.equal(acceptsShot('timed', 'running'), true);
});

test('the mode starts as free shoot, so no shot is dropped before a mode is chosen', () => {
  assert.equal(DEFAULT_SETTINGS.mode, 'free');
});

test('an early shot shows E, a miss M, a hit its points', () => {
  const early = { score: 0, timed: true, t: null, string: 1 };
  const miss = { score: 0, timed: true, t: 1.2, string: 1 };
  const freeMiss = { score: 0, timed: false, t: null, string: 1 };
  const hit = { score: 9, timed: true, t: 2, string: 1 };
  assert.deepEqual([early, miss, freeMiss, hit].map(shotMark), ['E', 'M', 'M', '9']);
  assert.equal(shotMark({ score: 8, timed: true, t: null }), '8', 'an early shot saved with points keeps showing them');
  assert.deepEqual(cardRows([early, miss, hit]).rows[0].marks, ['E', 'M', '9']);
  assert.equal(cardRows([early, miss, hit]).rows[0].total, 9);
  assert.deepEqual(stringBoxes([early, hit], { timed: true, shotCount: 3 }).marks, ['E', '9', null]);
  assert.deepEqual(stringBoxes([early, hit]).marks, ['E', '9', null, null, null]);
});
