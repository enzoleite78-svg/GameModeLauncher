// Tela inicial do modo RETRÔ.
// v0.5: estado vazio com "Configurar consoles" e a grade de consoles com estado e contagem.
// A estante do Museu (etapa 5 do PLAN.md) substitui a grade quando houver jogos.
import { useLayoutEffect, type CSSProperties } from 'react';
import { SYSTEMS } from '../../shared/retro';
import { hoverFocus } from '../components/ui';
import { enterScreen } from '../lib/nav';
import { STATE_LABEL, useRetro } from '../lib/retro';

export function Retro({ onSetup }: { onToast: (t: string) => void; onSetup: () => void }) {
  const state = useRetro();
  useLayoutEffect(() => {
    enterScreen('retro', 'retro-setup');
  }, [!!state]);

  const configured = state ? SYSTEMS.filter(s => state.status[s.id]?.state !== 'none') : [];
  const total = configured.reduce((n, s) => n + (state?.status[s.id]?.games ?? 0), 0);

  return (
    <div className="screen retro scroll">
      <div className="retro-head">
        <span className="retro-tag">{total ? `${total} ${total === 1 ? 'JOGO' : 'JOGOS'}` : 'COMECE AQUI'}</span>
        <h1>
          Seus jogos, <em>nas caixas.</em>
        </h1>
        <p>
          {configured.length
            ? 'Os consoles configurados aparecem abaixo. A estante com as caixas chega em seguida.'
            : 'Escolha a pasta dos seus jogos e o emulador de cada console. O launcher monta a biblioteca sozinho.'}
        </p>
        <button className="retro-setup-button" data-nav data-nav-key="retro-setup" onMouseEnter={hoverFocus} onClick={onSetup}>
          {configured.length ? 'Consoles, Emuladores e Jogos' : 'Configurar consoles'}
        </button>
      </div>
      {!!configured.length && (
        <div className="systems">
          {configured.map(s => {
            const st = state!.status[s.id];
            return (
              <button key={s.id} className="system" data-nav data-nav-group="systems" data-nav-key={`sys-${s.id}`}
                style={{ '--hue': s.hue } as CSSProperties} onClick={onSetup} onMouseEnter={hoverFocus}>
                <strong>{s.name}</strong>
                <span>{st.games ? `${st.games} ${st.games === 1 ? 'jogo' : 'jogos'} · ` : ''}{STATE_LABEL[st.state]}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
