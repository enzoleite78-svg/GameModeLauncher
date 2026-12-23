import { useEffect, useState } from 'react';
import { displayTitle, systemById, type RetroData, type RetroGame } from '../../shared/retro';
import { SCREEN_FIELDS, type ScreenCredentials, type ScreenField, type ScreenResult, type ScreenStatus } from '../../shared/screenscraper';
import { KeyLink } from './ApiKey';
import { Modal, nav, TextPad } from './Modal';
import { catalogReadOnly } from '../lib/store';
import { focusByKey } from '../lib/nav';
import { ipcMessage, setRetroState } from '../lib/retro';

const labels = { devid: 'ID de desenvolvedor', devpassword: 'Senha de desenvolvedor', ssid: 'Usuário pessoal (opcional)',
  sspassword: 'Senha pessoal (opcional)' };

// Cada campo salvo volta como sufixo. A edição sempre começa em branco.
function Credentials({ status, reload }: { status: ScreenStatus | undefined; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<ScreenCredentials>({});
  const [pad, setPad] = useState<ScreenField>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  function close() {
    setValues({}); setPad(undefined); setEditing(false);
    requestAnimationFrame(() => focusByKey('ss-edit', false));
  }
  async function save(input: ScreenCredentials | null) {
    setBusy(true); setError('');
    try { await window.api.screenCredentials(input); await reload(); close(); }
    catch (err) { setError(ipcMessage(err, 'Não foi possível salvar as credenciais.')); }
    finally { setBusy(false); }
  }
  return <>
    <p>Solicite suas credenciais de desenvolvedor no site do ScreenScraper. O launcher não inclui credenciais.
      Uma conta pessoal opcional pode aumentar a cota.</p>
    <p>{SCREEN_FIELDS.filter(f => status?.fields[f]).map(f => labels[f] + ' ' + status?.fields[f]).join(' · ') || 'Nenhuma credencial cadastrada.'}</p>
    <div className="rs-tabs">
      <button {...nav('ss-edit')} disabled={catalogReadOnly || busy} onClick={() => { setError(''); setEditing(true); }}>Editar credenciais</button>
      {status?.fields.devid && <button {...nav('ss-remove')} disabled={catalogReadOnly || busy} onClick={() => save(null)}>Remover credenciais</button>}
    </div>
    {!editing && error && <p role="alert">{error}</p>}
    {editing && <Modal initial={pad ? 'key-0' : 'ss-input-devid'} close={busy ? () => {} : pad ? () => setPad(undefined) : close}>
      <h2 id="folder-title">{pad ? labels[pad] : 'Credenciais do ScreenScraper'}</h2>
      {pad ? <TextPad pad="secret" masked value={values[pad] ?? ''} cancel={() => setPad(undefined)}
        change={text => setValues(v => ({ ...v, [pad]: text.slice(0, 256) }))} /> : <>
        <KeyLink provider="screen" k="ss-link" />
        {SCREEN_FIELDS.map(f => <label className="ss-field" key={f}>
          <span>{labels[f]}</span>
          <input {...nav('ss-input-' + f)} type="password" autoComplete="off" maxLength={256} value={values[f] ?? ''}
            onChange={e => setValues(old => ({ ...old, [f]: e.target.value }))} />
          <button {...nav('ss-pad-' + f)} type="button" aria-label={'Teclado para ' + labels[f].toLowerCase()} onClick={() => setPad(f)}>Teclado</button>
        </label>)}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button {...nav('ss-close')} disabled={busy} onClick={close}>Voltar</button>
          <button {...nav('ss-save')} disabled={busy || !values.devid || !values.devpassword} onClick={() => save(values)}>Salvar</button>
        </footer>
      </>}
    </Modal>}
  </>;
}

// As miniaturas usam IDs de candidatos e o protocolo local. O navegador não abre URLs externas.
function Lookup({ game, close }: { game: RetroGame; close: () => void }) {
  const [result, setResult] = useState<ScreenResult>();
  const [query, setQuery] = useState(game.title);
  const [pad, setPad] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    window.api.screenInfo(game.id).then(info => { if (active) setResult(info); }).catch(() => {});
    return () => { active = false; };
  }, [game.id]);
  async function run(work: () => Promise<ScreenResult>, target: string) {
    setBusy(true);
    let next: ScreenResult;
    try { next = await work(); }
    catch (err) { next = { state: 'error', message: ipcMessage(err, 'Não foi possível consultar o ScreenScraper.') }; }
    setResult(next); setBusy(false);
    requestAnimationFrame(() => focusByKey(next.candidates?.length ? 'ss-choice-' + next.candidates[0].id : target, false));
  }
  return <Modal initial={pad ? 'key-0' : 'ss-auto'} close={pad ? () => setPad(false) : close}>
    <h2 id="folder-title">ScreenScraper · {game.title}</h2>
    {pad ? <TextPad value={query} change={text => setQuery(text.slice(0, 200))} cancel={() => setPad(false)} /> : <>
      <button {...nav('ss-auto')} disabled={busy || catalogReadOnly} onClick={() => run(() => window.api.screenSearch(game.id), 'ss-auto')}>
        Buscar dados e artes
      </button>
      <div className="ss-field">
        <input {...nav('ss-query')} aria-label="Título para busca manual" value={query} maxLength={200} onChange={e => setQuery(e.target.value)} />
        <button {...nav('ss-query-pad')} onClick={() => setPad(true)}>Teclado</button>
        <button {...nav('ss-manual')} disabled={busy || catalogReadOnly || !query.trim()}
          onClick={() => run(() => window.api.screenSearch(game.id, query), 'ss-manual')}>Buscar por título</button>
      </div>
      <p role="status">{busy ? 'Consultando…' : result?.message ?? (result?.state === 'confirm' ? 'A confirmar. Selecione o jogo correspondente.' :
        result?.state === 'linked' ? 'Jogo vinculado.' : 'Use a identificação automática ou pesquise pelo título.')}</p>
      {!!result?.candidates?.length && <div className="ss-candidates scroll">
        {result.candidates.map(c => <button key={c.id} {...nav('ss-choice-' + c.id)} disabled={busy || catalogReadOnly}
          onClick={() => run(() => window.api.screenReview(game.id, c.id), 'ss-auto')}>
          {c.cover && <img src={'gameimg://screenpreview/' + game.id + '/' + c.id} alt="" />}
          <strong>{c.title}</strong> {c.year && <small>{c.year}</small>}
        </button>)}
        <button {...nav('ss-reject')} disabled={busy || catalogReadOnly} onClick={() => run(() => window.api.screenReview(game.id, null), 'ss-auto')}>Nenhum destes</button>
      </div>}
      <footer><button {...nav('ss-lookup-close')} onClick={close}>Voltar</button></footer>
    </>}
  </Modal>;
}

export function RetroScraperGame({ game }: { game: RetroGame }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<ScreenResult['state']>();
  const [configured, setConfigured] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (open) return;
    let active = true;
    window.api.screenInfo(game.id).then(result => { if (active) setStatus(result.state); }).catch(() => {});
    window.api.screenStatus().then(info => { if (active) setConfigured(!!info.fields.devid); }).catch(() => {});
    return () => { active = false; };
  }, [game.id, open]);
  async function fill() {
    setBusy(true); setMessage('Procurando na Wikipédia…');
    try {
      const { result, state } = await window.api.retroFacts(game.id);
      setRetroState(state);
      setMessage({ filled: 'Informações preenchidas. Você pode corrigir qualquer campo.', complete: 'Não há nada novo para preencher.',
        none: 'Não encontrei este jogo pelo nome. Corrija o título e tente de novo, ou preencha à mão.' }[result]);
    } catch (err) { setMessage(ipcMessage(err, 'Não foi possível procurar agora. Confira a conexão.')); }
    finally { setBusy(false); requestAnimationFrame(() => focusByKey('rg-facts', false)); }
  }
  return <section className="glass panel">
    <h2>Preencher sozinho</h2>
    <p>Ano, estúdio, publicadora, gênero e descrição, sem conta. O que você escreveu nunca é trocado.</p>
    <div className="rs-actions"><button {...nav('rg-facts')} className="folder-primary" aria-busy={busy} disabled={catalogReadOnly} onClick={() => { if (!busy) void fill(); }}>Buscar informações</button></div>
    {message && <p role="status">{message}</p>}
    <small>Fontes: Wikidata e Wikipédia (CC BY-SA).</small>
    <h3>ScreenScraper (opcional)</h3>
    {status === 'confirm' && <p>A confirmar</p>}
    {configured === false && <p>Precisa de uma conta de desenvolvedor, cadastrada nas Configurações do Retrô, em Fontes de artes e dados.</p>}
    <div className="rs-actions"><button {...nav('rg-screen')} onClick={() => setOpen(true)}>Buscar dados e artes</button></div>
    {open && <Lookup game={game} close={() => { setOpen(false); requestAnimationFrame(() => focusByKey('rg-screen', false)); }} />}
  </section>;
}

export function RetroScraperSettings({ data }: { data: RetroData }) {
  const [status, setStatus] = useState<ScreenStatus>();
  const [error, setError] = useState('');
  const [system, setSystem] = useState<string | null>(null);
  const [selected, setSelected] = useState<RetroGame>();
  const [page, setPage] = useState(0);
  const consoles = [...new Set(data.games.filter(g => !g.hidden).map(g => g.system))];
  const pending = data.games.filter(g => !g.hidden && (system === null || g.system === system) &&
    ((!g.cover && !data.art?.[g.id]?.front) || ['confirm', 'error'].includes(status?.pending[g.id] ?? '')));
  const last = Math.max(0, Math.ceil(pending.length / 12) - 1);
  const visiblePage = Math.min(page, last);
  const reload = async () => setStatus(await window.api.screenStatus());
  useEffect(() => {
    let active = true;
    const update = async () => {
      try { const next = await window.api.screenStatus(); if (active) setStatus(next); }
      catch (err) { if (active) setError(ipcMessage(err, 'Não foi possível consultar as fontes.')); }
    };
    void update();
    // O lote roda no main e continua quando o usuário muda de tela.
    const timer = setInterval(update, 900);
    return () => { active = false; clearInterval(timer); };
  }, []);
  async function run(work: () => Promise<void>) {
    setError('');
    try { await work(); await reload(); }
    catch (err) { setError(ipcMessage(err, 'Não foi possível iniciar a busca.')); }
  }
  const batch = status?.batch;
  return <section className="glass panel">
    <h2>ScreenScraper</h2>
    <Credentials status={status} reload={reload} />
    <h3>Busca em lote</h3>
    <div className="rs-tabs">
      <button {...nav('ss-system')} onClick={() => {
        setSystem(consoles[system === null ? 0 : consoles.indexOf(system) + 1] ?? null);
        setPage(0);
      }}>Console · {system ? systemById(system)?.name : 'Todos'}</button>
      <button {...nav('ss-batch')} disabled={catalogReadOnly || batch?.running || !!status?.pausedUntil || !status?.fields.devid}
        onClick={() => run(() => window.api.screenBatch(system))}>Buscar para todos os jogos sem arte</button>
      {batch?.running && <button {...nav('ss-cancel')} onClick={() => run(() => window.api.screenCancel())}>Cancelar lote</button>}
    </div>
    {!!status?.pausedUntil && <p role="status">Cota atingida. Novas consultas após {new Date(status.pausedUntil).toLocaleString('pt-BR')}.</p>}
    {!!batch?.total && <progress aria-label="Progresso da busca" value={batch.done} max={batch.total} />}
    {batch && (batch.running || batch.message) && <p>{batch.done} de {batch.total} · {batch.message ?? 'Consultando…'}</p>}
    {error && <p role="alert">{error}</p>}
    <h3>Pendências</h3>
    {!pending.length && <p>Nenhuma pendência.</p>}
    <div className="rg-options">
      {pending.slice(visiblePage * 12, (visiblePage + 1) * 12).map(g => <button key={g.id} {...nav('ss-game-' + g.id)} onClick={() => setSelected(g)}>
        <strong>{displayTitle(data, g)}</strong>
        <span>{status?.pending[g.id] === 'confirm' ? 'A confirmar' : status?.pending[g.id] === 'error' ? 'Erro na busca' : 'Sem capa'}</span>
      </button>)}
    </div>
    {last > 0 && <div className="rs-tabs">
      <button {...nav('ss-prev')} disabled={!visiblePage} onClick={() => setPage(visiblePage - 1)}>Anterior</button>
      <span>{visiblePage + 1} de {last + 1}</span>
      <button {...nav('ss-next')} disabled={visiblePage >= last} onClick={() => setPage(visiblePage + 1)}>Próxima</button>
    </div>}
    {selected && <Lookup game={selected} close={() => {
      setSelected(undefined); void reload().catch(() => {});
      requestAnimationFrame(() => { if (!focusByKey('ss-game-' + selected.id, false)) focusByKey('ss-system', false); });
    }} />}
  </section>;
}
