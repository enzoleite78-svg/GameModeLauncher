// Música de fundo do modo PC (v1.3). Toca só com o launcher à vista, sem jogo abrindo ou em execução.
import { useEffect, useState } from 'react';
import type { MusicTrack } from '../../shared/settings';
import { useSettings } from './settings';

const FADE = 900;
export const musicChanged = () => window.dispatchEvent(new Event('music-changed'));

// Um trailer com som ligado tem prioridade sobre a música.
const videoSpeaking = () => [...document.querySelectorAll('video')].some(v => !v.paused && !v.muted && v.volume > 0);

let current: HTMLAudioElement | undefined;
/** Ainda se ouve a música, mesmo que ela já esteja sumindo. */
export const musicPlaying = () => !!current && !current.paused;

export function useMusic(allowed: boolean) {
  const { music, musicVolume } = useSettings();
  const [track, setTrack] = useState<MusicTrack | null>(null);
  useEffect(() => {
    let active = true;
    const load = () => void window.api.music().then(t => { if (active) setTrack(t); }).catch(() => {});
    load();
    window.addEventListener('music-changed', load);
    return () => { active = false; window.removeEventListener('music-changed', load); };
  }, []);
  const id = music && !window.api.safeMode ? track?.id : undefined;
  const [audio, setAudio] = useState<HTMLAudioElement>();
  useEffect(() => {
    if (!id) return;
    const media = new Audio('gameimg://sound/music/' + id);
    media.loop = true;
    media.volume = 0;
    media.preload = 'auto';
    setAudio(media);
    current = media;
    return () => { setAudio(undefined); current = undefined; media.pause(); media.removeAttribute('src'); media.load(); };
  }, [id]);
  useEffect(() => {
    if (!audio) return;
    let timer = 0;
    const target = musicVolume / 100;
    const step = () => {
      const on = allowed && target > 0 && document.visibilityState === 'visible' && !videoSpeaking();
      const goal = on ? target : 0;
      if (on && audio.paused) void audio.play().catch(() => {});
      const delta = goal - audio.volume;
      const change = 50 / FADE;
      audio.volume = Math.abs(delta) <= change ? goal : Math.max(0, Math.min(1, audio.volume + Math.sign(delta) * change));
      if (!on && !audio.paused && audio.volume === 0) audio.pause();
      const settled = audio.volume === goal && audio.paused === !on;
      // Parado no volume certo, só confere de vez em quando se um trailer começou a falar.
      timer = window.setTimeout(step, settled ? 400 : 50);
    };
    step();
    return () => clearTimeout(timer);
  }, [audio, allowed, musicVolume]);
}
