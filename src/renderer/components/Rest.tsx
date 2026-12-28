import { useEffect, useRef, useState } from 'react';
import type { Game } from '../../shared/types';
import { gamePlaying, onAppearance, reducedMotion } from '../lib/appearance';
import { img } from '../lib/format';
import { onActivity, setWake } from '../lib/input';
import { useSettings } from '../lib/settings';

export type IdleState = 'active' | 'dim' | 'rest';
let force: ((s: IdleState) => void) | undefined;
/** Gancho das capturas e testes. */
export const forceIdle = (s: IdleState) => force?.(s);

/** Escurece após X minutos sem entrada e entra no modo descanso depois; qualquer entrada volta na hora. */
export function Rest({ games }: { games: Game[] }) {
  const { dimAfter, restAfter } = useSettings();
  const [state, setState] = useState<IdleState>('active');
  const last = useRef(Date.now());
  const stateRef = useRef(state);
  stateRef.current = state;
  force = setState;

  useEffect(() => {
    const touch = () => { last.current = Date.now(); };
    const offActivity = onActivity(touch);
    setWake(() => {
      touch();
      if (stateRef.current === 'active') return false;
      setState('active');
      return true;
    });
    // O vídeo de fundo da Biblioteca roda sem parar e não conta como alguém assistindo.
    const busy = () => gamePlaying() || document.hidden || [...document.querySelectorAll('video')].some(v => !v.paused && v.dataset.library === undefined);
    const timer = setInterval(() => {
      if (busy()) { touch(); return; }
      const idleMin = (Date.now() - last.current) / 60000;
      const next: IdleState = restAfter && idleMin >= restAfter ? 'rest' : dimAfter && idleMin >= dimAfter ? 'dim' : 'active';
      if (next !== 'active' && next !== stateRef.current) setState(next);
    }, 5000);
    const offPlaying = onAppearance(() => { if (gamePlaying()) setState('active'); });
    return () => { clearInterval(timer); offActivity(); offPlaying(); setWake(null); };
  }, [dimAfter, restAfter]);

  // Acordar também pelo clique (o mousedown não vira ação).
  useEffect(() => {
    if (state === 'active') return;
    const wakeUp = (e: Event) => { e.preventDefault(); e.stopPropagation(); setState('active'); last.current = Date.now(); };
    window.addEventListener('mousedown', wakeUp, true);
    window.addEventListener('wheel', wakeUp, true);
    return () => { window.removeEventListener('mousedown', wakeUp, true); window.removeEventListener('wheel', wakeUp, true); };
  }, [state]);

  if (state === 'active') return null;
  if (state === 'dim') return <div className="idle-dim" aria-hidden />;
  return <Slideshow games={games} />;
}

function Slideshow({ games }: { games: Game[] }) {
  const pool = games.filter(g => g.installed || g.playtimeMin > 0);
  const list = pool.length ? pool : games;
  const [index, setIndex] = useState(() => Math.floor(Math.random() * Math.max(1, list.length)));
  const [still, setStill] = useState(reducedMotion());
  useEffect(() => onAppearance(() => setStill(reducedMotion())), []);
  useEffect(() => {
    if (list.length < 2) return;
    const t = setInterval(() => setIndex(i => (i + 1) % list.length), still ? 30000 : 14000);
    return () => clearInterval(t);
  }, [list.length, still]);
  const game = list[index % Math.max(1, list.length)];
  return <div className={`idle-rest${still ? ' still' : ''}`} aria-hidden>
    {game && <img key={game.id} src={img(game, 'hero')} alt="" draggable={false}
      onError={e => { e.currentTarget.src = img(game, 'header'); }} />}
  </div>;
}
