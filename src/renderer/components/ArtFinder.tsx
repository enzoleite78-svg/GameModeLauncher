// Busca de artes do Retrô (v1.3): escolher outra capa, cartucho, disco ou logo a qualquer momento, e a busca para todos.
import { useEffect, useRef, useState } from 'react';
import type { BoxArtOptions, BoxArtStatus, FoundKind } from '../../shared/boxArt';
import type { RetroGame } from '../../shared/retro';
import { focusByKey } from '../lib/nav';
import { ipcMessage, setRetroState } from '../lib/retro';
import { updateSettings, useSettings } from '../lib/settings';
import { sfx } from '../lib/sound';
import { catalogReadOnly } from '../lib/store';
import { Modal, nav, TextPad } from './Modal';

const NAMES: Record<FoundKind, string> = { front: 'Capa', media: 'Cartucho ou disco', back: 'Verso', spine: 'Lombada', logo: 'Logo', hero: 'Fundo' };

export const SIMILAR = 'Não achei com esse nome exato. Estes são parecidos: escolha um ou procure por outro nome.';

/** Estado da busca, consultado só enquanto a tela está aberta. */
export function useStatus() {
  const [status, setStatus] = useState<BoxArtStatus>();
  const reload = useRef(async () => {});
  useEffect(() => {
    let active = true;
    reload.current = async () => { const next = await window.api.boxArtStatus().catch(() => undefined); if (active && next) setStatus(next); };
    void reload.current();
    const timer = setInterval(() => void reload.current(), 900);
    return () => { active = false; clearInterval(timer); };
  }, []);
  return [status, () => reload.current()] as const;
}

export function progressText(s: BoxArtStatus) {
  return s.phase === 'base' ? `Baixando a base de cartuchos e discos: ${s.done}%` : `Buscando artes: ${s.done} de ${s.total} jogos · ${s.saved} imagens`;
}

/** Configurações do Retrô: capas automáticas e busca completa. */
export function ArtEngine({ toast }: { toast: (t: string, tone?: 'info' | 'ok' | 'warn') => void }) {
  const [status, reload] = useStatus();
  const { retroAutoArt } = useSettings();
  const [error, setError] = useState('');
  const running = !!status && status.phase !== 'idle';
  const start = async () => {
    setError('');
    try { await window.api.boxArtStart('all'); sfx.accept(); await reload(); }
    catch (err) { setError(ipcMessage(err, 'Não foi possível começar a busca.')); }
  };
  return <section className="glass panel art-engine">
    <h2>Capas, cartuchos e discos</h2>
    <p>O launcher procura capa, cartucho ou disco, verso, lombada, logo e fundo de cada jogo, sem conta nem chave.
      {!status?.baseAt && ' Na primeira vez ele baixa uma base de cerca de 112 MB.'} Ano, estúdio, gênero e descrição vêm da Wikipédia em português.</p>
    <div className="rs-tabs">
      <button {...nav('set-retroAutoArt')} role="switch" aria-checked={retroAutoArt} disabled={catalogReadOnly}
        onClick={() => void updateSettings({ retroAutoArt: !retroAutoArt }).catch(() => toast('Não foi possível salvar.', 'warn'))}>Capas e informações automáticas para jogos novos: {retroAutoArt ? 'ligado' : 'desligado'}</button>
      {running ? <button {...nav('art-engine')} onClick={() => void window.api.boxArtCancel().then(reload)}>Parar busca</button>
        : <button {...nav('art-engine')} disabled={catalogReadOnly} onClick={() => void start()}>Buscar artes de todos os jogos</button>}
    </div>
    <p role="status">{error || (running ? progressText(status) : status?.message ?? (status?.total ? `Busca concluída: ${status.saved} imagens novas.` : ''))}</p>
    <small>Fontes: libretro-thumbnails, LaunchBox Games Database, GameTDB, Wikidata e Wikipédia (CC BY-SA).</small>
  </section>;
}

/** Escolha de uma arte entre as encontradas. Nada muda até a pessoa selecionar uma. */
export function ArtFinder({ game, kinds = ['front'], close }: { game: RetroGame; kinds?: FoundKind[]; close: () => void }) {
  const [kind, setKind] = useState(kinds[0]);
  const [query, setQuery] = useState('');
  const [pad, setPad] = useState(false), [typed, setTyped] = useState('');
  const search = () => { setQuery(typed.trim()); setPad(false); requestAnimationFrame(() => focusByKey('found-query', false)); };
  const [result, setResult] = useState<BoxArtOptions>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, reload] = useStatus();
  const running = !!status && status.phase !== 'idle';

  useEffect(() => {
    if (pad) return;
    let active = true;
    setResult(undefined); setError('');
    window.api.boxArtOptions(game.id, kind, query || undefined).then(r => { if (active) setResult(r); })
      .catch(err => { if (active) { setResult({ items: [], base: true, title: '' }); setError(ipcMessage(err, 'Não foi possível procurar agora.')); } });
    return () => { active = false; };
    // A base recém-baixada acrescenta opções.
  }, [game.id, kind, query, pad, status?.baseAt]);

  async function pick(token: string) {
    if (busy) return;
    setBusy(true); setError('');
    try { setRetroState(await window.api.boxArtPick(game.id, kind, token)); sfx.accept(); close(); }
    catch (err) { sfx.error(); setError(ipcMessage(err, 'Não foi possível baixar esta imagem. Tente outra.')); setBusy(false); }
  }
  return <Modal initial={pad ? 'key-0' : 'found-kind-' + kind} close={pad ? () => setPad(false) : close}>
    <h2 id="folder-title">{pad ? 'Procurar por título' : `Trocar arte · ${game.title}`}</h2>
    {pad ? <TextPad value={typed} change={text => setTyped(text.slice(0, 200))} cancel={search} /> : <div className="art-finder">
      <div className="rs-tabs">
        {kinds.map(k => <button key={k} {...nav('found-kind-' + k)} aria-current={k === kind ? 'page' : undefined} onClick={() => setKind(k)}>{NAMES[k]}</button>)}
        <button {...nav('found-query')} onClick={() => { setTyped(query || result?.title || game.title); setPad(true); }}>{query ? `Busca: ${query}` : 'Procurar pelo nome'}</button>
        {query && <button {...nav('found-query-clear')} onClick={() => { setQuery(''); focusByKey('found-query', false); }}>Voltar ao nome do jogo</button>}
      </div>
      {error && <p role="alert">{error}</p>}
      {result?.similar && <p role="status">{SIMILAR}</p>}
      {!result ? <p role="status">Procurando…</p> : result.items.length ? <div className={'found-grid scroll ' + kind}>
        {result.items.map((o, i) => <button key={o.token} {...nav('found-' + i)} disabled={busy || catalogReadOnly} onClick={() => void pick(o.token)}>
          <img src={'gameimg://boxart/' + o.token} alt="" loading="lazy" /><span>{o.label}</span><small>{o.source}</small>
        </button>)}
      </div> : <p role="status">{result.message ?? 'Nada encontrado com este nome. Procure por uma parte dele, de preferência em inglês.'}</p>}
      {result && !result.base && !running && status?.message && <p role="alert">{status.message}</p>}
      {result && !result.base && <div className="rs-tabs">
        <button {...nav('found-base')} disabled={running} onClick={() => void window.api.boxArtStart('base').then(reload, err => setError(ipcMessage(err, 'Não foi possível baixar.')))}>
          {running ? progressText(status) : 'Baixar base de cartuchos e discos (112 MB)'}</button>
      </div>}
      <footer><button {...nav('found-close')} disabled={busy} onClick={close}>Voltar</button></footer>
    </div>}
  </Modal>;
}
