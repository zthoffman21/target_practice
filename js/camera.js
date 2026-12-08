let currentStream = null;
let request = 0; // counts openCamera calls, so a call that was overtaken can tell

// The browser's list can stall while a camera driver is busy or restarting. It is given up on after a few
// seconds, so the page is never left waiting for it: the default camera can still be started.
export async function listCameras(timeoutMs = 3000) {
  const devices = await Promise.race([
    navigator.mediaDevices.enumerateDevices(),
    new Promise((_, reject) => setTimeout(() => reject(new Error('Listing the cameras took too long.')), timeoutMs)),
  ]);
  return devices.filter((d) => d.kind === 'videoinput');
}

// Some cameras take a moment to let go after their last stream was stopped (a restart, or a start that was
// overtaken), and report "device in use" until then. That error is retried twice before it is given up on.
async function getStream(constraints) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      if (err.name !== 'NotReadableError' || attempt === 2) throw err;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
}

// Chrome rejects play() with an AbortError when the element reloads under it, which a camera that restarts its
// stream as it opens can cause. The stream is still attached then, so play is asked for again.
async function playVideo(video) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await video.play();
    } catch (err) {
      if (err.name !== 'AbortError' || attempt === 2 || !video.srcObject) throw err;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
}

// deviceId null = let the browser pick, preferring the back camera on phones.
// Two starts can overlap (the automatic start and a tap on Start camera, or a double tap). The later one wins:
// the earlier call stops its own stream and returns null, and its interrupted play() is not an error.
// A start that fails lets go of the camera, so the app never says "off" while it holds a stream.
export async function openCamera(video, deviceId) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('This browser cannot use the camera here. On iPhone, open the page over HTTPS in Safari.');
  }
  const mine = ++request;
  stopCamera(video);
  const base = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } };
  const videoConstraints = deviceId
    ? { ...base, deviceId: { exact: deviceId } }
    : { ...base, facingMode: { ideal: 'environment' } };
  try {
    const stream = await getStream({ audio: false, video: videoConstraints });
    if (mine !== request) {
      stream.getTracks().forEach((t) => t.stop());
      return null;
    }
    currentStream = stream;
    video.srcObject = stream;
    await playVideo(video);
    return mine === request ? stream : null;
  } catch (err) {
    if (mine !== request) return null;
    stopCamera(video);
    throw err;
  }
}

export function stopCamera(video) {
  currentStream?.getTracks().forEach((t) => t.stop());
  currentStream = null;
  video.srcObject = null;
}

export function currentDeviceId() {
  return currentStream?.getVideoTracks()[0]?.getSettings().deviceId || '';
}

// Freezes auto exposure so the camera doesn't dim the scene around the laser. Returns false if unsupported.
export async function setExposureLocked(locked) {
  const track = currentStream?.getVideoTracks()[0];
  if (!track?.getCapabilities) return false;
  const modes = track.getCapabilities().exposureMode || [];
  const mode = locked ? 'manual' : 'continuous';
  if (!modes.includes(mode)) return false;
  try {
    await track.applyConstraints({ advanced: [{ exposureMode: mode }] });
    return true;
  } catch {
    return false;
  }
}
