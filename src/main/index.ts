import { mkdtempSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { validCaptureStep, captureLibrary } from './captureLibrary';
import { app, BrowserWindow, ipcMain, protocol, shell } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { GameState, LibraryPayload } from '../shared/types';
import { saveSteamKey, steamKeySuffix } from './steamKey';
import { GameDetails } from './details';
import { CatalogStore } from './catalog';
import { ImageService } from './images';
import { findSteamPath, getRunningAppId, scanSteam } from './steam';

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

function handle(channel: string, listener: Parameters<typeof ipcMain.handle>[1]) {
  ipcMain.handle(channel, (event, ...args) => {
    const frame = event.senderFrame;
    if (!win || !frame || event.sender !== win.webContents ||
        frame !== win.webContents.mainFrame || frame.url !== rendererURL) {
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
let steamId64: string | null = null;
let images: ImageService;
let refreshing: Promise<LibraryPayload> | undefined;

function refreshLibrary() {
  return refreshing ??= scanLibrary().finally(() => { refreshing = undefined; });
}

async function scanLibrary(): Promise<LibraryPayload> {
  const snapshot = catalog.snapshot();
  const saved = snapshot.library ?? { games: [], profile: null };
  try {
    discovery = findSteamPath();
    const steamPath = await discovery;
    images.setSteamPath(steamPath);
    if (!steamPath) return { ...saved, steamFound: false, runningAppId: 0 };

    const scan = await scanSteam(steamPath);
    steamId64 = scan.steamId64;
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
      games: scan.games,
      profile: scan.profileName ? { name: scan.profileName, hasAvatar: !!avatarPath } : saved.profile,
    };
    const result: LibraryPayload = { ...library, steamFound: true, hasHistory: scan.hasHistory, runningAppId };
    if (!snapshot.readOnly && JSON.stringify(library) !== JSON.stringify(snapshot.library)) {
      try {
        await catalog.saveLibrary(library);
      } catch {
        result.error = 'Não foi possível salvar o catálogo.';
      }
    }
    return result;
  } catch {
    return { ...saved, steamFound: false, runningAppId: 0, error: 'Não foi possível atualizar a Steam.' };
  }
}

// ---- Acompanhamento do jogo em execução (via RunningAppID da Steam) ----
let session: { appId: number; running: boolean } | null = null;

function sendState(s: GameState) {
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
  let misses = 0;
  sendState({ appId, phase: seen ? 'running' : 'launching' });

  async function poll() {
    const running = await getRunningAppId();
    if (session !== current) return;
    if (running === appId && !current.running) {
      current.running = true;
      sendState({ appId, phase: 'running' });
    }
    misses = running === null || running === appId ? 0 : misses + 1;
    if (!current.running && Date.now() - started > 120_000) {
      session = null;
      sendState({ appId, phase: 'stopped' });
    } else if (current.running && misses >= 2) {
      // Esperar um scan anterior para ler as horas após o fechamento.
      await refreshing;
      const updated = await refreshLibrary();
      if (session !== current) return;
      session = null;
      win?.webContents.send('library:updated', updated);
      sendState({ appId, phase: 'stopped', hoursUpdated: !!updated.hasHistory && !updated.error });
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
    width: capture ? 1920 : 1600,
    height: capture ? 1080 : 900,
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
  if (!capture) win.once('ready-to-show', () => win?.show());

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
    await win!.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    await wait(4000);
    const steps = (process.env.CAPTURE_STEPS ?? 'home,home-move,library,game,retro').split(',');
    for (const step of steps) {
      if (!validCaptureStep(step)) {
        console.error('Nome de passo de captura inválido.');
        app.exit(1);
        return;
      }
      const checkGrid = simulated && step === 'library-refresh';
      const scroll = () => win!.webContents.executeJavaScript("document.querySelector('.library')?.scrollTop");
      const top = checkGrid && await scroll();
      const before = await win!.webContents.executeJavaScript('document.activeElement?.dataset?.navKey ?? null');
      await win!.webContents.executeJavaScript(`window.__debug?.go(${JSON.stringify(step)})`);
      await wait(2200);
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
      const img = await win!.webContents.capturePage();
      await fs.writeFile(path.join(dir, `${step}.png`), img.toPNG());
    }
    app.quit();
  });
}

async function start() {
  await app.whenReady();
  catalog = new CatalogStore(app.getPath('userData'));
  await catalog.load();

  images = new ImageService(null, path.join(app.getPath('userData'), 'imgcache'), () => avatarPath);
  // Descobre a Steam já na abertura: as capas do catálogo salvo pedem imagens antes do primeiro scan.
  discovery = findSteamPath().then((p) => { images.setSteamPath(p); return p; }, () => null);
  protocol.handle('gameimg', async (req) => {
    await discovery;
    if (req.url.startsWith('gameimg://avatar/') && !avatarPath) await refreshing;
    return images.handle(req);
  });

  const details = new GameDetails(app.getPath('userData'), catalog);
  handle('game:achievements', async (_, id, refresh) => {
    if (!steamId64 && refreshing) await refreshing;
    return details.achievements(id, steamId64, refresh === true);
  });
  handle('game:trailer', (_, id) => details.trailer(id));
  handle('catalog:get', () => simulated
    ? { ...catalog.snapshot(), ...simulated, onboardingDone: true, migrated: true }
    : catalog.snapshot());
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
  void catalog.flush().then(() => {
    flushed = true;
    app.quit();
  });
});

app.on('window-all-closed', () => app.quit());
