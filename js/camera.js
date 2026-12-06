let currentStream = null;

export async function listCameras() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === 'videoinput');
}

// deviceId null = let the browser pick, preferring the back camera on phones.
export async function openCamera(video, deviceId) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('This browser cannot use the camera here. On iPhone, open the page over HTTPS in Safari.');
  }
  stopCamera(video);
  const base = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } };
  const videoConstraints = deviceId
    ? { ...base, deviceId: { exact: deviceId } }
    : { ...base, facingMode: { ideal: 'environment' } };
  currentStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: videoConstraints });
  video.srcObject = currentStream;
  await video.play();
  return currentStream;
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
