// Pasta única de saves (v1.5): escolher a pasta, revisar, copiar e desfazer, um emulador por vez.
import { useEffect, useRef, useState } from 'react';
import type { SaveHomeProgress, SaveHomeReview, SaveHomeState } from '../../shared/saveHome';
import { ipcMessage } from '../lib/retro';
import { focusByKey } from '../lib/nav';
import { sfx } from '../lib/sound';
import { catalogReadOnly } from '../lib/store';
import { outOfCloud, RelinkFolders, type FolderAt } from './EmulatorFolders';
import { Modal, nav } from './Modal';

type Toast = (text: string, tone?: 'info' | 'ok' | 'warn') => void;
const size = (n: number) => n >= 1e9 ? (n / 1e9).toFixed(1).replace('.', ',') + ' GB' : n >= 1e6 ? Math.round(n / 1e6) + ' MB' : Math.max(n ? 1 : 0, Math.round(n / 1e3)) + ' KB';
const count = (n: number) => n.toLocaleString('pt-BR') + (n === 1 ? ' arquivo' : ' arquivos');
/** Depois de mudar os saves de lugar: o que falta ligar na nuvem. Sem resposta, a cópia já feita não muda. */
const toLink = (ids: string[], off: boolean) => window.api.emulatorFolders().then(v => outOfCloud(v, ids, off), () => []);
const openFolder = (id: string | null, toast: Toast) => window.api.saveHomeOpen(id).catch(err => toast(ipcMessage(err, 'Não foi possível abrir a pasta.'), 'warn'));

export function SaveHomePanel({ home, toast, changed, all, busy }: { all: () => void; busy: boolean; home: SaveHomeState | null; toast: Toast; changed: (s: SaveHomeState) => void }) {
  const moved = home?.items.filter(i => i.status === 'moved').length ?? 0, linked = home?.items.filter(i => i.status === 'linked').length ?? 0;
  const left = home?.items.filter(i => i.status === 'ready' || i.status === 'linkable').length ?? 0;
  const choose = async () => {
    try {
      const next = await window.api.saveHomeChoose();
      if (next) { changed(next); sfx.accept(); toast('Pasta dos saves escolhida.', 'ok'); }
    } catch (err) { sfx.error(); toast(ipcMessage(err, 'Não foi possível usar essa pasta.'), 'warn'); }
  };
  return <section className="rs-emu rs-home">
    <div className="rs-emu-head"><strong>Todos os saves em uma pasta</strong>{!!(moved + linked) && <span>{moved + linked} {moved + linked === 1 ? 'emulador' : 'emuladores'}{linked ? `, ${linked} por atalho` : ''}</span>}</div>
    <p className="rs-note">{home?.root ?? 'Escolha uma pasta e depois use "Guardar saves na minha pasta" em cada emulador abaixo. Os saves de hoje são copiados e os originais ficam onde estão.'}</p>
    <div className="rs-actions">
      <button {...nav('rs-home-choose')} disabled={catalogReadOnly || !home || !!moved} title={moved ? 'Desfaça os emuladores antes de trocar a pasta.' : undefined} onClick={choose}>{home?.root ? 'Trocar pasta' : 'Escolher pasta'}</button>
      {home?.root && left > 1 && <button {...nav('rs-home-all')} disabled={catalogReadOnly || busy} onClick={all}>Guardar todos os saves</button>}
      {home?.root && <button {...nav('rs-home-open')} onClick={() => openFolder(null, toast)}>Abrir pasta</button>}
    </div>
  </section>;
}

const itemOf = (home: SaveHomeState | null, id: string) => home?.items.find(i => i.id === id);

export function SaveHomeNote({ home, id }: { home: SaveHomeState | null; id: string }) {
  const item = itemOf(home, id);
  return item ? <p className="rs-note">{item.status === 'moved' ? 'Saves na pasta única: ' : item.status === 'linked' ? 'Atalho na pasta única: ' : item.status !== 'unavailable' ? 'Saves: ' : 'Pasta única: '}{item.note}</p> : null;
}

export function SaveHomeButtons({ home, id, busy, toast, open, changed }: { changed: (s: SaveHomeState) => void; home: SaveHomeState | null; id: string; busy: boolean; toast: Toast; open: (undo: boolean) => void }) {
  const item = itemOf(home, id);
  if (!item || item.status === 'unavailable') return null;
  const link = async (on: boolean) => {
    if (!home!.root) { toast('Escolha a pasta dos saves primeiro.', 'info'); focusByKey('rs-home-choose', false); return; }
    try {
      changed(await window.api.saveHomeLink(id, on));
      sfx.accept();
      toast(on ? 'Atalho criado na pasta única.' : 'Atalho retirado. Os saves continuam no emulador.', 'ok');
    } catch (err) { sfx.error(); toast(ipcMessage(err, 'Não foi possível criar o atalho.'), 'warn'); }
  };
  if (item.status === 'linkable') return <button {...nav('rs-saves-' + id)} disabled={busy} onClick={() => link(true)}>Criar atalho dos saves</button>;
  if (item.status === 'linked') return <>
    <button {...nav('rs-saves-open-' + id)} onClick={() => openFolder(id, toast)}>Abrir saves</button>
    <button {...nav('rs-saves-' + id)} disabled={busy} onClick={() => link(false)}>Tirar atalho</button>
  </>;
  if (item.status === 'moved') return <>
    <button {...nav('rs-saves-open-' + id)} onClick={() => openFolder(id, toast)}>Abrir saves</button>
    <button {...nav('rs-saves-' + id)} disabled={busy} onClick={() => open(true)}>Voltar saves ao lugar de antes</button>
  </>;
  return <button {...nav('rs-saves-' + id)} disabled={busy}
    onClick={() => { if (home!.root) open(false); else { toast('Escolha a pasta dos saves primeiro.', 'info'); focusByKey('rs-home-choose', false); } }}>Guardar saves na minha pasta</button>;
}

export function SaveHomeModal({ id, undo, close, toast }: { id: string; undo: boolean; close: () => void; toast: Toast }) {
  const [review, setReview] = useState<SaveHomeReview | null>(null);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [progress, setProgress] = useState<SaveHomeProgress | null>(null);
  const [link, setLink] = useState<FolderAt[]>([]);
  const load = () => {
    setReview(null);
    window.api.saveHomeReview(id, undo).then(setReview, err => setError(ipcMessage(err, 'Não foi possível revisar os saves.')));
  };
  useEffect(load, [id, undo]);
  useEffect(() => window.api.onSaveHomeProgress(setProgress), []);
  const apply = async () => {
    setError('');
    setProgress(null);
    setWorking(true);
    focusByKey('rs-home-cancel', false);
    try {
      const r = await window.api.saveHomeApply(review!.token);
      sfx.accept();
      toast(undo ? 'Os saves voltaram ao lugar de antes.' : r.copied ? `${count(r.copied)} copiado${r.copied === 1 ? '' : 's'} e conferido${r.copied === 1 ? '' : 's'}.` : 'Pasta de saves pronta.', 'ok');
      if (r.unlinked) toast('O Windows não deixou criar o atalho dos save states nessa pasta.', 'warn');
      const left = await toLink([id], !undo);
      if (left.length) setLink(left); else close();
    } catch (err) {
      sfx.error();
      setError(ipcMessage(err, 'Não foi possível concluir.'));
      setWorking(false);
      load();
    }
  };
  const cancel = () => { if (working) void window.api.saveHomeCancel(); else close(); };
  const part = progress?.total ? Math.min(1, progress.done / progress.total) : 0;
  const tight = !!review && review.copyBytes > review.free;
  if (link.length) return <RelinkFolders items={link} moved toast={toast} close={close} />;
  return <Modal initial="rs-home-cancel" close={cancel}>
    <h2 id="folder-title">{undo ? 'Voltar os saves ao lugar de antes' : 'Guardar saves na minha pasta'}</h2>
    {error && <p className="rs-cheevos-warn" role="alert">{error}</p>}
    {!review && !error && <p className="rs-note">Lendo os saves…</p>}
    {review && <>
      <ul className="rs-cheevos-changes rs-home-moves">{review.moves.map(m => <li key={m.label + m.from}>
        <div><b>{m.label}</b><small>De {m.from}</small><small>Para {m.to}</small></div>
        <span>{m.files ? `${count(m.files)} · ${size(m.bytes)}` : 'vazia'}</span></li>)}</ul>
      <p className="rs-note">{review.copyFiles ? `Vou copiar ${count(review.copyFiles)} (${size(review.copyBytes)}). Livre no destino: ${size(review.free)}.` : 'Não há nada para copiar.'}
        {' '}{undo ? 'A cópia na pasta única continua lá.' : 'Os originais ficam onde estão.'}</p>
      {!!(review.replaced + review.kept) && <p className="rs-note">{count(review.replaced + review.kept)} com versões diferentes: vale a mais nova. {!!review.replaced && 'A substituída vai para "Versões anteriores".'}</p>}
      {!!review.links.length && <p className="rs-note">{undo ? 'O atalho dos save states sai da pasta única. Eles continuam no emulador.' : `O ${review.name} não deixa mudar a pasta dos save states. Vou criar um atalho para ela na pasta única.`}</p>}
      {review.notes.map(n => <p key={n} className="rs-note">{n}</p>)}
      {review.running && <p className="rs-cheevos-warn">Feche o {review.name} para continuar.</p>}
      {tight && <p className="rs-cheevos-warn">Não há espaço livre suficiente nesse disco.</p>}
      <details className="rs-cheevos-others"><summary {...nav('rs-home-details')}>O que muda na configuração do {review.name}</summary>
        <p className="rs-note">{review.config}</p>
        <ul className="rs-home-changes">{review.changes.map(c => <li key={c.key}><code>{c.key}</code> → {c.after || 'como era antes'}</li>)}</ul>
        <p className="rs-note">Antes de gravar, o launcher guarda uma cópia desse arquivo.</p></details>
    </>}
    {working && <div className="rs-home-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)}>
      <i style={{ transform: `scaleX(${part})` }} /><span>{progress?.total ? `${size(progress.done)} de ${size(progress.total)}` : 'Preparando…'}</span></div>}
    <footer>
      <button {...nav('rs-home-cancel')} onClick={cancel}>{working ? 'Parar' : 'Cancelar'}</button>
      <button {...nav('rs-home-ok')} className="folder-primary" disabled={!review || working || review.running || tight} onClick={apply}>{undo ? 'Voltar saves' : 'Copiar e usar esta pasta'}</button>
    </footer>
  </Modal>;
}

// ---------- Todos de uma vez (v1.6) ----------
interface Row { id: string; name: string; link: boolean; on: boolean; review?: SaveHomeReview; error?: string; done?: boolean }

export function SaveHomeAllModal({ home, names, close, changed, toast }: {
  home: SaveHomeState; names: Map<string, string>; close: () => void; changed: (s: SaveHomeState) => void; toast: Toast;
}) {
  const [rows, setRows] = useState<Row[]>(() => home.items.filter(i => i.status === 'ready' || i.status === 'linkable')
    .map(i => ({ id: i.id, name: names.get(i.id) ?? 'Emulador', link: i.status === 'linkable', on: true })));
  const [reading, setReading] = useState(true);
  const [current, setCurrent] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const [progress, setProgress] = useState<SaveHomeProgress | null>(null);
  const [link, setLink] = useState<FolderAt[]>([]), [linking, setLinking] = useState(false);
  const stop = useRef(false);
  const patch = (id: string, value: Partial<Row>) => setRows(list => list.map(r => r.id === id ? { ...r, ...value } : r));
  useEffect(() => {
    let active = true;
    void (async () => {
      for (const row of rows) {
        if (!active) return;
        if (row.link) continue;
        try { const review = await window.api.saveHomeReview(row.id, false); if (active) patch(row.id, { review, on: !review.running, error: review.running ? 'Feche o emulador para incluir.' : undefined }); }
        catch (err) { if (active) patch(row.id, { on: false, error: ipcMessage(err, 'Não foi possível ler os saves.') }); }
      }
      if (active) setReading(false);
    })();
    return () => { active = false; };
  }, []);
  useEffect(() => window.api.onSaveHomeProgress(setProgress), []);
  const chosen = rows.filter(r => r.on && !r.done);
  const bytes = chosen.reduce((n, r) => n + (r.review?.copyBytes ?? 0), 0);
  const free = rows.find(r => r.review)?.review?.free ?? Infinity, tight = bytes > free;
  const run = async () => {
    stop.current = false;
    let ok = 0, failed = 0;
    const moved: string[] = [];
    focusByKey('rs-all-cancel', false);
    for (const row of chosen) {
      if (stop.current) break;
      setCurrent(row.id);
      setProgress(null);
      patch(row.id, { error: undefined });
      try {
        // Cada emulador passa pela mesma revisão e conferência do botão individual.
        if (row.link) await window.api.saveHomeLink(row.id, true);
        else await window.api.saveHomeApply((await window.api.saveHomeReview(row.id, false)).token);
        patch(row.id, { done: true });
        ok++;
        if (!row.link) moved.push(row.id);
      } catch (err) { failed++; patch(row.id, { on: false, error: ipcMessage(err, 'Não foi possível concluir.') }); }
    }
    setCurrent(null);
    setEnded(true);
    changed(await window.api.saveHome());
    const left = moved.length ? await toLink(moved, true) : [];
    setLink(left);
    (failed || stop.current ? sfx.error : sfx.accept)();
    toast(`${ok} ${ok === 1 ? 'emulador pronto' : 'emuladores prontos'}${failed ? `, ${failed} com aviso` : ''}.`, failed || stop.current ? 'warn' : 'ok');
    requestAnimationFrame(() => focusByKey(left.length ? 'rs-all-link' : 'rs-all-cancel', false));
  };
  const cancel = () => { if (current) { stop.current = true; void window.api.saveHomeCancel(); } else close(); };
  const part = progress?.total ? Math.min(1, progress.done / progress.total) : 0;
  if (linking) return <RelinkFolders items={link} moved toast={toast} close={close} />;
  return <Modal initial="rs-all-cancel" close={cancel}>
    <h2 id="folder-title">Guardar todos os saves na minha pasta</h2>
    <p className="rs-note">{ended ? 'Confira o resultado de cada emulador.' : 'Marque os emuladores. Os saves são copiados e conferidos, e os originais ficam onde estão.'}</p>
    <div className="rs-all">{rows.map(r => <button key={r.id} {...nav('rs-all-' + r.id)} aria-pressed={r.on || !!r.done} disabled={reading || !!current || ended || r.done || (!r.link && !r.review) || r.review?.running}
      onClick={() => patch(r.id, { on: !r.on })}>
      <i aria-hidden>{r.done ? '✓' : current === r.id ? '…' : r.on ? '☑' : '☐'}</i><b>{r.name}</b>
      <span>{r.error ?? (r.done ? r.link ? 'Atalho criado' : 'Pronto' : r.link ? 'Atalho' : r.review ? r.review.copyFiles ? `${count(r.review.copyFiles)} · ${size(r.review.copyBytes)}` : 'Sem saves ainda' : 'Lendo…')}</span></button>)}</div>
    {!rows.length && <p className="rs-note">Todos os emuladores que têm suporte já estão na pasta.</p>}
    {!ended && !!rows.length && <p className="rs-note">{reading ? 'Lendo os saves…' : `Vou copiar ${size(bytes)}.${Number.isFinite(free) ? ` Livre no destino: ${size(free)}.` : ''}`}</p>}
    {tight && <p className="rs-cheevos-warn">Não há espaço livre suficiente. Desmarque os maiores.</p>}
    {current && <div className="rs-home-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)}>
      <i style={{ transform: `scaleX(${part})` }} /><span>{progress?.total ? `${size(progress.done)} de ${size(progress.total)}` : 'Preparando…'}</span></div>}
    <footer>
      <button {...nav('rs-all-cancel')} onClick={cancel}>{current ? 'Parar' : ended || !rows.length ? 'Fechar' : 'Cancelar'}</button>
      {ended && !!link.length && <button {...nav('rs-all-link')} className="folder-primary" onClick={() => setLinking(true)}>Ligar a nuvem na pasta nova</button>}
      {!ended && !!rows.length && <button {...nav('rs-all-ok')} className="folder-primary" disabled={reading || !!current || !chosen.length || tight} onClick={run}>Copiar e usar esta pasta</button>}
    </footer>
  </Modal>;
}
