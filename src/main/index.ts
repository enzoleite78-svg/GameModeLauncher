import { mkdtempSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { validCaptureStep, captureLibrary, captureGridSource } from './captureLibrary';
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, protocol, screen, shell } from 'electron';
import { hapticDuration, hapticPower, nativeButtons, standard, profileFor, type Haptic } from '../shared/controllers';
import { QuickPanelService } from './quickPanel';
import { pcBattery, volume } from './native/windows';
import { Overlay, type RunningGame } from './overlay';
import { MouseMode } from './mouseMode';
import { NativeInput, shortcut } from './native/input';
import { xinput } from './native/xinput';
import { Captures } from './captures';
import { RetroManuals } from './retroManual';
import { ScreenScraper } from './screenscraper';
import { RetroHashes } from './retroHash';
import { RetroArtStore } from './retroArt';
import { AvatarStore } from './avatar';
import { DetailsView, validRect } from './detailsView';
import { SoundPacks } from './soundPacks';
import { RetroModels } from './retroModels';
import { RetroPorts } from './retroPorts';
import { RetroService } from './retro';
import { RetroScanner } from './retroScan';
import { RetroSaves } from './retroSaves';
import { RetroLauncher, tasklistAlive } from './retroLaunch';
import { displayTitle, retroArtUrl, systemById } from '../shared/retro';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { GameState, LibraryPayload, SavedLibrary } from '../shared/types';
import { createHash } from 'node:crypto';
import { RetroAchievements } from './retroAchievements';
import { readRaCredentials, raUsernameMask, saveRaCredentials, readScreenCredentials, saveScreenCredentials, screenSuffixes, saveSteamKey, steamKeySuffix } from './steamKey';
import { GridArt } from './gridArt';
import { GameDetails } from './details';
import { CatalogStore } from './catalog';
import { ImageService } from './images';
import { currentUser, findSteamPath, getRunningAppId, scanSteam } from './steam';

const args = process.argv.slice(1);
const windowed = args.includes('--windowed');
const captureDir = args.find((a) => a.startsWith('--capture='))?.slice('--capture='.length);
const simulated = captureDir && process.env.CAPTURE_LARGE === '1' ? captureLibrary() : null;
if (captureDir && (simulated || process.env.CAPTURE_REAL !== '1')) {
  const dir = mkdtempSync(path.join(tmpdir(), 'launcher-capture-'));
  app.setPath('userData', dir);
  app.setPath('sessionData', dir);
}
const devUrl = app.isPackaged ? undefined : process.env.VITE_DEV_URL;
const rendererFile = path.join(__dirname, '../renderer/index.html');
const rendererURL = devUrl ? new URL(devUrl).href : pathToFileURL(rendererFile).href;

let overlay: Overlay | undefined;
let input: NativeInput | undefined;
let toggleHud: (()=>void) | undefined;
let hudWindow: BrowserWindow | undefined;
let closeHud: (()=>void) | undefined;
// Cada janela só pode usar seus próprios canais, inclusive no servidor de desenvolvimento.
function handle(channel: string, listener: Parameters<typeof ipcMain.handle>[1]) {
  ipcMain.handle(channel, (event, ...args) => {
    const frame = event.senderFrame;
    const pause = channel === 'pause:command' ||
      (['quick:command','controllers:get'].includes(channel) && event.sender === overlay?.window?.webContents);
    const hud = channel === 'quick:hudState';
    const owner = hud ? hudWindow : pause ? overlay?.window : win;
    if (!owner || !frame || event.sender !== owner.webContents ||
        frame !== owner.webContents.mainFrame || frame.url !== (hud ? rendererURL+'#hud' : pause ? overlay?.url : rendererURL)) {
      throw new Error('Origem IPC inválida.');
    }
    return listener(event, ...args);
  });
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'gameimg',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

let win: BrowserWindow | null = null;
let discovery: Promise<string | null> | undefined;
let avatarPath: string | null = null;
let catalog: CatalogStore;
let steamId64: string | null = simulated ? '76561197960265729' : null;
let images: ImageService;
let refreshing: Promise<LibraryPayload> | undefined;
let captures: Captures;
let scanner: RetroScanner | undefined;

// F11 global só enquanto um jogo confirmado estiver rodando; dentro do launcher não captura.
// `shortcutApp`: appId da Steam ou 'retro:<id>' do jogo retrô armado (v0.5).
let shortcutApp: number | string = 0;
function armCapture(appId: number | string, retroTitle?: string) {
  if (captureDir || shortcutApp === appId) return;
  disarmCapture();
  const target = typeof appId === 'number' ? appId : { retro: retroTitle ?? 'Jogo' };
  try {
    if (globalShortcut.register('F11', () => {
      // Se o menu cobre a partida, retirá-lo antes de capturar o monitor.
      if (overlay?.window) void overlay.command('capture');
      else if (!win?.isFocused()) void captures.capture(target);
    })) shortcutApp = appId;
  } catch { /* atalho em uso por outro programa */ }
}
function disarmCapture() {
  if (shortcutApp) globalShortcut.unregister('F11');
  shortcutApp = 0;
}

// Para encerrar um jogo, só confiamos no diretório da varredura atual.
let steamLibraries: string[] = [];
let installed = new Map<number, string>();

function refreshLibrary() {
  return refreshing ??= scanLibrary().finally(() => { refreshing = undefined; });
}

// Mesmo em um scan parcial, só reaproveitar horas e perfil com proprietário confirmado.
function forPlayer(saved: SavedLibrary): SavedLibrary {
  if (steamId64 && saved.steamId64 === steamId64) return saved;
  return { steamId64, profile: null, games: saved.games.map(g => ({ ...g, playtimeMin: 0, lastPlayed: 0 })) };
}

function setPlayer(id: string | null) {
  if (id === steamId64) return;
  steamId64 = id;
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
  const player = root ? await currentUser(root) : null;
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

    const scan = await scanSteam(steamPath);
    steamLibraries = scan.libraries;
    installed = new Map(scan.games.flatMap(g => g.installed && g.installDir ? [[g.appId, g.installDir]] : []));
    setPlayer(scan.steamId64);
    const saved = forPlayer(cached);
    avatarPath = scan.avatarPath;
    const runningAppId = await getRunningAppId() ?? 0;
    if (runningAppId && !session && !captureDir) watchGame(runningAppId, true);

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
      steamId64, games: scan.games,
      profile: scan.profileName ? { steamId64: steamId64 ?? undefined, name: scan.profileName, hasAvatar: !!avatarPath } : saved.profile,
    };
    const result: LibraryPayload = { ...library, steamFound: true, hasHistory: scan.hasHistory, runningAppId };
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
  if (s.phase === 'stopped') { overlay?.dismiss('quit'); closeHud?.(); }
  if (s.phase === 'running') armCapture(s.appId);
  else if (s.phase === 'stopped' && s.appId === shortcutApp) disarmCapture();
  win?.webContents.send('game:state', s);
}

async function launch(appId: number) {
  if (session && (!session.running || session.appId === appId)) throw new Error('Já existe um jogo em execução ou iniciando.');
  const previous = session;
  session = { appId, running: false };
  try {
    await shell.openExternal(`steam://rungameid/${appId}`);
    watchGame(appId);
  } catch {
    session = null;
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
      } else {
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
  const fullscreen = !capture && (catalog.fullscreen ?? !windowed);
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
    title: 'Launcher',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
      offscreen: capture,
    },
  });

  win.on('closed', () => { win = null; });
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
        toggleHud?.();
        const contents = hudWindow!.webContents;
        const loaded = new Promise<void>(resolve=>contents.once('did-finish-load',()=>resolve()));
        const debug = contents.debugger;
        debug.attach('1.3');
        await debug.sendCommand('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
        await loaded;
        await wait(450);
        const shot = await debug.sendCommand('Page.captureScreenshot',{
          format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width,height,scale:1},
        });
        await fs.writeFile(path.join(dir,'hud.png'),Buffer.from(shot.data,'base64'));
        console.log('[capture] hud');
        closeHud?.();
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
      await win!.webContents.executeJavaScript(`window.__debug?.go(${JSON.stringify(step)})`);
      await wait(2200);
      if (step === 'quick-panel-settings' &&
          !await win!.webContents.executeJavaScript("!!document.querySelector('.quick-settings')")) {
        console.error('As configurações do painel não abriram.');
        app.exit(1);
        return;
      }
      const after = await win!.webContents.executeJavaScript('document.activeElement?.dataset?.navKey ?? null');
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
        format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 },
      });
      await fs.writeFile(path.join(dir, `${step}.png`), Buffer.from(screenshot.data, 'base64'));
    }
    app.quit();
  });
}

async function start() {
  await app.whenReady();
  catalog = new CatalogStore(app.getPath('userData'));
  await catalog.load();

  if (simulated) {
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
  const preview = captureDir && process.env.CAPTURE_REAL !== '1' && process.env.CAPTURE_GRID === '1';
  const grid = new GridArt(catalog, images.cache, preview ? captureGridSource(images) : undefined);
  // Descobre a Steam já na abertura: as capas do catálogo salvo pedem imagens antes do primeiro scan.
  discovery = findSteamPath().then((p) => { images.setSteamPath(p); return p; }, () => null);
  // Confirmar o proprietário antes de mostrar as horas do catálogo na abertura.
  if (!simulated && catalog.snapshot().library?.steamId64) {
    const root = await discovery;
    if (root) setPlayer((await currentUser(root))?.steamId64 ?? null);
  }
  captures = new Captures(catalog, path.join(app.getPath('userData'), 'capthumbs'),
    id => (simulated?.library ?? catalog.snapshot().library)?.games.find(g => g.appId === id)?.name,
    async () => {
      const s = catalog.settings;
      const own = s.soundPack.startsWith('user-') ? await sounds.file(s.soundPack, 'capture') : null;
      win?.webContents.send('capture:done');
      return { on: s.sound, volume: s.volume, pack: s.soundPack, file: own ? 'data:' + own.type + ';base64,' + own.bytes.toString('base64') : null };
    });
  if (captureDir && process.env.CAPTURE_REAL !== '1') await seedCaptures(captures);
  if (captureDir && process.env.CAPTURE_REAL !== '1') await seedRetro();
  const sounds = new SoundPacks(catalog, path.join(app.getPath('userData'), 'sounds'));
  const avatars = new AvatarStore(catalog, path.join(app.getPath('userData'), 'avatar'));
  // O hash usa leitura em blocos e cede a fila enquanto há uma partida.
  let runningRetro: RetroLauncher | undefined;
  let hashNotice: ReturnType<typeof setTimeout> | undefined;
  const hashes = new RetroHashes(path.join(app.getPath('userData'), 'retro-hashes.json'),
    () => !!session || !!runningRetro?.runningId, () => {
      hashNotice ??= setTimeout(() => {
        hashNotice = undefined;
        win?.webContents.send('retro:changed');
      }, 500).unref();
    });
  const art = new RetroArtStore(catalog, path.join(app.getPath('userData'), 'retroart'));
  const manuals = new RetroManuals(catalog);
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
    game: id => catalog.retro.games.find(g => g.id === id), playing: () => !!session || !!runningRetro?.runningId,
    credentials: () => raFixture ? Promise.resolve({ username: 'demo', key: '' }) : readRaCredentials(catalog),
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
  handle('ra:username', () => raFixture ? '••••mo' : raUsernameMask(catalog));
  handle('ra:credentials', async (_, values) => {
    await saveRaCredentials(catalog, values);
    ra.accountChanged();
    win?.webContents.send('ra:changed');
    return raUsernameMask(catalog);
  });
  handle('ra:progress', (_, id, refresh) => ra.forGame(id, refresh === true));
  protocol.handle('gameimg', async (req) => {
    const localArt = await ra.serve(new URL(req.url)) ?? await scraper.serve(new URL(req.url)) ?? await art.serve(new URL(req.url)) ?? await manuals.serve(new URL(req.url));
    if (localArt) return localArt;
    const shot = await captures.serve(new URL(req.url)) ?? await avatars.serve(new URL(req.url)) ?? await sounds.serve(new URL(req.url)) ?? await retro.serve(new URL(req.url)) ?? await models.serve(new URL(req.url));
    if (shot) return shot;
    await discovery;
    if (req.url.startsWith('gameimg://avatar/') && !avatarPath) await refreshing;
    return await grid.handle(req) ?? images.handle(req);
  });

  // ---- Retrô (v0.5). Diálogos precisam da janela e ficam indisponíveis no modo captura. ----
  // Scanner (etapa 3): cada leitura avisa a interface (estado novo + resumo para o toast).
  // RETRO_STABLE_MS só encurta a espera de "arquivo ainda copiando" nos testes.
  scanner = new RetroScanner(catalog, report => {
    win?.webContents.send('retro:changed');
    if (report.added || report.truncated.length)
      win?.webContents.send('retro:report', { ...report, name: systemById(report.system)?.name ?? report.system });
  }, { stableMs: captureDir ? 50 : Number(process.env.RETRO_STABLE_MS) || 3000,
    afterScan: async (games, config) => { hashes.scan(games); await art.scan(games, config); } });
  const models = new RetroModels(app.getPath('userData'), () => win?.webContents.send('retro:changed'));
  const retro = new RetroService(catalog, () => win?.webContents.send('retro:changed'), system => void scanner?.scan(system), models, () => hashes.snapshot);
  const needWin = () => { if (!win || captureDir) throw new Error('Indisponível.'); return win; };
  // Arquivos partem do diálogo. A fixture só existe em perfis isolados de teste/captura.
  handle('retro:folder', (_, id, kind, action) => retro.folder(id, kind, action, action === 'choose' ? needWin() : undefined));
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
  handle('retro:portCandidates', () => ports.candidates());
  handle('retro:portManual', () => ports.manual(needWin()));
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
  const retroLauncher = new RetroLauncher(catalog, {
    state: s => win?.webContents.send('retro:run', s),
    running: game => armCapture('retro:' + game.id, game.title),
    beforeGame: game => saves.begin(game),
    afterGame: game => saves.end(game),
    saveError: () => win?.webContents.send('retro:saveError'),
    stopped: () => {
      closeHud?.();
      overlay?.dismiss('quit');
      if (typeof shortcutApp === 'string') disarmCapture();
      win?.webContents.send('retro:changed');
      if (win?.isMinimized()) win.restore();
      win?.show();
      win?.focus();
    },
  });
  runningRetro = retroLauncher;
  handle('retro:launch', async (_, id, emulatorId) => {
    if (captureDir) throw new Error('Indisponível no modo captura.');
    if (session) throw new Error('Feche o jogo da Steam antes de abrir um jogo retrô.');
    if (saves.writing) throw new Error('Aguarde a operação de saves antes de jogar.');
    await retroLauncher.launch(id, emulatorId);
  });
  // "Escanear agora": um console (id) ou todos (null). Resolve quando a leitura termina.
  handle('retro:scan', async (_, system) => {
    if (system !== null && !systemById(system)) throw new Error('Console inválido.');
    await scanner!.scan(system);
    return retro.state();
  });
  void scanner.start();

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
  async function readBacklog(id: number) {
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
  handle('details:command', (_, cmd, amount) => detailsView.command(cmd, amount));
  handle('sounds:import', async () => {
    if (!win || captureDir) throw new Error('Indisponível.');
    return sounds.import(win);
  });
  handle('sounds:remove', (_, id) => sounds.remove(id));
  handle('avatar:import', async () => {
    if (!win || captureDir) throw new Error('Indisponível.');
    return avatars.import(win);
  });
  handle('avatar:save', (_, avatar) => catalog.saveAvatar(avatar));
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
    const before = catalog.settings.detailsURL;
    const saved = await catalog.saveSettings(patch, migrate === true);
    overlay?.window?.webContents.send('quick:settings',saved);
    if (saved.detailsURL !== before) detailsView.reset();
    return saved;
  });
  handle('game:trailer', (_, id) => details.trailer(id));
  handle('catalog:get', () => {
    const snapshot = catalog.snapshot();
    if (simulated) return { ...snapshot, ...simulated, onboardingDone: true, migrated: true };
    if (snapshot.library) snapshot.library = forPlayer(snapshot.library);
    return snapshot;
  });
  handle('catalog:motion', (_, enabled, migrate) => catalog.saveHomeMotion(enabled, migrate));
  handle('catalog:saveUser', (_, data, migrate) => catalog.saveUser(data, migrate === true));
  handle('library:refresh', () => simulated?.library ?? refreshLibrary());
  handle('game:launch', async (_e, appId: number) => {
    if (simulated || !Number.isInteger(appId) || appId <= 0 || appId > 0xffffffff) throw new Error('Jogo inválido.');
    await launch(appId);
  });
  handle('steam:open', async (_e, appId: number) => {
    if (simulated || !Number.isInteger(appId) || appId <= 0 || appId > 0xffffffff) throw new Error('Jogo inválido.');
    await shell.openExternal(`steam://nav/games/details/${appId}`);
  });
  handle('app:quit', () => app.quit());
  handle('catalog:completeOnboarding', (_, avatar) => catalog.completeOnboarding(avatar));
  handle('grid:keySuffix', () => steamKeySuffix(catalog, 'grid'));
  handle('grid:saveKey', (_, key) => saveSteamKey(catalog, key, 'grid'));
  handle('grid:options', (_, id, kind) => grid.list(id, kind));
  handle('grid:choose', (_, id, kind, token) => grid.choose(id, kind, token));
  handle('steam:keySuffix', () => steamKeySuffix(catalog));
  handle('steam:saveKey', (_, key) => saveSteamKey(catalog, key));
  handle('app:isFullscreen', () => win?.isFullScreen() ?? false);
  handle('catalog:organization', (_, data) => catalog.saveOrganization(data));
  handle('catalog:collections', (_, data) => catalog.saveCollections(data));
  handle('catalog:sections', (_, sections) => catalog.saveSections(sections));
  handle('images:size', () => images.cache.size());
  handle('images:clear', () => images.clearCache());
  handle('app:toggleFullscreen', async (_, persist) => {
    if (!win || captureDir) return false;
    const next = !win.isFullScreen();
    if (persist === true) await catalog.saveFullscreen(next);
    win?.setFullScreen(next);
    return win?.isFullScreen() ?? false;
  });

  createWindow();
  const main = win!;
  const demoStart = Date.now() - 2265000;
  function currentGame(): RunningGame | undefined {
    if (captureDir) return { title: 'Stardew Valley', start: demoStart, source: 'Steam', target: 413150,
      cover: 'gameimg://steam/413150/capsule' };
    const retro = retroLauncher.pauseSession;
    if (retro) return { title: displayTitle(catalog.retro, retro.game), source: 'Retrô', start: retro.start, pid: retro.pid,
      cover: retroArtUrl(catalog.retro, retro.game.id, 'front') ??
        (retro.game.cover && !catalog.retro.artHidden?.[retro.game.id]?.includes('front') ? 'gameimg://retro/' + retro.game.id + '/cover' : ''),
      target: { retro: retro.game.title } };
    if (!playing) return;
    const { appId, start } = playing;
    const snapshot = catalog.snapshot();
    const art = snapshot.artwork[appId]?.capsule;
    const title = snapshot.organization.titles['steam:' + appId] ??
      snapshot.library?.games.find(g => g.appId === appId)?.name ?? 'Jogo da Steam';
    return { title, start, source: 'Steam', target: appId, dir: installed.get(appId),
      cover: 'gameimg://steam/' + appId + '/capsule' + (art ? '?art=' + art : '') };
  }
  const menu = overlay = new Overlay(main, rendererURL + '#overlay', currentGame,
    (target, display) => void captures.capture(target, display), !!captureDir, () => catalog.settings.keyboardTheme);
  handle('pause:command', (_, action, token) => menu.command(action, token));
  const pads = captureDir ? undefined : xinput();
  let vibrating: number | undefined;
  let stopVibration: NodeJS.Timeout | undefined;
  function resetVibration(){
    clearTimeout(stopVibration);
    if(vibrating!==undefined)pads?.vibrate(vibrating,0,0);
    vibrating=undefined;
  }
  function vibrate(kind:Haptic) {
    if(!pads || !catalog.settings.haptics)return;
    const connected=pads.read();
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
  const sensors = new QuickPanelService({
    game:currentGame, battery:pcBattery,
    pads:()=>pads?.read().map(p=>({player:p.player,...pads.battery(p.player)})) ?? [],
    storage:()=>({ roots:[...steamLibraries,...Object.values(catalog.retro.systems).flatMap(s=>s.dirs)],
      captures:captures.base(), saves:path.join(app.getPath('userData'),'retro-saves') }),
  });
  // Capturas usam métricas rotuladas de demonstração e nunca consultam rede ou discos.
  const demoMetrics = () => ({game:currentGame(),cpu:24,ram:58,battery:{percent:76,charging:false},
    pads:[{player:1,type:2,level:3}],network:{kind:'Wi-Fi',online:true,ms:22},
    disks:[{label:'D:',total:1000000000000,free:181000000000}],
    folders:{captures:21000000,saves:8700000}});
  const subscribers = new Set<Electron.WebContents>();
  const watched = new WeakSet<Electron.WebContents>();
  const unwatch = (owner: Electron.WebContents) => {
    subscribers.delete(owner);
    if (!subscribers.size) {
      sensors.close();
      if (!hudWindow) sensors.stopBasic();
    }
  };
  let hudTimer: NodeJS.Timeout | undefined;
  closeHud = () => hudWindow?.destroy();
  toggleHud = () => {
    if (hudWindow) { closeHud?.(); return; }
    if (!currentGame()) return;
    const display = screen.getDisplayMatching(menu.window?.getBounds() ?? main.getBounds());
    const {x,y,width} = display.workArea;
    const hud = hudWindow = new BrowserWindow({
      x:x+width-310,y:y+16,width:294,height:64,show:false,focusable:false,frame:false,
      transparent:true,skipTaskbar:true,resizable:false,
      webPreferences:{preload:path.join(__dirname,'../preload/index.cjs'),sandbox:true,contextIsolation:true,offscreen:!!captureDir},
    });
    hud.setIgnoreMouseEvents(true);
    hud.setAlwaysOnTop(true,'screen-saver');
    hud.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    hud.webContents.on('will-navigate',e=>e.preventDefault());
    hud.webContents.on('render-process-gone',()=>hud.destroy());
    hud.once('closed',()=>{
      clearInterval(hudTimer);
      hudWindow=undefined;
      if (!subscribers.size) sensors.stopBasic();
    });
    function refresh() {
      if (!currentGame()) { hud.destroy(); return; }
      hud.webContents.send('quick:hud',captureDir ? demoMetrics() : sensors.basic());
    }
    hud.webContents.once('did-finish-load',()=>{
      if (!captureDir) hud.showInactive();
      refresh();
      if (!hud.isDestroyed() && !captureDir) hudTimer=setInterval(refresh,2000);
    });
    void hud.loadURL(rendererURL+'#hud').catch(()=>{if(!hud.isDestroyed())hud.destroy();});
  };
  handle('quick:hudState',()=>captureDir?demoMetrics():currentGame()?sensors.basic():undefined);
  handle('quick:command', async (event, action) => {
    const owner = event.sender;
    const external = owner === menu.window?.webContents;
    const state = () => ({ settings:catalog.settings, hud:!!hudWindow });
    if (action === 'open') {
      if (external && (!menu.quick || menu.mode)) return {};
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
    if (action === 'hud') { toggleHud?.(); return state(); }
    if (action === 'dnd') {
      await catalog.saveSettings({doNotDisturb:!catalog.settings.doNotDisturb});
      main.webContents.send('quick:settings',catalog.settings);
      return state();
    }
    if (captureDir) return {};
    if (action === 'lower' || action === 'raise' || action === 'mute') return volume(action) ? {} : { error:'Volume indisponível.' };
    if (action === 'home' || action === 'settings') {
      if (external) menu.dismiss(action);
      else main.webContents.send('pause:route',action);
      return {};
    }
    if (action === 'capture') {
      if (external) return menu.command('capture');
      const game=currentGame();
      if (game) setTimeout(()=>{if(currentGame()?.start===game.start)void captures.capture(game.target);},220);
      return {};
    }
    if (action === 'keyboard' || action === 'mouse') {
      if (!external) menu.toggle();
      const reply = await menu.command(action);
      if (reply.error && !external) menu.dismiss();
      return reply;
    }
    return {};
  });
  const quickToggle = () => {
    if (main.isDestroyed() || menu.mode) return;
    if (menu.window) menu.window.webContents.send('quick:toggle');
    else if (main.isFocused()) main.webContents.send('quick:toggle');
    else menu.toggle('quick');
  };
  if (!captureDir) {
    const toggle = () => { if (!main.isDestroyed()) menu.toggle(); };
    try { globalShortcut.register(shortcut, toggle); globalShortcut.register('Control+Shift+End',quickToggle); } catch { /* atalho ocupado */ }
    if (pads) {
      menu.hasController = () => pads.read().length > 0;
      const mouse = new MouseMode();
      let mousePlayer: number | undefined;
      main.once("closed",()=>mouse.stop());
      input = new NativeInput(pads.read, () => !!menu.window, () => !menu.mode && main.isFocused(), toggle,
        action => {
          menu.window?.webContents.send('pause:action',action);
          if(action==='accept')vibrate('select');
        },
        player => {
          if (!menu.mode) mousePlayer = player;
          void menu.mouseFromGuide();
        },
        (pads,now)=>{
          if (menu.mode !== 'mouse') { mouse.stop(); mousePlayer = undefined; return false; }
          // Só emitir eventos depois que o indicador já estiver visível.
          if(!menu.window?.isVisible())return true;
          mousePlayer ??= pads[0]?.player;
          const pad = pads.find(candidate => candidate.player === mousePlayer);
          const config=catalog.controllers;
          const tuning=profileFor(config,'xbox');
          if (!pad || !mouse.tick(pad, now, config.profiles.xbox?.speed ?? catalog.settings.mouseSpeed,tuning)) { mouse.stop(); menu.dismiss(); }
          return true;
        }, quickToggle, ()=>catalog.controllers, ()=>!!menu.mode,
        held => { if (!main.isDestroyed()) main.webContents.send('input:guide', held); });
      input.start();
    }
  }
  main.once('closed', () => {
    input?.stop();
    resetVibration();
    menu.dismiss('quit');
    closeHud?.();
    sensors.close();
    if (!captureDir) { globalShortcut.unregister(shortcut); globalShortcut.unregister('Control+Shift+End'); }
  });
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore();
    win?.show();
    win?.focus();
  });
  void start();
} else {
  app.quit();
}

let flushed = false;
app.on('before-quit', (event) => {
  if (!catalog || flushed) return;
  event.preventDefault();
  // Se o launcher fechar antes do jogo, registrar apenas o intervalo observado.
  void finishSession(true);
  void catalog.flush().then(() => {
    flushed = true;
    app.quit();
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  captures?.dispose();
  scanner?.dispose();
});

app.on('window-all-closed', () => app.quit());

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
