// Montar a caixa (v1.4): frente, verso, lombada, cartucho ou disco e livrinho de um jogo, com a caixa ao lado.
// Inspirado no Art Studio e no Manual Studio do BoxShelf (GPL-3.0). As escolhas usam os motores de artes e de manuais.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { BoxArtOptions, FoundKind } from '../../shared/boxArt';
import type { ReadingResult } from '../../shared/reading';
import { displayTitle, retroArtUrl, shelfOf, systemById, type ArtKind, type RetroGame } from '../../shared/retro';
import type { RetroManualInfo, RetroState } from '../../shared/types';
import { onAction } from '../lib/input';
import { focusByKey } from '../lib/nav';
import { ipcMessage, setRetroState } from '../lib/retro';
import { sfx } from '../lib/sound';
import { catalogReadOnly } from '../lib/store';
import { coverUrl } from '../screens/RetroPicker';
import { progressText, SIMILAR, useStatus } from './ArtFinder';
import { Modal, nav, TextPad } from './Modal';
import { ReadingProgress, ReadingResults, useReadingStatus } from './ReadingRoom';
import { ImageReader } from './RetroMedia';
import { manualPages } from './RetroManualPanel';

type Part = FoundKind | 'manual';
const PARTS: [Part, string][] = [['front', 'Frente'], ['back', 'Verso'], ['spine', 'Lombada'], ['media', 'Cartucho ou disco'], ['manual', 'Livrinho'], ['logo', 'Logo'], ['hero', 'Fundo']];
const VIEWS = ['front', 'spine', 'back', 'open'] as const;

export function BoxStudio({ game, state, close }: { game: RetroGame; state: RetroState; close: () => void }) {
  const data = state.data, title = displayTitle(data, game), hue = systemById(shelfOf(game))?.hue ?? 210;
  const [part, setPart] = useState<Part>('front');
  const [side, setSide] = useState<typeof VIEWS[number]>('front');
  const [query, setQuery] = useState('');
  const [pad, setPad] = useState(false), [typed, setTyped] = useState('');
  const search = () => { setQuery(typed.trim()); setPad(false); requestAnimationFrame(() => focusByKey('found-query', false)); };
  const [options, setOptions] = useState<BoxArtOptions>();
  const [manuals, setManuals] = useState<{ items: ReadingResult[]; message?: string }>();
  const [parts, setParts] = useState<ReadingResult[]>();
  const [manual, setManual] = useState<RetroManualInfo | null>(null);
  const [reader, setReader] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [status, reload] = useStatus();
  const loadManual = () => window.api.retroManualInfo(game.id).then(setManual).catch(() => setManual(null));
  const [reading, reloadReading] = useReadingStatus(() => void loadManual());
  const searching = !!status && status.phase !== 'idle';
  const art = (k: ArtKind) => retroArtUrl(data, game.id, k);
  const front = coverUrl(data, game);
  const pages = manual?.kind === 'pages' ? manualPages(game.id, manual) : [];
  const have = (p: Part) => p === 'manual' ? !!manual : p === 'front' ? !!front : !!art(p);
  const missing = PARTS.filter(([p]) => p !== 'manual' && !have(p)).length;
  useEffect(() => { void loadManual(); }, [game.id]);

  // As opções da parte aberta. A base recém-baixada acrescenta versões.
  const turn = useRef(0);
  useEffect(() => {
    if (pad) return;
    const now = ++turn.current;
    setOptions(undefined); setManuals(undefined); setParts(undefined);
    const fail = (err: unknown) => { if (now === turn.current) { setOptions({ items: [], base: true, title: '' }); setManuals({ items: [] }); setMessage(ipcMessage(err, 'Não foi possível procurar agora.')); } };
    if (part === 'manual') window.api.readingManuals(game.id, query || undefined).then(r => { if (now === turn.current) setManuals(r); }, fail);
    else window.api.boxArtOptions(game.id, part, query || undefined).then(r => { if (now === turn.current) setOptions(r); }, fail);
    return () => { turn.current++; };
  }, [game.id, part, query, pad, status?.baseAt]);
  // A prévia acompanha a parte escolhida.
  const open = (p: Part) => { setPart(p); setMessage(''); setSide(p === 'back' || p === 'spine' ? p : p === 'media' || p === 'manual' ? 'open' : 'front'); };
  const turnBox = () => setSide(s => VIEWS[(VIEWS.indexOf(s) + 1) % VIEWS.length]);
  useEffect(() => onAction(a => { if (a !== 'x' || pad || reader) return false; turnBox(); return true; }), [pad, reader]);

  async function act(task: () => Promise<string | void>, failed: string) {
    if (busy) return;
    setBusy(true); setMessage('');
    try { const text = await task(); sfx.accept(); if (text) setMessage(text); }
    catch (err) { sfx.error(); setMessage(ipcMessage(err, failed)); }
    finally { setBusy(false); }
  }
  const pick = (token: string) => act(async () => { setRetroState(await window.api.boxArtPick(game.id, part as FoundKind, token)); return 'Pronto, trocada.'; }, 'Não foi possível baixar esta imagem. Tente outra.');
  const own = () => act(async () => {
    if (part === 'manual') setManual(await window.api.retroManualChoose(game.id, false));
    else setRetroState(await window.api.retroArtChoose(game.id, part));
  }, 'Não foi possível usar este arquivo.');
  const clear = () => act(async () => { setRetroState(await window.api.retroArtEdit(game.id, part as FoundKind, false)); focusByKey('part-' + part, false); }, 'Não foi possível remover.');
  const complete = () => act(async () => {
    const r = await window.api.boxArtComplete(game.id);
    setRetroState(r.state);
    if (!manual) {
      // O livrinho vem da coleção do console, quando existe um com o mesmo título.
      const [best] = (await window.api.readingManuals(game.id).catch(() => ({ items: [] as ReadingResult[] }))).items;
      if (best?.pages && !(await window.api.readingStart(best.token)).parts) await reloadReading();
    }
    return r.saved ? `${r.saved === 1 ? '1 parte adicionada' : r.saved + ' partes adicionadas'}.` : 'Nenhuma parte nova encontrada.';
  }, 'Não foi possível montar agora. Confira a conexão.');
  const download = (item: ReadingResult) => act(async () => {
    const r = await window.api.readingStart(item.token);
    if (r.parts) { setParts(r.parts); requestAnimationFrame(() => focusByKey('manual-0', false)); return; }
    await reloadReading();
  }, 'Não foi possível baixar este manual.');

  if (pad) return <Modal initial="key-0" close={() => setPad(false)}>
    <h2 id="folder-title">Procurar por título</h2>
    <TextPad value={typed} change={text => setTyped(text.slice(0, 120))} cancel={search} />
  </Modal>;
  return <Modal initial="found-kind-front" close={parts ? () => setParts(undefined) : close}><div className="box-studio art-finder" style={{ '--hue': hue } as CSSProperties}>
    <h2 id="folder-title">Montar a caixa · {title}</h2>
    <div className="studio-side">
      <button {...nav('studio-turn')} className={'studio-box view-' + side} aria-label="Virar a caixa" onClick={turnBox}>
        <span className="studio-stage"><span className="studio-case">
          <i className="face-front">{front ? <img src={front} alt="" /> : <b>{title}</b>}</i>
          <i className="face-back">{art('back') ? <img src={art('back')} alt="" /> : <b>Sem verso</b>}</i>
          <i className="face-spine">{art('spine') ? <img src={art('spine')} alt="" /> : <b>{title}</b>}</i><i className="face-edge" />
        </span>
        <span className="studio-inside">
          <i>{pages[0] ? <img src={pages[0]} alt="" /> : <b>{manual ? 'Manual em PDF' : 'Sem livrinho'}</b>}</i><i>{art('media') ? <img src={art('media')} alt="" /> : <b>Sem cartucho ou disco</b>}</i>
        </span></span>
      </button>
      <p>{{ front: 'Frente', spine: 'Lombada', back: 'Verso', open: 'Dentro da caixa' }[side]} · X vira</p>
      <button {...nav('studio-auto')} className="folder-primary" disabled={busy || catalogReadOnly || !missing && !!manual} onClick={() => void complete()}>{busy ? 'Aguarde…' : missing || !manual ? 'Montar sozinho' : 'Caixa completa'}</button>
      <button {...nav('found-close')} onClick={close}>Voltar</button>
    </div>
    <div className="studio-main">
      <div className="rs-tabs">{PARTS.map(([p, name]) => <button key={p} {...nav('found-kind-' + p)} aria-current={p === part ? 'page' : undefined} onClick={() => open(p)}>
        <span className={'studio-dot' + (have(p) ? ' ok' : '')} aria-label={have(p) ? 'Pronto' : 'Falta'} />{name}</button>)}</div>
      <div className="rs-tabs">
        <button {...nav('found-query')} onClick={() => { setTyped(query || options?.title || title); setPad(true); }}>{query ? `Busca: ${query}` : 'Procurar pelo nome'}</button>
        {query && <button {...nav('found-query-clear')} onClick={() => { setQuery(''); focusByKey('found-query', false); }}>Voltar ao nome do jogo</button>}
        <button {...nav('studio-own')} disabled={busy || catalogReadOnly} onClick={() => void own()}>{part === 'manual' ? 'Usar PDF ou CBZ meu' : 'Usar imagem minha'}</button>
        {part !== 'manual' && have(part) && <button {...nav('studio-clear')} disabled={busy || catalogReadOnly} onClick={() => void clear()}>Remover</button>}
        {part === 'manual' && manual && <button {...nav('studio-read')} onClick={() => manual.kind === 'pages' ? setReader(true) : void window.api.retroManualPdf(game.id).catch(err => setMessage(ipcMessage(err, 'Não foi possível abrir.')))}>Ler o livrinho</button>}
      </div>
      {part === 'manual' && <ReadingProgress status={reading} />}
      {message && <p role="status">{message}</p>}
      {part !== 'manual' && options?.similar && <p role="status">{SIMILAR}</p>}
      {part === 'manual' ? !manuals ? <p role="status">Procurando manuais…</p>
        : (parts ?? manuals.items).length ? <ReadingResults key={parts ? 'parts' : 'all'} items={parts ?? manuals.items} prefix="manual" pick={item => void download(item)} /> : <p role="status">{manuals.message ?? 'Nenhum manual encontrado.'}</p>
        : !options ? <p role="status">Procurando…</p> : options.items.length ? <div className={'found-grid scroll ' + part}>
          {options.items.map((o, i) => <button key={o.token} {...nav('found-' + i)} disabled={busy || catalogReadOnly} onClick={() => void pick(o.token)}>
            <img src={'gameimg://boxart/' + o.token} alt="" loading="lazy" /><span>{o.label}</span><small>{o.source}</small>
          </button>)}
        </div> : <p role="status">{options.message ?? 'Nada encontrado com este nome. Procure por uma parte dele, de preferência em inglês.'}</p>}
      {part !== 'manual' && options && !options.base && <div className="rs-tabs">
        <button {...nav('found-base')} disabled={searching} onClick={() => void window.api.boxArtStart('base').then(reload, err => setMessage(ipcMessage(err, 'Não foi possível baixar.')))}>
          {searching ? progressText(status) : 'Baixar base de versos, lombadas e discos (112 MB)'}</button>
      </div>}
    </div>
    {reader && <ImageReader pages={pages} close={() => { setReader(false); requestAnimationFrame(() => focusByKey('studio-read', false)); }} />}
  </div></Modal>;
}
