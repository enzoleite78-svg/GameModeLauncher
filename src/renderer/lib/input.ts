// Entrada híbrida: controle (Gamepad API), teclado e mouse.
// Tudo vira "ações" para a UI. O dispositivo ativo troca em silêncio:
// mexer o mouse mostra o cursor; apertar o controle/teclado esconde.

import { actions, defaultControllers, deviceFamily, deviceProfile, isXInput, menuRepeat, navThreshold, physicalButton, physicalLabel, standard, stickDirection, type ButtonAction } from '../../shared/controllers';

let controllerConfig = defaultControllers;
let playingId: string | undefined;
// A Gamepad API da janela em foco usa o mesmo ajuste de vibração da entrada nativa.
export function setControllerGame(id?: string) { playingId = id; }
export const gameHaptics = () => playingId ? controllerConfig.games?.[playingId]?.haptics : undefined;
let activeIndex: number | undefined;
export const activeController = () => activeIndex;
/** Controle Nintendo lido como Xbox: o índice diz a letra impressa, não o lugar do botão. */
export const tellsLetter = (pad: Gamepad) => isXInput(pad.id) && deviceFamily(controllerConfig, pad.id, pad.index) === 'nintendo';

export type Action =
  | 'up' | 'down' | 'left' | 'right'
  | 'accept' | 'back' | 'x' | 'y'
  | 'lb' | 'rb' | 'start' | 'select';

export type Device = 'xbox' | 'playstation' | 'nintendo' | 'generic' | 'keyboard' | 'mouse';

type Handler = (a: Action) => boolean | void;

const handlers: Handler[] = [];
const deviceListeners = new Set<(d: Device) => void>();
let device: Device = 'keyboard';
let padFamily: Exclude<Device, 'keyboard' | 'mouse'> = 'xbox';
let padXInput = true;
const overlay = () => location.hash === '#overlay';

/** Registra um tratador. O mais recente tem prioridade; retornar true consome.
 * `last` deixa o tratador geral depois das telas, mesmo quando ele é registrado de novo. */
export function onAction(h: Handler, last = false) {
  if (last) handlers.push(h); else handlers.unshift(h);
  return () => {
    const i = handlers.indexOf(h);
    if (i >= 0) handlers.splice(i, 1);
  };
}

const front: ((a: Action) => void)[] = [];
/** Um aviso na frente de tudo: enquanto existir, só ele recebe as ações, mesmo que uma tela de baixo se registre de novo. */
export function onFrontAction(h: (a: Action) => void) {
  front.push(h);
  return () => {
    const i = front.indexOf(h);
    if (i >= 0) front.splice(i, 1);
  };
}
export const frontOpen = () => front.length > 0;
/** A pessoa está nesta janela. O menu do botão Home conta mesmo sem o foco: os botões chegam lá pelo processo principal. */
export const windowHere = () => overlay() || document.hasFocus();
/** O controle é desta janela: sem o foco ele está com o jogo, e no modo mouse e teclado ele move o cursor. */
export const padHere = () => overlay() || !inputBlocked && document.hasFocus();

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
  // Sobre o jogo, o mesmo aperto pode chegar pelo XInput, pela Gamepad API e pelo teclado que a Steam
  // simula. A primeira fonte a agir fica com o controle por um instante.
  if (overlay()) {
    if (performance.now() - nativeAt < 700) return;
    otherAt = performance.now();
  }
  if (front.length) {
    if (!touched()) front[front.length - 1](a);
    return;
  }
  // A camada de teclado tem prioridade sobre o modal que abriu o campo.
  if(typeof window.dispatchEvent==='function' && typeof CustomEvent!=='undefined' && !window.dispatchEvent(new CustomEvent('keyboard-action',{detail:a,cancelable:true})))return;
  if (touched()) return;
  for (const h of [...handlers]) if (h(a) === true) return;
}

let nativeAt = -Infinity, otherAt = -Infinity;
/** Ações do controle lidas pelo processo principal, sem repetir um aperto que já chegou por outra fonte. */
export function onNativeAction(handler: (a: Action) => void) {
  return window.api.onPauseAction(a => {
    const now = performance.now();
    if (now - otherAt < 250) return;
    nativeAt = now;
    handler(a);
  });
}

export function getDevice() {
  return device;
}

/** Família de glyphs a mostrar: controle conectado ou teclado. */
export function glyphFamily(): Device {
  return device === 'mouse' ? (navigator.getGamepads().some(Boolean) ? padFamily : 'keyboard') : device;
}

/** Antes do primeiro aperto: o menu foi aberto pelo controle, que ainda não agiu nesta janela. */
export function startWithPad() {
  if (device === 'keyboard') setDevice(padFamily);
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

export function configureControllers(value:typeof controllerConfig) {
  controllerConfig = value;
  deviceListeners.forEach(cb=>cb(device));
}
export function controllerGlyph(action:Action) {
  const family=glyphFamily();
  if(family==='mouse'||family==='keyboard'||!(actions as readonly string[]).includes(action))return;
  return physicalLabel(family,physicalButton(deviceProfile(controllerConfig,family,padXInput),action as ButtonAction),padXInput);
}
window.api?.onControllers?.(configureControllers);
window.api?.onPauseFamily?.((family,xinput)=>{padFamily=family;padXInput=xinput;setDevice(family);});
// O overlay também recebe o perfil sem montar o aplicativo nem abrir o catálogo inteiro.
// A pergunta do ícone pode abrir sem o launcher: ela usa os botões padrão. O medidor não tem botões.
if(typeof location==='undefined'||!['#console','#hud'].includes(location.hash))window.api?.controllers?.().then(configureControllers).catch(()=>{});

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
const padDirections = new Map<number,string>();
const padSticks = new Map<number,string>();
const padAuxiliary = new Map<number,number>();
const DIRS: Action[] = ['up', 'down', 'left', 'right'];
let REPEAT_DELAY = 360;
let REPEAT_RATE = 85;

/** Velocidade de repetição do direcional (Acessibilidade). */
export function setRepeat(speed: 'slow' | 'normal' | 'fast') {
  [REPEAT_DELAY, REPEAT_RATE] = speed === 'slow' ? [520, 150] : speed === 'fast' ? [260, 55] : [360, 85];
}

const prevButtons = new Map<string, boolean>();
const dirHeld = new Map<Action, number>(); // ação -> próximo disparo (ms)

// O indicador e o teclado externo recebem o controle pelo processo principal.
let inputBlocked=false;
window.api?.onInputBlock?.(on=>{inputBlocked=on;resume=true;});
// Guide segurado em algum controle XInput (lido no processo principal a 10 Hz).
let guideHeld=false;
// Analógico direito do controle em uso, já sem a zona morta (giro da caixa na vitrine).
let stickNow={x:0,y:0};
export function rightStick(){return document.hasFocus()?stickNow:{x:0,y:0};}
window.api?.onGuide?.(on=>{guideHeld=on;});
function pollPads(now: number, resume: boolean) {
  stickNow={x:0,y:0};
  if(inputBlocked)return;
  const pads = navigator.getGamepads();
  const dirNow = new Set<Action>();
  const frames = new Map<number,{pad:Gamepad; dirs:Action[]; pressed:ButtonAction[]}>();
  const previous = activeIndex;

  for (const pad of pads) {
    if (!pad || !pad.connected || nativePad(pad)) continue;
    const b =(i: number) => !!pad.buttons[i]?.pressed;

    const family = deviceFamily(controllerConfig,pad.id,pad.index);
    const profile = deviceProfile(controllerConfig,family,isXInput(pad.id));
    const pressedActions:ButtonAction[] = [];
    for (const action of actions) {
      const i=physicalButton(profile,action);
      const key = `${pad.index}:${i}`;
      // Guide + botão é atalho, não ação avulsa. O Chromium só às vezes expõe o
      // Guide (botão 16). Nos controles XInput, quem avisa é o processo principal.
      const pressed = b(i);
      if (!resume && pressed && !prevButtons.get(key)) {
        if(!b(16) && !(guideHeld && /xinput/i.test(pad.id)))pressedActions.push(action);
      }
      prevButtons.set(key, pressed);
    }

    const ax = pad.axes[0] ?? 0;
    const ay = pad.axes[1] ?? 0;
    const dirs:Action[]=[];
    const limit=navThreshold(profile);
    const stick=stickDirection(ax,ay,limit,padSticks.get(pad.index));
    if(stick)padSticks.set(pad.index,stick);else padSticks.delete(pad.index);
    if(b(12)||stick==='up')dirs.push('up');
    if(b(13)||stick==='down')dirs.push('down');
    if(b(14)||stick==='left')dirs.push('left');
    if(b(15)||stick==='right')dirs.push('right');
    const direction=dirs.join(',');
    const auxiliary = (Math.hypot(pad.axes[2]??0,pad.axes[3]??0)>profile.stick?1:0) |
      ((pad.buttons[6]?.value??0)>profile.trigger?2:0) | ((pad.buttons[7]?.value??0)>profile.trigger?4:0);
    const reach=Math.hypot(pad.axes[2]??0,pad.axes[3]??0);
    if(reach>profile.stick && reach>Math.hypot(stickNow.x,stickNow.y))stickNow={x:pad.axes[2]??0,y:pad.axes[3]??0};
    if(!resume && (pressedActions.length || direction && direction!==padDirections.get(pad.index) ||
        auxiliary & ~(padAuxiliary.get(pad.index)??0)))activeIndex=pad.index;
    padAuxiliary.set(pad.index,auxiliary);
    padDirections.set(pad.index,direction);
    frames.set(pad.index,{pad,dirs,pressed:pressedActions});
  }

  const active=activeIndex===undefined?undefined:frames.get(activeIndex);
  const custom=active && controllerConfig.profiles[deviceFamily(controllerConfig,active.pad.id,active.pad.index)];
  if(previous!==activeIndex)dirHeld.clear();
  if(active){
    if(active.pressed.length || active.dirs.length){
      padFamily=deviceFamily(controllerConfig,active.pad.id,active.pad.index);
      padXInput=isXInput(active.pad.id);
      setDevice(padFamily);
    }
    for(const action of active.pressed)emit(action);
    for(const dir of active.dirs)dirNow.add(dir);
  }

  for (const d of DIRS) {
    if (dirNow.has(d)) {
      if (resume) dirHeld.set(d, Infinity); // Esperar soltar após voltar do jogo.
      const next = dirHeld.get(d);
      if (next === undefined) {
        emit(d);
        dirHeld.set(d, now + Math.max(custom?.delay ?? REPEAT_DELAY, overlay() ? menuRepeat.delay : 0));
      } else if (now >= next) {
        emit(d);
        dirHeld.set(d, now + Math.max(custom?.interval ?? REPEAT_RATE, overlay() ? menuRepeat.interval : 0));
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
  padDirections.clear();
  padAuxiliary.clear();
  padSticks.clear();
  dirHeld.clear();
  stickNow={x:0,y:0};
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
  return overlay() && isXInput(pad.id);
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
  padFamily = deviceFamily(controllerConfig,e.gamepad.id,e.gamepad.index);
  padXInput = isXInput(e.gamepad.id);
  startPolling();
  deviceListeners.forEach((cb) => cb(device));
});
window.addEventListener('gamepaddisconnected', (e) => {
  padDirections.delete(e.gamepad.index);
  padAuxiliary.delete(e.gamepad.index);
  if(activeIndex===e.gamepad.index)activeIndex=undefined;
  for (const i of standard) prevButtons.delete(`${e.gamepad.index}:${i}`);
  if (!navigator.getGamepads().some(Boolean)) stopPolling();
  deviceListeners.forEach((cb) => cb(device));
});
// Controles já conectados antes de a página abrir só aparecem após um input
startPolling();

document.documentElement.dataset.input = 'pad';
