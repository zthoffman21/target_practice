import test from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../js/storage.js';
import { trendPoints } from '../js/scoring.js';

// A stand-in for the browser's localStorage.
function useStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  globalThis.localStorage = {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
  return data;
}

const shot = (x, y, score, extra = {}) => ({ x, y, score, target: 0, string: 1, t: null, split: null, timed: false, called: null, ...extra });
const session = (id, date, style, shots) => ({ id, date, style, shots });

test('sessions saved before auto-save still load', () => {
  useStorage({
    'laserTarget.sessions': JSON.stringify([{ id: 'old', date: '2026-11-01T10:00:00.000Z', shots: [{ x: 0, y: 0, score: 10, string: 1, t: 1.2, split: null, timed: true }] }]),
  });
  const [loaded] = store.loadSessions();
  assert.equal(loaded.id, 'old');
  assert.equal(loaded.style, 'round');
  assert.equal(loaded.date, '2026-11-01T10:00:00.000Z');
  assert.deepEqual([loaded.shots[0].score, loaded.shots[0].t, loaded.shots[0].timed], [10, 1.2, true]);
});

test('saving the same session after each shot keeps one record and its start date', () => {
  useStorage();
  const date = '2026-12-08T09:00:00.000Z';
  assert.equal(store.saveSession(session('a', date, 'round', [shot(0, 0, 10)])), true);
  assert.equal(store.saveSession(session('a', date, 'round', [shot(0, 0, 10), shot(5, 5, 9)])), true);
  const all = store.loadSessions();
  assert.equal(all.length, 1);
  assert.equal(all[0].date, date);
  assert.equal(all[0].shots.length, 2);
});

test('a full or blocked storage is reported, not thrown', () => {
  useStorage();
  globalThis.localStorage.setItem = () => {
    throw new Error('QuotaExceededError');
  };
  assert.equal(store.saveSession(session('a', '2026-12-08T09:00:00.000Z', 'round', [shot(0, 0, 10)])), false);
});

test('the open session pointer is saved, read back and cleared', () => {
  useStorage();
  assert.equal(store.loadCurrent(), null);
  store.saveCurrent({ id: 'a', pageStart: 3 });
  assert.deepEqual(store.loadCurrent(), { id: 'a', pageStart: 3 });
  store.clearCurrent();
  assert.equal(store.loadCurrent(), null);
});

test('a damaged open session pointer is ignored', () => {
  useStorage({ 'laserTarget.current': JSON.stringify({ pageStart: 2 }) });
  assert.equal(store.loadCurrent(), null);
  useStorage({ 'laserTarget.current': 'not json' });
  assert.equal(store.loadCurrent(), null);
});

test('a session is carried on only on the day it started and on the same target', () => {
  const started = new Date(2026, 11, 8, 9, 0); // local time
  const s = session('a', started.toISOString(), 'round', [shot(0, 0, 10)]);
  assert.equal(store.shouldResume(s, 'round', new Date(2026, 11, 8, 23, 59)), true);
  assert.equal(store.shouldResume(s, 'round', new Date(2026, 11, 9, 0, 1)), false);
  assert.equal(store.shouldResume(s, 'round-2x', new Date(2026, 11, 8, 10, 0)), false);
  assert.equal(store.shouldResume(s, 'multi', new Date(2026, 11, 8, 10, 0)), false);
  assert.equal(store.shouldResume(undefined, 'round', started), false);
});

test('importing does not overwrite a session that is already there', () => {
  useStorage();
  store.saveSession(session('a', '2026-12-08T09:00:00.000Z', 'round', [shot(0, 0, 10), shot(1, 1, 10)]));
  const added = store.importSessions([
    session('a', '2026-12-01T09:00:00.000Z', 'round', [shot(50, 50, 5)]),
    session('b', '2026-12-02T09:00:00.000Z', 'round', [shot(0, 0, 10)]),
  ]);
  assert.equal(added, 1);
  const all = store.loadSessions();
  assert.equal(all.length, 2);
  assert.equal(all.find((s) => s.id === 'a').shots.length, 2);
});

test('the trend has one point per session of that style with shots, oldest first', () => {
  const sessions = [
    session('new', '2026-12-08T09:00:00.000Z', 'round', [shot(0, 0, 10), shot(30, 40, 6)]),
    session('other', '2026-12-07T09:00:00.000Z', 'multi', [shot(0, 0, 10)]),
    session('big', '2026-12-06T09:00:00.000Z', 'round-2x', [shot(0, 0, 10)]),
    session('empty', '2026-12-05T09:00:00.000Z', 'round', []),
    session('old', '2026-12-01T09:00:00.000Z', 'round', [shot(0, 0, 10)]),
  ];
  const points = trendPoints(sessions, 'round');
  assert.deepEqual(points.map((p) => p.id), ['old', 'new']);
  assert.deepEqual([points[1].count, points[1].average, points[1].group], [2, 8, 50]);
});

test('a session with a single shot has a score but no group', () => {
  const [point] = trendPoints([session('a', '2026-12-08T09:00:00.000Z', 'round', [shot(0, 0, 10)])], 'round');
  assert.deepEqual([point.average, point.group], [10, null]);
});

test('on a style with several targets the group is the mean over the targets with 2 or more shots', () => {
  const shots = [
    shot(0, 0, 10, { target: 0 }),
    shot(0, 20, 9, { target: 0 }), // target 0: 20 mm
    shot(100, 0, 8, { target: 1 }),
    shot(140, 0, 7, { target: 1 }), // target 1: 40 mm
    shot(-100, 0, 6, { target: 2 }), // target 2: one shot, no group
  ];
  const [point] = trendPoints([session('a', '2026-12-08T09:00:00.000Z', 'multi', shots)], 'multi');
  assert.equal(point.group, 30);
  const [lone] = trendPoints([session('b', '2026-12-08T09:00:00.000Z', 'multi', [shots[0], shots[2], shots[4]])], 'multi');
  assert.equal(lone.group, null);
});

test('a refused write is reported by delete and import', () => {
  const data = useStorage({ 'laserTarget.sessions': JSON.stringify([session('a', '2026-12-01T10:00:00.000Z', 'round', [shot(0, 0, 10)])]) });
  assert.equal(store.deleteSession('missing'), true);
  globalThis.localStorage.setItem = () => {
    throw new Error('QuotaExceededError');
  };
  assert.equal(store.deleteSession('a'), false);
  assert.throws(() => store.importSessions([session('b', '2026-12-02T10:00:00.000Z', 'round', [shot(0, 0, 9)])]), /storage is full or blocked/);
  assert.equal(JSON.parse(data.get('laserTarget.sessions')).length, 1);
});
