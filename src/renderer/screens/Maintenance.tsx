import { useEffect, useLayoutEffect, useState } from 'react';
import { restoreAreas, type DiagnosticSummary, type RestoreArea } from '../../shared/maintenance';
import { Modal, nav } from '../components/Modal';
import { enterScreen, focusByKey } from '../lib/nav';
import { initSettings } from '../lib/settings';
import { catalogReadOnly } from '../lib/store';
import './maintenance.css';

export function Maintenance({ back, changeMotion }: { back: () => void; changeMotion: (enabled: boolean) => void }) {
  const [summary, setSummary] = useState<DiagnosticSummary>();
  const [prepared, setPrepared] = useState<{ area: RestoreArea; token: string }>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useLayoutEffect(() => { enterScreen('maintenance', 'diagnostic-export'); }, []);
  useEffect(() => {
    let alive = true;
    void window.api.diagnosticSummary().then(value => { if (alive) setSummary(value); })
      .catch(() => { if (alive) setError('Não foi possível obter os dados do diagnóstico.'); });
    return () => { alive = false; };
  }, []);

  async function open(area: RestoreArea) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try { setPrepared({ area, token: await window.api.defaultsPrepare(area) }); }
    catch { setError('Não foi possível preparar a restauração.'); }
    finally { setBusy(false); }
  }

  function close(area: RestoreArea) {
    setPrepared(undefined);
    requestAnimationFrame(() => focusByKey(`defaults-${area}`, false));
  }
  function cancel() {
    if (!prepared || busy) return;
    void window.api.defaultsCancel().catch(() => {});
    close(prepared.area);
  }
  async function restore() {
    if (!prepared || busy) return;
    setBusy(true);
    try {
      const saved = await window.api.defaultsConfirm(prepared.token);
      // Mantém a interface no estado confirmado pelo processo principal.
      initSettings(saved.settings);
      if (saved.homeMotion !== undefined) changeMotion(saved.homeMotion);
      setMessage('Padrões restaurados. A cópia anterior foi guardada.');
    } catch (failure) {
      const text = failure instanceof Error ? failure.message : '';
      setError(text.includes('Feche o jogo retrô') ? 'Feche o jogo retrô para restaurar os padrões.' :
        'Não foi possível restaurar os padrões.');
    } finally { setBusy(false); close(prepared.area); }
  }
  async function exportReport() {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try { if (await window.api.diagnosticExport()) setMessage('Diagnóstico exportado.'); }
    catch { setError('Não foi possível exportar. Escolha um novo arquivo.'); }
    finally { setBusy(false); }
  }

  return <main className="screen scroll setup maintenance" data-nav-layer>
    <div className="setup-body settings-body">
      <h1>Diagnóstico e restauração</h1>
      {!window.api.safeMode && <p>Para iniciar em modo seguro, segure Shift ou LB ao abrir o launcher.</p>}
      <div className="maintenance-layout">
        <section className="backup-card">
          <h2>Diagnóstico</h2>
          {summary && <dl>
            <div><dt>Versão</dt><dd>{summary.version}</dd></div>
            <div><dt>Electron</dt><dd>{summary.electron}</dd></div>
            <div><dt>Windows</dt><dd>{summary.windows}</dd></div>
            <div><dt>GPU</dt><dd>{summary.gpu}</dd></div>
            <div><dt>Jogos PC</dt><dd>{summary.pc}</dd></div>
            <div><dt>Jogos Retrô</dt><dd>{summary.retro}</dd></div>
            <div><dt>Modo seguro</dt><dd>{summary.safe ? 'Sim' : 'Não'}</dd></div>
          </dl>}
          <h3>Provedores configurados</h3>
          {summary ? <dl>{Object.entries(summary.providers).map(([name, value]) =>
            <div key={name}><dt>{name}</dt><dd>{value ? 'Sim' : 'Não'}</dd></div>)}</dl> : <p role="status">{error || 'Coletando dados do sistema…'}</p>}
          <p>Exporta este resumo e os logs com dados sensíveis ocultados.</p>
          <button className="system-row" {...nav('diagnostic-export')} aria-disabled={busy} onClick={() => void exportReport()}>Exportar diagnóstico</button>
        </section>
        <section className="backup-card">
          <h2>Restaurar padrões</h2>
          <p>Escolha a área. O launcher guarda uma cópia dos ajustes atuais antes de restaurar.</p>
          {(Object.keys(restoreAreas) as RestoreArea[]).map(area => <div className="restore-area" key={area}>
            <button className="system-row" {...nav(`defaults-${area}`)} disabled={catalogReadOnly} aria-disabled={busy || catalogReadOnly}
              onClick={() => void open(area)}>{restoreAreas[area].title} <span aria-hidden="true">›</span></button>
            <p>{restoreAreas[area].detail}</p>
          </div>)}
        </section>
      </div>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      <button className="system-row maintenance-back" {...nav('maintenance-back')} onClick={back}>Voltar</button>
    </div>
    {prepared && <Modal close={cancel} initial="defaults-cancel">
      <div className="backup-review">
        <h2 id="folder-title">Restaurar padrões de {restoreAreas[prepared.area].title}?</h2>
        <p>{restoreAreas[prepared.area].detail}</p>
        <p>Uma cópia dos ajustes atuais será guardada antes da alteração.</p>
        <footer>
          <button {...nav('defaults-cancel')} disabled={busy} onClick={cancel}>Cancelar</button>
          <button className="folder-primary" {...nav('defaults-confirm')} disabled={busy} onClick={() => void restore()}>Restaurar padrões</button>
        </footer>
      </div>
    </Modal>}
  </main>;
}
