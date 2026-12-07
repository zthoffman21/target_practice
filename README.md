# Laser Target

A browser app for dry-fire practice with a laser cartridge. A camera watches a printed target, finds each laser flash, and logs the shot with its score, group size, and timer splits. There is nothing to install and no build step.

## Run it on the PC (USB webcam)

```
cd laser_target
python -m http.server 8000
```

Open http://localhost:8000 in Chrome or Edge. Browsers only allow the camera on `localhost` or over HTTPS, so opening `index.html` straight from disk will not work.

## Run it on iPhone

Safari needs HTTPS before it will give a page the camera. The simplest host is GitHub Pages:

1. Push this folder to a GitHub repo.
2. In the repo, go to Settings → Pages and deploy from the `main` branch, root folder.
3. Open `https://<user>.github.io/<repo>/` in Safari and allow the camera.
4. Share → Add to Home Screen, so it opens full screen like an app.

Shots, settings, and calibration are stored separately on each device. To move sessions between devices, use Export and Import on the History tab.

## Using it

1. **Pick and print the target.** On the Setup tab, choose a **Target**: Round, Multi (5 oval targets), or Body silhouette (torso and head rings). Then open the printable target and print at 100% / Actual size. The scale bar should measure exactly 100 mm. The print page also has a Target dropdown. Each saved session remembers its target; changing the target starts a new session.
2. **Set up the camera.** Mount the camera or phone so it can see the whole sheet, including all 4 black squares. Off-angle is fine. A steady mount matters most.
3. **Calibrate.** On the Setup tab, tap Calibrate, then tap the squares in order: top-left, top-right, bottom-right, bottom-left. The green rings drawn over the video should line up with the printed rings. Calibrate again whenever the camera or paper moves.
4. **Tune detection.** Flash the laser on the paper. The meter bar should stay left of the white line while idle and jump past it on each flash. If shots are missed, raise the sensitivity. If shots appear on their own, lower it.
5. **Shoot.** On the Shoot tab, set **Shots** (default 5) and tap Start. After a random 3–5 s wait it beeps; fire. After that many shots it double-beeps and stops. Shots fired before the beep are logged as early and do not count. Each Start begins a new string with its own times and splits, on a fresh target. You can also fire without the timer. **Clear** gives a fresh target without losing anything: the cleared shots stay in the session. Tap Save session to keep the whole session in History, or New session to start over (unsaved shots are discarded).

### Detection tips

- Soft, even lighting works best. Avoid direct sun on the paper and flickering light falling on it.
- If the camera keeps adjusting brightness, try **Lock exposure** (on cameras that support it), or dim the room a little.
- Turn on the **Debug** box to see what the detector sees. Red pixels are above the threshold. While debug is on, you can click the video to add a test shot without the laser.

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `css/style.css`, `js/main.js` | App shell, UI, wiring |
| `target.html` | Printable target (any style), drawn by `js/targetSvg.js` |
| `js/targetSpec.js` | Target styles in mm: scoring zones, drawing, anchor squares |
| `js/camera.js` | Camera picking and opening |
| `js/calibration.js`, `js/homography.js` | Tap-to-calibrate and the camera → paper perspective map |
| `js/detector.js` | Laser flash detection (works for red or green) |
| `js/scoring.js` | Zone score, which target a shot belongs to, group size and center |
| `js/timer.js` | Random 3–5 s start delay, start/stop beeps, sounds |
| `js/draw.js` | Top-down target diagram with hits |
| `js/storage.js` | Settings, calibration, and sessions in localStorage |
