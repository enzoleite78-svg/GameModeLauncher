// Entrada híbrida: controle (Gamepad API), teclado e mouse.
// Tudo vira "ações" para a UI. O dispositivo ativo troca em silêncio:
// mexer o mouse mostra o cursor; apertar o controle/teclado esconde.

export type Action =
  | 'up' | 'down' | 'left' | 'right'
  | 'accept' | 'back' | 'x' | 'y'
  | 'lb' | 'rb' | 'start' | 'select';

export type Device = 'xbox' | 'playstation' | 'nintendo' | 'keyboard' | 'mouse';

type Handler = (a: Action) => boolean | void;

const handlers: Handler[] = [];
const deviceListeners = new Set<(d: Device) => void>();
let device: Device = 'keyboard';
let padFamily: Exclude<Device, 'keyboard' | 'mouse'> = 'xbox';

/** Registra um tratador. O mais recente tem prioridade; retornar true consome. */
export function onAction(h: Handler) {
  handlers.unshift(h);
  return () => {
    const i = handlers.indexOf(h);
    if (i >= 0) handlers.splice(i, 1);
  };
}

let wake: (() => boolean) | null = null;
const activity = new Set<() => void>();

/** Tela escurecida/descanso: a primeira entrada só acorda, sem executar a ação. */
export function setWake(fn: (() => boolean) | null) {
  wake = fn;
}

export function onActivity(cb: () => void) {
  activity.add(cb);
  return () => { activity.delete(cb); };
}

function touched() {
  activity.forEach(cb => cb());
  return wake?.() === true;
}

function emit(a: Action) {
  if (touched()) return;
  for (const h of [...handlers]) if (h(a) === true) return;
}

export function getDevice() {
  return device;
}

/** Família de glyphs a mostrar: controle conectado ou teclado. */
export function glyphFamily(): Device {
  return device === 'mouse' ? (navigator.getGamepads().some(Boolean) ? padFamily : 'keyboard') : device;
}

export function onDeviceChange(cb: (d: Device) => void) {
  deviceListeners.add(cb);
  return () => {
    deviceListeners.delete(cb);
  };
}

function setDevice(d: Device) {
  if (d === device) return;
  device = d;
  document.documentElement.dataset.input = d === 'mouse' ? 'mouse' : 'pad';
  deviceListeners.forEach((cb) => cb(d));
}

function familyOf(id: string): typeof padFamily {
  if (/054c|playstation|dualsense|dualshock|wireless controller/i.test(id)) return 'playstation';
  if (/057e|nintendo|pro controller|joy-con/i.test(id)) return 'nintendo';
  return 'xbox';
}

// ---------------- Teclado ----------------
const KEYMAP: Record<string, Action> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Enter: 'accept', ' ': 'accept', Escape: 'back', Backspace: 'back',
  q: 'lb', e: 'rb', f: 'y', x: 'x', m: 'select', Tab: 'start',
};

window.addEventListener('keydown', (ev) => {
  if (!document.hasFocus()) return;
  if ((ev.target as HTMLElement)?.tagName === 'TEXTAREA' && ev.key !== 'Escape') {
    if (ev.key === 'Tab') {
      ev.preventDefault();
      emit(ev.shiftKey ? 'up' : 'down');
    }
    return;
  }
  const typing = (ev.target as HTMLElement)?.tagName === 'INPUT';
  let key = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
  if (typing) {
    if (!['Escape', 'ArrowUp', 'ArrowDown', 'Enter'].includes(key)) return;
    // Campos focáveis são a origem da navegação espacial.
    if (!(ev.target as HTMLElement).hasAttribute('data-nav')) (ev.target as HTMLElement).blur();
    if (key === 'Enter') key = 'ArrowDown';
  }
  if (ev.key === 'F11') return; // reservado para captura de tela (futuro)
  const action = KEYMAP[key];
  if (!action) return;
  ev.preventDefault();
  setDevice('keyboard');
  emit(action);
});

// ---------------- Mouse ----------------
let lastMouse = { x: -1, y: -1 };
window.addEventListener('mousemove', (ev) => {
  if (!document.hasFocus()) return;
  // Ignora "movimentos" falsos gerados por rolagem/layout
  if (Math.abs(ev.screenX - lastMouse.x) + Math.abs(ev.screenY - lastMouse.y) < 3) return;
  lastMouse = { x: ev.screenX, y: ev.screenY };
  touched();
  setDevice('mouse');
});
window.addEventListener('mousedown', (ev) => {
  if (!document.hasFocus()) return;
  if (ev.button === 3) emit('back'); // botão "voltar" do mouse
});
window.addEventListener('contextmenu', (ev) => ev.preventDefault());

// ---------------- Controle ----------------
// Mapeamento "standard": 0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 8 View, 9 Menu, 12-15 D-pad
const BUTTONS: [number, Action][] = [
  [0, 'accept'], [1, 'back'], [2, 'x'], [3, 'y'],
  [4, 'lb'], [5, 'rb'], [8, 'select'], [9, 'start'],
];
const DIRS: Action[] = ['up', 'down', 'left', 'right'];
let REPEAT_DELAY = 360;
let REPEAT_RATE = 85;

/** Velocidade de repetição do direcional (Acessibilidade). */
export function setRepeat(speed: 'slow' | 'normal' | 'fast') {
  [REPEAT_DELAY, REPEAT_RATE] = speed === 'slow' ? [520, 150] : speed === 'fast' ? [260, 55] : [360, 85];
}

const prevButtons = new Map<string, boolean>();
const dirHeld = new Map<Action, number>(); // ação -> próximo disparo (ms)

function pollPads(now: number, resume: boolean) {
  const pads = navigator.getGamepads();
  const dirNow = new Set<Action>();

  for (const pad of pads) {
    if (!pad || !pad.connected || nativePad(pad)) continue;
    const b =(i: number) => !!pad.buttons[i]?.pressed;

    for (const [i, action] of BUTTONS) {
      const key = `${pad.index}:${i}`;
      const pressed = b(i);
      if (!resume && pressed && !prevButtons.get(key)) {
        padFamily = familyOf(pad.id);
        setDevice(padFamily);
        emit(action);
      }
      prevButtons.set(key, pressed);
    }

    const ax = pad.axes[0] ?? 0;
    const ay = pad.axes[1] ?? 0;
    if (b(12) || ay < -0.55) dirNow.add('up');
    if (b(13) || ay > 0.55) dirNow.add('down');
    if (b(14) || ax < -0.55) dirNow.add('left');
    if (b(15) || ax > 0.55) dirNow.add('right');
  }

  for (const d of DIRS) {
    if (dirNow.has(d)) {
      if (resume) dirHeld.set(d, Infinity); // Esperar soltar após voltar do jogo.
      const next = dirHeld.get(d);
      if (next === undefined) {
        const pad = [...pads].find(p => p && !nativePad(p));
        if (pad) {
          padFamily = familyOf(pad.id);
          setDevice(padFamily);
        }
        emit(d);
        dirHeld.set(d, now + REPEAT_DELAY);
      } else if (now >= next) {
        emit(d);
        dirHeld.set(d, now + REPEAT_RATE);
      }
    } else dirHeld.delete(d);
  }
}

let frame: number | undefined;
let resume = false;
function stopPolling() {
  if (frame !== undefined) cancelAnimationFrame(frame);
  frame = undefined;
  prevButtons.clear();
  dirHeld.clear();
}
function loop(now: number) {
  frame = undefined;
  if (!document.hasFocus()) return;
  pollPads(now, resume);
  resume = false;
  if (navigator.getGamepads().some(Boolean)) startPolling();
}
// Na janela de pause os controles XInput chegam pelo processo principal.
// Ler o mesmo controle aqui faria um único A agir duas vezes. Os demais
// (DualSense ou Switch sem Steam Input) só existem para a Gamepad API e
// continuam lidos aqui. Sem isso, o menu ficaria sem controle nenhum.
function nativePad(pad: Gamepad) {
  return location.hash === '#overlay' && /xinput/i.test(pad.id);
}
function startPolling() {
  if (frame === undefined && document.hasFocus()) frame = requestAnimationFrame(loop);
}
window.addEventListener('blur', stopPolling);
window.addEventListener('focus', () => {
  resume = true;
  startPolling();
});
window.addEventListener('gamepadconnected', (e) => {
  padFamily = familyOf(e.gamepad.id);
  startPolling();
  deviceListeners.forEach((cb) => cb(device));
});
window.addEventListener('gamepaddisconnected', (e) => {
  for (const [i] of BUTTONS) prevButtons.delete(`${e.gamepad.index}:${i}`);
  if (!navigator.getGamepads().some(Boolean)) stopPolling();
  deviceListeners.forEach((cb) => cb(device));
});
// Controles já conectados antes de a página abrir só aparecem após um input
startPolling();

document.documentElement.dataset.input = 'pad';
