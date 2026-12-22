// Aplica as preferências de acessibilidade, fluidez e tela na raiz do documento.
import type { Settings } from '../../shared/settings';
import { getSettings, onSettings } from './settings';
import { setRepeat } from './input';

const systemReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
let playing = false;
const listeners = new Set<() => void>();

/** Movimento reduzido: preferência do launcher somada à do Windows, e sempre no perfil Econômico. */
export function reducedMotion(s: Settings = getSettings()) {
  return s.reduceMotion || systemReduced.matches || s.fluidity === 'eco';
}

/** Trailers tocam sozinhos só com a preferência ligada, fora do Econômico, sem movimento reduzido e sem jogo rodando. */
export function trailerAutoplay(s: Settings = getSettings()) {
  return s.trailerAutoplay && !reducedMotion(s) && !playing;
}

export function gamePlaying() {
  return playing;
}

/** Linhas extras da grade montadas fora da tela (pré-carregamento das capas). */
export function overscan(s: Settings = getSettings()) {
  return s.fluidity === 'eco' ? 1 : s.fluidity === 'performance' ? 4 : 2;
}

export function onAppearance(cb: () => void) {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

let shiftTimer: number | undefined;
/** Desloca o Header e o rodapé alguns pixels a cada 3 min (opcional). Não mexe no foco. */
function pixelShift(on: boolean) {
  const root = document.documentElement;
  if (!on) {
    clearInterval(shiftTimer);
    shiftTimer = undefined;
    root.style.removeProperty('--shift-x');
    root.style.removeProperty('--shift-y');
    return;
  }
  if (shiftTimer !== undefined) return;
  const move = () => {
    const r = () => Math.round(Math.random() * 6 - 3) + 'px';
    root.style.setProperty('--shift-x', r());
    root.style.setProperty('--shift-y', r());
  };
  move();
  shiftTimer = window.setInterval(move, 180_000);
}

function apply() {
  const s = getSettings();
  const root = document.documentElement;
  setRepeat(s.repeat);
  // As janelas sobre o jogo (menu do Home, HUD) ficam sempre escuras.
  const retro = root.dataset.mode === 'retro', overlay = location.hash === '#overlay' || location.hash === '#hud';
  root.dataset.theme = overlay ? 'dark' : retro ? s.retroTheme : s.pcTheme;
  root.dataset.layout = overlay ? 'classic' : retro ? s.retroLayout : s.pcLayout;
  if (root.dataset.layout === 'vitrine' && s.menuPlace === 'side') root.dataset.rail = ''; else delete root.dataset.rail;
  root.style.setProperty('--text-scale', String(s.textScale / 100));
  const flag = (name: string, on: boolean, value = '') => on ? root.setAttribute(name, value) : root.removeAttribute(name);
  flag('data-contrast', s.contrast);
  flag('data-motion', reducedMotion(s), 'reduced');
  root.dataset.fluidity = s.fluidity;
  flag('data-playing', playing);
  root.dataset.glow = s.focusGlow;
  root.dataset.glass = s.glass;
  flag('data-hide-clock', s.hideClock);
  flag('data-hide-hints', s.hideHints);
  pixelShift(s.pixelShift);
  listeners.forEach(l => l());
}

/** Troca de modo: cada um tem o próprio layout e as próprias cores. */
export function showMode(mode: 'pc' | 'retro') {
  document.documentElement.dataset.mode = mode;
  apply();
}

/** Jogo rodando: pausa animações, trailers e efeitos dispensáveis até voltar. */
export function setPlaying(next: boolean) {
  if (next === playing) return;
  playing = next;
  apply();
}

onSettings(apply);
systemReduced.addEventListener('change', apply);
apply();
