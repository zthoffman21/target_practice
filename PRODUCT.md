# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The owner, and possibly one friend. Each is a shooter doing dry-fire practice at home with a laser cartridge, using their own PC with a USB webcam or an iPhone. They already know how the app works; it does not need to teach strangers.

## Product Purpose

Laser Target watches a printed target through a camera, finds each laser flash, and logs the shot with its score, group size, and timer splits. A session succeeds when:

- every shot is detected and placed correctly, with no missed or phantom shots;
- the shooter gets from opening the app to the first timed string quickly, with a saved calibration and nothing to save by hand;
- the target, timer, and last shot can be read from shooting distance with both hands on the pistol.

## Positioning

A printed paper target and an ordinary camera are the whole rig. Four taps on the corner squares map the camera view to the paper, so the camera can sit off-angle. Nothing is installed and no account exists.

## Operating Context

- Setup: mount the camera, pick and print a target (Round, Multi, Body silhouette; 1 sheet or 4 sheets), calibrate with four taps, optionally tune detection.
- Shoot: timed strings with a random 3–5 s start delay and beeps, or free fire. On Multi, the app can call out a target number.
- Review: History shows a per-target trend, a session list, and a session detail screen.
- Environments: desktop Chrome or Edge on `localhost`; iPhone Safari over HTTPS (GitHub Pages), added to the Home Screen.
- The shooter stands metres from the screen while shooting and touches it only between strings.

## Capabilities and Constraints

- No build step and no dependencies: static HTML, CSS, and ES modules. Tests run with `node --test`.
- Local-only data: shots, settings, and calibration live in `localStorage` on each device. Export and Import are the only way to move sessions.
- Phone and desktop are equal targets; each gets a tuned layout.
- Sessions save automatically. A session continues across reloads on the same day and target.
- Shots are recorded only on the Shoot tab.
- Printed targets must print at 100% scale; `target.html` is the print page.

## Brand Commitments

- Name: Laser Target. Icon: `icon.svg`.

## Evidence on Hand

- `README.md`: usage and file map.
- `demo/`: demo page.
- No testimonials, user counts, or benchmarks exist. Do not invent any.

## Product Principles

1. The shot record must be right before anything else is improved.
2. Starting a session should take as few steps as possible.
3. Whatever the shooter needs mid-string must be readable from shooting distance.
4. The app stays a folder of static files that runs with no install.
5. Data stays on the device.
