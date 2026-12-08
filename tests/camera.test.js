import test from 'node:test';
import assert from 'node:assert/strict';
import { openCamera, currentDeviceId, listCameras } from '../js/camera.js';

// A stand-in for the browser: getUserMedia resolves when the test says so, and the video element
// rejects a pending play() when srcObject changes, as Chrome does ("interrupted by a new load request").
function fakeBrowser() {
  const pending = [];
  const stream = (id) => {
    const track = { stopped: false, stop() { this.stopped = true; }, getSettings: () => ({ deviceId: id }) };
    return { id, track, getTracks: () => [track], getVideoTracks: () => [track] };
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { getUserMedia: () => new Promise((resolve) => pending.push((id) => resolve(stream(id)))) } },
  });
  let interrupt = null;
  const video = {
    _src: null,
    get srcObject() { return this._src; },
    set srcObject(v) { this._src = v; interrupt?.(new Error('The play() request was interrupted by a new load request.')); interrupt = null; },
    play() { return new Promise((resolve, reject) => { interrupt = reject; video.finish = () => { interrupt = null; resolve(); }; }); },
  };
  return { pending, video };
}
const tick = () => new Promise((r) => setTimeout(r));

test('a single start returns its stream', async () => {
  const { pending, video } = fakeBrowser();
  const a = openCamera(video, null);
  pending.shift()('cam-a');
  await tick();
  video.finish();
  assert.equal((await a).id, 'cam-a');
  assert.equal(currentDeviceId(), 'cam-a');
});

test('overlapping starts: the later one wins and the earlier one is not an error', async () => {
  const { pending, video } = fakeBrowser();
  const a = openCamera(video, null);
  const b = openCamera(video, null);
  const [grantA, grantB] = pending;
  grantA('cam-a'); // arrives after the second start was asked for
  await tick();
  grantB('cam-b');
  await tick();
  video.finish();
  assert.equal(await a, null);
  assert.equal((await b).id, 'cam-b');
  assert.equal(video.srcObject.id, 'cam-b');
  assert.equal(currentDeviceId(), 'cam-b');
});

test('a start overtaken while its video is starting to play stops quietly', async () => {
  const { pending, video } = fakeBrowser();
  const a = openCamera(video, null);
  pending.shift()('cam-a');
  await tick(); // a is now waiting in play()
  const streamA = video.srcObject;
  const b = openCamera(video, null); // clears srcObject, which interrupts a's play()
  assert.equal(await a, null);
  assert.equal(streamA.track.stopped, true, 'the overtaken stream is released');
  pending.shift()('cam-b');
  await tick();
  video.finish();
  assert.equal((await b).id, 'cam-b');
});

test('a camera that is still being released is tried again', async () => {
  const { video } = fakeBrowser();
  let calls = 0;
  const track = { stop() {}, getSettings: () => ({ deviceId: 'cam-a' }) };
  navigator.mediaDevices.getUserMedia = async () => {
    calls += 1;
    if (calls === 1) throw Object.assign(new Error('Device in use'), { name: 'NotReadableError' });
    return { id: 'cam-a', getTracks: () => [track], getVideoTracks: () => [track] };
  };
  const a = openCamera(video, null);
  await new Promise((r) => setTimeout(r, 500));
  video.finish();
  assert.equal((await a).id, 'cam-a');
  assert.equal(calls, 2);
});

test('a camera that stays in use is reported after three tries', async () => {
  const { video } = fakeBrowser();
  let calls = 0;
  navigator.mediaDevices.getUserMedia = async () => {
    calls += 1;
    throw Object.assign(new Error('Device in use'), { name: 'NotReadableError' });
  };
  await assert.rejects(openCamera(video, null), { name: 'NotReadableError' });
  assert.equal(calls, 3);
});

const abort = () => Object.assign(new Error('The play() request was interrupted by a new load request.'), { name: 'AbortError' });
const oneCamera = () => {
  const track = { stopped: false, stop() { this.stopped = true; }, getSettings: () => ({ deviceId: 'cam-a' }) };
  navigator.mediaDevices.getUserMedia = async () => ({ id: 'cam-a', getTracks: () => [track], getVideoTracks: () => [track] });
  return track;
};

test('a play() interrupted by the camera itself is asked for again', async () => {
  const { video } = fakeBrowser();
  oneCamera();
  let plays = 0;
  video.play = async () => {
    plays += 1;
    if (plays === 1) throw abort();
  };
  assert.equal((await openCamera(video, null)).id, 'cam-a');
  assert.equal(plays, 2);
});

test('a start that fails releases the camera', async () => {
  const { video } = fakeBrowser();
  const track = oneCamera();
  video.play = async () => { throw abort(); };
  await assert.rejects(openCamera(video, null), { name: 'AbortError' });
  assert.equal(track.stopped, true);
  assert.equal(video.srcObject, null);
  assert.equal(currentDeviceId(), '');
});

test('listing the cameras keeps video inputs only', async () => {
  fakeBrowser();
  navigator.mediaDevices.enumerateDevices = async () => [{ kind: 'videoinput', deviceId: 'a' }, { kind: 'audioinput', deviceId: 'b' }];
  assert.deepEqual((await listCameras()).map((d) => d.deviceId), ['a']);
});

test('a camera list that never arrives is given up on', async () => {
  fakeBrowser();
  navigator.mediaDevices.enumerateDevices = () => new Promise(() => {});
  await assert.rejects(listCameras(30), /took too long/);
});
