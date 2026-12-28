import { catalogReadOnly } from '../lib/store';
import { useCallback, useEffect, useState } from 'react';
import { choices, noFilters, type Filters, type Franchise, type FranchiseRobotState, type FranchiseSuggestion, type Organization } from '../../shared/organization';
import type { Game } from '../../shared/types';
import { useOrganization } from '../lib/organization';
import { focusByKey } from '../lib/nav';
import { ipcMessage } from '../lib/retro';
import { sfx } from '../lib/sound';
import { Modal, nav, TextPad } from './Modal';
import { Toggle } from './SettingRows';

const labels = { progress: 'Progresso', installed: 'Instalação', favorite: 'Favoritos', time: 'Tempo jogado' };

export function FilterEditor({ scope, close }: { scope: string; close: () => void }) {
  const { data, save } = useOrganization();
  const [draft, setDraft] = useState(data.filters[scope] ?? noFilters);
  const [error, setError] = useState(false);
  async function apply() {
    const filters = { ...data.filters, [scope]: draft };
    if (Object.values(draft).every(v => v === 'all')) delete filters[scope];
    if (await save({ ...data, filters })) close();
    else setError(true);
  }
  return <Modal initial="progress-all" close={close}>
    <h2 id="folder-title">Filtrar jogos</h2>
    {(Object.keys(labels) as (keyof typeof choices)[]).map(k =>
      <section className="filter-options" key={k}>
        <h3>{labels[k]}</h3>
        {Object.entries(choices[k]).map(([value, label]) =>
          <button key={value} {...nav(k + '-' + value)} aria-pressed={draft[k] === value}
            onClick={() => setDraft({ ...draft, [k]: value })}>{label}</button>)}
      </section>)}
    {error && <p role="alert">Falha ao salvar os filtros.</p>}
    <footer>
      <button {...nav('clear-filters')} onClick={() => setDraft(noFilters)}>Limpar filtros</button>
      <button {...nav('cancel')} onClick={close}>Cancelar</button>
      <button {...nav('apply')} className="folder-primary" onClick={apply}>Aplicar</button>
    </footer>
  </Modal>;
}

function NameInput({ value, set, open, max }: {
  value: string; set: (s: string) => void; open: () => void; max: number;
}) {
  return <div className="org-name">
    <input {...nav('org-name')} data-nav-down="org-pad" aria-label="Nome" value={value} maxLength={max}
      placeholder="Digite o nome" onChange={e => set(e.target.value)}
      onClick={e => { e.preventDefault(); open(); }} />
    <button {...nav('org-pad')} data-nav-up="org-name" onClick={open}>Teclado</button>
  </div>;
}

export function GameEditor({ game, close }: { game: Game; close: () => void }) {
  const { data, save } = useOrganization();
  const original = game.originalName ?? game.name;
  const hidden = data.hidden.includes(game.id);
  const [name, setName] = useState(game.name);
  const [pad, setPad] = useState(false);
  const [series, setSeries] = useState(false);
  const [error, setError] = useState('');
  async function commit(next: Organization) {
    if (await save(next)) close();
    else setError('Não foi possível salvar a alteração.');
  }
  function title(value: string) {
    if (!value.trim()) return setError('Digite um título.');
    const titles = { ...data.titles };
    if (value === original) delete titles[game.id];
    else titles[game.id] = value.trim();
    void commit({ ...data, titles });
  }
  const cancel = () => pad ? setPad(false) : close();
  if (series) return <SeriesMenu game={game} close={() => setSeries(false)} />;
  return <Modal initial={pad ? 'key-0' : 'org-name'} close={cancel}>
    <h2 id="folder-title">Organizar jogo</h2>
    {pad ? <TextPad value={name} change={s => setName(s.slice(0, 120))} cancel={cancel} /> : <>
      <p>{game.source === 'steam' ? 'Título da Steam' : 'Título original'} · {original}</p>
      <NameInput value={name} max={120} set={setName} open={() => setPad(true)} />
      <div className="org-buttons">
        <button {...nav('restore-title')} onClick={() => title(original)}>Restaurar original</button>
        <button {...nav('save-title')} className="folder-primary" onClick={() => title(name)}>Salvar título</button>
      </div>
      <p>{hidden ? 'Este jogo está oculto.' : 'Jogos ocultos ficam disponíveis em Biblioteca → Ocultos.'}</p>
      <div className="org-buttons">
        <button {...nav('hide-game')} onClick={() => commit({ ...data, hidden: hidden
          ? data.hidden.filter(id => id !== game.id) : [...data.hidden, game.id] })}>
          {hidden ? 'Mostrar na Biblioteca' : 'Ocultar jogo'}</button>
        {!hidden && <button {...nav('game-series')} onClick={() => setSeries(true)}>Franquias</button>}
      </div>
      {error && <p role="alert">{error}</p>}
      <footer><button {...nav('cancel')} onClick={close}>Voltar</button></footer>
    </>}
  </Modal>;
}

type Toast = (text: string, tone?: 'info' | 'ok' | 'warn') => void;
/** O robô das franquias: o interruptor, o que ele fez por último e o que só a pessoa decide. */
function SeriesRobot({ toast, state, ask, undo }: { toast: Toast; state?: FranchiseRobotState; ask: (s: FranchiseSuggestion) => void; undo: () => void }) {
  const names = new Map(useOrganization().library.map(g => [g.id, g.name]));
  return <div className="series-robot store-settings">
    <Toggle k="autoFranchises" label="Organizar sozinho" hint="Cria franquias e põe nelas os jogos novos. Nas que você fez, só sugere." toast={toast} />
    {state?.last && <button {...nav('series-robot-undo')} disabled={catalogReadOnly} className="series-row" onClick={undo}><strong>{state.last.text}</strong>Desfazer</button>}
    {!!state?.suggestions.length && <><h3>Sugestões</h3>{state.suggestions.map((s, i) => <button key={s.id} {...nav('series-tip-' + i)} disabled={catalogReadOnly} className="series-row" onClick={() => ask(s)}>
      <strong>{s.franchise ? `Juntar a ${s.name}` : `Criar ${s.name}`}<small>{s.gameIds.map(id => names.get(id) ?? 'Jogo fora da lista').join(', ')}</small></strong>›</button>)}</>}
  </div>;
}

export function SeriesMenu({ close, open, game, toast }: {
  close: () => void; open?: (id: string) => void; game?: Game; toast?: Toast;
}) {
  const { data, save, library } = useOrganization();
  const [robot, setRobot] = useState<FranchiseRobotState>();
  const [tip, setTip] = useState<FranchiseSuggestion>();
  const read = useCallback(() => window.api.franchises().then(setRobot, () => {}), []);
  useEffect(() => { if (toast) void read(); }, [data.franchises]);
  const change = async (work: () => Promise<string | void>, done = '') => {
    try { const text = await work() || done; await read(); sfx.accept(); toast?.(text, 'ok'); }
    catch (err) { sfx.error(); toast?.(ipcMessage(err, 'Não foi possível concluir.'), 'warn'); }
    setTip(undefined);
    // A linha escolhida pode ter sumido.
    requestAnimationFrame(() => { if (document.activeElement === document.body) focusByKey('set-autoFranchises', false); });
  };
  const [create, setCreate] = useState(false);
  const [error, setError] = useState(false);
  const ids = new Set(library.map(g => g.id));
  if (create) return <SeriesEditor close={() => setCreate(false)} game={game} />;
  if (tip) return <Modal key="tip" close={() => setTip(undefined)} initial="tip-yes">
    <h2 id="folder-title">{tip.franchise ? `Juntar a ${tip.name}?` : `Criar a franquia ${tip.name}?`}</h2>
    <p>Os nomes são parecidos, mas o launcher não tem certeza.</p>
    <ul className="series-tip">{tip.gameIds.map(id => <li key={id}>{library.find(g => g.id === id)?.name ?? 'Jogo fora da lista'}</li>)}</ul>
    <footer><button {...nav('tip-no')} onClick={() => void change(() => window.api.answerFranchise(tip.id, false), 'Certo. Não sugiro mais.')}>Não sugerir mais</button>
      <button {...nav('tip-back')} onClick={() => setTip(undefined)}>Voltar</button>
      <button {...nav('tip-yes')} className="folder-primary" onClick={() => void change(() => window.api.answerFranchise(tip.id, true), tip.franchise ? 'Jogos adicionados.' : 'Franquia criada.')}>{tip.franchise ? 'Juntar' : 'Criar'}</button></footer>
  </Modal>;
  return <Modal key="list" close={close} initial={data.franchises.length ? 'series-0' : catalogReadOnly ? 'cancel' : 'series-new'}>
    <h2 id="folder-title">Franquias</h2>
    <p>{game?.name ?? 'Agrupe jogos e escolha a sequência em que aparecem.'}</p>
    <div className="list-body">
    <div className="membership">
      {data.franchises.map((f, i) => {
        const member = !!game && f.gameIds.includes(game.id);
        return <button key={f.id} {...nav('series-' + i)} aria-pressed={game ? member : undefined}
          onClick={async () => {
            if (!game) { close(); open?.(f.id); return; }
            const gameIds = member ? f.gameIds.filter(id => id !== game.id) : [...f.gameIds, game.id];
            setError(!await save({ ...data, franchises: data.franchises.map(s => s.id === f.id ? { ...f, gameIds } : s) }));
          }}>
          <strong>{f.name}</strong>{game ? member ? '✓ Remover' : '＋ Adicionar' : f.gameIds.filter(id => ids.has(id)).length + ' ›'}
        </button>;
      })}
    </div>
    {toast && <SeriesRobot toast={toast} state={robot} ask={setTip} undo={() => void change(() => window.api.undoFranchises(robot!.last!.id))} />}
    </div>
    {error && <p role="alert">Não foi possível salvar a franquia.</p>}
    <footer>
      <button disabled={catalogReadOnly} {...nav('series-new')} className="folder-primary" onClick={() => setCreate(true)}>＋ Nova franquia</button>
      <button {...nav('cancel')} onClick={close}>Voltar</button>
    </footer>
  </Modal>;
}

export function SeriesEditor({ existing, close, deleted, game }: {
  existing?: Franchise; close: () => void; deleted?: () => void; game?: Game;
}) {
  const { data, library, save } = useOrganization();
  const [opened] = useState(existing?.gameIds ?? []);
  const [name, setName] = useState(existing?.name ?? '');
  const [ids, setIds] = useState(existing?.gameIds ?? (game ? [game.id] : []));
  const [mode, setMode] = useState<'edit' | 'keys' | 'pick' | 'delete'>('edit');
  const [page, setPage] = useState(0);
  const [error, setError] = useState('');
  const games = new Map(library.map(g => [g.id, g]));
  const members = new Set(ids);
  const ordered = ids.filter(id => games.has(id));
  const back = () => mode === 'edit' ? close() : setMode('edit');
  function move(id: string, dir: number) {
    const other = ordered[ordered.indexOf(id) + dir];
    if (!other) return;
    setIds(ids.map(item => item === id ? other : item === other ? id : item));
    requestAnimationFrame(() => focusByKey('move-' + id + dir, false));
  }
  async function submit() {
    if (!name.trim() && mode !== 'delete') return setError('Digite o nome da franquia.');
    // O robô pode ter posto um jogo com esta janela aberta: ele não foi tirado por ninguém.
    const later = data.franchises.find(f => f.id === existing?.id)?.gameIds.filter(id => !opened.includes(id) && !ids.includes(id)) ?? [];
    const item = { id: existing?.id ?? 'series:' + crypto.randomUUID(), name: name.trim(), gameIds: [...ids, ...later] };
    const filters = { ...data.filters };
    let franchises = data.franchises.map(f => f.id === item.id ? item : f);
    if (mode === 'delete') {
      franchises = franchises.filter(f => f.id !== item.id);
      delete filters[item.id];
    } else if (!existing) franchises.push(item);
    if (!await save({ ...data, franchises, filters })) return setError('Não foi possível salvar a franquia.');
    close();
    if (mode === 'delete') deleted?.();
  }
  const initial = { edit: 'org-name', keys: 'key-0', pick: 'pick-0', delete: 'cancel-delete' };
  return <Modal initial={initial[mode]} close={back}>
    <h2 id="folder-title">{mode === 'delete' ? 'Excluir franquia?' : mode === 'pick' ? 'Escolher jogos' :
      existing ? 'Editar franquia' : 'Nova franquia'}</h2>
    {mode === 'delete' ? <>
      <p>Excluir “{existing?.name}”? Os jogos continuarão na Biblioteca.</p>
      <footer><button {...nav('cancel-delete')} onClick={back}>Cancelar</button>
        <button {...nav('confirm-delete')} className="danger" onClick={submit}>Excluir franquia</button></footer>
    </> : mode === 'keys' ? <TextPad value={name} change={s => setName(s.slice(0, 60))} cancel={back} />
      : mode === 'pick' ? <>
        <div className="membership">
          {library.slice(page * 8, page * 8 + 8).map((g, i) =>
            <button key={i} {...nav('pick-' + i)} aria-pressed={members.has(g.id)}
              onClick={() => setIds(members.has(g.id) ? ids.filter(id => id !== g.id) : [...ids, g.id])}>
              <strong>{g.name}</strong>{members.has(g.id) ? '✓ Remover' : '＋ Adicionar'}
            </button>)}
        </div>
        <footer>
          <button {...nav('prev')} onClick={() => setPage(Math.max(0, page - 1))}>Anterior</button>
          {page + 1} / {Math.ceil(library.length / 8)}
          <button {...nav('next')} onClick={() => { if ((page + 1) * 8 < library.length) setPage(page + 1); }}>Próxima</button>
          <button {...nav('pick-done')} className="folder-primary" onClick={back}>Concluir</button>
        </footer>
      </> : <>
        <NameInput value={name} set={setName} max={60} open={() => setMode('keys')} />
        <p>Ordem dos jogos</p>
        <div className="series-order">
          {ordered.map((id, i) => <div key={id}>
            <strong>{i + 1}. {games.get(id)?.name}</strong>
            {[-1, 1].map(dir => <button key={dir} {...nav('move-' + id + dir)} aria-label={dir < 0 ? 'Subir' : 'Descer'}
              aria-disabled={!ordered[i + dir]} onClick={() => move(id, dir)}>{dir < 0 ? '↑' : '↓'}</button>)}
          </div>)}
        </div>
        {library.length > 0 && <button {...nav('pick-games')} onClick={() => setMode('pick')}>Escolher jogos</button>}
        <footer>
          {existing && <button {...nav('delete')} className="danger" onClick={() => setMode('delete')}>Excluir</button>}
          <button {...nav('cancel')} onClick={close}>Cancelar</button>
          <button {...nav('save')} className="folder-primary" onClick={submit}>Salvar</button>
        </footer>
      </>}
    {error && <p role="alert">{error}</p>}
  </Modal>;
}

