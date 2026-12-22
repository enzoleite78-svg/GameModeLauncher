// Revistas e guias (v1.4): a coleção baixada, a busca no Internet Archive e o andamento dos downloads.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReadingItem, ReadingResult, ReadingStatus } from '../../shared/reading';
import { focusByKey } from '../lib/nav';
import { readingPage } from '../lib/museum';
import { ipcMessage } from '../lib/retro';
import { sfx } from '../lib/sound';
import { catalogReadOnly } from '../lib/store';
import { Modal, nav, TextPad } from './Modal';

const IDEAS = {
  magazine: ['Nintendo Power', 'Ação Games', 'Super Game Power', 'Gamers', 'EGM Brasil', 'PlayStation', 'GamePro', 'Sega'],
  guide: ['Zelda', 'Pokemon', 'Mario', 'Final Fantasy', 'Resident Evil', 'Metroid', 'Chrono Trigger', 'Detonado'],
};

/** Andamento dos downloads, consultado só com a tela aberta. */
export function useReadingStatus(done: () => void) {
  const [status, setStatus] = useState<ReadingStatus>();
  const reload = useRef(async () => {});
  const finished = useRef(done);
  finished.current = done;
  useEffect(() => {
    let active = true, before = '';
    reload.current = async () => {
      const next = await window.api.readingStatus().catch(() => undefined);
      if (!active || !next) return;
      if (before && before !== next.title) finished.current();
      before = next.title ?? '';
      setStatus(next);
    };
    void reload.current();
    const timer = setInterval(() => void reload.current(), 700);
    return () => { active = false; clearInterval(timer); };
  }, []);
  return [status, () => reload.current()] as const;
}

export function ReadingProgress({ status }: { status?: ReadingStatus }) {
  if (!status?.title) return status?.message ? <p role="status">{status.message}</p> : null;
  const ratio = status.total && status.total < 500 ? Math.min(1, status.done / status.total) : 0;
  return <div className="read-progress" role="status">
    <span>Baixando “{status.title}”: página {status.done}{ratio ? ` de ${status.total}` : ''}{status.waiting ? ` · mais ${status.waiting} na fila` : ''}</span>
    <i style={{ transform: `scaleX(${ratio})` }} />
    <button {...nav('read-cancel')} onClick={() => void window.api.readingCancel()}>Cancelar</button>
  </div>;
}

/** Resultados com capa. Uma publicação com várias edições abre a lista delas. */
export function ReadingResults({ items, pick, prefix = 'found' }: { items: ReadingResult[]; pick: (item: ReadingResult) => void; prefix?: string }) {
  return <div className="read-grid scroll">{items.map((r, i) => <button key={r.token} {...nav(prefix + '-' + i)} disabled={catalogReadOnly || r.owned} onClick={() => pick(r)}>
    <img src={'gameimg://reading/cover/' + r.token} alt="" loading="lazy" /><span>{r.title}</span>
    <small>{r.owned ? 'Já baixada' : [r.year, r.pages && r.pages < 500 && r.pages + ' páginas'].filter(Boolean).join(' · ') || 'Baixar'}</small>
  </button>)}</div>;
}

export function ReadingRoom({ start, read, close }: { start: 'magazine' | 'guide'; read: (item: ReadingItem) => void; close: () => void }) {
  const [kind, setKind] = useState(start);
  const [mine, setMine] = useState<ReadingItem[]>();
  const [view, setView] = useState<'mine' | 'search' | 'parts'>('mine');
  const [pad, setPad] = useState(false);
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [portuguese, setPortuguese] = useState(false);
  const [found, setFound] = useState<ReadingResult[]>();
  const [parts, setParts] = useState<ReadingResult[]>([]);
  const [more, setMore] = useState(false);
  const [message, setMessage] = useState('');
  const [remove, setRemove] = useState<ReadingItem>();
  const page = useRef(1), turn = useRef(0);
  const load = () => window.api.readingList().then(setMine).catch(() => setMine([]));
  const [status, reload] = useReadingStatus(() => { void load(); setFound(f => f?.slice()); });
  useEffect(() => { void load(); }, []);
  const list = (mine ?? []).filter(i => i.kind === kind).sort((a, b) => b.added - a.added);

  async function search(text: string, next = false, only = portuguese) {
    const now = ++turn.current;
    page.current = next ? page.current + 1 : 1;
    setQuery(text); setView('search'); setMessage('');
    if (!next) setFound(undefined);
    try {
      const r = await window.api.readingSearch(kind, text, page.current, only);
      if (now !== turn.current) return;
      setFound(old => next ? [...old ?? [], ...r.items] : r.items);
      setMore(r.more); setMessage(next ? '' : r.message ?? '');
    } catch (err) { if (now === turn.current) { setFound(old => old ?? []); setMessage(ipcMessage(err, 'Não foi possível procurar agora. Confira a conexão.')); } }
  }
  async function pick(item: ReadingResult) {
    setMessage('');
    try {
      const r = await window.api.readingStart(item.token);
      if (r.parts) { setParts(r.parts); setView('parts'); requestAnimationFrame(() => focusByKey('part-0', false)); return; }
      sfx.accept();
      setMessage(`“${item.title}” entrou na fila.`);
      await reload();
    } catch (err) { sfx.error(); setMessage(ipcMessage(err, 'Não foi possível baixar.')); }
  }
  const back = () => {
    if (pad) return setPad(false);
    if (remove) return setRemove(undefined);
    if (view === 'parts') return setView('search');
    if (view === 'search') { turn.current++; setView('mine'); return; }
    close();
  };
  // Trocar de tela devolve o foco a um ponto que existe nela.
  useLayoutEffect(() => { if (!pad && !remove) focusByKey(view === 'mine' ? 'read-tab-' + kind : view === 'parts' ? 'part-0' : 'read-search', false); }, [view, pad, !!remove]);
  if (pad) return <Modal initial="key-0" close={back}>
    <h2 id="folder-title">{kind === 'magazine' ? 'Procurar revista' : 'Procurar guia'}</h2>
    <TextPad value={draft} change={text => { setDraft(text.slice(0, 120)); setPad(false); void search(text.slice(0, 120)); }} cancel={() => setPad(false)} />
  </Modal>;
  if (remove) return <Modal initial="read-keep" close={back}>
    <h2 id="folder-title">Remover “{remove.title}”?</h2><p>As páginas vão para a Lixeira.</p>
    <footer><button {...nav('read-keep')} onClick={back}>Manter</button>
      <button {...nav('read-remove-ok')} className="folder-primary" onClick={() => void window.api.readingRemove(remove.id).then(load, err => setMessage(ipcMessage(err, 'Não foi possível remover.'))).then(() => setRemove(undefined))}>Remover</button></footer>
  </Modal>;
  return <Modal initial={'read-tab-' + start} close={back}><div className="reading-room">
    <h2 id="folder-title">{view === 'parts' ? 'Escolha a edição' : 'Revistas e guias'}</h2>
    {view !== 'parts' && <div className="rs-tabs">
      {(['magazine', 'guide'] as const).map(k => <button key={k} {...nav('read-tab-' + k)} aria-current={k === kind ? 'page' : undefined}
        onClick={() => { turn.current++; setKind(k); setView('mine'); setMessage(''); }}>{k === 'magazine' ? 'Revistas' : 'Guias e detonados'}</button>)}
      <button {...nav('read-search')} onClick={() => { setDraft(query); setPad(true); }}>{view === 'search' && query ? `Busca: ${query}` : 'Procurar para baixar'}</button>
      <button {...nav('read-portuguese')} role="switch" aria-checked={portuguese} onClick={() => { setPortuguese(!portuguese); if (view === 'search') void search(query, false, !portuguese); }}>Só em português: {portuguese ? 'sim' : 'não'}</button>
    </div>}
    <ReadingProgress status={status} />
    {message && <p role="status">{message}</p>}
    {view === 'mine' && <>
      {list.length ? <div className="read-grid scroll">{list.map(i => <div key={i.id} className="read-own">
        <button {...nav('read-' + i.id)} onClick={() => { sfx.accept(); read(i); }}><img src={readingPage(i, 0)} alt="" loading="lazy" /><span>{i.title}</span>
          <small>{i.page ? `Página ${i.page + 1} de ${i.pages}` : i.pages + ' páginas'}</small></button>
        <button {...nav('read-del-' + i.id)} className="read-del" disabled={catalogReadOnly} onClick={() => setRemove(i)}>Remover</button>
      </div>)}</div> : mine && <p>{kind === 'magazine' ? 'Nenhuma revista baixada ainda.' : 'Nenhum guia baixado ainda.'} Escolha uma sugestão ou procure pelo nome.</p>}
      <div className="rs-tabs read-ideas">{IDEAS[kind].map((t, i) => <button key={t} {...nav('read-idea-' + i)} onClick={() => void search(t)}>{t}</button>)}</div>
    </>}
    {view === 'search' && (!found ? <p role="status">Procurando no Internet Archive…</p> : <>
      <ReadingResults items={found} pick={item => void pick(item)} />
      {more && <button {...nav('read-more')} className="read-more" onClick={() => void search(query, true)}>Mostrar mais</button>}
    </>)}
    {view === 'parts' && <ReadingResults items={parts} prefix="part" pick={item => void pick(item)} />}
    <footer><small>Páginas públicas do Internet Archive.</small><button {...nav('read-close')} onClick={back}>{view === 'mine' ? 'Fechar' : 'Voltar'}</button></footer>
  </div></Modal>;
}
