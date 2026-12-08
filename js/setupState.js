// Where the user is in Setup. Each step is 'current' (do this next), 'done', or 'disabled' (waits for an earlier step).
// The target can be picked and printed at any time and the app cannot see the paper, so that step never blocks.
export function setupSteps({ cameraLive, calibrated, tapping }) {
  let calibrate = 'disabled';
  if (cameraLive) calibrate = calibrated && !tapping ? 'done' : 'current';
  return {
    camera: cameraLive ? 'done' : 'current',
    target: 'done',
    calibrate,
    ready: cameraLive && calibrated && !tapping,
  };
}
