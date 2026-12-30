import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { onFrontAction, type Action } from '../lib/input';
import { activate, focusEl, move, navRoot, restoreFocus } from '../lib/nav';
import { sfx } from '../lib/sound';
import { Modal, nav } from './Modal';

/** O navegador já devolve o foco ao fechar uma janela. Aqui só o caso em que ele se perdeu. */
function recover(el: Element | null) {
  const root = navRoot(), now = document.activeElement;
  if (now?.hasAttribute('data-nav') && root.contains(now)) return;
  if (el instanceof HTMLElement && el.isConnected && el.hasAttribute('data-nav') && root.contains(el) && focusEl(el, false)) return;
  restoreFocus();
}

/** O aviso sumiu sozinho: o aperto ou o clique que já vinha para ele não pode cair no que está embaixo. */
function swallow() {
  const off = onFrontAction(() => {}), kinds = ['mousedown', 'mouseup', 'click', 'dblclick'];
  let held = false, over = false;
  const end = () => { for (const k of kinds) window.removeEventListener(k, stop, true); };
  const stop = (e: Event) => {
    if (!e.isTrusted) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.type === 'mousedown') held = true;
    // O clique chega logo depois de soltar.
    if (e.type === 'mouseup') { held = false; if (over) setTimeout(end); }
  };
  for (const k of kinds) window.addEventListener(k, stop, true);
  setTimeout(() => { off(); over = true; if (!held) end(); }, 400);
}

/** A Steam pediu uma decisão. Fica na frente das outras janelas do launcher, que continuam abertas embaixo. */
export function SteamAttention({ title, close, show }: { title: string; close: () => void; show: () => void }) {
  const [turn, setTurn] = useState(0);
  // Lido antes de a janela abrir: é para onde o foco volta.
  const [opener] = useState(() => document.activeElement);
  const back = useRef(opener);
  const answered = useRef(false);
  const answer = (run: () => void) => { answered.current = true; run(); };
  const leave = () => { sfx.back(); answer(close); };
  const act = useRef<(a: Action) => void>(() => {});
  act.current = a => {
    if (a === 'back') leave();
    else if (a === 'accept') { if (activate()) sfx.accept(); }
    else if (a === 'up' || a === 'down' || a === 'left' || a === 'right') { if (move(a)) sfx.move(); }
  };
  useLayoutEffect(() => {
    const off = onFrontAction(a => act.current(a));
    return () => {
      off();
      if (!answered.current) swallow();
    };
  }, []);
  useEffect(() => {
    // Outra janela abriu por cima: guarda onde ela pôs o foco e abre o aviso de novo, na frente dela.
    const raise = (e: Event) => {
      const other = e.target;
      if (!(other instanceof HTMLDialogElement) || other.classList.contains('steam-attention') || !other.matches(':modal')) return;
      if (other.contains(document.activeElement)) back.current = document.activeElement;
      // Ao fechar, ela devolveria o foco a um botão do aviso, que já não existe.
      other.addEventListener('close', () => setTimeout(() => recover(opener), 50), { once: true });
      setTurn(n => n + 1);
    };
    document.addEventListener('toggle', raise, true);
    return () => {
      document.removeEventListener('toggle', raise, true);
      setTimeout(() => recover(back.current));
    };
  }, []);
  // No fim do body: é sempre a última camada, até sobre janelas que também abrem lá.
  return createPortal(<Modal key={turn} className="folder-dialog steam-attention" initial="steam-show" close={leave}>
    <h2 id="folder-title">A Steam precisa da sua atenção</h2>
    <p>A janela “{title}” pede uma decisão antes de o jogo abrir.</p>
    <footer>
      <button {...nav('steam-dismiss')} onClick={() => answer(close)}>Fechar aviso</button>
      <button {...nav('steam-show')} className="folder-primary" onClick={() => answer(show)}>Mostrar a Steam</button>
    </footer>
  </Modal>, document.body);
}
