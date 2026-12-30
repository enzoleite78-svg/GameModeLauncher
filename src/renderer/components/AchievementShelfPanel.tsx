import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { AchievementShelf, ShelfEntry, ShelfGame, ShelfRefresh, ShelfSource } from '../../shared/achievementShelf';
import { raAccountProblem, raProblems } from '../../shared/retroAchievements';
import { focusByKey, registerGridMove } from '../lib/nav';
import { catalogReadOnly } from '../lib/store';
import { Modal, nav } from './Modal';
import { AccountEditor } from './RetroAchievements';
import './achievementShelf.css';

const sources = { steam: 'Steam', ra: 'RetroAchievements', rpcs3: 'PS3 (RPCS3)' };
const tabs = { all: 'Tudo', ...sources };
const setup = {
  steam: 'Informe sua chave da Steam Web API nas Configurações.',
  ra: 'Falta informar sua conta aqui no launcher. Entrar na conta pelo emulador não basta.',
  rpcs3: 'Cadastre o RPCS3 em Consoles, Emuladores e Jogos → Emuladores.',
};
/** Por que a aba está vazia, quando não há erro. */
const none = {
  all: 'Nenhuma conquista por aqui ainda.',
  steam: 'Abra a página de um jogo da Steam para trazer as conquistas dele.',
  ra: 'Nenhuma conquista salva neste PC ainda.',
  rpcs3: 'Nenhum troféu encontrado no RPCS3.',
};
const grades = { bronze: 'Bronze', silver: 'Prata', gold: 'Ouro', platinum: 'Platina' };
const orders = ['Mais recentes', 'Mais perto de 100%', 'Nome'];
const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' });

function Artwork({ url, title }: { url: string | null; title: string }) {
  const [failed, setFailed] = useState(false);
  return url && !failed ? <img src={url} alt="" loading="lazy" onError={() => setFailed(true)} /> :
    <span aria-hidden="true" className="award-initial">{title.slice(0, 1)}</span>;
}

// Mede a altura real após mudanças de escala ou orientação. Só monta a área visível e duas linhas extras por lado.
function Cards({ games, open }: { games: ShelfGame[]; open: (game: ShelfGame) => void }) {
  const viewport = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ start: 0, end: 18, pitch: 0, columns: 1 });
  useLayoutEffect(() => {
    const root = viewport.current!;
    const container = grid.current!;
    let columns = 1;
    let pitch = 1;
    const update = () => {
      const first = Math.max(0, Math.floor(root.scrollTop / pitch) - 2);
      const start = first * columns;
      const end = start + (Math.ceil(root.clientHeight / pitch) + 5) * columns;
      setRange(old => old.start === start && old.end === end && old.pitch === pitch && old.columns === columns
        ? old : { start, end, pitch, columns });
    };
    function measure() {
      const css = getComputedStyle(container);
      columns = css.gridTemplateColumns.split(' ').length;
      pitch = parseFloat(css.gridAutoRows) + parseFloat(css.rowGap);
      const active = (document.activeElement as HTMLElement)?.dataset.navKey;
      if (active?.startsWith('award-game-')) root.scrollTop = Math.floor(Number(active.slice(11)) / columns) * pitch;
      update();
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    root.addEventListener('scroll', update, { passive: true });
    const unregister = registerGridMove((key, dir) => {
      if (!key.startsWith('award-game-')) return;
      const i = Number(key.slice(11));
      if (dir === 'up' && i < columns) return focusByKey('award-sort');
      if (dir === 'left' && i % columns === 0 || dir === 'right' && i % columns === columns - 1) return false;
      let next = i + { up: -columns, down: columns, left: -1, right: 1 }[dir];
      if (dir === 'down' && Math.floor(i / columns) < Math.floor((games.length - 1) / columns)) next = Math.min(next, games.length - 1);
      if (!games[next]) return false;
      const target = 'award-game-' + next;
      if (!focusByKey(target, false)) {
        root.scrollTop = Math.floor(next / columns) * pitch;
        flushSync(update);
        return focusByKey(target, false);
      }
      return true;
    });
    return () => { unregister(); observer.disconnect(); root.removeEventListener('scroll', update); };
  }, [games]);

  const { start, end, columns, pitch } = range;
  return <div className="award-scroll scroll" ref={viewport}>
    <div className="award-grid" ref={grid} style={{ paddingTop: start / columns * pitch,
      paddingBottom: Math.max(0, Math.ceil((games.length - end) / columns)) * pitch }}>
      {games.slice(start, end).map((game, i) => <button key={game.source + game.key} className="award-card"
        {...nav('award-game-' + (start + i))} data-nav-group="grid" onClick={() => open(game)}>
        <div className="award-cover"><Artwork url={game.cover} title={game.title} /></div>
        <div className="award-info">
          <small>{sources[game.source]} · {game.unlocked}/{game.total}</small>
          <strong>{game.title}</strong>
          <progress value={game.unlocked} max={game.total} aria-label="Progresso" />
          <div className="award-recent">{game.recent.map((item, j) =>
            <span key={j} title={item.name} aria-label={item.name}><Artwork url={item.icon} title={item.name} /></span>)}
            {game.complete && <b>{game.grades?.platinum.earned ? 'Platina' : '100%'}</b>}
          </div>
        </div>
      </button>)}
    </div>
  </div>;
}

function Entries({ game, back }: { game: ShelfGame; back: () => void }) {
  const [entries, setEntries] = useState<ShelfEntry[] | null>();
  useEffect(() => {
    let active = true;
    // O cartão contém apenas o resumo. A lista é solicitada ao abrir e descartada ao sair.
    void window.api.achievementShelfGame(game.source, game.key).then(items => {
      if (active) setEntries(items);
    }).catch(() => { if (active) setEntries(null); });
    return () => { active = false; };
  }, [game]);
  return <Modal initial="award-return" close={back}>
    <div className="award-page">
      <header><h2 id="folder-title">{game.title}</h2><button {...nav('award-return')} onClick={back}>Voltar</button></header>
      <p>{sources[game.source]} · {game.unlocked} de {game.total}</p>
      <div className="award-scroll scroll">
        {entries === undefined ? <p>Carregando…</p> : !entries?.length ? <p>Lista indisponível agora.</p> :
          entries.map((entry, i) => <div key={i} {...nav('award-entry-' + i)} tabIndex={0} className="award-entry">
            <Artwork url={entry.icon} title={entry.name} />
            <div><strong>{entry.name}</strong>{entry.description && <p>{entry.description}</p>}
              <small>{[entry.unlocked ? 'Desbloqueada' : 'Bloqueada', entry.date ? date.format(entry.date) : '',
                entry.grade && grades[entry.grade], entry.points !== undefined && entry.points + ' pontos',
                entry.hardcore && 'Hardcore'].filter(Boolean).join(' · ')}</small>
            </div>
          </div>)}
      </div>
    </div>
  </Modal>;
}

export function AchievementShelfPanel({ close }: { close: () => void }) {
  const [data, setData] = useState<AchievementShelf>();
  const [error, setError] = useState(false);
  const [fetching, setFetching] = useState<'on' | 'safe' | '' | ShelfRefresh>('');
  const [round, setRound] = useState(0);
  const [account, setAccount] = useState(false);
  const [tab, setTab] = useState<keyof typeof tabs>('all');
  const [order, setOrder] = useState(0);
  const [complete, setComplete] = useState(false);
  const [selected, setSelected] = useState<ShelfGame>();
  // Conta salva ou trocada: tudo é lido e buscado de novo.
  useEffect(() => window.api.onRaChanged(() => setRound(n => n + 1)), []);
  useEffect(() => {
    let live = true;
    setFetching(''); setError(false);
    void (async () => {
      const load = async () => { const result = await window.api.achievementShelf(); if (live) setData(result); return result; };
      try {
        if ((await load()).sources.ra !== 'ok') return;
        if (window.api.safeMode) { if (live) setFetching('safe'); return; }
      } catch { if (live) setError(true); return; }
      // O que está salvo aparece na hora; as conquistas da conta chegam em partes.
      setFetching('on');
      try {
        for (let more = true; more && live;) {
          const step = await window.api.achievementRefresh();
          if (!live) return;
          if (step.changed) await load();
          more = step.more;
          if (!more && live) setFetching(step.status === 'ok' && !step.missed ? '' : step);
        }
      } catch { if (live) setFetching({ status: 'error', changed: false, more: false }); }
    })();
    return () => { live = false; };
  }, [round]);
  const games = useMemo(() => {
    const list = data?.games.filter(g => (tab === 'all' || tab === g.source) && (!complete || g.complete)) ?? [];
    // Sem data no cache, a ordem alfabética desempata.
    return list.sort((a, b) => (order === 0 ? (b.lastUnlock ?? 0) - (a.lastUnlock ?? 0) :
      order === 1 ? b.unlocked / b.total - a.unlocked / a.total : 0) || a.title.localeCompare(b.title, 'pt-BR'));
  }, [data, tab, order, complete]);
  const t = data?.totals;
  // A contagem acompanha a aba. Fonte que não pôde ser lida mostra um traço, não zero.
  const shown = data?.games.filter(g => tab === 'all' || tab === g.source) ?? [];
  const from = (s: ShelfSource) => !!data?.games.some(g => g.source === s);
  const step = typeof fetching === 'object' ? fetching : undefined;
  const raKnown = from('ra') || data?.sources.ra === 'ok' && (fetching === '' || step?.status === 'empty');
  const known = shown.length > 0 || (tab === 'ra' ? raKnown : tab === 'all' || data?.sources[tab] === 'ok');
  const raStatus = data?.sources.ra, badAccount = raStatus === 'key' || raStatus === 'locked';
  const raText = badAccount ? raProblems[raStatus] : raStatus === 'no-key' ? setup.ra : raStatus !== 'ok' ? '' :
    fetching === 'on' ? 'Buscando as conquistas da sua conta…' :
    fetching === 'safe' ? 'O modo de segurança não consulta o site.' : !step ? '' :
    step.status === 'empty' ? 'Sua conta foi encontrada, mas ainda não tem conquistas. Jogue com a mesma conta ligada no emulador.' :
    step.status === 'playing' ? 'A busca fica parada durante um jogo. Feche-o e abra esta página de novo.' :
    step.status === 'no-key' ? setup.ra :
    (step.missed ? step.missed + (step.missed === 1 ? ' jogo não veio agora. ' : ' jogos não vieram agora. ') : '') +
      (step.reason ? raProblems[step.reason] : 'Não foi possível consultar o site agora.') + (from('ra') ? ' Mostrando o que já estava salvo.' : '');
  const needAccount = raStatus === 'no-key' || badAccount || raAccountProblem(step?.reason);
  const raHere = tab === 'all' || tab === 'ra';
  // O botão da conta some quando ela é aceita; a aba está sempre lá.
  const leave = () => { setAccount(false); requestAnimationFrame(() => focusByKey('award-' + tab, false)); };
  const missing = (Object.keys(sources) as ShelfSource[]).filter(s => s !== 'ra' && data && data.sources[s] !== 'ok' && (tab === 'all' || s === tab));
  return <Modal initial="award-all" close={close}>
    <div className="award-page">
      <header><h2 id={selected || account ? undefined : 'folder-title'}>Conquistas</h2><button {...nav('award-close')} onClick={close}>Voltar</button></header>
      {t && <div className="award-totals">
        <span><b>{known ? shown.reduce((n, g) => n + g.unlocked, 0) + '/' + shown.reduce((n, g) => n + g.total, 0) : '—'}</b> Conquistas em {shown.length} {shown.length === 1 ? 'jogo' : 'jogos'}</span>
        <span><b>{!known ? '—' : shown.filter(g => g.total > 0 && g.unlocked === g.total).length}</b> Jogos com 100%</span>
        <span><b>{from('rpcs3') || data?.sources.rpcs3 === 'ok' ? t.platinums : '—'}</b> Platinas do PS3</span><span><b>{raKnown ? t.raPoints : '—'}</b> Pontos RA</span>
      </div>}
      <div className="award-tabs">
        {(Object.keys(tabs) as (keyof typeof tabs)[]).map(key => <button key={key} {...nav('award-' + key)}
          aria-pressed={tab === key} onClick={() => setTab(key)}>{tabs[key]}</button>)}
        <button {...nav('award-sort')} onClick={() => setOrder((order + 1) % orders.length)}>{orders[order]} ↻</button>
        <button {...nav('award-complete')} aria-pressed={complete} onClick={() => setComplete(!complete)}>Só completos</button>
      </div>
      {missing.map(s => <p key={s} className="award-notice"><strong>{sources[s]}</strong> · {setup[s]}</p>)}
      {raHere && raText && <p className="award-notice" role="status"><strong>RetroAchievements</strong> · {raText}</p>}
      {raHere && (needAccount || step?.status === 'error' || !!step?.missed) && <div className="award-tabs">
        {needAccount && <button {...nav('award-ra-account')} disabled={catalogReadOnly} onClick={() => setAccount(true)}>{raStatus === 'no-key' ? 'Informar minha conta' : 'Arrumar minha conta'}</button>}
        {step && <button {...nav('award-ra-retry')} onClick={() => { focusByKey('award-' + tab, false); setRound(n => n + 1); }}>Tentar de novo</button>}
      </div>}
      {tab === 'steam' && data?.sources.steam === 'ok' && !!games.length && <p className="award-notice">A Steam conta só os jogos cuja página você já abriu no launcher.</p>}
      {games.length ? <Cards key={tab + order + complete} games={games} open={setSelected} /> :
        <p>{error ? 'Não foi possível carregar as conquistas.' : !data ? 'Carregando…' :
          complete ? 'Nenhum jogo completo nesta seleção.' : tab !== 'all' && missing.length || raHere && raText ? '' : none[tab]}</p>}
    </div>
    {account && <AccountEditor close={leave} save={() => {}} />}
    {selected && <Entries game={selected} back={() => setSelected(undefined)} />}
  </Modal>;
}
