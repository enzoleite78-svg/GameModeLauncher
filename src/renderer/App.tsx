import { HomeShowcase } from './screens/HomeShowcase';
import { showMode } from './lib/appearance';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Artwork } from '../shared/artwork';
import { defaults, organize, orderedGames, type FranchiseNotice, type Organization } from '../shared/organization';
import { Organizer } from './lib/organization';
import { emptyCollections, resolveFolders, type Collections } from '../shared/collections';
import { FolderList, Folders } from './components/Folders';
import { defaultSections, type HomeSection } from '../shared/preferences';
import type { Avatar, Game, GameState, LibraryPayload, OwnedResult, RetroRun } from '../shared/types';
import { NewsPanel } from './components/SocialPanels';
import { Header, type Mode, type Tab } from './components/Header';
import { Storage } from './screens/Storage';
import { WirelessControls } from './components/WirelessControls';
import { SystemControls } from './components/SystemControls';
import { ControllerScreen, type ControlTab } from './screens/Controllers';
import { QuickPanel, quickTab } from './components/QuickPanel';
import { SteamAttention } from './components/SteamAttention';
import { Backdrop, GameLogo, glyphText, Hints, type Hint, Toasts, type ToastMsg } from './components/ui';
import { cleanName } from './lib/format';
import { onAction, type Action } from './lib/input';
import { activate, focusByKey, move } from './lib/nav';
import { useVideoSound } from './lib/libraryVideo';
import { LibraryBackground } from './components/LibraryBackground';
import { sfx } from './lib/sound';
import { catalogReadOnly, loadCatalog, useUserData } from './lib/store';
import { GamePage } from './screens/GamePage';
import { Home } from './screens/Home';
import { Library } from './screens/Library';
import { Setup, setupBack, type Panel } from './screens/Setup';
import { SettingsScreen, settingsAction, settingsCategory } from './screens/Settings';
import { useMusic } from './lib/music';
import { useDiscordState } from './lib/discord';
import { setControllerGame } from './lib/input';
import { Retro, type RetroView } from './screens/Retro';
import { RetroSetup } from './screens/RetroSetup';
import { Statistics } from './components/Statistics';
import { ProfilePanel } from './components/ProfilePanel';
import { AchievementShelfPanel } from './components/AchievementShelfPanel';
import { setAvatarVersion } from './lib/avatar';
import { getSettings, initSettings, updateSettings, useSettings } from './lib/settings';
import { setPlaying } from './lib/appearance';
import { pulse } from './lib/haptics';
import { forceIdle, Rest } from './components/Rest';
import type { Settings } from '../shared/settings';
import { Details } from './screens/Details';
import { Discord } from './screens/Discord';
import { Maintenance } from './screens/Maintenance';
import { CloudGuard } from './components/CloudSaves';
import { ScreensGuard } from './components/Gameplay';
import { PadsGuard } from './components/EmulatorPads';
import { DriveNotices } from './screens/DriveHub';
import { EmulatorGuard } from './components/EmulatorStore';
import { driveJobs, watchingDownloads } from './lib/driveRoms';
import { ipcMessage } from './lib/retro';
import { Modal, nav } from './components/Modal';

type Route = { name: 'home' } | { name: 'library' } | { name: 'details' } | { name: 'discord' } | { name: 'game'; id: string }
  | { name: 'series'; id: string } | { name: 'folders' } | { name: 'folder'; id: string };

/** Sequência percorrida com LB/RB: abas do PC e depois o ambiente Retrô. */
// v1.2: a aba Discord some no modo seguro ou com a opção desligada.
const discordTabOn = () => !window.api.safeMode && getSettings().discordTab;
const CYCLE = ['home', 'library', 'details', 'discord', 'retro'] as const;

const api = window.api;

export function App() {
  const [lib, setLib] = useState<LibraryPayload | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  // Contas pedidas no GameModeHub, mostradas uma vez.
  const [hub, setHub] = useState<{ todo?: import('../shared/hub').HubTodo[]; once: boolean }>({ once: false });
  const [maintenancePage, setMaintenancePage] = useState(false);
  const restoreMaintenanceFocus = useRef(false);
  function closeMaintenance() {
    restoreMaintenanceFocus.current = true;
    setMaintenancePage(false);
  }
  const [motion, setMotion] = useState(true);
  const [sections, setSections] = useState<HomeSection[]>(defaultSections);
  const [avatar, setAvatar] = useState<Avatar>('steam');
  const [newsOpen,setNewsOpen]=useState(false);
  const [profileFriends,setProfileFriends]=useState(false);
  const [statsOpen,setStatsOpen]=useState(false);
  const [shelfOrigin, setShelfOrigin] = useState<'profile' | 'quick'>();
  const [returnFromShelf, setReturnFromShelf] = useState(false);
  const [returnFromStats,setReturnFromStats]=useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const settings = useSettings();
  const [mode, setModeState] = useState<Mode>('pc');
  /** Dentro do Retrô: a estante (shelf) ou "Consoles, Emuladores e Jogos" (setup). */
  const [retroNotice, setRetroNotice] = useState<{ ids: string[]; label: string }>();
  const [recentRetro, setRecentRetro] = useState<string[]>();
  const [retroView, setRetroView] = useState<'shelf' | 'setup'>('shelf');
  const openRetroSetup = () => { setPanel(null); setMode('retro'); setRetroView('setup'); };
  const [stack, setStack] = useState<Route[]>([{ name: 'home' }]);
  const [game, setGame] = useState<GameState | null>(null);
  const [launching, setLaunching] = useState<Game | null>(null);
  useEffect(() => {
    if (!launching) return;
    const timeout = setTimeout(() => setLaunching(null), 9000);
    return () => clearTimeout(timeout);
  }, [launching]);
  // v1.1: diálogo da Steam (atualização, Steam Cloud, login) que ficou aberto durante a abertura.
  const [steamAttention, setSteamAttention] = useState<string | null>(null);
  useEffect(() => window.api.onSteamAttention(title => { setLaunching(null); setSteamAttention(title || 'Steam'); }), []);
  /** Jogo da Steam que o launcher mandou abrir por último: o aviso é sobre ele. */
  const steamOpening = useRef(0);
  const steamNotice = steamAttention && <SteamAttention title={steamAttention} close={() => setSteamAttention(null)} show={() => {
    setSteamAttention(null);
    void window.api.showSteamAttention().then(ok => { if (!ok) toast('A janela da Steam já foi fechada.', 'info'); }).catch(() => {});
  }} />;
  const launchFocus = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (launching || !launchFocus.current) return;
    launchFocus.current.focus({ preventScroll: true });
    launchFocus.current = null;
  }, [launching]);

  const [storagePage,setStoragePage]=useState('');
  const restoreStorage=useRef(false);
  function closeStorage(){
    restoreStorage.current=true;
    setStoragePage('');
  }
  const [wirelessPage,setWirelessPage]=useState(false);
  const [wirelessRoute,setWirelessRoute]=useState('wireless');
  const restoreWireless=useRef(false);
  useEffect(()=>{
    const open=()=>setWirelessPage(true);
    window.addEventListener('show-wireless',open);
    return ()=>window.removeEventListener('show-wireless',open);
  },[]);
  function closeWireless(){
    restoreWireless.current=true;
    setWirelessPage(false);
  }
  const [systemPage,setSystemPage]=useState(false);
  const restoreSystem=useRef(false);
  useEffect(()=>{
    const open=()=>setSystemPage(true);
    window.addEventListener('show-system',open);
    return ()=>window.removeEventListener('show-system',open);
  },[]);
  function closeSystem(){
    restoreSystem.current=true;
    setSystemPage(false);
  }
  useEffect(()=>{
    const open=()=>{settingsCategory('segundatela');setPanel('settings');};
    window.addEventListener('show-second-screen',open);
    return ()=>window.removeEventListener('show-second-screen',open);
  },[]);
  const [controlTab,setControlTab]=useState<ControlTab>();
  const restoreControls=useRef(false);
  const [controlDemo,setControlDemo]=useState(false);
  useEffect(()=>{
    const open=()=>{setControlDemo(false);setControlTab('profiles');};
    window.addEventListener('show-controllers',open);
    return ()=>window.removeEventListener('show-controllers',open);
  },[]);
  function closeControls(){
    restoreControls.current=true;
    setControlTab(undefined);
  }
  const [quick,setQuick]=useState(false);
  // Mantém a ordem dos ouvintes de Voltar mesmo que o App atualize com a lista aberta.
  const closeShelf = useCallback(() => {
    if (shelfOrigin === 'profile') { setReturnFromShelf(true); setProfileOpen(true); }
    else setQuick(true);
    setShelfOrigin(undefined);
  }, [shelfOrigin]);
  useEffect(()=>window.api.onQuickToggle(()=>{
    if (quick) window.dispatchEvent(new Event('quick-close'));
    else setQuick(true);
  }),[quick]);
  useEffect(()=>window.api.onQuickSettings(s=>{initSettings(s);if(s.doNotDisturb)setToasts([]);}),[]);
  const [toasts, setToasts] = useState<ToastMsg[]>([]);
  // Aviso do Windows sem nenhum diálogo de Sistema aberto para mostrá-lo, como o pedido feito no menu sobre o jogo.
  const [notice, setNotice] = useState('');
  useEffect(() => window.api.onSystemNotice(text => { if (!document.querySelector('.system-confirm[open]')) setNotice(text); }), []);
  const systemNotice = notice && <Modal initial="notice-ok" close={() => setNotice('')}>
    <h2 id="folder-title">Aviso do Windows</h2><p role="status">{notice}</p>
    <footer><button {...nav('notice-ok')} className="folder-primary" onClick={() => setNotice('')}>Entendi</button></footer>
  </Modal>;

  const route = stack[stack.length - 1];
  const [organization, setOrganization] = useState(defaults);
  const [artwork, setArtwork] = useState<Record<string, Artwork>>({});
  // Família da Steam: marca os emprestados e traz os que ainda não estão neste PC.
  const [family, setFamily] = useState<{ ids: Set<number>; games: Game[] }>();
  const { all, visible: games, hidden } = useMemo(() => {
    const decorated = (lib?.games ?? []).map(g => g.source==='steam' && (artwork[g.appId] || family?.ids.has(g.appId)) ? { ...g, ...(artwork[g.appId] && { artwork: artwork[g.appId] }), ...(family?.ids.has(g.appId) && { family: true }) } : g);
    return organize(decorated, organization);
  }, [lib?.games, organization.titles, organization.hidden, artwork, family]);
  // v1.4: jogos da conta que não estão neste PC. Só a Biblioteca os mostra; o resto do launcher segue com os instalados.
  const [owned, setOwned] = useState<OwnedResult>();
  const loadOwned = useCallback((force = false) => window.api.ownedGames(force).then(setOwned, () => setOwned({ status: 'unavailable', games: [] })), []);
  const [ownedStores, setOwnedStores] = useState<Game[]>([]);
  const missing = useMemo(() => {
    const here = new Set(all.map(g => g.id));
    const mine = new Set(owned?.games.map(g => g.id));
    const list = [...(owned?.games ?? []), ...(family?.games ?? []).filter(g => !mine.has(g.id)), ...ownedStores].filter(g => !here.has(g.id)).map(g => g.source === 'steam' && artwork[g.appId] ? { ...g, artwork: artwork[g.appId] } : g);
    return organize(list, organization);
  }, [owned, ownedStores, family, all, organization.titles, organization.hidden, artwork]);
  const inLibrary = (route.name === 'library' || route.name === 'series') && mode === 'pc';
  const library = useMemo(() => [...games, ...missing.visible], [games, missing]);
  useEffect(() => { if (inLibrary) void loadOwned(); }, [inLibrary, lib?.steamId64]);
  useEffect(() => { if (inLibrary) void window.api.ownedStoreGames().then(setOwnedStores, () => {}); }, [inLibrary, lib]);
  useEffect(() => { if (inLibrary) void window.api.familyGames().then(f => setFamily({ ids: new Set(f.ids), games: f.games }), () => {}); }, [inLibrary, lib]);
  const series = route.name === 'series' ? organization.franchises.find(f => f.id === route.id) : undefined;
  const sequence = useMemo(() => series && orderedGames(series, library), [series, library]);
  const [seriesNotice, setSeriesNotice] = useState<FranchiseNotice>();
  const pending = useRef(false);
  async function saveOrganization(next: Organization) {
    if (pending.current) return false;
    pending.current = true;
    try {
      setOrganization(await api.saveOrganization(next, organization));
      return true;
    } catch {
      return false;
    } finally {
      pending.current = false;
    }
  }
  const [data, setData] = useState(emptyCollections);
  const favorites = useUserData().favorites;
  const folders = useMemo(() => resolveFolders(data, games, favorites), [data, games, favorites]);
  const folder = route.name === 'folder' ? folders.find(f => f.id === route.id) : undefined;
  const saving = useRef(false);
  async function save(next: Collections) {
    if (saving.current) throw new Error('Gravação em curso');
    saving.current = true;
    try {
      await api.saveCollections(next);
      setData(next);
    } finally {
      saving.current = false;
    }
  }
  const openFolder = (id: string) => setStack(s => [...s, { name: 'folder', id }]);
  const runningId = game?.phase === 'running' ? game.gameId ?? game.appId : 0;
  const runningGame = games.find((g) => (g.source==='steam'?g.appId:g.id) === runningId) ?? null;
  // Jogo retrô aberto pelo emulador (v0.5): mesmo efeito de "jogando" (pausa trailers/animações e a estante).
  const [retroRun, setRetroRun] = useState<RetroRun | null>(null);
  const [shelfOn, setShelfOn] = useState<RetroView>(null); // estante 3D aberta (muda as dicas)
  useEffect(() => {
    setControllerGame(retroRun?.phase === 'running' ? retroRun.gameId :
      runningId ? typeof runningId === 'number' ? 'steam:' + runningId : runningId : undefined);
    return () => setControllerGame();
  }, [runningId, retroRun]);
  useEffect(() => setPlaying(runningId !== 0 || retroRun?.phase === 'running'), [runningId, retroRun?.phase]);
  useEffect(() => window.api.onCapture(() => pulse('capture')), []);

  // refs para os tratadores registrados uma vez só
  const st = useRef({ mode, stack, launching, games });
  st.current = { mode, stack, launching, games };

  const toast = useCallback((text: string, tone: ToastMsg['tone'] = 'info') => {
    if(getSettings().doNotDisturb)return;
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);
  useEffect(() => window.api.onFranchises(n => { if (!getSettings().doNotDisturb) setSeriesNotice(n); }), []);
  useEffect(() => {
    if (!seriesNotice) return;
    const t = setTimeout(() => setSeriesNotice(undefined), 30000);
    return () => clearTimeout(t);
  }, [seriesNotice]);
  useEffect(() => window.api.onRetroSaveError(() => toast('Não foi possível criar o backup automático de saves.', 'warn')), [toast]);
  useEffect(() => window.api.onRetroRun(r => {
    setRetroRun(r.phase === 'stopped' ? null : r);
    if (r.error) toast(r.error, 'warn');
    else if (r.historyFailed) toast('Não foi possível salvar o tempo desta partida.', 'warn');
  }), [toast]);
  // Retrô: aviso discreto de jogos novos encontrados pelo scanner (inclusive com o launcher em outra tela).
  useEffect(() => window.api.onRetroReport(r => {
    if (r.added) {
      // Um jogo do Google Drive entra na biblioteca no fim da instalação: o aviso diz o nome dele.
      const mine = r.added === 1 ? driveJobs().find(j => j.system === r.system && ['checking', 'finishing'].includes(j.phase)) : undefined;
      const label = mine ? `${mine.title}: pronto para jogar` : r.added + (r.added === 1 ? ' jogo novo no ' : ' jogos novos no ') + r.name;
      if (!watchingDownloads()) toast(label, 'ok');
      if (r.addedIds?.length) setRetroNotice({ ids: r.addedIds, label });
    }
    if (r.truncated.length) toast(`${r.name}: pasta com mais de 20 mil arquivos; parte ficou de fora.`, 'warn');
  }), [toast]);
  // O aviso some sozinho depois de 30 s (os jogos novos continuam na estante normal).
  useEffect(() => {
    if (!retroNotice) return;
    const t = setTimeout(() => setRetroNotice(undefined), 30000);
    return () => clearTimeout(t);
  }, [retroNotice]);

  // ---- Dados ----
  useEffect(() => {
    let active = true;
    const showLibrary = (l: LibraryPayload) => {
      if (!active) return;
      // Evita sortear outra fila da Home e perder foco ao confirmar o cache.
      setLib((prev) => prev && JSON.stringify(prev.games) === JSON.stringify(l.games)
        ? { ...l, games: prev.games }
        : l);
      if (l.error) toast(l.error, 'warn');
    };
    const offLib = api.onLibraryUpdated(showLibrary);
    // v1.7: preferências, favoritos e coleções que vieram da conta.
    const offAccount = api.onCloudApplied(() => void loadCatalog(message => toast(message, 'warn')).then(saved => {
      if (!active) return;
      setOrganization(saved.organization); setData(saved.collections); initSettings(saved.settings);
      setAvatar(saved.avatar); setSections(saved.homeSections); setMotion(saved.homeMotion ?? true);
    }).catch(() => {}));
    void loadCatalog((message) => toast(message, 'warn')).then(async (saved) => {
      if (!active) return;
      setArtwork(saved.artwork);
      setOrganization(saved.organization);
      setData(saved.collections);
      initSettings(saved.settings);
      // Preferências antigas do localStorage vão para o catálogo uma única vez.
      const sound = localStorage.getItem('ui-sound'), autoplay = localStorage.getItem('trailer-autoplay');
      if (!saved.readOnly && (sound !== null || autoplay !== null)) {
        void updateSettings({ ...(sound !== null && { sound: sound !== 'off' }), ...(autoplay !== null && { trailerAutoplay: autoplay !== 'off' }) }, true)
          .then(() => { localStorage.removeItem('ui-sound'); localStorage.removeItem('trailer-autoplay'); }).catch(() => {});
      }
      setAvatarVersion(saved.customAvatar);
      setAvatar(saved.avatar);
      setSections(saved.homeSections);
      setMotion(saved.homeMotion ?? true);
      if (!saved.consoleStartup && !saved.readOnly) {
        setHub({ todo: saved.hubTodo, once: saved.onboardingDone });
        if (!saved.onboardingDone) setPanel('avatar');
        else if (saved.hubTodo?.some(t => t !== 'retro')) setPanel('accounts');
        else if (saved.hubTodo?.length) { void api.hubDone().catch(() => {}); openRetroSetup(); }
        else if (saved.hubTodo) void api.hubDone().catch(() => {});
      }
      if (saved.library) showLibrary({ ...saved.library, runningAppId: 0, steamFound: true });
      showLibrary(await api.refreshLibrary());
    }).catch(() => {
      if (!active) return;
      setLib((prev) => prev ?? { games: [], profile: null, runningAppId: 0, steamFound: false });
      toast('Não foi possível carregar a biblioteca.', 'warn');
    });
    const offState = api.onGameState((s) => {
      const g = st.current.games.find((x) => (x.source==='steam'?x.appId:x.id) === (s.gameId??s.appId));
      const name = g ? cleanName(g.name) : 'Jogo';
      setGame(s);
      if (s.phase === 'launching' && !s.gameId) steamOpening.current = s.appId;
      if (s.phase === 'stopped') {
        if (s.historyFailed) toast('Não foi possível salvar a sessão.', 'warn');
        else if (s.hoursUpdated) toast(`${name} fechou. Tempo jogado atualizado.`, 'ok');
        else if (s.hoursUpdated === undefined) toast(s.gameId?'O jogo não apareceu em execução.':'A Steam não confirmou a abertura do jogo.', 'warn');
      }
      if (s.phase === 'running') {
        setLaunching(null);
        // O jogo que estava abrindo abriu: a decisão que a Steam pedia já foi resolvida. O anterior, que volta a ser acompanhado, não conta.
        if (!s.gameId && s.appId === steamOpening.current) setSteamAttention(null);
      }
      if (s.phase === 'stopped' && st.current.launching && (st.current.launching.source==='steam'?st.current.launching.appId:st.current.launching.id)===(s.gameId??s.appId)) setLaunching(null);
    });
    return () => {
      active = false;
      offLib(); offAccount();
      offState();
    };
  }, [toast]);

  // ---- Navegação entre telas ----
  const setMode = useCallback((m: Mode) => {
    if (m === st.current.mode) return;
    // Vale já: outra troca antes da próxima renderização compara com o modo pedido, não com o que está na tela.
    st.current = { ...st.current, mode: m };
    sfx.mode();
    setModeState(m);
    showMode(m);
    if (m === 'pc') setStack([{ name: 'home' }]);
    else setRetroView('shelf');
  }, []);

  const setTab = useCallback(
    (t: Tab) => {
      const was = st.current.mode;
      setMode('pc');
      const cur = st.current.stack[st.current.stack.length - 1];
      if (was === 'pc' && cur.name === t) return;
      sfx.tab();
      setStack([{ name: t }]);
    },
    [setMode],
  );

  // Continuar não toca na pilha. Só os dois destinos explícitos trocam de tela.
  useEffect(() => window.api.onPauseRoute(destination => {
    setShelfOrigin(destination === 'shelf' ? 'quick' : undefined);
    setProfileOpen(false);
    setStatsOpen(false);
    setNewsOpen(false);
    setLaunching(null);
    setTab(destination === 'discord' ? 'discord' : 'home');
    setControlTab(undefined);
    setSystemPage(false);
    setWirelessPage(false);
    setStoragePage('');
    setPanel(destination === 'settings' ? 'settings' : null);
  }), [setTab]);

  const exitDetails = useCallback(() => { sfx.back(); setStack([{ name: 'home' }]); }, []);

  const openGame = useCallback((g: Game) => setStack((s) => [...s, { name: 'game', id: g.id }]), []);

  const play = useCallback(
    (g: Game) => {
      if (!g.installed && g.source !== 'steam') {
        const shop = g.source === 'epic' ? 'Epic Games' : 'GOG Galaxy';
        sfx.accept();
        void api.installStoreGame(g.id).then(() => toast(`Continue a instalação na janela da ${shop}.`, 'info'),
          () => toast(`Não foi possível abrir a ${shop}.`, 'warn'));
        return;
      }
      if (!g.installed) {
        if (g.download !== undefined) { void api.openInSteam(g.appId); return; }
        sfx.accept();
        void api.installGame(g.appId).then(() => toast('Confirme a instalação na janela da Steam.', 'info'),
          () => toast('Não foi possível pedir a instalação à Steam.', 'warn'));
        return;
      }
      if (runningId === (g.source==='steam'?g.appId:g.id)) {
        // O jogo já está rodando: o botão volta para ele.
        void api.launch(g.source==='steam'?g.appId:g.id).catch(() => toast('Não encontrei a janela do jogo.', 'warn'));
        return;
      }
      if (st.current.launching) return;
      launchFocus.current = document.activeElement as HTMLElement;
      sfx.launch();
      setLaunching(g);
      void api.launch(g.source==='steam'?g.appId:g.id).catch(err => {
        setLaunching(null);
        // A nuvem já abriu a pergunta na tela.
        if (ipcMessage(err, '').startsWith('Escolha qual save')) return;
        toast('Não foi possível iniciar. Confira a instalação e tente novamente.', 'warn');
      });
    },
    [runningId, toast],
  );

  const goBack = useCallback(() => {
    const { stack, launching, mode } = st.current;
    if (launching) {
      setLaunching(null);
      sfx.back();
      return;
    }
    if (mode === 'retro') return;
    if (stack.length > 1) {
      sfx.back();
      setStack(stack.slice(0, -1));
    } else if (stack[0].name !== 'home') {
      sfx.back();
      setStack([{ name: 'home' }]);
    }
  }, []);

  const cycle = useCallback(
    (delta: number) => {
      const { mode, stack } = st.current;
      const cur = mode === 'retro' ? 'retro' : stack.some(r => r.name === 'library' || r.name === 'folder') ? 'library'
        : stack[0].name === 'details' ? 'details' : stack[0].name === 'discord' ? 'discord' : 'home';
      // A aba Discord só entra no ciclo quando está habilitada (v1.2).
      const cycleTabs = CYCLE.filter(t => t !== 'discord' || discordTabOn());
      const i = cycleTabs.indexOf(cur as (typeof CYCLE)[number]);
      const next = cycleTabs[Math.min(cycleTabs.length - 1, Math.max(0, i + delta))];
      if (next === cur && stack.length === 1) return;
      if (next === 'retro') setMode('retro');
      // Sair do Retrô abre sempre o Início, nunca a aba vizinha da barra (Discord).
      else setTab(mode === 'retro' ? 'home' : next);
    },
    [setMode, setTab],
  );

  // ---- Entrada (controle/teclado) ----
  useEffect(
    () =>
      onAction((a: Action) => {
        if (st.current.launching) {
          if (a === 'back') goBack();
          return true;
        }
        if (panel) {
          if (a === 'back') {
            if (maintenancePage) { closeMaintenance(); return true; }
            if(storagePage){closeStorage();return true;}
            if(wirelessPage){closeWireless();return true;}
            if(systemPage){closeSystem();return true;}
            if(controlTab){closeControls();return true;}
            if (panel === 'settings' && settingsAction(a)) return true;
            sfx.back();
            if (panel === 'settings') setPanel(null); else setupBack();
            return true;
          }
          if (panel === 'settings' && !maintenancePage && !storagePage && !wirelessPage && !systemPage && !controlTab && settingsAction(a)) return true;
          if (a !== 'accept' && !['up', 'down', 'left', 'right'].includes(a)) return true;
        }
        switch (a) {
          case 'up':
          case 'down':
          case 'left':
          case 'right':
            if (move(a)) sfx.move();
            else bump();
            return true;
          case 'accept':
            if (activate()) sfx.accept();
            return true;
          case 'start':
            // Dá acesso ao aviso mesmo quando o direcional está reservado ao Museu.
            return focusByKey('retro-notice', false) || focusByKey('series-notice', false);
          case 'back':
            goBack();
            return true;
          case 'lb':
            cycle(-1);
            return true;
          case 'rb':
            cycle(1);
            return true;
          case 'select':
            setMode(st.current.mode === 'pc' ? 'retro' : 'pc');
            return true;
        }
        // Só um painel aberto passa à frente dos atalhos da tela que está embaixo.
      }, !panel),
    [goBack, cycle, setMode, panel, controlTab, systemPage, wirelessPage, storagePage, maintenancePage],
  );

  // ---- Gancho de verificação (capturas automáticas) ----
  useEffect(() => {
    window.__debug = {
      settings: (patch: Partial<Settings>) => updateSettings(patch),
      playing: (on: boolean) => setPlaying(on),
      go(step: string) {
        // A leitura do catálogo pode terminar depois do primeiro quadro. Nas capturas,
        // aguarda o botão habilitado em vez de depender de um atraso fixo de 50 ms.
        function focusPreview(key: string, retries = 60) {
          requestAnimationFrame(() => {
            if (!focusByKey(key, false)) {
              if (retries > 0) focusPreview(key, retries - 1);
            } else if (key === 'gc-mouseOnPause') {
              document.querySelector('.game-controls')?.scrollIntoView({ block: 'center', behavior: 'instant' });
            }
          });
        }
        if (step.startsWith('move-')) {
          step.slice(5).split('-').forEach((d) => move(d as 'up'));
          return;
        }
        if (step === 'performance-reset') {
          // Volta à Home e desmonta a rota anterior entre as amostras de retenção.
          (window as unknown as { __museumOff?: boolean }).__museumOff = false;
          setPanel(null); setTab('home'); setRetroView('shelf'); setStoragePage(''); setMaintenancePage(false);
          setSystemPage(false); setWirelessPage(false); setControlTab(undefined); setQuick(false);
          setProfileOpen(false); setNewsOpen(false); setStatsOpen(false);
          return;
        }
        window.dispatchEvent(new CustomEvent('preview-keys',{detail:['keyboard','keyboard-symbols','keyboard-neon'].includes(step)?step:''}));
        if(step==='keyboard-symbols')setTimeout(()=>document.querySelector<HTMLElement>('[data-nav-key=symbols]')?.click(),100);
        const recent = [...st.current.games].sort((a, b) => b.lastPlayed - a.lastPlayed)[0];
        setStoragePage(step.startsWith('storage-')?step:'');
        setMaintenancePage(step.startsWith('maintenance-'));
        if (step.startsWith('maintenance-')) { setQuick(false); setPanel('settings'); }
        if(step.startsWith('storage-')){setQuick(false);setPanel('settings');}
        if(step.startsWith('wireless-')){setQuick(false);setPanel('settings');setWirelessPage(true);setWirelessRoute(step);}
        if(step.startsWith('system-')){
          setQuick(false);setPanel('settings');setSystemPage(true);
        }
        if(/^controllers(?:-tester|-remap)?$/.test(step)){
          setPanel('settings');setControlDemo(true);setControlTab(step==='controllers-tester'?'tester':step==='controllers-remap'?'remap':step==='controllers-emulators'?'emulators':'profiles');
        }
        if(step==='quick-panel'||step==='quick-system'||step==='quick-wireless'||step.startsWith('quick-tab-')){
          const next=step==='quick-system'?'sistema':step==='quick-wireless'?'rede':step.startsWith('quick-tab-')?step.slice(10):'inicio';
          quickTab(next as Parameters<typeof quickTab>[0]);
          setQuick(false);setTimeout(()=>setQuick(true),50);
        }
        if(step==='quick-panel-settings'){
          setQuick(false);
          // Aguarda o fechamento do dialog antes de abrir as Configurações.
          setTimeout(()=>{
            settingsCategory('rapido');
            setPanel('settings');
            setTimeout(()=>focusByKey('set-quickInterval',false),300);
          },150);
        }
        if (step === 'avatar' || step === 'accounts' || step === 'play' || step === 'settings') setPanel(step);
        if (step === 'steam-popup-help') { settingsCategory('social'); setPanel('settings'); }
        if (step === 'console-mode') { settingsCategory('sistema'); setPanel('settings'); setTimeout(() => document.querySelector<HTMLElement>('[data-nav-key="set-console-mode"]')?.click(), 250); }
        if (step === 'steam-popup-help') setTimeout(() => document.querySelector<HTMLElement>('[data-nav-key="set-steam-popup-help"]')?.click(), 250);
        if (['home', 'home-move', 'library', 'details', 'game', 'retro', 'retro-grid', 'safe-retro'].includes(step)) setPanel(null);
        if (step === 'home') setTab('home');
        if (step === 'game-controls' || step === 'retro-controls') focusPreview('gc-mouseOnPause');
        if (step === 'retro-first') document.querySelector<HTMLElement>('.rgrid button')?.click();
        if (['home-wheel', 'wheel-installed', 'wheel-never', 'wheel-draw', 'wheel-open', 'wheel-close'].includes(step)) {
          const button = document.querySelector<HTMLElement>(`[data-nav-key="${step}"]`);
          button?.focus();
          button?.click();
        }
        if (step === 'home-idle') move('right');
        if (step === 'home-move') {
          move('right');
          move('right');
        }
        if(step.startsWith('settings-')){settingsCategory(step.slice(9) as Parameters<typeof settingsCategory>[0]);setPanel('settings');}
        if(step==='stores-settings'){
          settingsCategory('contas');
          setPanel('settings');
          setTimeout(()=>focusByKey('set-epicLibrary',false),250);
        }
        if(step==='stores-library'||step==='stores-game'){
          setPanel(null);setTab('library');
          if(step==='stores-game')setStack([{name:'library'},{name:'game',id:'epic:Orbit'}]);
          else {
            setStack([{name:'library'}]);
            setTimeout(()=>document.querySelector<HTMLElement>('[data-nav-key=filter-store]')?.click(),250);
          }
        }
        if (step === 'library') setTab('library');
        if (step === 'details') setTab('details');
        if (step === 'folders') {
          setPanel(null);
          setMode('pc');
          setStack([{ name: 'library' }, { name: 'folders' }]);
        }
        if (step === 'folder-installed') setStack([{ name: 'library' }, { name: 'folders' }, { name: 'folder', id: 'smart:installed' }]);
        if (['backlog-close', 'history-next', 'notes-pad-checkpoint', 'game-notes', 'game-history', 'game-guides', 'guide-add', 'guide-pad-url', 'game-art', 'art-hero', 'art-logo', 'art-capsule', 'folder-new', 'game-folders', 'name-pad', 'game-organize', 'series-menu', 'series-new', 'pick-games', 'filters', 'filter-hidden', 'layout', 'layout-list', 'game-series'].includes(step))
          document.querySelector<HTMLElement>(`[data-nav-key="${step === 'layout-list' ? 'layout' : step}"]`)?.click();
        if (step === 'backlog') document.querySelector<HTMLElement>('[data-nav-key="game-notes"]')?.focus();
        if (step === 'library-end') {
          const root = document.querySelector('.library');
          if (root) root.scrollTop = root.scrollHeight;
        }
        if (step === 'library-refresh' && recent?.id.startsWith('capture:')) {
          setLib(prev => prev && { ...prev, games: prev.games.map(g =>
            g.id === recent.id ? { ...g, playtimeMin: g.playtimeMin + 1 } : g) });
        }
        if(step.startsWith('updates-'))settingsCategory('sistema');if(step==='backup-main'||step==='backup-review'||step.startsWith('updates-')){setQuick(false);setPanel('settings');}
        if(step==='mods-quick'){setPanel(null);setTab('home');setQuick(true);}
        if(step==='mods-game'){setPanel(null);setQuick(false);}
        if ((step === 'game'||step==='mods-game') && recent) {
          setTab('home');
          setTimeout(() => openGame(recent), 50);
        }
        if (step.endsWith('-preview') && step.startsWith('art-')) {
          document.querySelector<HTMLElement>('[data-nav-key="option-1"]')?.focus();
        }
        if (step === 'art-apply' || step === 'art-restore') {
          const key = step === 'art-apply' ? 'option-1' : 'art-reset';
          if (st.current.games[0]?.id.startsWith('capture:'))
            document.querySelector<HTMLElement>(`[data-nav-key="${key}"]`)?.click();
        }
        if (step==='profile'||step==='social-friends') {
          setNewsOpen(false);setProfileFriends(step==='social-friends');setProfileOpen(true);
        }
        if(step==='statistics'||step.startsWith('recap-')){setProfileOpen(false);setStatsOpen(true);}
        if (step === 'achievement-shelf') document.querySelector<HTMLElement>('[data-nav-key="profile-shelf"]')?.click();
        if (step === 'shelf-list') document.querySelector<HTMLElement>('.award-card')?.click();
        if(step==='social-news'){setProfileOpen(false);setNewsOpen(true);}
        if (step === 'idle-dim' || step === 'idle-rest') forceIdle(step === 'idle-dim' ? 'dim' : 'rest');
        if (step === 'gallery') document.querySelector<HTMLElement>('[data-nav-key="capture-0"]')?.focus();
        if (['capture-0', 'viewer-next', 'viewer-delete'].includes(step)) document.querySelector<HTMLElement>(`[data-nav-key="${step}"]`)?.click();
        if (step === 'achievements') document.querySelector<HTMLElement>('[data-nav-key="achievement-0"]')?.focus();
        if (step === 'retro' || step === 'safe-retro') { setMode('retro'); setRetroView('shelf'); }
        if (step === 'museum' || step === 'retro-grid') (window as unknown as { __museumOn?: boolean }).__museumOn = true;
        if (step === 'museum') { setPanel(null); setMode('retro'); setRetroView('shelf'); setTimeout(() => window.dispatchEvent(new Event('open-museum')), 60); }
        if (['rp-view', 'rp-museum', 'sheet-art', 'found-kind-media', 'found-close'].includes(step)) document.querySelector<HTMLElement>(`[data-nav-key="${step}"]`)?.click();
        if (step === 'retro-grid') { (window as unknown as { __museumOff?: boolean }).__museumOff = true; setMode('pc'); setTimeout(() => setMode('retro'), 50); }
        // Retrô (v0.5): tela de consoles com um console focado e a visão de emuladores.
        if (step.startsWith('retro-setup') || step === 'retro-emus') { setPanel(null); setMode('retro'); setRetroView('setup'); }
        if (step.startsWith('retro-setup-')) focusPreview('rs-sys-' + step.slice(12));
        // A captura usa o mesmo controle focalizável da configuração do console.
        if (step === 'rs-console-sound') focusByKey('set-consoleSound', true);
        // Estante: teclas como o usuário apertaria (o Retro.tsx repassa para o Museu).
        // Passos de captura usam os mesmos botões e eventos do fluxo normal.
        if (['sheet-details', 'rg-tab-0', 'rg-tab-1', 'rg-media-manual', 'rg-media-captures', 'retro-manual-open', 'art-view-front', 'capture-0', 'retro-notice', 'rg-tab-2', 'rg-tab-3', 'rg-tab-4', 'rg-edit-title', 'rg-edit-args', 'rg-keyboard', 'rg-save'].includes(step))
          document.querySelector<HTMLElement>(`[data-nav-key="${step}"]`)?.click();
        const shelfKeys: Record<string, string> = { 'shelf-right': 'ArrowRight', 'shelf-down': 'ArrowDown', 'shelf-a': 'Enter', 'shelf-a2': 'Enter', 'shelf-x': 'x', 'shelf-y': 'f', 'shelf-b': 'Escape' };
        if (shelfKeys[step]) window.dispatchEvent(new KeyboardEvent('keydown', { key: shelfKeys[step] }));
        // Etapa 5: as capturas usam a aba e a configuração que o usuário pode abrir pelo controle.
        if (step === 'ra-edit') document.querySelector<HTMLElement>('[data-nav-key="ra-edit"]')?.click();
        if (step === 'ra-settings') document.querySelector<HTMLElement>('[data-nav-key="ra-edit"]')?.focus();
        // Etapa 4: scroll e diálogos usam os controles da tela, com dados do perfil de captura.
        if (step === 'rs-folders') document.querySelector<HTMLElement>('[data-nav-key="rs-folder-saves-choose"]')?.focus();
        if (['rs-bios', 'rs-shader', 'rg-shader', 'save-create'].includes(step))
          document.querySelector<HTMLElement>(`[data-nav-key="${step}"]`)?.click();
        if (step === 'save-review-first') document.querySelector<HTMLElement>('[data-nav-key^="save-restore-"]')?.click();
        if (step === 'save-delete-first') document.querySelector<HTMLElement>('[data-nav-key^="save-delete-"]')?.click();
        // Etapa 3: abre as opções e usa os mesmos botões da navegação normal.
        if (step === 'retro-sources') {
          setPanel(null); setMode('retro'); setRetroView('setup');
          setTimeout(() => document.querySelector<HTMLElement>('[data-nav-key="rs-tab-sources"]')?.click(), 80);
        }
        if (step === 'ss-pending') document.querySelector<HTMLElement>('[data-nav-key="ss-system"]')?.scrollIntoView({ block: 'center' });
        if (['ss-edit', 'rg-screen', 'ss-auto', 'ss-manual', 'ss-batch', 'ss-cancel'].includes(step))
          document.querySelector<HTMLElement>(`[data-nav-key="${step}"]`)?.click();
        if (step === 'rv-join') document.querySelector<HTMLElement>('[data-nav-key^="rv-join-"]')?.click();
        // Ports: abre a revisão do primeiro candidato (depois de retro-setup-ports)
        if (step === 'port-review') document.querySelector<HTMLElement>('[data-nav-key="rs-port-review-0"]')?.click();
        if (step === 'retro-emus') setTimeout(() => document.querySelector<HTMLElement>('[data-nav-key="rs-tab-emus"]')?.click(), 50);
        if (step === 'rs-cheevos') { setPanel(null); setMode('retro'); setRetroView('setup');
          setTimeout(() => document.querySelector<HTMLElement>('[data-nav-key="rs-tab-emus"]')?.click(), 50);
          setTimeout(() => document.querySelector<HTMLElement>('[data-nav-key="rs-cheevos-emu-retroarc"]')?.click(), 400); }
      },
    };
  }, [setTab, setMode, openGame]);

  const discordCall = useDiscordState().call;
  // Sem jogo aberto ou abrindo e sem chamada. Na Biblioteca, o som do vídeo de fundo passa à frente da música.
  const quiet = !launching && !runningId && !retroRun && !discordCall, videoSound = useVideoSound();
  useMusic(!!lib && mode === 'pc' && quiet && !videoSound);

  if (!lib) return <div className="boot" />;

  const warning = catalogReadOnly && <div className="catalog-warning" role="status">Catálogo somente leitura</div>;
  const safeBanner = api.safeMode && <div className="safe-banner" role="status">Modo seguro</div>;
  if (panel) return (
    <div className="app mode-pc">
      {warning}{safeBanner}
      {maintenancePage ? <Maintenance back={closeMaintenance} changeMotion={setMotion}/> : storagePage ? <Storage key={storagePage} back={closeStorage} toast={toast}/> : wirelessPage ? <main className="screen scroll system-page" data-nav-layer>
        <header><h1>Wi-Fi e Bluetooth</h1><button className="system-row" data-nav data-nav-key="wireless-back" onClick={closeWireless}
          ref={button=>{if(button&&!document.activeElement?.closest('.system-page'))button.focus({preventScroll:true});}}>Voltar</button></header>
        <WirelessControls key={wirelessRoute}/>
      </main> : systemPage ? <main className="screen scroll system-page" data-nav-layer>
        <header><h1>Sistema</h1><button className="system-row" data-nav data-nav-key="system-back" onClick={closeSystem}
          ref={button=>{if(button&&!document.activeElement?.closest('.system-page'))button.focus({preventScroll:true});}}>Voltar</button></header>
        <SystemControls groups={['console','display','power','audio']}/>
      </main> : controlTab ? <ControllerScreen tab={controlTab} changeTab={setControlTab} back={closeControls} demo={controlDemo}/> : panel !== 'settings' ? <Setup key={panel} panel={panel} go={setPanel} avatar={avatar} choose={setAvatar} library={lib} toast={toast} todo={hub.todo} once={hub.once} retroSetup={openRetroSetup}/>
        : <SettingsScreen motion={motion} changeMotion={setMotion} sections={sections} changeSections={setSections} avatar={avatar} choose={setAvatar}
        library={lib} update={setLib} toast={toast} close={()=>setPanel(null)}
        openStorage={()=>setStoragePage('storage-main')}
        openMaintenance={() => setMaintenancePage(true)}
        restore={() => {
          // Cada tela interna marca a própria volta. A marca vale uma vez.
          let key: string | undefined;
          for (const [mark, id] of [[restoreControls,'set-controllers'],[restoreSystem,'set-system'],[restoreStorage,'set-storage'],
            [restoreWireless,'set-wireless'],[restoreMaintenanceFocus,'set-maintenance']] as const) if (mark.current) { mark.current=false; key=id; }
          return key;
        }}
        retroSetup={openRetroSetup} />}
      <Hints items={panel === 'avatar' ? [['accept', 'Selecionar']] : [['accept', 'Selecionar'], ['back', 'Voltar']]} />
      {quick&&<QuickPanel close={()=>setQuick(false)}/>}
      {systemNotice}
      <Toasts items={toasts}/>
      <CloudGuard toast={toast}/>
      <ScreensGuard toast={toast}/>
      <EmulatorGuard toast={toast}/>
      <PadsGuard toast={toast}/>
      <DriveNotices toast={toast}/>
      <Rest games={all} />
      {steamNotice}
    </div>
  );

  const current = route.name === 'game' ? all.find((g) => g.id === route.id) ?? missing.all.find(g => g.id === route.id) : null;
  const tab: Tab | null = mode !== 'pc' || route.name === 'game' ? null : route.name === 'home' ? 'home' : route.name === 'details' ? 'details' : route.name === 'discord' ? 'discord' : 'library';

  let screen;
  let hints: [Hint, string][];
  if (mode === 'retro' && retroView === 'setup') {
    screen = <RetroSetup key="retro-setup" toast={toast} exit={() => setRetroView('shelf')} />;
    hints = [['accept', 'Selecionar'], ['back', 'Voltar']];
  } else if (mode === 'retro') {
    screen = <Retro key="retro" recent={recentRetro} clearRecent={() => setRecentRetro(undefined)} onToast={toast} onSetup={() => setRetroView('setup')} run={retroRun} onShelf={setShelfOn} />;
    // Na estante: A pega/abre, X ficha, Y luz (ver screens/Retro.tsx).
    hints = shelfOn === 'picker' ? [['accept', 'Abrir'], ['stick', 'Girar a caixa'], ['x', 'Detalhes'], ['y', 'Favorito'], ['lb', 'Consoles'], ['select', 'Modo PC']]
      : shelfOn ? [['accept', 'Pegar'], ['x', 'Ficha'], ['y', 'Luz / Abrir caixa'], ['back', 'Voltar'], ['select', 'Modo PC']]
      : [['accept', 'Selecionar'], ['lb', 'Abas'], ['select', 'Modo PC']];
  } else if (route.name === 'discord') {
    screen = <Discord covered={!!shelfOrigin || profileOpen || statsOpen || newsOpen || !!launching || quick || !!steamAttention} exit={exitDetails} />;
    hints = [['accept', 'Selecionar'], ['back', 'Sair']];
  } else if (route.name === 'details') {
    screen = <Details covered={!!shelfOrigin || profileOpen || statsOpen || newsOpen || !!launching || quick || !!steamAttention} onSettings={() => { settingsCategory('backup'); setPanel('settings'); }} exit={exitDetails} />;
    hints = settings.detailsURL ? [['lb', 'Página anterior'], ['rb', 'Avançar'], ['back', 'Sair']] : [['accept', 'Selecionar'], ['lb', 'Abas']];
  } else if (route.name === 'folders') {
    screen = <FolderList open={openFolder} back={goBack} />;
    hints = [['accept', 'Selecionar'], ['back', 'Voltar']];
  } else if (route.name === 'library' || folder || series) {
    screen = <Library key={series?.id ?? folder?.id ?? 'library'} games={sequence ?? folder?.games ?? games} folder={folder}
      series={series} openSeries={id => setStack(s => [...s, { name: 'series', id }])}
      owned={folder || series ? undefined : { status: owned?.status, games: missing.visible, reload: () => loadOwned(true) }}
      onSettings={() => { settingsCategory('contas'); setPanel('settings'); }}
      back={goBack} showFolders={() => setStack(s => [...s, { name: 'folders' }])}
      runningId={runningId} onOpen={openGame} onAdded={async id => {
        // A leitura em curso pode ter começado antes do jogo novo.
        for (let i = 0; i < 3; i++) {
          const next = await api.refreshLibrary().catch(() => null);
          if (!next?.games.some(g => g.id === id)) continue;
          setLib(next);
          setStack(s => s[s.length - 1].name === 'library' ? [...s, { name: 'game', id }] : s);
          return;
        }
      }} toast={toast} />;
    hints = [
      ['accept', 'Abrir'],
      ['y', 'Buscar'],
      ['back', 'Voltar'],
      ['lb', 'Abas'],
    ];
  } else if (current) {
    screen = (
      <GamePage
        key={current.id + '/' + (lib.steamId64 ?? '')}
        game={current}
        onArtwork={art => setArtwork(prev => ({ ...prev, [current.appId]: art }))}
        runningId={runningId}
        onPlay={play}
        onSettings={() => { settingsCategory('contas'); setPanel('settings'); }}
        onSteam={(g) => void api.openInSteam(g.appId)}
        onToast={toast}
        onRemoved={() => setStack(s => s.length > 1 ? s.slice(0, -1) : [{ name: 'library' }])}
      />
    );
    hints = [
      ['accept', 'Selecionar'],
      ['back', 'Voltar'],
    ];
  } else if (settings.pcLayout === 'vitrine') {
    screen = <HomeShowcase key="home" games={games} folders={folders.filter(f => data.pinned.includes(f.id))} runningId={runningId}
      busy={!!launching || quick || !!steamAttention} onOpen={openGame} onPlay={play} />;
    hints = [['accept', 'Abrir'], ...(settings.pcBox3d ? [['stick', 'Girar a caixa'] as [Hint, string]] : []), ['x', 'Jogar'], ['y', 'Favorito'], ['lb', 'Filtros'], ['select', 'PC / Retrô']];
  } else {
    screen = (
      <Home motion={motion} launching={!!launching}
        pinned={folders.filter(f => data.pinned.includes(f.id))} openFolder={openFolder}
        sections={sections}
        key="home"
        games={games}
        runningId={runningId}
        onOpen={openGame}
        onPlay={play}
        onLibrary={() => setTab('library')}
      />
    );
    hints = [
      ['accept', 'Abrir'],
      ['lb', 'Abas'],
      ['select', 'PC / Retrô'],
    ];
  }

  return (
    <div className={`app mode-${mode}`}>
      {warning}{safeBanner}
      {!lib.steamFound && <div className="banner-warn">Steam não encontrada neste computador.</div>}
      <Header
        avatar={avatar}
        onSettings={() => setPanel('settings')}
        onProfile={() => {setReturnFromStats(false);setProfileFriends(false);setProfileOpen(true);}}
        onNews={() => setNewsOpen(true)}
        profile={lib.profile}
        mode={mode}
        tab={tab}
        running={runningGame}
        onMode={setMode}
        onTab={setTab}
        retroView={retroView === 'setup' ? 'setup' : shelfOn === 'museum' ? 'museum' : 'picker'}
        onRetroView={view => {
          setRetroView(view === 'setup' ? 'setup' : 'shelf');
          // A tela do Retrô monta antes de receber o destino.
          if (view !== 'setup') setTimeout(() => window.dispatchEvent(new Event(view === 'museum' ? 'open-museum' : 'open-picker')), 50);
        }}
        onStatistics={() => setStatsOpen(true)}
        onMenu={() => setQuick(true)}
      />
      <main className="stage">
        {tab === 'library' && <LibraryBackground allowed={quiet} toast={toast} />}
        <Organizer.Provider value={{ data: organization, visible: games, library, hidden, save: saveOrganization }}>
          <Folders.Provider value={{ data, folders, save }}>{screen}</Folders.Provider>
        </Organizer.Provider>
      </main>
      <Hints items={hints} />
      {quick&&<QuickPanel close={()=>setQuick(false)}/>}
      {systemNotice}
      <Toasts items={toasts}>
        {retroNotice && !recentRetro && <aside className="retro-notice" aria-label="Novos jogos retrô">
          <span>{retroNotice.label}</span>
          <button data-nav data-nav-key="retro-notice" onClick={() => {
            setRecentRetro(retroNotice.ids);
            setRetroNotice(undefined);
            setRetroView('shelf');
            setMode('retro');
          }}>Ver recém-adicionados <small>· {glyphText('start')}</small></button>
        </aside>}
        {seriesNotice && mode === 'pc' && <aside className="retro-notice series-notice" aria-label="Franquias organizadas">
          <span>{seriesNotice.text}</span>
          <div><button data-nav data-nav-key="series-notice" onClick={() => {
            const [only, ...rest] = seriesNotice.franchises;
            setSeriesNotice(undefined);
            setStack([{ name: 'home' }, { name: 'library' }, ...(rest.length ? [] : [{ name: 'series' as const, id: only }])]);
            if (rest.length) setTimeout(() => window.dispatchEvent(new Event('open-franchises')), 50);
          }}>Ver <small>· {glyphText('start')}</small></button>
          <button data-nav data-nav-key="series-undo" onClick={() => {
            const { id } = seriesNotice;
            setSeriesNotice(undefined);
            void api.undoFranchises(id).then(text => toast(text, 'ok'), err => toast(ipcMessage(err, 'Não foi possível desfazer.'), 'warn'));
          }}>Desfazer</button></div>
        </aside>}
      </Toasts>
      <CloudGuard toast={toast}/>
      <ScreensGuard toast={toast}/>
      <EmulatorGuard toast={toast}/>
      <PadsGuard toast={toast}/>
      <DriveNotices toast={toast}/>
      <Rest games={all} />
      {statsOpen&&<Statistics key={lib.steamId64??''} close={()=>{setReturnFromStats(true);setStatsOpen(false);setProfileOpen(true);}}/>}
      {shelfOrigin && <AchievementShelfPanel key={lib.steamId64 ?? ''} close={closeShelf} />}
      {newsOpen&&<NewsPanel key={lib.steamId64??''} games={games}
        close={()=>{setNewsOpen(false);requestAnimationFrame(()=>focusByKey('tab-news',false));}}/>}
      {profileOpen && <ProfilePanel key={lib.steamId64??''} player={lib.steamId64} initialFriends={profileFriends} returnFromStats={returnFromStats}
        returnFromShelf={returnFromShelf}
        onShelf={() => { setProfileOpen(false); setShelfOrigin('profile'); }}
        onStatistics={()=>{setReturnFromShelf(false);setProfileOpen(false);setStatsOpen(true);}}
        onSettings={()=>{setProfileOpen(false);settingsCategory('contas');setPanel('settings');}}
        onPeople={()=>{setProfileOpen(false);settingsCategory('perfil');setPanel('settings');}}
        avatar={avatar} profile={lib.profile} games={all} choose={setAvatar} toast={toast}
        open={g => { setMode('pc'); setStack([{ name: 'home' }, { name: 'game', id: g.id }]); }}
        close={() => { setReturnFromShelf(false); setProfileOpen(false); requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-nav-key="profile"]')?.focus()); }} />}
      {steamNotice}
      {launching && (
        <div className="launch-overlay" data-nav-layer>
          <Backdrop game={launching} blur />
          <div className="launch-card">
            <GameLogo game={launching} className="launch-logo" />
            <div className="spinner" />
            <p>{launching.source === 'steam' || launching.source === 'local' ? 'Iniciando…' : 'Iniciando pela loja…'}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function bump() {
  const el = document.activeElement as HTMLElement | null;
  if (!el?.hasAttribute('data-nav')) return;
  el.classList.remove('bump');
  void el.offsetWidth;
  el.classList.add('bump');
  setTimeout(() => el.classList.remove('bump'), 260);
}
