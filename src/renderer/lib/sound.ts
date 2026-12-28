// Sons de interface: packs sintetizados (WebAudio, sem arquivos) ou pack do usuário (arquivos validados no
// processo principal e servidos por gameimg://sound/<pack>/<som>). Som ausente no pack usa o Padrão.
import { builtinPacks, type PackSound } from '../../shared/settings';
import { getSettings, onSettings } from './settings';
import { pulse } from './haptics';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function audio() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.connect(ctx.destination);
    applyVolume();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function applyVolume() {
  if (master) master.gain.value = 0.32 * (getSettings().volume / 100);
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
  let ended = false;
  osc.onended = () => {
    ended = true;
    osc.disconnect();
    g.disconnect();
  };
  return () => {
    if (!ended) osc.stop();
  };
}

// Toque original e curto, com o mesmo controle de volume dos efeitos da interface.
export function consolePlim() {
  return blip(1047, 0.18, 'sine', 0.45, 0, 1319);
}

// O elemento decodifica em fluxo e o Web Audio aplica o ganho comum do launcher.
export function connectConsoleMedia(media: HTMLAudioElement) {
  const source = audio().createMediaElementSource(media);
  source.connect(master!);
  return () => source.disconnect();
}

type Synth = Record<PackSound | 'error', () => void>;

const packs: Record<keyof typeof builtinPacks, Synth> = {
  default: {
    // Grave e curto: acaba antes da próxima repetição do direcional segurado (55 ms na mais rápida).
    move: () => blip(370, 0.05, 'triangle', 0.5, 0, 300),
    select: () => { blip(880, 0.06, 'sine', 0.5); blip(1320, 0.08, 'sine', 0.45, 0.045); },
    back: () => blip(700, 0.07, 'sine', 0.45, 0, 420),
    open: () => { blip(1500, 0.045, 'square', 0.12); blip(1900, 0.04, 'triangle', 0.3, 0.03); },
    launch: () => [523, 659, 784, 1047].forEach((f, i) => blip(f, 0.32, 'sine', 0.32, i * 0.06)),
    capture: () => { blip(1800, 0.03, 'triangle', 0.5); blip(900, 0.06, 'triangle', 0.5, 0.05); },
    mode: () => { blip(300, 0.25, 'sine', 0.45, 0, 900); blip(1200, 0.12, 'triangle', 0.25, 0.12); },
    error: () => blip(220, 0.12, 'square', 0.15),
  },
  // Fliperama: ondas quadradas curtas, tipo console de 8 bits.
  arcade: {
    move: () => blip(1320, 0.03, 'square', 0.12),
    select: () => { blip(988, 0.05, 'square', 0.16); blip(1319, 0.07, 'square', 0.16, 0.05); },
    back: () => { blip(659, 0.05, 'square', 0.15); blip(494, 0.07, 'square', 0.15, 0.05); },
    open: () => blip(1047, 0.06, 'square', 0.14, 0, 1568),
    launch: () => [523, 784, 1047, 1568].forEach((f, i) => blip(f, 0.12, 'square', 0.15, i * 0.07)),
    capture: () => { blip(2093, 0.03, 'square', 0.14); blip(1047, 0.05, 'square', 0.14, 0.04); },
    mode: () => [392, 523, 659].forEach((f, i) => blip(f, 0.1, 'square', 0.15, i * 0.06)),
    error: () => blip(147, 0.14, 'square', 0.16),
  },
  // Suave: senoides graves e curtas, para jogar à noite.
  soft: {
    move: () => blip(880, 0.05, 'sine', 0.22),
    select: () => blip(660, 0.11, 'sine', 0.32, 0, 740),
    back: () => blip(520, 0.11, 'sine', 0.3, 0, 400),
    open: () => blip(740, 0.09, 'sine', 0.25),
    launch: () => [392, 494, 587].forEach((f, i) => blip(f, 0.45, 'sine', 0.22, i * 0.09)),
    capture: () => blip(1175, 0.08, 'sine', 0.3),
    mode: () => blip(330, 0.3, 'sine', 0.3, 0, 660),
    error: () => blip(196, 0.15, 'sine', 0.25),
  },
};

// Pack do usuário: buffers decodificados sob demanda; null = arquivo ausente (usa o Padrão).
const userBuffers = new Map<string, AudioBuffer | null | Promise<AudioBuffer | null>>();

function userSound(pack: string, name: PackSound) {
  const key = pack + '/' + name;
  const cached = userBuffers.get(key);
  if (cached === null) return false;
  if (cached instanceof AudioBuffer) {
    const ac = audio();
    const src = ac.createBufferSource();
    src.buffer = cached;
    src.connect(master!);
    src.start();
    return true;
  }
  if (!cached) {
    const load = fetch(`gameimg://sound/${pack}/${name}`)
      .then(r => r.ok ? r.arrayBuffer() : Promise.reject(new Error('ausente')))
      .then(bytes => audio().decodeAudioData(bytes))
      .then(buffer => { userBuffers.set(key, buffer); return buffer; }, () => { userBuffers.set(key, null); return null; });
    userBuffers.set(key, load);
    void load.then(buffer => { if (buffer) userSound(pack, name); });
    return true;
  }
  return true; // carregando: toca quando terminar
}

let lastMove = 0;
function play(name: PackSound | 'error') {
  if (window.api.safeMode) return;
  const s = getSettings();
  if (!s.sound || s.volume === 0) return;
  const pack = s.soundPack;
  if (name !== 'error' && pack.startsWith('user-') && userSound(pack, name)) return;
  (packs[pack as keyof typeof packs] ?? packs.default)[name]();
}

onSettings(applyVolume);

export function forgetPack(pack: string) {
  for (const key of userBuffers.keys()) if (key.startsWith(pack + '/')) userBuffers.delete(key);
}

export const sfx = {
  move() {
    const now = performance.now();
    if (now - lastMove < 45) return; // evita "metralhadora" ao segurar
    lastMove = now;
    play('move');
  },
  accept() { play('select'); pulse('select'); },
  back() { play('back'); },
  tab() { play('open'); },
  launch() { play('launch'); pulse('launch'); },
  capture() { play('capture'); pulse('capture'); },
  mode() { play('mode'); },
  error() { play('error'); },
  get enabled() { return !window.api.safeMode && getSettings().sound; },
};
