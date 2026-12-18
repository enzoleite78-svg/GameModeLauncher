// Micro-sons de interface sintetizados com WebAudio (sem arquivos).
// Curtos e discretos para dar a sensação "tátil" na navegação.

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = localStorage.getItem('ui-sound') !== 'off';

function audio() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.22;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function blip(freq: number, dur: number, type: OscillatorType, gain: number, delay = 0, slideTo?: number) {
  const ac = audio();
  const t = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(master!);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

let lastMove = 0;

export const sfx = {
  move() {
    if (!enabled) return;
    const now = performance.now();
    if (now - lastMove < 45) return; // evita "metralhadora" ao segurar
    lastMove = now;
    blip(2100, 0.035, 'triangle', 0.35);
  },
  accept() {
    if (!enabled) return;
    blip(880, 0.06, 'sine', 0.5);
    blip(1320, 0.08, 'sine', 0.45, 0.045);
  },
  back() {
    if (!enabled) return;
    blip(700, 0.07, 'sine', 0.45, 0, 420);
  },
  tab() {
    if (!enabled) return;
    blip(1500, 0.045, 'square', 0.12);
    blip(1900, 0.04, 'triangle', 0.3, 0.03);
  },
  launch() {
    if (!enabled) return;
    [523, 659, 784, 1047].forEach((f, i) => blip(f, 0.32, 'sine', 0.32, i * 0.06));
  },
  mode() {
    if (!enabled) return;
    blip(300, 0.25, 'sine', 0.45, 0, 900);
    blip(1200, 0.12, 'triangle', 0.25, 0.12);
  },
  error() {
    if (!enabled) return;
    blip(220, 0.12, 'square', 0.15);
  },
  get enabled() { return enabled; },
  setEnabled(v: boolean) {
    enabled = v;
    localStorage.setItem('ui-sound', v ? 'on' : 'off');
  },
};
