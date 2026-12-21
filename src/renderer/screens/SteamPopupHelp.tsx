import { useLayoutEffect, useRef, useState } from 'react';
import { nav } from '../components/Modal';
import { enterScreen, focusByKey } from '../lib/nav';
import './steamPopupHelp.css';

export function SteamPopupHelp({ back }: { back: () => void }) {
  const [linkAvailable, setLinkAvailable] = useState(true);
  const opening = useRef(false);
  useLayoutEffect(() => { enterScreen('steam-popup-help', 'steam-popup-open'); }, []);
  useLayoutEffect(() => {
    // Se o sistema recusar o protocolo, o texto continua visível e o foco volta para Voltar.
    if (!linkAvailable) focusByKey('steam-popup-back', false);
  }, [linkAvailable]);

  async function openSettings() {
    if (opening.current) return;
    opening.current = true;
    try {
      if (!await window.api.openSteamSettings()) setLinkAvailable(false);
    } catch {
      setLinkAvailable(false);
    } finally {
      opening.current = false;
    }
  }

  return <main className="screen scroll setup steam-popup-help" data-nav-layer>
    <article className="setup-body">
      <h1>Desligar o pop-up da Steam</h1>
      <p>Se você usa o pop-up de conquistas do GameModeLauncher, desative o aviso visual da Steam para evitar dois avisos.</p>
      <ol>
        <li>No cliente da Steam, abra <strong>Steam → Configurações</strong>.</li>
        <li>Na barra lateral, selecione <strong>Notificações</strong>.</li>
        <li>Na linha <strong>Conquista alcançada</strong>, desative <strong>Exibir notificação visual</strong>.</li>
      </ol>
      <div className="steam-popup-actions">
        <button {...nav('steam-popup-back')} className="setup-line" onClick={back}>Voltar</button>
        {linkAvailable && <button {...nav('steam-popup-open')} className="setup-line" onClick={openSettings}>
          Abrir configurações da Steam
        </button>}
      </div>
    </article>
  </main>;
}
