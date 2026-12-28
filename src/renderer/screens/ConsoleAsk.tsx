// "Reiniciar no Modo Console?", aberta pelo ícone da área de trabalho numa janela pequena. Nada acontece sem a pessoa confirmar.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ConsoleAskCommand, ConsoleAskState } from '../../shared/consoleMode';
import { nav } from '../components/Modal';
import { RESCUE } from '../lib/consoleMode';
import { onAction } from '../lib/input';
import { activate, focusByKey, move } from '../lib/nav';
import { ipcMessage } from '../lib/retro';
import { getSettings, initSettings } from '../lib/settings';
import '../lib/appearance';
import './settings.css';
import './consoleMode.css';

export function ConsoleAskPage() {
  const [state, setState] = useState<ConsoleAskState>();
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false), since = useRef(Infinity);
  const send = async (command: ConsoleAskCommand) => {
    const next = await window.api.consoleAsk(command);
    initSettings({ ...getSettings(), textScale: next.look.textScale, pcTheme: next.look.theme });
    setState(next);
    return next;
  };
  async function run(command: ConsoleAskCommand) {
    // O terceiro clique no ícone, ou um botão ainda apertado, não pode confirmar uma janela que acabou de aparecer.
    if (busy.current || command.kind === 'restart' && performance.now() - since.current < 600) return;
    busy.current = true;
    setError(''); setWaiting(command.kind === 'restart');
    try { await send(command); } catch (err) { setError(ipcMessage(err, 'Não foi possível concluir. Tente de novo.')); }
    finally { busy.current = false; setWaiting(false); }
  }
  // Já reiniciando, só o botão Cancelar desiste.
  const close = () => { if (!state?.leaving) void run({ kind: 'close' }); };
  useEffect(() => { void send({ kind: 'state' }).catch(() => setError('Não foi possível ler o Modo Console.')); }, []);
  const ready = !!state || !!error;
  // Aparece já desenhada.
  useEffect(() => {
    if (!ready) return;
    const frame = requestAnimationFrame(() => { since.current = performance.now(); void window.api.consoleAsk({ kind: 'shown' }).catch(() => {}); });
    return () => cancelAnimationFrame(frame);
  }, [ready]);
  const can = !!state?.supported;
  const main = waiting ? 'ask-wait' : state?.leaving ? 'ask-cancel' : can ? 'ask-yes' : 'ask-no';
  useLayoutEffect(() => {
    const focus = () => focusByKey(main, false);
    focus();
    window.addEventListener('focus', focus);
    return () => window.removeEventListener('focus', focus);
  }, [main, ready]);
  const latest = useRef(close);
  latest.current = close;
  useLayoutEffect(() => onAction(a => {
    if (a === 'up' || a === 'down' || a === 'left' || a === 'right') move(a);
    else if (a === 'accept') activate();
    else if (a === 'back') latest.current();
    return true;
  }), []);

  if (!ready) return null;
  return <main className="console-question" data-nav-layer role="alertdialog" aria-labelledby="ask-title">
    {waiting || state?.leaving ? <>
      <h1 id="ask-title">{waiting ? 'Preparando para reiniciar…' : 'O Windows está reiniciando…'}</h1>
      <div className="ask-text"><p {...waiting && nav('ask-wait')} tabIndex={-1} role="status">Não desligue o PC.</p>
        {state?.leaving && <p>Se algum programa segurar, feche-o. Para desistir, cancele aqui.</p>}
        {error && <p className="ask-error" role="alert">{error}</p>}</div>
      {state?.leaving && !waiting && <footer><button {...nav('ask-cancel')} onClick={() => void run({ kind: 'cancel' })}>Cancelar</button></footer>}
    </> : <>
      <h1 id="ask-title">{can ? 'Reiniciar no Modo Console?' : 'O Modo Console não está disponível'}</h1>
      <div className="ask-text">
        {can && <p>O PC reinicia e abre direto no launcher. <strong>Salve tudo antes:</strong> os programas abertos serão fechados.</p>}
        {!can && state && <p>{state.reason}</p>}
        {can && state?.game && <p className="play-note" role="alert"><strong>{state.game === 'Um jogo da Steam' || state.game === 'Um jogo' ? state.game : `“${state.game}”`} está aberto e será fechado.</strong> Salve no jogo antes de continuar.</p>}
        {error && <p className="ask-error" role="alert">{error}</p>}
        {can && <p className="play-note">{RESCUE}</p>}
      </div>
      <footer><button {...nav('ask-no')} onClick={close}>{can ? 'Cancelar' : 'Fechar'}</button>
        {can && <button {...nav('ask-yes')} className="folder-primary" onClick={() => void run({ kind: 'restart', game: state!.game })}>Reiniciar agora</button>}</footer>
    </>}
  </main>;
}
