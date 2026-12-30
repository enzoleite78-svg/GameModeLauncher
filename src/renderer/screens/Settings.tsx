// Configurações (v1.3): categorias à esquerda, um assunto por vez à direita.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { HomeSection } from '../../shared/preferences';
import { options } from '../../shared/settings';
import type { Avatar, LibraryPayload } from '../../shared/types';
import { ApiKey, KeyLink } from '../components/ApiKey';
import { AvatarPicker } from '../components/AvatarPicker';
import { LookSettings } from '../components/LookSettings';
import { CloudSettings } from '../components/CloudSaves';
import { DriveSetup } from '../components/DriveSetup';
import { EmulatorFoldersEntry } from '../components/EmulatorFolders';
import { BeforeGameSettings } from '../components/Gameplay';
import { SecondScreenSettings, showSecondScreen } from '../components/SecondScreen';
import { BackupControls, ModSettings } from '../components/BackupControls';
import { nav } from '../components/Modal';
import { MusicSettings } from '../components/MusicSettings';
import { ProfileSettings } from '../components/ProfileSettings';
import { QuickPanelSettings } from '../components/QuickPanel';
import { RetroAchievementSettings } from '../components/RetroAchievements';
import { Audio, CacheSettings, CaptureFolder, DetailsSetting, HomePreferences, type Toast } from '../components/SettingBlocks';
import { Cycle, Toggle } from '../components/SettingRows';
import { hoverFocus } from '../components/ui';
import { UpdateControls } from '../components/UpdateControls';
import type { Action } from '../lib/input';
import { enterScreen, focusByKey } from '../lib/nav';
import { sfx } from '../lib/sound';
import { catalogReadOnly } from '../lib/store';
import { ConsoleModePage } from './ConsoleMode';
import { SteamPopupHelp } from './SteamPopupHelp';
import './settings.css';

const categories = {
  perfil: ['Perfil', 'Quem está usando o launcher', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20c.8-3.6 3.8-5.5 7.5-5.5s6.700 1.900 7.500 5.500'],
  contas: ['Contas e chaves', 'Lojas e serviços ligados a este perfil', 'M14.500 9.500a4.500 4.500 0 1 0-4.200 4.500L12 15.700v2h2v2h3.500v-3.300l-4-4a4.500 4.500 0 0 0 1-2.900ZM8.800 8.500h.01'],
  nuvem: ['Nuvem e Google Drive', 'Seus saves e a pasta dos seus jogos', 'M7 18.500h10a4.200 4.200 0 0 0 .7-8.340A6 6 0 0 0 6.200 9.300 4.700 4.700 0 0 0 7 18.500ZM12 16v-4.500M10 13.300l2-2 2 2'],
  aparencia: ['Tela e aparência', 'Tamanho, cores e proteção da tela', 'M3.500 5h17v11.500h-17zM8.500 20h7M12 16.500V20'],
  inicio: ['Tela inicial', 'O que aparece no Início e em que ordem', 'M4 11.500 12 4.500l8 7M6 10v9.500h12V10M10 19.500v-5h4v5'],
  som: ['Som e música', 'Música de fundo e efeitos', 'M9 18V6l10-2v12M9 18a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0ZM19 16a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0Z'],
  controles: ['Controles e jogo', 'Botões, vibração e o que acontece na partida', 'M7.500 7.500h9a5 5 0 0 1 4.800 6.200l-.6 2.500a2.300 2.300 0 0 1-4 .9L15 15H9l-1.700 2.100a2.300 2.300 0 0 1-4-.9l-.6-2.500a5 5 0 0 1 4.800-6.200ZM8 9.800v3M6.500 11.300h3M16 10.300h.01M17.500 12h.01'],
  social: ['Conquistas e Discord', 'Avisos durante o jogo e status', 'M8 4.500h8v5a4 4 0 0 1-8 0zM8 6H5a3.500 3.500 0 0 0 3.200 4M16 6h3a3.500 3.500 0 0 1-3.200 4M12 13.500V17M8.500 19.500h7M10 17h4'],
  rapido: ['Acesso rápido', 'O painel lateral aberto pelo controle', 'M4 5h16v14H4zM14.500 5v14M17 8.500h.5M17 12h.5'],
  rede: ['Wi-Fi e Bluetooth', 'Redes e aparelhos sem sair do launcher', 'M4 10a11.500 11.500 0 0 1 16 0M7 13.200a7.200 7.200 0 0 1 10 0M10 16.300a3 3 0 0 1 4 0M12 19h.01'],
  retro: ['Modo Retrô', 'Consoles, emuladores, sons e jogos do Google Drive', 'M5 4h14v16H5zM8.500 4v6h7V4M8.500 16h7'],
  segundatela: ['Segunda tela', 'Wii U, 3DS e DS em dois monitores ou com o Moonlight', 'M3 4.500h12v8.500H3zM6.500 16h5M9 13v3M14 16h7v4.500h-7z'],
  sistema: ['Sistema', 'Windows, armazenamento e atualizações', 'M12 15.200a3.200 3.200 0 1 0 0-6.400 3.200 3.200 0 0 0 0 6.400ZM12 3.500v2.300M12 18.200v2.300M3.500 12h2.300M18.200 12h2.300M6 6l1.600 1.600M16.400 16.400 18 18M18 6l-1.600 1.600M7.600 16.400 6 18'],
  backup: ['Backup e aplicativos', 'Cópia do launcher e integrações', 'M12 4v11M8 11l4 4 4-4M4.500 16v3.500h15V16'],
} as const;
export type SettingsCategory = keyof typeof categories;
const ids = Object.keys(categories) as SettingsCategory[];

// A categoria aberta sobrevive às telas internas (Controles, Sistema…), que voltam para o mesmo ponto.
let last: SettingsCategory = 'perfil';
/** Destino pedido por um atalho. Vale uma vez e vence o foco lembrado. */
let asked: SettingsCategory | undefined;
/** Escolhe a categoria antes de abrir as Configurações. */
export function settingsCategory(id: SettingsCategory) {
  last = asked = id;
  window.dispatchEvent(new CustomEvent('settings-category', { detail: id }));
}

function Group({ title, note, children }: { title?: string; note?: string; children: ReactNode }) {
  return <section className="set-group" aria-label={title}>
    {title && <h3>{title}</h3>}
    {note && <p className="setting-note">{note}</p>}
    {children}
  </section>;
}

function Go({ k, label, info, open }: { k: string; label: string; info?: string; open: () => void }) {
  return <button className="setup-line" data-nav data-nav-key={k} onMouseEnter={hoverFocus} onClick={open}>{label} <span>{info} ›</span></button>;
}

function Fullscreen({ toast }: { toast: Toast }) {
  const [full, setFull] = useState(false);
  useEffect(() => { void window.api.isFullscreen().then(setFull).catch(() => toast('Não foi possível consultar a tela cheia.', 'warn')); }, [toast]);
  return <button data-nav disabled={catalogReadOnly} data-nav-key="fullscreen" className="setup-line" role="switch" aria-checked={full}
    onMouseEnter={hoverFocus} onClick={() => void window.api.toggleFullscreen(true).then(setFull)
      .catch(() => toast('Não foi possível alternar a tela cheia.', 'warn'))}>Tela cheia <i /></button>;
}

function Rescan({ library, update, toast }: { library: LibraryPayload; update: (lib: LibraryPayload) => void; toast: Toast }) {
  const [scanning, setScanning] = useState(false);
  async function scan() {
    if (scanning) return;
    setScanning(true);
    try {
      const result = await window.api.refreshLibrary();
      update(result);
      if (result.error || !result.steamFound) toast(result.error ?? 'Steam indisponível. Catálogo mantido.', 'warn');
      else toast('Biblioteca atualizada.', 'ok');
    } catch { toast('Não foi possível atualizar a biblioteca.', 'warn'); }
    finally { setScanning(false); }
  }
  return <button data-nav data-nav-key="rescan" className="setup-line" onMouseEnter={hoverFocus} onClick={scan}>
    {scanning ? 'Procurando jogos…' : 'Procurar jogos de novo'}
    <span>{library.games.length} {library.games.length === 1 ? 'jogo' : 'jogos'} ↻</span></button>;
}

export interface SettingsProps {
  motion: boolean; changeMotion: (enabled: boolean) => void;
  sections: HomeSection[]; changeSections: (sections: HomeSection[]) => void;
  avatar: Avatar; choose: (avatar: Avatar) => void;
  library: LibraryPayload; update: (lib: LibraryPayload) => void;
  toast: Toast; close: () => void;
  openStorage: () => void; openMaintenance: () => void; retroSetup: () => void;
  /** Linha que abriu a tela interna; o foco volta para ela. */
  restore: () => string | undefined;
}

let handler: ((action: Action) => boolean) | undefined;
export const settingsAction = (action: Action) => handler?.(action) ?? false;
function settingsHandler(next: (action: Action) => boolean) {
  handler = next;
  return () => { if (handler === next) handler = undefined; };
}

export function SettingsScreen(p: SettingsProps) {
  const { toast } = p;
  const [category, setCategory] = useState(last);
  // Páginas abertas por cima das categorias; ao fechar, o foco volta para a linha que abriu.
  const [inner, setInner] = useState<'set-steam-popup-help' | 'set-console-mode'>();
  const left = useRef<string>(undefined);
  const leaveInner = () => { sfx.back(); left.current = inner; setInner(undefined); };
  const pane = useRef<HTMLDivElement>(null);
  const inPane = () => !!pane.current?.contains(document.activeElement);

  function show(id: SettingsCategory) {
    if (id === last) return;
    last = id;
    setCategory(id);
    pane.current?.scrollTo(0, 0);
  }
  useEffect(() => {
    const pick = (e: Event) => { const id = (e as CustomEvent<SettingsCategory>).detail; setInner(undefined); setCategory(id); if (focusByKey('cat-' + id, false)) asked = undefined; };
    window.addEventListener('settings-category', pick);
    return () => window.removeEventListener('settings-category', pick);
  }, []);
  useLayoutEffect(() => {
    if (inner) return;
    const back = left.current ?? p.restore(), goal = asked, key = goal ? undefined : back;
    left.current = asked = undefined;
    // Devolver o foco lembrado passa por cima de outra categoria e a abre: com destino, ele é retomado em seguida.
    enterScreen('settings', 'cat-' + last);
    if (goal) show(goal);
    if (key) focusByKey(key, false);
    else focusByKey('cat-' + last, false);
  }, [inner]);
  // O App consulta este tratador antes das ações gerais (o dele é registrado por último e venceria).
  useLayoutEffect(() => settingsHandler(action => {
    if (inner) {
      if (action !== 'back') return false;
      leaveInner();
      return true;
    }
    // Voltar sobe um nível: da opção para as categorias, das categorias para fora.
    if (action === 'back' && inPane()) { sfx.back(); focusByKey('cat-' + last, false); return true; }
    if (action === 'lb' || action === 'rb') {
      const next = ids[(ids.indexOf(last) + (action === 'rb' ? 1 : -1) + ids.length) % ids.length];
      show(next); sfx.tab();
      focusByKey('cat-' + next, false);
      return true;
    }
    if (action === 'accept' && !inPane() && (document.activeElement as HTMLElement | null)?.dataset.navKey === 'cat-' + last) {
      const first = pane.current?.querySelector<HTMLElement>('[data-nav]:not([disabled])');
      if (first?.dataset.navKey) { sfx.accept(); focusByKey(first.dataset.navKey, false); return true; }
    }
    return false;
  }), [inner]);

  if (inner === 'set-console-mode') return <ConsoleModePage back={leaveInner} />;
  if (inner) return <SteamPopupHelp back={leaveInner} />;

  const level = { low: 'Baixo', normal: 'Normal', high: 'Alto' };
  const body: Record<SettingsCategory, () => ReactNode> = {
    perfil: () => <>
      <Group title="Quem está usando" note="Cada perfil tem os próprios amigos, conquistas, horas, chaves e login do Discord."><ProfileSettings /></Group>
      <Group title="Avatar deste perfil"><div className="settings-avatar"><AvatarPicker value={p.avatar} profile={p.library.profile} toast={toast} choose={async a => {
        try { await window.api.saveAvatar(a); p.choose(a); }
        catch { toast('Não foi possível salvar o avatar.', 'warn'); }
      }} /></div></Group>
    </>,
    contas: () => <>
      <Group title="Biblioteca">
        <Rescan library={p.library} update={p.update} toast={toast} />
        <Toggle k="epicLibrary" label="Jogos da Epic Games" hint="Instalados neste PC e, em Não instalados, os da sua conta. O programa da Epic precisa estar instalado e conectado." toast={toast} />
        <Toggle k="gogLibrary" label="Jogos da GOG" hint="Instalados neste PC e, em Não instalados, os da sua conta. O GOG Galaxy precisa estar instalado e conectado." toast={toast} />
        <Toggle k="steamSilentStart" label="Abrir a Steam em segundo plano com o launcher" toast={toast} />
      </Group>
      <Group title="Chaves"><ApiKey toast={toast} /><ApiKey grid toast={toast} /></Group>
      <Group><RetroAchievementSettings /></Group>
      <Group title="ScreenScraper" note="Peça as credenciais no site. Elas são preenchidas no modo Retrô, em Fontes de artes e dados.">
        <KeyLink provider="screen" k="screen-link" toast={toast} /></Group>
    </>,
    nuvem: () => <>
      <p className="setting-note">São duas ligações com o Google, e dá para usar só uma. A dos saves guarda uma cópia deles no seu Drive. A dos jogos só lê a pasta que você escolher.</p>
      <h3 className="set-part">1. Saves</h3><CloudSettings toast={toast} />
      <Group title="Emuladores"><EmulatorFoldersEntry>Pastas de saves dos emuladores</EmulatorFoldersEntry></Group>
      <h3 className="set-part">2. Jogos</h3><DriveSetup toast={toast} />
    </>,
    aparencia: () => <>
      <Group title="Jogos do PC" note="Layout e cores. A Vitrine põe o jogo em destaque e as caixas numa fileira."><LookSettings mode="pc" toast={toast} />
        <Toggle k="pcBox3d" label="Caixas em 3D na Vitrine do PC" toast={toast} />
        <Toggle k="pcAutoArt" label="Procurar fundos mais bonitos sozinho" hint="Steam, Epic, GOG e jogos adicionados. Só troca quando a imagem achada é melhor e nunca mexe no que você escolheu. Na primeira vez baixa uma lista de 112 MB." toast={toast} /></Group>
      <Group title="Retrô"><LookSettings mode="retro" toast={toast} />
        <Cycle k="retroBox" label="Tamanho das caixas" hint="Na fileira e na grade do Retrô." values={options.retroBox} names={{ small: 'Pequeno', medium: 'Médio', large: 'Grande' }} toast={toast} />
        <Cycle k="menuPlace" label="Menu da Vitrine" hint="Vale para o PC e o Retrô." values={options.menuPlace} names={{ top: 'Em cima', side: 'Na lateral' }} toast={toast} /></Group>
      <Group title="Leitura">
        <Cycle k="textScale" label="Tamanho do texto" values={options.textScale} names={{ 100: '100%', 115: '115%', 130: '130%' }} toast={toast} />
        <Toggle k="contrast" label="Alto contraste" toast={toast} />
        <Toggle k="reduceMotion" label="Reduzir movimento" toast={toast} />
      </Group>
      <Group title="Visual">
        <Fullscreen toast={toast} />
        <Cycle k="fluidity" label="Perfil de fluidez" hint="Econômico desliga vidro, brilho e animações." values={options.fluidity}
          names={{ eco: 'Econômico', balanced: 'Equilibrado', performance: 'Desempenho' }} toast={toast} />
        <Cycle k="focusGlow" label="Brilho do foco" values={options.focusGlow} names={level} toast={toast} />
        <Cycle k="glass" label="Transparência" values={options.glass} names={level} toast={toast} />
        <Cycle k="keyboardTheme" label="Cor do teclado virtual" values={options.keyboardTheme} names={Object.fromEntries(options.keyboardTheme.map(t => [t, t]))} toast={toast} />
        <Toggle k="trailerAutoplay" label="Reproduzir trailers sozinho" toast={toast} />
        <Toggle k="hideClock" label="Ocultar relógio" toast={toast} />
        <Toggle k="hideHints" label="Ocultar rodapé de atalhos" toast={toast} />
      </Group>
      <Group title="Proteção da tela OLED">
        <Cycle k="dimAfter" label="Escurecer sem uso" values={options.dimAfter} names={{ 0: 'Desligado', 2: '2 min', 5: '5 min', 10: '10 min' }} toast={toast} />
        <Cycle k="restAfter" label="Modo descanso" values={options.restAfter} names={{ 0: 'Desligado', 15: '15 min', 30: '30 min' }} toast={toast} />
        <Toggle k="pixelShift" label="Deslocar o topo e o rodapé aos poucos" toast={toast} />
      </Group>
    </>,
    inicio: () => <Group><HomePreferences motion={p.motion} changeMotion={p.changeMotion} sections={p.sections} changeSections={p.changeSections} toast={toast} /></Group>,
    som: () => window.api.safeMode ? <p className="setting-note">Os sons ficam desligados no modo seguro.</p> : <>
      <Group title="Música de fundo" note="Toca em qualquer aba do modo PC e para quando um jogo começa."><MusicSettings toast={toast} /></Group>
      <Group title="Efeitos"><Toggle k="sound" label="Sons da interface" toast={toast} /><Audio toast={toast} /></Group>
    </>,
    controles: () => <>
      <Group title="Controle">
        <Go k="set-controllers" label="Controles" info="Nome, tipo, botões e teste" open={() => window.dispatchEvent(new Event('show-controllers'))} />
        <Cycle k="repeat" label="Repetição do direcional" values={options.repeat} names={{ slow: 'Lenta', normal: 'Normal', fast: 'Rápida' }} toast={toast} />
        <Toggle k="haptics" label="Vibração do controle" toast={toast} />
        <Cycle k="hapticStrength" label="Intensidade da vibração" values={options.hapticStrength} names={{ low: 'Baixa', normal: 'Normal', high: 'Alta' }} toast={toast} />
      </Group>
      <Group title="Durante o jogo">
        <Toggle k="pauseFreeze" label="Congelar o jogo no menu do botão Home" hint="O controle não mexe no jogo enquanto o menu está aberto. Jogos online ficam de fora." toast={toast} />
        <Toggle k="launchOnTop" label="Launcher por cima enquanto o jogo abre" hint="Esconde o aviso “Iniciando” da Steam e traz o jogo para a frente." toast={toast} />
        <BeforeGameSettings toast={toast} />
      </Group>
      {!window.api.safeMode && <p className="setting-note">Se o botão Guide abrir a Steam, use Ctrl+Shift+Home ou desative o Guide no Steam Input.</p>}
    </>,
    social: () => <>
      <Group title="Conquistas" note="Usa as chaves da Steam e do RetroAchievements já salvas.">
        <Toggle k="achievementPopup" label="Aviso de conquista durante o jogo" toast={toast} />
        <Cycle k="achievementCorner" label="Canto do aviso" values={options.achievementCorner} toast={toast}
          names={{ 'bottom-right': 'Inferior direito', 'bottom-left': 'Inferior esquerdo', 'top-right': 'Superior direito', 'top-left': 'Superior esquerdo' }} />
        <Go k="set-steam-popup-help" label="Desligar o aviso da Steam" open={() => setInner('set-steam-popup-help')} />
      </Group>
      <Group title="Discord">
        <Toggle k="discordPresence" label="Mostrar no Discord o que estou jogando" toast={toast} />
        {!window.api.safeMode && <Toggle k="discordTab" label="Aba do Discord no launcher" toast={toast} />}
      </Group>
    </>,
    rapido: () => <Group><QuickPanelSettings toast={toast} /></Group>,
    rede: () => <Group note="Conectar, esquecer redes e parear aparelhos."><Go k="set-wireless" label="Wi-Fi e Bluetooth" open={() => window.dispatchEvent(new Event('show-wireless'))} /></Group>,
    retro: () => <><Group>
      <button {...nav('set-retro')} className="setup-line" onClick={p.retroSetup}>Consoles, Emuladores e Jogos <span>›</span></button>
      <Go k="set-second-screen" label="Segunda tela" info="Wii U, 3DS e DS" open={showSecondScreen} />
      <Toggle k="consoleSound" label="Som ao entrar em cada console" toast={toast} />
    </Group><DriveSetup toast={toast} /></>,
    segundatela: () => <SecondScreenSettings toast={toast} />,
    sistema: () => <>
      <Group title="Este computador">
        <Go k="set-system" label="Sistema" info="Tela, energia, áudio e início" open={() => window.dispatchEvent(new Event('show-system'))} />
        <Go k="set-console-mode" label="Modo Console" info="O que abre ao ligar o PC" open={() => setInner('set-console-mode')} />
        <CacheSettings toast={toast} openStorage={p.openStorage} />
        <CaptureFolder toast={toast} />
        <Go k="set-maintenance" label="Diagnóstico e restauração" open={p.openMaintenance} />
      </Group>
      <Group title="Atualizações"><Toggle k="autoUpdate" label="Procurar atualizações ao abrir" toast={toast} /><UpdateControls /></Group>
    </>,
    backup: () => <><Group><BackupControls /></Group><Group><ModSettings /></Group><Group><DetailsSetting toast={toast} /></Group></>,
  };
  const [title, about] = categories[category];

  return <main className="screen setup settings-screen" data-nav-layer>
    <aside className="settings-rail">
      <h1>Configurações</h1>
      <nav aria-label="Categorias">
        {ids.map(id => <button key={id} data-nav data-nav-group="settings-cats" data-nav-key={'cat-' + id} aria-current={category === id ? 'page' : undefined}
          // No controle, passar por cima já mostra a categoria. No mouse, só o clique troca.
          onFocus={() => { if (document.documentElement.dataset.input !== 'mouse') show(id); }} onClick={() => show(id)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={categories[id][2]} /></svg>{categories[id][0]}</button>)}
      </nav>
      <button data-nav data-nav-key="setup-back" onMouseEnter={hoverFocus} onClick={p.close}>Voltar</button>
    </aside>
    <div className="settings-pane" ref={pane} key={category}>
      <header><h2>{title}</h2><p>{about}</p></header>
      {body[category]()}
    </div>
  </main>;
}
