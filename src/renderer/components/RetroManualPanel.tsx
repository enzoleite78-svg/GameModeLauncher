import { useEffect, useState } from 'react';
import type { RetroManualInfo } from '../../shared/types';
import { ipcMessage } from '../lib/retro';
import { catalogReadOnly } from '../lib/store';
import { focusByKey } from '../lib/nav';
import { nav } from './Modal';
import { ImageReader } from './RetroMedia';

// O endereço transporta apenas ID e número da página. O main valida a origem e lê sob demanda.
export function manualPages(id: string, info: RetroManualInfo) {
  return Array.from({ length: info.count }, (_, i) => 'gameimg://manual/' + id + '/' + (i + 1) + '?v=' + info.version);
}

export function RetroManualPanel({ id }: { id: string }) {
  const [info, setInfo] = useState<RetroManualInfo | null>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let active = true;
    void window.api.retroManualInfo(id).then(info => { if (active) setInfo(info); })
      .catch(err => { if (active) setError(ipcMessage(err, 'Não foi possível ler o manual.')); });
    return () => { active = false; };
  }, [id]);
  async function choose(folder: boolean) {
    if (busy) return;
    setBusy(true);
    setError('');
    try { setInfo(await window.api.retroManualChoose(id, folder)); }
    catch (err) { setError(ipcMessage(err, 'Não foi possível selecionar o manual.')); }
    finally { setBusy(false); }
  }
  const show = () => {
    if (info?.kind === 'pages') setOpen(true);
    else void window.api.retroManualPdf(id).catch(err => setError(ipcMessage(err, 'Não foi possível abrir o PDF.')));
  };

  return <section className="panel glass retro-manual">
    <h2>Manual</h2>
    <p>{info?.kind === 'pdf' ? 'PDF · abre no leitor padrão' : info?.kind === 'pages'
      ? info.count + (info.count === 1 ? ' página' : ' páginas') : 'Escolha um PDF, CBZ ou uma pasta de imagens.'}</p>
    {error && <p role="alert">{error}</p>}
    <div className="retro-media-tabs">
      {info && <button {...nav('retro-manual-open')} onClick={show}>Abrir manual</button>}
      <button {...nav('retro-manual-choose')} disabled={busy || catalogReadOnly} onClick={() => choose(false)}>Escolher manual</button>
      <button {...nav('retro-manual-folder')} disabled={busy || catalogReadOnly} onClick={() => choose(true)}>Escolher pasta de imagens</button>
    </div>
    {open && info?.kind === 'pages' && <ImageReader pages={manualPages(id, info)}
      close={() => { setOpen(false); requestAnimationFrame(() => focusByKey('retro-manual-open', false)); }} />}
  </section>;
}
