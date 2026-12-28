// Vídeo de fundo da Biblioteca: imagem em repetição e som que entra e sai suave, sem tocar junto com a música do launcher.
import { useSyncExternalStore } from 'react';
import { musicPlaying } from './music';

export const videoChanged = () => window.dispatchEvent(new Event('library-video-changed'));

const FADE = 700;
let speaking = false;
const listeners = new Set<() => void>();
function speak(on: boolean) {
  if (on === speaking) return;
  speaking = on;
  listeners.forEach(l => l());
}
/** O vídeo está com som (ou ainda sumindo): a música do launcher espera. */
export const useVideoSound = () => useSyncExternalStore(cb => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => speaking);

/** Onde cada vídeo parou, para voltar do mesmo ponto. */
const places = new Map<string, number>();
let finishLeaving: (() => void) | undefined;

type Playing = HTMLVideoElement & { webkitAudioDecodedByteCount?: number };
/** `run`: pode tocar agora. `volume`: de 0 a 1, já contando o mudo. */
export interface VideoState { run: boolean; volume: number }

/** Põe o vídeo em `host`. A função devolvida tira a imagem na hora e deixa o som sumir. */
export function playLibraryVideo(host: HTMLElement, id: string, state: () => VideoState, failed: () => void) {
  finishLeaving?.();
  const video: Playing = document.createElement('video');
  let timer = 0, last = performance.now(), leaving = false, over = false;
  video.dataset.library = ''; // o descanso de tela ignora este vídeo
  video.loop = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.volume = 0;
  const end = () => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    if (video.currentTime) places.set(id, video.currentTime);
    video.pause(); video.removeAttribute('src'); video.load(); video.remove();
    speak(false);
    if (finishLeaving === end) finishLeaving = undefined;
  };
  const fail = () => { if (over) return; end(); places.delete(id); if (!leaving) failed(); };
  video.addEventListener('error', fail);
  video.addEventListener('loadedmetadata', () => { const at = places.get(id); if (at && at < video.duration) video.currentTime = at; });
  // Só som, sem imagem que o launcher saiba abrir: seria uma tela preta.
  video.addEventListener('loadeddata', () => { if (!video.videoWidth) fail(); else video.classList.add('is-ready'); });
  const step = () => {
    if (over) return;
    const now = performance.now(), change = Math.min(1, (now - last) / FADE);
    last = now;
    const want = leaving ? { run: false, volume: 0 } : state();
    if (want.run && video.paused) void video.play().catch(() => {});
    // Um vídeo sem faixa de som não cala a música.
    const hasSound = (video.webkitAudioDecodedByteCount ?? 1) > 0, audible = want.run && want.volume > 0 && hasSound;
    const goal = audible && !musicPlaying() ? want.volume : 0, delta = goal - video.volume;
    video.volume = Math.abs(delta) <= change ? goal : Math.max(0, Math.min(1, video.volume + Math.sign(delta) * change));
    speak(audible || video.volume > 0);
    if (!want.run && !video.volume && !video.paused) video.pause();
    if (leaving && !video.volume) { end(); return; }
    timer = window.setTimeout(step, video.volume === goal && video.paused === !want.run && !(audible && !goal) ? 250 : 40);
  };
  host.append(video);
  video.src = 'gameimg://sound/video/' + id;
  step();
  return () => {
    if (over) return;
    leaving = true;
    if (!video.volume) { end(); return; }
    // Fora do documento o navegador pausa o vídeo na hora. Escondido no corpo da página, o som termina de sumir.
    video.className = 'library-video-leaving';
    document.body.append(video);
    finishLeaving = end;
    clearTimeout(timer); last = performance.now(); step();
  };
}
