// Primeira abertura: avatar, chave da Steam e pronto. As Configurações ficam em Settings.tsx.
import { useLayoutEffect, useState } from 'react';
import type { Avatar, LibraryPayload } from '../../shared/types';
import { ApiKey } from '../components/ApiKey';
import { AvatarPicker } from '../components/AvatarPicker';
import { AvatarImage } from '../components/Header';
import { hoverFocus, type ToastMsg } from '../components/ui';
import { enterScreen } from '../lib/nav';

const steps = ['avatar', 'accounts', 'play'] as const;
const titles = { avatar: 'Avatar', accounts: 'Contas', play: 'Jogar' };
export type Step = typeof steps[number];
export type Panel = Step | 'settings';

interface Props {
  panel: Step;
  go: (panel: Panel | null) => void;
  avatar: Avatar;
  choose: (avatar: Avatar) => void;
  library: LibraryPayload;
  toast: (text: string, tone?: ToastMsg['tone']) => void;
}

export function Setup({ panel, go, avatar, choose, library, toast }: Props) {
  const [finishing, setFinishing] = useState(false);
  const step = steps.indexOf(panel);
  useLayoutEffect(() => enterScreen(panel, panel === 'avatar' ? `pick-${avatar}` : 'continue'), [panel]);

  async function finish() {
    if (finishing) return;
    setFinishing(true);
    try {
      await window.api.completeOnboarding(avatar);
    } catch {
      choose((await window.api.getCatalog().catch(() => null))?.avatar ?? 'steam');
      toast('Não foi possível salvar o perfil. A configuração anterior foi mantida.', 'warn');
    }
    go(null);
  }

  return (
    <main className="screen scroll setup" data-nav-layer>
      <section className="setup-body">
        <ol className="setup-steps">
          {steps.map((id, i) => <li key={id} aria-current={panel === id ? 'step' : undefined}>
            <b>{i < step ? '✓' : i + 1}</b>{titles[id]}
          </li>)}
        </ol>
        <h1>{['Escolha seu avatar', 'Conecte a Steam', 'Tudo pronto!'][step]}</h1>
        {panel === 'avatar' && <AvatarPicker value={avatar} choose={choose} profile={library.profile} down="continue" toast={toast} />}
        {panel === 'accounts' && <ApiKey toast={toast} next={() => go('play')} />}
        {panel === 'play' && <div className="ready-profile">
          <div className="avatar"><AvatarImage avatar={avatar} profile={library.profile} /></div>
          <strong>{library.profile?.name || 'Jogador'}</strong>
          <p>{library.games.length ? 'Seu catálogo está pronto para explorar.' : 'Seus jogos aparecerão quando a Steam os encontrar.'}</p>
        </div>}
        <div className="setup-actions">
          {step > 0 && <button data-nav data-nav-key="setup-back" onMouseEnter={hoverFocus} onClick={() => go(steps[step - 1])}>Voltar</button>}
          <button className="primary" data-nav data-nav-key="continue"
            data-nav-up={panel === 'avatar' ? `pick-${avatar}` : panel === 'accounts' ? 'steam-input' : undefined}
            onMouseEnter={hoverFocus} onClick={() => panel === 'play' ? finish() : go(steps[step + 1])}>
            {panel === 'avatar' ? 'Continuar' : panel === 'accounts' ? 'Pular' : 'Jogar'} →
          </button>
        </div>
      </section>
    </main>
  );
}
