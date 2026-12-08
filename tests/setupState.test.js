import test from 'node:test';
import assert from 'node:assert/strict';
import { setupSteps } from '../js/setupState.js';

const steps = (cameraLive, calibrated, tapping = false) => setupSteps({ cameraLive, calibrated, tapping });

test('with the camera off, the camera is next and calibrating waits for it', () => {
  assert.deepEqual(steps(false, false), { camera: 'current', target: 'done', calibrate: 'disabled', ready: false });
});

test('a saved calibration does not make Setup ready while the camera is off', () => {
  assert.deepEqual(steps(false, true), { camera: 'current', target: 'done', calibrate: 'disabled', ready: false });
});

test('with the camera on, calibrating is next', () => {
  assert.deepEqual(steps(true, false), { camera: 'done', target: 'done', calibrate: 'current', ready: false });
});

test('camera on and calibrated is ready', () => {
  assert.deepEqual(steps(true, true), { camera: 'done', target: 'done', calibrate: 'done', ready: true });
});

test('tapping the squares again is not ready until the taps are finished', () => {
  assert.deepEqual(steps(true, true, true), { camera: 'done', target: 'done', calibrate: 'current', ready: false });
  assert.deepEqual(steps(true, false, true), { camera: 'done', target: 'done', calibrate: 'current', ready: false });
});
