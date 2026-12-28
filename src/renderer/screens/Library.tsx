import { storeNames, type Store } from '../../shared/stores';
import { overscan } from '../lib/appearance';
import { catalogReadOnly } from '../lib/store';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Game, OwnedResult } from '../../shared/types';
import { familyChoices, layouts, matches, noFilters, type FamilyChoice, type Franchise, type Layout } from '../../shared/organization';
import { useOrganization } from '../lib/organization';
import { FilterEditor, SeriesEditor, SeriesMenu } from '../components/Organization';
import { nav } from '../components/Modal';
import { AddGame } from '../components/AddGame';
import { BackgroundButtons, BackgroundPicker, focusBackgroundButton } from '../components/LibraryBackground';
import type { Folder } from '../../shared/collections';
import { FolderActions } from '../components/Folders';
import { GameCard, hoverFocus } from '../components/ui';
import { byRecent, cleanName, playtime } from '../lib/format';
import { onAction } from '../lib/input';
import { enterScreen, focusByKey, registerGridMove, rememberedKey } from '../lib/nav';
import { PROGRESS_LABEL, useUserData } from '../lib/store';

type Filter = 'all' | 'hidden' | 'owned';
export interface Owned { status?: OwnedResult['status']; games: Game[]; reload: () => Promise<void> }
const ownedMessages = {
  'no-key': 'Para listar os jogos da sua conta, adicione a chave da Steam em Configurações.',
  'no-player': 'Abra a Steam e entre na sua conta para ver os jogos que não estão instalados.',
  private: 'Os detalhes dos jogos estão privados no seu perfil da Steam.',
  unavailable: 'Não foi possível consultar a Steam agora.',
};
type Sort = 'name' | 'recent' | 'playtime' | 'sequence';

const SORTS: [Sort, string][] = [
  ['name', 'Nome'],
  ['recent', 'Último jogado'],
  ['playtime', 'Tempo jogado'],
];

// Filtros e busca sobrevivem à troca de tela
const preferences = new Map<string, { filter: Filter; sort: Sort; query: string; store: Store|'all' }>();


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
      const start = Math.max(0, Math.min(rows - 1, visible) - overscan());
      const end = Math.min(rows, visible + count + overscan());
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

export function Library({ games, runningId, onOpen, folder, back, showFolders, series, openSeries, owned, onSettings, onAdded, toast }: {
  owned?: Owned; onSettings: () => void;
  series?: Franchise; openSeries: (id: string) => void;
  games: Game[]; runningId: number | string; onOpen: (g: Game) => void;
  onAdded: (id: string) => void; toast: (t: string, tone?: 'info' | 'ok' | 'warn') => void;
  folder?: Folder; back: () => void; showFolders: () => void;
}) {
  const screen = series?.id ?? folder?.id ?? 'library';
  const { data, hidden, save } = useOrganization();
  const [dialog, setDialog] = useState<'filters' | 'series' | 'edit' | 'add' | 'background'>();
  const close = () => setDialog(undefined);
  useEffect(() => { const open = () => setDialog('series'); window.addEventListener('open-franchises', open); return () => window.removeEventListener('open-franchises', open); }, []);
  const [error, setError] = useState(false);
  const sorts: [Sort, string][] = series ? [['sequence', 'Sequência'], ...SORTS] : SORTS;
  const layout = data.layout;
  async function changeLayout() {
    const options = Object.keys(layouts) as Layout[];
    setError(!await save({ ...data, layout: options[(options.indexOf(layout) + 1) % options.length] }));
  }
  const saved = preferences.get(screen);
  const [filter, setFilter] = useState<Filter>(saved?.filter ?? 'all');
  const [sort, setSort] = useState<Sort>(saved?.sort ?? sorts[0][0]);
  const [query, setQuery] = useState(saved?.query ?? '');
  const searchRef = useRef<HTMLInputElement>(null);
  const user = useUserData();

  const [store,setStore]=useState<Store|'all'>(saved?.store??'all');
  useEffect(() => {
    preferences.set(screen, { filter, sort, query,store });
  }, [screen, filter, sort, query,store]);

  const source = filter === 'hidden' ? hidden : filter === 'owned' && owned ? owned.games : games;
  const stores=[...new Set(source.map(g=>g.source))].sort();
  const storeFilter=store==='all'||stores.includes(store)?store:'all';
  const scope = filter === 'hidden' ? 'hidden' : screen;
  const filters = data.filters[scope] ?? noFilters;
  const active = Object.values(filters).filter(v => v !== 'all').length;
  // O botão só existe para quem tem jogos emprestados; o filtro ligado continua à vista para poder desligar.
  const family = filters.family ?? 'all', shared = family !== 'all' || games.some(g => g.family) || !!owned?.games.some(g => g.family);
  async function changeFamily() {
    const order = Object.keys(familyChoices) as FamilyChoice[], next = order[(order.indexOf(family) + 1) % order.length];
    const { family: _, ...rest } = filters, value = next === 'all' ? rest : { ...rest, family: next }, all = { ...data.filters, [scope]: value };
    if (Object.values(value).every(v => v === 'all')) delete all[scope];
    setError(!await save({ ...data, filters: all }));
  }
  const favorites = useMemo(() => new Set(user.favorites), [user.favorites]);
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = source.filter(g => (storeFilter==='all'||g.source===storeFilter) &&
      (!q || g.name.toLowerCase().includes(q) || g.originalName?.toLowerCase().includes(q)) &&
      matches(g, filters, user, favorites.has(g.id)));
    if (sort === 'sequence') return out;
    out.sort(
      sort === 'recent'
        ? byRecent
        : sort === 'playtime'
          ? (a, b) => b.playtimeMin - a.playtimeMin
          : (a, b) => cleanName(a.name).localeCompare(cleanName(b.name), 'pt-BR'),
    );
    return out;
  }, [source, filters, sort, query, favorites, user,storeFilter]);

  const { viewport, grid, range } = useVirtualGrid(list, JSON.stringify([filter, filters, sort, query, layout,storeFilter]), screen);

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

  const installed = list.filter(g => g.installed).length;
  const totalHours = Math.round(list.reduce((s, g) => s + g.playtimeMin, 0) / 60);
  const nextSort = () => {
    const i = sorts.findIndex(([s]) => s === sort);
    setSort(sorts[(i + 1) % sorts.length][0]);
  };

  return (
    <div className="screen library scroll" ref={viewport}>
      {dialog === 'filters' && <FilterEditor scope={scope} close={close} />}
      {dialog === 'add' && <AddGame close={close} added={id => { close(); onAdded(id); }} toast={toast} />}
      {dialog === 'background' && <BackgroundPicker toast={toast} close={() => { close(); focusBackgroundButton(); }} />}
      {dialog === 'series' && <SeriesMenu open={openSeries} close={close} toast={toast} />}
      {dialog === 'edit' && <SeriesEditor existing={series} close={close} deleted={back} />}
      <div className="lib-head">
        <div className="folder-head">
          <h1>{series?.name ?? folder?.name ?? 'Biblioteca'}</h1>
          {series && <>
            <button className="btn-ghost" {...nav('folder-back')} onClick={back}>Voltar</button>
            <button className="btn-ghost" disabled={catalogReadOnly} {...nav('series-edit')} onClick={() => setDialog('edit')}>Editar franquia</button>
          </>}
          {!folder && !series && <BackgroundButtons open={() => setDialog('background')} toast={toast} />}
          {!folder && !series && <button className="btn-ghost" disabled={catalogReadOnly} {...nav('add-game')} data-nav-down="filter-all" onClick={() => setDialog('add')}>＋ Adicionar jogo</button>}
          {folder && <FolderActions folder={folder} back={back} />}
        </div>
        <p>
          {list.length} {list.length === 1 ? 'jogo' : 'jogos'} <i>•</i> {installed} {installed === 1 ? 'instalado' : 'instalados'} <i>•</i>{' '}
          {totalHours.toLocaleString('pt-BR')} {totalHours === 1 ? 'hora jogada' : 'horas jogadas'}
        </p>
      </div>

      {error && <p role="alert">Não foi possível salvar o layout.</p>}
      <div className="lib-toolbar">
        <div className="segmented glass">
          <button {...nav('filter-all')} data-nav-group="filters" data-nav-up={folder || series ? 'folder-back' : undefined}
            className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>{owned ? 'Neste PC' : 'Todos'}</button>
          {!folder && !series && <>
            {owned && <button {...nav('filter-owned')} data-nav-group="filters" className={filter === 'owned' ? 'active' : ''}
              onClick={() => setFilter('owned')}>Não instalados{owned.games.length > 0 && <small> {owned.games.length}</small>}</button>}
            <button {...nav('filter-folders')} data-nav-group="filters" onClick={showFolders}>Coleções</button>
            <button {...nav('series-menu')} data-nav-group="filters" onClick={() => setDialog('series')}>Franquias</button>
            <button {...nav('filter-hidden')} data-nav-group="filters" className={filter === 'hidden' ? 'active' : ''}
              onClick={() => setFilter('hidden')}>Ocultos</button>
          </>}
        </div>
        <div className="toolbar-right">
          {stores.some(s=>s!=='steam')&&<button className="select glass" {...nav('filter-store')}
            onClick={()=>{const sequence:('all'|Store)[]=['all',...stores];setStore(sequence[(sequence.indexOf(storeFilter)+1)%sequence.length]);}}>
            Loja · {storeFilter==='all'?'Todas':storeNames[storeFilter]}</button>}
          {shared && <button className="select glass" disabled={catalogReadOnly} {...nav('filter-family')} onClick={() => void changeFamily()}>Família <b>{familyChoices[family]}</b></button>}
          <button className="select glass" disabled={catalogReadOnly} {...nav('filters')} onClick={() => setDialog('filters')}>
            Filtros{active > 0 && <b>({active})</b>}
          </button>
          <button className="select glass" disabled={catalogReadOnly} {...nav('layout')} onClick={changeLayout}>Layout <b>{layouts[layout]}</b></button>
          <button className="select glass" data-nav data-nav-key="sort" onClick={nextSort} onMouseEnter={hoverFocus}>
            Ordem <b>{sorts.find(([s]) => s === sort)![1]}</b>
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
        <div className={'grid grid-' + layout} ref={grid} style={{ paddingTop: range.top, paddingBottom: range.bottom }}>
          {list.slice(range.start, range.end).map((g, offset) => (
            <GameCard
              key={layout + g.id}
              game={g}
              group="grid"
              isDefault={range.start + offset === range.visible}
              navKey={`lib-${g.id}`}
              label={layout !== 'list'}
              wide={layout !== 'vertical'}
              details={layout === 'list' && <span className="row-details">
                <strong>{cleanName(g.name)}</strong>
                <span>{g.installed ? 'Instalado' : g.download === undefined ? 'Não instalado' : `Baixando ${g.download}%`}</span>
                <span>{user.progress[g.id] ? PROGRESS_LABEL[user.progress[g.id]] : 'Não definido'}</span>
                <span>{playtime(g)}</span>
              </span>}
              onOpen={() => onOpen(g)}
              badge={
                <>
                  {g.source!=='steam'&&<span className="card-store">{storeNames[g.source]}</span>}
                  {runningId === (g.source==='steam'?g.appId:g.id) && <span className="card-live">● Jogando</span>}
                  {favorites.has(g.id) && <span className="card-fav">★</span>}
                </>
              }
            />
          ))}
        </div>
      ) : (
        <p className="empty">{filter === 'owned' && owned && !owned.games.length ? <>
          {!owned.status ? 'Consultando a Steam…' : owned.status === 'ok' ? 'Todos os jogos da sua conta já estão neste PC.' : ownedMessages[owned.status]}
          {owned.status === 'no-key' ? <button className="btn-ghost" {...nav('owned-settings')} onClick={onSettings}>Abrir Configurações</button>
            : owned.status && <button className="btn-ghost" {...nav('owned-reload')} onClick={() => void owned.reload()}>Consultar de novo</button>}
        </> : series && !games.length ? 'Franquia vazia. Use Editar franquia para escolher jogos.' :
          filter === 'hidden' && !hidden.length ? 'Nenhum jogo oculto.' : folder && !games.length ? 'Coleção vazia.' + (folder.id.startsWith('folder:') ? ' Abra um jogo na Biblioteca e escolha Coleções para adicioná-lo.' : '') : 'Nenhum jogo com esse filtro.'}</p>
      )}
    </div>
  );
}
