import { useEffect, useState } from 'react';
import type { UpdateAction, UpdateState } from '../../shared/updates';
import { focusByKey } from '../lib/nav';
import { Modal, nav } from './Modal';
import './updates.css';

const messages: Record<UpdateState['phase'], string> = {
  unavailable: 'Atualizações indisponíveis nesta edição.',
  idle: 'Nenhuma consulta feita nesta abertura.',
  checking: 'Procurando uma nova versão…',
  current: 'O launcher está atualizado.',
  available: 'Saiu uma versão nova.',
  error: 'Não foi possível consultar a atualização. Tente mais tarde.',
};

export function UpdateControls() {
  const [state, setState] = useState<UpdateState>();
  const [confirm, setConfirm] = useState<'hub' | 'rollback'>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [noHub, setNoHub] = useState(false);
  useEffect(() => {
    let active = true;
    // O painel lê apenas o estado local. Quem consulta a rede é o processo principal.
    const refresh = () => void window.api.updateState().then(value => {
      if (active) setState(value);
    }).catch(() => { if (active) setState({ phase: 'unavailable' }); });
    refresh();
    const timer = window.setInterval(refresh, 1500);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  function close() {
    if (busy || !confirm) return;
    const key = `update-${confirm}`;
    setConfirm(undefined);
    requestAnimationFrame(() => focusByKey(key, false));
  }
  async function run(action: UpdateAction) {
    setBusy(true);
    setError('');
    try {
      const leaving = await window.api.updateCommand(action);
      if (!leaving) { setNoHub(true); setConfirm(undefined); requestAnimationFrame(() => focusByKey('update-hub', false)); }
    }
    catch (failure) {
      const text = failure instanceof Error ? failure.message : '';
      setError(text.includes('Feche o jogo antes de atualizar.') ? 'Feche o jogo antes de atualizar.' :
        action === 'check' ? 'Não foi possível procurar atualizações agora.' : action === 'hub' ? 'Não foi possível abrir o GameModeHub.' : 'Não foi possível abrir o instalador.');
    } finally { setBusy(false); }
  }
  if (!state || state.phase === 'unavailable') return null;
  return <section className="backup-card update-card" aria-label="Atualizações do launcher">
    <h2>Atualizações do launcher</h2>
    <p role="status">{messages[state.phase]} {state.version && `Versão ${state.version}.`}</p>
    <div className="backup-actions update-actions">
      {state.phase === 'available' && <button className="system-row" {...nav('update-hub')}
        onClick={() => { setError(''); setNoHub(false); setConfirm('hub'); }}>Atualizar pelo GameModeHub</button>}
      {state.previous && <button className="system-row" {...nav('update-rollback')}
        onClick={() => { setError(''); setConfirm('rollback'); }}>Voltar para a versão anterior</button>}
      {['idle', 'current', 'error'].includes(state.phase) && <button className="system-row" {...nav('update-check')} disabled={busy}
        onClick={() => void run('check')}>Procurar atualização agora</button>}
    </div>
    {noHub && <p role="status">Não achei o GameModeHub neste PC, então abri a página dele. Baixe, abra e clique em ATUALIZAR no cartão do GameModeLauncher.</p>}
    {error && !confirm && <p role="alert">{error}</p>}
    {confirm && <Modal close={close} initial="update-cancel">
      <div className="backup-review">
        <h2 id="folder-title">{confirm === 'hub' ? 'Atualizar pelo GameModeHub?' : 'Voltar para a versão anterior?'}</h2>
        <p>{confirm === 'hub' ? `O launcher vai fechar e o GameModeHub abre para instalar a versão ${state.version}.` : `O launcher vai fechar para instalar a versão ${state.previous}.`}</p>
        {error && <p role="alert">{error}</p>}
        <footer><button {...nav('update-cancel')} onClick={close} disabled={busy}>Cancelar</button>
          <button className="folder-primary" {...nav('update-confirm')} disabled={busy}
            onClick={() => void run(confirm)}>{confirm === 'hub' ? 'Abrir o GameModeHub' : 'Reinstalar versão anterior'}</button></footer>
      </div>
    </Modal>}
  </section>;
}
