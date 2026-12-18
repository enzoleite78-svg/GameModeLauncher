import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { captureLibrary } from './captureLibrary';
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
if (simulated) {
  const dir = mkdtempSync(path.join(tmpdir(), 'launcher-capture-'));
  app.setPath('userData', dir);
  app.setPath('sessionData', dir);
}
const devUrl = process.env.VITE_DEV_URL;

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
    const runningAppId = await getRunningAppId();
    if (runningAppId && !watchTimer && !captureDir) watchGame(runningAppId, true);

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
    const result: LibraryPayload = { ...library, steamFound: true, runningAppId };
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
let watchTimer: NodeJS.Timeout | null = null;

function sendState(s: GameState) {
  win?.webContents.send('game:state', s);
}

function watchGame(appId: number, alreadyRunning = false) {
  if (watchTimer) clearInterval(watchTimer);
  const started = Date.now();
  let seen = alreadyRunning;
  sendState({ appId, phase: alreadyRunning ? 'running' : 'launching' });
  watchTimer = setInterval(async () => {
    const running = await getRunningAppId();
    if (running === appId) {
      if (!seen) {
        seen = true;
        sendState({ appId, phase: 'running' });
      }
      return;
    }
    const gaveUp = !seen && Date.now() - started > 120_000;
    if (seen || gaveUp) {
      clearInterval(watchTimer!);
      watchTimer = null;
      sendState({ appId, phase: 'stopped' });
      if (seen) {
        // Jogo fechou: atualiza horas e devolve o foco ao launcher
        const updated = await refreshLibrary();
        win?.webContents.send('library:updated', updated);
        if (win) {
          if (win.isMinimized()) win.restore();
          win.show();
          win.focus();
        }
      }
    }
  }, 2500);
}

function createWindow() {
  const capture = !!captureDir;
  const fullscreen = !capture && (catalog.fullscreen ?? !windowed);
  win = new BrowserWindow({
    width: capture ? 1920 : 1600,
    height: capture ? 1080 : 900,
    useContentSize: true,
    fullscreen,
    frame: !capture && !fullscreen,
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
    if (!devUrl || !url.startsWith(devUrl)) e.preventDefault();
  });
  if (!capture) win.once('ready-to-show', () => win?.show());

  if (devUrl) win.loadURL(devUrl);
  else win.loadFile(path.join(__dirname, '../renderer/index.html'));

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
      const before = await win!.webContents.executeJavaScript('document.activeElement?.dataset?.navKey ?? null');
      await win!.webContents.executeJavaScript(`window.__debug?.go(${JSON.stringify(step)})`);
      await wait(2200);
      const after = await win!.webContents.executeJavaScript('document.activeElement?.dataset?.navKey ?? null');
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

app.whenReady().then(async () => {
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
  ipcMain.handle('game:achievements', async (_, id, refresh) => {
    if (!steamId64 && refreshing) await refreshing;
    return details.achievements(id, steamId64, refresh === true);
  });
  ipcMain.handle('game:trailer', (_, id) => details.trailer(id));
  ipcMain.handle('catalog:get', () => simulated
    ? { ...catalog.snapshot(), ...simulated, onboardingDone: true, migrated: true }
    : catalog.snapshot());
  ipcMain.handle('catalog:saveUser', (_, data, migrate) => catalog.saveUser(data, migrate === true));
  ipcMain.handle('library:refresh', () => simulated?.library ?? refreshLibrary());
  ipcMain.handle('game:launch', async (_e, appId: number) => {
    if (simulated || !Number.isInteger(appId)) return;
    await shell.openExternal(`steam://rungameid/${appId}`);
    watchGame(appId);
  });
  ipcMain.handle('steam:open', async (_e, appId: number) => {
    if (simulated || !Number.isInteger(appId)) return;
    await shell.openExternal(`steam://nav/games/details/${appId}`);
  });
  ipcMain.handle('app:quit', () => app.quit());
  ipcMain.handle('catalog:completeOnboarding', (_, avatar) => catalog.completeOnboarding(avatar));
  ipcMain.handle('steam:keySuffix', () => steamKeySuffix(catalog));
  ipcMain.handle('steam:saveKey', (_, key) => saveSteamKey(catalog, key));
  ipcMain.handle('app:isFullscreen', () => win?.isFullScreen() ?? false);
  ipcMain.handle('catalog:sections', (_, sections) => catalog.saveSections(sections));
  ipcMain.handle('images:size', () => images.cache.size());
  ipcMain.handle('images:clear', () => images.cache.clear());
  ipcMain.handle('app:toggleFullscreen', async (_, persist) => {
    if (!win || captureDir) return false;
    const next = !win.isFullScreen();
    if (persist === true) await catalog.saveFullscreen(next);
    win?.setFullScreen(next);
    return win?.isFullScreen() ?? false;
  });

  createWindow();
});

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
