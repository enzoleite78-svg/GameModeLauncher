import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { DetailsState } from '../../shared/types';
import { hoverFocus } from '../components/ui';
import { onAction } from '../lib/input';
import { enterScreen, move } from '../lib/nav';
import { useSettings } from '../lib/settings';
import { sfx } from '../lib/sound';

const empty: DetailsState = { loading: true, error: false, canBack: false, canForward: false, title: '' };

/** Aba Detalhes: o site fica numa vista nativa por cima deste espaço reservado. */
export function Details({ covered, onSettings, exit }: { covered: boolean; onSettings: () => void; exit: () => void }) {
  const { detailsURL } = useSettings();
  const area = useRef<HTMLDivElement>(null);
  const [state, setState] = useState(empty);
  const [shown, setShown] = useState(false);

  useLayoutEffect(() => { enterScreen('details', detailsURL ? 'details-reload' : 'details-settings'); }, [detailsURL]);
  useEffect(() => window.api.onDetailsState(setState), []);
  useEffect(() => window.api.onDetailsExit(exit), [exit]);

  useEffect(() => {
    const el = area.current;
    if (!detailsURL || !el || covered || state.error) {
      void window.api.hideDetails();
      setShown(false);
      return;
    }
    let frame = 0;
    const place = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) void window.api.showDetails({ x: r.left, y: r.top, width: r.width, height: r.height })
          .then(setShown).catch(() => setShown(false));
      });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    window.addEventListener('resize', place);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      window.removeEventListener('resize', place);
      void window.api.hideDetails();
    };
  }, [detailsURL, covered, state.error]);

  // Direcional rola o site; LB/RB voltam e avançam no histórico do site; B sai da aba.
  useEffect(() => {
    if (!detailsURL || covered || state.error) return;
    return onAction(a => {
      if (a === 'up' || a === 'down') { void window.api.detailsCommand('scroll', a === 'up' ? -320 : 320); return true; }
      if (a === 'lb' || a === 'rb') { sfx.move(); void window.api.detailsCommand(a === 'lb' ? 'back' : 'forward'); return true; }
      if (a === 'left' || a === 'right') { if (move(a)) sfx.move(); return true; }
      if (a === 'back') { exit(); return true; }
    });
  }, [detailsURL, covered, state.error, exit]);

  if (!detailsURL) return (
    <div className="screen details-empty">
      <h1>Detalhes</h1>
      <p>Mostre aqui um site da sua escolha, como um wiki, um fórum ou o seu rastreador de jogos.</p>
      <p>Configure o endereço (começando com https://) nas Configurações.</p>
      <button className="btn-play" data-nav data-nav-key="details-settings" data-nav-default onClick={onSettings} onMouseEnter={hoverFocus}>
        Abrir Configurações
      </button>
    </div>
  );

  const host = new URL(detailsURL).host;
  const tool = (key: string, label: string, run: () => void, disabled = false) =>
    <button data-nav data-nav-key={key} data-nav-group="details-tools" aria-disabled={disabled} onMouseEnter={hoverFocus}
      onClick={() => { if (!disabled) run(); }}>{label}</button>;
  return (
    <div className="screen details">
      <div className="details-bar glass">
        {tool('details-back', '◀ Voltar', () => void window.api.detailsCommand('back'), !state.canBack)}
        {tool('details-forward', 'Avançar ▶', () => void window.api.detailsCommand('forward'), !state.canForward)}
        {tool('details-reload', 'Recarregar', () => void window.api.detailsCommand('reload'))}
        <span className="details-title">{state.title || host}<small>{host}</small></span>
        {state.loading && !state.error && <span className="spinner small" aria-label="Carregando" />}
      </div>
      <div className="details-area" ref={area}>
        {!shown && !state.error && <p>Carregando {host}…</p>}
        {state.error && <div className="details-error">
          <p>Não foi possível abrir o site. Confira a conexão.</p>
          <button className="btn-ghost" data-nav data-nav-key="details-retry" onMouseEnter={hoverFocus}
            onClick={() => setState(s => ({ ...s, error: false, loading: true }))}>Tentar de novo</button>
        </div>}
      </div>
    </div>
  );
}
