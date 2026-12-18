import { useLayoutEffect, useMemo, useState } from 'react';
import type { Game } from '../../shared/types';
import { Backdrop, GameCard, GameLogo, hoverFocus } from '../components/ui';
import { byRecent, lastPlayed, playtime, size } from '../lib/format';
import { enterScreen } from '../lib/nav';

const ROW_SIZE = 10;

export function Home({
  games,
  runningId,
  onOpen,
  onPlay,
  onLibrary,
}: {
  games: Game[];
  runningId: number;
  onOpen: (g: Game) => void;
  onPlay: (g: Game) => void;
  onLibrary: () => void;
}) {
  // Últimos jogados; sem histórico, uma seleção aleatória dos instalados
  const row = useMemo(() => {
    const played = games.filter((g) => g.lastPlayed > 0).sort(byRecent);
    if (played.length >= ROW_SIZE) return played.slice(0, ROW_SIZE);
    const rest = games
      .filter((g) => !g.lastPlayed && g.installed)
      .map((g) => [Math.random(), g] as const)
      .sort((a, b) => a[0] - b[0])
      .map(([, g]) => g);
    return [...played, ...rest].slice(0, ROW_SIZE);
  }, [games]);

  const [focusedId, setFocusedId] = useState<string | null>(row[0]?.id ?? null);
  const hero = row.find((g) => g.id === focusedId) ?? row[0] ?? null;

  useLayoutEffect(() => {
    enterScreen('home', row[0] ? `home-${row[0].id}` : undefined);
  }, []);

  if (!hero) {
    return (
      <div className="screen home empty-state">
        <h1>Nenhum jogo encontrado</h1>
        <p>Instale algum jogo pela Steam e ele aparece aqui automaticamente.</p>
      </div>
    );
  }

  const isRunning = runningId === hero.appId;

  return (
    <div className="screen home">
      <Backdrop game={hero} />

      <section className="hero" key={hero.id}>
        <GameLogo game={hero} className="hero-logo" />
        <div className="hero-actions">
          <button
            className={`btn-play${isRunning ? ' is-running' : ''}`}
            data-nav
            data-nav-group="hero"
            data-nav-key="home-play"
            data-nav-up="tab-home"
            onClick={() => onPlay(hero)}
            onMouseEnter={hoverFocus}
          >
            <PlayIcon />
            {isRunning ? 'JOGANDO' : hero.installed ? 'JOGAR' : 'INSTALAR'}
          </button>
          <div className="hero-stat">
            <span>Tempo jogado</span>
            <strong>{playtime(hero.playtimeMin)}</strong>
          </div>
          <span className="store-badge">
            <SteamIcon /> STEAM
          </span>
        </div>
        <div className="hero-chips">
          <span className="chip">
            <ClockIcon /> Última sessão: <b>{lastPlayed(hero.lastPlayed)}</b>
          </span>
          <span className="chip">
            <DiskIcon /> {size(hero.sizeBytes)}
          </span>
        </div>
      </section>

      <div className="home-row">
        {row.map((g, i) => (
          <GameCard
            key={g.id}
            game={g}
            group="home-row"
            navKey={`home-${g.id}`}
            eager
            isDefault={i === 0}
            navUp="home-play"
            onFocus={() => setFocusedId(g.id)}
            onOpen={() => onOpen(g)}
            badge={runningId === g.appId ? <span className="card-live">● Jogando</span> : undefined}
          />
        ))}
        <div className="card-slot">
          <button
            className="card card-all"
            data-nav
            data-nav-group="home-row"
            data-nav-key="home-all"
            data-nav-up="home-play"
            onClick={onLibrary}
            onMouseEnter={hoverFocus}
          >
            <span className="all-grid">
              {Array.from({ length: 9 }, (_, i) => (
                <i key={i} />
              ))}
            </span>
            <strong>Todos os Jogos</strong>
            <span className="pill">{games.length} na biblioteca</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export const PlayIcon = () => (
  <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden>
    <path fill="currentColor" d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5Z" />
  </svg>
);
export const SteamIcon = () => (
  <svg viewBox="0 0 24 24" width="1.25em" height="1.25em" aria-hidden>
    <path
      fill="currentColor"
      d="M12 2a10 10 0 0 0-9.96 9.1l5.36 2.22a2.8 2.8 0 0 1 1.6-.5h.16l2.39-3.46v-.05a3.79 3.79 0 1 1 3.79 3.79h-.09l-3.4 2.43v.13a2.85 2.85 0 0 1-5.65.5L2.37 14.6A10 10 0 1 0 12 2Zm-4.72 15.17-1.23-.51a2.13 2.13 0 1 0 1.17-2.9l1.27.53a1.57 1.57 0 1 1-1.2 2.89Zm9.53-7.76a2.52 2.52 0 1 0-2.52 2.53 2.53 2.53 0 0 0 2.52-2.53Zm-4.41 0a1.9 1.9 0 1 1 1.9 1.9 1.9 1.9 0 0 1-1.9-1.9Z"
    />
  </svg>
);
export const ClockIcon = () => (
  <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden>
    <path
      fill="currentColor"
      d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 10.4 3.3 2a1 1 0 1 1-1 1.7l-3.8-2.3A1 1 0 0 1 11 13V7a1 1 0 1 1 2 0v5.4Z"
    />
  </svg>
);
export const DiskIcon = () => (
  <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden>
    <path
      fill="currentColor"
      d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5Zm4 11a1 1 0 1 0 0 2h8a1 1 0 1 0 0-2H8Zm8-10a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z"
    />
  </svg>
);
