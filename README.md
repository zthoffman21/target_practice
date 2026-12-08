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

1. **Pick and print the target.** On the Setup tab, choose a **Target**: Round, Multi (5 oval targets), or Body silhouette (torso and head rings), and a **Size**: 1 sheet, or 4 sheets for the same target at twice the size. Then open the printable target and print single-sided at 100% / Actual size. The bar at the bottom should measure exactly 100 mm. The print page has the same two dropdowns. Each saved session remembers its target and size; changing either starts a new session, and changing the size also clears the calibration.
2. **Set up the camera.** Mount the camera or phone so it can see the whole target, including all 4 black squares. Off-angle is fine. A steady mount matters most.
3. **Calibrate.** On the Setup tab, tap Calibrate, then tap the squares in order: top-left, top-right, bottom-right, bottom-left. The green rings drawn over the video should line up with the printed rings. Calibrate again whenever the camera or paper moves.
4. **Tune detection.** Flash the laser on the paper. The meter bar should stay left of the white line while idle and jump past it on each flash. If shots are missed, raise the sensitivity. If shots appear on their own, lower it.
5. **Shoot.** On the Shoot tab, set **Shots** (default 5) and tap Start. After a random 3–5 s wait it beeps; fire. After that many shots it double-beeps and stops. Shots fired before the beep are logged as early and do not count. Each Start begins a new string with its own times and splits, on a fresh target. You can also fire without the timer. **Clear** gives a fresh target without losing anything: the cleared shots stay in the session. Tap Save session to keep the whole session in History, or New session to start over (unsaved shots are discarded).
   On the Multi target, turn on **Call out a target number to hit**: at the beep the app says and shows a random target number (1–5, printed beside each target). For that string, hits on any other target score 0.

### 4-sheet targets

The 4-sheet size prints on four Letter sheets. Each sheet prints 10 mm past the seam, so after cutting, 10 mm of print lies under the neighbouring sheet.

1. Before cutting, measure a scale bar on each sheet. Tick to tick is 100 mm.
2. Cut along the dashed grey lines: the top-left sheet on its right and bottom lines, the top-right on its bottom line, the bottom-left on its right line. The bottom-right sheet is not cut.
3. Lay the top-left sheet over the top-right and the bottom-left over the bottom-right, then the top pair over the bottom pair. Line up the short grey ticks and the printed art.
4. Glue the overlaps or tape the back. Tape on the front shines under the laser. Mount the target flat: curl costs more accuracy than a seam that is a millimetre off.

Calibration is the same four taps, on the four corner squares. Afterwards the video also shows two dashed lines where the seams should be. To fit the larger target in view, move the camera back; do not switch to an ultra-wide lens, because its distortion bends the mapping. The laser dot is the same size on a target twice as big, so it covers fewer camera pixels: if shots are missed, raise the sensitivity or move the camera closer.

### Detection tips

- Soft, even lighting works best. Avoid direct sun on the paper and flickering light falling on it.
- If the camera keeps adjusting brightness, try **Lock exposure** (on cameras that support it), or dim the room a little.
- Turn on the **Debug** box to see what the detector sees. Red pixels are above the threshold. While debug is on, you can click the video to add a test shot without the laser.

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `css/style.css`, `js/main.js` | App shell, UI, wiring |
| `target.html` | Printable target (any style, 1 or 4 sheets), drawn by `js/targetSvg.js` |
| `js/targetSpec.js` | Target styles in mm: scoring zones, drawing, anchor squares, and how each size tiles onto sheets |
| `js/camera.js` | Camera picking and opening |
| `js/calibration.js`, `js/homography.js` | Tap-to-calibrate and the camera → paper perspective map |
| `js/detector.js` | Laser flash detection (works for red or green) |
| `js/scoring.js` | Zone score, which target a shot belongs to, group size and center |
| `js/timer.js` | Random 3–5 s start delay, start/stop beeps, sounds |
| `js/draw.js` | Top-down target diagram with hits |
| `js/storage.js` | Settings, calibration, and sessions in localStorage |
| `tests/` | Geometry, scoring, calibration and storage tests |

## Tests

```
node --test
```

Needs Node 22.7 or newer and nothing else. Node prints a warning that the module type is not specified; it is harmless.
