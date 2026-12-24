// "Testar integridade na nuvem" (v1.8): confere os saves de um jogo com a cópia da nuvem. Só lê.
import { useEffect, useState } from 'react';
import type { CloudTest } from '../../shared/cloud';
import { refreshBadges } from '../lib/cloud';
import { ipcMessage } from '../lib/retro';
import { sfx } from '../lib/sound';
import { Modal, nav } from './Modal';

const mark = { ok: '✓', wait: '•', alert: '!' };
export function CloudTestModal({ id, name, close }: { id: string; name: string; close: () => void }) {
  const [result, setResult] = useState<CloudTest>(), [error, setError] = useState('');
  useEffect(() => {
    let on = true;
    window.api.cloudTest(id).then(r => { if (!on) return; setResult(r); if (r.tone === 'alert') sfx.error(); else sfx.accept(); refreshBadges(); },
      err => { if (on) { sfx.error(); setError(ipcMessage(err, 'Não foi possível conferir agora.')); } });
    return () => { on = false; };
  }, [id]);
  return <Modal initial="ct-close" close={close}>
    <h2 id="folder-title">{result?.title ?? (error ? 'O teste não terminou' : 'Testando a nuvem…')}</h2>
    <p className="rs-note">{name}</p>
    {error ? <p role="alert">{error}</p> : !result ? <p role="status">Comparando os saves deste PC com os da nuvem. Nada é alterado.</p>
      : <ul className="cloud-test">{result.lines.map((l, i) => <li key={i} className={l.tone}><i aria-hidden="true">{mark[l.tone]}</i>{l.text}</li>)}</ul>}
    <footer><button {...nav('ct-close')} className="folder-primary" onClick={close}>Fechar</button></footer>
  </Modal>;
}
