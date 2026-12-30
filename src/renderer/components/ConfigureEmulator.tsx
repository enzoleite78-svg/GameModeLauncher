import { useEffect, useState } from 'react';
import { ipcMessage } from '../lib/retro';
import { nav } from './Modal';

/** v1.3: abre o emulador sem jogo. O controle vira mouse até apertar Guide ou fechar o emulador. */
export function ConfigureEmulator({ id, nk, name, toast }: { id: string; nk: string; name: string; toast: (text: string, tone?: 'info' | 'ok' | 'warn') => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => window.api.onEmulatorConfig(on => setOpen(on === id)), [id]);
  if (window.api.safeMode) return null;
  return <button {...nav(nk)} aria-disabled={open} onClick={() => {
    if (open) return;
    void window.api.retroConfigureEmulator(id)
      .then(() => toast(name + ' aberto. O analógico move o mouse, A clica e Guide sai do modo mouse.', 'info'))
      .catch(err => toast(ipcMessage(err, 'Não foi possível abrir o emulador.'), 'warn'));
  }}>{open ? 'Emulador aberto' : 'Configurar emulador'}</button>;
}
