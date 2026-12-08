// Shot timer: random 3–5 s delay, start beep, stop beep. Audio needs a user tap first on iOS.

const DELAY_MIN = 3;
const DELAY_MAX = 5;

let audioCtx = null;

export function unlockAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  audioCtx ??= new Ctx();
  if (audioCtx.state === 'suspended') audioCtx.resume();
}

function tone(freq, duration, { type = 'square', gain = 0.25, at = 0 } = {}) {
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime + at;
  const osc = audioCtx.createOscillator();
  const amp = audioCtx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  amp.gain.setValueAtTime(gain, t0);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(amp).connect(audioCtx.destination);
  osc.start(t0);
  osc.stop(t0 + duration);
}

export const playStartBeep = () => tone(2200, 0.35);
export const playStopBeep = () => {
  tone(1400, 0.15);
  tone(1400, 0.15, { at: 0.2 });
};
export const playClick = () => tone(900, 0.05, { type: 'triangle', gain: 0.3 });

// Spoken callouts. iOS only lets speech start from a tap, so primeSpeech() runs on the Start tap.
export function primeSpeech() {
  if (!window.speechSynthesis) return;
  speechSynthesis.cancel();
  // iOS can ignore an empty utterance, so speak a real word at volume 0.
  const u = new SpeechSynthesisUtterance('ready');
  u.volume = 0;
  speechSynthesis.speak(u);
}

export function speak(text) {
  if (!window.speechSynthesis) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.1;
  speechSynthesis.speak(u);
}

export class ShotTimer {
  constructor({ onBeep, onChange } = {}) {
    this.onBeep = onBeep;
    this.onChange = onChange;
    this.state = 'idle'; // idle | waiting | running
    this.beepAt = null;
    this.timeout = null;
  }

  start() {
    this.cancel();
    const delay = DELAY_MIN + Math.random() * (DELAY_MAX - DELAY_MIN);
    this.setState('waiting');
    this.timeout = setTimeout(() => {
      playStartBeep();
      this.beepAt = performance.now();
      this.setState('running');
      this.onBeep?.(this.beepAt);
    }, delay * 1000);
  }

  // The string is complete: stop beep, back to idle.
  finish() {
    if (this.state !== 'running') return;
    playStopBeep();
    this.setState('idle');
  }

  cancel() {
    clearTimeout(this.timeout);
    this.timeout = null;
    this.setState('idle');
  }

  elapsed() {
    return this.state === 'running' ? (performance.now() - this.beepAt) / 1000 : null;
  }

  setState(state) {
    this.state = state;
    this.onChange?.(state);
  }
}
