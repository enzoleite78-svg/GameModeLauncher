import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Game } from '../../shared/types';
import { GameCard, hoverFocus } from '../components/ui';
import { byRecent, cleanName } from '../lib/format';
import { onAction } from '../lib/input';
import { enterScreen, focusByKey } from '../lib/nav';
import { useUserData } from '../lib/store';

type Filter = 'all' | 'recent' | 'never' | 'favorites';
type Sort = 'name' | 'recent' | 'playtime';

const FILTERS: [Filter, string][] = [
  ['all', 'Todos'],
  ['recent', 'Jogados'],
  ['never', 'Nunca jogados'],
  ['favorites', 'Favoritos'],
];
const SORTS: [Sort, string][] = [
  ['name', 'Nome'],
  ['recent', 'Último jogado'],
  ['playtime', 'Tempo jogado'],
];

// Filtros e busca sobrevivem à troca de tela
const saved = { filter: 'all' as Filter, sort: 'name' as Sort, query: '' };

export function Library({ games, runningId, onOpen }: { games: Game[]; runningId: number; onOpen: (g: Game) => void }) {
  const [filter, setFilter] = useState<Filter>(saved.filter);
  const [sort, setSort] = useState<Sort>(saved.sort);
  const [query, setQuery] = useState(saved.query);
  const searchRef = useRef<HTMLInputElement>(null);
  const user = useUserData();

  useEffect(() => {
    Object.assign(saved, { filter, sort, query });
  }, [filter, sort, query]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    let out = games.filter((g) => {
      if (q && !g.name.toLowerCase().includes(q)) return false;
      if (filter === 'recent') return g.lastPlayed > 0;
      if (filter === 'never') return !g.playtimeMin;
      if (filter === 'favorites') return user.favorites.includes(g.id);
      return true;
    });
    out = [...out].sort(
      sort === 'recent'
        ? byRecent
        : sort === 'playtime'
          ? (a, b) => b.playtimeMin - a.playtimeMin
          : (a, b) => cleanName(a.name).localeCompare(cleanName(b.name), 'pt-BR'),
    );
    return out;
  }, [games, filter, sort, query, user.favorites]);

  useLayoutEffect(() => {
    enterScreen('library', list[0] ? `lib-${list[0].id}` : 'filter-all');
  }, []);

  // Y / F: buscar
  useEffect(
    () =>
      onAction((a) => {
        if (a === 'y') {
          searchRef.current?.focus();
          return true;
        }
      }),
    [],
  );

  const totalHours = Math.round(games.reduce((s, g) => s + g.playtimeMin, 0) / 60);
  const nextSort = () => {
    const i = SORTS.findIndex(([s]) => s === sort);
    setSort(SORTS[(i + 1) % SORTS.length][0]);
  };

  return (
    <div className="screen library scroll">
      <div className="lib-head">
        <h1>Biblioteca</h1>
        <p>
          {games.length} jogos <i>•</i> {games.filter((g) => g.installed).length} instalados <i>•</i>{' '}
          {totalHours.toLocaleString('pt-BR')} horas jogadas
        </p>
      </div>

      <div className="lib-toolbar">
        <div className="segmented glass">
          {FILTERS.map(([f, label]) => (
            <button
              key={f}
              data-nav
              data-nav-group="filters"
              data-nav-key={`filter-${f}`}
              className={filter === f ? 'active' : ''}
              onClick={() => {
                setFilter(f);
                requestAnimationFrame(() => focusByKey(`filter-${f}`));
              }}
              onMouseEnter={hoverFocus}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="toolbar-right">
          <button className="select glass" data-nav data-nav-key="sort" onClick={nextSort} onMouseEnter={hoverFocus}>
            Ordenar por: <b>{SORTS.find(([s]) => s === sort)![1]}</b>
          </button>
          <label className="search glass">
            <svg viewBox="0 0 24 24" width="1.2em" height="1.2em" aria-hidden>
              <path
                fill="currentColor"
                d="M10.5 3a7.5 7.5 0 0 1 5.96 12.05l4.25 4.24a1 1 0 0 1-1.42 1.42l-4.24-4.25A7.5 7.5 0 1 1 10.5 3Zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11Z"
              />
            </svg>
            <input
              ref={searchRef}
              data-nav
              data-nav-key="search"
              placeholder="Buscar na biblioteca…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onMouseEnter={hoverFocus}
              spellCheck={false}
            />
          </label>
        </div>
      </div>

      {list.length ? (
        <div className="grid">
          {list.map((g) => (
            <GameCard
              key={g.id}
              game={g}
              group="grid"
              navKey={`lib-${g.id}`}
              label
              onOpen={() => onOpen(g)}
              badge={
                <>
                  {runningId === g.appId && <span className="card-live">● Jogando</span>}
                  {user.favorites.includes(g.id) && <span className="card-fav">★</span>}
                </>
              }
            />
          ))}
        </div>
      ) : (
        <p className="empty">Nenhum jogo com esse filtro.</p>
      )}
    </div>
  );
}
