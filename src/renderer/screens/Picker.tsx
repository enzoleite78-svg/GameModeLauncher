// Vitrine de jogos do Retrô e do PC: fundo do jogo em tela cheia, logo, barra de filtros e a fileira de caixas.
// Dois desenhos com a mesma lógica: 'classic' (v1.3) e 'vitrine' (v1.4). Só as caixas próximas da seleção são montadas.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { nav } from '../components/Modal';
import { CardCloud, CloudChip } from '../components/CloudSaves';
import { DriveBadge } from '../components/DriveGame';
import { InstallCover } from '../components/WiiU';
import { useDriveCover } from '../lib/driveRoms';
import type { WiiUGame } from '../../shared/wiiu';
import { Glyph } from '../components/ui';
import { onAction } from '../lib/input';
import { enterScreen, focusByKey, registerGridMove } from '../lib/nav';
import { sfx } from '../lib/sound';
import { boxPose } from '../lib/boxPose';
import { boxShape } from '../lib/boxShape';
import './retroPicker.css';

export interface PickerFilter { id: string; name: string; count: number }
/** O que a tela mostra de um jogo. Calculado só para as caixas à vista. */
export interface PickerView {
  title: string; platform: string; hue: number; cover?: string; media?: string; spine?: string; back?: string;
  /** Console que dá o formato da caixa. */
  shape?: string;
  hero?: string; logo?: string; facts: string[]; desc?: string; favorite?: boolean; missing?: string; badge?: string;
  /** Id do jogo na nuvem, para o selo. */
  cloud?: string;
  /** Wii U: falta instalar uma atualização ou DLC. */
  install?: WiiUGame;
  /** Jogo do Google Drive que ainda não está neste PC. */
  drive?: string;
}
// A escolha sobrevive à troca de tela, separada por modo.
const memories = new Map<string, { filter: string; game: string; grid: boolean }>();
const memoryOf = (kind: string, filter: string) => memories.get(kind) ?? memories.set(kind, { filter, game: '', grid: false }).get(kind)!;
const NEAR = 9;

/** A capa de um jogo do Drive é procurada na hora: passar rápido por centenas deles não pede uma para cada. */
function useCover(view: PickerView) {
  const [still, setStill] = useState(!view.drive);
  useEffect(() => { if (still) return; const t = setTimeout(() => setStill(true), 250); return () => clearTimeout(t); }, [still]);
  const found = useDriveCover(view.drive && still ? view.cover : undefined);
  return view.drive ? found : view.cover;
}

/** Caixa em 3D com as seis faces, no molde do BoxShelf (GPL-3.0). A proporção vem da própria capa. */
function Case({ view }: { view: PickerView }) {
  const [bad, setBad] = useState<string[]>([]);
  const [ratio, setRatio] = useState<number>();
  const shape = boxShape(view.shape ?? 'pc');
  const fail = (url: string) => setBad(list => [...list, url]);
  const art = (url?: string) => url && !bad.includes(url) ? url : undefined;
  const cover = art(useCover(view)), back = art(view.back), spine = art(view.spine);
  const side = spine ? <img src={spine} alt="" draggable={false} onError={() => fail(spine)} /> : <><em>{shape.label}</em><b>{view.title}</b></>;
  return <span className="rp-box" style={{ '--ratio': cover && ratio || shape.ratio, '--depth': shape.depth, '--edge': shape.edge, '--case': shape.color, '--side': shape.side,
    '--ink': shape.ink, '--band': shape.band, '--band-ink': shape.bandInk } as CSSProperties}>
    {view.media && <img className="rp-media" src={view.media} alt="" loading="lazy" />}
    <i className="rp-shadow" />
    <span className="rp-case">
      <span className="rp-face is-front">{cover ? <img className="rp-cover" src={cover} alt="" draggable={false} onError={() => fail(cover)}
        onLoad={e => { const { naturalWidth: w, naturalHeight: h } = e.currentTarget; if (w && h) setRatio(Math.max(.5, Math.min(1.5, w / h))); }} />
        : <span className="rp-blank"><small>{view.platform}</small><b>{view.title}</b></span>}<i className="rp-sheen" />{view.install && <InstallCover cover={cover} game={view.install} />}{view.cloud && <CardCloud id={view.cloud} />}{view.drive && <DriveBadge id={view.drive} />}</span>
      <span className="rp-face is-back">{back ? <img src={back} alt="" loading="lazy" draggable={false} onError={() => fail(back)} />
        : <span className="rp-blurb"><b>{view.title}</b><span>{view.desc ?? view.facts.slice(1).join(' · ')}</span><small>{view.platform}</small></span>}</span>
      <span className="rp-face is-spine">{side}</span>
      {/* A lombada fica só na esquerda. Do outro lado o estojo abre; caixa de papelão (borda fina) é lisa. */}
      <span className={'rp-face is-open' + (shape.edge > .012 ? '' : ' is-card')} />
      <span className="rp-face is-top" />
      <span className="rp-face is-bottom" />
    </span>
    {view.badge && <em className="rp-badge">{view.badge}</em>}
  </span>;
}

function Box({ view }: { view: PickerView }) {
  const [bad, setBad] = useState(''), cover = useCover(view);
  return <span className="rp-box">
    {view.media && <img className="rp-media" src={view.media} alt="" loading="lazy" />}
    <span className="rp-case">
      {cover && bad !== cover ? <img className="rp-cover" src={cover} alt="" draggable={false} onError={() => setBad(cover)} />
        : <span className="rp-blank"><small>{view.platform}</small><b>{view.title}</b></span>}
      {view.cloud && <CardCloud id={view.cloud} />}{view.drive && <DriveBadge id={view.drive} />}
      {view.install && <InstallCover cover={bad !== view.cover ? view.cover : undefined} game={view.install} />}
    </span>
    {view.badge && <em className="rp-badge">{view.badge}</em>}
  </span>;
}

function Title({ view }: { view: PickerView }) {
  const [bad, setBad] = useState('');
  return view.logo && bad !== view.logo ? <img src={view.logo} alt={view.title} onError={() => setBad(view.logo!)} /> : <span className="rp-name">{view.title}</span>;
}

/** Fila que rola para os lados. As pontas só esmaecem quando ainda há o que ver, e a roda do mouse também anda. */
function Strip({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const look = () => {
    const el = ref.current;
    if (!el) return;
    el.toggleAttribute('data-before', el.scrollLeft > 4);
    el.toggleAttribute('data-after', el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };
  useLayoutEffect(look);
  useEffect(() => { const o = new ResizeObserver(look); o.observe(ref.current!); return () => o.disconnect(); }, []);
  return <div {...rest} className={'rp-strip ' + className} ref={ref} onScroll={look}
    onWheel={e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollBy({ left: e.deltaY }); }}>{children}</div>;
}

export function Picker<T extends { id: string }>({ kind, layout, filters, select, view, open, extra, extraLabel, favorite, active, onFilter, tools, flat = false, size = 'medium', became, start, scope = kind }: {
  kind: 'pc' | 'retro'; layout: 'classic' | 'vitrine'; filters: PickerFilter[];
  /** Jogos do filtro, já em ordem. A referência só pode mudar quando os dados mudam. */
  select: (filter: string) => T[]; view: (item: T) => PickerView;
  open: (id: string) => void; extra: (id: string) => void; extraLabel: string; favorite: (id: string) => void;
  active: boolean; onFilter?: (id: string) => void; tools?: ReactNode;
  /** Capas planas, sem lombada nem perspectiva. */
  flat?: boolean;
  /** Tamanho das caixas. */
  size?: 'small' | 'medium' | 'large';
  /** O item que tomou o lugar de outro, como o jogo que acabou de ser instalado. */
  became?: (id: string) => string | undefined;
  /** Filtro de abertura; sem ele, vale o primeiro. */
  start?: string;
  /** Lembrança própria do filtro e do jogo, para uma visita que não mexe na da tela. */
  scope?: string;
}) {
  const first = start ?? filters[0]?.id ?? '';
  const memory = memoryOf(scope, first);
  const [filter, setFilter] = useState(memory.filter);
  const [grid, setGrid] = useState(memory.grid);
  const current = filters.some(f => f.id === filter) ? filter : first;
  const list = useMemo(() => select(current), [select, current]);
  const [selected, setSelected] = useState(memory.game);
  // O escolhido saiu da lista: vale quem tomou o lugar dele ou, no mesmo filtro, o vizinho.
  const place = useRef({ filter: current, index: 0 });
  const spot = list.findIndex(g => g.id === selected), heir = spot < 0 ? became?.(selected) : undefined, next = heir ? list.findIndex(g => g.id === heir) : spot;
  const index = next >= 0 ? next : place.current.filter === current ? Math.max(0, Math.min(place.current.index, list.length - 1)) : 0;
  place.current = { filter: current, index };
  const game = list[index];
  const root = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const columns = useRef(6);
  memory.filter = current; memory.grid = grid; if (game) memory.game = game.id;
  const vitrine = layout === 'vitrine';
  // Na grade do Clássico as capas ficam planas, para caberem mais.
  const solid = !flat && (vitrine || !grid);
  const hasGames = !!game;
  // Se quem saiu tinha o foco, ele passa para quem ficou.
  useLayoutEffect(() => { if (active && game && spot < 0 && document.activeElement === document.body) focusByKey('rp-' + game.id, false); }, [game?.id, active]);
  useEffect(() => { if (solid && active && hasGames) return boxPose(root.current!); }, [solid, active, hasGames]);

  useLayoutEffect(() => { enterScreen(kind === 'pc' ? 'home' : 'retro-picker', game ? 'rp-' + game.id : 'rp-filter-' + current); }, []);
  useEffect(() => { onFilter?.(current); }, [current]);

  function choose(id: string) {
    if (id === current) return;
    const focused = document.activeElement?.closest('.rp-row');
    setFilter(id);
    requestAnimationFrame(() => {
      document.querySelector('.rp-filters [aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
      if (focused) focusByKey('rp-' + memory.game, false) || focusByKey('rp-filter-' + id, false);
    });
  }
  const latest = useRef({ choose, current, filters, game, extra, favorite });
  latest.current = { choose, current, filters, game, extra, favorite };
  useLayoutEffect(() => {
    if (!active) return;
    return onAction(a => {
      if (document.querySelector('dialog[open], [data-nav-layer]')) return false;
      const now = latest.current;
      if ((a === 'lb' || a === 'rb') && root.current?.contains(document.activeElement)) {
        const next = now.filters[now.filters.findIndex(f => f.id === now.current) + (a === 'rb' ? 1 : -1)];
        // Na ponta esquerda, LB segue para as abas do launcher.
        if (!next) return a === 'rb';
        sfx.tab(); now.choose(next.id);
        return true;
      }
      const inRow = !!document.activeElement?.closest('.rp-row');
      if (a === 'x' && inRow && now.game) { sfx.accept(); now.extra(now.game.id); return true; }
      if (a === 'y' && inRow && now.game) { now.favorite(now.game.id); return true; }
      return false;
    });
  }, [active]);

  // Direcional dentro da fileira ou da grade, inclusive além das caixas já montadas.
  useLayoutEffect(() => registerGridMove((key, dir) => {
    const at = list.findIndex(g => 'rp-' + g.id === key);
    if (at < 0) return;
    const step = grid ? { left: -1, right: 1, up: -columns.current, down: columns.current }[dir] : { left: -1, right: 1, up: 0, down: 0 }[dir];
    // Na Vitrine, à esquerda da primeira caixa fica a barra lateral.
    if (vitrine && document.documentElement.hasAttribute('data-rail') && dir === 'left' && (grid ? at % columns.current === 0 : at === 0)) return focusByKey('mode-' + kind);
    if (!step || dir === 'up' && at + step < 0) return dir === 'down' ? false : undefined;
    if (grid && dir === 'left' && at % columns.current === 0) return false;
    const last = grid && dir === 'down' && Math.floor(at / columns.current) < Math.floor((list.length - 1) / columns.current);
    const target = list[last ? Math.min(at + step, list.length - 1) : at + step];
    if (!target) return false;
    flushSync(() => setSelected(target.id));
    return focusByKey('rp-' + target.id);
  }), [list, grid, vitrine]);

  // Na grade a rolagem acompanha a linha selecionada; na fileira, a faixa inteira desliza.
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      columns.current = grid ? Math.max(2, Math.floor((el.clientWidth + rem) / ((kind === 'retro' ? { small: 11, medium: 14, large: 19 }[size] : 11) * rem))) : 1;
      el.style.setProperty('--cols', String(columns.current));
      setTick(n => n + 1);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, [grid, !!game, size]);
  const [, setTick] = useState(0);
  const cols = columns.current;
  const line = Math.floor(index / cols);
  const from = grid ? Math.max(0, (line - 3) * cols) : Math.max(0, index - NEAR);
  const to = grid ? (line + 5) * cols : index + NEAR + 1;
  // Na Vitrine a caixa escolhida fica no meio, com as anteriores à vista.
  const at = grid ? line : solid ? index : vitrine ? Math.max(0, index - 2) : index;

  // O fundo só troca quando a pessoa para um instante: passar rápido não decodifica dezenas de imagens.
  const now = game && view(game);
  const backdrop = now?.hero ?? now?.cover;
  const [shown, setShown] = useState({ url: backdrop, soft: !now?.hero, back: now?.cover });
  useEffect(() => {
    const t = setTimeout(() => setShown({ url: backdrop, soft: !now?.hero, back: now?.cover }), 160);
    return () => clearTimeout(t);
  }, [backdrop]);

  const tabs = <Strip className="rp-filters" role="tablist" aria-label="Filtros">
    {filters.map(f => <button key={f.id} role="tab" {...nav('rp-filter-' + f.id)} data-nav-group="rp-filters" aria-current={f.id === current ? 'page' : undefined}
      onClick={() => choose(f.id)}>{f.name} <small>{f.count}</small></button>)}
  </Strip>;
  const changeGrid = () => { setGrid(!grid); requestAnimationFrame(() => focusByKey('rp-view', false)); };
  return <div className={`retro-picker is-${layout} kind-${kind}` + (grid ? ' is-grid' : '') + (solid ? ' is-solid' : ' is-flat') + ` box-${size}`} ref={root} style={{ '--hue': now?.hue ?? 210 } as CSSProperties}>
    <div className="rp-backdrop" aria-hidden="true">
      {shown.url && <img key={shown.url} className={shown.soft ? 'soft' : ''} src={shown.url} alt=""
        onError={() => setShown(s => s.back && s.back !== s.url ? { url: s.back, soft: true, back: undefined } : { ...s, url: undefined })} />}
    </div>
    <div className="rp-bar" data-nav-line>
      {vitrine ? <><div className="rp-pill"><Glyph action="lb" />{tabs}<Glyph action="rb" /></div><Strip className="rp-tools">
        {game && <button {...nav('rp-extra')} data-nav-group="rp-tools" className="rp-extra" onClick={() => extra(game.id)}><Glyph action="x" /> {extraLabel}</button>}
        <button {...nav('rp-view')} data-nav-group="rp-tools" className="rp-round" aria-label={grid ? 'Ver em fileira' : 'Ver em grade'} onClick={changeGrid}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={grid ? 'M3 7h5v10H3zM10 5h5v14h-5zM17 7h4v10h-4z' : 'M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4zM4 16h4v4H4zM10 16h4v4h-4zM16 16h4v4h-4z'} /></svg></button>{tools}</Strip></>
        : <>{tabs}<Strip className="rp-tools"><button {...nav('rp-view')} data-nav-group="rp-tools" onClick={changeGrid}>{grid ? 'Fileira' : 'Grade'}</button>{tools}</Strip></>}
    </div>
    {!game || !now ? <p className="rp-empty">Nenhum jogo aqui ainda.</p> : <>
      <div className="rp-info">
        <h1 key={game.id}><Title view={now} /></h1>
        <p className="rp-facts">{now.favorite && <span aria-label="Favorito">★</span>}{now.facts.map((f, i) => <span key={i}>{f}</span>)}{now.cloud && <CloudChip id={now.cloud} />}{now.missing && <span className="danger">{now.missing}</span>}</p>
        {!grid && !vitrine && now.desc && <div className="rp-about"><p className="rp-desc">{now.desc}</p></div>}
      </div>
      <div className="rp-view" ref={row}>
        <div className="rp-row" style={{ '--at': at, '--lines': Math.ceil(list.length / cols) } as CSSProperties}>
          {list.slice(from, to).map((g, i) => {
            const n = from + i, v = n === index ? now : view(g);
            return <button key={g.id} className="rp-item" data-nav data-nav-group="grid" data-nav-key={'rp-' + g.id} aria-label={v.title}
              aria-current={n === index || undefined} style={{ '--i': grid ? n % cols : n, '--row': grid ? Math.floor(n / cols) : 0, '--hue': v.hue, zIndex: solid && !grid ? 50 - Math.abs(n - index) : undefined } as CSSProperties}
              onFocus={() => setSelected(g.id)} onClick={() => { if (g.id !== game.id) setSelected(g.id); open(g.id); }}>
              {solid ? <Case view={v} /> : <Box view={v} />}<small>{v.title}</small>
            </button>;
          })}
        </div>
      </div>
      <p className="rp-count">{index + 1} de {list.length}</p>
    </>}
  </div>;
}
