import type { ConsoleAskCommand, ConsoleAskState, ConsoleModeChange, ConsoleModeState } from './consoleMode';
import type { ExtrasState, PadTarget, PlayOptions, ScreenAsk, ScreenItem, ScreenKind, ScreenReply, SecondScreenState } from './gameplay';
import type { ArtKind, MetaField, RetroData } from './retro';
import type { Backlog, Journal } from './backlog';
import type { Artwork, ArtType, ArtOptions } from './artwork';
import type { Organization } from './organization';
import type { Collections } from './collections';
import type { HomeSection } from './preferences';
import type { Settings, SoundPack } from './settings';

export type GameSource = import('./stores').Store;

export interface Game {
  /** ID estável: `<fonte>:<id na fonte>` */
  id: string;
  source: GameSource;
  /** A Steam legada é normalizada ao entrar na biblioteca. */
  store?: GameSource;
  appId: number;
  name: string;
  installed: boolean;
  sizeBytes: number;
  /** minutos */
  playtimeMin: number;
  /** unix timestamp (segundos), 0 = nunca */
  lastPlayed: number;
  artwork?: Artwork;
  originalName?: string;
  installDir?: string;
  /** Instalação da Steam em andamento, em porcentagem. */
  download?: number;
  /** Emprestado pela família da Steam. */
  family?: boolean;
  /** Capa própria de um jogo que não é da Steam (`gameimg://store/...`). */
  cover?: string;
  /** Jogo da Steam com o mesmo nome, só para usar as artes dele. */
  artAppId?: number;
  /** Fundo achado pelo robô ou escolhido pela pessoa (`gameimg://fundo/...`). */
  backdrop?: string;
}

/** Jogos da conta Steam, instalados ou não. */
export interface OwnedResult { status: 'ok' | 'no-key' | 'no-player' | 'private' | 'unavailable'; games: Game[] }

export interface Profile {
  steamId64?: string;
  name: string;
  hasAvatar: boolean;
}

export interface LibraryPayload {
  steamId64?: string | null;
  games: Game[];
  profile: Profile | null;
  steamFound: boolean;
  hasHistory?: boolean;
  /** jogo que a Steam informa estar rodando agora (0 = nenhum) */
  runningAppId: number;
  error?: string;
}

export type GamePhase = 'launching' | 'running' | 'stopped';

export interface GameState {
  gameId?: string;
  appId: number;
  phase: GamePhase;
  hoursUpdated?: boolean;
  historyFailed?: boolean;
}

export type Progress = keyof typeof import('./userData').PROGRESS_LABEL;

export interface UserData {
  favorites: string[];
  progress: Record<string, Progress>;
}

export type SavedLibrary = Pick<LibraryPayload, 'games' | 'profile' | 'steamId64'>;

export type Avatar = 'steam' | 'planet' | 'bolt' | 'custom' | `icon-${number}`;

export interface CatalogSnapshot {
  artwork: Record<string, Artwork>;
  organization: Organization;
  collections: Collections;
  homeSections: HomeSection[];
  homeMotion?: boolean;
  onboardingDone: boolean;
  hubTodo?: import('./hub').HubTodo[];
  consoleStartup?:boolean;
  avatar: Avatar;
  library: SavedLibrary | null;
  userData: UserData;
  migrated: boolean;
  readOnly: boolean;
  controllers: import('./controllers').Controllers;
  settings: Settings;
  /** pasta-base das capturas escolhida pelo usuário (só exibição) */
  capturesDir: string | null;
  soundPacks: SoundPack[];
  /** nome do arquivo do avatar próprio (troca a cada importação) */
  customAvatar: string | null;
}

export interface RecentGame { appId: number; lastEnd: number; totalMs: number; sessions: number }

export interface Achievement {
  name: string;
  description: string;
  unlocked: boolean;
  hardcore?: boolean;
  icon: string | null;
  /** v1.2: data do desbloqueio (ms) e pontos, quando a fonte informa. */
  date?: number;
  points?: number;
  /** v1.3: conjunto da conquista (índice em `sets`). */
  set?: number;
}
/** Conjunto de conquistas da Steam: jogo base, DLC ou outra divisão feita pelo estúdio. */
export interface AchievementSet { name: string; dlc: boolean }

export type AchievementResult =
  | { status: 'ok'; items: Achievement[]; sets?: AchievementSet[]; stale?: boolean }
  | { status: 'no-key' | 'no-player' | 'private' | 'error' | 'empty' };

// ---- Retrô (v0.5) ----
/** none = Não configurado · partial = Configurado (falta algo) · missing = Caminho não encontrado · ready = Pronto para jogar */
export interface SystemStatus { state: 'none' | 'partial' | 'missing' | 'ready'; missing: string[]; games: number }
/** Modelos .glb do usuário (main/retroModels.ts). Números = mtime do arquivo (vira ?v= na URL). */
export type ModelPart = 'console' | 'controle';
export interface ModelOptions { girar?: number; escala?: number; controle?: { girar?: number; escala?: number } }
export interface ModelInfo { console?: number; controle?: number; options: ModelOptions }
/** Port/recomp "a revisar" (retroPorts.ts). exes[0] = o chute do exe principal. A interface devolve o token. */
export interface PortCandidate { token: string; title: string; folder: string; exes: string[]; origin?: string }
/** O que o usuário confirma na revisão. `exe` = índice em PortCandidate.exes; `args` = texto (splitArgs no main). */
export interface PortReview { title: string; exe: number; args: string; origin: string; kind: 'port' | 'recomp'; atOrigin?: boolean }
export interface RetroState { data: RetroData; status: Record<string, SystemStatus>; models: Record<string, ModelInfo>; hashes?: import('./retroVersions').RetroDigests }
/** Emulador achado por "Detectar". A interface escolhe pelo token; o caminho real fica no main. */
/** Resumo de uma leitura de pastas (vira toast "3 jogos novos no SNES"). */
export interface RetroReport { system: string; name: string; added: number; addedIds: string[]; truncated: string[]; unreachable: string[] }
/** Jogo retrô sendo aberto/jogado (evento retro:run). `error` já vem pronto para mostrar. */
export interface RetroRun { gameId: string; phase: 'launching' | 'running' | 'stopped'; error?: string; historyFailed?: boolean; code?: number | null }
export interface DetectCandidate { token: string; preset: string; name: string; file: string }

export interface RetroManualInfo { kind: 'pdf' | 'pages'; count: number; version: number; local: boolean }
export interface CaptureItem { file: string; time: number }

/** Controle lido por HID (v1.2). Giroscópio em °/s (já sem o desvio calibrado) e acelerômetro em g. */
export interface HidPadStatus {
  key: string; kind: 'dualsense' | 'switch-pro'; name: string; player: number; bluetooth: boolean; calibrated: boolean;
  motion?: { gyro: [number, number, number]; accel: [number, number, number] };
}
/** Aba Discord (v1.2). `background`: vista viva fora da aba (em chamada). */
export interface DiscordState { phase: 'closed' | 'loading' | 'ready' | 'error'; focused: boolean; typing?: boolean; call: boolean; background: boolean; title: string }
export interface DetailsState { loading: boolean; error: boolean; canBack: boolean; canForward: boolean; title: string }

export interface LauncherApi {
  /** Modo Console. Sem parâmetro, só lê. Reiniciar e sair da conta: confirmar com a pessoa antes de chamar. */
  consoleMode(change?: ConsoleModeChange): Promise<ConsoleModeState>;
  /** Só na janela da pergunta aberta pelo ícone da área de trabalho. */
  consoleAsk(command: ConsoleAskCommand): Promise<ConsoleAskState>;
  // v1.8: preparo em volta do jogo.
  gameplayOptions(id: string): Promise<PlayOptions>;
  setGameplay(id: string, key: 'hdr' | 'screens', choice: string): Promise<PlayOptions>;
  /** O GameModeOn está aberto neste PC? */
  modeOnOpen(): Promise<boolean>;
  onGameplayNotice(cb: (text: string) => void): () => void;
  screenList(): Promise<ScreenItem[]>;
  secondScreen(): Promise<SecondScreenState>;
  chooseSecond(id: string): Promise<SecondScreenState>;
  lightSecond(on: boolean): Promise<SecondScreenState>;
  copySecondCode(): Promise<void>;
  secondLink(id: 'sunshine' | 'moonlight' | 'panel' | 'virtual'): Promise<void>;
  /** Fundo das telas do Wii U e do 3DS. */
  screenWalls(): Promise<Record<ScreenKind, string>>;
  chooseWall(kind: ScreenKind): Promise<Record<ScreenKind, string>>;
  clearWall(kind: ScreenKind): Promise<Record<ScreenKind, string>>;
  answerScreens(token: string, reply: ScreenReply | null): Promise<void>;
  onScreenAsk(cb: (ask: ScreenAsk) => void): () => void;
  extraButtons(): Promise<ExtrasState>;
  setExtraButton(pad: string, button: string, target: PadTarget | null): Promise<ExtrasState>;
  prepareExtraPad(pad: string): Promise<string>;
  readonly safeMode: boolean;
  diagnosticSummary(): Promise<import('./maintenance').DiagnosticSummary>;
  diagnosticExport(): Promise<boolean>;
  defaultsPrepare(area: import('./maintenance').RestoreArea): Promise<string>;
  defaultsCancel(): Promise<void>;
  defaultsConfirm(token: string): Promise<{ settings: Settings; homeMotion?: boolean }>;
  pause(action: import('./pause').PauseCommand, token?: string): Promise<import('./pause').PauseReply>;
  quick(command: 'open'|'read'|'close'|import('./quickPanel').QuickAction|import('./quickPanel').MeterCommand): Promise<{
    metrics?: import('./quickPanel').QuickMetrics; settings?: Settings; error?: string;
  } & import('./quickPanel').MeterReply>;
  wireless(action:'state'|'review'|'confirm'|'cancel'|'release'|'scan',value?:import('./wireless').WirelessChange|string,secret?:string):Promise<import('./wireless').WirelessReply>;
  system(action:'state'|'review'|'confirm'|'cancel'|'keep'|'revert',value?:import('./system').SystemChange|string):Promise<import('./system').SystemReply>;
  onSystemNotice(cb:(message:string)=>void):()=>void;
  controllers():Promise<import('./controllers').Controllers>;
  saveControllers(value:import('./controllers').Controllers):Promise<import('./controllers').Controllers>;
  onControllers(cb:(value:import('./controllers').Controllers)=>void):()=>void;
  controllerStatus():Promise<import('./controllers').ControllerStatus[]>;
  vibrate(kind:import('./controllers').Haptic):Promise<void>;
  onQuickToggle(cb:()=>void):()=>void;
  onQuickSettings(cb:(settings:Settings)=>void):()=>void;
  hudState():Promise<import('./meter').MeterFrame|undefined>;
  onHud(cb:(frame:import('./meter').MeterFrame)=>void):()=>void;
  onInputMode(cb:(reply:import("./pause").PauseReply)=>void):()=>void;
  onInputBlock(cb:(on:boolean)=>void):()=>void;
  onGuide(cb:(held:boolean)=>void):()=>void;
  onPauseAction(cb: (action: import('../renderer/lib/input').Action) => void): () => void;
  /** v1.2: família do controle que mandou a última ação do pause (glyphs). */
  onPauseFamily(cb: (family: import('./controllers').Family, xinput: boolean) => void): () => void;
  onPauseRoute(cb: (route: 'home' | 'settings' | 'discord' | 'shelf') => void): () => void;
  raUsername(): Promise<import('./retroAchievements').RaAccount | null>;
  raCredentials(input: { username: string; key: string } | null): Promise<import('./retroAchievements').RaAccount | null>;
  onRaChanged(cb: () => void): () => void;
  retroAchievements(id: string, refresh?: boolean): Promise<import('./retroAchievements').RaResult>;
  screenStatus(): Promise<import('./screenscraper').ScreenStatus>;
  screenCredentials(values: import('./screenscraper').ScreenCredentials | null): Promise<void>;
  screenInfo(id: string): Promise<import('./screenscraper').ScreenResult>;
  screenSearch(id: string, query?: string): Promise<import('./screenscraper').ScreenResult>;
  screenReview(id: string, choice: number | null): Promise<import('./screenscraper').ScreenResult>;
  screenBatch(system: string | null): Promise<void>;
  screenCancel(): Promise<void>;
  retroVersions(id: string, operation: 'primary' | 'split' | 'join', target?: string): Promise<RetroState>;
  retroRegions(order: import('./retroVersions').Region[]): Promise<RetroState>;
  retroState(): Promise<RetroState>;
  retroAddDir(system: string): Promise<RetroState | null>;
  retroRemoveDir(system: string, index: number): Promise<RetroState>;
  retroSetSystem(system: string, patch: { recursive?: boolean; emulator?: string | null; alt?: string | null }): Promise<RetroState>;
  retroAddEmulator(preset: string | null, system: string): Promise<{ state: RetroState; id: string; warning?: string; /** Pastas que o launcher achou sozinho. */ folders: string[] } | null>;
  retroUpdateEmulator(id: string, patch: { name?: string; args?: string; systems?: string[] }): Promise<RetroState>;
  retroEmulatorWorkdir(id: string, reset: boolean): Promise<RetroState | null>;
  retroRemoveEmulator(id: string): Promise<RetroState>;
  /** Controle nos emuladores (v1.9): a API está explicada no fim de shared/emulatorPads.ts. */
  retroPads(emulatorId?: string): Promise<import('./emulatorPads').PadsView>;
  retroPadsSet(change: import('./emulatorPads').PadsChange): Promise<import('./emulatorPads').PadsView>;
  retroPadsDo(id: string, action: import('./emulatorPads').PadsAction): Promise<import('./emulatorPads').PadsView>;
  onRetroPads(cb: (view: import('./emulatorPads').PadsView) => void): () => void;
  retroConfigureEmulator(id: string): Promise<void>;
  onEmulatorConfig(cb: (id: string | null) => void): () => void;
  retroTestEmulator(id: string): Promise<{ ok: boolean; message: string }>;
  /** v1.2 (C4): revisão e gravação das conquistas no retroarch.cfg. */
  retroCheevosReview(emulatorId: string, hardcore: boolean): Promise<import('./retro').CheevosReview>;
  retroCheevosApply(token: string): Promise<boolean>;
  saveHome(): Promise<import('./saveHome').SaveHomeState>;
  /** Abre o diálogo do Windows; null = cancelado. */
  saveHomeChoose(): Promise<import('./saveHome').SaveHomeState | null>;
  saveHomeReview(emulatorId: string, undo: boolean): Promise<import('./saveHome').SaveHomeReview>;
  saveHomeApply(token: string): Promise<import('./saveHome').SaveHomeResult>;
  /** Atalho para os saves de um emulador que não deixa mudar a pasta. */
  saveHomeLink(emulatorId: string, on: boolean): Promise<import('./saveHome').SaveHomeState>;
  saveHomeCancel(): Promise<void>;
  /** null abre a pasta única. */
  saveHomeOpen(emulatorId: string | null): Promise<void>;
  // v1.7: nuvem de saves. Ids, chaves e tokens; nunca caminhos.
  cloudView(id: string, check?: boolean): Promise<import('./cloud').CloudView>;
  cloudBadges(): Promise<Record<string, import('./cloud').CloudBadge>>;
  cloudOverview(): Promise<import('./cloud').CloudOverview>;
  /** Pastas do GameModeSync; `check` compara com a nuvem, sem mudar nada. */
  cloudFolders(check: boolean): Promise<import('./cloud').CloudFolders>;
  cloudAsk(what: 'sync' | 'open'): Promise<import('./cloud').CloudAsk>;
  audioOutputs(): Promise<import('./quickPanel').AudioChoice[]>;
  chooseAudio(id: string): Promise<import('./quickPanel').AudioChoice[]>;
  // ROMs no Google Drive da pessoa. Conta separada da dos saves, só leitura.
  /** `known` é a última `version` recebida: se a lista não mudou, `roms` vem null e a resposta é leve. */
  driveRoms(known?: number): Promise<import('./driveRoms').DriveRomsView>;
  /** Escolhe o arquivo da chave da pessoa. null = cancelado. */
  driveRomsKey(): Promise<import('./driveRoms').DriveAccount | null>;
  driveRomsEnter(): Promise<import('./driveRoms').DriveAccount>;
  driveRomsCancelEnter(): Promise<void>;
  /** Apaga o login, as pastas e a lista. Os jogos instalados ficam. */
  driveRomsLeave(): Promise<import('./driveRoms').DriveAccount>;
  /** null = início ("Meu Drive" e "Compartilhados comigo"). */
  driveRomsBrowse(token: string | null): Promise<import('./driveRoms').DriveBrowse>;
  driveRomsChoose(token: string): Promise<void>;
  driveRomsForget(folder: string): Promise<void>;
  driveRomsRefresh(): Promise<void>;
  driveRomsCancelRefresh(): Promise<void>;
  /** Responde "Qual é o console?". null esquece a resposta. */
  driveRomsConsole(kind: 'game' | 'folder', id: string, system: string | null): Promise<void>;
  driveRomsOptions(options: import('./driveRoms').DriveOptions): Promise<void>;
  driveRomsDisks(rom: string): Promise<import('./driveRoms').DriveDisk[]>;
  /** Tamanho do download e espaço necessário. Num .zip, lê o índice dele no Drive. */
  driveRomsNeed(rom: string): Promise<import('./driveRoms').DriveNeed>;
  driveRomsInstall(rom: string, disk: string): Promise<void>;
  driveRomsJob(job: string, action: import('./driveRoms').DriveAction): Promise<void>;
  /** O que sairia do disco, para confirmar na tela. */
  driveRomsReview(rom: string): Promise<import('./driveRoms').DriveRemoval>;
  driveRomsUninstall(token: string): Promise<void>;
  /** Conta, pastas, lista ou fila mudaram: leia `driveRoms()` de novo. */
  onDriveRoms(cb: () => void): () => void;
  /** Andamento da fila, no máximo duas vezes por segundo. */
  onDriveRomsProgress(cb: (jobs: import('./driveRoms').DriveJob[]) => void): () => void;
  /** Escolhe o arquivo da chave do Google. null = cancelado. */
  /** Atualizações e DLCs do Wii U que faltam no Cemu, por jogo. */
  wiiuStates(): Promise<import('./wiiu').WiiUStates>;
  wiiuInstall(game: string): Promise<void>;
  wiiuCancel(): Promise<void>;
  /** Abre a pasta que a pessoa instala pelo próprio Cemu. */
  wiiuFolder(game: string): Promise<void>;
  onWiiU(cb: () => void): () => void;
  cloudKey(): Promise<import('./cloud').CloudAccount | null>;
  cloudEnter(): Promise<import('./cloud').CloudAccount>;
  cloudCancelEnter(): Promise<void>;
  cloudLeave(): Promise<import('./cloud').CloudAccount>;
  cloudOptions(id: string, key: string): Promise<import('./cloud').CloudConnect>;
  /** Pastas dos emuladores cadastrados (ou de alguns) que ainda não estão na nuvem. Só lê. */
  cloudPlan(emulators?: string[]): Promise<import('./cloud').CloudPlan>;
  /** Mostra ao launcher onde fica uma pasta de saves que ele não achou. false = cancelou. */
  cloudPlace(emulator: string, slug: string): Promise<boolean>;
  /** v1.9: pastas de saves dos emuladores em um lugar só. A explicação está no fim de shared/emulatorFolders.ts. */
  emulatorFolders(): Promise<import('./emulatorFolders').EmulatorFoldersView>;
  emulatorFoldersFix(): Promise<import('./emulatorFolders').EmulatorFoldersFix>;
  emulatorFolderChoose(emulator: string, slug: string): Promise<import('./emulatorFolders').FolderPick | null>;
  emulatorFolderUse(token: string): Promise<import('./emulatorFolders').FolderPick>;
  /** Confere os saves de um jogo com a nuvem. Só lê. */
  cloudTest(id: string): Promise<import('./cloud').CloudTest>;
  cloudPick(id: string, key: string): Promise<import('./cloud').CloudOption | null>;
  cloudConnect(token: string, cloudId: string | null): Promise<import('./cloud').CloudResult>;
  cloudDisconnect(key: string): Promise<void>;
  cloudSwapOptions(key: string): Promise<import('./cloud').CloudSwap>;
  cloudSwap(key: string, cloudId: string | null): Promise<import('./cloud').CloudResult>;
  cloudSync(key: string, choice: import('./cloud').CloudChoice | null): Promise<import('./cloud').CloudResult>;
  cloudSyncAll(): Promise<void>;
  cloudAdopt(): Promise<import('./cloud').CloudAdopted>;
  cloudVersions(key: string): Promise<import('./cloud').CloudVersion[]>;
  cloudRestore(key: string, version: number): Promise<import('./cloud').CloudResult>;
  cloudForever(key: string, version: number, on: boolean): Promise<import('./cloud').CloudVersion[]>;
  cloudFolder(key: string, copies: boolean): Promise<void>;
  /** Deixa a próxima abertura passar sem resolver o conflito. */
  cloudSkip(key: string): Promise<void>;
  /** Dados do launcher na conta: liga, desliga ou (null) confere agora. */
  cloudLauncher(on: boolean | null): Promise<import('./cloud').CloudOverview>;
  /** Chegaram dados da conta: a tela lê o catálogo de novo. */
  onCloudApplied(cb: () => void): () => void;
  onCloudChanged(cb: () => void): () => void;
  onCloudNotice(cb: (n: import('./cloud').CloudNotice) => void): () => void;
  onCloudConflict(cb: (c: { id: string; key: string }) => void): () => void;
  onSaveHomeProgress(cb: (p: import('./saveHome').SaveHomeProgress) => void): () => void;
  /** Baixar emuladores do lugar oficial. A explicação e os dados de teste estão no fim de shared/emulatorStore.ts. */
  emulatorStore(): Promise<import('./emulatorStore').StoreView>;
  /** O que falta para abrir, só com o que está neste PC. Rápido e sem internet. */
  emulatorStoreNeeds(target: { game: string } | { system: string }): Promise<import('./emulatorStore').StoreNeeds>;
  /** null = não falta emulador. Só consulta, não baixa. */
  emulatorStoreOffer(target: import('./emulatorStore').StoreTarget): Promise<import('./emulatorStore').StoreOffer | null>;
  /** O "sim" da pessoa. disk null = o disco sugerido. Devolve o id do pedido. */
  emulatorStoreGet(token: string, disk: string | null): Promise<string>;
  emulatorStoreJob(id: string, action: import('./emulatorStore').StoreAction): Promise<void>;
  /** Abre no navegador uma página oficial de `links`. */
  emulatorStoreLink(preset: string, link: string): Promise<void>;
  onEmulatorStore(cb: (jobs: import('./emulatorStore').StoreJob[]) => void): () => void;
  retroDetect(): Promise<DetectCandidate[] | null>;
  retroAddDetected(tokens: string[]): Promise<RetroState>;
  onRetroChanged(cb: () => void): () => void;
  retroScan(system: string | null): Promise<RetroState>;
  /** Abre um jogo retrô (emulatorId = "Abrir com…"). Rejeita com a mensagem do problema. */
  retroLaunch(gameId: string, emulatorId?: string | null, resume?: boolean): Promise<void>;
  retroResume(gameId: string): Promise<import('./retro').RetroResume | null>;
  onRetroRun(cb: (r: RetroRun) => void): () => void;
  retroFavorite(gameId: string, on: boolean): Promise<RetroState>;
  retroHide(gameId: string, on: boolean): Promise<RetroState>;
  retroManualInfo(id: string): Promise<RetroManualInfo | null>;
  retroManualChoose(id: string, folder: boolean): Promise<RetroManualInfo | null>;
  retroManualPdf(id: string): Promise<void>;
  retroFolder(system: string, kind: import('./retro').RetroFolder, action: 'choose' | 'open' | 'clear' | 'use'): Promise<RetroState>;
  retroFolderHints(system: string): Promise<import('./retro').FolderHints | null>;
  retroShaderOptions(system: string, game: string | null): Promise<{ token: string; label: string }[]>;
  retroShader(system: string, game: string | null, token: string | null): Promise<RetroState>;
  retroSaveOptions(system: string, auto: boolean, keep: number): Promise<RetroState>;
  retroSaveView(id: string): Promise<import('./retroSaves').SaveView>;
  retroSaveBackup(id: string): Promise<import('./retroSaves').SaveView>;
  retroSaveReview(id: string, copy: string): Promise<import('./retroSaves').SaveReview>;
  retroSaveRestore(id: string, token: string): Promise<import('./retroSaves').SaveView>;
  retroSaveDelete(id: string, copy: string): Promise<import('./retroSaves').SaveView>;
  retroSaveFolder(id: string, kind: import('./retroSaves').SaveKind): Promise<void>;
  onRetroSaveError(cb: () => void): () => void;
  retroBios(system: string): Promise<import('./bios').BiosResult[]>;
  retroArtDirectory(system: string, clear?: boolean): Promise<RetroState>;
  retroArtChoose(id: string, kind: ArtKind): Promise<RetroState>;
  retroArtEdit(id: string, kind: ArtKind, restore: boolean): Promise<RetroState>;
  retroGameMeta(gameId: string, field: MetaField, value: string): Promise<RetroState>;
  retroGameArgs(gameId: string, value: string | null): Promise<RetroState>;
  retroGameEmulator(gameId: string, emulatorId: string | null): Promise<RetroState>;
  retroReveal(gameId: string): Promise<void>;
  retroModelImport(system: string, part: ModelPart): Promise<RetroState | null>;
  /** Com um console, procura só nas pastas dele. */
  retroPortCandidates(system?: string): Promise<PortCandidate[]>;
  retroPortManual(system?: string): Promise<PortCandidate | null>;
  retroPortPlace(gameId: string, atOrigin: boolean): Promise<RetroState>;
  retroPortConfirm(token: string, review: PortReview): Promise<RetroState>;
  retroPortIgnore(token: string): Promise<RetroState>;
  retroPortRemove(gameId: string): Promise<RetroState>;
  retroPortClearIgnored(): Promise<RetroState>;
  retroModelRemove(system: string, part: ModelPart): Promise<RetroState>;
  retroModelOptions(system: string, options: ModelOptions): Promise<RetroState>;
  onRetroReport(cb: (r: RetroReport) => void): () => void;
  showSteamAttention(): Promise<boolean>;
  guideTest(): Promise<'ok' | 'no-pad' | 'captured' | 'missed' | 'unavailable'>;
  steamControllerConfig(appId: number): Promise<void>;
  openSteamSettings(): Promise<boolean>;
  onSteamAttention(cb: (title: string) => void): () => void;
  showDetails(rect: { x: number; y: number; width: number; height: number }): Promise<boolean>;
  hideDetails(): Promise<void>;
  detailsCommand(cmd: 'back' | 'forward' | 'reload' | 'scroll', amount?: number): Promise<void>;
  onDetailsState(cb: (s: DetailsState) => void): () => void;
  discordShow(rect: { x: number; y: number; width: number; height: number }): Promise<boolean>;
  discordHide(): Promise<void>;
  discordCover(): Promise<void>;
  discordEngage(): Promise<boolean>;
  discordRelease(): Promise<void>;
  discordEnd(): Promise<void>;
  discordState(): Promise<DiscordState>;
  discordCommand(cmd: 'reload' | 'scroll', amount?: number): Promise<void>;
  onDiscordState(cb: (s: DiscordState) => void): () => void;
  /** v1.2: estante de conquistas (Steam, RetroAchievements e RPCS3), só de caches locais. */
  achievementShelf(): Promise<import('./achievementShelf').AchievementShelf>;
  /** Traz do site as conquistas da conta do RetroAchievements, em partes. */
  achievementRefresh(): Promise<import('./achievementShelf').ShelfRefresh>;
  /** v1.2 (C2): controles lidos por HID, calibração do giroscópio. */
  hidStatus(): Promise<HidPadStatus[]>;
  hidCalibrate(key: string): Promise<{ ok: boolean }>;
  hidForget(key: string): Promise<boolean>;
  achievementShelfGame(source: import('./achievementShelf').ShelfSource, key: string): Promise<import('./achievementShelf').ShelfEntry[] | null>;
  onDetailsExit(cb: () => void): () => void;
  /** Teclado virtual escrevendo no Discord; `null` fecha o teclado. */
  discordKey(token: string | null): Promise<boolean>;
  /** Completa as partes que faltam na caixa de um jogo. */
  retroFacts(id: string): Promise<{ result: 'filled' | 'complete' | 'none'; state: RetroState }>;
  boxArtComplete(id: string): Promise<{ saved: number; state: RetroState }>;
  readingList(): Promise<import('./reading').ReadingItem[]>;
  readingStatus(): Promise<import('./reading').ReadingStatus>;
  readingSearch(kind: 'magazine' | 'guide', query: string, page: number, portuguese: boolean): Promise<import('./reading').ReadingResults>;
  /** Manuais de um jogo retrô, prontos para baixar. */
  readingManuals(id: string, query?: string): Promise<import('./reading').ReadingResults>;
  readingStart(token: string): Promise<import('./reading').ReadingStart>;
  readingCancel(): Promise<void>;
  readingPage(id: string, page: number): Promise<void>;
  readingRemove(id: string): Promise<void>;
  boxArtStatus(): Promise<import('./boxArt').BoxArtStatus>;
  /** `all`: base + artes de todos os jogos. `base`: só a base de cartuchos e discos. */
  boxArtStart(mode: 'all' | 'base'): Promise<void>;
  boxArtCancel(): Promise<void>;
  backdropOptions(id: string, query?: string): Promise<import('./backdrops').BackdropOptions>;
  /** null = arte original; 'auto' = o robô escolhe. */
  backdropPick(id: string, token: string | null): Promise<void>;
  /** Imagem da pessoa. false = desistiu. */
  backdropOwn(id: string): Promise<boolean>;
  boxArtOptions(id: string, kind: import('./boxArt').FoundKind, query?: string): Promise<import('./boxArt').BoxArtOptions>;
  boxArtPick(id: string, kind: import('./boxArt').FoundKind, token: string): Promise<RetroState>;
  music(): Promise<import('./settings').MusicTrack | null>;
  importMusic(): Promise<import('./settings').MusicTrack | null>;
  removeMusic(): Promise<void>;
  libraryVideo(): Promise<import('./libraryBackground').LibraryFile | null>;
  /** Abre o seletor do Windows. null = desistiu. */
  libraryVideoChoose(): Promise<import('./libraryBackground').LibraryFile | null>;
  libraryPhoto(): Promise<import('./libraryBackground').LibraryFile | null>;
  libraryPhotoChoose(): Promise<import('./libraryBackground').LibraryFile | null>;
  profiles(): Promise<import('./profiles').ProfilesState>;
  createProfile(input: import('./profiles').ProfileInput, retro: boolean): Promise<import('./profiles').ProfilesState>;
  editProfile(id: string, input: import('./profiles').ProfileInput): Promise<import('./profiles').ProfilesState>;
  removeProfile(id: string): Promise<import('./profiles').ProfilesState>;
  /** Reinicia o launcher no perfil escolhido. */
  switchProfile(id: string): Promise<void>;
  openKeyPage(provider: import('./keyPages').KeyProvider): Promise<void>;
  pasteKey(): Promise<string | null>;
  importSoundPack(): Promise<SoundPack | null>;
  importConsoleSound(id: string): Promise<RetroState | null>;
  removeConsoleSound(id: string): Promise<RetroState>;
  removeSoundPack(id: string): Promise<Settings>;
  onCapture(cb: () => void): () => void;
  importAvatar(): Promise<string | null>;
  saveAvatar(avatar: Avatar): Promise<void>;
  /** Grava o PNG do criador de avatares; devolve o nome do arquivo. */
  createAvatar(bytes: Uint8Array): Promise<string | null>;
  steamFriends(): Promise<import('./social').FriendsResult>;
  steamNews(): Promise<import('./social').NewsResult>;
  openSteamNews(id:string): Promise<void>;
  backupExport(captures:boolean): Promise<import('./backup').BackupSummary|null>;
  updateState(): Promise<import('./updates').UpdateState>;
  /** Falso = o GameModeHub não está neste PC e a página dele foi aberta. */
  updateCommand(action: import('./updates').UpdateAction): Promise<boolean>;
  backupReview(fromHub?: boolean): Promise<import('./backup').BackupReview|null>;
  backupHubSuggested(): Promise<boolean>;
  backupConfirm(token:string): Promise<void>;
  backupCancel(): Promise<void>;
  modStatus(): Promise<import('./backup').ModStatus>;
  chooseMod(id:import('./backup').ModApp): Promise<import('./backup').ModStatus>;
  forgetMod(id:import('./backup').ModApp): Promise<import('./backup').ModStatus>;
  openMod(id:import('./backup').ModApp): Promise<void>;
  statistics(): Promise<import('./statistics').StatisticsReport>;
  recentGames(): Promise<RecentGame[]>;
  captures(appId: number | string): Promise<CaptureItem[]>;
  openCaptures(appId: number | string): Promise<void>;
  removeCapture(appId: number, file: string): Promise<void>;
  chooseCapturesDir(): Promise<string | null>;
  resetCapturesDir(): Promise<null>;
  capturesBase(): Promise<string>;
  saveSettings(patch: Partial<Settings>, migrate?: boolean): Promise<Settings>;
  backlog(appId: number | string): Promise<Backlog>;
  saveJournal(appId: number | string, data: Journal): Promise<Backlog>;
  openGuide(appId: number | string, index: number): Promise<void>;
  gridKeySuffix(): Promise<string | null>;
  saveGridKey(key: string): Promise<string>;
  artOptions(appId: number, kind: ArtType): Promise<ArtOptions>;
  chooseArt(appId: number, kind: ArtType, token: string | null): Promise<Artwork>;
  /** `before` = o que a tela mostrava. Devolve o que ficou gravado, já com o que o robô ou a conta mudaram nesse meio-tempo. */
  saveOrganization(data: Organization, before?: Organization): Promise<Organization>;
  franchises(): Promise<import('./organization').FranchiseRobotState>;
  /** Devolve o que dizer à pessoa: o que ela já mudou não é desfeito. */
  undoFranchises(id: string): Promise<string>;
  /** Sugestão do robô: aceitar ou não sugerir mais. */
  answerFranchise(id: string, yes: boolean): Promise<void>;
  onFranchises(cb: (notice: import('./organization').FranchiseNotice) => void): () => void;
  saveCollections(data: Collections): Promise<void>;
  achievements(appId: number, refresh?: boolean): Promise<AchievementResult>;
  trailer(appId: number): Promise<string | null>;
  getCatalog(): Promise<CatalogSnapshot>;
  saveUser(data: UserData, migrate?: boolean): Promise<void>;
  refreshLibrary(): Promise<LibraryPayload>;
  launch(appId: number | string): Promise<void>;
  ownedGames(force?: boolean): Promise<OwnedResult>;
  /** Pede a instalação à Steam, que confirma pasta e espaço na janela dela. */
  installGame(appId: number): Promise<void>;
  /** Jogos da Epic e da GOG que não estão neste PC. */
  ownedStoreGames(): Promise<Game[]>;
  /** Jogos emprestados pela família da Steam: os que não estão no PC e os códigos de todos. */
  familyGames(): Promise<{ ids: number[]; games: Game[] }>;
  installStoreGame(id: string): Promise<void>;
  localCandidates(): Promise<import('./localGames').AddCandidate[]>;
  localPick(): Promise<import('./localGames').AddCandidate | null>;
  localAdd(token: string, name: string): Promise<string>;
  localDetails(id: string): Promise<import('./localGames').LocalDetails>;
  localSave(id: string, name: string, args: string): Promise<void>;
  /** Escolhe outro .exe para o mesmo jogo. false = cancelado. */
  localRelocate(id: string): Promise<boolean>;
  localCover(id: string, clear?: boolean): Promise<boolean>;
  localRemove(id: string): Promise<void>;
  openInSteam(appId: number): Promise<void>;
  quit(): Promise<void>;
  isFullscreen(): Promise<boolean>;
  toggleFullscreen(persist?: boolean): Promise<boolean>;
  saveHomeMotion(enabled: boolean, migrate?: boolean): Promise<boolean>;
  saveSections(sections: HomeSection[]): Promise<void>;
  imageCacheSize(): Promise<number>;
  storageDisks(): Promise<import('./storage').Disk[]>;
  storageRead(): Promise<import('./storage').StorageReport>;
  storageReview(ids:string[]): Promise<import('./storage').StorageReview>;
  storageCancel(): Promise<void>;
  storageRelease(): Promise<void>;
  storageConfirm(token:string): Promise<void>;
  completeOnboarding(avatar: Avatar): Promise<void>;
  /** As contas pedidas no GameModeHub já foram mostradas. */
  hubDone(): Promise<void>;
  steamKeySuffix(): Promise<string | null>;
  saveSteamKey(key: string): Promise<string>;
  onGameState(cb: (s: GameState) => void): () => void;
  onLibraryUpdated(cb: (p: LibraryPayload) => void): () => void;
}
