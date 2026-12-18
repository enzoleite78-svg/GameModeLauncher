import { app, BrowserWindow, ipcMain, protocol, shell } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { GameState, LibraryPayload } from '../shared/types';
import { ImageService } from './images';
import { findSteamPath, getRunningAppId, scanSteam } from './steam';

const args = process.argv.slice(1);
const windowed = args.includes('--windowed');
const captureDir = args.find((a) => a.startsWith('--capture='))?.slice('--capture='.length);
const devUrl = process.env.VITE_DEV_URL;

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'gameimg',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

let win: BrowserWindow | null = null;
let steamPath: string | null = null;
let avatarPath: string | null = null;
let library: LibraryPayload | null = null;
let images: ImageService;

async function loadLibrary(force = false): Promise<LibraryPayload> {
  if (library && !force) return library;
  try {
    steamPath ??= await findSteamPath();
    images.setSteamPath(steamPath);
    if (!steamPath) {
      library = { games: [], profile: null, steamFound: false, runningAppId: 0 };
      return library;
    }
    const scan = await scanSteam(steamPath);
    avatarPath = scan.avatarPath;
    library = {
      games: scan.games,
      profile: scan.profileName ? { name: scan.profileName, hasAvatar: !!scan.avatarPath } : null,
      steamFound: true,
      runningAppId: await getRunningAppId(),
    };
  } catch (err) {
    library = { games: [], profile: null, steamFound: !!steamPath, runningAppId: 0, error: String(err) };
  }
  return library;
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
        win?.webContents.send('library:updated', await loadLibrary(true));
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
  win = new BrowserWindow({
    width: capture ? 1920 : 1600,
    height: capture ? 1080 : 900,
    useContentSize: true,
    fullscreen: !windowed && !capture,
    frame: windowed && !capture,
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
      console.log(`[capture] ${step}: ${before} -> ${after}`);
      const img = await win!.webContents.capturePage();
      await fs.writeFile(path.join(dir, `${step}.png`), img.toPNG());
    }
    app.quit();
  });
}

app.whenReady().then(() => {
  images = new ImageService(null, path.join(app.getPath('userData'), 'imgcache'), () => avatarPath);
  protocol.handle('gameimg', (req) => images.handle(req));

  ipcMain.handle('library:get', async () => {
    const lib = await loadLibrary();
    // Jogo já aberto antes do launcher: acompanha para saber quando fechar
    if (lib.runningAppId && !watchTimer && !captureDir) watchGame(lib.runningAppId, true);
    return lib;
  });
  ipcMain.handle('library:refresh', () => loadLibrary(true));
  ipcMain.handle('game:launch', async (_e, appId: number) => {
    if (!Number.isInteger(appId)) return;
    await shell.openExternal(`steam://rungameid/${appId}`);
    watchGame(appId);
  });
  ipcMain.handle('steam:open', async (_e, appId: number) => {
    if (!Number.isInteger(appId)) return;
    await shell.openExternal(`steam://nav/games/details/${appId}`);
  });
  ipcMain.handle('app:quit', () => app.quit());
  ipcMain.handle('app:toggleFullscreen', () => win?.setFullScreen(!win.isFullScreen()));

  createWindow();
});

app.on('window-all-closed', () => app.quit());
