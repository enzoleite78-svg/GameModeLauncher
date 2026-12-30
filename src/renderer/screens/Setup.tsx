// Primeira abertura: avatar, contas e pronto. Também mostra, uma vez, as contas pedidas depois no GameModeHub. As Configurações ficam em Settings.tsx.
import { useEffect, useLayoutEffect, useState } from 'react';
import type { HubTodo } from '../../shared/hub';
import type { Avatar, LibraryPayload } from '../../shared/types';
import { ApiKey } from '../components/ApiKey';
import { AvatarPicker } from '../components/AvatarPicker';
import { AvatarImage } from '../components/Header';
import { hoverFocus, type ToastMsg } from '../components/ui';
import { CloudLogin } from '../components/CloudSaves';
import { RetroAchievementSettings } from '../components/RetroAchievements';
import { enterScreen, focusByKey } from '../lib/nav';

const allSteps = ['avatar', 'accounts', 'play'] as const;
const titles = { avatar: 'Avatar', accounts: 'Contas', play: 'Jogar' };
export type Step = typeof allSteps[number];
export type Panel = Step | 'settings';
type Account = Exclude<HubTodo, 'retro'>;
const accountTitle: Record<Account, string> = { steam: 'Conecte a Steam', google: 'Conecte o Google Drive', ra: 'Conecte o RetroAchievements', grid: 'Capas do SteamGridDB' };
const accountFocus: Record<Account, string[]> = { steam: ['steam-link'], google: ['cloud-login', 'cloud-key'], ra: ['ra-edit'], grid: ['grid-link'] };
const ready = async (id: Account) => id === 'steam' ? !!await window.api.steamKeySuffix() : id === 'grid' ? !!await window.api.gridKeySuffix()
  : id === 'ra' ? await window.api.raUsername().then(a => !!a && !a.wrong) : (await window.api.cloudOverview()).account.state === 'connected';

let handler: (() => void) | undefined;
/** B: volta um passo. Devolve false se a tela não está aberta. */
export const setupBack = () => { handler?.(); return !!handler; };

interface Props {
  panel: Step;
  go: (panel: Panel | null) => void;
  avatar: Avatar;
  choose: (avatar: Avatar) => void;
  library: LibraryPayload;
  /** Pedido no GameModeHub. undefined = instalado sem ele: só a Steam, como sempre. */
  todo?: HubTodo[];
  /** Quem já usa o launcher: só as contas pedidas, sem avatar nem fim. */
  once?: boolean;
  retroSetup: () => void;
  toast: (text: string, tone?: ToastMsg['tone']) => void;
}

export function Setup({ panel, go, avatar, choose, library, toast, todo, once = false, retroSetup }: Props) {
  const [finishing, setFinishing] = useState(false);
  const [at, setAt] = useState(0);
  const [connected, setConnected] = useState(false);
  const accounts = todo ? todo.filter((t): t is Account => t !== 'retro') : ['steam' as const];
  const steps = allSteps.filter(id => id !== 'accounts' || accounts.length);
  const step = steps.indexOf(panel), account = panel === 'accounts' ? accounts[at] : undefined;
  useLayoutEffect(() => enterScreen(panel, panel === 'avatar' ? `pick-${avatar}` : 'continue'), [panel]);
  useEffect(() => {
    if (!account) return;
    let active = true, focused = false;
    const check = () => void ready(account).then(ok => {
      if (!active) return;
      setConnected(ok);
      // Com o pedido do Hub, o foco já começa no botão de entrar.
      if (todo && !focused) { focused = true; requestAnimationFrame(() => { if (active && (ok || !accountFocus[account].some(k => focusByKey(k, false)))) focusByKey('continue', false); }); }
      else if (ok && (account === 'google' || account === 'ra')) requestAnimationFrame(() => { if (active) focusByKey('continue', false); });
    }).catch(() => {});
    setConnected(false); check();
    const offs = [window.api.onCloudChanged(check), window.api.onRaChanged(check)];
    return () => { active = false; offs.forEach(off => off()); };
  }, [account]);

  const leave = () => {
    void window.api.hubDone().catch(() => {});
    go(null);
    if (todo?.includes('retro')) retroSetup();
  };
  const next = () => {
    if (panel === 'accounts' && at + 1 < accounts.length) setAt(at + 1);
    else if (once) leave();
    else if (panel === 'play') void finish();
    else go(steps[step + 1]);
  };
  const back = () => {
    if (panel === 'accounts' && at > 0) setAt(at - 1);
    else if (once) { toast('As contas ficam em Configurações → Contas e chaves.', 'info'); leave(); }
    else if (step > 0) go(steps[step - 1]);
  };
  useEffect(() => { handler = back; return () => { handler = undefined; }; });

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
    if (todo?.includes('retro')) retroSetup();
  }

  return (
    <main className="screen scroll setup" data-nav-layer>
      <section className="setup-body">
        {!once && <ol className="setup-steps">
          {steps.map((id, i) => <li key={id} aria-current={panel === id ? 'step' : undefined}>
            <b>{i < step ? '✓' : i + 1}</b>{titles[id]}
          </li>)}
        </ol>}
        <h1>{panel === 'avatar' ? 'Escolha seu avatar' : account ? accountTitle[account] : 'Tudo pronto!'}</h1>
        {account && accounts.length > 1 && <p className="setup-count">Conta {at + 1} de {accounts.length}</p>}
        {panel === 'avatar' && <AvatarPicker value={avatar} choose={choose} profile={library.profile} down="continue" toast={toast} />}
        {account === 'steam' && <ApiKey key="steam" toast={toast} next={next} />}
        {account === 'grid' && <ApiKey key="grid" grid toast={toast} next={next} />}
        {account === 'google' && <CloudLogin toast={toast} />}
        {account === 'ra' && <RetroAchievementSettings />}
        {panel === 'play' && <div className="ready-profile">
          <div className="avatar"><AvatarImage avatar={avatar} profile={library.profile} /></div>
          <strong>{library.profile?.name || 'Jogador'}</strong>
          <p>{library.games.length ? 'Seu catálogo está pronto para explorar.' : 'Seus jogos aparecerão quando a Steam os encontrar.'}</p>
        </div>}
        <div className="setup-actions">
          {(step > 0 && !once || at > 0) && <button data-nav data-nav-key="setup-back" onMouseEnter={hoverFocus} onClick={back}>Voltar</button>}
          <button className="primary" data-nav data-nav-key="continue"
            data-nav-up={panel === 'avatar' ? `pick-${avatar}` : account === 'steam' ? 'steam-input' : account === 'grid' ? 'grid-input' : undefined}
            onMouseEnter={hoverFocus} onClick={next}>
            {panel === 'avatar' ? 'Continuar' : account ? connected ? 'Continuar' : 'Pular' : 'Jogar'} →
          </button>
        </div>
      </section>
    </main>
  );
}
