import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import type { CaptureItem } from '../../shared/types';
import { onAction } from '../lib/input';
import { focusByKey } from '../lib/nav';
import { sfx } from '../lib/sound';
import { Modal, nav } from './Modal';

const SHOWN = 6;
const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
// URLs diferentes no protocolo, mas o visualizador e a navegação são compartilhados.
import { externalId } from '../../shared/stores';

const src = (appId: number | string, file: string, thumb = false) =>
  `gameimg://capture/${externalId(appId) ? 'pc/' + encodeURIComponent(appId) : typeof appId === 'string' ? 'retro/' + appId : appId}/${encodeURIComponent(file)}${thumb ? '?thumb=1' : ''}`;

function Viewer({ appId, items, start, close, removed }: {
  appId: number | string; items: CaptureItem[]; start: number; close: () => void; removed: (file: string) => void;
}) {
  const [index, setIndex] = useState(start);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const item = items[Math.min(index, items.length - 1)];
  const step = useCallback((delta: number) => {
    if (busy) return;
    setConfirm(false);
    setError('');
    setIndex(i => {
      const next = Math.min(items.length - 1, Math.max(0, i + delta));
      if (next !== i) sfx.move();
      return next;
    });
  }, [items.length, busy]);
  const back = useCallback(() => {
    if (busy) return;
    if (confirm) { setConfirm(false); focusByKey('viewer-delete', false); } else close();
  }, [busy, confirm, close]);
  useLayoutEffect(() => onAction(a => {
    if (a === 'lb' || a === 'rb') { step(a === 'lb' ? -1 : 1); return true; }
    if (a === 'back') { back(); return true; }
  }), [step, back]);
  useLayoutEffect(() => { if (confirm) focusByKey('viewer-cancel', false); }, [confirm]);

  async function remove() {
    if (busy || !item || typeof appId !== 'number') return;
    setBusy(true);
    setError('');
    try {
      await window.api.removeCapture(appId, item.file);
      setConfirm(false);
      removed(item.file);
      if (items.length === 1) close();
      else { setIndex(i => Math.min(i, items.length - 2)); focusByKey('viewer-delete', false); }
    } catch {
      setError('Não foi possível mover para a Lixeira.');
    } finally { setBusy(false); }
  }

  if (!item) return null;
  return <Modal initial="viewer-close" close={back}>
    <div className="viewer">
      <h2 id="folder-title">{date.format(item.time)} <small>{index + 1} de {items.length}</small></h2>
      <img key={item.file} src={src(appId, item.file)} alt="" draggable={false} />
      {confirm
        ? <footer>
          <p className="danger">Mover esta captura para a Lixeira?</p>
          <button {...nav('viewer-cancel')} onClick={() => { setConfirm(false); focusByKey('viewer-delete', false); }}>Cancelar</button>
          <button {...nav('viewer-confirm')} className="folder-primary" onClick={remove}>{busy ? 'Excluindo…' : 'Excluir'}</button>
        </footer>
        : <footer>
          {error && <p role="alert">{error}</p>}
          <button {...nav('viewer-prev')} aria-disabled={index === 0} aria-label="Captura anterior" onClick={() => step(-1)}>◀</button>
          <button {...nav('viewer-next')} aria-disabled={index === items.length - 1} aria-label="Próxima captura" onClick={() => step(1)}>▶</button>
          {typeof appId === 'number' && <button {...nav('viewer-delete')} onClick={() => setConfirm(true)}>Excluir</button>}
          <button {...nav('viewer-close')} className="folder-primary" onClick={close}>Voltar</button>
        </footer>}
    </div>
  </Modal>;
}

export function Gallery({ appId, onToast }: { appId: number | string; onToast: (t: string) => void }) {
  const [items, setItems] = useState<CaptureItem[]>();
  const [open, setOpen] = useState<number>();
  useEffect(() => {
    let active = true;
    const load = () => window.api.captures(appId).then(list => { if (active) setItems(list); })
      .catch(() => { if (active) setItems([]); });
    void load();
    window.addEventListener('focus', load);
    const off = window.api.onGameState(s => { if ((s.gameId ?? s.appId) === appId && s.phase === 'stopped') void load(); });
    const offRetro = window.api.onRetroRun(s => { if (s.gameId === appId && s.phase === 'stopped') void load(); });
    return () => { active = false; window.removeEventListener('focus', load); off(); offRetro(); };
  }, [appId]);

  const close = () => {
    const at = open ?? 0;
    setOpen(undefined);
    requestAnimationFrame(() => focusByKey(`capture-${Math.min(at, SHOWN - 1)}`, false) || focusByKey('captures-folder', false));
  };
  const count = items?.length ?? 0;
  return <section className="panel glass gallery">
    <h2>Capturas de tela {count > 0 && <span>{count}</span>}</h2>
    {items === undefined ? <p>Carregando capturas…</p> : count === 0
      ? <p>Aperte F11 durante o jogo. Cada captura vai para a pasta deste jogo e aparece aqui.</p>
      : <div className="gallery-grid">
        {items.slice(0, SHOWN).map((item, i) =>
          <button key={item.file} {...nav('capture-' + i)} data-nav-group="captures" aria-label={'Captura de ' + date.format(item.time)}
            onClick={() => setOpen(i)}>
            <img src={src(appId, item.file, true)} alt="" draggable={false} loading="lazy" />
            {i === SHOWN - 1 && count > SHOWN && <b>+{count - SHOWN}</b>}
          </button>)}
      </div>}
    <button className="btn-ghost" {...nav('captures-folder')} onClick={() =>
      void window.api.openCaptures(appId).catch(() => onToast('Não foi possível abrir a pasta.'))}>Abrir pasta</button>
    {open !== undefined && items && <Viewer appId={appId} items={items} start={open} close={close}
      removed={file => { setItems(list => list?.filter(i => i.file !== file)); onToast('Captura movida para a Lixeira.'); }} />}
  </section>;
}
