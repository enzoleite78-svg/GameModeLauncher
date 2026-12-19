import { useEffect, useRef, useState } from 'react';
import type { Game } from '../../shared/types';
import { img } from '../lib/format';
import { onAction } from '../lib/input';
import { focusByKey } from '../lib/nav';
import { hoverFocus } from './ui';
import { onAppearance, gamePlaying, trailerAutoplay } from '../lib/appearance';

export function Trailer({ game }: { game: Game }) {
  const video = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [autoplay] = useState(() => trailerAutoplay());
  const [muted, setMuted] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let active = true;
    void window.api.trailer(game.appId).then((url) => {
      if (active) setSrc(url);
    }).catch(() => {});
    return () => { active = false; };
  }, [game.appId]);

  // Jogo rodando: pausar o trailer até voltar.
  useEffect(() => onAppearance(() => { if (gamePlaying()) video.current?.pause(); }), []);

  // A Gamepad API não garante o gesto exigido por requestFullscreen().
  useEffect(() => {
    if (!expanded) return;
    focusByKey('trailer-expand', false);
    const changed = window.api.isFullscreen().then(async (full) => {
      if (!full) return window.api.toggleFullscreen();
      return false;
    }).catch(() => false);
    const off = onAction((action) => {
      if (action === 'back') setExpanded(false);
      return ['back', 'lb', 'rb', 'select'].includes(action);
    });
    return () => {
      off();
      void changed.then((restore) => { if (restore) return window.api.toggleFullscreen(); }).catch(() => {});
    };
  }, [expanded]);

  if (!src) return null;
  return (
    <div className={`trailer${expanded ? ' expanded' : ''}`} data-nav-layer={expanded ? '' : undefined}>
      <video ref={video} src={src} muted={muted} autoPlay={autoplay} playsInline
        preload={autoplay ? 'auto' : 'none'} poster={img(game, 'header')}
        onPlaying={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onError={() => {
          setExpanded(false);
          setSrc(null);
          if (document.activeElement?.closest('.trailer')) requestAnimationFrame(() => focusByKey('game-steam'));
        }} />
      <div className="trailer-controls">
        <button data-nav data-nav-key="trailer-play" onMouseEnter={hoverFocus} onClick={() => {
          if (playing) video.current?.pause();
          else void video.current?.play().catch(() => setExpanded(false));
        }}>{playing ? 'Pausar' : 'Ver trailer'}</button>
        <button data-nav data-nav-key="trailer-sound" onMouseEnter={hoverFocus}
          onClick={() => setMuted(!muted)}>{muted ? 'Ativar som' : 'Silenciar'}</button>
        <button data-nav data-nav-key="trailer-expand" onMouseEnter={hoverFocus}
          onClick={() => setExpanded(!expanded)}>{expanded ? 'Reduzir' : 'Tela cheia'}</button>
      </div>
    </div>
  );
}
