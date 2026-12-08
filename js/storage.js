// Everything is kept in this browser's localStorage. Use Export in History to back it up.

import { getStyle, DEFAULT_STYLE } from './targetSpec.js';
import { scoreShot } from './scoring.js';

const KEYS = {
  settings: 'laserTarget.settings',
  calibration: 'laserTarget.calibration',
  sessions: 'laserTarget.sessions',
};

export const DEFAULT_SETTINGS = {
  cameraId: '',
  lockExposure: false,
  sensitivity: 60,
  shotSound: true,
  debug: false,
  shotCount: 5, // timed string stops after this many shots
  callTarget: false, // Multi style: the timer calls out a random target number to hit
  targetStyle: DEFAULT_STYLE,
};

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadSettings() {
  const settings = { ...DEFAULT_SETTINGS, ...read(KEYS.settings, {}) };
  settings.targetStyle = getStyle(settings.targetStyle).id; // unknown ids fall back to round
  return settings;
}

export function saveSettings(settings) {
  write(KEYS.settings, settings);
}

export function loadCalibration() {
  return read(KEYS.calibration, null);
}

export function saveCalibration({ points, width, height, sheets }) {
  write(KEYS.calibration, { points, width, height, sheets });
}

export function clearCalibration() {
  try {
    localStorage.removeItem(KEYS.calibration);
  } catch {
    // storage unavailable; nothing to clear
  }
}

export function loadSessions() {
  const sessions = read(KEYS.sessions, []);
  return Array.isArray(sessions) ? sessions.map(normalizeSession).filter(Boolean) : [];
}

export function saveSession(session) {
  const all = loadSessions().filter((s) => s.id !== session.id);
  all.push(normalizeSession(session));
  return write(KEYS.sessions, all);
}

export function deleteSession(id) {
  write(KEYS.sessions, loadSessions().filter((s) => s.id !== id));
}

// Merges sessions from an exported file. Returns how many were new.
export function importSessions(data) {
  if (!Array.isArray(data)) throw new Error('That file is not a sessions export.');
  const all = loadSessions();
  const ids = new Set(all.map((s) => s.id));
  let added = 0;
  for (const raw of data) {
    const session = normalizeSession(raw);
    if (session && !ids.has(session.id)) {
      all.push(session);
      ids.add(session.id);
      added++;
    }
  }
  write(KEYS.sessions, all);
  return added;
}

const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const numOrNull = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

export function normalizeSession(raw) {
  if (!raw || !Array.isArray(raw.shots)) return null;
  const date = new Date(raw.date);
  const style = getStyle(raw.style); // sessions from before target styles are round
  return {
    id: String(raw.id ?? Date.now().toString(36)).slice(0, 40),
    date: Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString(),
    style: style.id,
    shots: raw.shots.map((s) => {
      const x = num(s.x);
      const y = num(s.y);
      const isTarget = (v) => Number.isInteger(v) && v >= 0 && v < style.targets.length;
      const target = isTarget(s.target) ? s.target : scoreShot(x, y, style.id).target;
      return {
        x,
        y,
        score: num(s.score),
        target,
        string: num(s.string, 1),
        t: numOrNull(s.t),
        split: numOrNull(s.split),
        timed: !!s.timed,
        called: isTarget(s.called) ? s.called : null, // the target the timer called out (other targets score 0)
      };
    }),
  };
}
