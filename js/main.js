import { listCameras, openCamera, currentDeviceId, setExposureLocked } from './camera.js';
import { createCalibration, isValidQuad, snapToAnchor } from './calibration.js';
import { applyHomography } from './homography.js';
import { LaserDetector } from './detector.js';
import { setupSteps } from './setupState.js';
import { ANCHOR_NAMES, STYLES, getStyle, styleId, outline } from './targetSpec.js';
import { scoreShot, computeStats, statsByTarget, trendPoints, cardRows, stringBoxes, acceptsShot, shotMark } from './scoring.js';
import { ShotTimer, unlockAudio, playClick, primeSpeech, speak } from './timer.js';
import { drawTargetDiagram, drawTrend, cssVar } from './draw.js';
import * as store from './storage.js';

const $ = (id) => document.getElementById(id);
const video = $('video');
const overlay = $('overlay');
const diagram = $('diagram');

const settings = store.loadSettings();
const state = {
  view: 'setup',
  stageMode: 'camera', // camera | target (Shoot tab only)
  cameraLive: false,
  calibration: null,
  calibrationNote: '', // why a saved calibration was dropped, shown on the Calibrate step
  tapping: null, // anchor points collected while calibrating
  shots: [], // every shot in the session; saved to History after each change
  pageStart: 0, // index of the first shot on the current page; Clear and timer Start begin a new page
  string: 0,
  stringStart: null,
  stringTimed: false,
  calledTarget: null, // Multi style: index of the target the timer called for this string
  sessionId: null,
  sessionDate: null, // when the session's first shot was fired; it is kept, so it means "started"
  saveFailed: false, // the last write to storage did not go through
  selectedSession: null, // History: the session whose detail is open
  trendStyle: null, // History: the target style the trend shows
  trendActive: -1, // History: the trend point under the pointer
};

const detector = new LaserDetector(video, { onShot: handleDetection, onLevel: updateMeter });

const timer = new ShotTimer({
  onBeep(at) {
    state.stringStart = at;
    if (state.calledTarget !== null) {
      const n = String(state.calledTarget + 1);
      speak(n);
      $('calledTarget').textContent = `Target ${n}`;
      $('calledTarget').hidden = false;
    }
  },
  onChange(timerState) {
    $('timerButton').textContent = timerState === 'idle' ? 'Start' : 'Stop';
    $('timerButton').classList.toggle('running', timerState !== 'idle');
    if (timerState !== 'idle') startTimerLoop();
    else renderTimerIdle();
  },
});

// ---------- Views ----------

function setView(view) {
  state.view = view;
  document.body.dataset.view = view;
  document.querySelectorAll('.tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === view);
    if (b.dataset.view === view) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.dataset.view === view));
  updateStageMode();
  if (view === 'history') renderHistory();
  if (view === 'shoot' && !state.calibration) showBanner('Calibrate the target first (Setup tab).', 3000);
}

function updateStageMode() {
  const showDiagram = state.view === 'shoot' && state.stageMode === 'target';
  diagram.hidden = !showDiagram;
  $('viewCamera').classList.toggle('active', state.stageMode === 'camera');
  $('viewTarget').classList.toggle('active', state.stageMode === 'target');
  if (showDiagram) drawTargetDiagram(diagram, pageShots(), settings.targetStyle);
}

let bannerTimeout = null;
function showBanner(text, ms) {
  const el = $('banner');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(bannerTimeout);
  if (ms) bannerTimeout = setTimeout(hideBanner, ms);
}
function hideBanner() {
  $('banner').hidden = true;
}

// The score card with the session buttons and timer settings. It slides out from the edge when the arrow tab or the
// score boxes are pressed; the scene gives up the room, so the picture, Undo and Start are never covered.
function setDrawer(open) {
  const wasInside = $('drawer').contains(document.activeElement);
  document.body.classList.toggle('drawer-open', open);
  $('boxes').setAttribute('aria-expanded', open);
  $('cardToggle').setAttribute('aria-expanded', open);
  $('cardToggle').setAttribute('aria-label', open ? 'Hide score card' : 'Show score card');
  if (open) showLatestOnCard();
  else if (wasInside) $('cardToggle').focus();
}
const toggleDrawer = () => setDrawer(!document.body.classList.contains('drawer-open'));

// The tables cannot scroll while the card or their tab is hidden, so they are moved to the latest shot when shown.
function showLatestOnCard() {
  scrollToLastShot($('shotTable'));
  const grid = $('stringGrid').parentElement;
  grid.scrollLeft = grid.scrollWidth;
  grid.scrollTop = grid.scrollHeight;
}

// The card's tabs: Rounds (the session's totals and a row per round), Shots (the current target: per-target
// figures and the shot table) and Timer (its settings).
const CARD_TABS = ['Rounds', 'Shots', 'Timer'];
function setCardTab(name) {
  for (const tab of CARD_TABS) {
    const on = tab === name;
    $(`tab${tab}`).setAttribute('aria-selected', on);
    $(`tab${tab}`).tabIndex = on ? 0 : -1;
    $(`pane${tab}`).hidden = !on;
  }
  showLatestOnCard();
}

// ---------- Camera ----------

// quiet: an automatic start that fails just leaves the Camera step to do.
async function startCamera({ quiet = false } = {}) {
  try {
    if (!(await openCamera(video, $('cameraSelect').value || null))) return; // a later start took over; it reports the result
    settings.cameraId = currentDeviceId();
    store.saveSettings(settings);
    await refreshCameraList();
    if (settings.lockExposure) await setExposureLocked(true);
    state.cameraLive = true;
    requestWakeLock();
  } catch (err) {
    state.cameraLive = false; // openCamera stops the previous stream before it asks for the new one
    state.tapping = null;
    const busy = err.name === 'NotReadableError'; // still held by something else after the retries
    if (!quiet) showBanner(busy ? 'The camera is in use. Close other apps or browser tabs that use it, then start it again.' : `Camera error: ${err.message}`);
  }
  $('videoWrap').classList.toggle('live', state.cameraLive);
  $('stageEmpty').hidden = state.cameraLive;
  renderSetup();
}

// A returning user with a saved calibration gets the camera without asking, and lands on Ready.
async function autoStartCamera() {
  await refreshCameraList(); // so the saved camera is selected before it is opened
  if (store.loadCalibration()) await startCamera({ quiet: true });
}

async function refreshCameraList() {
  const select = $('cameraSelect');
  let cams = [];
  try {
    cams = await listCameras();
  } catch {
    // enumerateDevices unavailable; keep the default option only
  }
  const current = currentDeviceId() || settings.cameraId;
  select.replaceChildren(
    new Option('Default camera', ''),
    ...cams.map((c, i) => new Option(c.label || `Camera ${i + 1}`, c.deviceId)),
  );
  select.value = cams.some((c) => c.deviceId === current) ? current : '';
}

function onVideoSize() {
  if (!video.videoWidth) return;
  overlay.width = video.videoWidth;
  overlay.height = video.videoHeight;
  $('videoWrap').style.setProperty('--ar', video.videoWidth / video.videoHeight);
  restoreCalibration();
  detector.start();
  drawOverlay();
}

// The browser releases the lock whenever the page is hidden; it is asked for again when the page is back.
let wakeLock = null;
async function requestWakeLock() {
  if (wakeLock) return;
  try {
    const lock = await navigator.wakeLock?.request('screen');
    if (!lock) return;
    wakeLock = lock;
    lock.addEventListener('release', () => {
      if (wakeLock === lock) wakeLock = null;
    });
  } catch {
    // not supported or denied; the screen may sleep
  }
}

// ---------- Calibration ----------

function beginCalibration() {
  if (!video.videoWidth) {
    showBanner('Start the camera first.', 3000);
    return;
  }
  setView('setup');
  state.tapping = [];
  promptNextAnchor();
}

function promptNextAnchor() {
  const i = state.tapping.length;
  showBanner(`Tap the ${ANCHOR_NAMES[i].toUpperCase()} black square (${i + 1} of 4)`);
  renderSetup();
  drawOverlay();
}

function undoTap() {
  if (!state.tapping?.length) return;
  state.tapping.pop();
  promptNextAnchor();
}

function cancelCalibration() {
  state.tapping = null;
  hideBanner();
  renderSetup();
  drawOverlay();
}

function finishCalibration() {
  const points = state.tapping;
  state.tapping = null;
  if (!isValidQuad(points)) {
    showBanner('Those taps were out of order. Tap top-left, top-right, bottom-right, bottom-left.', 5000);
    renderSetup();
    drawOverlay();
    return;
  }
  const cal = createCalibration(points, video.videoWidth, video.videoHeight, getStyle(settings.targetStyle));
  store.saveCalibration(cal);
  setCalibration(cal);
  showBanner('Calibrated. Check that the green rings line up with the printed rings.', 4000);
  window.scrollTo({ top: 0, behavior: 'smooth' }); // Ready is at the top of the checklist, under the video
}

// note: why there is no calibration, when a saved one could not be used.
function setCalibration(cal, note = '') {
  state.calibration = cal;
  state.calibrationNote = cal ? '' : note;
  detector.setRegion(cal ? cal.points : null);
  renderSetup();
  drawOverlay();
}

// Reuses the saved calibration when the camera resolution only scaled (same aspect ratio)
// and it was made on the current size of target (calibrations saved before sizes existed are 1-sheet).
function restoreCalibration() {
  const saved = store.loadCalibration();
  const style = getStyle(settings.targetStyle);
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!saved?.points?.length || !saved.width || !saved.height) return setCalibration(null);
  if ((saved.sheets ?? 1) !== style.sheets) return setCalibration(null, 'The saved calibration was for the other target size.');
  if (Math.abs(saved.width / saved.height - vw / vh) > 0.01) {
    return setCalibration(null, 'The camera image changed shape (rotated, or a different camera), so the saved calibration no longer fits.');
  }
  const k = vw / saved.width;
  setCalibration(createCalibration(saved.points.map(([x, y]) => [x * k, y * k]), vw, vh, style));
}

// ---------- Setup checklist ----------

function renderSetup() {
  const tapping = state.tapping;
  const steps = setupSteps({ cameraLive: state.cameraLive, calibrated: !!state.calibration, tapping: !!tapping });
  $('stepCamera').dataset.state = steps.camera;
  $('stepTarget').dataset.state = steps.target;
  $('stepCalibrate').dataset.state = steps.calibrate;
  $('setupReady').hidden = !steps.ready;

  $('cameraStatus').textContent = state.cameraLive ? 'On' : 'Off';
  $('startCamera').textContent = state.cameraLive ? 'Restart camera' : 'Start camera';
  $('startCamera').classList.toggle('primary', steps.camera === 'current');

  const style = getStyle(settings.targetStyle);
  $('targetStatus').textContent = style.sheets === 4 ? style.name : `${style.name} · 1 sheet`; // 4-sheet names already say so

  let status = 'Not done';
  let hint = 'Point the camera so the whole target and all 4 black squares are in view, then tap Calibrate.';
  if (steps.calibrate === 'disabled') {
    status = 'Needs the camera';
    hint = 'Start the camera first.';
  } else if (tapping) {
    status = `${tapping.length} of 4`;
    hint = 'Tap the centre of each black square on the video, in this order.';
  } else if (state.calibration) {
    status = 'Done';
    hint = 'The green rings on the video should line up with the printed rings. If the camera or the paper moves, calibrate again.';
  } else if (state.calibrationNote) {
    hint = `${state.calibrationNote} ${hint}`;
  }
  $('calibrateStatus').textContent = status;
  $('calibStatus').textContent = hint;

  $('tapSteps').hidden = !tapping;
  if (tapping) {
    [...$('tapSteps').children].forEach((li, i) => {
      li.classList.toggle('done', i < tapping.length);
      li.classList.toggle('next', i === tapping.length);
    });
  }
  const calibrate = $('calibrate');
  calibrate.hidden = !!tapping;
  calibrate.disabled = steps.calibrate === 'disabled';
  calibrate.textContent = state.calibration ? 'Calibrate again' : 'Calibrate';
  calibrate.classList.toggle('primary', steps.calibrate === 'current');
  $('undoTap').hidden = !tapping;
  $('undoTap').disabled = !tapping?.length;
  $('cancelCalibration').hidden = !tapping;
  $('clearCalibration').hidden = !!tapping || !state.calibration;
}

// ---------- Shots ----------

// Only the Shoot tab records shots; on Setup a flash is just reported, for tuning.
function handleDetection(vx, vy) {
  if (state.tapping || state.view === 'history') return;
  if (state.view !== 'shoot') {
    showBanner('Shot detected. Shots are recorded on the Shoot tab.', 1500);
    return;
  }
  addShot(vx, vy);
}

function addShot(vx, vy) {
  if (!state.calibration) {
    showBanner('Shot seen, but the target is not calibrated yet.', 2500);
    return;
  }
  startNewDay();
  if (!acceptsShot(settings.mode, timer.state)) {
    showBanner('Shot not counted. Press Start to begin a round.', 2500);
    return;
  }
  const [x, y] = applyHomography(state.calibration.toTarget, vx, vy);
  const hit = scoreShot(x, y, settings.targetStyle);
  const now = performance.now();
  if (!state.stringTimed && state.stringStart === null) {
    state.string += 1;
    state.stringStart = now; // marks the free round as open; free shots carry no time
  }
  // Free shoot has no time. A timed string that hasn't beeped yet: shot fired early, no time either.
  const t = !state.stringTimed || state.stringStart === null ? null : (now - state.stringStart) / 1000;
  // A called target (timed, after the beep): a hit on any other target is a miss.
  const called = state.stringTimed && t !== null ? state.calledTarget : null;
  const early = state.stringTimed && t === null;
  const score = early || (called !== null && hit.target !== called) ? 0 : hit.score; // an early shot scores nothing
  const prev = [...state.shots].reverse().find((s) => s.string === state.string && s.t !== null);
  const shot = {
    x: round(x, 1),
    y: round(y, 1),
    score,
    target: hit.target,
    string: state.string,
    t: t === null ? null : round(t, 3),
    split: t !== null && prev ? round(t - prev.t, 3) : null,
    timed: state.stringTimed,
    called,
  };
  state.shots.push(shot);
  persistSession();
  if (settings.shotSound) playClick();
  renderShoot();
  // A timed round is over after its count of shots. An early shot is one of them, so a round can end before the beep.
  if (state.stringTimed && roundShotCount() >= settings.shotCount) {
    if (timer.state === 'running') finishString();
    else {
      timer.cancel();
      endTimedString();
    }
  }
}

// Shots in the current timed round, early ones included.
const roundShotCount = () => state.shots.filter((s) => s.string === state.string && s.timed).length;

// Shots on the current page: what the target, table and stats show.
const pageShots = () => state.shots.slice(state.pageStart);


// Fresh target on screen. The shots stay in the session and are saved with it.
// The score card is one day's shooting. A shot on a later day than the card's first shot starts a new card;
// the earlier day stays in History. (Opening the app on a later day starts a new one too: resumeSession.)
function startNewDay() {
  if (!state.sessionDate || new Date(state.sessionDate).toDateString() === new Date().toDateString()) return;
  state.shots = [];
  state.pageStart = 0;
  state.string = state.stringTimed ? 1 : 0; // a timed round already under way carries on as the new day's first
  if (!state.stringTimed) state.stringStart = null;
  state.sessionId = null;
  state.sessionDate = null;
  state.saveFailed = false;
  store.clearCurrent();
}

// Delete one round from the card and from History, after asking: for a round spoiled by a malfunction.
function deleteRound(string) {
  const count = state.shots.filter((s) => s.string === string).length;
  if (!count) return;
  const number = [...new Set(state.shots.map((s) => s.string))].indexOf(string) + 1;
  if (!confirm(`Delete round ${number} (${count} shot${count === 1 ? '' : 's'})? This cannot be undone.`)) return;
  if (string === state.string) { // the round being shot: it is over
    if (timer.state !== 'idle') timer.cancel();
    endTimedString();
    renderTimerIdle();
  }
  const onEarlierTargets = state.shots.slice(0, state.pageStart).filter((s) => s.string === string).length;
  state.shots = state.shots.filter((s) => s.string !== string);
  state.pageStart -= onEarlierTargets;
  persistSession();
  renderShoot();
  $('tabRounds').focus(); // the button that had focus is gone
}

// New round: a fresh target; the day's shots stay on the card.
function clearPage() {
  state.pageStart = state.shots.length;
  persistSession();
  if (!state.stringTimed) state.stringStart = null; // the next untimed shot starts a new string at 0.00
  if (timer.state === 'idle') renderTimerIdle();
  renderShoot();
}

// Sessions save themselves: after every change the whole session is written to History.
// A session with no shots left is removed again.
function persistSession() {
  if (!state.shots.length) {
    if (state.sessionId) store.deleteSession(state.sessionId);
    store.clearCurrent();
    state.sessionId = null;
    state.sessionDate = null;
    state.saveFailed = false;
    return;
  }
  state.sessionId ??= Date.now().toString(36);
  state.sessionDate ??= new Date().toISOString();
  const saved = store.saveSession({ id: state.sessionId, date: state.sessionDate, style: settings.targetStyle, shots: state.shots });
  store.saveCurrent({ id: state.sessionId, pageStart: state.pageStart });
  state.saveFailed = !saved;
}

// After a reload: carry on with the open session if it was started today on the current target.
function resumeSession() {
  const current = store.loadCurrent();
  const session = current && store.loadSessions().find((s) => s.id === current.id);
  if (!store.shouldResume(session, settings.targetStyle) || !session.shots.length) {
    store.clearCurrent();
    return;
  }
  state.shots = session.shots;
  state.sessionId = session.id;
  state.sessionDate = session.date;
  state.pageStart = Math.min(Math.max(0, Math.round(current.pageStart)), session.shots.length);
  state.string = Math.max(...session.shots.map((s) => s.string));
}

// The finished session stays in History.
// Clear score card (and a change of target): the card starts again from nothing. What was on it stays in History.
function newSession() {
  state.shots = [];
  state.pageStart = 0;
  state.string = 0;
  state.stringStart = null;
  state.stringTimed = false;
  clearCalledTarget();
  state.sessionId = null;
  state.sessionDate = null;
  state.saveFailed = false;
  store.clearCurrent();
  timer.cancel(); // after the reset, so the timer display goes back to "Ready"
  renderShoot();
}

// A session has one target style (design and size), so changing either starts a new session.
// The two sizes have different anchor squares, so changing size also drops the calibration.
function changeTargetStyle(id) {
  const previous = getStyle(settings.targetStyle);
  const style = getStyle(id);
  if (style.id !== previous.id) newSession();
  settings.targetStyle = style.id;
  store.saveSettings(settings);
  if (style.sheets !== previous.sheets) {
    state.tapping = null;
    hideBanner();
    store.clearCalibration();
    setCalibration(null, state.calibration ? 'The target size changed, so the old calibration no longer fits.' : '');
  }
  applyTargetStyle();
}

function applyTargetStyle() {
  const style = getStyle(settings.targetStyle);
  $('targetStyle').value = style.base;
  $('targetSize').value = style.sheets;
  $('printLink').href = `target.html?style=${settings.targetStyle}`;
  $('callTargetRow').hidden = !canCallTarget();
  renderSetup();
  renderShoot();
  updateStageMode();
}

// ---------- Modes and timer ----------

// Free shoot records every shot with no time and has no Start. Timed records only during a round.
// Changing mode ends whatever round is open; the shots already on the target stay.
function setMode(mode) {
  if (timer.state !== 'idle') {
    timer.cancel();
    endTimedString();
  }
  state.stringStart = null; // the next free shot starts a new round
  settings.mode = mode === 'free' ? 'free' : 'timed';
  store.saveSettings(settings);
  applyMode();
  renderShoot();
}

function applyMode() {
  document.body.dataset.mode = settings.mode;
  $('modeFree').classList.toggle('active', settings.mode === 'free');
  $('modeTimed').classList.toggle('active', settings.mode === 'timed');
  $('modeFree').setAttribute('aria-pressed', settings.mode === 'free');
  $('modeTimed').setAttribute('aria-pressed', settings.mode === 'timed');
}

function toggleTimer() {
  if (timer.state === 'idle') {
    clearPage();
    state.string += 1;
    state.stringStart = null;
    state.stringTimed = true;
    clearCalledTarget();
    if (settings.callTarget && canCallTarget()) {
      state.calledTarget = Math.floor(Math.random() * getStyle(settings.targetStyle).targets.length);
      primeSpeech();
    }
    timer.start();
  } else {
    timer.cancel();
    endTimedString();
  }
  renderShoot(); // the score boxes follow the string: one per shot of the count while it is timed
}

function finishString() {
  endTimedString();
  timer.finish();
}

function endTimedString() {
  state.stringTimed = false;
  state.stringStart = null;
  state.calledTarget = null; // the "Target N" display stays up until the next Start
}

// Only the Multi style (either size) has numbered targets to call.
const canCallTarget = () => getStyle(settings.targetStyle).base === 'multi';

function clearCalledTarget() {
  state.calledTarget = null;
  $('calledTarget').hidden = true;
}

// Besley's figures are not all one width, so each digit of the time gets a fixed cell and the number does not shake as it runs.
const fixedDigits = (text) => text.replace(/\d/g, '<span>$&</span>');

let timerLoop = false;
function startTimerLoop() {
  if (timerLoop) return;
  timerLoop = true;
  const el = $('timerStatus');
  const tick = () => {
    if (timer.state === 'idle') {
      timerLoop = false;
      return;
    }
    if (timer.state === 'waiting') {
      el.textContent = 'Stand by…';
      el.className = 'timer-status waiting';
    } else {
      el.innerHTML = fixedDigits(timer.elapsed().toFixed(2));
      el.className = 'timer-status';
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function renderTimerIdle() {
  const el = $('timerStatus');
  const last = pageShots().filter((s) => s.string === state.string && s.timed && s.t !== null).pop();
  el.innerHTML = last ? fixedDigits(last.t.toFixed(2)) : 'Ready';
  el.className = last ? 'timer-status' : 'timer-status idle';
}

// ---------- Rendering ----------

// The Rounds tab covers the whole session: Start gives a fresh target, and the earlier rounds would be lost from it otherwise.
// The target drawing, the score boxes and the Shots tab show the current page.
function renderShoot() {
  const shots = pageShots();
  $('stats').innerHTML = factsHtml(state.shots, settings.targetStyle);
  $('targetStats').innerHTML = targetsHtml(shots, settings.targetStyle);
  renderStringGrid($('stringGrid'), state.shots, state.string, true);
  renderShotTable($('shotTable'), shots, state.shots);
  renderHud(shots);
  drawOverlay();
  if (!diagram.hidden) drawTargetDiagram(diagram, shots, settings.targetStyle);
}

// Over the scene: the current string as score boxes, and the last shot's time under the timer.
function renderHud(shots) {
  const string = shots.filter((s) => s.string === state.string);
  const timed = state.stringTimed || string.some((s) => s.timed);
  const { marks, earlier, total } = stringBoxes(string, { timed, shotCount: settings.shotCount });
  const lastAt = string.length - earlier - 1;
  const cells = marks.map((v, i) => `<span class="box${i === lastAt ? ' now' : ''}">${v ?? ''}</span>`);
  if (earlier) cells.unshift(`<span class="box more">+${earlier}</span>`);
  cells.push(`<span class="box sum">${string.length ? total : ''}</span>`);
  const el = $('boxes');
  el.style.setProperty('--n', cells.length - 1);
  el.innerHTML = `<span class="boxes-row">${cells.join('')}</span>${state.saveFailed ? '<span class="unsaved">Not saved</span>' : ''}`;
  const count = `${string.length} shot${string.length === 1 ? '' : 's'}, total ${total}`;
  el.setAttribute('aria-label', `${state.saveFailed ? 'Not saved. ' : ''}Score card. This round: ${count}`);

  $('newRound').disabled = !shots.length;
  $('clearCard').disabled = !state.shots.length;

  const sessionCount = state.shots.length;
  let saved = 'Shots save themselves to History.';
  if (state.saveFailed) saved = 'Not saved: browser storage is full or blocked. Export from History to make room, then fire a shot to try again.';
  else if (sessionCount) saved = `Saved to History: ${sessionCount} shot${sessionCount === 1 ? '' : 's'} today${sessionCount > shots.length ? `, ${shots.length} on this target` : ''}.`;
  $('saveState').textContent = saved;
  $('saveState').classList.toggle('failed', state.saveFailed);
}

// The card's grid: a row per string (the card calls it a round), a numbered column per shot, then its total and last time.
// live: the string being shot (Shoot only); its row has the latest box lit and the total boxed.
// deletable: each round gets a delete button (Shoot only).
function renderStringGrid(table, shots, live = null, deletable = false) {
  const { columns, rows } = cardRows(shots);
  const numbers = Array.from({ length: columns }, (_, i) => `<th>${i + 1}</th>`).join('');
  let html = `<thead><tr><th>Round</th>${numbers}<th>Total</th><th>Time</th></tr></thead><tbody>`;
  const blank = { scores: [], marks: [], total: '', time: null, called: null };
  (rows.length ? rows : [blank]).forEach((row, r) => {
    const current = live !== null && row.string === live;
    const cells = Array.from({ length: columns }, (_, i) => {
      const now = current && i === row.scores.length - 1;
      return `<td${now ? ' class="now"' : ''}>${row.marks[i] ?? ''}</td>`;
    }).join('');
    const called = row.called === null ? '' : `<small>Target ${row.called + 1}</small>`;
    const time = row.time === null ? (row.scores.length ? '–' : '') : row.time.toFixed(2); // a free round has no time
    const remove = deletable && row.scores.length ? `<button class="round-delete" data-round="${row.string}" aria-label="Delete round ${r + 1}" title="Delete round ${r + 1}"><svg class="icon"><use href="#icon-close"/></svg></button>` : '';
    const head = remove ? `<span class="round-head"><span>${r + 1}${called}</span>${remove}</span>` : `${r + 1}${called}`;
    html += `<tr${current ? ' class="current"' : ''}><th scope="row">${head}</th>${cells}<td class="total">${row.total}</td><td class="time">${time}</td></tr>`;
  });
  table.innerHTML = html + '</tbody>';
  const scroller = table.parentElement;
  scroller.scrollLeft = live === null ? 0 : scroller.scrollWidth; // keep the latest shot and the total in view
  if (live !== null) scroller.scrollTop = scroller.scrollHeight;
}

const groupText = (s) => (s.count > 1 ? `${s.group.toFixed(0)} mm (${(s.group / 25.4).toFixed(2)}″)` : '–');

// Round target: one group. Multi-target styles: sheet-wide totals plus one row per target that has shots.
// The Shoot card shows the two parts on different tabs; History's card shows them together.
function renderStats(el, shots, styleId) {
  el.innerHTML = factsHtml(shots, styleId) + targetsHtml(shots, styleId);
}

function factsHtml(shots, styleId) {
  const style = getStyle(styleId);
  const s = computeStats(shots, style.targets[0].center);
  const cells = [
    ['Shots', s ? s.count : 0],
    ['Score', s ? `${s.total}/${s.count * 10}` : '–'],
    ['Average', s ? s.average.toFixed(1) : '–'],
  ];
  const single = style.targets.length === 1;
  let html = cells.map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`).join('');
  if (single) {
    const group = s && s.count > 1 ? `${s.group.toFixed(0)} mm <i>${(s.group / 25.4).toFixed(2)}″</i>` : '–';
    html += `<div class="stat wide"><span>Group</span><b>${group}</b>${s ? `<small>${centerText(s.mpi)}</small>` : ''}</div>`;
  }
  return html;
}

function targetsHtml(shots, styleId) {
  const style = getStyle(styleId);
  if (style.targets.length === 1 || !shots.length) return '';
  const rows = statsByTarget(shots, style.id)
      .map(({ name, stats: t }) => `<tr><td>${name}</td><td>${t.count}</td><td>${t.total}/${t.count * 10}</td><td>${groupText(t)}</td><td>${offsetText(t.mpi).replace(', ', ',<br>')}</td></tr>`)
      .join('');
  return `<div class="table-wrap per-target"><table class="shots"><thead><tr><th>Target</th><th>Shots</th><th>Score</th><th>Group</th><th>Center</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

// Where the group's centre lies from the aiming point, as a phrase for the card.
const centerText = (mpi) => (offsetText(mpi) === 'centered' ? 'Centered' : `Center ${offsetText(mpi)}`);

function offsetText({ x, y }) {
  const h = Math.abs(x) < 1 ? '' : `${Math.abs(x).toFixed(0)} mm ${x > 0 ? 'right' : 'left'}`;
  const v = Math.abs(y) < 1 ? '' : `${Math.abs(y).toFixed(0)} mm ${y > 0 ? 'low' : 'high'}`;
  return [h, v].filter(Boolean).join(', ') || 'centered';
}

// sessionShots: the whole session when `shots` is one page of it, so rounds keep the numbers they have on the card's grid.
function renderShotTable(table, shots, sessionShots = shots) {
  const strings = [...new Set(shots.map((s) => s.string))];
  const rounds = [...new Set(sessionShots.map((s) => s.string))];
  let html = '<thead><tr><th>Shot</th><th>Score</th><th>Time</th><th>Split</th></tr></thead><tbody>';
  const calledBy = new Map(shots.filter((s) => s.called != null).map((s) => [s.string, s.called]));
  let current = null;
  shots.forEach((s, i) => {
    if ((strings.length > 1 || calledBy.has(s.string)) && s.string !== current) {
      current = s.string;
      const called = calledBy.get(s.string);
      const label = [s.timed && 'timed', called != null && `target ${called + 1}`].filter(Boolean).join(', ');
      html += `<tr class="string-row"><td colspan="4">Round ${rounds.indexOf(s.string) + 1}${label ? ` (${label})` : ''}</td></tr>`;
    }
    const time = s.t === null ? (s.timed ? 'early' : '–') : s.t.toFixed(2);
    const split = s.split === null ? '–' : s.split.toFixed(2);
    html += `<tr${i === shots.length - 1 ? ' class="latest"' : ''}><td>${i + 1}</td><td>${shotMark(s)}</td><td>${time}</td><td>${split}</td></tr>`;
  });
  if (!shots.length) html += '<tr><td colspan="4" class="empty">No shots yet</td></tr>';
  table.innerHTML = html + '</tbody>';
  scrollToLastShot(table);
}

function scrollToLastShot(table) {
  table.parentElement.scrollTop = table.parentElement.scrollHeight;
}

function drawOverlay() {
  const ctx = overlay.getContext('2d');
  const w = overlay.width;
  const h = overlay.height;
  ctx.clearRect(0, 0, w, h);
  if (!w) return;
  const lw = Math.max(1, w / 640);
  ctx.lineWidth = 2 * lw;
  ctx.font = `600 ${14 * lw}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const calColor = cssVar('--cal', '#4fc3f7');
  if (state.tapping) {
    state.tapping.forEach(([x, y], i) => {
      ctx.strokeStyle = calColor;
      ctx.beginPath();
      ctx.arc(x, y, 10 * lw, 0, Math.PI * 2);
      ctx.moveTo(x - 16 * lw, y);
      ctx.lineTo(x + 16 * lw, y);
      ctx.moveTo(x, y - 16 * lw);
      ctx.lineTo(x, y + 16 * lw);
      ctx.stroke();
      ctx.fillStyle = calColor;
      ctx.fillText(i + 1, x + 22 * lw, y - 22 * lw);
    });
    return;
  }

  const cal = state.calibration;
  if (!cal) return;
  const P = (x, y) => applyHomography(cal.toVideo, x, y);

  ctx.strokeStyle = calColor;
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  cal.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.stroke();

  // 4-sheet target: where the two seams should be, to compare with the paper edges in the video.
  const style = getStyle(settings.targetStyle);
  if (style.sheets === 4) {
    const [ax, ay] = style.anchors[2];
    ctx.setLineDash([6 * lw, 6 * lw]);
    ctx.beginPath();
    ctx.moveTo(...P(0, -ay));
    ctx.lineTo(...P(0, ay));
    ctx.moveTo(...P(-ax, 0));
    ctx.lineTo(...P(ax, 0));
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Scoring outlines of the current style (rings and, for the body, the silhouette), mapped onto the video.
  ctx.strokeStyle = cssVar('--ring', '#50ff78');
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1.5 * lw;
  const shapes = style.zones.filter((z) => z.shape !== 'polygon');
  if (style.silhouette) shapes.push(style.silhouette);
  for (const shape of shapes) {
    ctx.beginPath();
    outline(shape, 72).forEach(([mx, my], i) => {
      const [x, y] = P(mx, my);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.closePath();
    ctx.stroke();
  }

  ctx.globalAlpha = 1;
  const shotColor = cssVar('--shot', '#1f6b4a');
  const lastColor = cssVar('--shot-last', '#c0271f');
  const shotInk = cssVar('--shot-ink', '#fff');
  const shots = pageShots();
  ctx.font = `700 ${10 * lw}px ${cssVar('--text', 'system-ui, sans-serif')}`;
  shots.forEach((s, i) => {
    const [x, y] = P(s.x, s.y);
    const last = i === shots.length - 1;
    ctx.fillStyle = last ? lastColor : shotColor;
    ctx.beginPath();
    ctx.arc(x, y, (last ? 9 : 7) * lw, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.5 * lw;
    ctx.strokeStyle = shotInk; // a light ring keeps the marker clear of whatever the camera shows
    ctx.stroke();
    ctx.fillStyle = shotInk;
    ctx.fillText(i + 1, x, y + 0.5);
  });
}

function updateMeter(peak, threshold) {
  const fill = $('meterFill');
  fill.style.width = `${Math.min(100, (peak / 255) * 100)}%`;
  fill.classList.toggle('over', peak > threshold);
  $('meterMark').style.left = `${(threshold / 255) * 100}%`;
}

// ---------- History ----------

const formatDate = (iso) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

function renderHistory() {
  const sessions = store.loadSessions().sort((a, b) => b.date.localeCompare(a.date));
  const selected = sessions.find((s) => s.id === state.selectedSession);
  $('historyList').hidden = !!selected;
  $('sessionDetail').hidden = !selected;
  if (selected) {
    $('deleteConfirm').hidden = true;
    $('detailTitle').textContent = `${formatDate(selected.date)} · ${getStyle(selected.style).name}`;
    renderStats($('detailStats'), selected.shots, selected.style);
    renderStringGrid($('detailGrid'), selected.shots);
    renderShotTable($('detailTable'), selected.shots);
    drawTargetDiagram($('historyDiagram'), selected.shots, selected.style);
    return;
  }
  renderTrend(sessions);

  const list = $('sessionList');
  list.replaceChildren();
  if (!sessions.length) {
    const li = document.createElement('li');
    li.className = 'hint';
    li.textContent = 'No sessions yet. Shots on the Shoot tab are saved here by themselves.';
    list.append(li);
  }
  for (const session of sessions) {
    const st = computeStats(session.shots);
    const button = document.createElement('button');
    const title = document.createElement('span');
    title.textContent = formatDate(session.date);
    if (session.id === state.sessionId) {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = 'Open';
      title.append(tag);
    }
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = st
      ? [
          getStyle(session.style).name,
          `${st.count} shot${st.count === 1 ? '' : 's'}`,
          `${st.total}/${st.count * 10}`,
          // a sheet-wide group only means something on a single-target style
          getStyle(session.style).targets.length === 1 && st.count > 1 ? `${st.group.toFixed(0)} mm group` : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : 'empty';
    button.append(title, meta);
    button.addEventListener('click', () => openSession(session.id));
    const li = document.createElement('li');
    li.append(button);
    list.append(li);
  }
}

function openSession(id) {
  $('historyMessage').hidden = true;
  state.selectedSession = id;
  renderHistory();
  window.scrollTo({ top: 0 });
}

// The trend is per target style: scores and groups on different targets or sizes do not compare.
let trendXs = [];
function renderTrend(sessions) {
  const used = [...new Set(sessions.filter((s) => s.shots.length).map((s) => s.style))]; // newest first
  $('trend').hidden = !used.length;
  if (!used.length) return;
  if (!used.includes(state.trendStyle)) {
    state.trendStyle = used[0];
    state.trendActive = -1;
  }
  const select = $('trendStyle');
  select.replaceChildren(...used.map((id) => new Option(getStyle(id).name, id)));
  select.value = state.trendStyle;

  const style = getStyle(state.trendStyle);
  const points = trendPoints(sessions, style.id);
  const active = points[state.trendActive] ? state.trendActive : -1;
  const shown = points[active] ?? points[points.length - 1];
  // One span per reading, so a narrow screen breaks the line between readings and not inside one.
  const readings = [
    active < 0 ? `Latest, ${formatDate(shown.date)}` : formatDate(shown.date),
    `${shown.count} shot${shown.count === 1 ? '' : 's'}`,
    `average ${shown.average.toFixed(1)}`,
    shown.group === null ? '' : `group ${shown.group.toFixed(0)} mm`,
  ].filter(Boolean);
  $('trendReadout').replaceChildren(
    ...readings.flatMap((text, i) => {
      const span = document.createElement('span');
      span.textContent = text;
      return i ? [' · ', span] : [span];
    }),
  );
  $('trendGroupCaption').textContent =
    style.targets.length === 1 ? 'Group size, mm (smaller is tighter)' : 'Group size, mm: average over the targets with 2 or more shots (smaller is tighter)';

  trendXs = drawTrend($('trendScore'), points.map((p) => p.average), { max: 10, format: (v) => v.toFixed(0), active });
  const groups = points.map((p) => p.group);
  const top = Math.max(50, Math.ceil(Math.max(0, ...groups.filter((g) => g !== null)) / 50) * 50);
  drawTrend($('trendGroup'), groups, { max: top, format: (v) => v.toFixed(0), active });
}

// The trend point nearest to the pointer, on either chart (both share the same x positions).
function trendIndexAt(e) {
  if (!trendXs.length) return -1;
  const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
  let best = 0;
  trendXs.forEach((px, i) => {
    if (Math.abs(px - x) < Math.abs(trendXs[best] - x)) best = i;
  });
  return best;
}

function showHistoryMessage(text) {
  $('historyMessage').textContent = text;
  $('historyMessage').hidden = false;
}

function exportSessions() {
  const blob = new Blob([JSON.stringify(store.loadSessions(), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `laser-target-sessions-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importSessionsFile(file) {
  try {
    const added = store.importSessions(JSON.parse(await file.text()));
    showHistoryMessage(`Imported ${added} new session${added === 1 ? '' : 's'}.`);
  } catch (err) {
    // not JSON, not a sessions export, or storage refused the write
    showHistoryMessage(`Import failed: ${err.message}`);
  }
  renderHistory();
}

// ---------- Settings ----------

function bindPositiveInt(id, key) {
  const el = $(id);
  el.value = settings[key];
  el.addEventListener('change', () => {
    const v = parseInt(el.value, 10);
    settings[key] = Number.isFinite(v) && v >= 1 ? v : store.DEFAULT_SETTINGS[key];
    el.value = settings[key];
    store.saveSettings(settings);
  });
}

function bindCheckbox(id, key, onChange) {
  const el = $(id);
  el.checked = settings[key];
  el.addEventListener('change', () => {
    settings[key] = el.checked;
    store.saveSettings(settings);
    onChange?.();
  });
}

function applyDebug() {
  $('debugCanvas').hidden = !settings.debug;
  detector.debugCanvas = settings.debug ? $('debugCanvas') : null;
}

function applySensitivity() {
  detector.setSensitivity(settings.sensitivity);
  $('sensValue').textContent = settings.sensitivity;
}

const round = (v, digits) => Math.round(v * 10 ** digits) / 10 ** digits;

// ---------- Wiring ----------

document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
document.addEventListener('pointerdown', unlockAudio, { once: true });

$('startCamera').addEventListener('click', () => startCamera());
$('cameraSelect').addEventListener('change', () => {
  if (video.srcObject) startCamera();
});
video.addEventListener('loadedmetadata', onVideoSize);
video.addEventListener('resize', onVideoSize);

$('calibrate').addEventListener('click', beginCalibration);
$('undoTap').addEventListener('click', undoTap);
$('cancelCalibration').addEventListener('click', cancelCalibration);
$('clearCalibration').addEventListener('click', () => {
  state.tapping = null;
  store.clearCalibration();
  setCalibration(null);
  hideBanner();
});
$('goShoot').addEventListener('click', () => setView('shoot'));
$('goSetup').addEventListener('click', () => setView('setup'));

overlay.addEventListener('pointerdown', (e) => {
  if (!video.videoWidth) return;
  const rect = overlay.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * overlay.width;
  const y = ((e.clientY - rect.top) / rect.height) * overlay.height;
  if (state.tapping) {
    state.tapping.push(snapToAnchor(video, x, y));
    if (state.tapping.length === 4) finishCalibration();
    else promptNextAnchor();
  } else if (settings.debug) {
    handleDetection(x, y);
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (state.tapping) {
    cancelCalibration();
  } else if (state.view === 'shoot') {
    setDrawer(false);
  }
});

const sens = $('sensitivity');
sens.value = settings.sensitivity;
sens.addEventListener('input', () => {
  settings.sensitivity = Number(sens.value);
  applySensitivity();
});
sens.addEventListener('change', () => store.saveSettings(settings));

bindCheckbox('lockExposure', 'lockExposure', () => setExposureLocked(settings.lockExposure));
bindCheckbox('shotSound', 'shotSound');
bindCheckbox('debug', 'debug', applyDebug);
bindPositiveInt('shotCount', 'shotCount');
bindCheckbox('callTarget', 'callTarget');

$('targetStyle').replaceChildren(...Object.values(STYLES).map((s) => new Option(s.name, s.id)));
const pickedStyle = () => changeTargetStyle(styleId($('targetStyle').value, $('targetSize').value));
$('targetStyle').addEventListener('change', pickedStyle);
$('targetSize').addEventListener('change', pickedStyle);

$('timerButton').addEventListener('click', toggleTimer);
$('stringGrid').addEventListener('click', (e) => {
  const button = e.target.closest('.round-delete');
  if (button) deleteRound(Number(button.dataset.round));
});
$('modeFree').addEventListener('click', () => setMode('free'));
$('modeTimed').addEventListener('click', () => setMode('timed'));
$('newRound').addEventListener('click', clearPage);
$('clearCard').addEventListener('click', newSession);
$('viewCamera').addEventListener('click', () => {
  state.stageMode = 'camera';
  updateStageMode();
});
$('viewTarget').addEventListener('click', () => {
  state.stageMode = 'target';
  updateStageMode();
});

$('boxes').addEventListener('click', toggleDrawer);
$('cardToggle').addEventListener('click', toggleDrawer);
$('drawerClose').addEventListener('click', () => setDrawer(false));
for (const tab of CARD_TABS) $(`tab${tab}`).addEventListener('click', () => setCardTab(tab));
document.querySelector('.card-tabs').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const at = CARD_TABS.findIndex((tab) => $(`tab${tab}`).getAttribute('aria-selected') === 'true');
  const next = CARD_TABS[(at + (e.key === 'ArrowRight' ? 1 : -1) + CARD_TABS.length) % CARD_TABS.length];
  setCardTab(next);
  $(`tab${next}`).focus();
});

// On a desktop the timer and the score boxes sit in the bar under the scene, before the controls;
// on a phone they lie over the scene. The stylesheet does the rest at each size.
const barLayout = matchMedia('(min-width: 960px) and (min-height: 501px)');
const topLayout = matchMedia('(min-width: 1360px) and (min-height: 501px)');
// Where the timer, the score boxes and the controls live:
// a wide desktop window: all in the green band beside the tabs, so the scene is nothing but picture;
// a narrower desktop window: all in one bar under the scene; a phone: plates over the scene, controls under it.
function placeHud() {
  const controls = $('hudControls');
  const switches = $('hudSwitches');
  if (topLayout.matches) {
    $('topHud').append($('hudTop'), controls);
    $('topSwitches').append(switches); // the switches sit at the far end of the band
    return;
  }
  $('hudBar').append(controls);
  controls.prepend(switches);
  if (barLayout.matches) $('hudBar').prepend($('hudTop'));
  else $('scene').append($('hudTop'));
}
topLayout.addEventListener('change', placeHud);
barLayout.addEventListener('change', placeHud);
placeHud();

$('exportSessions').addEventListener('click', exportSessions);
$('importSessions').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (file) importSessionsFile(file);
  e.target.value = '';
});
document.querySelector('.menu-items').addEventListener('click', () => {
  document.querySelector('.menu').open = false;
});
$('historyBack').addEventListener('click', () => {
  state.selectedSession = null;
  renderHistory();
});
$('deleteSession').addEventListener('click', () => {
  $('deleteConfirm').hidden = false;
});
$('deleteNo').addEventListener('click', () => {
  $('deleteConfirm').hidden = true;
});
$('deleteYes').addEventListener('click', () => {
  const id = state.selectedSession;
  state.selectedSession = null;
  if (!store.deleteSession(id)) {
    renderHistory(); // back on the list, where the session still is
    showHistoryMessage('Delete failed: browser storage is full or blocked.');
    return;
  }
  if (id === state.sessionId) newSession(); // the open session: forget it on the Shoot tab too
  $('historyMessage').hidden = true;
  renderHistory();
});
$('trendStyle').addEventListener('change', (e) => {
  state.trendStyle = e.target.value;
  state.trendActive = -1;
  renderHistory();
});
// A click opens the point that was already marked when the press began. With a mouse that is the point
// under the pointer; on a touch screen the first tap marks a point and reads it, and a second tap opens it.
let trendPressed = -1;
for (const id of ['trendScore', 'trendGroup']) {
  const canvas = $(id);
  canvas.addEventListener('pointerdown', (e) => {
    const i = trendIndexAt(e);
    trendPressed = i === state.trendActive ? i : -1;
    if (i === state.trendActive) return;
    state.trendActive = i;
    renderHistory();
  });
  canvas.addEventListener('pointermove', (e) => {
    const i = trendIndexAt(e);
    if (i === state.trendActive) return;
    state.trendActive = i;
    renderHistory();
  });
  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return; // after a tap the reading stays up
    state.trendActive = -1;
    renderHistory();
  });
  canvas.addEventListener('click', (e) => {
    const i = trendIndexAt(e);
    const point = i === trendPressed ? trendPoints(store.loadSessions(), state.trendStyle)[i] : null;
    trendPressed = -1;
    if (point) openSession(point.id);
  });
}

// The stage changes size with the window, the tab and the drawer.
new ResizeObserver(() => {
  if (!diagram.hidden) drawTargetDiagram(diagram, pageShots(), settings.targetStyle);
}).observe($('stage'));
window.addEventListener('resize', () => {
  if (state.view === 'history') renderHistory();
});
window.addEventListener('beforeunload', (e) => {
  if (state.saveFailed && state.shots.length) e.preventDefault(); // these shots exist only in this page
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && video.srcObject) requestWakeLock();
});
navigator.mediaDevices?.addEventListener?.('devicechange', refreshCameraList);

setDrawer(false);
applyMode();
applySensitivity();
applyDebug();
applyTargetStyle();
setCalibration(null);
resumeSession();
renderShoot();
setView('setup');
autoStartCamera();
