import { catalogReadOnly } from '../lib/store';
import { useEffect, useState } from 'react';
import { guideURL, type Backlog, type Guide, type Journal, type PlaySession } from '../../shared/backlog';
import { Modal, nav, TextPad } from './Modal';

const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium' });
function duration(ms: number) {
  const s = Math.floor(ms / 1000);
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(n => String(n).padStart(2, '0')).join(':');
}

function History({ sessions, close }: { sessions: PlaySession[]; close: () => void }) {
  const [page, setPage] = useState(0);
  const pages = Math.ceil(sessions.length / 8);
  const visible = sessions.slice(page * 8, page * 8 + 8);
  return <Modal initial="backlog-close" close={close}>
    <h2 id="folder-title">Histórico de sessões</h2>
    {sessions.length ? <>
      <table className="session-list">
        <thead><tr><th>Início</th><th>Fim</th><th>Duração</th></tr></thead>
        <tbody>{visible.map((s, i) =>
          <tr key={i}><td>{date.format(s.start)}</td><td>{date.format(s.end)}</td>
            <td>{duration(s.durationMs)}{s.partial && ' *'}</td></tr>)}</tbody>
      </table>
      {visible.some(s => s.partial) && <p>* Sessão parcial. Apenas o tempo observado pelo launcher.</p>}
    </> : <p>As partidas detectadas aparecerão aqui quando terminarem.</p>}
    <footer>
      {pages > 1 && <>
        <button {...nav('history-prev')} aria-disabled={!page} onClick={() => setPage(Math.max(0, page - 1))}>Anterior</button>
        <span>{page + 1} de {pages}</span>
        <button {...nav('history-next')} aria-disabled={page === pages - 1}
          onClick={() => setPage(Math.min(pages - 1, page + 1))}>Próxima</button>
      </>}
      <button {...nav('backlog-close')} onClick={close}>Voltar</button>
    </footer>
  </Modal>;
}

const fields = { checkpoint: 'Onde parei', objectives: 'Próximos objetivos', title: 'Título do guia', url: 'Endereço' };
type Field = keyof typeof fields;
type Screen = 'notes' | 'guides' | 'history';

function Editor({ initial, guide, busy, error, close, save }: {
  initial: Journal; guide?: Guide; busy: boolean; error: string; close: () => void;
  save: (draft: Record<Field, string>) => void;
}) {
  const [draft, setDraft] = useState({ checkpoint: initial.checkpoint, objectives: initial.objectives,
    title: guide?.title ?? '', url: guide?.url ?? '' });
  const [pad, setPad] = useState<Field>();
  const [focus, setFocus] = useState(guide ? 'guide-pad-title' : 'notes-pad-checkpoint');
  const prefix = guide ? 'guide-pad-' : 'notes-pad-';
  const keys: Field[] = guide ? ['title', 'url'] : ['checkpoint', 'objectives'];
  const limit = (field: Field) => field === 'title' ? 100 : field === 'url' ? 2048 : 2000;
  const change = (field: Field, text: string) => {
    if (text.length <= limit(field)) setDraft(prev => ({ ...prev, [field]: text }));
  };
  const back = () => {
    if (busy) return;
    if (!pad) return close();
    setFocus(prefix + pad);
    setPad(undefined);
  };
  const invalid = guide && (!draft.title.trim() || !guideURL(draft.url.trim()));
  return <Modal close={back} initial={catalogReadOnly ? 'backlog-close' : pad ? 'key-0' : focus}>
    <h2 id="folder-title">{pad ? fields[pad] : guide ? 'Guia ou link' : 'Anotações'}</h2>
    {pad ? <TextPad pad={pad === 'url' ? 'url' : 'note'} value={draft[pad]}
      change={text => change(pad, text)} cancel={back} /> : <>
      {keys.map(k => {
        const props = { ...nav('field-' + k), 'aria-label': fields[k], value: draft[k],
          maxLength: limit(k), 'data-nav-down': prefix + k };
        return <div className="journal-field" key={k}>
          <label htmlFor={k}>{fields[k]}</label>
          <span>{draft[k].length} / {limit(k)}</span>
          {guide ? <input {...props} id={k} placeholder={k === 'url' ? 'https://…' : 'Nome do guia'}
            onChange={e => change(k, e.target.value)} /> :
            <textarea readOnly={catalogReadOnly} {...props} id={k} rows={3} onChange={e => change(k, e.target.value)} />}
          <button disabled={catalogReadOnly} {...nav(prefix + k)} data-nav-up={'field-' + k} onClick={() => setPad(k)}>Teclado</button>
        </div>;
      })}
      {guide && <p>Use um título e um endereço começando com http:// ou https://.</p>}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button {...nav('backlog-close')} onClick={back}>{catalogReadOnly ? 'Voltar' : 'Cancelar'}</button>
        <button {...nav('journal-save')} className="folder-primary" disabled={catalogReadOnly || invalid} aria-busy={busy}
          onClick={() => save(draft)}>{busy ? 'Salvando…' : 'Salvar'}</button>
      </footer>
    </>}
  </Modal>;
}

export function PersonalPanel({ appId }: { appId: number | string }) {
  const [data, setData] = useState<Backlog>();
  const [screen, setScreen] = useState<Screen>();
  const [editing, setEditing] = useState<number>();
  const [removing, setRemoving] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const load = () => window.api.backlog(appId).then(value => {
      if (active) setData(value);
    }).catch(() => { if (active) setError('Não foi possível carregar os dados do jogo.'); });
    void load();
    const off = window.api.onGameState(s => {
      if ((s.gameId ?? s.appId) === appId && s.phase === 'stopped') void load();
    });
    return () => { active = false; off(); };
  }, [appId]);

  if (!data) return <div className="panel glass"><p>{error || 'Carregando dados do jogo…'}</p></div>;
  const { rating, guides, checkpoint, objectives, sessions } = data;
  const latest = sessions[0];
  const show = (next?: Screen) => {
    if (busy) return;
    setError('');
    setScreen(next);
    setEditing(undefined);
    setRemoving(undefined);
  };
  async function save(changes: Partial<Journal>, next?: Screen) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      setData(await window.api.saveJournal(appId, { rating, guides, checkpoint, objectives, ...changes }));
      show(next);
    } catch {
      setError('Não foi possível salvar os dados do jogo.');
    } finally { setBusy(false); }
  }
  const edit = (index: number) => { setError(''); setEditing(index); };
  return <section className="panel glass personal">
    <div className="personal-head">
      <h2>Minha avaliação</h2>
      <div className="rating">
        {[1, 2, 3, 4, 5].map(n =>
          <button key={n} disabled={catalogReadOnly} {...nav('rate-' + n)} aria-pressed={n === rating}
            aria-label={rating === n ? 'Remover avaliação' : n + (n === 1 ? ' estrela' : ' estrelas')}
            onClick={() => save({ rating: rating === n ? null : n })}>{n <= (rating ?? 0) ? '★' : '☆'}</button>)}
      </div>
    </div>
    <div className="progress-chips">
      <button {...nav('game-notes')} className="chip-btn" onClick={() => show('notes')}>Anotações</button>
      <button {...nav('game-guides')} className="chip-btn" onClick={() => show('guides')}>Guias e links · {guides.length}</button>
      <button {...nav('game-history')} className="chip-btn" onClick={() => show('history')}>Sessões · {sessions.length}</button>
    </div>
    {checkpoint && <p><b>Onde parei</b> {checkpoint}</p>}
    {objectives && <p><b>Próximos objetivos</b> {objectives}</p>}
    {latest && <p>Última partida{latest.partial ? ' (parcial)' : ''} · {date.format(latest.start)} · {duration(latest.durationMs)}</p>}
    {!screen && error && <p role="alert">{error}</p>}
    {screen === 'history' && <History sessions={sessions} close={() => show()} />}
    {(screen === 'notes' || editing !== undefined) && <Editor initial={data} busy={busy} error={error}
      guide={editing === undefined ? undefined : guides[editing] ?? { title: '', url: 'https://' }}
      close={() => show(editing === undefined ? undefined : 'guides')}
      save={draft => {
        if (editing === undefined) return save({ checkpoint: draft.checkpoint, objectives: draft.objectives });
        const updated = [...guides];
        updated[editing] = { title: draft.title.trim(), url: draft.url.trim() };
        return save({ guides: updated }, 'guides');
      }} />}
    {screen === 'guides' && editing === undefined && <Modal initial={removing === undefined && !catalogReadOnly ? 'guide-add' : 'backlog-close'}
      close={() => show(removing === undefined ? undefined : 'guides')}>
      <h2 id="folder-title">{removing === undefined ? 'Guias e links' : 'Excluir este guia?'}</h2>
      {removing === undefined ? <>
        <p>Abra seus guias no navegador padrão.</p>
        {guides.map((g, i) => <div key={i} className="guide-line">
          <button {...nav('guide-open-' + i)} onClick={() => {
            setError('');
            void window.api.openGuide(appId, i).catch(() => setError('Não foi possível abrir o guia.'));
          }}>{g.title}<small>{g.url}</small></button>
          <button disabled={catalogReadOnly} {...nav('guide-edit-' + i)} onClick={() => edit(i)}>Editar</button>
          <button disabled={catalogReadOnly} {...nav('guide-delete-' + i)} onClick={() => { setError(''); setRemoving(i); }}>Excluir</button>
        </div>)}
        <footer>
          <button {...nav('backlog-close')} onClick={() => show()}>Voltar</button>
          <button disabled={catalogReadOnly} {...nav('guide-add')} className="folder-primary" aria-disabled={guides.length >= 100}
            onClick={() => { if (guides.length < 100) edit(guides.length); }}>
            {guides.length >= 100 ? 'Limite de 100 guias' : 'Adicionar guia'}</button>
        </footer>
      </> : <>
        <p>{guides[removing].title}</p>
        <footer>
          <button {...nav('backlog-close')} onClick={() => show('guides')}>Cancelar</button>
          <button {...nav('guide-confirm')} className="danger"
            onClick={() => save({ guides: guides.filter((_, i) => i !== removing) }, 'guides')}>Excluir</button>
        </footer>
      </>}
      {error && <p role="alert">{error}</p>}
    </Modal>}
  </section>;
}
