// Everything is kept in this browser's localStorage. Use Export in History to back it up.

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
  delayMin: 2,
  delayMax: 4,
  par: 0,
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
  return { ...DEFAULT_SETTINGS, ...read(KEYS.settings, {}) };
}

export function saveSettings(settings) {
  write(KEYS.settings, settings);
}

export function loadCalibration() {
  return read(KEYS.calibration, null);
}

export function saveCalibration({ points, width, height }) {
  write(KEYS.calibration, { points, width, height });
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

function normalizeSession(raw) {
  if (!raw || !Array.isArray(raw.shots)) return null;
  const date = new Date(raw.date);
  return {
    id: String(raw.id ?? Date.now().toString(36)).slice(0, 40),
    date: Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString(),
    shots: raw.shots.map((s) => ({
      x: num(s.x),
      y: num(s.y),
      score: num(s.score),
      string: num(s.string, 1),
      t: numOrNull(s.t),
      split: numOrNull(s.split),
      timed: !!s.timed,
      late: !!s.late,
    })),
  };
}
