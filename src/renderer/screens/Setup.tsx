import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cacheLimit, sectionNames, type HomeSection } from '../../shared/preferences';
import type { Avatar, LibraryPayload } from '../../shared/types';
import { AvatarImage } from '../components/Header';
import { AvatarPicker } from '../components/AvatarPicker';
import { hoverFocus, type ToastMsg } from '../components/ui';
import { enterScreen, focusByKey } from '../lib/nav';
import { catalogReadOnly } from '../lib/store';
import { forgetPack, sfx } from '../lib/sound';
import { BackupControls,ModSettings } from '../components/BackupControls';
import { UpdateControls } from '../components/UpdateControls';
import { initSettings, updateSettings, useSettings } from '../lib/settings';
import { builtinPacks, detailsURL, options, type SoundPack } from '../../shared/settings';
import { QuickPanelSettings } from '../components/QuickPanel';
import { Cycle, Toggle } from '../components/SettingRows';
import { Modal, nav, TextPad } from '../components/Modal';
import { onAction } from '../lib/input';
import { SteamPopupHelp } from './SteamPopupHelp';

const steps = ['avatar', 'accounts', 'play'] as const;
const titles = { avatar: 'Avatar', accounts: 'Contas', play: 'Jogar', settings: 'Configurações' };
export type Panel = keyof typeof titles;

interface Props {
  restoreControlFocus?:()=>boolean;
  restoreSystemFocus?:()=>boolean;
  openStorage:()=>void;
  openMaintenance:()=>void;
  restoreMaintenanceFocus?:()=>boolean;
  restoreStorageFocus?:()=>boolean;
  restoreWirelessFocus?:()=>boolean;
  motion: boolean;
  changeMotion: (enabled: boolean) => void;
  sections: HomeSection[];
  changeSections: (sections: HomeSection[]) => void;
  panel: Panel;
  go: (panel: Panel | null) => void;
  avatar: Avatar;
  choose: (avatar: Avatar) => void;
  library: LibraryPayload;
  update: (lib: LibraryPayload) => void;
  toast: (text: string, tone?: ToastMsg['tone']) => void;
  /** Abre "Consoles, Emuladores e Jogos" no modo Retrô (v0.5). */
  retroSetup?: () => void;
}

function ApiKey({ toast, next, grid = false }: Pick<Props, 'toast'> & { next?: () => void; grid?: boolean }) {
  const provider = grid ? 'SteamGridDB' : 'Steam Web API';
  const prefix = grid ? 'grid' : 'steam';
  const input = useRef<HTMLInputElement>(null);
  const edited = useRef(false);
  const [suffix, setSuffix] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void (grid ? window.api.gridKeySuffix() : window.api.steamKeySuffix()).then((value) => {
      if (active && !edited.current) setSuffix(value);
    }).catch(() => { if (active && !edited.current) setError('Não foi possível consultar a chave protegida.'); });
    return () => { active = false; };
  }, [grid]);

  async function save() {
    if (busy || !input.current) return;
    const key = input.current.value.trim();
    if (!(grid ? /^[a-z0-9_-]{16,128}$/i : /^[a-f0-9]{32}$/i).test(key)) {
      setError(grid ? 'Confira o formato da chave da SteamGridDB.' : 'Digite os 32 caracteres da chave hexadecimal.');
      input.current.focus();
      return;
    }
    edited.current = true;
    input.current.value = '';
    setBusy(true);
    setError('');
    try {
      setSuffix(await (grid ? window.api.saveGridKey(key) : window.api.saveSteamKey(key)));
      toast(`Chave da ${provider} salva.`, 'ok');
      if (input.current) next?.();
    } catch {
      setError('Não foi possível proteger ou salvar a chave. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="key-box glass">
      <div className="setup-line">
        <strong>Chave da {provider}</strong>
        <span>{suffix ? `•••• ${suffix}` : 'Opcional'}</span>
      </div>
      <p>{grid ? 'Escolha capas, fundos e logos na página do jogo.' : 'A biblioteca local funciona sem chave.'} A chave fica protegida neste computador.</p>
      <div className="setup-line">
        <input disabled={catalogReadOnly} type="password" ref={input} data-nav data-nav-key={prefix + '-input'} data-nav-down={prefix + '-save'}
          autoComplete="off" spellCheck={false} aria-label={'Chave da ' + provider}
          placeholder={suffix ? 'Inserir outra chave' : 'Digite ou cole a chave'} readOnly={busy}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              void save();
            }
          }} />
        <button disabled={catalogReadOnly} data-nav data-nav-key={prefix + '-save'} data-nav-left={prefix + '-input'} data-nav-up={prefix + '-input'} data-nav-right={!grid && !next ? 'grid-input' : undefined} data-nav-down={next ? 'continue' : 'setup-back'}
          onMouseEnter={hoverFocus} onClick={save}>{busy ? 'Salvando…' : next ? 'Salvar e continuar' : 'Salvar'}</button>
      </div>
      {error && <div role="alert">{error}</div>}
    </div>
  );
}

function Preferences({ library, update, toast }: Pick<Props, 'library' | 'update' | 'toast'>) {
  const [full, setFull] = useState(false);
  const [scanning, setScanning] = useState(false);
  useEffect(() => {
    void window.api.isFullscreen().then(setFull)
      .catch(() => toast('Não foi possível consultar a tela cheia.', 'warn'));
  }, [toast]);

  async function scan() {
    if (scanning) return;
    setScanning(true);
    try {
      const result = await window.api.refreshLibrary();
      update(result);
      if (result.error || !result.steamFound) toast(result.error ?? 'Steam indisponível. Catálogo mantido.', 'warn');
      else toast('Biblioteca atualizada.', 'ok');
    } catch {
      toast('Não foi possível atualizar a biblioteca.', 'warn');
    } finally {
      setScanning(false);
    }
  }

  return (
    <div className="preferences">
      <Toggle k="sound" label="Sons da interface" toast={toast} />
      <button data-nav disabled={catalogReadOnly} data-nav-key="fullscreen" className="setup-line" role="switch" aria-checked={full}
        onMouseEnter={hoverFocus} onClick={() => void window.api.toggleFullscreen(true).then(setFull)
          .catch(() => toast('Não foi possível alternar a tela cheia.', 'warn'))}>
        Tela cheia <i />
      </button>
      <Toggle k="trailerAutoplay" label="Reproduzir trailers automaticamente" toast={toast} />
      <button data-nav data-nav-key="rescan" data-nav-down="set-storage" className="setup-line"
        onMouseEnter={hoverFocus} onClick={scan}>
        {scanning ? 'Procurando jogos…' : 'Reescanear biblioteca'}
        <span>{library.games.length} {library.games.length === 1 ? 'jogo' : 'jogos'} ↻</span>
      </button>
    </div>
  );
}

function HomePreferences({ motion, changeMotion, sections, changeSections, toast }:
  Pick<Props, 'motion' | 'changeMotion' | 'sections' | 'changeSections' | 'toast'>) {
  const pending = useRef(false);
  async function edit(index: number, direction: -1 | 0 | 1) {
    const next = [...sections];
    const other = index + direction;
    if (pending.current || !next[other]) return;
    if (direction) [next[index], next[other]] = [next[other], next[index]];
    else next[index] = { ...next[index], enabled: !next[index].enabled };
    pending.current = true;
    try {
      await window.api.saveSections(next);
      changeSections(next);
      if (direction) {
        const key = `order-${sections[index].id}-${direction}`;
        requestAnimationFrame(() => focusByKey(key, false));
      }
    } catch {
      toast('Não foi possível salvar as seções do Início.', 'warn');
    } finally {
      pending.current = false;
    }
  }

  return (
    <div className="preferences section-settings">
      <h2>Seções do Início</h2>
      {sections.map(({ id, enabled }, i) => (
        <div key={id} className="section-setting">
          <button data-nav disabled={catalogReadOnly} data-nav-key={`section-${id}`} role="switch" aria-checked={enabled}
            className="setup-line" onClick={() => edit(i, 0)} onMouseEnter={hoverFocus}>
            {sectionNames[id]} <i />
          </button>
          {([-1, 1] as const).map((dir) => (
            <button key={dir} data-nav disabled={catalogReadOnly} data-nav-key={`order-${id}-${dir}`} aria-disabled={!sections[i + dir]}
              aria-label={`${dir < 0 ? 'Subir' : 'Descer'} ${sectionNames[id]}`}
              onClick={() => edit(i, dir)} onMouseEnter={hoverFocus}>{dir < 0 ? '↑' : '↓'}</button>
          ))}
        </div>
      ))}
      <button data-nav disabled={catalogReadOnly} data-nav-key="home-motion" className="setup-line" role="switch" aria-checked={motion}
        onMouseEnter={hoverFocus} onClick={() => {
          void window.api.saveHomeMotion(!motion).then(changeMotion)
            .catch(() => toast('Não foi possível salvar o movimento do Início.', 'warn'));
        }}>
        Animar fundo do Início após 2 s <i />
      </button>
    </div>
  );
}

function DetailsSetting({ toast }: Pick<Props, 'toast'>) {
  const { detailsURL: saved } = useSettings();
  const [text, setText] = useState(saved ?? '');
  const [pad, setPad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(value: string | null) {
    if (busy) return;
    const url = value === null ? null : detailsURL(value);
    if (value !== null && !url) { setError('Use um endereço completo começando com https://'); return; }
    setBusy(true);
    setError('');
    try {
      await updateSettings({ detailsURL: url });
      setText(url ?? '');
      toast(url ? 'Site da aba Detalhes salvo.' : 'Site da aba Detalhes removido.', 'ok');
    } catch {
      setError('Não foi possível salvar o endereço.');
    } finally { setBusy(false); }
  }
  return (
    <div className="key-box glass details-setting">
      <div className="setup-line"><strong>Site da aba Detalhes</strong><span>{saved ? new URL(saved).host : 'Nenhum'}</span></div>
      <p>Só endereços https://. Links para outros sites abrem no navegador.</p>
      <div className="setup-line">
        <input disabled={catalogReadOnly} data-nav data-nav-key="details-url" type="url" value={text} spellCheck={false} autoComplete="off"
          placeholder="https://" aria-label="Endereço do site" onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); void save(text); } }} />
        <button disabled={catalogReadOnly} data-nav data-nav-key="details-type" onMouseEnter={hoverFocus} onClick={() => setPad(true)}>Digitar</button>
        <button disabled={catalogReadOnly} data-nav data-nav-key="details-save" onMouseEnter={hoverFocus} onClick={() => save(text)}>{busy ? 'Salvando…' : 'Salvar'}</button>
        {saved && <button disabled={catalogReadOnly} data-nav data-nav-key="details-clear" onMouseEnter={hoverFocus} onClick={() => save(null)}>Remover</button>}
      </div>
      {error && <div role="alert">{error}</div>}
      {pad && <Modal initial="key-0" close={() => { setPad(false); focusByKey('details-save', false); }}>
        <h2 id="folder-title">Endereço do site</h2>
        <TextPad pad="url" value={text} change={v => { if (v.length <= 2048) setText(v); }}
          cancel={() => { setPad(false); focusByKey('details-save', false); }} />
      </Modal>}
    </div>
  );
}

function Accessibility({ toast }: Pick<Props, 'toast'>) {
  return (
    <div className="preferences">
      <h2>Acessibilidade e fluidez</h2>
      <Cycle k="textScale" label="Tamanho do texto" values={options.textScale} names={{ 100: '100%', 115: '115%', 130: '130%' }} toast={toast} />
      <Toggle k="contrast" label="Alto contraste" toast={toast} />
      <Toggle k="reduceMotion" label="Reduzir movimento" toast={toast} />
      <Cycle k="repeat" label="Repetição do direcional" values={options.repeat} names={{ slow: 'Lenta', normal: 'Normal', fast: 'Rápida' }} toast={toast} />
      <Cycle k="fluidity" label="Perfil de fluidez" values={options.fluidity}
        names={{ eco: 'Econômico', balanced: 'Equilibrado', performance: 'Desempenho' }} toast={toast} />
      <p className="setting-note">Econômico desliga vidro, brilho, trailers automáticos e animações. Desempenho pré-carrega mais capas.
        Com um jogo aberto, o launcher pausa trailers e animações.</p>
    </div>
  );
}

function ScreenCare({ toast }: Pick<Props, 'toast'>) {
  const level = { low: 'Baixo', normal: 'Normal', high: 'Alto' };
  return (
    <div className="preferences">
      <h2>Tela e proteção OLED</h2>
      <Cycle k="dimAfter" label="Escurecer sem uso" values={options.dimAfter} names={{ 0: 'Desligado', 2: '2 min', 5: '5 min', 10: '10 min' }} toast={toast} />
      <Cycle k="restAfter" label="Modo descanso" values={options.restAfter} names={{ 0: 'Desligado', 15: '15 min', 30: '30 min' }} toast={toast} />
      <Toggle k="hideClock" label="Ocultar relógio" toast={toast} />
      <Toggle k="hideHints" label="Ocultar rodapé de atalhos" toast={toast} />
      <Cycle k="focusGlow" label="Brilho do foco" values={options.focusGlow} names={level} toast={toast} />
      <Cycle k="glass" label="Transparência" values={options.glass} names={level} toast={toast} />
      <Toggle k="pixelShift" label="Deslocar Header e rodapé (pixel shift)" toast={toast} />
    </div>
  );
}

function Audio({ toast }: Pick<Props, 'toast'>) {
  const { soundPack } = useSettings();
  const [packs, setPacks] = useState<SoundPack[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void window.api.getCatalog().then(s => setPacks(s.soundPacks)).catch(() => {}); }, []);
  const names: Record<string, string> = { ...builtinPacks, ...Object.fromEntries(packs.map(p => [p.id, p.name])) };
  const user = packs.find(p => p.id === soundPack);
  async function add() {
    if (busy) return;
    setBusy(true);
    try {
      const pack = await window.api.importSoundPack();
      if (pack) {
        setPacks(list => [...list, pack]);
        await updateSettings({ soundPack: pack.id });
        sfx.accept();
        toast(`Pack "${pack.name}" importado com ${pack.sounds.length} de 7 sons.`, 'ok');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '';
      toast(message || 'Não foi possível importar o pack.', 'warn');
    } finally { setBusy(false); }
  }
  async function remove() {
    if (busy || !user) return;
    setBusy(true);
    try {
      initSettings(await window.api.removeSoundPack(user.id));
      forgetPack(user.id);
      setPacks(list => list.filter(p => p.id !== user.id));
      toast('Pack removido.', 'ok');
    } catch { toast('Não foi possível remover o pack.', 'warn'); }
    finally { setBusy(false); }
  }
  return (
    <div className="preferences">
      <h2>Áudio e vibração</h2>
      <Cycle k="volume" label="Volume dos efeitos" values={options.volume}
        names={Object.fromEntries(options.volume.map(v => [v, v ? v + '%' : 'Mudo']))} toast={toast} />
      <Cycle k="soundPack" label="Sound pack" values={Object.keys(names)} names={names} toast={toast} />
      <div className="setting-actions">
        <button data-nav data-nav-key="pack-test" onMouseEnter={hoverFocus} onClick={() => { sfx.tab(); setTimeout(() => sfx.accept(), 180); }}>Testar</button>
        <button data-nav disabled={catalogReadOnly} data-nav-key="pack-import" onMouseEnter={hoverFocus} onClick={add}>{busy ? 'Abrindo…' : 'Importar pasta'}</button>
        {user && <button data-nav disabled={catalogReadOnly} data-nav-key="pack-remove" onMouseEnter={hoverFocus} onClick={remove}>Remover pack</button>}
      </div>
      <p className="setting-note">Pasta com move, select, back, open, launch, capture e mode em .wav ou .ogg (até 1 MB cada). Som que faltar usa o pack Padrão.</p>
      <Toggle k="haptics" label="Vibração do controle" toast={toast} />
      <Cycle k="hapticStrength" label="Intensidade da vibração" values={options.hapticStrength} names={{ low: 'Baixa', normal: 'Normal', high: 'Alta' }} toast={toast} />
    </div>
  );
}

function CaptureFolder({ toast }: Pick<Props, 'toast'>) {
  const [base, setBase] = useState<string>();
  const [custom, setCustom] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => window.api.capturesBase().then(setBase).catch(() => setBase(''));
  useEffect(() => {
    void load();
    void window.api.getCatalog().then(s => setCustom(!!s.capturesDir)).catch(() => {});
  }, []);
  async function run(reset: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      const dir = reset ? await window.api.resetCapturesDir() : await window.api.chooseCapturesDir();
      setCustom(!!dir);
      await load();
      if (reset) toast('Capturas voltaram para a pasta Imagens.', 'ok');
    } catch {
      toast('Não foi possível trocar a pasta das capturas.', 'warn');
    } finally { setBusy(false); }
  }
  return (
    <div className="capture-folder">
      <button className="setup-line" data-nav disabled={catalogReadOnly} data-nav-key="captures-dir" onMouseEnter={hoverFocus} onClick={() => run(false)}>
        Pasta das capturas (F11) <span title={base}>{base ? base : '—'}</span>
      </button>
      {custom && <button className="setup-line" data-nav disabled={catalogReadOnly} data-nav-key="captures-reset" onMouseEnter={hoverFocus}
        onClick={() => run(true)}>Voltar para a pasta Imagens</button>}
    </div>
  );
}

function CacheSettings({ toast,openStorage }: Pick<Props, 'toast'|'openStorage'>) {
  const [bytes, setBytes] = useState<number>();
  useEffect(() => {
    void window.api.imageCacheSize().then(setBytes).catch(() => toast('Falha ao medir o cache.', 'warn'));
  }, [toast]);

  const mb = (value: number) => (value / 1024 ** 2).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  return (
    <button className="setup-line cache-setting" data-nav data-nav-key="set-storage"
      onMouseEnter={hoverFocus} onClick={openStorage}>
      Armazenamento
      <span>Cache · {bytes === undefined ? '—' : mb(bytes)} de {mb(cacheLimit)} MB</span>
    </button>
  );
}

export function Setup({ motion, changeMotion, sections, changeSections, panel, go, avatar, choose, library, update, toast, retroSetup, restoreControlFocus, restoreSystemFocus, restoreWirelessFocus, openStorage, restoreStorageFocus, openMaintenance, restoreMaintenanceFocus }: Props) {
  const settings = panel === 'settings';
  const [finishing, setFinishing] = useState(false);
  const [steamPopupHelp, setSteamPopupHelp] = useState(false);
  const helpOpened = useRef(false);
  const step = settings ? -1 : steps.indexOf(panel);
  useLayoutEffect(() => {
    if (steamPopupHelp) return;
    enterScreen(panel, settings ? 'set-sound' : panel === 'avatar' ? `pick-${avatar}` : 'continue');
    // O controle volta ao atalho que abriu a ajuda, junto da preferência do launcher.
    if (helpOpened.current) {
      helpOpened.current = false;
      focusByKey('set-steam-popup-help', false);
    }
    // Ao voltar de Controles, a memória do restante da configuração fica preservada.
    if (settings && restoreControlFocus?.()) focusByKey('set-controllers',false);
    if (settings && restoreSystemFocus?.()) focusByKey('set-system',false);
    if (settings && restoreStorageFocus?.()) focusByKey('set-storage',false);
    if (settings && restoreWirelessFocus?.()) focusByKey('set-wireless',false);
    if (settings && restoreMaintenanceFocus?.()) focusByKey('set-maintenance', false);
  }, [panel, steamPopupHelp]);

  const closeSteamPopupHelp = () => {
    sfx.back();
    setSteamPopupHelp(false);
  };
  useLayoutEffect(() => {
    if (!steamPopupHelp) return;
    return onAction(action => {
      if (action !== 'back') return false;
      closeSteamPopupHelp();
      return true;
    });
  }, [steamPopupHelp]);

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

  if (steamPopupHelp) return <SteamPopupHelp back={closeSteamPopupHelp} />;

  return (
    <main className="screen scroll setup" data-nav-layer>
      <section className={settings ? 'setup-body settings-body' : 'setup-body'}>
        {!settings && <ol className="setup-steps">
          {steps.map((id, i) => <li key={id} aria-current={panel === id ? 'step' : undefined}>
            <b>{i < step ? '✓' : i + 1}</b>{titles[id]}
          </li>)}
        </ol>}
        <h1>{settings ? titles.settings : ['Escolha seu avatar', 'Conecte a Steam', 'Tudo pronto!'][step]}</h1>
        {settings && <section aria-label="Contas" className="store-settings">
          <h2>Contas</h2>
          <p>Inclui na biblioteca os jogos instalados neste PC.</p>
          <Toggle k="epicLibrary" label="Biblioteca Epic Games" toast={toast}/>
          <Toggle k="gogLibrary" label="Biblioteca GOG" toast={toast}/>
        </section>}
        {settings && <section aria-label="Steam, Discord e conquistas" className="store-settings">
          <h2>Steam, Discord e conquistas</h2>
          <p>O pop-up de conquistas usa as chaves da Steam e do RetroAchievements já salvas.</p>
          <Toggle k="discordPresence" label="Mostrar no Discord o que estou jogando" toast={toast}/>
          {!window.api.safeMode&&<Toggle k="discordTab" label="Aba do Discord no launcher" toast={toast}/>}
          <Toggle k="steamSilentStart" label="Abrir a Steam em segundo plano com o launcher" toast={toast}/>
          <Toggle k="achievementPopup" label="Pop-up de conquistas" toast={toast}/>
          <Cycle k="achievementCorner" label="Canto do pop-up" values={options.achievementCorner} toast={toast}
            names={{'bottom-right':'Inferior direito','bottom-left':'Inferior esquerdo','top-right':'Superior direito','top-left':'Superior esquerdo'}}/>
          <button className="setup-line" {...nav('set-steam-popup-help')} onClick={() => {
            helpOpened.current = true;
            setSteamPopupHelp(true);
          }}>Desligar o pop-up da Steam <span aria-hidden="true">›</span></button>
          <Toggle k="autoUpdate" label="Procurar atualizações ao abrir" toast={toast}/>
        </section>}
        {settings&&<div className="backup-layout"><BackupControls/><ModSettings/></div>}
        {settings && <UpdateControls />}
        {settings && <div className="settings-columns">
          <div>
            <h2>Geral</h2>
            <Preferences library={library} update={update} toast={toast} />
            <CacheSettings toast={toast} openStorage={openStorage} />
            <button className="setup-line" data-nav data-nav-key="set-wireless" onClick={()=>window.dispatchEvent(new Event('show-wireless'))}>Wi-Fi e Bluetooth <span>›</span></button>
            <button className="setup-line" data-nav data-nav-key="set-system" onClick={()=>window.dispatchEvent(new Event('show-system'))}>Sistema <span>›</span></button>
            <button className="setup-line" data-nav data-nav-key="set-controllers" onClick={()=>window.dispatchEvent(new Event('show-controllers'))}>Controles <span>›</span></button>
            <button className="setup-line" data-nav data-nav-key="set-maintenance" onMouseEnter={hoverFocus} onClick={openMaintenance}>Diagnóstico e restauração <span>›</span></button>
            <h2>Aparência</h2>
            <Cycle k="keyboardTheme" label="Cor do teclado" values={options.keyboardTheme} names={Object.fromEntries(options.keyboardTheme.map(t=>[t,t]))} toast={toast}/>
            <CaptureFolder toast={toast} />
            {!window.api.safeMode && <p className="guide-tip">Se o botão Guide abrir a Steam, use Ctrl+Shift+Home ou desative o Guide no Steam Input.</p>}
            {retroSetup && <button data-nav data-nav-key="set-retro" className="setup-line" onMouseEnter={hoverFocus} onClick={retroSetup}>
              Consoles, Emuladores e Jogos <span>Retrô ›</span></button>}
          </div>
          <QuickPanelSettings toast={toast}/>
          <Accessibility toast={toast} />
          <ScreenCare toast={toast} />
          {!window.api.safeMode && <Audio toast={toast} />}
          <HomePreferences motion={motion} changeMotion={changeMotion} sections={sections} changeSections={changeSections} toast={toast} />
          <div className="settings-avatar">
            <h2>Avatar</h2>
            <AvatarPicker value={avatar} profile={library.profile} toast={toast} choose={async a => {
              try { await window.api.saveAvatar(a); choose(a); }
              catch { toast('Não foi possível salvar o avatar.', 'warn'); }
            }} />
          </div>
        </div>}
        {panel === 'avatar' && <AvatarPicker value={avatar} choose={choose} profile={library.profile} down="continue" toast={toast} />}
        {settings && <div className="api-keys"><ApiKey toast={toast} /><ApiKey grid toast={toast} /><DetailsSetting toast={toast} /></div>}
        {panel === 'accounts' && <ApiKey toast={toast} next={() => go('play')} />}
        {panel === 'play' && <div className="ready-profile">
          <div className="avatar"><AvatarImage avatar={avatar} profile={library.profile} /></div>
          <strong>{library.profile?.name || 'Jogador'}</strong>
          <p>{library.games.length ? 'Seu catálogo está pronto para explorar.' : 'Seus jogos aparecerão quando a Steam os encontrar.'}</p>
        </div>}
        <div className="setup-actions">
          {(settings || step > 0) && <button data-nav data-nav-key="setup-back" onMouseEnter={hoverFocus}
            onClick={() => go(settings ? null : steps[step - 1])}>Voltar</button>}
          {!settings && <button className="primary" data-nav data-nav-key="continue"
            data-nav-up={panel === 'avatar' ? `pick-${avatar}` : panel === 'accounts' ? 'steam-input' : undefined}
            onMouseEnter={hoverFocus} onClick={() => panel === 'play' ? finish() : go(steps[step + 1])}>
            {panel === 'avatar' ? 'Continuar' : panel === 'accounts' ? 'Pular' : 'Jogar'} →
          </button>}
        </div>
      </section>
    </main>
  );
}
