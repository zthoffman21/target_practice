import { listCameras, openCamera, currentDeviceId, setExposureLocked } from './camera.js';
import { createCalibration, isValidQuad, snapToAnchor } from './calibration.js';
import { applyHomography } from './homography.js';
import { LaserDetector } from './detector.js';
import { ANCHOR_NAMES, STYLES, getStyle, styleId, outline } from './targetSpec.js';
import { scoreShot, computeStats, statsByTarget } from './scoring.js';
import { ShotTimer, unlockAudio, playClick, primeSpeech, speak } from './timer.js';
import { drawTargetDiagram } from './draw.js';
import * as store from './storage.js';

const $ = (id) => document.getElementById(id);
const video = $('video');
const overlay = $('overlay');
const diagram = $('diagram');

const settings = store.loadSettings();
const state = {
  view: 'setup',
  stageMode: 'camera', // camera | target (Shoot tab only)
  calibration: null,
  tapping: null, // anchor points collected while calibrating
  shots: [], // every shot in the session (what Save session stores)
  pageStart: 0, // index of the first shot on the current page; Clear and timer Start begin a new page
  string: 0,
  stringStart: null,
  stringTimed: false,
  calledTarget: null, // Multi style: index of the target the timer called for this string
  sessionId: null,
  dirty: false,
  selectedSession: null,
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
    if (timerState !== 'idle') startTimerLoop();
    else renderTimerIdle();
  },
});

// ---------- Views ----------

function setView(view) {
  state.view = view;
  document.body.dataset.view = view;
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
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

// ---------- Camera ----------

async function startCamera() {
  try {
    await openCamera(video, $('cameraSelect').value || null);
    settings.cameraId = currentDeviceId();
    store.saveSettings(settings);
    await refreshCameraList();
    if (settings.lockExposure) await setExposureLocked(true);
    $('videoWrap').classList.add('live');
    $('stageEmpty').hidden = true;
    $('startCamera').textContent = 'Restart camera';
    requestWakeLock();
  } catch (err) {
    showBanner(`Camera error: ${err.message}`);
  }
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
  restoreCalibration();
  detector.start();
  drawOverlay();
}

let wakeLock = null;
async function requestWakeLock() {
  try {
    wakeLock = await navigator.wakeLock?.request('screen');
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
  drawOverlay();
}

function promptNextAnchor() {
  const i = state.tapping.length;
  showBanner(`Tap the ${ANCHOR_NAMES[i].toUpperCase()} black square (${i + 1} of 4)`);
}

function finishCalibration() {
  const points = state.tapping;
  state.tapping = null;
  if (!isValidQuad(points)) {
    showBanner('Those taps were out of order. Tap top-left, top-right, bottom-right, bottom-left.', 5000);
    drawOverlay();
    return;
  }
  const cal = createCalibration(points, video.videoWidth, video.videoHeight, getStyle(settings.targetStyle));
  store.saveCalibration(cal);
  setCalibration(cal);
  showBanner('Calibrated. Check that the green rings line up with the printed rings.', 4000);
}

function setCalibration(cal) {
  state.calibration = cal;
  detector.setRegion(cal ? cal.points : null);
  $('calibStatus').textContent = cal
    ? 'Calibrated. If the camera or paper moves, calibrate again.'
    : 'Not calibrated. Frame the whole printed target, then tap Calibrate.';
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
  if ((saved.sheets ?? 1) !== style.sheets) return setCalibration(null);
  if (Math.abs(saved.width / saved.height - vw / vh) > 0.01) return setCalibration(null);
  const k = vw / saved.width;
  setCalibration(createCalibration(saved.points.map(([x, y]) => [x * k, y * k]), vw, vh, style));
}

// ---------- Shots ----------

function handleDetection(vx, vy) {
  if (state.tapping || state.view === 'history') return;
  addShot(vx, vy);
}

function addShot(vx, vy) {
  if (!state.calibration) {
    showBanner('Shot seen, but the target is not calibrated yet.', 2500);
    return;
  }
  const [x, y] = applyHomography(state.calibration.toTarget, vx, vy);
  const hit = scoreShot(x, y, settings.targetStyle);
  const now = performance.now();
  if (!state.stringTimed && state.stringStart === null) {
    state.string += 1;
    state.stringStart = now;
  }
  // A timed string that hasn't beeped yet: shot fired early, no time.
  const t = state.stringStart === null ? null : (now - state.stringStart) / 1000;
  // A called target (timed, after the beep): a hit on any other target is a miss.
  const called = state.stringTimed && t !== null ? state.calledTarget : null;
  const score = called !== null && hit.target !== called ? 0 : hit.score;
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
  state.dirty = true;
  if (settings.shotSound) playClick();
  showBanner(`#${pageShots().length}  ·  ${shot.score || 'Miss'}`, 1200);
  renderShoot();
  if (timer.state === 'running' && timedShotCount() >= settings.shotCount) finishString();
}

// Shots in the current timed string fired after the start beep (early shots don't count).
const timedShotCount = () => state.shots.filter((s) => s.string === state.string && s.timed && s.t !== null).length;

// Shots on the current page: what the target, table and stats show.
const pageShots = () => state.shots.slice(state.pageStart);

function undoShot() {
  if (state.shots.length <= state.pageStart) return;
  state.shots.pop();
  state.dirty = true;
  renderShoot();
}

// Fresh target on screen. The shots stay in the session and are saved with it.
function clearPage() {
  state.pageStart = state.shots.length;
  if (!state.stringTimed) state.stringStart = null; // the next untimed shot starts a new string at 0.00
  if (timer.state === 'idle') renderTimerIdle();
  renderShoot();
}

// Returns false when the user keeps their unsaved shots.
function newSession() {
  if (state.dirty && state.shots.length && !confirm(`Discard ${state.shots.length} unsaved shots?`)) return false;
  state.shots = [];
  state.pageStart = 0;
  state.string = 0;
  state.stringStart = null;
  state.stringTimed = false;
  clearCalledTarget();
  state.sessionId = null;
  state.dirty = false;
  timer.cancel(); // after the reset, so the timer display goes back to "Ready"
  renderShoot();
  return true;
}

// A session has one target style (design and size), so changing either starts a new session.
// The two sizes have different anchor squares, so changing size also drops the calibration.
function changeTargetStyle(id) {
  const previous = getStyle(settings.targetStyle);
  if (id !== previous.id && !newSession()) {
    applyTargetStyle(); // put the dropdowns back
    return;
  }
  const style = getStyle(id);
  settings.targetStyle = style.id;
  store.saveSettings(settings);
  if (style.sheets !== previous.sheets) {
    state.tapping = null;
    hideBanner();
    store.clearCalibration();
    setCalibration(null);
  }
  applyTargetStyle();
}

function applyTargetStyle() {
  const style = getStyle(settings.targetStyle);
  $('targetStyle').value = style.base;
  $('targetSize').value = style.sheets;
  $('printLink').href = `target.html?style=${settings.targetStyle}`;
  $('callTargetRow').hidden = !canCallTarget();
  renderShoot();
  updateStageMode();
}

function saveSession() {
  if (!state.shots.length) {
    showBanner('No shots to save yet.', 2000);
    return;
  }
  state.sessionId ??= Date.now().toString(36);
  const ok = store.saveSession({ id: state.sessionId, date: new Date().toISOString(), style: settings.targetStyle, shots: state.shots });
  state.dirty = !ok;
  showBanner(ok ? 'Session saved.' : 'Could not save (browser storage is full or blocked).', 2500);
}

// ---------- Timer ----------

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
      el.textContent = timer.elapsed().toFixed(2);
      el.className = 'timer-status';
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function renderTimerIdle() {
  const el = $('timerStatus');
  const last = pageShots().filter((s) => s.string === state.string && s.timed && s.t !== null).pop();
  el.textContent = last ? `${last.t.toFixed(2)}` : 'Ready';
  el.className = 'timer-status';
}

// ---------- Rendering ----------

function renderShoot() {
  const shots = pageShots();
  renderStats($('stats'), shots, settings.targetStyle);
  renderShotTable($('shotTable'), shots);
  drawOverlay();
  if (!diagram.hidden) drawTargetDiagram(diagram, shots, settings.targetStyle);
}

const groupText = (s) => (s.count > 1 ? `${s.group.toFixed(0)} mm (${(s.group / 25.4).toFixed(2)}″)` : '–');

// Round target: one group. Multi-target styles: sheet-wide totals plus one row per target that has shots.
function renderStats(el, shots, styleId) {
  const style = getStyle(styleId);
  const s = computeStats(shots, style.targets[0].center);
  const cells = [
    ['Shots', s ? s.count : 0],
    ['Score', s ? `${s.total}/${s.count * 10}` : '–'],
    ['Average', s ? s.average.toFixed(1) : '–'],
  ];
  const single = style.targets.length === 1;
  if (single) cells.push(['Group', s ? groupText(s) : '–'], ['Group center', s ? offsetText(s.mpi) : '–']);
  let html = cells.map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`).join('');
  if (!single && s) {
    const rows = statsByTarget(shots, style.id)
      .map(({ name, stats: t }) => `<tr><td>${name}</td><td>${t.count}</td><td>${t.total}/${t.count * 10}</td><td>${groupText(t)}</td><td>${offsetText(t.mpi)}</td></tr>`)
      .join('');
    html += `<div class="table-wrap per-target"><table class="shots"><thead><tr><th>Target</th><th>Shots</th><th>Score</th><th>Group</th><th>Center</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }
  el.innerHTML = html;
}

function offsetText({ x, y }) {
  const h = Math.abs(x) < 1 ? '' : `${Math.abs(x).toFixed(0)} mm ${x > 0 ? 'right' : 'left'}`;
  const v = Math.abs(y) < 1 ? '' : `${Math.abs(y).toFixed(0)} mm ${y > 0 ? 'low' : 'high'}`;
  return [h, v].filter(Boolean).join(', ') || 'centered';
}

function renderShotTable(table, shots) {
  const strings = [...new Set(shots.map((s) => s.string))];
  let html = '<thead><tr><th>#</th><th>Score</th><th>Time</th><th>Split</th></tr></thead><tbody>';
  const calledBy = new Map(shots.filter((s) => s.called != null).map((s) => [s.string, s.called]));
  let current = null;
  shots.forEach((s, i) => {
    if ((strings.length > 1 || calledBy.has(s.string)) && s.string !== current) {
      current = s.string;
      const called = calledBy.get(s.string);
      const label = [s.timed && 'timed', called != null && `target ${called + 1}`].filter(Boolean).join(', ');
      html += `<tr class="string-row"><td colspan="4">String ${strings.indexOf(s.string) + 1}${label ? ` (${label})` : ''}</td></tr>`;
    }
    const time = s.t === null ? (s.timed ? 'early' : '–') : s.t.toFixed(2);
    const split = s.split === null ? '–' : s.split.toFixed(2);
    html += `<tr><td>${i + 1}</td><td>${s.score || 'M'}</td><td>${time}</td><td>${split}</td></tr>`;
  });
  if (!shots.length) html += '<tr><td colspan="4" class="empty">No shots yet</td></tr>';
  table.innerHTML = html + '</tbody>';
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

  if (state.tapping) {
    state.tapping.forEach(([x, y], i) => {
      ctx.strokeStyle = '#4fc3f7';
      ctx.beginPath();
      ctx.arc(x, y, 10 * lw, 0, Math.PI * 2);
      ctx.moveTo(x - 16 * lw, y);
      ctx.lineTo(x + 16 * lw, y);
      ctx.moveTo(x, y - 16 * lw);
      ctx.lineTo(x, y + 16 * lw);
      ctx.stroke();
      ctx.fillStyle = '#4fc3f7';
      ctx.fillText(i + 1, x + 22 * lw, y - 22 * lw);
    });
    return;
  }

  const cal = state.calibration;
  if (!cal) return;
  const P = (x, y) => applyHomography(cal.toVideo, x, y);

  ctx.strokeStyle = 'rgba(79, 195, 247, 0.7)';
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
  ctx.strokeStyle = 'rgba(80, 255, 120, 0.55)';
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

  const shots = pageShots();
  shots.forEach((s, i) => {
    const [x, y] = P(s.x, s.y);
    const last = i === shots.length - 1;
    ctx.fillStyle = last ? '#ff3b30' : 'rgba(255, 196, 0, 0.9)';
    ctx.beginPath();
    ctx.arc(x, y, (last ? 9 : 7) * lw, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#000';
    ctx.font = `700 ${10 * lw}px system-ui, sans-serif`;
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
  const list = $('sessionList');
  const sessions = store.loadSessions().sort((a, b) => b.date.localeCompare(a.date));
  list.replaceChildren();
  if (!sessions.length) {
    const li = document.createElement('li');
    li.className = 'hint';
    li.textContent = 'No saved sessions yet. Save one from the Shoot tab.';
    list.append(li);
  }
  for (const session of sessions) {
    const st = computeStats(session.shots);
    const button = document.createElement('button');
    button.classList.toggle('active', session.id === state.selectedSession);
    const title = document.createElement('span');
    title.textContent = formatDate(session.date);
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = st
      ? [
          getStyle(session.style).name,
          `${st.count} shots`,
          `${st.total}/${st.count * 10}`,
          // a sheet-wide group only means something on a single-target style
          getStyle(session.style).targets.length === 1 && st.count > 1 ? `${st.group.toFixed(0)} mm group` : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : 'empty';
    button.append(title, meta);
    button.addEventListener('click', () => {
      state.selectedSession = session.id;
      renderHistory();
    });
    const li = document.createElement('li');
    li.append(button);
    list.append(li);
  }

  const selected = sessions.find((s) => s.id === state.selectedSession);
  $('sessionDetail').hidden = !selected;
  if (selected) {
    $('detailTitle').textContent = formatDate(selected.date);
    renderStats($('detailStats'), selected.shots, selected.style);
    renderShotTable($('detailTable'), selected.shots);
    drawTargetDiagram($('historyDiagram'), selected.shots, selected.style);
  }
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
    alert(`Imported ${added} new session${added === 1 ? '' : 's'}.`);
  } catch (err) {
    alert(`Import failed: ${err.message}`);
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

$('startCamera').addEventListener('click', startCamera);
$('cameraSelect').addEventListener('change', () => {
  if (video.srcObject) startCamera();
});
video.addEventListener('loadedmetadata', onVideoSize);
video.addEventListener('resize', onVideoSize);

$('calibrate').addEventListener('click', beginCalibration);
$('clearCalibration').addEventListener('click', () => {
  state.tapping = null;
  store.clearCalibration();
  setCalibration(null);
  hideBanner();
});

overlay.addEventListener('pointerdown', (e) => {
  if (!video.videoWidth) return;
  const rect = overlay.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * overlay.width;
  const y = ((e.clientY - rect.top) / rect.height) * overlay.height;
  if (state.tapping) {
    state.tapping.push(snapToAnchor(video, x, y));
    if (state.tapping.length === 4) finishCalibration();
    else promptNextAnchor();
    drawOverlay();
  } else if (settings.debug) {
    addShot(x, y);
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.tapping) {
    state.tapping = null;
    hideBanner();
    drawOverlay();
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
$('undoShot').addEventListener('click', undoShot);
$('clearShots').addEventListener('click', clearPage);
$('newSession').addEventListener('click', newSession);
$('saveSession').addEventListener('click', saveSession);
$('viewCamera').addEventListener('click', () => {
  state.stageMode = 'camera';
  updateStageMode();
});
$('viewTarget').addEventListener('click', () => {
  state.stageMode = 'target';
  updateStageMode();
});

$('exportSessions').addEventListener('click', exportSessions);
$('importSessions').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (file) importSessionsFile(file);
  e.target.value = '';
});
$('deleteSession').addEventListener('click', () => {
  if (!state.selectedSession || !confirm('Delete this session?')) return;
  store.deleteSession(state.selectedSession);
  state.selectedSession = null;
  renderHistory();
});

window.addEventListener('resize', () => {
  if (!diagram.hidden) drawTargetDiagram(diagram, pageShots(), settings.targetStyle);
  if (state.view === 'history') renderHistory();
});
window.addEventListener('beforeunload', (e) => {
  if (state.dirty && state.shots.length) e.preventDefault();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && video.srcObject && !wakeLock) requestWakeLock();
});
navigator.mediaDevices?.addEventListener?.('devicechange', refreshCameraList);

applySensitivity();
applyDebug();
applyTargetStyle();
setCalibration(null);
refreshCameraList();
renderShoot();
setView('setup');
