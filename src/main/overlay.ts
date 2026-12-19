import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { closeRetro, closeSteam, previousWindow, shutdown, steamTargets, suspend, volume } from './native/windows';
import type { PauseInfo, PauseReply } from '../shared/pause';

export interface RunningGame extends PauseInfo {
  target: number | { retro: string };
  dir?: string;
  pid?: number;
}
type Pending = { token: string; execute: () => Promise<PauseReply> };
const unavailable = { error: 'Ação indisponível neste PC.' };

// Uma janela por abertura. Destruir ao sair descarta também os listeners,
// o documento e qualquer confirmação pendente da sessão anterior.
export class Overlay {
  window?: BrowserWindow;
  private pending?: Pending;
  private busy = false;
  private previous?: ReturnType<typeof previousWindow>;
  private game?: RunningGame;
  constructor(private main: BrowserWindow, readonly url: string,
    private current: () => RunningGame | undefined,
    private capture: (target: RunningGame['target'], display: Electron.Display) => void,
    private demo = false) {}

  toggle() {
    if (this.window) { this.dismiss(); return; }
    this.game = this.current();
    this.previous = this.game && !this.main.isFocused() ? previousWindow() : undefined;
    const display = this.previous ? screen.getDisplayNearestPoint(screen.screenToDipPoint(
      { x: this.previous.x, y: this.previous.y })) : screen.getDisplayMatching(this.main.getBounds());
    const win = this.window = new BrowserWindow({
      ...display.bounds, show: false, frame: false, transparent: true, resizable: false,
      skipTaskbar: true, alwaysOnTop: true, hasShadow: false, backgroundColor: '#00000000',
      webPreferences: { preload: path.join(__dirname, '../preload/index.cjs'),
        sandbox: true, contextIsolation: true, offscreen: this.demo },
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', e => e.preventDefault());
    win.webContents.on('render-process-gone', () => { if (this.window === win) this.dismiss(); });
    win.once('close', e => { e.preventDefault(); this.dismiss(); });
    win.once('ready-to-show', () => {
      if (this.window !== win || this.demo) return;
      win.showInactive();
      win.focus();
    });
    void win.loadURL(this.url).catch(() => { if (this.window === win) this.dismiss(); });
  }

  dismiss(destination?: 'home' | 'settings' | 'quit') {
    const win = this.window;
    if (!win) return;
    this.window = undefined;
    this.pending = undefined;
    this.busy = false;
    win.destroy();
    if (this.demo || destination === 'quit' || this.main.isDestroyed()) return;
    if (!destination && this.sameGame() && this.previous?.restore()) return;
    if (this.main.isMinimized()) this.main.restore();
    this.main.show();
    this.main.focus();
    if (destination) this.main.webContents.send('pause:route', destination);
  }

  private sameGame() {
    const now = this.current();
    return !!now && (typeof now.target !== 'number' || now.target === this.game?.target) && now.start === this.game?.start && now.source === this.game.source &&
      now.pid === this.game.pid && now.dir === this.game.dir;
  }

  private ask(title: string, detail: string, accept: string, execute: Pending['execute']) {
    const token = randomUUID();
    this.pending = { token, execute };
    return { prompt: { token, title, detail, accept } };
  }

  private async prepareClose(win: BrowserWindow, game: RunningGame): Promise<PauseReply> {
    const title = 'Fechar ' + game.title + '?';
    if (this.demo) return this.ask(title, 'Jogo.exe · Motor.exe', 'Fechar jogo', async () => unavailable);
    if (typeof game.target === 'number') {
      const dir = game.dir;
      const targets = dir ? await steamTargets(dir) : [];
      if (this.window !== win || !this.sameGame() || !dir || !targets.length)
        return { error: 'Nenhum processo confirmado na pasta deste jogo.' };
      return this.ask(title, targets.map(p => path.basename(p.file)).join(' · '), 'Fechar jogo', async () => {
        if (!this.sameGame() || !await closeSteam(dir, targets, () => this.window === win && this.sameGame()))
          return { error: 'Não foi possível fechar todos os processos confirmados.' };
        if (this.window === win) this.dismiss();
        return {};
      });
    }
    const pid = game.pid;
    if (!pid) return { error: 'O emulador original já saiu.' };
    return this.ask(title, 'O progresso não salvo pode ser perdido.', 'Fechar jogo', async () => {
      if (!this.sameGame()) return unavailable;
      await closeRetro(pid, false);
      // Dá tempo ao emulador para gravar os saves no encerramento normal.
      for (let i = 0; i < 30 && this.window === win && this.sameGame(); i++)
        await new Promise(resolve => setTimeout(resolve, 100));
      if (this.window !== win || !this.sameGame()) {
        if (this.window === win) this.dismiss();
        return {};
      }
      return this.ask('O jogo não respondeu. Forçar?', 'Você pode perder progresso não salvo.', 'Forçar', async () => {
        if (!this.sameGame() || !await closeRetro(pid, true)) return unavailable;
        if (this.window === win) this.dismiss();
        return {};
      });
    });
  }

  async command(action: unknown, token?: unknown): Promise<PauseReply> {
    const win = this.window;
    if (!win || this.busy) return unavailable;
    this.busy = true;
    try {
      const pending = this.pending;
      this.pending = undefined;
      if (action === 'state') {
        if (!this.game) return {};
        const { title, cover, start, source } = this.game;
        return { game: { title, cover, start, source } };
      }
      if (action === 'cancel') return {};
      if (action === 'resume') { this.dismiss(); return {}; }
      if (action === 'close' && this.game && this.sameGame()) return await this.prepareClose(win, this.game);
      if (this.demo) return unavailable;
      if (action === 'home' || action === 'settings') { this.dismiss(action); return {}; }
      if (action === 'capture' && this.game && this.sameGame()) {
        const session = this.game;
        const target = session.target;
        const display = screen.getDisplayMatching(win.getBounds());
        this.dismiss();
        // Aguarda o compositor remover o menu antes de pedir a imagem do monitor.
        setTimeout(() => { if (!this.window && this.game === session && this.sameGame()) this.capture(target, display); }, 180);
        return {};
      }
      if (action === 'lower' || action === 'raise' || action === 'mute') return volume(action) ? {} : unavailable;
      if (action === 'confirm' && pending && token === pending.token) return await pending.execute();
      if (action === 'shutdown' || action === 'suspend') {
        const label = action === 'shutdown' ? 'Desligar' : 'Suspender';
        return this.ask(label + ' o PC?', 'Salve seu progresso antes de continuar.', label, async () => {
          const ok = action === 'shutdown' ? await shutdown() : suspend();
          if (!ok) return unavailable;
          if (this.window === win) this.dismiss();
          return {};
        });
      }
      return unavailable;
    } catch { return unavailable; }
    finally { if (this.window === win) this.busy = false; }
  }
}
