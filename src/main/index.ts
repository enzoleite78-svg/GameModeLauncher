// Precisa vir antes dos módulos que inicializam DLLs ao serem importados.
import { safeMode } from './safeBoot';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { homedir, hostname, tmpdir } from 'node:os';
import { setTimeout as later } from 'node:timers';
import { captureShelf } from './captureShelf';
import { validCaptureStep, captureLibrary, captureGridSource, capturePcCount, captureRetroLibrary, capturePerformanceImage } from './captureLibrary';
import { measureCapture } from './capturePerformance';
import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, nativeImage, net, protocol, screen, shell } from 'electron';
import { hapticDuration, hapticPower, nativeButtons, standard, profileFor, sessionControls, type Family, type Haptic } from '../shared/controllers';
import { inputAvailable } from './native/sendInput';
import { QuickPanelService } from './quickPanel';
import { demoMeter, gameArea, Hud, meterCommand, meterWindow } from './hud';
import { FpsMonitor } from './fps';
import { FpsAccess, pretendSystem } from './fpsAccess';
import { pauseSkin } from '../shared/pause';
import type { PlayOptions, ScreenAsk, ScreenChoice, ScreenItem, ScreenKind, ScreenReply, SecondScreenState } from '../shared/gameplay';
import { AutoHdr } from './autoHdr';
import { confirmedBy, connectedPads, DemoPads, xinputPads, EmulatorPads, type PadDevice } from './emulatorPads';
import { DualScreens, isSecond, MELON_DROP, MELON_KEY, screenKind } from './dualScreens';
import { SecondScreen, streamState } from './secondScreen';
import { ExtraButtons, fakePads, hidChannel } from './extraButtons';
import { GameOptions } from './gameOptions';
import { PlayMode, modeToken } from './playMode';
import { closeProgram, isOpen, openProgram, openPrograms, sameProgram } from './programs';
import { startupEcho, type ConsoleMode } from './consoleMode';
import { ConsoleAsk } from './consoleAsk';
import { createConsoleMode } from './consoleSetup';
import { wantsAsk, withoutAsk } from './consoleShortcut';
import { watchInterface } from './interfaceWatch';
import { SESSION_ARG } from './consoleGuard';
import { lightOnly, photograph, restoreScreens, screens as listScreens, setScreenHdr, type Rect, type Screen, type ScreenShot } from './native/screens';
import { displayList, prepareDisplay } from './native/display';
import { listPowerPlans, changePowerPlan } from './powerPlans';
import { StorageService } from './storage';
import { diskSpace } from './quickPanel';
import { localDrives, localVolumes } from './native/drives';
import { DriveRoms } from './driveRoms';
import { DemoStore, EmulatorStore, storeNeeds } from './emulatorStore';
import { storeUrl, type StoreTarget } from '../shared/emulatorStore';
import { WirelessService, wirelessLinks } from './wireless';
import { Wifi } from './wifi';
import { bluetoothRadio, listBluetooth, pairBluetooth, scanBluetooth, setBluetoothRadio, unpairBluetooth } from './bluetooth';
import { SystemService, systemLinks } from './system';
import { scanStores, externalGame, launchExternal, processGame, type Installation } from './stores';
import { externalId, storeNames, storeOf } from '../shared/stores';
import { fileInfo, fillScreen, moveWindow, tapWindow, type TopWindow, foregroundPid, frontWindow, gameTargets, foregroundWindow, insideGame, minimizeQuietly, pcBattery, placeBehind, processCreated, processFiles, provenFamily, restoreWindow, sessionStart, shutdown, steamTargets, taskbarOpen, topWindows, volume } from './native/windows';
import { SteamQuiet, passiveWindow, steamProcess } from './steamQuiet';
import { GameFront } from './gameFront';
import { GameFreeze, freezable } from './gameFreeze';
import { resumePid, suspendPid } from './native/freeze';
import { spawn as spawnProcess } from 'node:child_process';
import { Overlay, type RunningGame } from './overlay';
import { MouseMode } from './mouseMode';
import { NativeInput, shortcut } from './native/input';
import { xinput, type Pad } from './native/xinput';
import { Captures } from './captures';
import { RetroManuals } from './retroManual';
import { ScreenScraper } from './screenscraper';
import { RetroHashes } from './retroHash';
import { RetroArtStore } from './retroArt';
import { BoxArt } from './boxArt';
import { Backdrops } from './backdrops';
import { WiiU } from './wiiu';
import { GameFacts } from './gameFacts';
import { Reading } from './reading';
import { AvatarStore } from './avatar';
import { ScreenArt } from './screenArt';
import { DetailsView, validRect } from './detailsView';
import { DiscordView } from './discordView';
import { SoundPacks } from './soundPacks';
import { ConsoleSounds } from './consoleSounds';
import { RetroModels } from './retroModels';
import { RetroPorts } from './retroPorts';
import { RetroService } from './retro';
import { RetroScanner } from './retroScan';
import { RetroSaves } from './retroSaves';
import { RetroLauncher, tasklistAlive } from './retroLaunch';
import { resumeView } from './retroResume';
import { padsChange, type PadsView } from '../shared/emulatorPads';
import { displayTitle, retroArtUrl, presetById, systemById } from '../shared/retro';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Game, GameState, LibraryPayload, OwnedResult, SavedLibrary } from '../shared/types';
import { createHash, randomUUID } from 'node:crypto';
import { RetroAchievements } from './retroAchievements';
import { validRaKey } from '../shared/retroAchievements';
import { readRaCredentials, raAccount, saveRaCredentials, readScreenCredentials, saveScreenCredentials, screenSuffixes, saveSteamKey, steamKeySuffix } from './steamKey';
import { GridArt } from './gridArt';
import { BackupService } from './backup';
import { executable, modStatus, openModApp } from './modApps';
import { validModApp } from '../shared/backup';
import { calculateStatistics } from './statistics';
import type { StatGame, StatisticsReport } from '../shared/statistics';
import { SteamFriends, SteamNews, newsGames } from './social';
import type { FriendsResult, NewsResult } from '../shared/social';
import { OwnedGames } from './ownedGames';
import { FranchiseRobot, type RobotGame } from './franchises';
import { SteamFamily } from './steamFamily';
import { OwnedStores, type OwnedEntry } from './ownedStores';
import { LocalGames } from './localGames';
import { StoreArt } from './storeArt';
import { readSteamKey } from './steamKey';
import { GameDetails, iconPath, stats } from './details';
import { AchievementWatcher, parseRecent, parseSteamProgress, type Target as AchievementTarget, type Unlock } from './achievements';
import { Rpcs3Trophies } from './rpcs3Trophies';
import { RetroArchCheevos } from './retroarchCheevos';
import { HidPads, mergePads } from './hidPads';
import { listHid, openHid } from './native/hid';
import { AchievementShelfService } from './achievementShelf';
import { AchievementPopup } from './achievementPopup';
import { download as raDownload } from './retroAchievements';
import { CatalogStore } from './catalog';
import { ImageService } from './images';
import { currentUser, findSteamPath, getRunningAppId, regQuery, scanSteam, steamAccounts } from './steam';
import { emulatorPlaces } from './cloudPlaces';
import { EmulatorFolderService } from './emulatorFolders';
import { DEMO_EMULATOR_FOLDERS, DEMO_FOLDERS_PLAN } from '../shared/emulatorFolders';
import { SaveHome } from './saveHome';
import { CloudService, type CloudTarget } from './cloudService';
import type { CloudAsk } from '../shared/cloud';
import { audioOutputs, setAudioOutput } from './native/audio';
import { signalEvent } from './native/signal';
import { SteamCloud } from './steamCloud';
import type { Emulator, RetroGame } from '../shared/retro';
import { protect, unprotect } from './steamKey';
import { Profiles } from './profiles';
import { MAIN_PROFILE, type ProfileInput, type ProfilesState } from '../shared/profiles';
import { Music } from './music';
import { LibraryPhotos, LibraryVideos } from './libraryBackground';
import { keyPages, type KeyProvider } from '../shared/keyPages';
import { Releases } from './releases';
import { createUpdateSource } from './updateRuntime';
import { DiagnosticLog } from './diagnosticLog';
import { diagnosticText, gpuLabel, RestoreRequest, saveResetBackup, windowsVersion } from './maintenance';
import type { DiagnosticSummary } from '../shared/maintenance';
import { noLinks } from './realPath';
import { readJson } from './jsonFile';
import { defaultSettings, options } from '../shared/settings';
import { consumeHubSetup } from './hubSetup';
import { DiscordPresence, type Presence } from './discord';

const args = process.argv.slice(1);
const consoleStartup = args.includes('--console');
const windowed = args.includes('--windowed');
const captureDir = args.find((a) => a.startsWith('--capture='))?.slice('--capture='.length);
// O teste do instalador abre o app empacotado com um perfil descartável (--user-data-dir) e sem janela.
const smoke = app.isPackaged && args.includes('--smoke');
const pcFixture = captureDir ? capturePcCount(process.env.CAPTURE_PC_COUNT) : undefined;
const retroFixture = !!pcFixture && process.env.CAPTURE_RETRO_COUNT === '5000';
const benchmark = !!pcFixture && process.env.CAPTURE_BENCHMARK === '1';
const simulated = captureDir && (pcFixture || process.env.CAPTURE_LARGE === '1') ? captureLibrary(pcFixture) : null;
if (captureDir && (simulated || process.env.CAPTURE_REAL !== '1')) {
  const dir = mkdtempSync(path.join(tmpdir(), 'launcher-capture-'));
  app.setPath('userData', dir);
  app.setPath('sessionData', dir);
}
// v1.3: perfis de pessoas. A pasta de dados do perfil é definida antes de qualquer leitura e da instância única.
const profiles = new Profiles(app.getPath('userData'));
if (!captureDir && !smoke && profiles.activeId !== MAIN_PROFILE) {
  app.setPath('userData', profiles.dir());
  app.setPath('sessionData', profiles.dir());
}
const devUrl = app.isPackaged ? undefined : process.env.VITE_DEV_URL;
const rendererFile = path.join(__dirname, '../renderer/index.html');
const rendererURL = devUrl ? new URL(devUrl).href : pathToFileURL(rendererFile).href;
const privateHomes = [homedir(), process.env.USERPROFILE ?? ''];
const logs = new DiagnosticLog(path.join(app.getPath('userData'), 'logs'), privateHomes);

let overlay: Overlay | undefined;
// v1.2: aba do Discord (criada em start(); o modo mouse dela roda no laço do XInput).
let discordView: DiscordView | undefined;
let input: NativeInput | undefined;
let padsNow: (() => Pad[]) | undefined;
let systemService: SystemService | undefined;
let hud: Hud | undefined;
// Cada janela só pode usar seus próprios canais, inclusive no servidor de desenvolvimento.
function handle(channel: string, listener: Parameters<typeof ipcMain.handle>[1]) {
  const failed = (error: unknown) => {
    // Mensagens e argumentos externos podem conter chaves e caminhos. O canal é definido pelo app.
    void logs.write(`Falha no IPC (${channel})`);
    throw error;
  };
  ipcMain.handle(channel, (event, ...args) => {
    const frame = event.senderFrame;
    const pause = channel === 'pause:command' ||
      (['quick:command','controllers:get','system:command','wireless:command','mods:status','mods:open',
        'audio:list','audio:choose','cloud:overview','cloud:folders','cloud:sync','cloud:syncAll','cloud:ask','mode:state','mode:toggle','extras:state','extras:set','extras:prepare'].includes(channel) && event.sender === overlay?.window?.webContents);
    const meter = channel === 'quick:hudState', asking = channel === 'console:ask';
    const owner = asking ? consoleAsk.window?.webContents : meter ? hud?.contents : pause ? overlay?.window?.webContents : win?.webContents;
    if (!owner || !frame || event.sender !== owner ||
        frame !== owner.mainFrame || frame.url !== (asking ? rendererURL+'#console' : meter ? rendererURL+'#hud' : pause ? overlay?.url : rendererURL)) {
      void logs.write(`IPC recusado (${channel})`);
      throw new Error('Origem IPC inválida.');
    }
    try {
      const result = listener(event, ...args);
      return result instanceof Promise ? result.catch(failed) : result;
    } catch (error) { return failed(error); }
  });
}

function relaunch() {
  // Aberto pelo guardião do Modo Console, é ele quem abre de novo: dois launchers ou tela vazia nunca.
  if (!consoleMode?.again()) app.relaunch({ args: withoutAsk(process.argv.slice(1)) });
  setImmediate(() => app.quit());
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'gameimg',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

let consoleMode: ConsoleMode | undefined;
const prepareConsole = () => consoleMode ??= createConsoleMode({
  dir: path.join(profiles.base, 'preparo'), pretend: !!captureDir || !!process.env.SAVE_HOME_SANDBOX, session: args.includes(SESSION_ARG),
  flush: async () => { await catalog?.flush(); },
});
/** Definidos em start(). Antes disso, só a Steam diz se há um jogo aberto. */
let openGame: (() => string | null) | undefined;
let restartBlock: (() => string | null) | undefined;
const consoleAsk = new ConsoleAsk({
  mode: prepareConsole, url: rendererURL + '#console', parent: () => win,
  game: async () => openGame ? openGame() : !process.env.SAVE_HOME_SANDBOX && await getRunningAppId() ? 'Um jogo da Steam' : null,
  blocked: () => restartBlock?.() ?? null,
  look: () => {
    const s = catalog?.settings ?? readJson<{ settings?: Partial<typeof defaultSettings> }>(path.join(app.getPath('userData'), 'catalog.json'))?.settings;
    return { textScale: options.textScale.find(x => x === s?.textScale) ?? 100, theme: s?.pcTheme === 'light' ? 'light' : 'dark' };
  },
});
let win: BrowserWindow | null = null;
let booting = false, opened = false, askLater = false;
let discovery: Promise<string | null> | undefined;
let avatarPath: string | null = null;
let catalog: CatalogStore;
const friends = new SteamFriends();
let steamId64: string | null = simulated ? '76561197960265729' : null;
// v1.1: definido em start(); o monitor da partida informa o jogo atual (ou null).
let watchAchievements: ((target: AchievementTarget | null) => void) | undefined;
// v1.2: leitor de troféus do RPCS3 (o pop-up do PS3 usa os arquivos locais em vez do RetroAchievements).
let trophyReader: Rpcs3Trophies | undefined;
let images: ImageService;
let refreshing: Promise<LibraryPayload> | undefined;
let backdrops: Backdrops | undefined;
let captures: Captures;
let scanner: RetroScanner | undefined;

// F11 global só enquanto um jogo confirmado estiver rodando; dentro do launcher não captura.
// `shortcutApp`: appId da Steam ou 'retro:<id>' do jogo retrô armado (v0.5).
let shortcutApp: number | string = 0;
let f11 = false;
// Ctrl+Shift+Home/End (v1.1): só existem com um jogo confirmado. Fora da partida a
// combinação volta a ser dos outros programas (ex.: selecionar texto até o fim).
let resumeGame: (() => boolean) | undefined;
let gameKeys: { on(): void; off(): void } | undefined;
function armCapture(appId: number | string, retroTitle?: string) {
  if (captureDir) return;
  if (shortcutApp !== appId) {
    disarmCapture();
    shortcutApp = appId;
    gameKeys?.on();
  }
  if (f11) return;
  const target = typeof appId === 'number' || externalId(appId) ? appId : { retro: retroTitle ?? 'Jogo' };
  try {
    // Uma falha (F11 ocupado) é tentada de novo na próxima confirmação da partida.
    f11 = globalShortcut.register('F11', () => {
      // Se o menu cobre a partida, retirá-lo antes de capturar o monitor.
      if (overlay?.window) void overlay.command('capture');
      else if (!win?.isFocused()) void captures.capture(target);
    });
  } catch { /* atalho em uso por outro programa */ }
}
function disarmCapture() {
  if (f11) globalShortcut.unregister('F11');
  f11 = false;
  if (shortcutApp) gameKeys?.off();
  shortcutApp = 0;
}

// Para encerrar um jogo, só confiamos no diretório da varredura atual.
let steamLibraries: string[] = [];
let installed = new Map<number, string>();

// O mapa contém caminhos de lançamento e nunca sai do processo principal.
let externalPending: { id:string;start:number;opening:boolean }|undefined;
let externalRunning: { id:string;entry:Installation;start:number;missing?:number;partial:boolean }|undefined;
// Preserva a parte observada se o launcher sair ou a integração for desativada.
async function finishExternal(partial=false){
  const current=externalRunning;
  externalRunning=undefined;
  if(!current)return true;
  const end=current.missing??Date.now();
  return catalog.recordSession(current.id,{start:current.start,end,durationMs:end-current.start,
    partial:partial||current.partial}).then(()=>true,()=>false);
}
let installations = new Map<string,Installation>();
// v1.6: jogos adicionados pela pessoa, jogos das contas Epic/GOG e capas de tudo que não é da Steam.
// v1.7: nuvem de saves. Criada em start(); os monitores de partida avisam quando um jogo fecha.
declare const __GOOGLE_KEY__: string;
let cloud: CloudService|undefined;
/** ROMs no Google Drive da pessoa. Conta, chave e permissão separadas das dos saves. */
let driveRoms: DriveRoms|undefined;
let emulatorStore: EmulatorStore|DemoStore|undefined;
let achievementsHere: AchievementShelfService|undefined;
let preparing = false;
/** Confere a nuvem antes de abrir. Um clique repetido enquanto baixa não abre o jogo duas vezes. */
async function cloudBefore(id: string, emulator?: string | null) {
  if (!cloud) return;
  if (preparing) throw new Error('A nuvem ainda está conferindo este jogo.');
  preparing = true;
  try { await cloud.before(id, emulator ? catalog.retro.emulators.find(e => e.id === emulator) : undefined); } finally { preparing = false; }
}
/** O jogo pode gravar por último ao fechar: espera um pouco antes de enviar. */
function cloudAfter(id: string, emulator?: Emulator) { later(() => void cloud?.after(id, emulator).catch(() => {}), 3000).unref(); }
let localGames: LocalGames|undefined, ownedStores: OwnedStores|undefined, storeArt: StoreArt|undefined;
let storeOwned = new Map<string,OwnedEntry>();
/** Pasta de dados da Epic nova. Testes de interface nunca leem a conta de quem roda a suíte. */
const epicHome = () => process.env.SAVE_HOME_SANDBOX ? path.join(app.getPath('userData'), 'EpicNova')
  : process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'com.epicgames.eglv2') : '';
const storeDemo = !!simulated && process.env.CAPTURE_STORES==='1';
// As lojas fictícias existem só no perfil descartável de captura.
const demoStores = (): Game[] => [
  {id:'epic:Orbit', source:'epic', store:'epic', appId:0, name:'Órbita Perdida', installed:true,sizeBytes:0,playtimeMin:0,lastPlayed:0},
  {id:'gog:123', source:'gog', store:'gog', appId:0, name:'Jardim de Aço', installed:true,sizeBytes:0,playtimeMin:0,lastPlayed:0},
];
const demoOwned = (): Game[] => ['Vale Esquecido', 'Neon Drift', 'Castelo de Areia', 'Última Fronteira'].map((name, i) => ({
  id: 'steam:' + (900001 + i), source: 'steam', store: 'steam', appId: 900001 + i, name, installed: false, sizeBytes: 0, playtimeMin: i * 90, lastPlayed: 0 }));
const storeVisible = (store:Installation['store']) => store==='local'||(store==='epic'?catalog.settings.epicLibrary:catalog.settings.gogLibrary);
const storeCover = (id:string) => {
  const own=localGames?.coverFile(id);
  if(own)return `gameimg://store/${encodeURIComponent(id)}/cover?v=${path.parse(own).name}`;
  return storeOwned.get(id)?.cover?`gameimg://store/${encodeURIComponent(id)}/cover`:undefined;
};
function previewLibrary(){
  if(!simulated)return;
  return {...simulated.library,games:[...simulated.library.games,...(storeDemo?demoStores().filter(g=>storeVisible(g.source as Installation['store'])):[])]};
}
const artApps = new Map<string,number>();
/** A última biblioteca lida, e o aviso ao robô das franquias de que ela pode ter mudado. */
let libraryGames: Game[] | undefined;
let offerFranchises: (() => void) | undefined;
function externalGames(){
  return [...installations.values()].filter(entry=>storeVisible(entry.store)).map(entry=>{
    const game=externalGame(entry);
    game.cover=storeCover(game.id);
    game.artAppId=artApps.get(game.id);
    const sessions=catalog.backlog(game.id).sessions;
    game.playtimeMin=Math.floor(sessions.reduce((n,s)=>n+s.durationMs,0)/60000);
    game.lastPlayed=Math.floor((sessions[0]?.end??0)/1000);
    return game;
  });
}
function refreshLibrary() {
  return refreshing ??= (async()=>{
    const {epicLibrary,gogLibrary}=catalog.settings;
    const [steam,local,mine,owned]=await Promise.all([scanLibrary(),captureDir?new Map<string,Installation>():
      scanStores(epicLibrary,gogLibrary,epicHome()),localGames?.entries(),ownedStores?.list(epicLibrary,gogLibrary).catch(()=>undefined)]);
    installations=new Map([...local,...(mine??[])]);
    storeOwned=owned??new Map();
    for(const [id,entry] of installations){
      const app=await storeArt?.app(entry.name);
      if(app)artApps.set(id,app);else artApps.delete(id);
    }
    setImmediate(()=>void cloud?.refreshSteam().catch(()=>{}));
    const games:Game[]=[...steam.games.map(game=>({...game,store:'steam' as const})),...externalGames()];
    await backdrops?.attach(games);
    // Só depois da entrega: a busca de fundos nunca segura a biblioteca.
    setImmediate(()=>backdrops?.auto(games));
    libraryGames=games;
    offerFranchises?.();
    return {...steam,games};
  })().finally(() => { refreshing = undefined; });
}

// Mesmo em um scan parcial, só reaproveitar horas e perfil com proprietário confirmado.
function forPlayer(saved: SavedLibrary): SavedLibrary {
  if (steamId64 && saved.steamId64 === steamId64) return saved;
  return { steamId64, profile: null, games: saved.games.map(g => ({ ...g, playtimeMin: 0, lastPlayed: 0 })) };
}

function setPlayer(id: string | null) {
  if (id === steamId64) return;
  steamId64 = id;
  friends.clear();
  avatarPath = null;
  if (playing) {
    const appId = playing.appId;
    void finishSession(true);
    // O jogo pode já ter fechado durante a troca. Só contar para a nova conta
    // se o próximo poll confirmar que continua em execução.
    playing = { appId, start: Date.now(), partial: true, player: id, awaitingConfirmation: true };
  }
}

async function checkPlayer() {
  if (simulated || refreshing || !win) return;
  const root = await discovery;
  const player = root ? await currentUser(root, profiles.steam) : null;
  if (!refreshing && win && (player?.steamId64 ?? null) !== steamId64) {
    setPlayer(player?.steamId64 ?? null);
    const updated = await refreshLibrary();
    win?.webContents.send('library:updated', updated);
  }
}

async function scanLibrary(): Promise<LibraryPayload> {
  const snapshot = catalog.snapshot();
  const cached = snapshot.library ?? { games: [], profile: null };
  try {
    discovery = findSteamPath();
    const steamPath = await discovery;
    images.setSteamPath(steamPath);
    if (!steamPath) {
      installed.clear();
      setPlayer(null);
      return { ...forPlayer(cached), steamFound: false, runningAppId: 0 };
    }

    const scan = await scanSteam(steamPath, profiles.steam);
    steamLibraries = scan.libraries;
    installed = new Map(scan.games.flatMap(g => g.installed && g.installDir ? [[g.appId, g.installDir]] : []));
    setPlayer(scan.steamId64);
    const saved = forPlayer(cached);
    avatarPath = scan.avatarPath;
    const runningAppId = await getRunningAppId() ?? 0;
    if (runningAppId && !session && !captureDir && !externalRunning && !externalPending) watchGame(runningAppId, true);

    // Uma unidade offline ou um manifesto ilegível não indica desinstalação.
    const previous = new Map(saved.games.map((g) => [g.id, g]));
    for (const game of scan.games) {
      const old = previous.get(game.id);
      if (!scan.hasHistory && old) {
        game.playtimeMin = old.playtimeMin;
        game.lastPlayed = old.lastPlayed;
      }
      previous.delete(game.id);
    }
    if (scan.partial) scan.games.push(...previous.values());
    const library = {
      // O andamento do download muda a cada leitura e não vai para o catálogo.
      steamId64, games: scan.games.map(({ download: _, ...g }) => g),
      profile: scan.profileName ? { steamId64: steamId64 ?? undefined, name: scan.profileName, hasAvatar: !!avatarPath } : saved.profile,
    };
    const result: LibraryPayload = { ...library, games: scan.games, steamFound: true, hasHistory: scan.hasHistory, runningAppId };
    if (!snapshot.readOnly && (steamId64 || !cached.steamId64) && JSON.stringify(library) !== JSON.stringify(snapshot.library)) {
      try {
        await catalog.saveLibrary(library);
      } catch {
        result.error = 'Não foi possível salvar o catálogo.';
      }
    }
    return result;
  } catch {
    installed.clear();
    setPlayer(null);
    return { ...forPlayer(cached), steamFound: false, runningAppId: 0, error: 'Não foi possível atualizar a Steam.' };
  }
}

// ---- Acompanhamento do jogo em execução (via RunningAppID da Steam) ----
let session: { appId: number; running: boolean } | null = null;
let movingSaves = () => false;
let playingNow = () => false;

// O pedido de abertura não inicia uma partida. A Steam precisa confirmar o jogo.
let playing: {
  player: string | null;
  appId: number;
  start: number;
  missingSince?: number;
  partial?: boolean;
  awaitingConfirmation?: boolean;
} | undefined;

async function finishSession(partial = false) {
  const active = playing;
  if (!active) return true;
  playing = undefined;
  if (active.awaitingConfirmation) return true;
  const { appId, start } = active;
  const end = Math.max(start, active.missingSince ?? Date.now());
  try {
    await catalog.recordSession(appId, { steamId64: active.player ?? undefined, start, end, durationMs: end - start, partial: partial || !!active.partial });
    return true;
  } catch {
    return false;
  }
}

function sendState(s: GameState) {
  // Antes de tudo: a foto do save precisa sair antes de o jogo gravar por cima.
  if (s.phase === 'running') void cloud?.playing('steam:' + s.appId).catch(() => {});
  if (s.phase === 'stopped') { offerFranchises?.(); cloudAfter('steam:' + s.appId); overlay?.dismiss('quit'); hud?.close(); endGameWindow(!session || session.appId === s.appId); }
  if (s.phase === 'running') { armCapture(s.appId); gameFront.confirmed(); }
  else if (s.phase === 'stopped' && s.appId === shortcutApp) disarmCapture();
  win?.webContents.send('game:state', s);
}

// Steam silenciosa (v1.1). Só lê processos e janelas da própria Steam; nunca fecha nada.
let steamDir: string | null = null;
const steamPids = () => steamDir ? new Set(processFiles(file => steamProcess(steamDir!, file)).map(p => p.pid)) : new Set<number>();
const steamQuiet = new SteamQuiet({
  steamPids,
  windows: pids => topWindows(pids),
  minimize: hwnd => { minimizeQuietly(hwnd); },
  attention: title => win?.webContents.send('steam:attention', title),
  now: () => Date.now(),
});
// v1.3: launcher por cima durante a abertura e jogo trazido para a frente quando a janela aparece.
const ownWindow = () => win!.getNativeWindowHandle().readBigUInt64LE();
// v1.8: preparo em volta do jogo, criado em start().
let secondWindow: ScreenKind | undefined;
let hdrBefore: ((id: string) => void) | undefined;
let leaveMode: (() => Promise<unknown>) | undefined;
const gameFront = new GameFront({
  windows: pids => topWindows(pids).filter(w => !secondWindow || !isSecond(secondWindow, w.title)),
  foreground: foregroundPid,
  self: process.pid,
  steam: steamPids,
  top: on => {
    if (!win || win.isDestroyed()) return;
    win.setAlwaysOnTop(on, on ? 'pop-up-menu' : 'normal');
    if (on) win.moveTop();
    // Ao deixar de ficar por cima, o Windows ainda desenha o launcher sobre a janela que está em uso.
    else if (foregroundPid() && foregroundPid() !== process.pid) placeBehind(ownWindow(), foregroundWindow());
  },
  focusSelf: () => { if (win && !win.isDestroyed()) win.focus(); },
  focus: hwnd => frontWindow(hwnd),
  behind: hwnd => { if (win && !win.isDestroyed()) placeBehind(ownWindow(), hwnd); },
  yield: () => { if (win && !win.isDestroyed()) win.minimize(); },
  now: () => Date.now(),
});
const steamGamePids = (appId: number) => {
  const dir = installed.get(appId);
  return new Set(dir ? processFiles(file => insideGame(dir, file)).map(p => p.pid) : []);
};
// v1.3: jogo congelado enquanto o menu do botão Home (ou o launcher aberto por ele) está na frente.
let gameFreeze: GameFreeze | undefined;
/** O usuário foi ao launcher pelo menu: o jogo fica parado até o launcher perder o foco. */
let parked = false;
function endGameWindow(front = true) {
  parked = false;
  gameFreeze?.thaw();
  // Ao trocar de jogo, o fim do anterior não interrompe a abertura do novo.
  if (front) gameFront.end();
}
/** Abre a Steam em segundo plano. Com um jogo, a própria Steam o inicia ao terminar de abrir. */
function startSteamSilently(appId?: number) {
  if (!steamDir || captureDir || safeMode || steamPids().size) return false;
  try {
    const child = spawnProcess(path.join(steamDir, 'steam.exe'), ['-silent', ...(appId ? ['steam://rungameid/' + appId] : [])],
      { shell: false, detached: true, stdio: 'ignore', windowsHide: false });
    child.once('error', () => {});
    child.unref();
    return true;
  } catch { return false; }
}

async function launch(appId: number) {
  if (session && (!session.running || session.appId === appId)) throw new Error('Já existe um jogo em execução ou iniciando.');
  const previous = session;
  session = { appId, running: false };
  try {
    // Durante a abertura, janelas passivas da Steam são minimizadas sem roubar o foco.
    if (!captureDir && !safeMode) {
      endGameWindow();
      steamQuiet.watch(90_000);
      gameFront.begin(() => steamGamePids(appId), catalog.settings.launchOnTop);
    }
    hdrBefore?.('steam:' + appId);
    if (!startSteamSilently(appId)) await shell.openExternal(`steam://rungameid/${appId}`);
    watchGame(appId);
  } catch {
    session = null;
    gameFront.end();
    if (previous) watchGame(previous.appId, true);
    throw new Error('Não foi possível iniciar pela Steam.');
  }
}

function watchGame(appId: number, seen = false) {
  const current = { appId, running: seen };
  session = current;
  const started = Date.now();
  if (seen && playing?.appId !== appId) playing = { appId, player: steamId64, start: started, partial: true };
  sendState({ appId, phase: seen ? 'running' : 'launching' });

  async function poll() {
    const running = await getRunningAppId();
    if (session !== current) return;
    // Ao abrir outro jogo, continuar medindo o anterior até a troca ou duas ausências.
    const now = Date.now();
    const absent = playing && running !== null && running !== playing.appId;
    const stopped = absent && playing?.missingSince !== undefined;
    if (playing) {
      if (playing.awaitingConfirmation && running === playing.appId) {
        playing.start = now;
        playing.awaitingConfirmation = false;
      }
      if (!absent) playing.missingSince = undefined;
      else playing.missingSince ??= now;
      if (!current.running && (stopped || (running === appId && absent))) {
        const previous = playing.appId;
        const saved = await finishSession();
        if (session !== current) return;
        sendState({ appId: previous, phase: 'stopped', historyFailed: !saved, hoursUpdated: false });
      }
    }
    if (running === appId && !current.running) {
      playing ??= { appId, player: steamId64, start: now };
      current.running = true;
      sendState({ appId, phase: 'running' });
    }
    if (!current.running && Date.now() - started > 120_000) {
      session = null;
      sendState({ appId, phase: 'stopped' });
      if (playing) watchGame(playing.appId, true);
    } else if (current.running && stopped) {
      const saved = await finishSession();
      // Esperar um scan anterior para ler as horas após o fechamento.
      await refreshing;
      const updated = await refreshLibrary();
      if (session !== current) return;
      session = null;
      win?.webContents.send('library:updated', updated);
      sendState({ appId, phase: 'stopped', historyFailed: !saved, hoursUpdated: !!updated.hasHistory && !updated.error });
      if (updated.runningAppId) {
        watchGame(updated.runningAppId, true);
      } else if (catalog.settings.returnAfterGame) {
        if (win?.isMinimized()) win.restore();
        win?.show();
        win?.focus();
      }
    } else {
      setTimeout(poll, 2500);
    }
  }
  setTimeout(poll, 2500);
}

function createWindow() {
  const capture = !!captureDir;
  const fullscreen = !capture && (consoleStartup || (catalog.fullscreen ?? !windowed));
  win = new BrowserWindow({
    // CAPTURE_PORTRAIT=1: capturas em retrato (1080×1920) para conferir o layout estreito
    width: capture ? (process.env.CAPTURE_PORTRAIT ? 1080 : 1920) : 1600,
    height: capture ? (process.env.CAPTURE_PORTRAIT ? 1920 : 1080) : 900,
    useContentSize: true,
    fullscreen,
    frame: !capture,
    backgroundColor: '#07090d',
    show: false,
    autoHideMenuBar: true,
    // Instalado, o ícone vem do próprio executável.
    icon: app.isPackaged ? undefined : path.join(__dirname, '../../build/icon.ico'),
    title: 'Launcher',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      additionalArguments: safeMode ? ['--launcher-safe-session'] : [],
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
      offscreen: capture,
    },
  });

  win.on('closed', () => { win = null; unwatch(); });
  const unwatch = watchInterface(win, { active: () => !!consoleMode?.desktopless, quit: () => { consoleMode?.failed(); app.quit(); }, log: text => void logs.write(text),
    playing: () => playingNow(), ask: () => win!.webContents.executeJavaScript('1') });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== rendererURL) e.preventDefault();
  });
  if (!capture) win.once('ready-to-show', () => {
    if (!win) return;
    win.show();
    const check = () => { void checkPlayer(); };
    win.on('focus', check);
    const timer = setInterval(check, 10000);
    win.once('closed', () => clearInterval(timer));
  });

  if (devUrl) win.loadURL(devUrl);
  else win.loadFile(rendererFile);

  if (capture) runCapture(captureDir!);
}

/** Modo de verificação: navega pelas telas e salva capturas PNG. */
function runCapture(dir: string) {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  win!.webContents.once('did-finish-load', async () => {
    await fs.mkdir(dir, { recursive: true });
    // Janela offscreen nunca recebe foco: emula para o :focus aparecer
    win!.webContents.debugger.attach('1.3');
    const cdp = win!.webContents.debugger;
    await cdp.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    // O Windows limita o tamanho da janela à área do monitor. A área de captura usa a dimensão pedida mesmo assim.
    const width = process.env.CAPTURE_PORTRAIT ? 1080 : 1920;
    const height = process.env.CAPTURE_PORTRAIT ? 1920 : 1080;
    await cdp.sendCommand('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    if (benchmark) {
      try {
        await measureCapture(win!, {
          pc: pcFixture!, retro: retroFixture, cycles: process.env.CAPTURE_CYCLES === '1',
          started: Number(process.env.CAPTURE_STARTED),
          overlay: () => overlay,
          showHud: () => hud?.sync(),
          hideHud: () => hud?.close(),
        });
        app.quit();
      } catch (error) { console.error(error); app.exit(1); }
      return;
    }
    await wait(4000);
    // Carregar a biblioteca pode demorar. Espera a primeira tela antes de despachar o roteiro.
    const hasScreen = () => win!.webContents.executeJavaScript("!!window.__debug?.go && !!document.querySelector('.app')");
    for (let attempt = 0; attempt < 100 && !await hasScreen(); attempt++) await wait(200);
    if (!await hasScreen()) { console.error('A interface não terminou de carregar para a captura.'); app.exit(1); return; }
    const steps = (process.env.CAPTURE_STEPS ?? 'home,home-move,library,game,retro').split(',');
    for (const step of steps) {
      if (!validCaptureStep(step)) {
        console.error('Nome de passo de captura inválido.');
        app.exit(1);
        return;
      }
      // Exercita a própria janela de pause, isolada das ações do sistema.
      if (step === 'hud') {
        hud!.sync();
        const contents = hud!.contents!;
        await new Promise<void>(resolve=>contents.once('did-finish-load',()=>resolve()));
        await wait(1500);
        await fs.writeFile(path.join(dir,'hud.png'),(await contents.capturePage()).toPNG());
        console.log('[capture] hud');
        hud!.close();
        continue;
      }
      if (['pause','pause-confirm-close','keyboard-external','mouse-indicator'].includes(step)) {
        const menu = overlay!;
        menu.toggle();
        const contents = menu.window!.webContents;
        const loaded = new Promise<void>(resolve => contents.once('did-finish-load', () => resolve()));
        const debug = contents.debugger;
        debug.attach('1.3');
        await debug.sendCommand('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
        await debug.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
        await loaded;
        await wait(1300);
        if (step === 'pause-confirm-close') {
          await contents.executeJavaScript('document.querySelector("[data-nav-key=pause-close]").click()');
          await wait(350);
        }
        if(step==='keyboard-external'||step==='mouse-indicator'){
          const id=step==='keyboard-external'?'keyboard':'mouse';
          await contents.executeJavaScript('document.querySelector("[data-nav-key=pause-'+id+']").click()');
          await wait(350);
          if(!await contents.executeJavaScript('!!document.querySelector(".external-input")'))throw Error('Modo externo ausente');
        }
        const key = await contents.executeJavaScript('document.activeElement.dataset.navKey');
        if (step.startsWith('pause') && key !== (step === 'pause' ? 'pause-resume' : 'pause-cancel')) {
          console.error('Foco incorreto no pause.', key);
          app.exit(1);
          return;
        }
        const shot = await debug.sendCommand('Page.captureScreenshot', {
          format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 },
        });
        await fs.writeFile(path.join(dir, step + '.png'), Buffer.from(shot.data, 'base64'));
        console.log('[capture]', step, key);
        menu.dismiss();
        continue;
      }
      const checkGrid = simulated && step === 'library-refresh';
      const scroll = () => win!.webContents.executeJavaScript("document.querySelector('.library')?.scrollTop");
      const top = checkGrid && await scroll();
      const before = await win!.webContents.executeJavaScript('document.activeElement?.dataset?.navKey ?? null');
      if(step==='quick-wireless'){
        await win!.webContents.executeJavaScript("void document.querySelector('.wireless-confirm[open] [data-nav-key=wireless-cancel]')?.click()");
        await wait(180);
      }
      await win!.webContents.executeJavaScript(`window.__debug?.go(${JSON.stringify(step)})`);
      if(step==='wireless-password'||step==='wireless-forget'||step==='quick-wireless'){
        const contents=win!.webContents;
        const click=(key:string)=>contents.executeJavaScript(`(() => {
          const button=document.querySelector(${JSON.stringify((step==='quick-wireless'?'.quick-drawer ':'')+'[data-nav-key='+key+']')});
          if(!button||button.disabled)return false;
          button.click();return true;
        })()`);
        const next=step==='wireless-password'?'wireless-join-1':step==='wireless-forget'?'wireless-saved':'wireless-refresh';
        let ready=await click(next);
        for(let i=0;i<30&&!ready;i++){await wait(100);ready=await click(next);}
        await wait(250);
        if(step==='wireless-password'){
          ready=await click('wireless-password');
          await wait(150);
          // Dados de demonstração só permitem conferir o visor mascarado.
          if(ready)for(let i=0;i<4;i++)await click('key-0');
        }
        if(step==='wireless-forget')ready=await click('wireless-forget-0');
        if(step==='quick-wireless'){
          ready=await contents.executeJavaScript(`(() => {
            const button=document.querySelector('.quick-drawer [data-nav-key=wireless-join-0]');
            if(!button)return false;
            button.focus({preventScroll:true});
            const drawer=button.closest('.quick-drawer');
            const item=button.closest('.system-layout-item');
            if(item){
              item.parentElement.style.display='flex';
              item.parentElement.style.flexDirection='column';
              item.style.order='-1';
            }
            drawer.scrollTop=0;
            return true;
          })()`);
        }
        if(!ready){console.error('O roteiro de rede não abriu a tela esperada.');app.exit(1);return;}
      }
      // Navega pelos controles reais. Nunca confirma a remoção durante uma captura.
      if(step==='recap-monthly'||step==='recap-yearly'){
        // Aguarda o cálculo para abrir o cartão pelo mesmo controle da interface.
        const key=step==='recap-monthly'?'stats-monthly':'stats-yearly';
        let ready=false;
        for(let i=0;i<40&&!ready;i++){
          ready=await win!.webContents.executeJavaScript(`(()=>{const b=document.querySelector('[data-nav-key=${key}]');if(!b)return false;b.focus();b.click();return true;})()`);
          if(!ready)await wait(100);
        }
        if(!ready)throw new Error('Retrospectiva indisponível para a captura.');
      }
      if (step.startsWith('updates-')) {
        let found = false;
        for (let attempt = 0; attempt < 20; attempt++) {
          found = await win!.webContents.executeJavaScript(`(() => {
            const button = document.querySelector('[data-nav-key="update-hub"]');
            if (!button) return false;
            button.focus({preventScroll:true}); button.scrollIntoView({block:'center',behavior:'instant'});
            if (${step === 'updates-confirm'}) button.click();
            return true;
          })()`);
          if (found) break;
          await wait(100);
        }
        if (!found) { console.error('Os controles de atualização não apareceram.'); app.exit(1); return; }
      }
      if (step.startsWith('maintenance-') || step === 'safe-retro') {
        // Aguarda o catálogo Retrô ou a GPU antes de registrar o estado da tela.
        const marker = step === 'safe-retro' ? '!!document.querySelector(".safe-banner") && !!document.querySelector(".retro-grid") && !window.Museum' :
          '!!document.querySelector(".maintenance dl")';
        let ready = false;
        for (let attempt = 0; attempt < 60 && !ready; attempt++) {
          ready = await win!.webContents.executeJavaScript(marker);
          if (!ready) await wait(100);
        }
        if (!ready) { console.error('A tela de manutenção ou a lista segura não abriu.'); app.exit(1); return; }
        if (step === 'maintenance-restore') {
          await win!.webContents.executeJavaScript('document.querySelector("[data-nav-key=defaults-retro]")?.click()');
          for (let attempt = 0; attempt < 30; attempt++) {
            if (await win!.webContents.executeJavaScript('document.activeElement?.dataset.navKey === "defaults-cancel"')) break;
            await wait(100);
          }
        }
      }
      if (pcFixture && step === 'retro') {
        for (let attempt = 0; attempt < 120; attempt++) {
          if (await win!.webContents.executeJavaScript('!!document.querySelector("#museum canvas.on")')) break;
          await wait(100);
        }
        if (!await win!.webContents.executeJavaScript('!!document.querySelector("#museum canvas.on")')) {
          console.error('A estante sintética não ficou visível.'); app.exit(1); return;
        }
      }
      if(['backup-main','backup-review','mods-game','mods-quick'].includes(step)){
        // As capturas usam botões e dados de demonstração. Nenhum diálogo nativo é aberto.
        const key=step==='backup-main'?'backup-export':step==='backup-review'?'backup-import':
          step==='mods-game'?'game-mod-sync':'quick-mod-sync';
        let ready=false;
        for(let i=0;i<50&&!ready;i++){
          ready=await win!.webContents.executeJavaScript(`(()=>{const b=document.querySelector('[data-nav-key=${key}]');if(!b)return false;
            b.focus({preventScroll:true});b.scrollIntoView({block:'center',behavior:'instant'});
            if(${step==='backup-review'})b.click();return true;})()`);
          if(!ready)await wait(100);
        }
        if(!ready)throw new Error('Controle de backup ou integração indisponível na captura.');
      }
      if(step==='stores-settings'){
        // Centraliza as opções depois que o restante das Configurações se ajusta.
        await wait(600);
        await win!.webContents.executeJavaScript("document.querySelector('[aria-label=Contas]')?.scrollIntoView({block:'center',behavior:'instant'})");
      }
      if(step.startsWith('storage-')){
        const click=async(key:string)=>{
          const query="document.querySelector('[data-nav-key="+key+"]')";
          for(let i=0;i<50;i++){
            if(await win!.webContents.executeJavaScript("(()=>{const b="+query+";if(!b||b.disabled)return false;b.focus();b.click();return true;})()")){
              await wait(200);return;
            }
            await wait(100);
          }
          throw new Error('Controle de armazenamento indisponível: '+key);
        };
        await wait(250);
        if(step==='storage-steam'||step==='storage-uninstall')await click('storage-steam');
        if(step==='storage-uninstall')await click('storage-game-0');
        if(step==='storage-backups')await click('storage-backups');
        if(step==='storage-captures'||step==='storage-confirm'){
          await click('storage-captures');await click('storage-shot-0-0');await click('storage-shot-0-1');
          if(step==='storage-confirm')await click('storage-trash');
        }
      }
      if (step === 'system-confirm-display' || step === 'system-trial') {
        // O roteiro confirma somente a implementação simulada do modo captura.
        const contents=win!.webContents;
        const ready=()=>contents.executeJavaScript("document.querySelector('[data-nav-key=system-rate]')?.disabled===false");
        for(let i=0;i<30&&!await ready();i++)await wait(100);
        if(!await ready()){console.error('A tela simulada não ficou disponível.');app.exit(1);return;}
        await contents.executeJavaScript("document.querySelector('[data-nav-key=system-rate]').click()");
        await wait(150);
        await contents.executeJavaScript("document.querySelector('[data-nav-key=system-apply-mode]').click()");
        await wait(300);
        if(step==='system-trial')await contents.executeJavaScript("document.querySelector('[data-nav-key=system-confirm]').click()");
      }
      await wait(step==='system-trial'?500:2200);
      if(step==='system-trial'||step==='system-confirm-display') {
        const expected=step==='system-trial'?'system-revert':'system-cancel';
        if(await win!.webContents.executeJavaScript('document.activeElement.dataset.navKey')!==expected){
          console.error('A confirmação de tela não abriu com o foco certo.');
          app.exit(1);return;
        }
      }
      if (step === 'quick-panel-settings' &&
          !await win!.webContents.executeJavaScript("!!document.querySelector('.quick-settings')")) {
        console.error('As configurações do painel não abriram.');
        app.exit(1);
        return;
      }
      if(step==='system-energy'){
        const contents=win!.webContents;
        // Encerra a prévia de demonstração antes de fotografar os planos de energia.
        await contents.executeJavaScript("void document.querySelector('[data-nav-key=system-revert]')?.click()");
        await wait(250);
        const found=await contents.executeJavaScript(`(() => {
          const row=document.querySelector('[data-nav-key=system-plan]');
          if(!row || row.disabled || document.querySelector('.system-confirm[open]'))return false;
          row.click();row.focus({preventScroll:true});row.scrollIntoView({block:'center'});
          return true;
        })()`);
        if(!found){console.error('Os planos de demonstração não abriram.');app.exit(1);return;}
        await wait(200);
      }
      if(step==='quick-system'){
        const found=await win!.webContents.executeJavaScript(`(() => {
          const button=document.querySelector('.quick-drawer [data-nav-key=system-mode]');
          if(!button)return false;
          button.focus({preventScroll:true});button.scrollIntoView({block:'center'});
          return true;
        })()`);
        if(!found){console.error('Os módulos de Sistema não abriram no painel.');app.exit(1);return;}
        await wait(200);
      }
      const after = await win!.webContents.executeJavaScript('document.activeElement?.dataset?.navKey ?? null');
      const controls = step === 'game-controls' || step === 'retro-controls';
      if (controls && after !== 'gc-mouseOnPause') {
        console.error('A captura não alcançou os ajustes do controle.'); app.exit(1); return;
      }
      if (step === 'updates-confirm' && after !== 'update-cancel') {
        console.error('A confirmação de atualização não focou Cancelar.'); app.exit(1); return;
      }
      if (step === 'maintenance-restore' && after !== 'defaults-cancel') {
        console.error('A confirmação de restauração não focou Cancelar.'); app.exit(1); return;
      }
      if (checkGrid && (!before || before !== after || top === undefined || top !== await scroll())) {
        console.error('A atualização alterou o foco ou a rolagem da Biblioteca.');
        app.exit(1);
        return;
      }
      if (simulated) {
        const cards = await win!.webContents.executeJavaScript("document.querySelectorAll('.grid .card').length");
        console.log(`[capture] ${cards} cards da grade no DOM / ${simulated.library.games.length} jogos`);
      }
      console.log(`[capture] ${step}: ${before} -> ${after}`);
      const screenshot = await cdp.sendCommand('Page.captureScreenshot', {
        // Preserva a rolagem até os ajustes, que ficam abaixo do trailer no PC.
        format: 'png', captureBeyondViewport: !controls, clip: { x: 0, y: 0, width, height, scale: 1 },
      });
      await fs.writeFile(path.join(dir, `${step}.png`), Buffer.from(screenshot.data, 'base64'));
    }
    app.quit();
  });
}

// As capturas usam a mesma agregação com partidas fictícias em dias e meses diferentes.
function previewStatistics():StatisticsReport {
  const now=Date.now(),today=new Date(now);
  const sample=(offset:number,hours:number)=>{
    const start=+new Date(today.getFullYear(),today.getMonth(),today.getDate()-offset,13);
    return {start,end:start+hours*3600000};
  };
  const games:StatGame[]=[
    {id:'steam:42',title:'Jardim Estelar',platform:'Steam',retro:false,favorite:true,progress:'beaten',
      steamMinutes:2870,franchise:'Jardins do Vale',sessions:[sample(1,3),sample(2,2),sample(6,4),sample(12,5),sample(39,2)]},
    {id:'epic:orbit',title:'Órbita Perdida',platform:'Epic Games',retro:false,progress:'abandoned',sessions:[sample(3,2),sample(9,1),sample(57,3)]},
    {id:'gog:1',title:'As Torres do Norte',platform:'GOG',retro:false,progress:'none',sessions:[]},
    {id:'r123456789abc',title:'Cavaleiro de Bronze',platform:'Super Nintendo',retro:true,
      genre:'Aventura',studio:'Estúdio Vale',sessions:[sample(1,2),sample(4,3),sample(7,4),sample(38,5),sample(51,2),sample(77,1)]},
  ];
  // Janeiro ainda pode não ter dois meses observados. Gera duas datas do ano anterior para a captura anual.
  const priorYear=today.getFullYear()-1;
  for(const month of [6,8]){
    const start=+new Date(priorYear,month,4,15);
    games[0].sessions=[...games[0].sessions,{start,end:start+7200000}];
  }
  return {...calculateStatistics(games,now),achievements:{steam:{unlocked:23,total:40,games:2},retro:{unlocked:8,total:15,games:1}}};
}

async function start() {
  await app.whenReady();
  void logs.write(safeMode ? 'Launcher iniciado em modo seguro.' : 'Launcher iniciado.');
  catalog = new CatalogStore(app.getPath('userData'));
  await catalog.load();
  // GameModeHub (v1.1): escolhas da instalação ou de "Mudar as escolhas", aplicadas uma vez ao perfil principal.
  let hubStartup: boolean | undefined;
  if (!captureDir && !smoke && profiles.activeId === MAIN_PROFILE && !catalog.snapshot().readOnly) {
    try {
      const hub = await consumeHubSetup(profiles.base);
      if (hub) {
        await catalog.saveSettings(hub.settings);
        await catalog.saveHubSuggestions({ romFolder: hub.romFolder, importBackup: hub.importBackup });
        if (hub.todo) await catalog.saveHubTodo(hub.todo);
        hubStartup = hub.startup;
        void logs.write('Escolhas do GameModeHub aplicadas.');
      }
    } catch { void logs.write('Escolhas do GameModeHub ignoradas.'); }
  }
  if (smoke) {
    if (await fs.lstat(path.join(app.getPath('userData'), 'catalog.json')).catch(() => undefined)) { app.exit(1); return; }
    await catalog.saveSettings({});
    app.quit();
    return;
  }

  if (simulated && !pcFixture) {
    const id = simulated.library.games[0].appId;
    await catalog.saveJournal(id, { rating: 4, checkpoint: 'Cheguei ao nível 40 das minas.',
      objectives: 'Melhorar a picareta e terminar a estufa.',
      guides: [{ title: 'Calendário de plantio', url: 'https://example.org/plantio' }] });
    for (const minutes of [315, 289, 261, 227, 190, 153, 108, 82, 46, 35]) {
      const end = Date.now() - minutes * 3600000;
      await catalog.recordSession(id, { steamId64: steamId64!, start: end - minutes * 60000, end, durationMs: minutes * 60000, partial: minutes === 46 });
    }
  }
  images = new ImageService(null, path.join(app.getPath('userData'), 'imgcache'), () => avatarPath);
  if (!captureDir) {
    const data = app.getPath('userData');
    const library = async () => {
      if (refreshing) await refreshing;
      win?.webContents.send('library:updated', previewLibrary() ?? await refreshLibrary());
    };
    // Testes de interface não consultam a loja da Steam nem leem o Menu Iniciar de quem roda a suíte.
    const isolated = process.env.SAVE_HOME_SANDBOX ? data : null;
    ownedStores = new OwnedStores(isolated ? path.join(isolated, 'ProgramData') : process.env.ProgramData, data, epicHome());
    localGames = new LocalGames({
      dir: data,
      menus: isolated ? [path.join(isolated, 'Menu')] : [path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
        path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'), app.getPath('desktop'),
        path.join(process.env.PUBLIC ?? 'C:\\Users\\Public', 'Desktop')],
      shared: () => [...(['home', 'desktop', 'downloads', 'documents', 'appData', 'temp'] as const).map(p => app.getPath(p)), process.env.LOCALAPPDATA ?? '',
        process.env.ProgramFiles ?? '', process.env['ProgramFiles(x86)'] ?? '', process.env.SystemRoot ?? '', path.join(process.env.SystemRoot ?? '', 'System32')].filter(Boolean),
      known: () => [process.env.SystemRoot, steamDir, path.dirname(app.getPath('exe')), ...installed.values(),
        ...[...installations.values()].filter(e => e.store !== 'local').map(e => e.dir), ...catalog.retro.emulators.map(e => e.exe),
        ...catalog.retro.games.filter(g => g.kind !== 'rom').map(g => g.path)].filter((d): d is string => !!d),
      readShortcut: file => shell.readShortcutLink(file),
      changed: () => void library().catch(() => {}),
    });
    storeArt = new StoreArt({ file: path.join(data, 'store-art.json'), cache: images.cache, online: !isolated && !safeMode, changed: () => void library().catch(() => {}),
      local: id => localGames?.coverFile(id), remote: id => storeOwned.get(id)?.cover });
  }
  const preview = captureDir && process.env.CAPTURE_REAL !== '1' && process.env.CAPTURE_GRID === '1';
  const grid = new GridArt(catalog, images.cache, preview ? captureGridSource(images) : undefined);
  // Descobre a Steam já na abertura: as capas do catálogo salvo pedem imagens antes do primeiro scan.
  discovery = pcFixture ? Promise.resolve(null) : findSteamPath().then((p) => { images.setSteamPath(p); return p; }, () => null);
  void discovery.then(dir => {
    steamDir = dir;
    // Opção "Abrir a Steam em segundo plano com o launcher" (desligada por padrão).
    if (dir && catalog.settings.steamSilentStart && startSteamSilently()) steamQuiet.watch(60_000);
  });
  // GameModeSync minimizado junto com o launcher: é ele que confere e envia os saves.
  if (!captureDir && !safeMode && catalog.settings.syncStart && catalog.modApps.sync) void openModApp(catalog.modApps, 'sync', undefined, true).catch(() => {});
  // Confirmar o proprietário antes de mostrar as horas do catálogo na abertura.
  if (!simulated && catalog.snapshot().library?.steamId64) {
    const root = await discovery;
    if (root) setPlayer((await currentUser(root, profiles.steam))?.steamId64 ?? null);
  }
  captures = new Captures(catalog, path.join(app.getPath('userData'), 'capthumbs'),
    id => (simulated?.library ?? catalog.snapshot().library)?.games.find(g => g.appId === id)?.name,
    async () => {
      const s = catalog.settings;
      if (safeMode) {
        win?.webContents.send('capture:done');
        return { on: false, volume: 0, pack: 'default', file: null };
      }
      const own = s.soundPack.startsWith('user-') ? await sounds.file(s.soundPack, 'capture') : null;
      win?.webContents.send('capture:done');
      return { on: s.sound, volume: s.volume, pack: s.soundPack, file: own ? 'data:' + own.type + ';base64,' + own.bytes.toString('base64') : null };
    });
  if (storeDemo) await catalog.saveSettings({epicLibrary:true,gogLibrary:true});
  if (!pcFixture && captureDir && process.env.CAPTURE_REAL !== '1') await seedCaptures(captures);
  if (retroFixture) await catalog.saveRetroGames(captureRetroLibrary(path.join(app.getPath('userData'), 'roms-ficticias')));
  else if ((!pcFixture || process.env.CAPTURE_CYCLES === '1') && captureDir && process.env.CAPTURE_REAL !== '1') await seedRetro();
  const sounds = new SoundPacks(catalog, path.join(app.getPath('userData'), 'sounds'));
  const music = new Music(catalog, path.join(app.getPath('userData'), 'sounds'));
  const libraryVideos = new LibraryVideos(path.join(app.getPath('userData'), 'library-video.json'), () => catalog.snapshot().readOnly);
  const libraryPhotos = new LibraryPhotos(path.join(app.getPath('userData'), 'library-photo.json'), () => catalog.snapshot().readOnly);
  const consoleSounds = new ConsoleSounds(catalog, path.join(app.getPath('userData'), 'sounds', 'consoles'));
  const screenArt = new ScreenArt(path.join(app.getPath('userData'), 'fundos'));
  const avatars = new AvatarStore(catalog, path.join(app.getPath('userData'), 'avatar'));
  // O hash usa leitura em blocos e cede a fila enquanto há uma partida.
  let runningRetro: RetroLauncher | undefined;
  let releases = new Releases();
  let hashNotice: ReturnType<typeof setTimeout> | undefined;
  const hashes = new RetroHashes(path.join(app.getPath('userData'), 'retro-hashes.json'),
    () => !!session || !!externalRunning || !!runningRetro?.runningId, () => {
      hashNotice ??= setTimeout(() => {
        hashNotice = undefined;
        win?.webContents.send('retro:changed');
      }, 500).unref();
    });
  const art = new RetroArtStore(catalog, path.join(app.getPath('userData'), 'retroart'));
  const manuals = new RetroManuals(catalog);
  // Motor de artes (v1.3). Nos testes e nas capturas ele nunca acessa a rede: usa respostas de um arquivo local.
  const isolated = !!captureDir || process.env.UI_PROFILE === app.getPath('userData');
  let artNotice: ReturnType<typeof setTimeout> | undefined;
  const boxArt = new BoxArt(path.join(app.getPath('userData'), 'boxart'), {
    catalog, art, playing: () => !!session || !!externalRunning || !!runningRetro?.runningId,
    auto: () => catalog.settings.retroAutoArt && !safeMode && !isolated && !catalog.snapshot().readOnly,
    // Uma rodada grande guarda várias imagens por segundo: a estante é avisada no máximo a cada segundo e meio.
    changed: () => { artNotice ??= setTimeout(() => { artNotice = undefined; win?.webContents.send('retro:changed'); }, 1500).unref(); },
    shrink: (bytes, w, h) => {
      const scale = Math.min(1, 1280 / Math.max(w, h));
      const image = nativeImage.createFromBuffer(bytes);
      if (image.isEmpty()) return bytes;
      const small = scale < 1 ? image.resize({ width: Math.round(w * scale), height: Math.round(h * scale), quality: 'best' }) : image;
      // PNG pode ter transparência (cartuchos e logos recortados).
      return bytes[0] === 0x89 ? small.toPNG() : small.toJPEG(88);
    },
    crop: (bytes, from, to) => {
      const image = nativeImage.createFromBuffer(bytes), { width, height } = image.getSize();
      return image.crop({ x: Math.round(width * from), y: 0, width: Math.max(1, Math.round(width * (to - from))), height }).toJPEG(90);
    },
    fetch: async (url, init) => {
      if (!isolated) return net.fetch(url, init);
      const sample = process.env.BOXART_FIXTURE;
      if (!sample) throw new Error('Rede desligada nos testes.');
      if (url.startsWith('https://api.github.com/')) return Response.json({ tree: (process.env.BOXART_NAMES ?? '').split('|').map(n => ({ path: n + '.png' })) });
      if (/^https:\/\/(raw\.githubusercontent|images\.launchbox-app)\.com\//.test(url)) return new Response(new Uint8Array(await fs.readFile(sample)));
      throw new Error('Rede desligada nos testes.');
    },
  });
  // Fundos dos jogos do PC (v1.8). Nos testes, a imagem vem de BOXART_FIXTURE.
  const picture = (bytes: Buffer) => { const image = nativeImage.createFromBuffer(bytes); return image.isEmpty() ? null : image; };
  backdrops = captureDir || pcFixture ? undefined : new Backdrops(path.join(app.getPath('userData'), 'fundos-pc'), {
    base: download => boxArt.pcBase(download && !isolated && !safeMode),
    fetch: async (url, init) => {
      if (!isolated) return net.fetch(url, init);
      if (!process.env.BOXART_FIXTURE || !url.startsWith('https://images.launchbox-app.com/')) throw new Error('Rede desligada nos testes.');
      return new Response(new Uint8Array(await fs.readFile(process.env.BOXART_FIXTURE)));
    },
    steam: async appId => { await discovery; const res = await images.handle(new Request(`gameimg://steam/${appId}/hero`)); return res.ok ? Buffer.from(await res.arrayBuffer()) : null; },
    // O mesmo corte da tela: 16:9, preso no alto e no meio.
    sample: bytes => {
      const image = picture(bytes);
      if (!image) return null;
      const { width, height } = image.getSize(), w = Math.min(width, Math.round(height * 16 / 9)), h = Math.min(height, Math.round(width * 9 / 16));
      const small = image.crop({ x: Math.round((width - w) / 2), y: 0, width: w, height: h }).resize({ width: 128, height: 72, quality: 'good' });
      return { pixels: small.toBitmap(), w: 128, h: 72, height };
    },
    shrink: (bytes, width) => {
      const image = picture(bytes);
      if (!image) throw new Error('Imagem inválida.');
      return (image.getSize().width > width ? image.resize({ width, quality: 'best' }) : image).toJPEG(88);
    },
    auto: () => catalog.settings.pcAutoArt && !safeMode && !isolated && !catalog.snapshot().readOnly,
    playing: () => !!session || !!externalRunning || !!runningRetro?.runningId,
    chosen: game => game.source === 'steam' && !!catalog.selection(game.appId, 'hero'),
    changed: () => void Promise.resolve(refreshing).then(refreshLibrary).then(l => win?.webContents.send('library:updated', l)).catch(() => {}),
  });
  app.once('will-quit', () => backdrops?.stop());
  const pcGame = async (id: unknown): Promise<Game> => {
    await refreshing;
    const steam = catalog.snapshot().library?.games.find(g => g.id === id);
    if (steam) return steam;
    const other = externalGames().find(g => g.id === id);
    if (!other) throw new Error('Jogo inválido.');
    return other;
  };
  const robot = () => { if (!backdrops) throw new Error('Indisponível.'); if (catalog.snapshot().readOnly) throw new Error('Catálogo em somente leitura.'); return backdrops; };
  handle('backdrop:options', async (_, id, query) => robot().options(await pcGame(id), query));
  const chose = async (game: Game) => { if (game.source === 'steam' && catalog.selection(game.appId, 'hero')) await catalog.saveArt(game.appId, 'hero', null); };
  handle('backdrop:pick', async (_, id, token) => { const game = await pcGame(id); await robot().pick(game, token); await chose(game); });
  handle('backdrop:own', async (_, id) => {
    const game = await pcGame(id), store = robot();
    const file = isolated ? process.env.RETRO_ART_TEST_FILE : (await dialog.showOpenDialog(win!, { title: 'Escolher fundo', properties: ['openFile', 'dontAddToRecent'], filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] })).filePaths[0];
    if (!file) return false;
    if ((await fs.stat(file)).size > 25 * 1024 ** 2) throw new Error('A imagem passa de 25 MB.');
    await store.own(game, await fs.readFile(file)); await chose(game);
    return true;
  });
  // Informações dos jogos (v1.8). Nos testes, FACTS_FIXTURE responde no lugar do Wikidata e da Wikipédia.
  const facts = new GameFacts(path.join(app.getPath('userData'), 'boxart', 'informacoes.json'), {
    catalog, playing: () => !!session || !!externalRunning || !!runningRetro?.runningId,
    auto: () => catalog.settings.retroAutoArt && !safeMode && !isolated && !catalog.snapshot().readOnly,
    changed: () => win?.webContents.send('retro:changed'), gap: isolated ? 0 : undefined,
    fetch: async (url, init) => {
      if (!isolated) return net.fetch(url, init);
      const sample = process.env.FACTS_FIXTURE;
      if (!sample) throw new Error('Rede desligada nos testes.');
      const p = new URL(url).searchParams, all = JSON.parse(await fs.readFile(sample, 'utf8')) as Record<string, unknown>;
      return Response.json(all[p.get('list') ?? p.get('props') ?? p.get('prop') ?? ''] ?? {});
    },
  });
  handle('retro:facts', async (_, id) => {
    if (catalog.snapshot().readOnly) throw new Error('Catálogo em somente leitura.');
    return { result: await facts.one(id), state: await retro.state() };
  });
  handle('boxart:status', () => boxArt.status());
  handle('boxart:start', (_, mode) => { if (catalog.snapshot().readOnly) throw new Error('Catálogo em somente leitura.'); boxArt.start(mode); });
  handle('boxart:cancel', () => boxArt.cancel());
  handle('boxart:options', (_, id, kind, query) => boxArt.options(id, kind, query));
  handle('boxart:pick', async (_, id, kind, token) => { await boxArt.pick(id, kind, token); return retro.state(); });
  handle('boxart:complete', async (_, id) => {
    if (catalog.snapshot().readOnly) throw new Error('Catálogo em somente leitura.');
    return { saved: await boxArt.complete(id), state: await retro.state() };
  });
  // Revistas, guias e manuais (v1.4). Sem rede nos testes: READING_FIXTURE responde no lugar do Internet Archive.
  const reading = new Reading(path.join(app.getPath('userData'), 'reading'), {
    catalog, playing: () => !!session || !!externalRunning || !!runningRetro?.runningId,
    changed: () => win?.webContents.send('retro:changed'), trash: dir => shell.trashItem(dir),
    fetch: async (url, init) => {
      // O net.fetch do Electron cancela redirecionamentos manuais, e a leitura confere cada um deles.
      if (!isolated) return fetch(url, init);
      const sample = process.env.READING_FIXTURE;
      if (!sample) throw new Error('Rede desligada nos testes.');
      const fixture = JSON.parse(await fs.readFile(sample, 'utf8')) as { search: unknown; metadata: Record<string, unknown>; page: string };
      const { pathname } = new URL(url);
      if (pathname === '/advancedsearch.php') return Response.json(fixture.search);
      if (pathname.startsWith('/metadata/')) return Response.json(fixture.metadata[pathname.slice(10)] ?? {});
      const n = Number(/\/page\/n(\d+)_/.exec(pathname)?.[1]);
      // Um byte depois do fim da imagem basta para diferenciar as páginas.
      return new Response(Buffer.concat([Buffer.from(fixture.page, 'base64'), Buffer.from([n])]));
    },
  });
  const readingWrite = () => { if (safeMode || catalog.snapshot().readOnly) throw new Error('Catálogo em somente leitura.'); };
  handle('reading:list', () => reading.list());
  handle('reading:status', () => reading.status());
  handle('reading:search', (_, kind, query, page, portuguese) => reading.search(kind, query, page, portuguese));
  handle('reading:manuals', (_, id, query) => reading.manuals(id, query));
  handle('reading:start', (_, token) => { readingWrite(); return reading.start(token); });
  handle('reading:cancel', () => reading.cancel());
  handle('reading:page', (_, id, page) => { readingWrite(); return reading.page(id, page); });
  handle('reading:remove', (_, id) => { readingWrite(); return reading.remove(id); });
  const scraperFixture = !!captureDir && process.env.CAPTURE_REAL !== '1' && process.env.CAPTURE_SS === '1';
  const scraper = new ScreenScraper(path.join(app.getPath('userData'), 'screenscraper'), {
    catalog, art, hashes, changed: () => win?.webContents.send('retro:changed'),
    credentials: () => scraperFixture ? Promise.resolve({}) : readScreenCredentials(catalog),
    // A captura tem dados fictícios em memória e nunca acessa o provedor.
    transport: scraperFixture ? async target => {
      if (new URL(String(target)).pathname.endsWith('.png')) {
        const sample = await fs.readFile(path.join(app.getPath('userData'), 'retro-exemplo', 'Artes', 'covers', 'Cavaleiro de Bronze (USA).png'));
        return new Response(new Uint8Array(sample));
      }
      return Response.json({ response: { jeux: [
        { id: 91, noms: [{ text: 'Cavaleiro de Bronze', region: 'wor' }], dates: [{ text: '1994' }],
          medias: [{ type: 'box-2D', region: 'wor', url: 'https://media.screenscraper.fr/fixture.png' }] },
        { id: 92, noms: [{ text: 'Cavaleiro de Bronze II', region: 'wor' }], dates: [{ text: '1996' }] },
      ] } });
    } : undefined,
  });
  // Compartilha somente a promessa dos sufixos, sem descriptografar a cada atualização do progresso.
  let suffixes: ReturnType<typeof screenSuffixes> | undefined;
  handle('screen:status', async () => ({ ...await scraper.status(), fields: scraperFixture ? { devid: '••••' } :
    await (suffixes ??= screenSuffixes(catalog).catch(error => { suffixes = undefined; throw error; })) }));
  handle('screen:credentials', async (_, values) => {
    await saveScreenCredentials(catalog, values);
    suffixes = undefined;
    await scraper.credentialsChanged();
  });
  handle('screen:info', (_, id) => scraper.info(id));
  handle('screen:search', (_, id, query) => scraper.search(id, query));
  handle('screen:review', (_, id, choice) => scraper.review(id, choice));
  handle('screen:batch', (_, system) => scraper.start(system));
  handle('screen:cancel', () => scraper.cancelBatch());
  // Respostas demonstrativas somente no perfil descartável, sem usar credenciais ou rede reais.
  const raFixture = !!captureDir && process.env.CAPTURE_REAL !== '1' && process.env.CAPTURE_RA === '1';
  const ra = new RetroAchievements({
    root: path.join(app.getPath('userData'), 'retroachievements'), imageCache: images.cache,
    game: id => catalog.retro.games.find(g => g.id === id), playing: () => !!session || !!externalRunning || !!runningRetro?.runningId,
    credentials: () => raFixture ? Promise.resolve({ username: 'demo', key: '0'.repeat(32) }) : readRaCredentials(catalog),
    transport: raFixture ? async target => {
      const url = new URL(String(target));
      if (url.hostname === 'media.retroachievements.org') {
        const bytes = await fs.readFile(path.join(app.getPath('userData'), 'retro-exemplo', 'Artes', 'covers', 'Cavaleiro de Bronze (USA).png'));
        return new Response(new Uint8Array(bytes));
      }
      if (url.pathname.endsWith('API_GetGameList.php')) {
        const hash = createHash('md5').update('rom de exemplo Cavaleiro de Bronze (USA).sfc').digest('hex');
        return Response.json([{ ID: 91, ConsoleID: 3, Hashes: [hash] }]);
      }
      return Response.json({ ID: 91, ConsoleID: 3, NumAwardedToUserHardcore: 1, Achievements: {
        1: { Title: 'Pela primeira vez', Description: 'Atravesse a ponte da aldeia.', BadgeName: '91', DateEarned: '2025-01-01', DateEarnedHardcore: '2025-01-01' },
        2: { Title: 'Luz no caminho', Description: 'Encontre um farol no vale.', BadgeName: '92', DateEarned: '2025-01-01' },
        3: { Title: 'Além da torre', Description: 'Alcance o mirante ao anoitecer.', BadgeName: '93' },
      } });
    } : undefined,
  });
  handle('ra:username', () => raFixture ? { mask: '••••mo' } : raAccount(catalog));
  handle('ra:credentials', async (_, values) => {
    await saveRaCredentials(catalog, values);
    ra.accountChanged();
    win?.webContents.send('ra:changed');
    return raAccount(catalog);
  });
  handle('ra:progress', (_, id, refresh) => ra.forGame(id, refresh === true));
  // Troféus do RPCS3 (v1.2): lidos do emulador configurado no Retrô, só leitura.
  const trophies = new Rpcs3Trophies(() => {
    const emulators = catalog.retro.emulators;
    return (emulators.find(e => e.preset === 'rpcs3') ?? emulators.find(e => path.basename(e.exe).toLowerCase() === 'rpcs3.exe'))?.exe;
  }, message => void logs.write(message));
  trophyReader = trophies;
  // Pop-up de conquistas (v1.1). Só consulta durante a partida, com as chaves do usuário.
  const steamSchemas = new Map<number, unknown>();
  let trophySignature = '';
  let trophyList: { key: string; unlock: Unlock }[] | null = null;
  const popup = new AchievementPopup({
    corner: () => catalog.settings.achievementCorner,
    // "Não perturbe" tira só o som; o pop-up continua aparecendo.
    volume: () => catalog.settings.sound && !catalog.settings.doNotDisturb ? catalog.settings.volume / 100 : 0,
    icon: async url => {
      const response = await net.fetch(url);
      if (!response.ok) return undefined;
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > 512 * 1024) return undefined;
      const type = response.headers.get('content-type') ?? '';
      return /^image\/(png|jpeg|gif|webp)$/.test(type) ? 'data:' + type + ';base64,' + bytes.toString('base64') : undefined;
    },
  });
  const watcher = new AchievementWatcher({
    steam: async appId => {
      const key = await readSteamKey(catalog);
      if (!key || !steamId64) return null;
      if (!steamSchemas.has(appId)) steamSchemas.set(appId, await stats('GetSchemaForGame/v2', 'appid=' + appId, key));
      const player = await stats('GetPlayerAchievements/v1', 'appid=' + appId + '&steamid=' + steamId64, key);
      return parseSteamProgress(player, steamSchemas.get(appId), src => iconPath(appId, src));
    },
    retro: async () => {
      const credentials = await readRaCredentials(catalog);
      if (!credentials || !validRaKey(credentials.key)) return null;
      // Host e endpoint fixos; redirecionamento recusado antes de reenviar a chave.
      const url = new URL('https://retroachievements.org/API/API_GetUserRecentAchievements.php');
      url.search = new URLSearchParams({ u: credentials.username, m: '120', y: credentials.key }).toString();
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(12_000) });
      return parseRecent(JSON.parse((await raDownload(response, 256 * 1024)).toString()));
    },
    rpcs3: async () => {
      // Relê os XML só quando algum TROPUSR.DAT mudou de tamanho ou data.
      const signature = await trophies.signature();
      if (trophyList && signature === trophySignature) return trophyList;
      const list: { key: string; unlock: Unlock }[] = [];
      for (const set of await trophies.all()) for (const t of set.trophies) if (t.unlocked)
        list.push({ key: set.id + ':' + t.id, unlock: { source: 'rpcs3', game: set.title, title: t.name, description: t.description,
          grade: t.grade, icon: `gameimg://trophy/${set.id}/${t.id}` } });
      trophySignature = signature;
      return trophyList = list;
    },
    show: unlock => {
      const badge = unlock.icon?.match(/^gameimg:\/\/ra-badge\/(\d{1,12}\.png)$/)?.[1];
      if (badge) ra.allowBadge(badge);
      popup.push(unlock);
    },
  });
  watchAchievements = target => {
    if (!target || captureDir || safeMode || !catalog.settings.achievementPopup) watcher.stop();
    else {
      // Nova partida de PS3: a base vem de uma leitura nova dos arquivos.
      if (target.kind === 'rpcs3' && watcher.watching?.kind !== 'rpcs3') { trophyList = null; trophySignature = ''; }
      watcher.start(target);
    }
  };
  app.once('will-quit', () => { watcher.stop(); popup.dispose(); });
  protocol.handle('gameimg', async (req) => {
    if (pcFixture) return capturePerformanceImage(new URL(req.url));
    const localArt = await ra.serve(new URL(req.url)) ?? await trophies.serve(new URL(req.url)) ?? await scraper.serve(new URL(req.url)) ?? await art.serve(new URL(req.url)) ?? await boxArt.serve(new URL(req.url)) ?? await driveRoms?.serve(new URL(req.url)) ?? await manuals.serve(new URL(req.url)) ?? await reading.serve(new URL(req.url));
    if (localArt) return localArt;
    const url = new URL(req.url);
    if (safeMode && (url.hostname === 'sound' || url.hostname === 'model')) return new Response(null, { status: 404 });
    if (url.hostname === 'sound' && url.pathname.startsWith('/music/')) return await music.serve(url, req.headers.get('range')) ?? new Response(null, { status: 404 });
    const clip = await libraryVideos.serve(url, req.headers.get('range'));
    if (clip) return clip;
    if (url.hostname === 'library') return !safeMode && await libraryPhotos.serve(url) || new Response(null, { status: 404 });
    if (url.hostname === 'sound' && url.pathname.startsWith('/console/')) {
      return safeMode ? new Response(null, { status: 404 }) : consoleSounds.serve(url);
    }
    const cover = await storeArt?.serve(url) ?? await backdrops?.serve(url);
    if (cover) return cover;
    const shot = await screenArt.serve(url) ?? await captures.serve(url) ?? await avatars.serve(url) ?? await sounds.serve(url) ?? await retro.serve(url) ?? await models.serve(url);
    if (shot) return shot;
    await discovery;
    if (req.url.startsWith('gameimg://avatar/') && !avatarPath) await refreshing;
    return await grid.handle(req) ?? images.handle(req);
  });

  // ---- Retrô (v0.5). Diálogos precisam da janela e ficam indisponíveis no modo captura. ----
  // Scanner (etapa 3): cada leitura avisa a interface (estado novo + resumo para o toast).
  // RETRO_STABLE_MS só encurta a espera de "arquivo ainda copiando" nos testes.
  // Jogos do Wii U em pasta (v1.8): atualizações e DLCs copiadas para a memória do Cemu, só a pedido.
  const cemuOf = () => { const cfg = catalog.retroSystem('wiiu'); return [cfg.emulator, cfg.alt].map(id => catalog.retro.emulators.find(e => e.id === id && (e.preset === 'cemu' || /^cemu/i.test(path.basename(e.exe))))).find(Boolean); };
  const wiiu = new WiiU({ emulator: cemuOf, roaming: () => saveHomeMachine.roaming, games: () => catalog.retro.games.filter(g => g.system === 'wiiu' && !g.missing),
    running: () => processFiles(file => /^cemu.*\.exe$/i.test(path.basename(file))).length > 0, trash: dir => shell.trashItem(dir), changed: () => win?.webContents.send('wiiu:changed') });
  handle('wiiu:states', () => wiiu.states());
  handle('wiiu:install', (_, id) => { if (safeMode) throw new Error('Indisponível no modo seguro.'); return wiiu.install(id); });
  handle('wiiu:cancel', () => { wiiu.cancel(); });
  handle('wiiu:folder', async (_, id) => { if (await shell.openPath(await wiiu.folder(id))) throw new Error('Não foi possível abrir a pasta.'); });
  scanner = new RetroScanner(catalog, report => {
    win?.webContents.send('retro:changed');
    if (report.added || report.truncated.length)
      win?.webContents.send('retro:report', { ...report, name: systemById(report.system)?.name ?? report.system });
  }, { stableMs: captureDir ? 50 : Number(process.env.RETRO_STABLE_MS) || 3000,
    wiiu: titles => wiiu.found(titles), afterScan: async (games, config) => { hashes.scan(games); await art.scan(games, config); boxArt.auto(games); facts.auto(games); } });
  const models = new RetroModels(app.getPath('userData'), () => win?.webContents.send('retro:changed'), !safeMode);
  const retro = new RetroService(catalog, () => win?.webContents.send('retro:changed'), system => void scanner?.scan(system), models, () => hashes.snapshot,
    emu => emulatorPlaces(emu, saveHomeMachine));
  const needWin = () => { if (!win || captureDir) throw new Error('Indisponível.'); return win; };
  // Arquivos partem do diálogo. A fixture só existe em perfis isolados de teste/captura.
  handle('retro:folder', (_, id, kind, action) => retro.folder(id, kind, action, action === 'choose' ? needWin() : undefined));
  handle('retro:folderHints', (_, id) => retro.folderHints(id));
  handle('retro:shaderOptions', (_, id, game) => retro.shaderOptions(id, game));
  handle('retro:shader', (_, id, game, token) => retro.shader(id, game, token));
  handle('retro:bios', (_, id) => retro.checkFirmware(id));
  handle('retro:artDir', (_, id, clear) => retro.artDirectory(needWin(), id, clear === true));
  handle('retro:artChoose', async (_, id, kind) => {
    const fixture = process.env.UI_PROFILE === app.getPath('userData') ? process.env.RETRO_ART_TEST_FILE : undefined;
    await art.choose(needWin(), id, kind, fixture);
    return retro.state();
  });
  handle('retro:artEdit', async (_, id, kind, restore) => {
    if (typeof restore !== 'boolean') throw new Error('Ação de arte inválida.');
    await art.edit(id, kind, restore);
    if (restore) boxArt.auto(catalog.retro.games.filter(g => g.id === id));
    return retro.state();
  });
  // O renderer recebe o tipo e a contagem. Somente o main resolve o arquivo.
  handle('retro:manualInfo', (_, id) => manuals.info(id));
  handle('retro:manualChoose', async (_, id, folder) => {
    await manuals.choose(needWin(), id, folder === true);
    return manuals.info(id);
  });
  handle('retro:manualPdf', (_, id) => {
    needWin();
    return manuals.openPdf(id);
  });
  handle('retro:versions', (_, id, operation, target) => retro.versions(id, operation, target));
  handle('retro:regions', (_, order) => retro.regions(order));
  handle('retro:state', () => retro.state());
  handle('retro:addDir', (_, system) => retro.addDir(needWin(), system));
  handle('retro:removeDir', (_, system, index) => retro.removeDir(system, index));
  handle('retro:setSystem', (_, system, patch) => retro.setSystem(system, patch));
  handle('retro:addEmulator', (_, preset, system) => retro.addEmulator(needWin(), preset, system));
  handle('retro:updateEmulator', (_, id, patch) => retro.updateEmulator(id, patch));
  handle('retro:emulatorWorkdir', (_, id, reset) => retro.emulatorWorkdir(needWin(), id, reset));
  handle('retro:removeEmulator', (_, id) => retro.removeEmulator(id));
  handle('retro:testEmulator', (_, id) => retro.testEmulator(id));
  // v1.3: "Configurar emulador" abre o programa sem jogo e liga o modo mouse quando a janela aparece.
  let configuring: string | undefined;
  handle('retro:configureEmulator', async (_, id) => {
    if (captureDir) throw new Error('Indisponível no modo captura.');
    const emu = catalog.retro.emulators.find(e => e.id === id);
    if (!emu) throw new Error('Emulador inválido.');
    if (configuring) throw new Error('Feche o emulador que já está aberto.');
    await saveHome.ensureAvailable(emu);
    if (session || externalPending || externalRunning || runningRetro?.busy) throw new Error('Feche o jogo antes de configurar o emulador.');
    if (!(await fs.stat(emu.exe).catch(() => null))?.isFile()) throw new Error('Não encontrei ' + emu.exe + '.');
    configuring = emu.id;
    const exe = emu.exe.toLowerCase();
    const pids = () => new Set(processFiles(file => file.toLowerCase() === exe).map(p => p.pid));
    const done = () => {
      if (configuring !== emu.id) return;
      configuring = undefined;
      gameFront.end();
      overlay?.dismiss('quit');
      win?.webContents.send('retro:configuring', null);
      if (win?.isMinimized()) win.restore();
      win?.show();
      win?.focus();
    };
    await new Promise<void>((resolve, reject) => {
      const child = spawnProcess(emu.exe, [], { cwd: emu.workdir ?? path.dirname(emu.exe), shell: false, stdio: 'ignore' });
      child.once('error', () => { configuring = undefined; reject(new Error('Não foi possível abrir o emulador.')); });
      child.once('spawn', () => {
        win?.webContents.send('retro:configuring', emu.id);
        // O menu do RetroArch já é navegado pelo controle.
        if (!safeMode) gameFront.begin(pids, false, () => { if (emu.preset !== 'retroarch' && overlay && !overlay.window) overlay.toggle('mouse'); });
        resolve();
      });
      child.once('exit', () => {
        // Alguns emuladores se relançam: só volta quando nenhum processo do mesmo .exe restar.
        const wait = () => { if (pids().size) setTimeout(wait, 1500); else done(); };
        setTimeout(wait, 400);
      });
    });
  });
  // v1.2 (C4): conquistas no RetroArch. Revisão por token; a senha nunca passa pelo launcher.
  const cheevos = new RetroArchCheevos({
    exe: id => catalog.retro.emulators.find(e => e.id === id && e.preset === 'retroarch')?.exe,
    username: async () => (await readRaCredentials(catalog))?.username ?? null,
    running: () => processFiles(file => path.basename(file).toLowerCase() === 'retroarch.exe').length > 0,
  });
  handle('retro:cheevosReview', (_, id, hardcore) => cheevos.review(id, hardcore));
  handle('retro:cheevosApply', async (_, token) => { await cheevos.apply(token); return true; });
  // v1.5: pasta única de saves. Copia, confere e só depois muda a opção do próprio emulador.
  // Testes e capturas usam pastas do perfil descartável, nunca as dos emuladores reais.
  const sandbox = captureDir || process.env.SAVE_HOME_SANDBOX ? app.getPath('userData') : null;
  // A chave que vem na versão publicada. Os testes nunca usam a de verdade: a de mentira vem do arquivo em GOOGLE_KEY_FIXTURE.
  const googleKey = sandbox ? process.env.GOOGLE_KEY_FIXTURE ? readFileSync(process.env.GOOGLE_KEY_FIXTURE, 'utf8') : '' : typeof __GOOGLE_KEY__ === 'string' ? __GOOGLE_KEY__ : '';
  const franchiseTest = sandbox && process.env.FRANCHISES_FIXTURE || null, testGames = () => JSON.parse(readFileSync(path.join(franchiseTest!, 'jogos.json'), 'utf8')) as RobotGame[];
  const saveHomeMachine = {
    documents: sandbox ? path.join(sandbox, 'Documents') : app.getPath('documents'),
    roaming: sandbox ? path.join(sandbox, 'Roaming') : app.getPath('appData'),
    local: sandbox ? path.join(sandbox, 'Local') : process.env.LOCALAPPDATA ?? path.join(app.getPath('home'), 'AppData', 'Local'),
    registry: sandbox ? async () => null : regQuery,
  };
  const saveHome = new SaveHome({
    file: path.join(app.getPath('userData'), 'save-home.json'),
    machine: saveHomeMachine,
    emulators: () => catalog.retro.emulators,
    roms: emu => catalog.retro.games.filter(g => g.kind === 'rom' && !g.missing && (g.emulator === emu.id
      || catalog.retroSystem(g.system).emulator === emu.id || catalog.retroSystem(g.system).alt === emu.id)).flatMap(g => [...new Set([g.path, ...g.files])]),
    running: emu => {
      const names = new Set([path.basename(emu.exe).toLowerCase(), ...(presetById(emu.preset)?.exes ?? [])]);
      return !!runningRetro?.busy || !!configuring || processFiles(file => names.has(path.basename(file).toLowerCase())).length > 0;
    },
    systems: () => catalog.retro.systems,
    saveSystem: async (id, config) => { await catalog.saveRetroSystem(id, config); win?.webContents.send('retro:changed'); },
    forbidden: () => [process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], sandbox ? undefined : app.getPath('userData'), path.dirname(app.getPath('exe'))]
      .filter((p): p is string => !!p),
    progress: p => win?.webContents.send('retro:saveHomeProgress', p),
    shortcut: (file, target) => shell.writeShortcutLink(file, { target }),
  });
  movingSaves = () => saveHome.busy;
  const idle = () => {
    if (releases.applying) throw new Error('Aguarde a atualização do launcher.');
    if (backup.writing || saves.writing) throw new Error('Aguarde a operação de saves terminar.');
  };
  handle('retro:saveHome', () => saveHome.state());
  handle('retro:saveHomeChoose', async () => {
    const result = await dialog.showOpenDialog(needWin(), { title: 'Pasta única dos saves', properties: ['openDirectory', 'createDirectory'] });
    return result.canceled || !result.filePaths[0] ? null : saveHome.setRoot(result.filePaths[0]);
  });
  handle('retro:saveHomeReview', (_, id, undo) => saveHome.review(id, undo));
  handle('retro:saveHomeApply', (_, token) => { idle(); return saveHome.apply(token); });
  handle('retro:saveHomeLink', (_, id, on) => saveHome.link(id, on));
  handle('retro:saveHomeCancel', () => { saveHome.cancel(); });
  handle('retro:saveHomeOpen', async (_, id) => {
    const failed = await shell.openPath(await saveHome.folder(id ?? null));
    if (failed) throw new Error('Não foi possível abrir a pasta.');
  });
  // v1.7: nuvem de saves no Google Drive da pessoa. A Steam Cloud é só lida.
  const machine = saveHomeMachine, home = sandbox ?? app.getPath('home');
  const retroTarget = (g: RetroGame): CloudTarget => {
    if (g.kind !== 'rom') return { id: 'retro:' + g.id, name: catalog.retro.meta?.[g.id]?.title ?? g.title, dir: path.dirname(g.path) };
    const cfg = catalog.retroSystem(g.system), emulator = [g.emulator, cfg.emulator, cfg.alt].map(id => catalog.retro.emulators.find(e => e.id === id && e.systems.includes(g.system))).find(Boolean);
    return { id: 'retro:' + g.id, name: g.title, emulator, note: emulator ? undefined : 'Configure um emulador para este console.' };
  };
  const steamTarget = (g: Game): CloudTarget => ({ id: g.id, name: g.name, steam: g.appId, dir: installed.get(g.appId) });
  const outsideTarget = (id: string, x: Installation): CloudTarget => ({ id, name: x.name, dir: x.only ? undefined : x.dir, exe: x.exe });
  const steamGames = () => (catalog.snapshot().library?.games ?? []).filter(g => g.source === 'steam');
  const syncOpen = () => processFiles(file => /^GameModeSync\b.*\.exe$/i.test(path.basename(file)))[0]?.file;
  /** O GameModeSync deste PC: aberto agora, escolhido no launcher, no início do Windows ou instalado pelo GameModeHub. */
  const syncFile = async () => {
    const open = syncOpen();
    if (open) return open;
    const start = await regQuery('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', 'GameModeSync').catch(() => null);
    for (const file of [catalog.modApps.sync, /^"([^"]+)"/.exec(start ?? '')?.[1], path.join(machine.local, 'Programs', 'GameModeSync', 'GameModeSync.exe')]) if (file && await fs.access(file).then(() => true, () => false)) return file;
    return undefined;
  };
  cloud = captureDir ? undefined : new CloudService({
    dir: path.join(app.getPath('userData'), 'nuvem'), syncApp: path.join(machine.roaming, 'GameModeSync'), machine,
    syncAppHere: async () => sandbox ? !existsSync(path.join(machine.roaming, 'GameModeSync', 'sem-programa')) : !!await syncFile(),
    syncVersion: async () => { if (sandbox) return '0.16.2'; const file = await syncFile(); return file ? fileInfo(file).version : ''; },
    askSwap: async args => {
      if (!sandbox) return openModApp({ sync: await syncFile() }, 'sync', undefined, false, false, args);
      // Nos testes a resposta é de mentira, com o pedido anotado.
      await fs.appendFile(path.join(sandbox, 'pedidos-sync.txt'), args.slice(0, -1).join(' ') + '\n');
      const dir = path.join(machine.roaming, 'GameModeSync', 'respostas'), code = args.at(-1)!;
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, `troca-${code}.json`), JSON.stringify({ formato: 1, pedido: code, situacao: 'conflito', texto: 'Os saves daqui são diferentes. Escolha no GameModeSync.' }));
    },
    syncAppOpen: () => sandbox ? !existsSync(path.join(machine.roaming, 'GameModeSync', 'fechado')) : !!syncOpen(),
    places: { home, documents: machine.documents, roaming: machine.roaming, local: machine.local, publicDir: process.env.PUBLIC, programData: process.env.ProgramData, windows: process.env.SystemRoot },
    forbidden: () => [process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramData, machine.documents, machine.roaming, machine.local, path.dirname(machine.local), home, path.dirname(home),
      app.getPath('desktop'), app.getPath('downloads'), path.join(home, 'Saved Games'), path.join(machine.documents, 'My Games')].filter((p): p is string => !!p),
    deviceName: hostname().slice(0, 40) + ' · Launcher', embeddedKey: googleKey, protect, unprotect,
    steam: new SteamCloud(() => steamDir), steamAccount: () => steamId64 ? String(BigInt(steamId64) - 76561197960265728n) : null,
    target: id => {
      if (id.startsWith('retro:')) { const g = catalog.retro.games.find(x => 'retro:' + x.id === id); return g ? retroTarget(g) : null; }
      if (/^steam:\d{1,10}$/.test(id)) {
        const g = steamGames().find(x => x.id === id);
        return g ? steamTarget(g) : { id, name: 'Jogo da Steam', steam: Number(id.slice(6)), note: 'Instale o jogo para guardar os saves na nuvem.' };
      }
      const x = installations.get(id);
      return x ? outsideTarget(id, x) : null;
    },
    targets: () => [...steamGames().map(steamTarget), ...[...installations].map(([id, x]) => outsideTarget(id, x)), ...catalog.retro.games.map(retroTarget)],
    emulators: () => catalog.retro.emulators,
    running: async key => {
      const emu = /^emu:(.+):\w+$/.exec(key)?.[1], tool = emu && catalog.retro.emulators.find(e => e.id === emu);
      if (tool) {
        const names = new Set([path.basename(tool.exe).toLowerCase(), ...(presetById(tool.preset)?.exes ?? [])]);
        return processFiles(file => names.has(path.basename(file).toLowerCase())).length ? 'o ' + tool.name : null;
      }
      if (emu) return null;
      if (session && 'steam:' + session.appId === key || externalRunning?.id === key || externalPending?.id === key) return 'o jogo';
      const port = catalog.retro.games.find(g => 'retro:' + g.id === key);
      if (port) return processFiles(file => file.toLowerCase() === port.path.toLowerCase()).length ? 'o jogo' : null;
      const dir = key.startsWith('steam:') ? installed.get(Number(key.slice(6))) : undefined;
      if (dir) return processFiles(file => file.toLowerCase().startsWith(dir.toLowerCase() + path.sep)).length ? 'o jogo' : null;
      return installations.has(key) && externalPids(key).size ? 'o jogo' : null;
    },
    auto: () => !safeMode && catalog.settings.cloudAuto,
    idle: () => !session && !externalPending && !externalRunning && !runningRetro?.busy && !preparing && !configuring && !backup.writing && !saves.writing && !saveHome.busy && !releases.applying,
    openUrl: url => shell.openExternal(url),
    notify: n => win?.webContents.send('cloud:notice', n), changed: () => { win?.webContents.send('cloud:changed'); overlay?.window?.webContents.send('cloud:changed'); },
    conflict: (id, key) => win?.webContents.send('cloud:conflict', { id, key }),
    launcher: {
      // Cada pessoa tem a própria pasta. Em outro PC, vale o perfil com o mesmo nome.
      profile: () => profiles.activeId === MAIN_PROFILE ? 'Principal' : 'Perfil ' + (profiles.active.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || profiles.activeId),
      catalog: () => catalog.accountState, update: change => catalog.updateAccount(change), achievements: async () => await achievementsHere?.local() ?? [],
      applied: () => {
        overlay?.window?.webContents.send('quick:settings', catalog.settings);
        win?.webContents.send('cloud:applied'); win?.webContents.send('retro:changed');
      },
    },
    // Só com o perfil de teste: a nuvem vira uma pasta e nada sai para a internet.
    fixture: sandbox ? process.env.CLOUD_FIXTURE ?? path.join(sandbox, 'NuvemDeTeste') : undefined,
  });
  const clouds = () => { if (!cloud) throw new Error('Indisponível no modo captura.'); return cloud; };
  handle('cloud:view', (_, id, check) => clouds().view(id, check === true && !safeMode));
  handle('cloud:badges', () => cloud?.badges() ?? {});
  handle('cloud:overview', () => clouds().overview());
  handle('cloud:folders', (_, check) => clouds().folders(check === true && !safeMode));
  // O GameModeSync sincroniza as pastas dele: o launcher só pede. Quem envia e baixa é sempre ele.
  handle('cloud:ask', async (_, only): Promise<CloudAsk> => {
    clouds();
    if (sandbox) { await fs.appendFile(path.join(sandbox, 'pedidos-sync.txt'), only === 'open' ? 'abrir\n' : 'sincronizar\n'); return only === 'open' ? 'opened' : 'asked'; }
    const data = path.join(machine.roaming, 'GameModeSync').toLowerCase(), mark = createHash('sha256').update(data).digest('hex').slice(0, 16).toUpperCase();
    if (only !== 'open' && signalEvent('GameModeSync.Sincronizar.' + mark)) return 'asked';
    const file = await syncFile(), running = !!syncOpen();
    if (only !== 'open' && running) return 'old';
    await openModApp({ sync: file }, 'sync', undefined, only !== 'open', only !== 'open');
    return 'opened';
  });
  handle('cloud:key', async () => {
    const picked = await dialog.showOpenDialog(needWin(), { title: 'Chave do Google (arquivo JSON)', properties: ['openFile', 'dontAddToRecent'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    return picked.canceled || !picked.filePaths[0] ? null : clouds().useKey(picked.filePaths[0]);
  });
  handle('cloud:enter', () => clouds().enter());
  handle('cloud:cancelEnter', () => clouds().cancelEnter());
  handle('cloud:leave', () => clouds().leave());
  handle('cloud:options', (_, id, key) => clouds().options(id, key));
  handle('cloud:plan', (_, emulators) => clouds().plan(emulators));
  handle('cloud:test', (_, id) => clouds().test(id));
  handle('cloud:place', async (_, id, slug) => {
    const result = await dialog.showOpenDialog(needWin(), { title: 'Onde ficam estes saves?', properties: ['openDirectory', 'dontAddToRecent'] });
    if (result.canceled || !result.filePaths[0]) return false;
    await clouds().place(id, slug, result.filePaths[0]);
    return true;
  });
  // Pastas de saves dos emuladores em um lugar só (v1.9). Na captura e no teste de tela, dados de mentira.
  const demoFolders = !!captureDir || !!process.env.EMULATOR_FOLDERS_DEMO && process.env.UI_PROFILE === app.getPath('userData');
  const emulatorFolders = new EmulatorFolderService({ emulators: () => catalog.retro.emulators, systems: () => catalog.retro.systems, places: emu => emulatorPlaces(emu, saveHomeMachine), retro, cloud: () => cloud,
    forbidden: () => [process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramData, machine.documents, machine.roaming, machine.local, home, app.getPath('desktop'), app.getPath('downloads')].filter((p): p is string => !!p) });
  const demoPick = { status: 'done' as const, label: 'Saves', name: 'Emulador › saves', saves: 3, adjusted: true, view: DEMO_EMULATOR_FOLDERS };
  handle('emulatorFolders:state', () => demoFolders ? DEMO_EMULATOR_FOLDERS : emulatorFolders.state());
  handle('emulatorFolders:fix', () => { if (demoFolders) return { view: DEMO_EMULATOR_FOLDERS, filled: ['GameCube'], moved: ['Wii'], plan: DEMO_FOLDERS_PLAN }; idle(); return emulatorFolders.fix(); });
  handle('emulatorFolders:choose', async (_, id, slug) => {
    if (demoFolders) return demoPick;
    const result = await dialog.showOpenDialog(needWin(), { title: 'Onde ficam estes saves?', properties: ['openDirectory', 'dontAddToRecent'] });
    return result.canceled || !result.filePaths[0] ? null : emulatorFolders.choose(id, slug, result.filePaths[0]);
  });
  handle('emulatorFolders:use', (_, token) => demoFolders ? demoPick : emulatorFolders.use(token));
  handle('cloud:pick', async (_, id, key) => {
    const picked = await dialog.showOpenDialog(needWin(), { title: 'Pasta de saves do jogo', properties: ['openDirectory', 'dontAddToRecent'] });
    return picked.canceled || !picked.filePaths[0] ? null : clouds().picked(id, key, picked.filePaths[0]);
  });
  handle('cloud:connect', (_, token, cloudId) => { idle(); return clouds().connect(token, cloudId); });
  handle('cloud:disconnect', (_, key) => clouds().disconnect(key));
  handle('cloud:swapOptions', (_, key) => clouds().swapOptions(key));
  handle('cloud:swap', (_, key, cloudId) => { idle(); return clouds().swap(key, cloudId); });
  handle('cloud:sync', (_, key, choice) => { idle(); return clouds().run(key, choice); });
  handle('cloud:adopt', () => { idle(); return clouds().adopt(); });
  handle('cloud:syncAll', () => { idle(); return clouds().cycle(true); });
  handle('cloud:launcher', (_, on) => { idle(); return clouds().keepLauncher(on); });
  handle('cloud:versions', (_, key) => clouds().versions(key));
  handle('cloud:restore', (_, key, version) => { idle(); return clouds().restore(key, version); });
  handle('cloud:forever', (_, key, version, on) => clouds().forever(key, version, on));
  handle('cloud:folder', async (_, key, copies) => { if (await shell.openPath(await clouds().folder(key, copies))) throw new Error('Não foi possível abrir a pasta.'); });
  handle('cloud:skip', (_, key) => clouds().skipOnce(key));
  // ROMs no Google Drive da pessoa: só leitura. Nos testes, DRIVE_ROMS_FIXTURE é um servidor de mentira neste PC; sem ele não há rede.
  const driveTest = sandbox && /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.DRIVE_ROMS_FIXTURE ?? '') ? process.env.DRIVE_ROMS_FIXTURE! : null;
  driveRoms = captureDir ? undefined : new DriveRoms({
    dir: path.join(app.getPath('userData'), 'roms-drive'), catalog, digests: () => hashes.snapshot, digestRevision: () => hashes.revision, protect, unprotect,
    embeddedKey: googleKey,
    suggest: async () => (await clouds().state()).name,
    // Nos testes, o próprio launcher faz o papel do navegador.
    openUrl: url => driveTest ? fetch(url).then(r => r.text()) : shell.openExternal(url),
    volumes: () => { if (!sandbox) return localVolumes(); const root = path.join(sandbox, 'Disco'); mkdirSync(root, { recursive: true }); return [{ root, label: 'T:', system: 'NTFS', removable: false }]; },
    playing: () => inGame(), register: (system, dir) => retro.registerDir(system, dir), scan: system => scanner!.scan(system), trash: file => shell.trashItem(file),
    cover: async game => catalog.settings.retroAutoArt && !safeMode ? boxArt.cover(game) : undefined,
    changed: () => win?.webContents.send('driveRoms:changed'), progress: () => win?.webContents.send('driveRoms:progress', driveRoms!.install.list()),
    ...(sandbox && { hosts: { login: driveTest + '/login', token: driveTest + '/token', api: driveTest + '/api', upload: '' }, request: driveTest ? fetch : async () => { throw new Error('Rede desligada nos testes.'); }, pause: 20 }),
  });
  const drive = () => { if (!driveRoms) throw new Error('Indisponível no modo captura.'); if (safeMode) throw new Error('Indisponível no modo seguro.'); return driveRoms; };
  // Erro do sistema traz o caminho do arquivo. Para a tela e para o registro vai só um texto pronto.
  const driveHandle = (name: string, run: (...args: unknown[]) => unknown) => handle('driveRoms:' + name, async (_, ...args) => {
    try { return await run(...args); } catch (err) { throw typeof (err as NodeJS.ErrnoException)?.code === 'string' && 'syscall' in (err as object) ? new Error('O Windows não deixou ler ou gravar os arquivos. Confira o disco e tente de novo.') : err; }
  });
  driveHandle('view', known => drive().view(known));
  driveHandle('key', async () => {
    const file = sandbox ? process.env.DRIVE_ROMS_KEY : (await dialog.showOpenDialog(needWin(), { title: 'Chave do Google (arquivo JSON)', properties: ['openFile', 'dontAddToRecent'], filters: [{ name: 'JSON', extensions: ['json'] }] })).filePaths[0];
    return file ? drive().useKey(file) : null;
  });
  driveHandle('enter', () => drive().enter());
  driveHandle('cancelEnter', () => drive().cancelEnter());
  driveHandle('leave', () => drive().leave());
  driveHandle('browse', token => drive().browse(token));
  driveHandle('choose', token => drive().choose(token));
  driveHandle('forget', id => drive().forget(id));
  driveHandle('refresh', () => { void drive().refresh(); });
  driveHandle('cancelRefresh', () => drive().cancelRefresh());
  driveHandle('console', (kind, id, system) => drive().console(kind, id, system));
  driveHandle('options', patch => drive().options(patch));
  driveHandle('disks', id => drive().disks(id));
  driveHandle('need', id => drive().need(id));
  driveHandle('install', async (id, disk) => { idle(); await drive().begin(id, disk); });
  driveHandle('job', (id, action) => drive().install.act(id, action));
  driveHandle('review', id => drive().review(id));
  driveHandle('uninstall', token => drive().uninstall(token));
  // Emuladores baixados do lugar oficial, só com o sim da pessoa. Nos testes e na captura, respostas prontas e nenhuma rede.
  const storeOptions = { catalog, adopt: (preset: string, exe: string, systems: readonly string[]) => retro.adopt(preset, exe, systems), changed: (jobs: unknown) => win?.webContents.send('emulators:changed', jobs) };
  const emulators = emulatorStore = sandbox ? new DemoStore({ ...storeOptions, root: path.join(sandbox, 'Disco') })
    : new EmulatorStore({ ...storeOptions, dir: path.join(app.getPath('userData'), 'emuladores'), volumes: localVolumes, playing: () => inGame() });
  const emulatorHandle = (name: string, run: (...args: unknown[]) => unknown) => handle('emulators:' + name, async (_, ...args) => {
    if (safeMode) throw new Error('Indisponível no modo seguro.');
    try { return await run(...args); } catch (err) { throw typeof (err as NodeJS.ErrnoException)?.code === 'string' && 'syscall' in (err as object) ? new Error('O Windows não deixou ler ou gravar os arquivos. Confira o disco e tente de novo.') : err; }
  });
  emulatorHandle('view', () => emulators.view());
  emulatorHandle('needs', target => storeNeeds(catalog, target));
  emulatorHandle('offer', target => emulators.offer(target as StoreTarget));
  emulatorHandle('get', (token, disk) => emulators.get(token, disk));
  emulatorHandle('job', (id, action) => emulators.act(id, action));
  emulatorHandle('link', async (preset, link) => {
    const url = storeUrl(preset, link);
    if (!url) throw new Error('Página inválida.');
    if (!sandbox) await shell.openExternal(url);
  });
  handle('retro:detect', () => retro.detect(needWin()));
  handle('retro:addDetected', (_, tokens) => retro.addDetected(tokens));
  handle('retro:favorite', (_, id, on) => retro.favorite(id, on));
  handle('retro:hide', (_, id, on) => retro.hide(id, on));
  handle('retro:gameEmulator', (_, id, emulator) => retro.gameEmulator(id, emulator));
  // A interface envia o id do jogo, o campo e o texto. Caminhos ficam no catálogo.
  handle('retro:gameMeta', (_, id, field, value) => retro.gameMeta(id, field, value));
  handle('retro:gameArgs', (_, id, value) => retro.gameArgs(id, value));
  handle('retro:reveal', (_, id) => retro.reveal(id));
  // Ports e Recomps (etapa 7): revisão obrigatória antes de entrar na estante
  const ports = new RetroPorts(catalog, () => win?.webContents.send('retro:changed'));
  handle('retro:portCandidates', (_, system) => ports.candidates(system));
  handle('retro:portManual', (_, system) => ports.manual(needWin(), system));
  handle('retro:portPlace', async (_, id, atOrigin) => { await ports.place(id, atOrigin); return retro.state(); });
  handle('retro:portConfirm', async (_, token, review) => { await ports.confirm(token, review); return retro.state(); });
  handle('retro:portIgnore', async (_, token) => { await ports.ignore(token); return retro.state(); });
  handle('retro:portRemove', async (_, id) => { await ports.remove(id); return retro.state(); });
  handle('retro:portClearIgnored', async () => { await ports.clearIgnored(); return retro.state(); });
  handle('retro:modelImport', (_, system, part) => retro.modelImport(needWin(), system, part));
  handle('retro:modelRemove', (_, system, part) => retro.modelRemove(system, part));
  handle('retro:modelOptions', (_, system, options) => retro.modelOptions(system, options));
  const saves = new RetroSaves(path.join(app.getPath('userData'), 'retro-saves'), catalog, () => !!runningRetro?.busy,
    async game => {
      const files = game.kind === 'rom' ? catalog.retro.emulators.filter(e => e.systems.includes(game.system)).map(e => e.exe) : [game.path];
      const results = await Promise.all([...new Set(files.map(file => path.basename(file).toLowerCase()))].map(name => tasklistAlive(name, true)));
      return results.some(Boolean);
    });
  handle('retro:saveOptions', (_, id, auto, keep) => retro.saveOptions(id, auto, keep));
  handle('retro:saveView', (_, id) => saves.view(id));
  handle('retro:saveBackup', (_, id) => saves.backup(id));
  handle('retro:saveReview', (_, id, copy) => saves.preview(id, copy));
  handle('retro:saveRestore', (_, id, token) => saves.restore(id, token));
  handle('retro:saveDelete', (_, id, copy) => saves.delete(id, copy));
  handle('retro:saveFolder', async (_, id, kind) => {
    if (captureDir) throw new Error('Indisponível no modo captura.');
    if (await shell.openPath(await saves.folder(id, kind))) throw new Error('Não foi possível abrir a pasta.');
  });

  // Lançamento (etapa 4). F11 fica armado durante o jogo; ao fechar, o foco volta ao launcher.
  let lastEmulator: Emulator | undefined;
  // ---------- v1.8: HDR, duas telas e botões extras ----------
  // Capturas e testes de interface usam telas, programas e controle de mentira: nada do PC muda.
  const pretend = !!captureDir || !!sandbox;
  const fakeScreens: Screen[] = [
    { path: 'tela-tv', name: 'TV da sala', active: true, primary: true, hdr: false, rect: { x: 0, y: 0, width: 1920, height: 1080 } },
    { path: 'tela-pc', name: 'Monitor do PC', active: true, primary: false, hdr: null, rect: { x: 1920, y: 0, width: 1920, height: 1080 } }];
  const fakePrograms = [{ exe: 'C:\\Apps\\Navegador.exe', name: 'Navegador', window: true }, { exe: 'C:\\Apps\\Conversa.exe', name: 'Conversa', window: true }];
  const fakeClosed = new Set<string>();
  if (process.env.SECOND_FIXTURE) fakeScreens.push({ path: 'tela-virtual', name: 'VDD by MTT', active: false, primary: false, hdr: null, rect: { x: 3840, y: 0, width: 1280, height: 800 }, virtual: true });
  const screensNow = () => pretend ? fakeScreens : listScreens();
  const hdrNow = (at: string, on: boolean) => {
    if (!pretend) return setScreenHdr(at, on);
    const s = fakeScreens.find(x => x.path === at);
    if (s) s.hdr = on;
    return !!s;
  };
  const gameOptions = new GameOptions(path.join(app.getPath('userData'), 'game-options.json'));
  // O que falta devolver ao Windows, aos emuladores e ao controle é do PC, não do perfil.
  const pcData = (name: string) => path.join(profiles.base, 'preparo', name);
  const inGame = playingNow = () => !!session || !!externalPending || !!externalRunning || !!runningRetro?.busy;
  const autoHdr = new AutoHdr({ file: pcData('hdr.json'), io: { screens: screensNow, set: hdrNow }, playing: inGame });
  hdrBefore = id => {
    const choice = gameOptions.hdr(id);
    if (!safeMode && (choice === 'on' || choice === 'follow' && catalog.settings.autoHdr)) autoHdr.start();
  };
  const notice = (text: string) => win?.webContents.send('gameplay:notice', text);
  const exeOpen = (exe: string) => processFiles(f => f.toLowerCase() === exe.toLowerCase()).length > 0;
  const dualScreens = new DualScreens(pcData('telas'), saveHomeMachine.roaming, exeOpen, saveHomeMachine.local);
  const lightScreens = async (list: string[], primary?: string) => { if (!pretend) return lightOnly(list, primary); for (const s of fakeScreens) s.active = list.includes(s.path); return true; };
  const shootScreens = () => pretend ? { paths: '', modes: '', targets: [], active: fakeScreens.filter(s => s.active).map(s => s.path), primary: 'tela-tv' } : photograph();
  const backScreens = async (shot: ScreenShot) => { if (!pretend) return restoreScreens(shot); for (const s of fakeScreens) s.active = shot.active.includes(s.path); return true; };
  const litScreen = new SecondScreen(pcData('segunda-tela.json'), { screens: screensNow, photograph: shootScreens, light: list => lightScreens(list, screensNow().find(s => s.primary)?.path), restore: backScreens, running: exeOpen });
  let settling: NodeJS.Timeout | undefined;
  /** Devolve a configuração do emulador e apaga a tela que acendemos assim que ele estiver fechado, inclusive depois de uma queda do launcher. */
  const settleScreens = () => {
    const waiting = () => !!dualScreens.pending || litScreen.pending;
    if (settling || !waiting()) return;
    const step = () => void Promise.allSettled([dualScreens.restore(), litScreen.restore()]).finally(() => { settling = waiting() ? later(step, 5000) : undefined; settling?.unref(); });
    settling = later(step, 0);
  };
  settleScreens();
  // ---------- Controle nos emuladores ----------
  const emulatorPads = pretend ? new DemoPads() : new EmulatorPads({ dir: pcData('emuladores'), machine: saveHomeMachine, config: () => catalog.emulatorPads, waiting: () => dualScreens.pending,
    running: emu => { const names = new Set([path.basename(emu.exe).toLowerCase(), ...(presetById(emu.preset)?.exes ?? [])]); return processFiles(f => names.has(path.basename(f).toLowerCase())).length > 0; } });
  /** Lidos só ao abrir um jogo e quando a página de controles pede. */
  const padDevices = (confirming = -1): PadDevice[] => {
    if (pretend) return DemoPads.pads;
    if (safeMode) return [];
    return connectedPads(xinputPads(padsNow?.() ?? [], catalog.controllers.devices), listHid(), confirming);
  };
  const padsView = async (only?: unknown): Promise<PadsView> => {
    const devices = padDevices();
    return { config: catalog.emulatorPads, pads: devices.map((d, i) => ({ player: i + 1, name: d.name, family: d.family })), emulators: await Promise.all(catalog.retro.emulators.filter(e => only === undefined || e.id === only).map(e => emulatorPads.view(e, devices))) };
  };
  let padArgs: string[] = [];
  /** Cada aviso aparece uma vez por sessão, não a cada jogo. */
  const padNotes = new Set<string>();
  async function readyPads(emu: Emulator, confirming: number) {
    padArgs = [];
    if (safeMode) return;
    await dualScreens.restore().catch(() => {});
    const result = await emulatorPads.prepare(emu, padDevices(confirming));
    padArgs = result.args;
    if (result.note && !padNotes.has(result.note)) { padNotes.add(result.note); notice(result.note); }
    if (result.ask) void padsView().then(view => win?.webContents.send('retro:padsChanged', view)).catch(() => {});
  }
  handle('retro:pads', (_, id) => padsView(id));
  handle('retro:padsSet', async (_, change) => {
    const next = padsChange(change);
    await catalog.saveEmulatorPads(next);
    return padsView();
  });
  handle('retro:padsDo', async (_, id, action) => {
    const emu = catalog.retro.emulators.find(e => e.id === id);
    if (!emu || action !== 'use' && action !== 'keep' && action !== 'undo') throw new Error('Pedido inválido.');
    if (safeMode) throw new Error('Indisponível no modo seguro.');
    if (action !== 'keep' && (runningRetro?.busy || configuring || movingSaves())) throw new Error('Feche o emulador e espere os saves antes de mudar o controle.');
    await emulatorPads.act(emu, action, padDevices());
    return padsView();
  });
  let screenPlan: { kind: ScreenKind; choice: ScreenChoice; slot: number; at: string | null; rect: Rect | null } | null = null;
  let asking: { token: string; done: (r: ScreenReply | null) => void } | undefined;
  /** A escolhida em Configurações → Segunda tela. */
  const secondScreen = () => {
    const list = screensNow().filter(s => !s.primary);
    return list.find(s => s.path === gameOptions.second) ?? (gameOptions.secondVirtual ? list.find(s => s.virtual) : undefined);
  };
  const usable = (s?: Screen) => !!s && (s.active || gameOptions.secondLight);
  const screenItems = (): ScreenItem[] => { const second = secondScreen();
    return screensNow().map(s => ({ id: modeToken(s.path), name: s.name, active: s.active, primary: s.primary, chosen: s.path === second?.path, virtual: !!s.virtual })); };
  /** Quem pediu o jogo que está abrindo. Lido no começo do pedido: depois das perguntas o botão já foi solto. */
  let launchPad = -1;
  async function chooseScreens(id: unknown, emulatorId: unknown) {
    const game = catalog.retro.games.find(g => g.id === id), emu = game?.kind === 'rom' ? retroLauncher.resolveEmulator(game, typeof emulatorId === 'string' ? emulatorId : null) : null;
    const kind = screenKind(emu);
    if (!game || !kind || safeMode || !catalog.settings.twoScreens) return null;
    const key = 'retro:' + game.id, kept = gameOptions.screens(key), second = secondScreen();
    if (kept === 'one') return { kind, choice: kept, slot: -1, at: null, rect: null };
    if (kept === 'two' && usable(second)) return { kind, choice: kept, slot: launchPad, at: second!.path, rect: null };
    // Só a tela principal e nada escolhido: não há o que perguntar.
    if (!kept && !gameOptions.second && !screensNow().some(s => !s.primary)) return null;
    asking?.done(null);
    const token = randomUUID();
    const reply = await new Promise<ScreenReply | null>(done => {
      asking = { token, done };
      win?.webContents.send('screens:ask', { token, kind, game: catalog.retro.meta?.[game.id]?.title ?? game.title, screens: screenItems(), background: screenArt.url(kind), light: gameOptions.secondLight,
        notice: kept && second ? second.name + ' está apagada. Ligue a tela ou jogue com uma só.' : gameOptions.second && !second ? 'A segunda tela escolhida não está ligada ao PC.' : '' } satisfies ScreenAsk);
    }).finally(() => { if (asking?.token === token) asking = undefined; });
    if (!reply) throw new Error('Tudo bem, o jogo não foi aberto.');
    // Como está: nada muda no emulador e o jogo continua perguntando.
    if (reply.choice === 'same') return null;
    if (reply.remember) gameOptions.setScreens(key, reply.choice);
    return { kind, choice: reply.choice, slot: launchPad, at: reply.choice === 'two' ? secondScreen()?.path ?? null : null, rect: null };
  }
  /** Chamada com o emulador fechado, logo antes de abrir. Um problema aqui não impede o jogo. */
  async function openScreens(emu: Emulator) {
    settleScreens();
    const plan = screenPlan;
    if (!plan) return;
    try {
      if (plan.at) { await litScreen.restore(); plan.rect = await litScreen.light(plan.at, emu.exe); }
      await dualScreens.apply(emu, plan.kind, plan.choice, plan.slot, plan.rect);
      if (plan.kind === 'ds' && plan.choice === 'two') return MELON_DROP;
    } catch (err) { screenPlan = null; settleScreens(); notice((err instanceof Error ? err.message : 'Não foi possível trocar as telas.') + ' O jogo abre como estava.'); }
  }
  /** Leva a segunda janela para o outro monitor e devolve o foco ao jogo. */
  function placeSecond() {
    const plan = screenPlan, start = Date.now();
    screenPlan = null;
    secondWindow = undefined;
    if (plan?.choice !== 'two' || !plan.rect || pretend) return;
    const { kind, rect } = plan;
    secondWindow = kind;
    // No melonDS as duas ficam em tela cheia pelo atalho dele, cada uma no monitor em que está.
    const big = kind === 'ds' ? screensNow().find(s => s.primary)?.rect ?? null : null;
    let steady = 0, tapped = 0;
    const covers = (w: TopWindow, r: Rect) => w.width === r.width && w.height === r.height;
    const both = (first: TopWindow | undefined, other: TopWindow) => {
      if (!first || !big) return false;
      if (covers(first, big) && covers(other, rect)) return true;
      if (Date.now() - tapped > 2500) {
        tapped = Date.now();
        // Se só uma ficou, mais um toque inverteria as duas: a segunda é ajustada direto.
        if (covers(first, big)) return fillScreen(other.hwnd, rect);
        moveWindow(first.hwnd, big.x + 60, big.y + 60, 640, 480); moveWindow(other.hwnd, rect.x + 60, rect.y + 60, 640, 480);
        later(() => tapWindow(first.hwnd, MELON_KEY.windows), 300).unref();
      }
      return false;
    };
    const step = () => {
      if (!runningRetro?.runningId) { secondWindow = undefined; return; }
      const list = topWindows(retroPids()), other = list.find(w => isSecond(kind, w.title));
      const main = list.filter(w => w !== other && !w.owned).sort((a, b) => (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0))[0];
      steady = other && (kind === 'ds' ? both(main, other) : fillScreen(other.hwnd, rect)) ? steady + 1 : 0;
      if (other && steady >= 10) {
        if (main && String(foregroundWindow()) === String(other.hwnd)) frontWindow(main.hwnd);
        return;
      }
      if (Date.now() - start > 60_000) { if (!other) notice('O emulador não abriu a segunda tela neste jogo.'); return; }
      later(step, 300).unref();
    };
    later(step, 500).unref();
  }
  const playMode = new PlayMode({ config: path.join(app.getPath('userData'), 'play-mode.json'), state: pcData('modo-jogo.json') }, {
    screens: screensNow, hdr: hdrNow, wait: ms => new Promise(r => setTimeout(r, pretend ? 1 : ms)),
    photograph: shootScreens, light: list => lightScreens(list, list.length === 1 ? list[0] : screensNow().find(s => s.primary)?.path), restore: backScreens,
    audio: () => outputs(), setAudio: id => setOutput(id),
    plans: async () => pretend ? demoPlans : listPowerPlans(), setPlan: async id => pretend || changePowerPlan(id),
    programs: () => pretend ? fakePrograms.filter(p => !fakeClosed.has(p.exe)) : openPrograms([...installed.values(), ...[...installations.values()].map(i => i.dir), ...catalog.retro.emulators.map(e => path.dirname(e.exe))].filter(Boolean)),
    same: sameProgram, isOpen: exe => pretend ? !fakeClosed.has(exe) : isOpen(exe),
    close: async exe => pretend ? !!fakeClosed.add(exe) : closeProgram(exe), open: async exe => pretend ? fakeClosed.delete(exe) : openProgram(exe),
    takeHdr: () => autoHdr.release(),
    moved: () => { if (!pretend) later(() => {
      if (!win || win.isDestroyed() || !win.isFullScreen()) return;
      const area = screen.getDisplayMatching(win.getBounds()).bounds;
      win.setFullScreen(false); win.setBounds(area); win.setFullScreen(true);
    }, 700).unref(); },
  });
  const modeReady = () => { if (safeMode) throw new Error('Indisponível no modo seguro.'); };
  leaveMode = async () => {
    // O jogo já fechou e o launcher está saindo antes dos 10 segundos: devolve o HDR agora.
    if (!inGame() && autoHdr.pending) autoHdr.restore();
    if (!pretend) await consoleMode?.leave();
  };
  // O Modo Jogo saiu do launcher (decisão do dono: fica no GameModeOn). Se uma versão anterior o deixou ligado, desfaz.
  if (!safeMode && !captureDir) later(() => { if (playMode.on) void Promise.resolve().then(() => playMode.disable()).catch(() => {}); }, 1500).unref();
  const extraButtons = new ExtraButtons(pcData('controles'), gameOptions,
    pretend ? fakePads(path.join(app.getPath('userData'), 'controle-de-teste.bin')) : { list: () => safeMode ? [] : listHid(), open: (info, model) => hidChannel(openHid(info.path), model.pages) },
    () => catalog.settings.extraButtons);
  // ---------- Modo Console ----------
  prepareConsole();
  openGame = () => currentGame()?.title ?? (inGame() ? 'Um jogo' : null);
  restartBlock = () => movingSaves() ? 'Aguarde a cópia dos saves terminar.' : releases.applying ? 'Aguarde a atualização do launcher.' : null;
  handle('console:mode', async (_, change) => {
    if (change === undefined) return consoleMode!.state();
    const kind = change?.kind;
    if (kind === 'restart' || kind === 'signout') {
      if (inGame()) throw new Error('Feche o jogo antes.');
      const wait = restartBlock?.();
      if (wait) throw new Error(wait);
    }
    const next = await consoleMode!.change(change);
    if (kind === 'desktop' && !pretend) win?.minimize();
    return next;
  });
  if (pretend && consoleMode!.desktopless) consoleMode!.measure();
  const optionId = (id: unknown) => { if (typeof id !== 'string' || !id || id.length > 200) throw new Error('Jogo inválido.'); return id; };
  handle('extras:state', () => extraButtons.state());
  handle('extras:set', async (_, pad, button, target) => { modeReady(); await extraButtons.set(pad, button, target); return extraButtons.state(); });
  handle('extras:prepare', (_, pad) => { modeReady(); return extraButtons.prepare(pad); });
  const playOptions = (id: string): PlayOptions => {
    const game = id.startsWith('retro:') ? catalog.retro.games.find(g => g.id === id.slice(6)) : undefined;
    const kind = game?.kind === 'rom' ? screenKind(retroLauncher.resolveEmulator(game)) : null;
    return { hdr: gameOptions.hdr(id), autoHdr: catalog.settings.autoHdr, screens: kind && { kind, choice: gameOptions.screens(id) ?? 'ask', enabled: catalog.settings.twoScreens } };
  };
  handle('gameplay:options', (_, id) => playOptions(optionId(id)));
  handle('gameplay:set', (_, value, key, choice) => {
    const id = optionId(value);
    if (key === 'hdr' && (choice === 'follow' || choice === 'on' || choice === 'off')) gameOptions.setHdr(id, choice);
    else if (key === 'screens' && (choice === 'ask' || choice === 'one' || choice === 'two')) gameOptions.setScreens(id, choice === 'ask' ? null : choice);
    else throw new Error('Opção inválida.');
    return playOptions(id);
  });
  // Os dois programas fariam a mesma coisa ao mesmo tempo. O launcher só avisa: nunca lê a configuração dele nem o fecha.
  handle('gameplay:modeOn', () => pretend ? false : processFiles(f => path.basename(f).toLowerCase() === 'gamemodeon.exe').length > 0);
  const secondState = async (): Promise<SecondScreenState> => { const second = secondScreen() ?? null;
    return { screens: screenItems(), light: gameOptions.secondLight, stream: pretend ? { program: 'Sunshine', open: true, screen: 'TV da sala', code: second ? '{0f1e2d3c-4b5a-5678-9abc-def012345678}' : '', right: false, connected: false } : await streamState(second) }; };
  // Endereços fixos: a interface manda só o nome.
  const secondLinks: Record<string, string> = { sunshine: 'https://github.com/LizardByte/Sunshine/releases/latest', moonlight: 'https://moonlight-stream.org', panel: 'https://localhost:47990/config', virtual: 'https://github.com/VirtualDrivers/Virtual-Display-Driver/releases/latest' };
  handle('screens:list', () => screenItems());
  handle('screens:state', () => secondState());
  handle('screens:light', (_, on) => { gameOptions.setSecondLight(on === true); return secondState(); });
  handle('screens:code', async () => { const { code } = (await secondState()).stream; if (!code) throw new Error('Não consegui achar o código desta tela.'); if (!pretend) clipboard.writeText(code); });
  handle('screens:link', async (_, id) => { const url = typeof id === 'string' && Object.hasOwn(secondLinks, id) ? secondLinks[id] : null; if (!url) throw new Error('Endereço inválido.'); if (!pretend) await shell.openExternal(url); });
  handle('screens:second', (_, id) => {
    const found = screensNow().find(s => !s.primary && modeToken(s.path) === id);
    if (!found) throw new Error('Esta tela não está mais ligada ao PC.');
    gameOptions.setSecond(found.path, !!found.virtual);
    return secondState();
  });
  handle('screens:walls', () => screenArt.all);
  handle('screens:wall', (_, kind) => { if (safeMode || !win || captureDir) throw new Error('Indisponível.'); return screenArt.choose(win, kind); });
  handle('screens:wallClear', (_, kind) => { modeReady(); return screenArt.clear(kind); });
  handle('screens:answer', (_, token, reply) => {
    if (!asking || asking.token !== token) return;
    const r = reply as { choice?: unknown; remember?: unknown } | null;
    if (r && r.choice !== 'one' && r.choice !== 'two' && r.choice !== 'same') throw new Error('Opção inválida.');
    if (r?.choice === 'two' && !secondScreen()) throw new Error('Falta configurar a segunda tela.');
    if (r?.choice === 'two' && !usable(secondScreen())) throw new Error('A segunda tela está apagada. Ligue o monitor ou jogue com uma tela.');
    asking.done(r && { choice: r.choice as ScreenReply['choice'], remember: r.remember === true });
  });
  /** O processo que o launcher abriu nesta partida: só a família dele é congelada. */
  let retroRoot: { pid: number; created: string } | undefined;
  const retroLauncher = new RetroLauncher(catalog, {
    ready: async emu => { lastEmulator = emu; await saveHome.ensureAvailable(emu); await readyPads(emu, launchPad).catch(() => {}); return openScreens(emu); },
    // O RPCS3 só aceita escolher o controle junto de --no-gui, que os argumentos do próprio jogo podem ter tirado.
    extra: (_, args) => args.includes('--no-gui') ? padArgs : [],
    machine: saveHomeMachine,
    statesDir: emu => saveHome.statesDir(emu),
    state: s => {
      const pid = s.phase === 'running' ? retroLauncher.pauseSession?.pid : undefined, created = pid && processCreated(pid);
      retroRoot = pid && created ? { pid, created } : undefined;
      win?.webContents.send('retro:run', s);
    },
    running: game => {
      armCapture('retro:' + game.id, game.title);
      // O emulador abre sem diálogos: só falta garantir que a janela dele venha para a frente.
      if (!safeMode) { gameFront.begin(retroPids, false); gameFront.confirmed(); }
      if (!safeMode) extraButtons.playing(true);
      placeSecond();
    },
    beforeGame: game => { hdrBefore?.('retro:' + game.id); return saves.begin(game); },
    afterGame: async game => { await Promise.allSettled([dualScreens.restore(), litScreen.restore()]); cloudAfter('retro:' + game.id, game.kind === 'rom' ? lastEmulator : undefined); later(() => void retro.refreshFolders().catch(() => {}), 4000).unref(); return saves.end(game); },
    saveError: () => win?.webContents.send('retro:saveError'),
    stopped: () => {
      endGameWindow();
      extraButtons.playing(false);
      settleScreens();
      hud?.close();
      overlay?.dismiss('quit');
      if (typeof shortcutApp === 'string') disarmCapture();
      win?.webContents.send('retro:changed');
      if (!catalog.settings.returnAfterGame || playing) return;
      if (win?.isMinimized()) win.restore();
      win?.show();
      win?.focus();
    },
  });
  runningRetro = retroLauncher;
  const retroPids = () => {
    const exe = retroLauncher.executable?.toLowerCase();
    return new Set(exe ? processFiles(file => file.toLowerCase() === exe).map(p => p.pid) : []);
  };
  handle('retro:resume', async (_, id) => resumeView(await retroLauncher.resume(id)));
  handle('retro:launch', async (_, id, emulatorId, resume) => {
    if (!retroLauncher.busy) launchPad = confirmedBy(padsNow?.() ?? [], input?.activePlayer);
    if (releases.applying) throw new Error('Aguarde a atualização do launcher.');
    if (captureDir) throw new Error('Indisponível no modo captura.');
    if (backup.writing) throw new Error('Aguarde o backup.');
    // Jogar de novo o jogo que já está aberto volta para ele.
    if (id === retroLauncher.runningId && resumeGame?.()) return;
    if (session || externalPending || externalRunning) throw new Error('Feche o jogo de PC antes de abrir um jogo retrô.');
    if (configuring) throw new Error('Feche o emulador aberto para configuração antes de jogar.');
    if (saves.writing) throw new Error('Aguarde a operação de saves antes de jogar.');
    await cloudBefore('retro:' + id, typeof emulatorId === 'string' ? emulatorId : null);
    screenPlan = null;
    if (!retroLauncher.busy) screenPlan = await chooseScreens(id, emulatorId);
    if (session || externalPending || externalRunning) throw new Error('Feche o jogo de PC antes de abrir um jogo retrô.');
    await retroLauncher.launch(id, emulatorId, resume === true);
  });
  // "Escanear agora": um console (id) ou todos (null). Resolve quando a leitura termina.
  handle('retro:scan', async (_, system) => {
    if (system !== null && !systemById(system)) throw new Error('Console inválido.');
    await scanner!.scan(system);
    return retro.state();
  });
  void scanner.start();
  if (!safeMode && !captureDir) later(() => void retro.refreshFolders().catch(() => {}), 3000).unref();
  if (!safeMode) later(() => cloud?.start(), 4000).unref();
  if (!safeMode) later(() => void driveRoms?.start().catch(() => {}), 6000).unref();
  if (!safeMode) later(() => void emulators.start().catch(() => {}), 7000).unref();

  const details = new GameDetails(app.getPath('userData'), catalog);
  handle('game:achievements', async (_, id, refresh) => {
    await checkPlayer();
    await refreshing;
    const player = steamId64;
    const result = await details.achievements(id, player, refresh === true);
    await checkPlayer();
    await refreshing;
    return player === steamId64 ? result : { status: 'no-player' };
  });
  async function readBacklog(id: number | string) {
    if (externalId(id)) return catalog.playerBacklog(id, null);
    await checkPlayer();
    await refreshing;
    return catalog.playerBacklog(id, steamId64);
  }
  handle('backlog:get', (_, id) => readBacklog(id));
  handle('backlog:save', async (_, id, data) => {
    await catalog.saveJournal(id, data);
    return readBacklog(id);
  });
  handle('backlog:open', async (_, id, index) => {
    const url = catalog.guide(id, index);
    if (captureDir) throw new Error('Indisponível na captura.');
    try { await shell.openExternal(url); }
    catch { throw new Error('Não foi possível abrir o guia.'); }
  });
  const appIdOf = (id: unknown) => {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) throw new Error('Jogo inválido.');
    return id;
  };
  const detailsView = new DetailsView(() => win, s => win?.webContents.send('details:state', s));
  handle('details:show', (_, rect) => {
    const url = catalog.settings.detailsURL;
    if (!url || !validRect(rect) || captureDir) return false;
    detailsView.show(url, rect);
    return true;
  });
  handle('details:hide', () => detailsView.hide());
  // v1.2 (C1): aba do Discord. A interface só manda o retângulo e comandos fixos.
  discordView = new DiscordView(() => win, s => win?.webContents.send('discord:state', s));
  // Só nos testes de interface: não há controle físico para clicar no site.
  if (process.env.UI_PROFILE === app.getPath('userData')) discordView.padClick = () => process.env.UI_PAD_CLICK === '1';
  const discordAllowed = () => !safeMode && !captureDir && catalog.settings.discordTab;
  handle('discord:show', (_, rect) => {
    if (!discordAllowed() || !validRect(rect)) return false;
    return discordView!.show(rect);
  });
  handle('discord:hide', () => discordView!.hide());
  handle('discord:cover', () => discordView!.cover());
  handle('discord:engage', () => discordView!.engage());
  handle('discord:release', () => discordView!.release());
  handle('discord:key', async (_, token) => {
    if (token === null) { discordView!.endTyping(); return true; }
    return discordView!.key(token);
  });
  handle('discord:end', () => discordView!.destroy());
  handle('discord:state', () => discordView!.state());
  handle('discord:command', (_, cmd, amount) => discordView!.command(cmd, amount));
  handle('details:command', (_, cmd, amount) => detailsView.command(cmd, amount));
  handle('sounds:import', async () => {
    if (safeMode || !win || captureDir) throw new Error('Indisponível.');
    return sounds.import(win);
  });
  handle('music:get', () => catalog.music ?? null);
  handle('music:import', () => {
    if (captureDir) throw new Error('Indisponível na captura.');
    return music.import(needWin());
  });
  handle('music:remove', () => music.remove());
  handle('library-video:get', () => libraryVideos.current());
  handle('library-video:choose', () => {
    if (captureDir) throw new Error('Indisponível na captura.');
    return libraryVideos.choose(needWin());
  });
  handle('library-photo:get', () => libraryPhotos.current());
  handle('library-photo:choose', () => {
    if (captureDir) throw new Error('Indisponível na captura.');
    return libraryPhotos.choose(needWin());
  });
  handle('sounds:remove', (_, id) => {
    if (safeMode) throw new Error('Indisponível no modo seguro.');
    return sounds.remove(id);
  });
  handle('consoleSound:import', async (_, id) => {
    if (safeMode || !win || captureDir) throw new Error('Importação indisponível.');
    return await consoleSounds.import(win, id) ? retro.state() : null;
  });
  handle('consoleSound:remove', async (_, id) => {
    if (safeMode) throw new Error('Indisponível no modo seguro.');
    await consoleSounds.remove(id);
    return retro.state();
  });
  handle('avatar:import', async () => {
    if (!win || captureDir) throw new Error('Indisponível.');
    return avatars.import(win);
  });
  handle('avatar:create', (_, bytes) => avatars.create(bytes));
  handle('avatar:save', (_, avatar) => catalog.saveAvatar(avatar));
  const news = new SteamNews();
  const socialDemo=!!captureDir && process.env.CAPTURE_SOCIAL==='1';
  const eligibleNews=()=>{
    const saved=catalog.snapshot();
    const own=saved.library?.steamId64===steamId64 && !!steamId64;
    const recent=new Map(catalog.recentSessions(steamId64,Infinity).map(s=>[s.appId,Math.floor(s.lastEnd/1000)]));
    const games=saved.library?.games??[];
    return newsGames(own?games:games.map(g=>({...g,lastPlayed:0})),saved.userData.favorites,saved.organization.hidden,Date.now(),recent);
  };
  handle('profile:friends', async ():Promise<FriendsResult>=>{
    if(socialDemo)return {status:'ok',friends:[
      {id:'76561197960265731',name:'Lia',online:true,playing:'Jardim Estelar'},
      {id:'76561197960265732',name:'Rafa',online:true},
      {id:'76561197960265733',name:'Bia',online:false,lastGame:'Órbita Perdida'},
    ]};
    if(captureDir)return {status:'no-key'};
    try {
      await checkPlayer();
      await refreshing;
      const player=steamId64, credential=catalog.encryptedSteamKey;
      if(!player)return {status:'no-player'};
      const key=await readSteamKey(catalog);
      if(!key)return {status:'no-key'};
      if(player!==steamId64||credential!==catalog.encryptedSteamKey)return {status:'unavailable'};
      const result=await friends.read(player,key);
      await checkPlayer();
      await refreshing;
      return player===steamId64&&credential===catalog.encryptedSteamKey?result:{status:'unavailable'};
    }catch{return {status:'unavailable'};}
  });
  handle('news:list', async ():Promise<NewsResult>=>{
    if(socialDemo&&simulated){
      const appId=simulated.library.games[0].appId, date=Math.floor(Date.now()/1000);
      return {partial:false,items:[
        {appId,id:appId+'-1',kind:'patch',title:'Atualização 1.4 · Melhorias de desempenho',date},
        {appId,id:appId+'-2',kind:'event',title:'Festival de verão começa nesta sexta',date:date-86400},
        {appId,id:appId+'-3',kind:'dlc',title:'Nova DLC · Caminhos do Vale',date:date-172800},
      ]};
    }
    if(captureDir)return {items:[],partial:false};
    await checkPlayer();
    await refreshing;
    const player=steamId64;
    const result=await news.read(eligibleNews());
    await checkPlayer();
    await refreshing;
    const allowed=new Set(eligibleNews().map(g=>g.appId));
    return {...result,items:player===steamId64?result.items.filter(item=>allowed.has(item.appId)):[]};
  });
  handle('news:open', async (_,id)=>{
    if(captureDir)throw new Error('Indisponível na captura.');
    await checkPlayer();
    await refreshing;
    const url=news.link(id,eligibleNews());
    if(!url)throw new Error('Publicação indisponível.');
    try{await shell.openExternal(url);}
    catch{throw new Error('Não foi possível abrir a publicação.');}
  });
  handle('statistics:read', async ():Promise<StatisticsReport>=>{
    if(captureDir && process.env.CAPTURE_STATS==='1' && simulated)return previewStatistics();
    await checkPlayer();
    await refreshing;
    const player=steamId64;
    const saved=catalog.snapshot();
    const retro=catalog.retro;
    const pc=new Map([...(saved.library?.games??[]),...externalGames()].map(g=>[g.id,g]));
    const sessions=new Map(catalog.statisticsSessions(player));
    const favorites=new Set(saved.userData.favorites);
    const franchises=new Map<string,string>();
    for(const franchise of saved.organization.franchises)for(const id of franchise.gameIds)if(!franchises.has(id))franchises.set(id,franchise.name);
    // Mantém sessões de jogos removidos, inclusive quando sua loja estiver desativada.
    const ids=new Set([...pc.keys(),...Object.keys(saved.userData.progress),...[...sessions].filter(([,s])=>s.length).map(([id])=>id)]);
    const games:StatGame[]=[...ids].map(id=>{
      const g=pc.get(id);
      const platform=storeOf(id);
      return {id,title:saved.organization.titles[id]??g?.name??localGames?.nameOf(id)??'Jogo '+id,platform,retro:false,
        favorite:favorites.has(id),franchise:franchises.get(id),progress:saved.userData.progress[id],
        steamMinutes:platform==='Steam'&&player&&saved.library?.steamId64===player?g?.playtimeMin:undefined,
        sessions:sessions.get(id)??[]};
    });
    const retroGames=new Map(retro.games.map(g=>[g.id,g]));
    for(const [id,played] of Object.entries(retro.play)){
      if(!played.sessions.length)continue;
      const game=retroGames.get(id);
      games.push({id,title:game?displayTitle(retro,game):'Jogo retrô '+id,retro:true,
        platform:systemById(game?.system)?.name??'Retrô',favorite:played.favorite,
        genre:retro.meta?.[id]?.genre,studio:retro.meta?.[id]?.dev,sessions:played.sessions});
    }
    const [steam,recentRetro]=await Promise.all([details.cachedTotals(player),ra.cachedTotals()]);
    // Se a Steam mudou durante a leitura do disco, a próxima abertura refaz a consulta.
    if(player!==steamId64)throw new Error('A conta Steam mudou. Abra as estatísticas novamente.');
    return {...calculateStatistics(games),achievements:{steam,retro:recentRetro}};
  });
  // Estante de conquistas (v1.2, C3): só caches locais e arquivos do RPCS3, nunca a rede.
  const shelf = achievementsHere = new AchievementShelfService({
    saved: async () => cloud?.launcher.achievements() ?? [],
    steamKey: () => !!catalog.encryptedSteamKey,
    steam: async () => {
      const hidden = new Set(catalog.snapshot().organization.hidden);
      return (await details.cachedShelf(steamId64)).filter(s => !hidden.has('steam:' + s.appId));
    },
    steamGame: appId => {
      const game = catalog.snapshot().library?.games.find(g => g.source === 'steam' && g.appId === appId);
      return game && { id: game.id, name: catalog.snapshot().organization.titles[game.id] ?? game.name };
    },
    ra: () => ra.cachedShelf(),
    retroGames: () => catalog.retro.games,
    trophies,
  });
  const sample = pcFixture && process.env.CAPTURE_STEPS?.includes('achievement-shelf') ? captureShelf() : null;
  handle('achievements:shelf', () => sample ? { games: sample.games, totals: sample.totals, sources: sample.sources } : shelf.shelf());
  handle('achievements:refresh', () => sample || raFixture ? { status: 'ok', changed: false, more: false } : ra.syncAccount());
  handle('achievements:shelfGame', (_, source, key) => sample ? sample.game(source, key) : shelf.game(source, key));
  const backupDemo=!!simulated&&process.env.CAPTURE_BACKUP==='1';
  const backupSummary={created:Date.now(),games:86,manuals:3,captures:8,files:49,bytes:18245210};
  const backup=new BackupService({
    root:app.getPath('userData'),catalog,captureBase:()=>captures.base(),
    captureDirectories:()=>captures.backupDirectories([
      ...(catalog.snapshot().library?.games??[]).map(game=>game.appId),
      ...catalog.retro.games.map(game=>game.id),...installations.keys(),
    ]),
    busy:()=>!!session||!!externalPending||!!externalRunning||!!runningRetro?.busy||saves.writing||movingSaves(),
  });
  // Consulta só depois da inicialização. Ações da interface nunca trazem URL ou caminho.
  const updateFixture = !!captureDir && process.env.CAPTURE_STEPS?.includes('updates-');
  handle('updates:state', () => updateFixture ? { phase: 'available', version: '1.0.1', previous: '0.9.9' } : releases.state());
  handle('updates:command', (_, action) => releases.command(action));
  if (!captureDir) void createUpdateSource(async () => {
    await catalog.flush();
    if (session || externalPending || externalRunning || runningRetro?.busy || saves.writing || backup.writing || movingSaves()) return true;
    if (await getRunningAppId()) return true;
    const targets = installations.size ? await gameTargets(file => !!processGame(installations, file)) : [];
    return targets.length > 0 || !!session || !!externalPending || !!externalRunning || !!runningRetro?.busy || saves.writing || backup.writing || movingSaves();
  }, saveHomeMachine.local).then(source => {
    releases = new Releases(source, version => notice(`O GameModeLauncher ${version} saiu. Para atualizar, abra Configurações → Sistema.`));
    // v1.1: com a atualização automática desligada, nada é consultado ao abrir.
    if (catalog.settings.autoUpdate) void releases.start();
  }).catch(() => {});
  handle('backup:export',async(_,includeCaptures)=>{
    if (releases.applying) throw new Error('Aguarde a atualização do launcher.');
    if(typeof includeCaptures!=='boolean')throw new Error('Opção inválida.');
    if(backupDemo)return backupSummary;
    if(captureDir)throw new Error('Indisponível na captura.');
    const picked=await dialog.showOpenDialog(needWin(),{title:'Pasta de destino do backup',properties:['openDirectory','createDirectory']});
    if(picked.canceled||!picked.filePaths[0])return null;
    try{return (await backup.export(picked.filePaths[0],includeCaptures)).summary;}
    catch{throw new Error('Não foi possível exportar. Confira os arquivos e o destino.');}
  });
  // v1.1: a interface só sabe se existe um backup indicado pelo GameModeHub, nunca o caminho.
  handle('backup:hubSuggested',()=>!!catalog.hubSuggestions.importBackup);
  handle('backup:review',async(_,fromHub)=>{
    backup.cancel();
    if(backupDemo)return {...backupSummary,token:'demonstracao'};
    if(captureDir)throw new Error('Indisponível na captura.');
    const hub=fromHub===true?catalog.hubSuggestions.importBackup:undefined;
    const picked=hub?{canceled:false,filePaths:[hub]}:await dialog.showOpenDialog(needWin(),{title:'Selecione a pasta .launcher-backup',
      defaultPath:catalog.hubSuggestions.importBackup,properties:['openDirectory']});
    if(picked.canceled||!picked.filePaths[0])return null;
    // A revisão e a confirmação são as mesmas de uma importação escolhida à mão.
    try{return await backup.review(picked.filePaths[0]);}
    catch{throw new Error('Backup incompatível, incompleto ou alterado.');}
  });
  handle('backup:cancel',()=>backup.cancel());
  handle('backup:confirm',async(_,token)=>{
    if (releases.applying) throw new Error('Aguarde a atualização do launcher.');
    if(captureDir)throw new Error('Indisponível na captura.');
    try{await backup.confirm(token);}
    catch{throw new Error('Importação interrompida. Feche os jogos e revise o backup novamente.');}
    relaunch();
  });
  const restore = new RestoreRequest();
  let gpu: Promise<string> | undefined;
  function gpuSummary() {
    if (captureDir) return Promise.resolve('Adaptador de demonstração');
    // A consulta é sob demanda e tem prazo para não travar a tela se a GPU estiver indisponível.
    return gpu ??= new Promise(resolve => {
      const timer = setTimeout(() => resolve('Indisponível'), 2000);
      timer.unref();
      void app.getGPUInfo('basic').then(info => resolve(gpuLabel(info, privateHomes)), () => resolve('Indisponível'))
        .finally(() => clearTimeout(timer));
    });
  }
  const diagnosticSummary = async (): Promise<DiagnosticSummary> => ({
    version: app.getVersion(), electron: process.versions.electron ?? 'Indisponível', windows: windowsVersion(), gpu: await gpuSummary(),
    pc: previewLibrary()?.games.length ?? ((catalog.snapshot().library?.games.length ?? 0) + installations.size),
    retro: catalog.retro.games.length, safe: safeMode,
    providers: {
      'Steam Web API': !!catalog.encryptedSteamKey, SteamGridDB: !!catalog.encryptedGridKey,
      ScreenScraper: !!catalog.encryptedScreenCredentials, RetroAchievements: !!catalog.encryptedRaCredentials,
    },
  });
  handle('diagnostic:summary', diagnosticSummary);
  handle('diagnostic:export', async () => {
    const picked = await dialog.showSaveDialog(needWin(), {
      title: 'Exportar diagnóstico', defaultPath: `diagnostico-launcher-${new Date().toISOString().slice(0, 10)}.txt`,
      filters: [{ name: 'Arquivo de texto', extensions: ['txt'] }],
    });
    if (picked.canceled || !picked.filePath) return false;
    try {
      if (path.extname(picked.filePath).toLowerCase() !== '.txt' || !await noLinks(path.dirname(picked.filePath))) throw new Error('Destino inválido.');
      const report = diagnosticText(await diagnosticSummary(), await logs.export(), privateHomes);
      await fs.writeFile(picked.filePath, report, { flag: 'wx' });
      return true;
    } catch { throw new Error('Não foi possível exportar. Escolha um novo arquivo.'); }
  });
  handle('defaults:prepare', (_, area) => {
    if (catalog.snapshot().readOnly) throw new Error('Catálogo somente leitura.');
    return restore.prepare(area);
  });
  handle('defaults:cancel', () => restore.cancel());
  handle('defaults:confirm', async (_, token) => {
    if (captureDir || releases.applying || backup.writing) throw new Error('Restauração indisponível.');
    const area = restore.use(token);
    if (area === 'retro' && runningRetro?.busy) throw new Error('Feche o jogo retrô para restaurar os padrões.');
    try { await catalog.restoreDefaults(area, previous => saveResetBackup(app.getPath('userData'), area, previous)); }
    catch { throw new Error('Não foi possível guardar a cópia ou restaurar os padrões.'); }
    void logs.write(`Padrões restaurados (${area})`);
    if (area === 'retro') win?.webContents.send('retro:changed');
    if (area === 'controls') {
      win?.webContents.send('controllers:changed', catalog.controllers);
      overlay?.window?.webContents.send('controllers:changed', catalog.controllers);
    }
    if (area === 'quick') overlay?.window?.webContents.send('quick:settings', catalog.settings);
    return { settings: catalog.settings, homeMotion: catalog.snapshot().homeMotion };
  });
  // Saídas de som: a tela recebe um código, nunca o id do aparelho no Windows.
  const outputToken = (id: string) => createHash('sha256').update(id).digest('hex').slice(0, 16);
  let demoOutput = 0;
  const outputs = () => captureDir || sandbox ? ['TV da sala', 'Fones de ouvido', 'Caixas de som'].map((name, i) => ({ id: 'demo' + i, name, active: i === demoOutput })) : audioOutputs();
  const outputView = () => outputs().map(({ id, name, active }) => ({ id: outputToken(id), name, active }));
  handle('audio:list', () => outputView());
  const setOutput = (id: string) => { if (!captureDir && !sandbox) return setAudioOutput(id); demoOutput = Number(id.slice(4)); return true; };
  handle('audio:choose', (_, token) => {
    const found = outputs().find(o => outputToken(o.id) === token);
    if (!found) throw new Error('Esta saída de som não está mais ligada.');
    if (!setOutput(found.id)) throw new Error('O Windows não deixou trocar a saída de som.');
    return outputView();
  });
  handle('mods:status',event=>{
    if(event.sender===overlay?.window?.webContents&&!overlay.quick)return {sync:'unset',hub:'unset'};
    return backupDemo?{sync:'ready',hub:'ready'}:modStatus(catalog.modApps);
  });
  handle('mods:choose',async(_,id)=>{
    if(!validModApp(id)||captureDir)throw new Error('Aplicativo inválido.');
    const picked=await dialog.showOpenDialog(needWin(),{title:'Escolher executável',properties:['openFile'],
      filters:[{name:'Aplicativo do Windows',extensions:['exe']}]});
    if(!picked.canceled&&picked.filePaths[0]){
      const file=picked.filePaths[0];
      if(!await executable(file))throw new Error('Escolha um executável válido.');
      await catalog.saveModApp(id,file);
    }
    return modStatus(catalog.modApps);
  });
  handle('mods:forget',async(_,id)=>{
    if(!validModApp(id)||captureDir)throw new Error('Aplicativo inválido.');
    await catalog.saveModApp(id);
    return modStatus(catalog.modApps);
  });
  handle('mods:open',async(event,id)=>{
    if(captureDir||event.sender===overlay?.window?.webContents&&!overlay.quick)throw new Error('Indisponível neste painel.');
    return openModApp(catalog.modApps,id);
  });
  handle('profile:recent', async () => {
    await refreshing;
    return catalog.recentSessions(steamId64);
  });
  // A galeria retrô compartilha leitura e miniaturas. O seletor valida o ID no catálogo.
  handle('captures:list', (_, id) => captures.list(typeof id === 'string' ? id : appIdOf(id)));
  handle('captures:open', (_, id) => {
    if (captureDir) throw new Error('Indisponível na captura.');
    return captures.openFolder(typeof id === 'string' ? id : appIdOf(id));
  });
  handle('captures:remove', (_, id, file) => captures.remove(appIdOf(id), file));
  handle('captures:chooseDir', async () => {
    if (!win || captureDir) throw new Error('Indisponível.');
    const result = await dialog.showOpenDialog(win, { title: 'Pasta das capturas', defaultPath: captures.base(),
      properties: ['openDirectory', 'createDirectory'] });
    if (result.canceled || !result.filePaths[0]) return catalog.capturesDir ?? null;
    await catalog.saveCapturesDir(result.filePaths[0]);
    return catalog.capturesDir ?? null;
  });
  handle('captures:resetDir', async () => {
    await catalog.saveCapturesDir(null);
    return null;
  });
  handle('captures:base', () => captures.base());
  handle('settings:save', async (_, patch, migrate) => {
    if (patch && typeof patch==='object' && ('returnAfterGame' in patch || 'shutdownOnMenuExit' in patch))
      throw new Error('Confirme a alteração em Início e saída.');
    const previous = catalog.settings;
    const before = previous.detailsURL;
    const saved = await catalog.saveSettings(patch, migrate === true);
    overlay?.window?.webContents.send('quick:settings',saved);
    if (saved.detailsURL !== before) detailsView.reset();
    if (!saved.discordTab) discordView?.destroy();
    if (saved.autoFranchises && !previous.autoFranchises) offerFranchises?.();
    if (saved.epicLibrary!==previous.epicLibrary || saved.gogLibrary!==previous.gogLibrary) {
      // Aguarda a leitura anterior e usa as opções já persistidas para evitar resultados obsoletos.
      if(refreshing)await refreshing;
      const result=previewLibrary()??await refreshLibrary();
      win?.webContents.send('library:updated',result);
    }
    return saved;
  });
  handle('game:trailer', (_, id) => pcFixture ? null : details.trailer(id));
  handle('catalog:get', async () => {
    const snapshot = { ...catalog.snapshot(), consoleStartup:consoleStartup && !captureDir };
    if (simulated) return { ...snapshot, ...simulated, library:previewLibrary(), onboardingDone: true, migrated: true,
      settings:storeDemo?{...snapshot.settings,epicLibrary:true,gogLibrary:true}:snapshot.settings };
    if (snapshot.library) {
      snapshot.library = forPlayer(snapshot.library);
      snapshot.library = { ...snapshot.library, games: await backdrops?.attach(snapshot.library.games.map(g => ({ ...g }))) ?? snapshot.library.games };
    }
    return snapshot;
  });
  handle('catalog:motion', (_, enabled, migrate) => catalog.saveHomeMotion(enabled, migrate));
  handle('catalog:saveUser', (_, data, migrate) => catalog.saveUser(data, migrate === true));
  handle('library:refresh', () => previewLibrary() ?? refreshLibrary());
  handle('game:launch', async (_e, appId: number | string) => {
    if (releases.applying) throw new Error('Aguarde a atualização do launcher.');
    if(backup.writing)throw new Error('Aguarde o backup.');
    if (externalId(appId)) {
      if(externalRunning?.id===appId && resumeGame?.())return;
      const entry=installations.get(appId);
      if(captureDir||!entry||!storeVisible(entry.store)||session||externalPending||externalRunning||runningRetro?.busy)
        throw new Error('Instalação indisponível ou outro jogo em execução.');
      await cloudBefore(appId);
      if(session||externalPending||externalRunning||runningRetro?.busy)throw new Error('Já existe um jogo em execução ou iniciando.');
      const pending: { id:string;start:number;opening:boolean }={id:appId,start:Date.now(),opening:true};
      externalPending=pending;
      try {
        if(!safeMode)gameFront.begin(()=>externalPids(appId),catalog.settings.launchOnTop);
        hdrBefore?.(appId);
        await launchExternal(entry,uri=>shell.openExternal(uri),undefined,async e=>{
          // O atalho leva pasta e argumentos; o próprio Windows pede a permissão de administrador.
          const file=path.join(app.getPath('userData'),'abrir-jogo.lnk');
          const args=(e.args??[]).map(a=>a===''||/[\s"]/.test(a)?'"'+a.replace(/(\\*)"/g,'$1$1\\"').replace(/(\\+)$/,'$1$1')+'"':a).join(' ');
          if(!shell.writeShortcutLink(file,{target:e.exe,args,cwd:e.cwd??e.dir})||await shell.openPath(file))throw new Error();
        });
        pending.opening=false;
        if (!externalRunning) emitExternal(appId,'launching');
      } catch {
        externalPending=undefined;
        gameFront.end();
        throw new Error(entry.store==='local'?'Não foi possível abrir o arquivo do jogo.':'Não foi possível iniciar o jogo pela loja.');
      }
      return;
    }
    if (session?.running && session.appId === appId && resumeGame?.()) return;
    if (externalRunning || externalPending) throw new Error('Já existe um jogo em execução ou iniciando.');
    if (simulated || typeof appId !== 'number' || !Number.isInteger(appId) || appId <= 0 || appId > 0xffffffff) throw new Error('Jogo inválido.');
    if (!session?.running || session.appId !== appId) await cloudBefore('steam:' + appId);
    if (externalRunning || externalPending) throw new Error('Já existe um jogo em execução ou iniciando.');
    await launch(appId);
  });
  // v1.4: jogos da conta que não estão no PC e instalação pela Steam.
  const owned = new OwnedGames(path.join(app.getPath('userData'), 'owned.json'));
  handle('steam:owned', async (_, force): Promise<OwnedResult> => {
    if (simulated) return { status: 'ok', games: demoOwned() };
    if (franchiseTest) offerFranchises?.();
    if (franchiseTest) return { status: 'ok', games: testGames().filter(g => g.id.startsWith('steam:')).map(g => ({ id: g.id, source: 'steam', store: 'steam', appId: Number(g.id.slice(6)), name: g.name, installed: false, sizeBytes: 0, playtimeMin: 0, lastPlayed: 0 })) };
    await refreshing;
    const player = steamId64;
    if (!player) return { status: 'no-player', games: [] };
    const result = await owned.read(player, await readSteamKey(catalog).catch(() => null), force === true);
    offerFranchises?.();
    return player === steamId64 ? result : { status: 'unavailable', games: [] };
  });
  const family = new SteamFamily(() => captureDir ? null : steamDir, () => steamId64 ? String(BigInt(steamId64) - 76561197960265728n) : null);
  handle('steam:family', async (): Promise<{ ids: number[]; games: Game[] }> => {
    await refreshing;
    const found = await family.read();
    return { ids: [...found?.ids ?? []], games: found?.games ?? [] };
  });
  // v1.6: Epic e GOG não instalados. O cliente da loja confirma e baixa.
  handle('stores:owned', async (): Promise<Game[]> => {
    if (simulated) return [];
    await refreshing;
    return [...storeOwned.values()].filter(g => !installations.has(g.id)).map(g => ({ id: g.id, source: g.id.startsWith('epic:') ? 'epic' : 'gog', appId: 0,
      name: g.name, installed: false, sizeBytes: 0, playtimeMin: 0, lastPlayed: 0, cover: storeCover(g.id) }));
  });
  let storeInstall: NodeJS.Timeout | undefined;
  handle('stores:install', async (_e, id: unknown) => {
    const game = typeof id === 'string' ? storeOwned.get(id) : undefined;
    if (captureDir || !game || installations.has(game.id)) throw new Error('Jogo inválido.');
    await shell.openExternal(game.install);
    // Olha de minuto em minuto, por até 6 horas, até o jogo aparecer instalado.
    clearInterval(storeInstall);
    let tries = 0;
    storeInstall = setInterval(async () => {
      if (!win || win.isDestroyed() || ++tries > 360) { clearInterval(storeInstall); return; }
      const now = await scanStores(catalog.settings.epicLibrary, catalog.settings.gogLibrary, epicHome()).catch(() => null);
      if (!now?.has(game.id)) return;
      clearInterval(storeInstall);
      win?.webContents.send('library:updated', await refreshLibrary());
    }, 60_000);
    storeInstall.unref();
  });
  // v1.6: jogos de fora das lojas. A interface manda ids, tokens, nome e argumentos; nunca caminhos.
  const locals = () => { if (captureDir || !localGames) throw new Error('Indisponível no modo captura.'); return localGames; };
  const pickGame = async () => {
    const picked = await dialog.showOpenDialog(needWin(), { title: 'Escolha o jogo', properties: ['openFile', 'dontAddToRecent'],
      filters: [{ name: 'Jogos e atalhos', extensions: ['exe', 'lnk'] }] });
    return picked.canceled ? undefined : picked.filePaths[0];
  };
  const localIdle = (id: unknown) => { if (externalRunning?.id === id || externalPending?.id === id) throw new Error('Feche o jogo antes de mudar isso.'); };
  handle('local:candidates', () => locals().candidates());
  handle('local:pick', async () => { const file = await pickGame(); return file ? locals().picked(file) : null; });
  handle('local:add', (_, token, name) => locals().add(token, name));
  handle('local:details', (_, id) => locals().details(id));
  handle('local:save', (_, id, name, args) => { localIdle(id); return locals().save(id, name, args); });
  handle('local:relocate', async (_, id) => { localIdle(id); const file = await pickGame(); if (file) await locals().relocate(id, file); return !!file; });
  handle('local:cover', async (_, id, clear) => {
    if (clear === true) { await locals().setCover(id, null); return true; }
    const picked = await dialog.showOpenDialog(needWin(), { title: 'Escolha a capa', properties: ['openFile'], filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
    if (picked.canceled || !picked.filePaths[0]) return false;
    await locals().setCover(id, picked.filePaths[0]);
    return true;
  });
  handle('local:remove', (_, id) => { localIdle(id); return locals().remove(id); });
  let installTimer: NodeJS.Timeout | undefined;
  /** Relê os manifestos enquanto houver download, para mostrar o andamento e o fim. */
  function followInstall() {
    clearInterval(installTimer);
    let idle = 0;
    installTimer = setInterval(async () => {
      if (!win || win.isDestroyed()) { clearInterval(installTimer); return; }
      const updated = await refreshLibrary().catch(() => null);
      if (!updated) return;
      win.webContents.send('library:updated', updated);
      // Sem nada baixando por 5 minutos (instalação cancelada ou concluída), para de olhar.
      idle = updated.games.some(g => g.download !== undefined) ? 0 : idle + 1;
      if (idle >= 20) clearInterval(installTimer);
    }, 15_000);
    installTimer.unref();
  }
  handle('steam:install', async (_e, appId: unknown) => {
    if (captureDir || typeof appId !== 'number' || !Number.isInteger(appId) ||
        !owned.has(appId) && !family.has(appId) && !catalog.snapshot().library?.games.some(g => g.appId === appId && !g.installed)) throw new Error('Jogo inválido.');
    const before = new Set(topWindows(steamPids()).map(w => String(w.hwnd)));
    await shell.openExternal('steam://install/' + appId);
    followInstall();
    // A janela de confirmação é da Steam e pode nascer atrás do launcher em tela cheia.
    let tries = 0;
    const front = setInterval(() => {
      const found = topWindows(steamPids()).find(w => w.title.trim() && !passiveWindow(w) && !before.has(String(w.hwnd)));
      if (found) frontWindow(found.hwnd);
      if (found || ++tries > 60) clearInterval(front);
    }, 500);
    front.unref();
  });
  handle('steam:open', async (_e, appId: number) => {
    if (simulated || !Number.isInteger(appId) || appId <= 0 || appId > 0xffffffff) throw new Error('Jogo inválido.');
    await shell.openExternal(`steam://nav/games/details/${appId}`);
  });
  handle('steam:openSettings', async (_event, ...args) => {
    // Só abre o destino fixo, a pedido da janela validada por handle().
    if (captureDir || args.length !== 0) return false;
    try {
      await shell.openExternal('steam://open/settings');
      return true;
    } catch {
      return false;
    }
  });
  // v1.1: mostra o diálogo da Steam que pediu atenção durante a abertura.
  handle('steam:showAttention', () => {
    const hwnd = steamQuiet.attentionWindow;
    if (hwnd === undefined) return false;
    // Revalida que a janela continua sendo da Steam antes de trazê-la para a frente.
    const live = topWindows(steamPids()).some(w => String(w.hwnd) === String(hwnd));
    steamQuiet.attentionWindow = undefined;
    gameFront.uncover();
    return live && restoreWindow(hwnd);
  });
  // v1.1 (C7): configuração de controle do jogo no Steam Input. A Steam não tem API para isso.
  handle('steam:controllerConfig', async (_e, appId: number) => {
    if (simulated || !Number.isInteger(appId) || appId <= 0 || appId > 0xffffffff) throw new Error('Jogo inválido.');
    await shell.openExternal(`steam://controllerconfig/${appId}`);
  });
  handle('app:quit', () => app.quit());
  // v1.3: página oficial de cada chave, aberta no navegador do usuário. A interface manda só o nome do provedor.
  handle('keys:page', async (_, provider) => {
    if (!Object.hasOwn(keyPages, String(provider))) throw new Error('Provedor inválido.');
    if (!captureDir) await shell.openExternal(keyPages[provider as KeyProvider]);
  });
  // Colar pelo controle: só devolve texto com cara de chave, nunca o conteúdo geral da área de transferência.
  handle('keys:paste', async () => {
    const text = captureDir ? '' : (await clipboard.readText()).slice(0, 200).trim();
    return /^[A-Za-z0-9_-]{16,128}$/.test(text) ? text : null;
  });
  // ---- Perfis de pessoas (v1.3) ----
  const profilesState = async (): Promise<ProfilesState> => {
    const root = simulated ? null : await discovery?.catch(() => null);
    return { active: profiles.activeId, list: profiles.list,
      accounts: simulated ? [{ id: '76561197960265729', name: 'Conta de exemplo' }] : root ? await steamAccounts(root) : [] };
  };
  handle('profiles:state', profilesState);
  handle('profiles:create', async (_, input: ProfileInput, retro) => {
    if (captureDir) throw new Error('Indisponível na captura.');
    await profiles.create(input, retro === true ? catalog.retro : undefined);
    return profilesState();
  });
  handle('profiles:edit', async (_, id, input: ProfileInput) => {
    await profiles.edit(id, input);
    // Outra conta no perfil em uso vale na hora: biblioteca, amigos e conquistas são refeitos.
    if (id === profiles.activeId) void checkPlayer();
    return profilesState();
  });
  handle('profiles:remove', async (_, id) => {
    await profiles.remove(id, dir => shell.trashItem(dir));
    return profilesState();
  });
  handle('profiles:switch', async (_, id) => {
    if (captureDir) throw new Error('Indisponível na captura.');
    if (session || runningRetro?.busy || externalRunning || externalPending) throw new Error('Feche o jogo antes de trocar de perfil.');
    if (movingSaves()) throw new Error('Aguarde a cópia dos saves terminar.');
    if (releases.applying) throw new Error('Aguarde a atualização do launcher.');
    if (id === profiles.activeId) return;
    await profiles.select(id);
    relaunch();
  });
  handle('hub:done', () => catalog.saveHubTodo(undefined));
  handle('catalog:completeOnboarding', (_, avatar) => catalog.completeOnboarding(avatar));
  handle('grid:keySuffix', () => steamKeySuffix(catalog, 'grid'));
  handle('grid:saveKey', (_, key) => saveSteamKey(catalog, key, 'grid'));
  handle('grid:options', (_, id, kind) => grid.list(id, kind));
  handle('grid:choose', (_, id, kind, token) => grid.choose(id, kind, token));
  handle('steam:keySuffix', () => steamKeySuffix(catalog));
  handle('steam:saveKey', async (_, key) => {
    const result=await saveSteamKey(catalog,key);
    friends.clear();
    return result;
  });
  handle('app:isFullscreen', () => win?.isFullScreen() ?? false);
  handle('catalog:organization', (_, data, before) => catalog.saveOrganization(data, before));
  // Robô das franquias. Nos testes ele só trabalha com FRANCHISES_FIXTURE: uma pasta com `steam` e `jogos.json`, no lugar da biblioteca de verdade.
  const franchises = captureDir || safeMode || sandbox && !franchiseTest ? undefined : new FranchiseRobot({ file: path.join(app.getPath('userData'), 'franquias.json'), catalog,
    steam: () => franchiseTest ? path.join(franchiseTest, 'steam') : steamDir, enabled: () => catalog.settings.autoFranchises, playing: inGame, changed: () => win?.webContents.send('cloud:applied') });
  if (franchises) {
    let soon: NodeJS.Timeout | undefined;
    const everything = async (): Promise<RobotGame[]> => {
      if (franchiseTest) return testGames();
      const conta = steamId64 ? await owned.cached(steamId64) : [], emprestados = (await family.read())?.games ?? [], lojas = [...storeOwned.values()].map(g => ({ id: g.id, name: g.name, artAppId: artApps.get(g.id) }));
      // O instalado vem por último e vale no lugar do mesmo jogo da conta.
      return [...new Map<string, RobotGame>([...conta, ...emprestados, ...lojas, ...libraryGames ?? []].map(g => [g.id, g])).values()];
    };
    // A conta, a família e as lojas chegam uma depois da outra: espera assentar para fazer um aviso só.
    offerFranchises = () => { clearTimeout(soon); soon = later(() => void everything().then(games => franchises.offer(games)).then(notice => { if (notice) win?.webContents.send('franchises:notice', notice); })
      .catch(() => console.warn('As franquias não puderam ser organizadas agora.')), 3000); soon.unref(); };
    if (libraryGames) offerFranchises();
  }
  const organizer = () => { if (!franchises) throw new Error('Indisponível agora.'); return franchises; };
  handle('franchises:state', () => franchises?.state() ?? { suggestions: [], last: null });
  handle('franchises:undo', (_, id) => organizer().undo(id));
  handle('franchises:answer', (_, id, yes) => organizer().answer(id, yes));
  handle('catalog:collections', (_, data) => catalog.saveCollections(data));
  handle('catalog:sections', (_, sections) => catalog.saveSections(sections));
  handle('images:size', () => images.cache.size());
  // Somente a janela principal pode revisar e confirmar limpezas. Capturas nunca alteram o PC.
  const drives=captureDir?[]:localDrives();
  const diskRoots=()=>[...drives,app.getPath('userData'),captures.base(),...steamLibraries,
    ...Object.values(catalog.retro.systems).flatMap(s=>s.dirs)];
  const disks=()=>captureDir?Promise.resolve(process.env.CAPTURE_STEPS?.includes('storage-')?[{label:'C:',free:42500000000,total:512000000000},
    {label:'D:',free:725000000000,total:2000000000000}]:[]):diskSpace(diskRoots());
  const storage=new StorageService({
    root:app.getPath('userData'),base:()=>captures.base(),retro:()=>catalog.retro,
    games:()=> previewLibrary()?.games??[...(catalog.snapshot().library?.games??[]),...externalGames()],disks,saves,cache:images.cache,
    installed:id=>installed.has(id)&&currentGame()?.target!==id,
    trash:file=>shell.trashItem(file),uninstall:uri=>shell.openExternal(uri),
  });
  handle('storage:disks',disks);
  handle('storage:release',()=>storage.release());
  handle('storage:read',async()=>{
    try{return await storage.read();}catch{throw new Error('Falha ao medir o armazenamento.');}
  });
  handle('storage:review',(_,ids)=>storage.review(ids));
  handle('storage:cancel',()=>storage.cancel());
  handle('storage:confirm',async(_,token)=>{
    if(captureDir)throw new Error('Indisponível na demonstração.');
    try{await storage.confirm(token);}
    catch{throw new Error('Não foi possível concluir. Confira o inventário atualizado.');}
    finally{sensors.invalidateFolders();}
  });
  handle('app:toggleFullscreen', async (_, persist) => {
    if (!win || captureDir) return false;
    const next = !win.isFullScreen();
    if (persist === true) await catalog.saveFullscreen(next);
    win?.setFullScreen(next);
    return win?.isFullScreen() ?? false;
  });

  createWindow();
  booting = false;
  const main = win!;
  // O ícone foi usado enquanto o launcher ainda abria.
  main.once('ready-to-show', () => { opened = true; if (askLater) { askLater = false; askConsole(); } });
  if (!captureDir && !process.env.SAVE_HOME_SANDBOX) {
    const shown = async () => !main.isDestroyed() && !!await main.webContents.executeJavaScript("!!document.querySelector('.app')").catch(() => false);
    main.webContents.once('did-finish-load', () => void (async () => {
      while (!await shown()) { if (main.isDestroyed()) return; await new Promise(r => setTimeout(r, 500)); }
      await consoleMode?.ready(shown);
      // Com o PC assentado e sem jogo, uma medida por sessão.
      const measure = () => { if (inGame()) later(measure, 120_000).unref(); else consoleMode?.measure(); };
      later(measure, 120_000).unref();
    })().catch(() => {}));
  }
  // No desenvolvimento o executável do Electron também precisa do caminho do app.
  const login = () => ({path:process.execPath,args:app.isPackaged?['--console']:[app.getAppPath(),'--console']});
  // Início com o Windows escolhido no GameModeHub. Só ligado num executável empacotado.
  if (hubStartup !== undefined && app.isPackaged && process.platform === 'win32') {
    try { app.setLoginItemSettings({ ...login(), openAtLogin: hubStartup }); } catch { /* fica nas Configurações */ }
  }
  const startup = () => {
    if(captureDir)return false;
    if(process.platform!=='win32')return null;
    try{return app.getLoginItemSettings(login()).openAtLogin;}
    catch{return null;}
  };
  const demoPlans = [
    {id:'381b4222-f694-41f0-9685-ff5bb260df2e',name:'Equilibrado',active:true},
    {id:'8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c',name:'Alto desempenho',active:false},
  ];
  const demoModes = [
    {id:'1920x1080x60',width:1920,height:1080,hz:60},
    {id:'1920x1080x120',width:1920,height:1080,hz:120},
    {id:'2560x1440x60',width:2560,height:1440,hz:60},
  ];
  const watches = new WeakSet<Electron.WebContents>();
  systemService = new SystemService({
    monitors:()=>captureDir?[{id:'demo',label:'TV da sala · demonstração',current:demoModes[0],modes:demoModes,hdr:false}]:displayList(),
    plans:()=>captureDir?Promise.resolve(demoPlans):listPowerPlans(),
    plan:id=>captureDir?Promise.resolve(false):changePowerPlan(id),
    screen:(monitor,kind,value)=>captureDir ? {apply:()=>({keep:()=>true,revert:()=>true})} : prepareDisplay(monitor,kind,value),
    consoleState:()=>({demo:!!captureDir,desktopless:!!consoleMode?.desktopless,startup:startup(),returnAfterGame:catalog.settings.returnAfterGame,shutdownOnMenuExit:catalog.settings.shutdownOnMenuExit}),
    async preference(kind,value){
      if(captureDir)return false;
      if(kind==='startup'){
        if(startup()===null || catalog.snapshot().readOnly)return false;
        app.setLoginItemSettings({...login(),openAtLogin:value});
        return startup()===value;
      }
      await catalog.saveSettings({[kind]:value});
      return true;
    },
    async exit(powerOff){
      if(captureDir)return false;
      if(powerOff){
        await Promise.all([finishSession(true),finishExternal(true)]);
        await catalog.flush();
        if(!await consoleMode!.power(shutdown))return false;
      }
      setImmediate(()=>app.quit());
      return true;
    },
    desktop:async()=>{
      if(captureDir)return;
      // No Modo Console, minimizar deixaria a tela vazia: primeiro a área de trabalho volta. O menu fica para mostrar a espera.
      if(consoleMode?.desktopless){
        try{await consoleMode.change({kind:'desktop'});}
        catch(error){return (error as Error).message;}
      }
      overlay?.dismiss('quit');
      parked=false;
      if(!main.isDestroyed())main.minimize();
    },
    open:async key=>{if(!captureDir)await shell.openExternal(systemLinks[key]);},
    report:(id,message)=>{
      const target=[main,overlay?.window].find(w=>w&&!w.isDestroyed()&&w.webContents.id===id);
      target?.webContents.send('system:notice',message);
    },
  });
  handle('system:command',(event,action,value)=>{
    const owner=event.sender;
    const id=owner.id;
    if(!watches.has(owner)){
      watches.add(owner);
      owner.once('destroyed',()=>systemService?.release(id));
      owner.on('render-process-gone',()=>systemService?.release(id));
    }
    return systemService!.command(id,action,value);
  });
  const wifi = new Wifi(app.getPath('userData'));
  const wireless = new WirelessService({
    wifi:captureDir ? {
      interfaces:async()=>[{name:'Adaptador de demonstração',connection:{name:'Rede da sala',signal:93}}],
      networks:async()=>({available:true,networks:[
        {name:'Rede da sala',security:'wpa2',signal:93},
        {name:'Rede de visitas',security:'wpa3',signal:76},
        {name:'Wi-Fi público',security:'open',signal:58},
      ]}),
      profiles:async()=>['Rede da sala','Rede de trabalho'],
      join:async()=>false,
      known:async()=>false,
    } : wifi,
    bluetooth:captureDir?async()=>[{ids:['Bluetooth#a'],name:'Controle de demonstração',connected:true},{ids:['Bluetooth#b'],name:'Fones de demonstração',connected:false}]:listBluetooth,
    radio:captureDir?async()=>true:bluetoothRadio,
    setRadio:captureDir?async()=>false:setBluetoothRadio,
    scan:captureDir?async()=>[{ids:['Bluetooth#c'],name:'Controle novo'}]:scanBluetooth,
    pair:captureDir?undefined:pairBluetooth,
    unpair:captureDir?async()=>false:unpairBluetooth,
    open:async key=>{if(!captureDir)await shell.openExternal(wirelessLinks[key]);},
  });
  const wirelessWatches=new WeakSet<Electron.WebContents>();
  handle('wireless:command',(event,action,value,secret)=>{
    const owner=event.sender;
    const id=owner.id;
    if(!wirelessWatches.has(owner)){
      wirelessWatches.add(owner);
      owner.once('destroyed',()=>wireless.release(id));
      owner.on('render-process-gone',()=>wireless.release(id));
    }
    if(action==='release'){wireless.release(id);return {};}
    return wireless.command(id,action,value,secret);
  });
  function externalPids(id:string){
    const entry=externalRunning?.id===id?externalRunning.entry:installations.get(id);
    const own=new Map(entry?[[id,entry] as const]:[]);
    return new Set(entry?processFiles(file=>processGame(own,file)===id).map(p=>p.pid):[]);
  }
  function emitExternal(id:string,phase:GameState['phase'],flags:Partial<GameState>={}){
    if(phase==='running')gameFront.confirmed();
    if(phase==='stopped'){endGameWindow();cloudAfter(id);}
    win?.webContents.send('game:state',{appId:0,gameId:id,phase,...flags});
  }
  // Consulta de processos só quando há instalações externas. Duas ausências encerram a sessão.
  async function pollStores(){
    if(session||runningRetro?.busy||(!installations.size&&!externalPending&&!externalRunning))return;
    // Um programa adicionado à mão só conta como partida quando aberto pelo launcher: pode ser algo sempre ligado.
    const enabled=new Map([...installations].filter(([id,entry])=>storeVisible(entry.store)&&(entry.store!=='local'||externalPending?.id===id)));
    if(externalRunning)enabled.set(externalRunning.id,externalRunning.entry);
    // Filtra o caminho na enumeração nativa antes de conferir links no disco.
    const targets=enabled.size?await gameTargets(file=>!!processGame(enabled,file)):[];
    if(session||runningRetro?.busy||!win||win.isDestroyed())return;
    const live=new Set(targets.map(target=>processGame(enabled,target.file)));
    const now=Date.now();
    const current=externalRunning;
    if(current){
      if(live.has(current.id) && storeVisible(current.entry.store)){current.missing=undefined;return;}
      if(current.missing===undefined){current.missing=now;return;}
      const saved=await finishExternal(!storeVisible(current.entry.store));
      if(shortcutApp===current.id)disarmCapture();
      overlay?.dismiss('quit'); hud?.close();
      emitExternal(current.id,'stopped',{historyFailed:!saved,hoursUpdated:saved});
      const updated=await refreshLibrary();
      win?.webContents.send('library:updated',updated);
      if(catalog.settings.returnAfterGame&&!session&&!runningRetro?.busy){
        if(win?.isMinimized())win.restore();
        win?.show();win?.focus();
      }
      return;
    }
    const pending=externalPending;
    const id=pending ? live.has(pending.id)?pending.id:undefined : [...live].find(Boolean);
    const entry=id?enabled.get(id):undefined;
    if(id&&entry&&storeVisible(entry.store)&&!pending?.opening){
      externalRunning={id,entry,start:now,partial:!pending};
      externalPending=undefined;
      armCapture(id);
      emitExternal(id,'running');
    } else if(pending&&!pending.opening&&now-pending.start>120000){
      externalPending=undefined;
      emitExternal(pending.id,'stopped');
    }
  }
  let storePolling=false;
  const storeTimer=captureDir?undefined:setInterval(()=>{
    if(!storePolling){
      storePolling=true;
      void pollStores().catch(()=>{}).finally(()=>{storePolling=false;});
    }
  },2500);
  storeTimer?.unref();
  main.once('closed',()=>clearInterval(storeTimer));
  const demoStart = Date.now() - 2265000;
  function currentGame(): RunningGame | undefined {
    if (captureDir) return { title: 'Stardew Valley', start: demoStart, source: 'Steam', target: 413150,
      cover: 'gameimg://steam/413150/capsule' };
    const retro = retroLauncher.pauseSession;
    const kind = retro && pauseSkin(retro.game.system);
    if (retro) return { title: displayTitle(catalog.retro, retro.game), source: 'Retrô', start: retro.start, pid: retro.pid,
      ...kind && { home: { kind, background: kind === 'wiiu' || kind === '3ds' ? screenArt.url(kind) : '', paused: gameFreeze && retroRoot && !gameFreeze.released([retroRoot]) || undefined } },
      cover: retroArtUrl(catalog.retro, retro.game.id, 'front') ??
        (retro.game.cover && !catalog.retro.artHidden?.[retro.game.id]?.includes('front') ? 'gameimg://retro/' + retro.game.id + '/cover' : ''),
      target: { retro: retro.game.title } };
    if (!playing && externalRunning) {
      const {id,entry,start}=externalRunning;
      return {title:catalog.snapshot().organization.titles[id]??entry.name,start,source:storeNames[entry.store],target:id,
        cover:storeCover(id)??(artApps.has(id)?'gameimg://steam/'+artApps.get(id)+'/capsule':'')};
    }
    if (!playing) return;
    const { appId, start } = playing;
    const snapshot = catalog.snapshot();
    const art = snapshot.artwork[appId]?.capsule;
    const title = snapshot.organization.titles['steam:' + appId] ??
      snapshot.library?.games.find(g => g.appId === appId)?.name ?? 'Jogo da Steam';
    return { title, start, source: 'Steam', target: appId, dir: installed.get(appId),
      cover: 'gameimg://steam/' + appId + '/capsule' + (art ? '?art=' + art : '') };
  }
  // Discord (v1.1): só lê o estado já conhecido; nenhuma consulta nova ao Windows.
  // Jogos ocultos nunca aparecem. Fora de partida, a conexão com o Discord é fechada.
  function presence(): Presence | null {
    if (captureDir || safeMode || !catalog.settings.discordPresence) return null;
    const hidden = new Set(catalog.snapshot().organization.hidden);
    const retro = retroLauncher.pauseSession;
    if (retro) {
      if (retro.game.hidden) return null;
      return { title: displayTitle(catalog.retro, retro.game), platform: systemById(retro.game.system)?.name ?? 'Retrô', start: retro.start };
    }
    const game = currentGame();
    if (!game) return null;
    if (typeof game.target === 'number') {
      if (hidden.has('steam:' + game.target)) return null;
      return { title: game.title, platform: 'Steam', start: game.start,
        image: 'https://cdn.cloudflare.steamstatic.com/steam/apps/' + game.target + '/header.jpg' };
    }
    if (typeof game.target === 'string' && hidden.has(game.target)) return null;
    return { title: game.title, platform: game.source, start: game.start };
  }
  const discord = new DiscordPresence();
  let presenceKey = '';
  const presenceTimer = setInterval(() => {
    if (!captureDir) hud?.sync();
    // Conquistas: só com a partida confirmada (Steam) ou o emulador aberto (Retrô).
    const retroGame = retroLauncher.pauseSession;
    watchAchievements?.(retroGame ? { kind: retroGame.game.system === 'ps3' && trophyReader?.configured ? 'rpcs3' : 'retro', game: displayTitle(catalog.retro, retroGame.game) }
      : playing && !playing.awaitingConfirmation ? { kind: 'steam', appId: playing.appId, game: currentGame()?.title ?? '' } : null);
    const next = presence();
    const key = next ? JSON.stringify(next) : '';
    if (key === presenceKey) return;
    presenceKey = key;
    discord.set(next);
  }, 3000);
  presenceTimer.unref();
  main.once('closed', () => { clearInterval(presenceTimer); discord.dispose(); });
  // Em modo seguro o painel interno ainda abre, mas nenhuma janela de sobreposição é criada.
  const menu = overlay = safeMode ? undefined : new Overlay(main, rendererURL + '#overlay', currentGame,
    (target, display) => void captures.capture(target, display), !!captureDir, () => catalog.settings.keyboardTheme);
  if (menu) menu.powerOff = () => consoleMode!.power(shutdown);
  if (menu && !captureDir) {
    const freezer = gameFreeze = new GameFreeze({ suspend: suspendPid, resume: resumePid, created: processCreated,
      journal: path.join(app.getPath('userData'), 'jogo-congelado.json'), changed: () => reportPause() });
    // O Menu HOME diz se o jogo está mesmo parado.
    const reportPause = () => {
      if (menu.window && !menu.window.isDestroyed() && catalog.settings.pauseFreeze) menu.window.webContents.send('pause:mode', { paused: !!currentGame()?.home?.paused });
    };
    freezer.recover();
    let turn = 0;
    // Só processos da pasta do jogo (Steam, Epic, GOG) ou o emulador que o launcher abriu.
    const targetsOf = async (game: RunningGame) => {
      if (typeof game.target === 'number') return game.dir ? steamTargets(game.dir) : [];
      if (typeof game.target === 'string') {
        const own = new Map(externalRunning ? [[externalRunning.id, externalRunning.entry] as const] : []);
        return gameTargets(file => processGame(own, file) === game.target);
      }
      return retroRoot && retroRoot.pid === game.pid ? provenFamily(retroRoot) : [];
    };
    const front = (game: RunningGame) => {
      const pids = typeof game.target === 'number' ? steamGamePids(game.target)
        : typeof game.target === 'string' ? externalPids(game.target) : retroPids();
      const window = topWindows(pids).sort((a, b) => (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0))[0]
        ?? topWindows(pids, true)[0];
      return !!window && frontWindow(window.hwnd);
    };
    const freeze = async (game: RunningGame, wanted: () => boolean) => {
      if (!catalog.settings.pauseFreeze || freezer.active) return;
      const mine = ++turn;
      const targets = await targetsOf(game);
      const dir = typeof game.target === 'object' ? undefined : game.dir ?? externalRunning?.entry.dir;
      const names = [...targets.map(t => path.basename(t.file)), ...(dir ? await fs.readdir(dir).catch(() => []) : [])];
      if (mine !== turn || !wanted() || !freezable(typeof game.target === 'object' ? '' : game.target, names)) return;
      if (freezer.freeze(targets)) {
        // Um motor ligado no instante do congelamento ficaria vibrando.
        for (const p of pads?.read() ?? []) pads?.vibrate(p.player, 0, 0);
      } else reportPause();
    };
    const thaw = () => { turn++; freezer.thaw(); };
    menu.targets = targetsOf;
    menu.freezer = {
      freeze: game => void freeze(game, () => !!menu.window && !menu.mode),
      thaw: () => { parked = false; thaw(); },
      released: targets => freezer.released(targets),
      park: () => { parked = true; },
      front,
    };
    resumeGame = () => {
      const game = currentGame();
      if (!game) return false;
      parked = false;
      thaw();
      return front(game);
    };
    main.on('focus', () => {
      const game = currentGame();
      if (parked && game) void freeze(game, () => parked && (main.isDestroyed() || main.isFocused() || !!menu.window));
    });
    main.on('blur', () => { if (!menu.window) thaw(); });
    main.on('minimize', thaw);
  }
  main.once('closed', () => { endGameWindow(); resumeGame = undefined; });
  handle('pause:command', (_, action, token) => menu?.command(action, token));
  const pads = captureDir || safeMode ? undefined : xinput();
  padsNow = () => pads?.read() ?? [];
  // v1.2 (C2): DualSense e Switch Pro por HID, só com a opção ligada. Jogadores 5 a 8.
  const hidPads = captureDir || safeMode ? undefined : new HidPads({ list: listHid, open: openHid },
    () => catalog.settings.hidDirect, key => catalog.motionCalibration[key]);
  main.once('closed', () => hidPads?.close());
  handle('hid:status', () => hidPads?.info() ?? []);
  handle('hid:calibrate', async (_, key) => {
    if (typeof key !== 'string' || !hidPads) return { ok: false };
    const bias = await hidPads.calibrate(key);
    if (!bias) return { ok: false };
    await catalog.saveMotionCalibration(key, bias);
    return { ok: true };
  });
  handle('hid:forget', async (_, key) => {
    if (typeof key === 'string' && key in catalog.motionCalibration) await catalog.saveMotionCalibration(key, null);
    return true;
  });
  // v1.1 (C7): o usuário aperta Guide em até 10 s. Se o XInput não vê o botão com a Steam aberta,
  // o Steam Input o está capturando. Nada da configuração da Steam é lido ou alterado.
  let guideTest: Promise<string> | undefined;
  handle('controller:guideTest', () => guideTest ??= new Promise<string>(resolve => {
    if (!pads) { resolve('unavailable'); return; }
    const until = Date.now() + 10_000;
    const timer = setInterval(() => {
      const list = pads.read();
      if (list.some(p => p.guide)) { clearInterval(timer); resolve('ok'); return; }
      if (Date.now() < until) return;
      clearInterval(timer);
      resolve(!list.length ? 'no-pad' : steamPids().size ? 'captured' : 'missed');
    }, 40);
  }).finally(() => { guideTest = undefined; }));
  const padFamily = (player: number): Family => hidPads?.family(player) ?? catalog.controllers.devices?.['xinput-' + player]?.family ?? 'xbox';
  let vibrating: number | undefined;
  let stopVibration: NodeJS.Timeout | undefined;
  function resetVibration(){
    clearTimeout(stopVibration);
    if(vibrating!==undefined)pads?.vibrate(vibrating,0,0);
    vibrating=undefined;
  }
  // shortcutApp só é armado depois da confirmação e é limpo ao terminar a sessão.
  const activeControls = () => sessionControls(catalog.controllers, shortcutApp);
  function vibrate(kind:Haptic) {
    if(!pads || !(activeControls().haptics ?? catalog.settings.haptics))return;
    const connected=pads.read();
    // Controles HID (jogador 5 em diante) não vibram: o DualSense fica só em leitura.
    if((input?.activePlayer ?? 0) >= 5)return;
    const player=connected.find(p=>p.player===input?.activePlayer)?.player ?? connected[0]?.player;
    if(player===undefined)return;
    resetVibration();
    const power=hapticPower[catalog.settings.hapticStrength];
    if(pads.vibrate(player,power,power*.7)){
      vibrating=player;
      stopVibration=setTimeout(resetVibration,hapticDuration[kind]);
    }
  }
  handle('controllers:get',()=>catalog.controllers);
  handle('controllers:status',()=>pads?.read().map(p=>{
    // A representação padrão permite testar o XInput mesmo antes da Gamepad API descobrir o controle.
    const buttons=Array<number>(17).fill(0);
    standard.forEach((index,i)=>{buttons[index]=Number(!!(p.buttons&nativeButtons[i]));});
    [p.lt,p.rt].forEach((v,i)=>{buttons[6+i]=v;});
    [64,128,1,2,4,8].forEach((mask,i)=>{buttons[10+i]=Number(!!(p.buttons&mask));});
    buttons[16]=Number(p.guide);
    return {player:p.player,active:p.player===input?.activePlayer,axes:[p.x,p.y,p.rx,p.ry],buttons,...pads.battery(p.player)};
  }) ?? []);
  handle('controllers:save',async(_,value)=>{
    const saved=await catalog.saveControllers(value);
    overlay?.window?.webContents.send('controllers:changed',saved);
    return saved;
  });
  handle('controllers:vibrate',(_,kind)=>{
    if(!main.isFocused() && typeof kind==='string' && Object.hasOwn(hapticDuration,kind))vibrate(kind as Haptic);
  });
  // Processos do jogo aberto, na mesma lista que o menu de pausa usa. Vale para PC e Retrô.
  const gamePids = async () => { const game = currentGame(); return game ? (await menu?.targets?.(game) ?? []).map(t => t.pid) : []; };
  const fpsMonitor = new FpsMonitor({ worker:path.join(__dirname,'fpsWorker.cjs'), home:app.getPath('userData'), pids:()=>hud?.pids??[] });
  const fpsAccess = new FpsAccess(app.getPath('userData'), captureDir || process.env.SAVE_HOME_SANDBOX ? pretendSystem() : undefined);
  const sensors = new QuickPanelService({
    game:currentGame, battery:pcBattery, pids:async()=>hud?.pids.length?hud.pids:gamePids(), fps:()=>hud?.contents?fpsMonitor.read():{state:'off'},
    pads:()=>pads?.read().map(p=>({player:p.player,...pads.battery(p.player)})) ?? [],
    storage:()=>({ roots:diskRoots(),
      captures:captures.base(), saves:path.join(app.getPath('userData'),'retro-saves') }),
  });
  // Capturas usam métricas rotuladas de demonstração e nunca consultam rede ou discos.
  const demoMetrics = () => ({...demoMeter,fps:{state:demoMeter.fps.state,fps:demoMeter.fps.fps},game:{title:currentGame()!.title,start:currentGame()!.start},
    pads:[{player:1,type:2,level:3}],network:{kind:'Wi-Fi',online:true,ms:22},
    disks:[{label:'C:',total:512000000000,free:42500000000},{label:'D:',total:2000000000000,free:725000000000}],
    folders:{captures:21000000,saves:8700000}});
  const subscribers = new Set<Electron.WebContents>();
  const watched = new WeakSet<Electron.WebContents>();
  const unwatch = (owner: Electron.WebContents) => {
    subscribers.delete(owner);
    if (!subscribers.size) {
      sensors.close();
      if (!hud?.contents) sensors.stopBasic();
    }
  };
  if (menu) {
    const meter = hud = new Hud({
      settings:()=>captureDir ? {...catalog.settings,meterLevel:'all'} : catalog.settings,
      game:currentGame, pids:gamePids,
      sensors:captureDir ? {meter:()=>demoMeter,closeMeter(){}} : sensors,
      fps:captureDir ? {start(){},stop(){},read:()=>demoMeter.fps} : fpsMonitor,
      access:()=>fpsAccess.state().state,
      // Some no menu de pausa e quando o launcher está na frente do jogo. No modo mouse ele continua.
      hidden:()=>!captureDir&&(!!menu.window&&!menu.mode||main.isDestroyed()||main.isFocused()),
      window:(closed,ready)=>meterWindow(rendererURL+'#hud',!!captureDir,closed,ready),
      area:(pids,last)=>gameArea(pids,()=>screen.getDisplayMatching(main.getBounds()).bounds,last),
    });
    menu.changed = () => { if (meter.contents) meter.sync(); };
  }
  handle('quick:hudState',()=>hud?.frame());
  handle('quick:command', async (event, action) => {
    const owner = event.sender;
    const external = !!menu && owner === menu.window?.webContents;
    const state = () => ({ settings:catalog.settings });
    // Antes da conferência do painel aberto: a aba pergunta pela permissão assim que aparece.
    if (action && typeof action === 'object') {
      if (!hud) return { error: 'Indisponível no modo seguro.' };
      const reply = await meterCommand(action, { save:patch=>catalog.saveSettings(patch), access:fpsAccess, hud });
      if (reply.settings) for (const w of [main, menu?.window]) if (w && !w.isDestroyed() && w.webContents !== owner) w.webContents.send('quick:settings',reply.settings);
      return reply;
    }
    if (action === 'open') {
      if (external && (!menu?.quick || menu.mode)) return {};
      if (!subscribers.has(owner)) {
        subscribers.add(owner);
        if (!watched.has(owner)) {
          watched.add(owner);
          owner.once('destroyed',()=>unwatch(owner));
          owner.on('render-process-gone',()=>unwatch(owner));
        }
      }
      if (!captureDir) sensors.open();
      return {...state(),metrics:captureDir?demoMetrics():sensors.snapshot()};
    }
    if (action === 'close') { unwatch(owner); return {}; }
    if (!subscribers.has(owner)) return {};
    if (action === 'read') return {...state(),metrics:captureDir?demoMetrics():sensors.snapshot()};
    if (action === 'dnd') {
      await catalog.saveSettings({doNotDisturb:!catalog.settings.doNotDisturb});
      main.webContents.send('quick:settings',catalog.settings);
      return state();
    }
    if (captureDir) return {};
    if (action === 'lower' || action === 'raise' || action === 'mute') return volume(action) ? {} : { error:'Volume indisponível.' };
    // v1.2: "discord" traz o launcher para a frente já na aba do Discord.
    if (action === 'discord' && (safeMode || !catalog.settings.discordTab)) return { error: 'Discord desligado nas Configurações.' };
    if (action === 'home' || action === 'settings' || action === 'discord' || action === 'shelf') {
      if (external) menu?.dismiss(action);
      else main.webContents.send('pause:route',action);
      return {};
    }
    if (action === 'capture') {
      if (external) return menu?.command('capture');
      const game=currentGame();
      if (game) setTimeout(()=>{if(currentGame()?.start===game.start)void captures.capture(game.target);},220);
      return {};
    }
    if (action === 'keyboard' || action === 'mouse') {
      if (!menu) return { error: 'Indisponível no modo seguro.' };
      if (!external) menu.toggle();
      const reply = await menu.command(action);
      if (reply.error && !external) menu.dismiss();
      return reply;
    }
    return {};
  });
  const quickToggle = () => {
    if (!menu || main.isDestroyed() || menu.mode) return;
    if (menu.window) menu.window.webContents.send('quick:toggle');
    else if (main.isFocused()) main.webContents.send('quick:toggle');
    else menu.toggle('quick');
  };
  if (!captureDir && menu) {
    const toggle = () => {
      if (main.isDestroyed()) return;
      // Pelo teclado ainda deve ser possível pausar se o controle tiver sido desconectado.
      const mouse = !menu.window && pads && inputAvailable && activeControls().mouseOnPause &&
        (pads.read().length || hidPads?.count);
      menu.toggle(mouse ? 'mouse' : undefined);
    };
    let keys = false;
    gameKeys = {
      on() {
        if (keys) return;
        // Só marca como registrado se o Electron aceitou; atalho ocupado por outro app fica livre.
        try { globalShortcut.register(shortcut, toggle); keys = true; globalShortcut.register('Control+Shift+End', quickToggle); }
        catch { /* atalho ocupado */ }
      },
      off() {
        if (!keys) return;
        keys = false;
        try { globalShortcut.unregister(shortcut); globalShortcut.unregister('Control+Shift+End'); } catch { /* já liberado */ }
      },
    };
    // A janela pode ter sido recriada com uma partida já em andamento.
    if (shortcutApp) gameKeys.on();
    if (pads) {
      menu.hasController = () => pads.read().length > 0;
      const mouse = new MouseMode();
      let mousePlayer: number | undefined;
      main.once("closed",()=>mouse.stop());
      // Discord (v1.2): com o foco dentro do site, o analógico vira mouse; B segurado por 1 s devolve ao launcher.
      const discordMouse = new MouseMode();
      let discordClick = -Infinity;
      // O laço do controle conta em performance.now(). Dois segundos cobrem soltar o botão e a resposta do site.
      if (discordView) discordView.padClick = () => performance.now() - discordClick < 2000;
      let discordPlayer: number | undefined;
      main.once('closed', () => discordMouse.stop());
      const discordPads = (list: Pad[], now: number) => {
        if (!discordView?.focused || menu.mode) { if (discordPlayer !== undefined) { discordMouse.stop(); discordPlayer = undefined; } return false; }
        discordPlayer ??= list[0]?.player;
        const pad = list.find(p => p.player === discordPlayer);
        if (pad && (pad.buttons & 4096 || pad.rt > .3)) discordClick = now;
        const config = catalog.controllers;
        if (pad && !discordMouse.tick(pad, now, config.profiles.xbox?.speed ?? catalog.settings.mouseSpeed, profileFor(config, 'xbox'))) {
          discordMouse.stop();
          discordPlayer = undefined;
          discordView.release();
        }
        return true;
      };
      input = new NativeInput(() => mergePads(pads.read(), hidPads?.read() ?? []), () => !!menu.window || !!discordView?.focused, () => !menu.mode && main.isFocused(), toggle,
        action => {
          // O glyph segue o controle que agiu: PlayStation e Nintendo também pelo HID (v1.2).
          const player = input?.activePlayer ?? 0;
          menu.window?.webContents.send('pause:action',action,padFamily(player), player < 5);
          if(action==='accept')vibrate('select');
        },
        player => {
          if (!menu.mode) mousePlayer = player;
          void menu.mouseFromGuide();
        },
        (pads,now)=>{
          if (discordPads(pads, now)) return true;
          if (menu.mode !== 'mouse') { mouse.stop(); mousePlayer = undefined; return false; }
          // Só emitir eventos depois que o indicador já estiver visível.
          if(!menu.window?.isVisible())return true;
          mousePlayer ??= pads[0]?.player;
          const pad = pads.find(candidate => candidate.player === mousePlayer);
          const config=catalog.controllers;
          const tuning=profileFor(config,'xbox');
          if (!pad || !mouse.tick(pad, now, config.profiles.xbox?.speed ?? catalog.settings.mouseSpeed,tuning)) { mouse.stop(); menu.dismiss(); }
          return true;
        }, quickToggle, ()=>activeControls().config, ()=>!!menu.mode,
        held => { if (!main.isDestroyed()) main.webContents.send('input:guide', held); });
      // Com o pause focado, a Gamepad API dele já lê o DualSense e o Switch: o HID fica só no Guide e no modo mouse.
      input.family = pad => padFamily(pad.player);
      input.routeDirect = () => !menu.window?.isFocused();
      input.start();
    }
  }
  main.on('session-end', () => { endGameWindow(false); consoleMode?.sessionEnd(); });
  main.once('closed', () => {
    // Os avisos de conquista e de captura são janelas escondidas: sem isto, o launcher ficaria aberto sem tela.
    app.quit();
    input?.stop();
    resetVibration();
    menu?.dismiss('quit');
    hud?.close();
    sensors.close();
    gameKeys?.off();
    gameKeys = undefined;
  });
}

// A área de trabalho acabou de voltar e o Windows abriu o launcher junto com os programas de início.
const echo = (list: readonly string[]) => startupEcho(path.join(profiles.base, 'preparo'), list, SESSION_ARG, sessionStart());
const front = () => {
  if (win?.isMinimized()) win.restore();
  win?.show();
  win?.focus();
};
/** Ícone "Modo Console" com o launcher aberto. Já dentro do Modo Console, só mostra o launcher. */
function askConsole() {
  // Só espera quem ainda vai abrir. Depois disso, minimizado ou escondido, o launcher volta para a frente agora.
  if (!opened) { askLater = true; return; }
  if (!win) return;
  front();
  if (!prepareConsole().desktopless) consoleAsk.open();
}
const boot = () => {
  booting = true;
  void start().catch(async () => {
    await logs.write('Falha ao iniciar o launcher.');
    app.exit(1);
  });
};
if (!captureDir && echo(args)) app.quit();
else if (app.requestSingleInstanceLock()) {
  // Pelo ícone, com o launcher fechado: só a pergunta, sem carregar a biblioteca. Sem área de trabalho, abre o launcher.
  let alone = !captureDir && !smoke && wantsAsk(args);
  app.on('second-instance', (_, argv) => {
    if (echo(argv)) return;
    if (alone && wantsAsk(argv)) consoleAsk.open();
    // Abriram o launcher com a pergunta na tela: ela dá lugar a ele.
    else if (alone) { alone = false; boot(); consoleAsk.close(); }
    else if (wantsAsk(argv)) askConsole();
    else front();
  });
  handle('console:ask', (_, command) => consoleAsk.command(command));
  if (alone) void app.whenReady().then(() => {
    if (!alone) return;
    if (prepareConsole().desktopless || !process.env.SAVE_HOME_SANDBOX && !safeMode && !taskbarOpen()) { alone = false; boot(); }
    else consoleAsk.open();
  });
  else boot();
} else {
  app.quit();
}

let flushed = false;
app.on('before-quit', (event) => {
  systemService?.release();
  endGameWindow();
  if (!catalog || flushed) return;
  event.preventDefault();
  // Se o launcher fechar antes do jogo, registrar apenas o intervalo observado.
  void finishSession(true);
  void finishExternal(true);
  void Promise.all([catalog.flush(), logs.write('Launcher encerrado.'), leaveMode?.().catch(() => {})]).then(() => {
    flushed = true;
    app.quit();
  });
});

app.on('will-quit', () => {
  cloud?.stop();
  void driveRoms?.stop();
  void emulatorStore?.stop();
  globalShortcut.unregisterAll();
  captures?.dispose();
  scanner?.dispose();
});

// Durante a abertura, a pergunta do ícone pode fechar antes de a janela do launcher existir.
app.on('window-all-closed', () => { if (!booting) app.quit(); });

/**
 * Modo captura: consoles de exemplo no perfil temporário, com os quatro estados da tela de consoles
 * (GBA pronto, SNES com caminho não encontrado, N64 só com pasta, o resto não configurado).
 * Os .exe são arquivos vazios: nunca são executados aqui.
 */
async function seedRetro() {
  const root = path.join(app.getPath('userData'), 'retro-exemplo');
  const dir = (...p: string[]) => fs.mkdir(path.join(root, ...p), { recursive: true }).then(() => path.join(root, ...p));
  const gba = await dir('Jogos', 'GBA'), snes = await dir('Jogos', 'SNES'), n64 = await dir('Jogos', 'N64');
  const emu = await dir('Emuladores', 'mGBA');
  await fs.writeFile(path.join(emu, 'mGBA.exe'), '');
  const mgba = { id: 'emu-0000mgba', preset: 'mgba', name: 'mGBA', exe: path.join(emu, 'mGBA.exe'), args: ['-f', '{rom}'], workdir: null, systems: ['gb', 'gbc', 'gba'] };
  const snes9x = { id: 'emu-000snes9', preset: 'snes9x', name: 'Snes9x', exe: path.join(root, 'Emuladores', 'Snes9x', 'snes9x-x64.exe'), args: ['-fullscreen', '{rom}'], workdir: null, systems: ['snes'] };
  await catalog.saveEmulator(mgba);
  await catalog.saveEmulator(snes9x);
  await catalog.saveRetroSystem('gba', { dirs: [gba], recursive: true, emulator: mgba.id, alt: null });
  const artDir = await dir('Artes');
  // Este perfil sintético só existe no modo captura comum e exercita pastas, shaders e saves.
  if (process.env.CAPTURE_RUNTIME === '1') {
    const ra = await dir('Emuladores', 'RetroArch');
    const shaderDir = await dir('Emuladores', 'RetroArch', 'shaders', 'CRT');
    const bios = await dir('BIOS'), saves = await dir('Saves'), states = await dir('Save states');
    const textures = await dir('Texturas');
    const emulator = { id: 'emu-retroarc', preset: 'retroarch', name: 'RetroArch', exe: path.join(ra, 'retroarch.exe'),
      args: ['-L', '{core}', '{rom}'], workdir: null, systems: ['snes', 'gba'] };
    await fs.writeFile(emulator.exe, '');
    // v1.2 (C4): cfg fictício para a revisão das conquistas.
    await fs.writeFile(path.join(ra, 'retroarch.cfg'), 'video_fullscreen = "true"\r\ncheevos_enable = "false"\r\ncheevos_hardcore_mode_enable = "false"\r\n');
    await fs.writeFile(path.join(shaderDir, 'CRT suave.slangp'), '# Preset de demonstração');
    await fs.writeFile(path.join(shaderDir, 'Scanlines.glslp'), '# Preset de demonstração');
    await fs.writeFile(path.join(bios, 'gba_bios.bin'), 'Amostra fictícia de formato diferente');
    await fs.writeFile(path.join(saves, 'Cavaleiro de Bronze (USA).srm'), 'Save de exemplo');
    await fs.writeFile(path.join(states, 'Cavaleiro de Bronze (USA).state1'), 'Estado de exemplo');
    await catalog.saveEmulator(emulator);
    await catalog.saveRetroSystem('gba', { ...catalog.retroSystem('gba'), bios });
    await catalog.saveRetroSystem('snes', { dirs: [snes], recursive: true, emulator: emulator.id, alt: null,
      artDir, saves, states, bios, textures });
  } else await catalog.saveRetroSystem('snes', { dirs: [snes], recursive: true, emulator: snes9x.id, alt: null, artDir });
  // Imagens abstratas do perfil descartável, só para conferir as novas telas.
  const { nativeImage } = await import('electron');
  const stem = 'Cavaleiro de Bronze (USA)';
  const sample = (w: number, h: number, color: number) => {
    const bitmap = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const offset = (y * w + x) * 4;
      bitmap[offset] = (color + x / 3) % 240;
      bitmap[offset + 1] = (60 + y / 4) % 200;
      bitmap[offset + 2] = (55 + (x + y) / 3) % 220;
      bitmap[offset + 3] = 255;
      if (x > w * .14 && x < w * .86 && y > h * .12 && y < h * .88 && (x + y) % 40 < 12)
        bitmap[offset + 2] = 210;
    }
    return nativeImage.createFromBitmap(bitmap, { width: w, height: h }).toPNG();
  };
  for (const [sub, w, h, color] of [['covers', 250, 330, 65], ['backcovers', 250, 330, 130],
    ['physicalmedia', 250, 156, 190], ['fanart', 480, 270, 75]] as const) {
    await fs.writeFile(path.join(await dir('Artes', sub), stem + '.png'), sample(w, h, color));
  }
  const manual = await dir('Artes', 'manuals', stem);
  await fs.writeFile(path.join(manual, '01.png'), sample(400, 560, 120));
  await fs.writeFile(path.join(manual, '02.png'), sample(400, 560, 160));
  const photos = captures.retroDir('Cavaleiro de Bronze');
  await fs.mkdir(photos, { recursive: true });
  await fs.writeFile(path.join(photos, '2026-12-18_19-10-00.png'), sample(480, 270, 110));
  await catalog.saveRetroSystem('n64', { dirs: [n64], recursive: false, emulator: null, alt: null });
  // Gerações fictícias só no perfil descartável, para conferir a retenção na tela.
  if(process.env.CAPTURE_STEPS?.includes('storage-')){
    for(const [i,reason] of ['automatic','automatic','manual'].entries()){
      const at=1766000000000+i*1000,game='r123456789abc';
      const folder=path.join(app.getPath('userData'),'retro-saves',game,at+'-abcd1234');
      await fs.mkdir(folder,{recursive:true});
      await fs.writeFile(path.join(folder,'manifest.json'),JSON.stringify({version:1,game,at,reason,files:[]}));
    }
  }
  // ROMs falsas (só nomes inventados) para a estante aparecer nas capturas; capas = cores geradas pelo Museu.
  const roms: [string, string[]][] = [
    [gba, ['Lenda do Vale (Brazil).gba', 'Corrida Neon.gba', 'Robôs em Fuga (USA).gba', 'Ilha das Lanternas.gba']],
    [snes, ['Cavaleiro de Bronze (USA).sfc', 'Cavaleiro de Bronze (Europe).sfc', 'Cavaleiro de Bronze (Japan).sfc', 'Torre do Relógio.sfc', 'Planeta Azul (Europe).sfc']],
    [n64, ['Pilotos do Céu.z64', 'Futebol Total (Brazil).z64']],
  ];
  for (const [dir, names] of roms) for (const n of names) await fs.writeFile(path.join(dir, n), 'rom de exemplo ' + n);
  // Ports: dois "a revisar" (exes vazios, nunca executados) + um desinstalador que o filtro esconde
  const ports = await dir('Ports');
  for (const f of ['Aventura Recompilada/AventuraRecompiled.exe', 'Aventura Recompilada/unins000.exe', 'Corrida Nativa/corrida.exe'])
    await fs.mkdir(path.dirname(path.join(ports, f)), { recursive: true }).then(() => fs.writeFile(path.join(ports, f), ''));
  await catalog.saveRetroSystem('ports', { dirs: [ports], recursive: true, emulator: null, alt: null });
}

/** Modo captura: capturas de exemplo no perfil temporário para a galeria aparecer nas imagens. */
async function seedCaptures(service: Captures) {
  const { nativeImage } = await import('electron');
  await catalog.saveCapturesDir(path.join(app.getPath('userData'), 'Imagens'));
  const games = (simulated?.library ?? await refreshLibrary())?.games ?? [];
  const recent = [...games].sort((a, b) => b.lastPlayed - a.lastPlayed)[0];
  if (!recent) return;
  const dir = service.dir(recent.appId);
  await fs.mkdir(dir, { recursive: true });
  const w = 320, h = 180;
  for (const [i, [r, g, b]] of [[40, 90, 200], [200, 80, 60], [60, 160, 110], [150, 70, 190]].entries()) {
    const px = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4, t = x / w, s = y / h;
      px[o] = Math.round(b * (1 - s) + 20 * s); px[o + 1] = Math.round(g * t + 30); px[o + 2] = Math.round(r * (1 - t) + 40 * s); px[o + 3] = 255;
    }
    const file = path.join(dir, `2026-12-1${i}_20-1${i}-00.png`);
    await fs.writeFile(file, nativeImage.createFromBitmap(px, { width: w, height: h }).toPNG());
    const when = new Date(Date.now() - (i + 1) * 86400000);
    await fs.utimes(file, when, when);
  }
}
