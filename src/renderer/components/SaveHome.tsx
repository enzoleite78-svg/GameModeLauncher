// Pasta única de saves (v1.5): escolher a pasta, revisar, copiar e desfazer, um emulador por vez.
import { useEffect, useState } from 'react';
import type { SaveHomeProgress, SaveHomeReview, SaveHomeState } from '../../shared/saveHome';
import { ipcMessage } from '../lib/retro';
import { focusByKey } from '../lib/nav';
import { sfx } from '../lib/sound';
import { catalogReadOnly } from '../lib/store';
import { Modal, nav } from './Modal';

type Toast = (text: string, tone?: 'info' | 'ok' | 'warn') => void;
const size = (n: number) => n >= 1e9 ? (n / 1e9).toFixed(1).replace('.', ',') + ' GB' : n >= 1e6 ? Math.round(n / 1e6) + ' MB' : Math.max(n ? 1 : 0, Math.round(n / 1e3)) + ' KB';
const count = (n: number) => n.toLocaleString('pt-BR') + (n === 1 ? ' arquivo' : ' arquivos');
const openFolder = (id: string | null, toast: Toast) => window.api.saveHomeOpen(id).catch(err => toast(ipcMessage(err, 'Não foi possível abrir a pasta.'), 'warn'));

export function SaveHomePanel({ home, toast, changed }: { home: SaveHomeState | null; toast: Toast; changed: (s: SaveHomeState) => void }) {
  const moved = home?.items.filter(i => i.status === 'moved').length ?? 0, linked = home?.items.filter(i => i.status === 'linked').length ?? 0;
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
      close();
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
