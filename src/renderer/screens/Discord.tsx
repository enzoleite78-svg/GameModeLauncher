import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { hoverFocus } from '../components/ui';
import { useDiscordState } from '../lib/discord';
import { onAction } from '../lib/input';
import { enterScreen, focusByKey, move } from '../lib/nav';
import { sfx } from '../lib/sound';

/** Aba Discord (v1.2): o site oficial fica numa vista nativa por cima deste espaço reservado. */
export function Discord({ covered, exit }: { covered: boolean; exit: () => void }) {
  const area = useRef<HTMLDivElement>(null);
  const state = useDiscordState();
  const [shown, setShown] = useState(false);
  useLayoutEffect(() => { enterScreen('discord', 'discord-use'); }, []);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    if (covered) { void window.api.discordCover(); setShown(false); return; }
    let frame = 0;
    const place = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) void window.api.discordShow({ x: r.left, y: r.top, width: r.width, height: r.height })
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
    };
  }, [covered]);
  // Sair da aba: o processo principal destrói a vista ou a mantém viva durante uma chamada.
  useEffect(() => () => { void window.api.discordHide(); }, []);
  // Ao voltar do Discord (Esc ou B segurado), o foco volta para "Usar o Discord".
  const wasFocused = useRef(false);
  useEffect(() => {
    if (wasFocused.current && !state.focused) focusByKey('discord-use', false);
    wasFocused.current = state.focused;
  }, [state.focused]);

  // Direcional rola a conversa; B sai da aba. Dentro do Discord, o controle vira mouse.
  useEffect(() => {
    if (covered) return;
    return onAction(a => {
      if (a === 'up' || a === 'down') { void window.api.discordCommand('scroll', a === 'up' ? -320 : 320); return true; }
      if (a === 'left' || a === 'right') { if (move(a)) sfx.move(); return true; }
      if (a === 'back') { exit(); return true; }
    });
  }, [covered, exit]);

  const tool = (key: string, label: string, run: () => void, disabled = false) =>
    <button data-nav data-nav-key={key} data-nav-group="discord-tools" aria-disabled={disabled} onMouseEnter={hoverFocus}
      onClick={() => { if (!disabled) run(); }}>{label}</button>;
  const ready = state.phase === 'ready' || state.phase === 'loading';
  return (
    <div className="screen details discord">
      <div className="details-bar glass">
        {tool('discord-back', '◀ Sair', exit)}
        {tool('discord-use', 'Usar o Discord', () => { sfx.accept(); void window.api.discordEngage(); }, !shown || !ready)}
        {tool('discord-reload', 'Recarregar', () => void window.api.discordCommand('reload'))}
        {state.call && tool('discord-end', 'Encerrar chamada e fechar', () => { void window.api.discordEnd(); exit(); })}
        <span className="details-title">{state.focused ? 'Usando o Discord' : 'Discord'}
          <small>{state.focused ? 'Analógico move o mouse e A clica · segure B ou aperte Esc para voltar' : 'Direcional rola a conversa'}</small></span>
        {state.phase === 'loading' && <span className="spinner small" aria-label="Carregando" />}
      </div>
      <div className="details-area" ref={area}>
        {state.phase === 'error' ? <div className="details-error">
          <p>Não foi possível abrir o Discord. Confira a conexão.</p>
          <button className="btn-ghost" data-nav data-nav-key="discord-retry" onMouseEnter={hoverFocus}
            onClick={() => void window.api.discordCommand('reload')}>Tentar de novo</button>
        </div> : !shown && <p>Abrindo o Discord…</p>}
      </div>
    </div>
  );
}
