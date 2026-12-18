import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Game } from '../../shared/types';
import type { Folder } from '../../shared/collections';
import { FolderActions } from '../components/Folders';
import { GameCard, hoverFocus } from '../components/ui';
import { byRecent, cleanName, hasPlayed } from '../lib/format';
import { onAction } from '../lib/input';
import { enterScreen, focusByKey, registerGridMove, rememberedKey } from '../lib/nav';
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
const preferences = new Map<string, { filter: Filter; sort: Sort; query: string }>();

const OVERSCAN = 2;

function useVirtualGrid(list: Game[], criteria: string, screen: string) {
  const viewport = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const initialRange = { list, criteria, columns: 1, pitch: 0, start: 0, end: 32, top: 0, bottom: 0, visible: 0 };
  const [windowRange, setRange] = useState(initialRange);
  // Conservar a janela e os espaçadores durante um rescan. Só filtros reiniciam a grade.
  const keep = windowRange.criteria === criteria && list.length > 0;
  const range = keep && windowRange.start < list.length ? windowRange : initialRange;
  const anchor = useRef<string | undefined>(undefined);
  const scrollTop = useRef(0);
  const first = useRef(true);
  const restore = useRef(true);
  const scrolledFocus = useRef<string | undefined>(undefined);

  useLayoutEffect(() => {
    const root = viewport.current!;
    const el = grid.current;
    const initial = first.current;
    first.current = false;
    if (!keep) {
      anchor.current = undefined;
      scrollTop.current = 0;
    }
    if (!el || !list.length) {
      root.scrollTop = 0;
      return;
    }
    const indices = new Map(list.map((g, i) => [`lib-${g.id}`, i]));
    let columns = 1;
    let pitch = 1;
    let rows = 1;
    let previous = '';
    let header = 0;

    function renderWindow(row?: number) {
      const offset = Math.max(0, root.scrollTop - el!.offsetTop);
      const visible = row ?? Math.floor(offset / pitch);
      const count = Math.ceil(root.clientHeight / pitch) + 1;
      const start = Math.max(0, Math.min(rows - 1, visible) - OVERSCAN);
      const end = Math.min(rows, visible + count + OVERSCAN);
      const signature = [start, end, visible, columns, pitch].join('/');
      if (previous === signature) return;
      previous = signature;
      setRange({
        list, criteria, columns, pitch, start: start * columns, end: end * columns, visible: visible * columns,
        top: start * pitch, bottom: (rows - end) * pitch,
      });
    }

    function measure() {
      header = parseFloat(getComputedStyle(root).paddingTop);
      const css = getComputedStyle(el!);
      columns = css.gridTemplateColumns.split(' ').length;
      const card = el!.querySelector<HTMLElement>('.card-slot');
      if (!card) return;
      pitch = parseFloat(getComputedStyle(card).height) + parseFloat(css.rowGap);
      rows = Math.ceil(list.length / columns);
      const active = (document.activeElement as HTMLElement)?.dataset.navKey;
      const key = initial && !previous ? rememberedKey(screen) : active;
      const index = key ? indices.get(key) : undefined;
      if (index !== undefined) renderWindow(Math.floor(index / columns));
      else renderWindow();
    }

    if (!initial) root.scrollTop = scrollTop.current;
    measure();
    const key = anchor.current;
    if (key && windowRange.list !== list) {
      const old = windowRange.list.findIndex(g => `lib-${g.id}` === key);
      const next = indices.get(key) ?? Math.min(old, list.length - 1);
      if (old >= 0) {
        const row = Math.floor(next / columns);
        const delta = row * pitch - Math.floor(old / windowRange.columns) * windowRange.pitch;
        root.scrollTop = Math.max(0, scrollTop.current + delta);
        scrolledFocus.current = `lib-${list[next].id}`;
        renderWindow(row);
      }
    }
    const focus = (event: FocusEvent) => {
      const target = event.target as HTMLElement;
      anchor.current = el.contains(target) ? target.dataset.navKey : undefined;
    };
    document.addEventListener('focusin', focus);
    let measuredWidth = root.clientWidth;
    let measuredHeight = root.clientHeight;
    const observer = new ResizeObserver(() => {
      if (root.clientWidth === measuredWidth && root.clientHeight === measuredHeight) return;
      measuredWidth = root.clientWidth;
      measuredHeight = root.clientHeight;
      const active = document.activeElement as HTMLElement;
      measure();
      if (el.contains(active)) active.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    });
    observer.observe(root);
    const scroll = () => {
      scrollTop.current = root.scrollTop;
      const active = document.activeElement as HTMLElement;
      // Se o mouse afastar o cartão focado da janela renderizada, manter a coluna.
      if (el.contains(active)) {
        const i = indices.get(active.dataset.navKey!);
        const row = Math.ceil((root.scrollTop + header - el.offsetTop) / pitch);
        const nearest = Math.max(0, Math.min(rows - 1, row)) * columns;
        if (i !== undefined) scrolledFocus.current = `lib-${list[Math.min(list.length - 1, nearest + i % columns)].id}`;
      }
      renderWindow();
    };
    root.addEventListener('scroll', scroll, { passive: true });

    const unregister = registerGridMove((key, dir) => {
      const i = indices.get(key);
      if (i === undefined) return;
      if (dir === 'up' && i < columns) return;
      if ((dir === 'left' && i % columns === 0) || (dir === 'right' && i % columns === columns - 1)) return false;
      let next = i + ({ left: -1, right: 1, up: -columns, down: columns })[dir];
      if (dir === 'down' && Math.floor(i / columns) < rows - 1) next = Math.min(next, list.length - 1);
      if (!list[next]) return false;
      const target = `lib-${list[next].id}`;
      if (focusByKey(target)) return true;
      // Repetição rápida do direcional pode ultrapassar a margem já montada.
      flushSync(() => renderWindow(Math.floor(next / columns)));
      return focusByKey(target, false);
    });
    return () => {
      document.removeEventListener('focusin', focus);
      unregister();
      observer.disconnect();
      root.removeEventListener('scroll', scroll);
    };
  }, [list, criteria]);

  useLayoutEffect(() => {
    if (restore.current) {
      const key = rememberedKey(screen);
      const index = list.findIndex((g) => `lib-${g.id}` === key);
      if (index >= 0 && (index < range.start || index >= range.end)) return;
      restore.current = false;
      enterScreen(screen, list[0] ? `lib-${list[0].id}` : 'filter-all');
    } else if (document.activeElement === document.body && !grid.current) {
      focusByKey('filter-all', false);
    } else if (document.activeElement === document.body && grid.current) {
      const key = scrolledFocus.current;
      if (key && windowRange.list !== list) return;
      const target = key && grid.current.querySelector<HTMLElement>(`[data-nav-key="${CSS.escape(key)}"]`);
      if (target) target.focus({ preventScroll: true });
      else focusByKey(`lib-${list[range.start].id}`, false);
    }
    scrolledFocus.current = undefined;
  }, [list, range]);

  return { viewport, grid, range };
}

export function Library({ games, runningId, onOpen, folder, back, showFolders }: {
  games: Game[]; runningId: number; onOpen: (g: Game) => void;
  folder?: Folder; back: () => void; showFolders: () => void;
}) {
  const screen = folder?.id ?? 'library';
  const saved = preferences.get(screen);
  const [filter, setFilter] = useState<Filter>(saved?.filter ?? 'all');
  const [sort, setSort] = useState<Sort>(saved?.sort ?? 'name');
  const [query, setQuery] = useState(saved?.query ?? '');
  const searchRef = useRef<HTMLInputElement>(null);
  const user = useUserData();

  useEffect(() => {
    preferences.set(screen, { filter, sort, query });
  }, [screen, filter, sort, query]);

  const favorites = useMemo(() => new Set(user.favorites), [user.favorites]);
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    let out = games.filter((g) => {
      if (q && !g.name.toLowerCase().includes(q)) return false;
      if (filter === 'recent') return hasPlayed(g);
      if (filter === 'never') return !hasPlayed(g);
      if (filter === 'favorites') return favorites.has(g.id);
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
  }, [games, filter, sort, query, favorites]);

  const { viewport, grid, range } = useVirtualGrid(list, JSON.stringify([filter, sort, query]), screen);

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
    <div className="screen library scroll" ref={viewport}>
      <div className="lib-head">
        <div className="folder-head">
          <h1>{folder?.name ?? 'Biblioteca'}</h1>
          {folder && <FolderActions folder={folder} back={back} />}
        </div>
        <p>
          {games.length} jogos <i>•</i> {games.filter((g) => g.installed).length} instalados <i>•</i>{' '}
          {totalHours.toLocaleString('pt-BR')} horas jogadas
        </p>
      </div>

      <div className="lib-toolbar">
        <div className="segmented glass">
          {!folder && <button data-nav data-nav-key="filter-folders" data-nav-group="filters"
            onClick={showFolders} onMouseEnter={hoverFocus}>Coleções</button>}
          {FILTERS.map(([f, label]) => (
            <button
              key={f}
              data-nav
              data-nav-group="filters"
              data-nav-up={folder ? 'folder-back' : undefined}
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
              data-nav-down={list[0] ? `lib-${list[0].id}` : undefined}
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
        <div className="grid" ref={grid} style={{ paddingTop: range.top, paddingBottom: range.bottom }}>
          {list.slice(range.start, range.end).map((g, offset) => (
            <GameCard
              key={g.id}
              game={g}
              group="grid"
              isDefault={range.start + offset === range.visible}
              navKey={`lib-${g.id}`}
              label
              onOpen={() => onOpen(g)}
              badge={
                <>
                  {runningId === g.appId && <span className="card-live">● Jogando</span>}
                  {favorites.has(g.id) && <span className="card-fav">★</span>}
                </>
              }
            />
          ))}
        </div>
      ) : (
        <p className="empty">{folder && !games.length ? 'Coleção vazia.' + (folder.id.startsWith('folder:') ? ' Abra um jogo na Biblioteca e escolha Coleções para adicioná-lo.' : '') : 'Nenhum jogo com esse filtro.'}</p>
      )}
    </div>
  );
}
