// Shot timer: random delay, start beep, optional par beep. Audio needs a user tap first on iOS.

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
export const playParBeep = () => {
  tone(1400, 0.15);
  tone(1400, 0.15, { at: 0.2 });
};
export const playClick = () => tone(900, 0.05, { type: 'triangle', gain: 0.3 });

export class ShotTimer {
  constructor({ onBeep, onPar, onChange } = {}) {
    this.onBeep = onBeep;
    this.onPar = onPar;
    this.onChange = onChange;
    this.state = 'idle'; // idle | waiting | running
    this.beepAt = null;
    this.par = 0;
    this.timeouts = [];
  }

  start({ delayMin, delayMax, par }) {
    this.cancel();
    const lo = Math.max(0, Math.min(delayMin, delayMax));
    const hi = Math.max(lo, delayMin, delayMax);
    const delay = lo + Math.random() * (hi - lo);
    this.par = par > 0 ? par : 0;
    this.setState('waiting');
    this.timeouts.push(
      setTimeout(() => {
        playStartBeep();
        this.beepAt = performance.now();
        this.setState('running');
        this.onBeep?.(this.beepAt);
        if (this.par) {
          this.timeouts.push(
            setTimeout(() => {
              playParBeep();
              this.onPar?.();
            }, this.par * 1000),
          );
        }
      }, delay * 1000),
    );
  }

  cancel() {
    this.timeouts.forEach(clearTimeout);
    this.timeouts = [];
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
