import { useEffect, useState } from 'react';
import { RETRO_FOLDERS, type SystemConfig } from '../../shared/retro';
import type { SaveBackup, SaveReview, SaveView } from '../../shared/retroSaves';
import { focusByKey } from '../lib/nav';
import { ipcMessage, setRetroState } from '../lib/retro';
import { catalogReadOnly } from '../lib/store';
import { Modal, nav } from './Modal';

const date = (t: number) => new Date(t).toLocaleString('pt-BR');
const size = (n: number) => n < 1024 ? n + ' B' : n < 1024 ** 2 ?
  (n / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' KiB' :
  (n / 1024 ** 2).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MiB';
const reasons = { manual: 'Manual', automatic: 'Automático', 'before-restore': 'Antes da restauração' };

export function RetroSaveOptions({ system, config }: { system: string; config: SystemConfig }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const keep = config.saveKeep ?? 20;
  async function save(auto: boolean, count: number) {
    setBusy(true); setError('');
    try { setRetroState(await window.api.retroSaveOptions(system, auto, count)); }
    catch (err) { setError(ipcMessage(err, 'Não foi possível salvar a preferência.')); }
    finally { setBusy(false); }
  }
  return <section>
    <h3>Backups de saves</h3>
    <div className="rs-actions">
      <button {...nav('rs-save-auto')} disabled={busy || catalogReadOnly} role="switch" aria-checked={!!config.saveAuto}
        onClick={() => save(!config.saveAuto, keep)}>Ao fechar o jogo · {config.saveAuto ? 'Ligado' : 'Desligado'}</button>
    </div>
    <div className="rs-actions">
      <span>Guarda até {keep} backups automáticos por jogo · os manuais ficam até você apagar</span>
      <button {...nav('rs-save-less')} disabled={busy || catalogReadOnly || keep <= 1} onClick={() => save(!!config.saveAuto, keep - 1)}>Diminuir</button>
      <button {...nav('rs-save-more')} disabled={busy || catalogReadOnly || keep >= 50} onClick={() => save(!!config.saveAuto, keep + 1)}>Aumentar</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </section>;
}

type Confirmation = { backup: SaveBackup; op: 'delete' } | { backup: SaveBackup; op: 'restore'; plan: SaveReview };

// O main devolve a lista específica de destinos e exige o token da prévia para restaurar.
export function RetroSavesPanel({ id }: { id: string }) {
  const [view, setView] = useState<SaveView>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [confirmation, setConfirmation] = useState<Confirmation>();
  useEffect(() => {
    let active = true;
    const refresh = () => window.api.retroSaveView(id)
      .then(next => { if (active) setView(next); })
      .catch(error => { if (active) setMessage(ipcMessage(error, 'Não foi possível listar os saves.')); });
    void refresh();
    const stop = window.api.onRetroRun(() => void refresh());
    return () => { active = false; stop(); };
  }, [id]);
  async function run(action: () => Promise<void>) {
    setBusy(true); setMessage('');
    try { await action(); }
    catch (err) { setMessage(ipcMessage(err, 'Não foi possível concluir a operação de saves.')); }
    finally { setBusy(false); }
  }
  function close(preferred = confirmation ? 'save-' + confirmation.op + '-' + confirmation.backup.id : 'save-create') {
    setConfirmation(undefined);
    requestAnimationFrame(() => { if (!focusByKey(preferred, false)) focusByKey('save-refresh', false); });
  }
  const locked = busy || view?.playing;
  return <section className="glass panel retro-save-panel">
    <h2>Saves e save states</h2>
    <div className="rs-actions">
      <button {...nav('save-create')} disabled={locked || !view?.files.length}
        onClick={() => run(async () => { setView(await window.api.retroSaveBackup(id)); setMessage('Backup criado.'); })}>Fazer backup agora</button>
      <button {...nav('save-refresh')} disabled={busy} onClick={() => run(async () => setView(await window.api.retroSaveView(id)))}>Atualizar lista</button>
      {view?.folders.map(folder => <button key={folder} {...nav('save-open-' + folder)} disabled={busy}
        onClick={() => run(() => window.api.retroSaveFolder(id, folder))}>Abrir pasta · {RETRO_FOLDERS[folder]}</button>)}
    </div>
    {view?.playing && <p role="status">Feche o jogo para criar, restaurar ou excluir backups.</p>}
    {!confirmation && message && <p role="status">{message}</p>}
    <h3>Arquivos atuais</h3>
    {view && !view.folders.length && <p>Configure as pastas de saves ou save states nas Configurações do Retrô.</p>}
    {view && !!view.folders.length && !view.files.length && <p>Nenhum save encontrado para este jogo.</p>}
    {view?.files.map(file => <div className="retro-runtime-row" key={file.kind + '/' + file.name}>
      <strong>{file.name}</strong><p>{RETRO_FOLDERS[file.kind]} · {date(file.mtime)} · {size(file.size)}</p>
    </div>)}
    <h3>Histórico de backups</h3>
    {view && !view.backups.length && <p>Nenhum backup criado.</p>}
    {view?.backups.map(b => <div key={b.id} className="retro-runtime-row">
      <strong>{date(b.at)} · {reasons[b.reason]}</strong>
      <p>{b.count} {b.count === 1 ? 'arquivo' : 'arquivos'} · {size(b.size)}</p>
      <div className="rs-actions">
        <button {...nav('save-restore-' + b.id)} disabled={locked || !b.count} onClick={() => run(async () =>
          setConfirmation({ backup: b, op: 'restore', plan: await window.api.retroSaveReview(id, b.id) }))}>Restaurar</button>
        <button {...nav('save-delete-' + b.id)} disabled={locked} onClick={() => { setMessage(''); setConfirmation({ backup: b, op: 'delete' }); }}>Excluir backup</button>
      </div>
    </div>)}
    {confirmation && <Modal initial="save-back" close={busy ? () => {} : () => close()}>
      <h2 id="folder-title">{confirmation.op === 'restore' ? 'Restaurar backup' : 'Excluir backup'}</h2>
      <p>{date(confirmation.backup.at)} · {reasons[confirmation.backup.reason]}</p>
      {confirmation.op === 'restore' ? <>
        <p>O launcher vai guardar um backup do estado atual antes de restaurar estes arquivos.</p>
        <ul className="retro-save-review">
          {confirmation.plan.changes.map(f => <li key={f.kind + '/' + f.name}>{f.replace ? 'Substituir' : 'Criar'} · {RETRO_FOLDERS[f.kind]} · {f.name}</li>)}
        </ul>
      </> : <p>Somente a cópia selecionada no histórico será apagada.</p>}
      {message && <p role="alert">{message}</p>}
      <footer>
        <button {...nav('save-back')} disabled={busy} onClick={() => close()}>Voltar</button>
        <button {...nav('save-confirm')} disabled={busy} onClick={() => run(async () => {
          const next = confirmation.op === 'restore' ? await window.api.retroSaveRestore(id, confirmation.plan.token) :
            await window.api.retroSaveDelete(id, confirmation.backup.id);
          setView(next); close('save-create');
          setMessage(confirmation.op === 'restore' ? 'Backup restaurado. O estado anterior está no histórico.' : 'Backup excluído.');
        })}>{confirmation.op === 'restore' ? 'Restaurar arquivos' : 'Excluir cópia'}</button>
      </footer>
    </Modal>}
  </section>;
}
