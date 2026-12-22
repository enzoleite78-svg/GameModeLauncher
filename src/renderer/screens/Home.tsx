import { storeNames } from '../../shared/stores';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DiskWarning } from './Storage';
import { sectionNames, type HomeSection, type SectionId } from '../../shared/preferences';
import { useUserData } from '../lib/store';
import type { Game } from '../../shared/types';
import type { Folder } from '../../shared/collections';
import { Roulette } from '../components/Roulette';
import { useHomeMotion } from '../lib/homeMotion';
import { FolderCard } from '../components/Folders';
import { Backdrop, GameCard, GameLogo, hoverFocus } from '../components/ui';
import { byRecent, hasPlayed, lastPlayed, playtime, size } from '../lib/format';
import { enterScreen } from '../lib/nav';

const ROW_SIZE = 10;
const positions = new Map<SectionId, string>();

export function Home({
  games,
  sections,
  runningId,
  launching,
  motion,
  onOpen,
  onPlay,
  onLibrary,
  pinned,
  openFolder,
}: {
  pinned: Folder[];
  openFolder: (id: string) => void;
  games: Game[];
  sections: HomeSection[];
  runningId: number | string;
  launching: boolean;
  motion: boolean;
  onOpen: (g: Game) => void;
  onPlay: (g: Game) => void;
  onLibrary: () => void;
}) {
  const user = useUserData();
  const rows = useMemo(() => {
    const favorites = new Set(user.favorites);
    const ordered = [...games].sort(byRecent);
    const filters: Record<SectionId, (g: Game) => boolean> = {
      continue: (g) => user.progress[g.id] === 'playing' || user.progress[g.id] === 'paused',
      favorites: (g) => favorites.has(g.id),
      recent: hasPlayed,
      never: (g) => !hasPlayed(g),
    };
    return sections.filter((s) => s.enabled).map(({ id }) => ({
      id, games: ordered.filter(filters[id]).slice(0, ROW_SIZE),
    })).filter((row) => row.games.length);
  }, [games, sections, user]);

  const [focused, setFocused] = useState<{ id?: string }>({});
  const hero = games.find((g) => g.id === focused.id) ?? rows[0]?.games[0] ?? games[0];
  const [roulette, setRoulette] = useState(false);
  const idle = useHomeMotion(hero?.id, !motion || roulette || launching);
  const target = (index: number) => {
    const row = rows[index];
    if (!row) return undefined;
    const last = positions.get(row.id);
    if (last === 'home-all' && index === 0) return last;
    const game = row.games.find((g) => g.id === last) ?? row.games[0];
    return `home-${row.id}-${game.id}`;
  };

  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current || document.activeElement === document.body) enterScreen('home', target(0) ?? 'home-all');
    first.current = false;
  }, [rows]);

  const pins = pinned.length > 0 && <section>
    <h2>Coleções fixadas</h2>
    <div className="home-row">
      {pinned.map(folder => <FolderCard key={folder.id} folder={folder} home open={openFolder}
        up={target(rows.length - 1) ?? (hero ? 'home-all' : 'tab-home')} />)}
    </div>
  </section>;

  if (!hero) {
    return (
      <div className="screen home empty-state">
        <DiskWarning games={games.length}/>
        {pins}
        <h1>Nenhum jogo encontrado</h1>
        <p>Confira os jogos ocultos na Biblioteca ou instale um jogo pela Steam.</p>
      </div>
    );
  }

  const isRunning = runningId === (hero.source==='steam'?hero.appId:hero.id);
  const allGames = (
    <div className="card-slot">
      <button className="card card-all" data-nav data-nav-group="home-main" data-nav-key="home-all"
        data-nav-up="home-play" data-nav-down={target(1)}
        onFocus={() => {
          if (rows[0]) positions.set(rows[0].id, 'home-all');
          setFocused({ id: hero.id });
        }}
        onClick={onLibrary} onMouseEnter={hoverFocus}>
        <span className="all-grid">
          {Array.from({ length: 9 }, (_, i) => <i key={i} />)}
        </span>
        <strong>Todos os Jogos</strong>
        <span className="pill">{games.length} na biblioteca</span>
      </button>
    </div>
  );

  return (
    <div className={'screen home' + (idle ? ' home-idle' : '')}>
      {roulette && <Roulette games={games} close={() => setRoulette(false)} open={onOpen} />}
      <Backdrop game={hero} />
      <DiskWarning games={games.length}/>

      <section className="hero" key={hero.id}>
        <GameLogo game={hero} className="hero-logo" />
        <div className="hero-actions">
          <button
            className={`btn-play${isRunning ? ' is-running' : ''}`}
            data-nav
            data-nav-group="hero"
            data-nav-key="home-play" data-nav-right="home-wheel"
            data-nav-up="tab-home"
            data-nav-down={target(0) ?? 'home-all'}
            onClick={() => onPlay(hero)}
            onMouseEnter={hoverFocus}
          >
            <PlayIcon />
            {isRunning ? 'VOLTAR AO JOGO' : hero.installed ? 'JOGAR' : 'INSTALAR'}
          </button>
          <button className="btn-ghost wheel-launch" data-nav data-nav-key="home-wheel" data-nav-group="hero"
            data-nav-left="home-play" data-nav-up="tab-home" data-nav-down={target(0) ?? 'home-all'}
            onMouseEnter={hoverFocus} onClick={() => setRoulette(true)}>
            <svg width="1.35em" height="1.35em" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M3 6h2c6 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2c2 0 3-1 4.5-3M14 9c1.5-2 2.5-3 4-3h3m-3-3 3 3-3 3" />
            </svg>
            O que jogar hoje?
          </button>
          <div className="hero-stat">
            <span>Tempo jogado</span>
            <strong>{playtime(hero)}</strong>
          </div>
          <span className="store-badge">
            {hero.source==='steam'&&<SteamIcon />} {storeNames[hero.source]}
          </span>
        </div>
        <div className="hero-chips">
          <span className="chip">
            <ClockIcon /> Última sessão: <b>{lastPlayed(hero)}</b>
          </span>
          <span className="chip">
            <DiskIcon /> {size(hero.sizeBytes)}
          </span>
        </div>
      </section>

      <div className="home-sections scroll">
        {rows.map((row, index) => (
          <section key={row.id}>
            <h2>{sectionNames[row.id]}</h2>
            <div className="home-row">
              {row.games.map((g, i) => (
                <GameCard key={g.id} game={g} group={index === 0 ? 'home-main' : `home-${row.id}`}
                  navKey={`home-${row.id}-${g.id}`} eager={index === 0} isDefault={index === 0 && i === 0}
                  navUp={target(index - 1) ?? 'home-play'} navDown={target(index + 1)}
                  onFocus={() => {
                    positions.set(row.id, g.id);
                    setFocused({ id: g.id });
                  }}
                  onOpen={() => onOpen(g)}
                  badge={runningId === (g.source==='steam'?g.appId:g.id) ? <span className="card-live">● Jogando</span> : undefined}
                />
              ))}
              {index === 0 && allGames}
            </div>
          </section>
        ))}
        {!rows.length && <div className="home-row">{allGames}</div>}
        {pins}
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
