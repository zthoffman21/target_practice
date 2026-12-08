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

Shots, settings, and calibration are stored separately on each device. To move sessions between devices, use Export and Import in the ⋯ menu on the History tab.

## Using it

The Setup tab is a checklist. The step to do next is laid out as a card with a filled number, finished steps get a tick, and when the camera is on and the target is calibrated a **Ready** box with **Start shooting** appears at the top. If a calibration is saved from last time, the app starts the camera by itself and goes straight to Ready.

1. **Camera.** Mount the camera or phone so it can see the whole target, including all 4 black squares, and tap Start camera. Off-angle is fine. A steady mount matters most.
2. **Target.** Choose a **Target**: Round, Multi (5 oval targets), or Body silhouette (torso and head rings), and a **Size**: 1 sheet, or 4 sheets for the same target at twice the size. Then open the printable target and print single-sided at 100% / Actual size. The bar at the bottom should measure exactly 100 mm. The print page has the same two dropdowns. This step can be done at any time, before or after the camera. Each saved session remembers its target and size; changing either starts a new session, and changing the size also clears the calibration.
3. **Calibrate.** Tap Calibrate, then tap the squares on the video in the order shown: top-left, top-right, bottom-right, bottom-left. **Undo tap** takes back the last one and **Cancel** stops. The green rings drawn over the video should line up with the printed rings. Calibrate again whenever the camera or paper moves; **Reset calibration** forgets it.
4. **Tune detection (optional).** Open **Tuning** at the bottom of Setup and flash the laser on the paper. On the Setup tab a flash is only reported, not recorded as a shot. The meter bar should stay left of the dark line while idle and jump past it on each flash. If shots are missed, raise the sensitivity. If shots appear on their own, lower it.
5. **Shoot.** The Shoot tab shows the camera or the target. On a wide window the timer, the score boxes and Start sit in the middle of the green band at the top, with the **Free | Timed** and **Camera | Target** switches at its right end, so the rest of the window is the picture. A narrower desktop window has them in one bar under the picture; a phone has the timer and boxes in a strip above the picture and the controls under it (held sideways they lie over the picture's top edge). **Free** records every shot, with no time, and has no timer or Start. **Timed** records only during a round: set **Shots** (default 5) on the card's Timer tab and tap Start. After a random 3–5 s wait it beeps; fire. After that many shots it double-beeps and stops. A shot fired before the beep is early: it shows **E**, scores 0 and counts as one of the round's shots. A shot before Start or after the round is not counted, and a message says so. Each Start begins a new round on a fresh target. The score boxes show the current round: one box per shot, the latest in red, M for a miss, E for an early shot, and the round's total at the end. A timed round of five shots or fewer has one box for each shot of the count; otherwise they show the latest five shots, with a count of the earlier ones. The arrow on the right edge (or a tap on the score boxes) slides out the score card. It has three tabs: **Rounds** (the day's totals and a row of boxes for every round, each with an X that deletes that round after asking), **Shots** (the figures for each target on a multi-target sheet, and the shot-by-shot table for the current target) and **Timer** (the timer settings). The arrow again, the X on the card, or Escape slides it away. There is nothing to save: every shot is written to History as it is fired, and the card is the day's shooting on one target type; it carries on if you reload or reopen the app the same day, and a new day starts a new card. **New round** gives a fresh target and keeps the day's shots on the card. **Clear score card** empties the card; what was on it stays in History.
   On the Multi target, turn on **Call out a target number to hit**: at the beep the app says and shows a random target number (1–5, printed beside each target). For that round, hits on any other target score 0.

6. **Review.** The History tab shows a trend for one target at a time (pick it at the top right): average score per shot and group size for each session, oldest on the left. Point at or tap a dot to read that session, and click it (on a touch screen, tap it a second time) to open the session with its target, stats and shot table. On Multi and Body silhouette the group is the average over the targets with 2 or more shots. Below the trend is the list of sessions; the one still open on the Shoot tab is tagged. Delete is on the session's own screen.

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
- Turn on the **Debug** box (under Tuning) to see what the detector sees. Red pixels are above the threshold. While debug is on, you can click the video to add a test shot without the laser.

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `css/style.css`, `js/main.js` | App shell, UI, wiring |
| `target.html` | Printable target (any style, 1 or 4 sheets), drawn by `js/targetSvg.js` |
| `js/targetSpec.js` | Target styles in mm: scoring zones, drawing, anchor squares, and how each size tiles onto sheets |
| `js/camera.js` | Camera picking and opening |
| `js/calibration.js`, `js/homography.js` | Tap-to-calibrate and the camera → paper perspective map |
| `js/detector.js` | Laser flash detection (works for red or green) |
| `js/scoring.js` | Zone score, which target a shot belongs to, group size and center, trend points |
| `js/timer.js` | Random 3–5 s start delay, start/stop beeps, sounds |
| `js/draw.js` | Top-down target diagram with hits, trend charts |
| `js/setupState.js` | Which Setup step is next and when Setup is ready |
| `js/storage.js` | Settings, calibration, sessions and the open session in localStorage |
| `tests/` | Geometry, scoring, calibration, storage, session and Setup tests |

## Tests

```
node --test
```

Needs Node 22.7 or newer and nothing else. Node prints a warning that the module type is not specified; it is harmless.
