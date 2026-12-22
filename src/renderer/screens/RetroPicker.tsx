// Seletor de jogos do Retrô (v1.3): fundo do jogo em tela cheia, logo grande, barra de consoles e a fileira de caixas.
// O Museu (estante 3D) abre pelo botão "Museu". Só as caixas próximas da seleção são montadas, então a lista pode ser grande.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { SYSTEMS, displayTitle, retroArtUrl, systemById, type RetroData, type RetroGame } from '../../shared/retro';
import type { ConsoleSound } from '../lib/consoleSound';
import { nav } from '../components/Modal';
import { onAction } from '../lib/input';
import { enterScreen, focusByKey, registerGridMove } from '../lib/nav';
import { sfx } from '../lib/sound';
import './retroPicker.css';

type Filter = string; // 'all' | 'fav' | id do console
// A escolha sobrevive à troca de tela.
const memory = { filter: 'all' as Filter, game: '', grid: false };
const NEAR = 9;

export const coverUrl = (data: RetroData, g: RetroGame) => retroArtUrl(data, g.id, 'front') ??
  (g.cover && !data.artHidden?.[g.id]?.includes('front') ? `gameimg://retro/${g.id}/cover?v=${g.mtime}` : undefined);

function Box({ game, data }: { game: RetroGame; data: RetroData }) {
  const cover = coverUrl(data, game), media = retroArtUrl(data, game.id, 'media');
  const [bad, setBad] = useState('');
  return <span className="rp-box">
    {media && <img className="rp-media" src={media} alt="" loading="lazy" />}
    {cover && bad !== cover ? <img className="rp-cover" src={cover} alt="" draggable={false} onError={() => setBad(cover)} />
      : <span className="rp-blank"><small>{systemById(game.system)?.name}</small><b>{game.title}</b></span>}
  </span>;
}

export function RetroPicker({ games, data, open, details, favorite, museum, active, consoleSound }: {
  games: RetroGame[]; data: RetroData; open: (id: string) => void; details: (id: string) => void; favorite: (id: string) => void;
  /** Ausente quando a estante 3D não está disponível. */
  museum?: () => void; active: boolean; consoleSound: ConsoleSound;
}) {
  const fav = (g: RetroGame) => !!data.play[g.id]?.favorite;
  const filters = useMemo(() => [
    { id: 'all', name: 'Todos', count: games.length },
    ...(games.some(fav) ? [{ id: 'fav', name: 'Favoritos', count: games.filter(fav).length }] : []),
    ...SYSTEMS.flatMap(s => { const count = games.filter(g => g.system === s.id).length; return count ? [{ id: s.id, name: s.name, count }] : []; }),
  ], [games, data.play]);
  const [filter, setFilter] = useState(memory.filter);
  const [grid, setGrid] = useState(memory.grid);
  const current = filters.some(f => f.id === filter) ? filter : 'all';
  const list = useMemo(() => games.filter(g => current === 'all' || (current === 'fav' ? fav(g) : g.system === current))
    .sort((a, b) => a.title.localeCompare(b.title, 'pt-BR', { numeric: true })), [games, current, data.play]);
  const [selected, setSelected] = useState(memory.game);
  const index = Math.max(0, list.findIndex(g => g.id === selected));
  const game = list[index];
  const root = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const columns = useRef(6);
  memory.filter = current; memory.grid = grid; if (game) memory.game = game.id;

  useLayoutEffect(() => { enterScreen('retro-picker', game && 'rp-' + game.id); }, []);
  // Entrar em um console toca o som dele; "Todos" e "Favoritos" não têm som.
  useEffect(() => { consoleSound.enter(systemById(current) ? current : null, !!data.consoleSounds?.[current]); }, [current]);

  function choose(id: Filter) {
    if (id === current) return;
    const focused = document.activeElement?.closest('.rp-row');
    setFilter(id);
    requestAnimationFrame(() => {
      document.querySelector('.rp-filters [aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
      if (focused) focusByKey('rp-' + memory.game, false);
    });
  }
  const latest = useRef({ choose, current, filters, game, details, favorite });
  latest.current = { choose, current, filters, game, details, favorite };
  useLayoutEffect(() => {
    if (!active) return;
    return onAction(a => {
      if (document.querySelector('dialog[open]')) return false;
      const now = latest.current;
      if ((a === 'lb' || a === 'rb') && root.current?.contains(document.activeElement)) {
        const next = now.filters[now.filters.findIndex(f => f.id === now.current) + (a === 'rb' ? 1 : -1)];
        // Na ponta esquerda, LB segue para as abas do launcher.
        if (!next) return a === 'rb';
        sfx.tab(); now.choose(next.id);
        return true;
      }
      const inRow = !!document.activeElement?.closest('.rp-row');
      if (a === 'x' && inRow && now.game) { sfx.accept(); now.details(now.game.id); return true; }
      if (a === 'y' && inRow && now.game) { now.favorite(now.game.id); return true; }
      return false;
    });
  }, [active]);

  // Direcional dentro da fileira ou da grade, inclusive além das caixas já montadas.
  useLayoutEffect(() => registerGridMove((key, dir) => {
    const at = list.findIndex(g => 'rp-' + g.id === key);
    if (at < 0) return;
    const step = grid ? { left: -1, right: 1, up: -columns.current, down: columns.current }[dir] : { left: -1, right: 1, up: 0, down: 0 }[dir];
    if (!step || dir === 'up' && at + step < 0) return dir === 'down' ? false : undefined;
    if (grid && dir === 'left' && at % columns.current === 0) return false;
    const last = grid && dir === 'down' && Math.floor(at / columns.current) < Math.floor((list.length - 1) / columns.current);
    const target = list[last ? Math.min(at + step, list.length - 1) : at + step];
    if (!target) return false;
    flushSync(() => setSelected(target.id));
    return focusByKey('rp-' + target.id);
  }), [list, grid]);

  // Na grade a rolagem acompanha a linha selecionada; na fileira, a faixa inteira desliza.
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const measure = () => {
      const size = parseFloat(getComputedStyle(document.documentElement).fontSize);
      columns.current = grid ? Math.max(2, Math.floor((el.clientWidth + size) / (11 * size))) : 1;
      el.style.setProperty('--cols', String(columns.current));
      setTick(n => n + 1);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, [grid]);
  const [, setTick] = useState(0);
  const cols = columns.current;
  const line = Math.floor(index / cols);
  const from = grid ? Math.max(0, (line - 3) * cols) : Math.max(0, index - NEAR);
  const to = grid ? (line + 5) * cols : index + NEAR + 1;

  // O fundo só troca quando a pessoa para um instante: passar rápido não decodifica dezenas de imagens.
  const hero = game && (retroArtUrl(data, game.id, 'hero') ?? retroArtUrl(data, game.id, 'shot'));
  const backdrop = hero ?? (game && coverUrl(data, game));
  const [shown, setShown] = useState({ url: backdrop, soft: !hero });
  useEffect(() => {
    const t = setTimeout(() => setShown({ url: backdrop, soft: !hero }), 160);
    return () => clearTimeout(t);
  }, [backdrop, hero]);

  if (!game) return null;
  const sys = systemById(game.system)!, meta = data.meta?.[game.id], logo = retroArtUrl(data, game.id, 'logo');
  const played = data.play[game.id]?.sessions.reduce((n, s) => n + s.durationMs, 0) ?? 0;
  const facts = [sys.name, meta?.year, meta?.genre, game.tags[0], played ? played >= 36e5 ? `${(played / 36e5).toFixed(1).replace('.', ',')} h jogadas` : `${Math.max(1, Math.round(played / 6e4))} min jogados` : null].filter(Boolean);
  return <div className={'retro-picker' + (grid ? ' is-grid' : '')} ref={root} style={{ '--hue': sys.hue } as CSSProperties}>
    <div className="rp-backdrop" aria-hidden="true">
      {shown.url && <img key={shown.url} className={shown.soft ? 'soft' : ''} src={shown.url} alt="" />}
    </div>
    <div className="rp-bar">
      <div className="rp-filters" role="tablist" aria-label="Consoles">
        {filters.map(f => <button key={f.id} role="tab" {...nav('rp-filter-' + f.id)} data-nav-group="rp-filters" aria-current={f.id === current ? 'page' : undefined}
          onClick={() => choose(f.id)}>{f.name} <small>{f.count}</small></button>)}
      </div>
      <button {...nav('rp-view')} data-nav-group="rp-tools" onClick={() => { setGrid(!grid); requestAnimationFrame(() => focusByKey('rp-view', false)); }}>{grid ? 'Fileira' : 'Grade'}</button>
      {museum && <button {...nav('rp-museum')} data-nav-group="rp-tools" className="rp-museum" onClick={museum}>Museu</button>}
    </div>
    <div className="rp-info">
      <h1 key={game.id}>{logo ? <img src={logo} alt={game.title} /> : game.title}</h1>
      <p className="rp-facts">{fav(game) && <span aria-label="Favorito">★</span>}{facts.map((f, i) => <span key={i}>{f}</span>)}{game.missing && <span className="danger">Arquivo indisponível agora</span>}</p>
      {!grid && meta?.desc && <p className="rp-desc">{meta.desc}</p>}
    </div>
    <div className="rp-view" ref={row}>
      <div className="rp-row" style={{ '--at': grid ? line : index, '--lines': Math.ceil(list.length / cols) } as CSSProperties}>
        {list.slice(from, to).map((g, i) => {
          const at = from + i;
          return <button key={g.id} className="rp-item" data-nav data-nav-group="grid" data-nav-key={'rp-' + g.id} aria-label={g.title}
            aria-current={at === index || undefined} style={{ '--i': grid ? at % cols : at, '--row': grid ? Math.floor(at / cols) : 0, '--hue': systemById(g.system)?.hue } as CSSProperties}
            onFocus={() => setSelected(g.id)} onClick={() => { if (g.id !== game.id) setSelected(g.id); open(g.id); }}>
            <Box game={g} data={data} /><small>{g.title}</small>
          </button>;
        })}
      </div>
    </div>
    <p className="rp-count">{index + 1} de {list.length}</p>
  </div>;
}
