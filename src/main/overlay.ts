import { BrowserWindow, screen } from 'electron';
import { inputAvailable, typeKey } from './native/sendInput';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { alive, closeRetro, closeSteam, closeTargets, hasWindow, previousWindow, shutdown, steamTargets, suspend, volume, type Target } from './native/windows';
import type { PauseInfo, PauseReply } from '../shared/pause';

export interface RunningGame extends PauseInfo {
  target: number | string | { retro: string };
  dir?: string;
  pid?: number;
}
type Pending = { token: string; execute: () => Promise<PauseReply> };
const unavailable = { error: 'Ação indisponível neste PC.' };

// Uma janela por abertura. Destruir ao sair descarta também os listeners,
// o documento e qualquer confirmação pendente da sessão anterior.
export class Overlay {
  window?: BrowserWindow;
  hasController = () => false;
  /** v1.3: congela o jogo enquanto o menu está aberto e o devolve à frente (index.ts). */
  freezer?: { freeze(game: RunningGame): void; thaw(): void; park(): void; front(game: RunningGame): boolean };
  /** Processos de um jogo da Epic, da GOG ou adicionado à mão (index.ts). */
  targets?: (game: RunningGame) => Promise<Target[]>;
  /** Desligar o PC (index.ts avisa antes o Modo Console). */
  powerOff = shutdown;
  private watch?: NodeJS.Timeout;
  mode?: 'keyboard' | 'mouse';
  // O alvo é escolhido antes de o menu receber o foco.
  private targetWindow?: ReturnType<typeof previousWindow>;
  private pending?: Pending;
  private busy = false;
  private previous?: ReturnType<typeof previousWindow>;
  private game?: RunningGame;
  constructor(private main: BrowserWindow, readonly url: string,
    private current: () => RunningGame | undefined,
    private capture: (target: RunningGame['target'], display: Electron.Display) => void,
    private demo = false, private theme = () => "Vidro escuro") {}

  quick = false;
  private quickOnly = false;
  toggle(initial?: 'mouse' | 'quick') {
    if (this.window) { this.dismiss(); return; }
    this.game = this.current();
    this.targetWindow = previousWindow();
    this.quick = this.quickOnly = initial === 'quick';
    this.mode = initial === 'mouse' ? initial : undefined;
    this.previous = (this.game || initial === 'quick') && !this.main.isFocused() ? this.targetWindow : undefined;
    const display = this.previous ? screen.getDisplayNearestPoint(screen.screenToDipPoint(
      { x: this.previous.x, y: this.previous.y })) : screen.getDisplayMatching(this.main.getBounds());
    const win = this.window = new BrowserWindow({
      ...display.bounds, focusable: initial !== 'mouse', show: false, frame: false, transparent: true, resizable: false,
      skipTaskbar: true, alwaysOnTop: true, hasShadow: false, backgroundColor: '#00000000',
      webPreferences: { preload: path.join(__dirname, '../preload/index.cjs'),
        sandbox: true, contextIsolation: true, offscreen: this.demo },
    });
    if(initial === 'mouse')this.configureMode(initial);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', e => e.preventDefault());
    win.webContents.on('render-process-gone', () => { if (this.window === win) this.dismiss(); });
    win.once('close', e => { e.preventDefault(); this.dismiss(); });
    win.once('ready-to-show', () => {
      if (this.window !== win || this.demo) return;
      win.showInactive();
      if (!this.mode) win.focus();
      // O menu precisa estar visível e com o foco antes de o jogo parar de responder às mensagens.
      const game = this.game;
      if (game && !this.mode) setTimeout(() => { if (this.window === win && !this.mode && this.sameGame()) this.freezer?.freeze(game); }, 120);
    });
    // O jogo fechou sozinho com o menu aberto: o menu sai junto.
    clearInterval(this.watch);
    if (this.game && !this.demo) this.watch = setInterval(() => { if (this.window !== win) return; if (!this.busy && !this.mode && !this.current()) this.leave(); }, 700);
    this.watch?.unref?.();
    void win.loadURL(this.url).catch(() => { if (this.window === win) this.dismiss(); });
  }

  // O atalho físico também pode ser usado enquanto o menu já está aberto.
  async mouseFromGuide() {
    if (!inputAvailable) return;
    if (!this.window) { this.toggle('mouse'); return; }
    if (this.mode) return;
    const window = this.window;
    const reply = await this.command('mouse');
    if (this.window === window) window.webContents.send('pause:mode', reply);
  }

  private configureMode(mode:'keyboard'|'mouse'){
    // Digitar e mover o mouse precisam do jogo respondendo.
    this.freezer?.thaw();
    const win=this.window!;
    const area=screen.getDisplayMatching(win.getBounds()).workArea;
    this.mode=mode;
    win.setFocusable(false);
    const width=mode==='mouse'?Math.min(area.width,330):Math.min(area.width,1100);
    const height=mode==='mouse'?60:Math.min(area.height,410);
    win.setBounds({x:area.x+(mode==='mouse'?area.width-width:Math.floor((area.width-width)/2)),y:area.y+area.height-height,width,height});
    win.setIgnoreMouseEvents(mode==='mouse');
    this.main.webContents.send('pause:block',true);
  }
  dismiss(destination?: 'home' | 'settings' | 'discord' | 'shelf' | 'quit') {
    const win = this.window;
    if (!win) return;
    const external = !!this.mode;
    const restoreQuick = this.quick && !this.game;
    if(this.mode && !this.main.isDestroyed())this.main.webContents.send('pause:block',false);
    this.quick = false;
    this.mode=undefined;
    this.window = undefined;
    clearInterval(this.watch);
    this.pending = undefined;
    this.busy = false;
    // Ao ir para o launcher o jogo continua parado; ele volta a rodar quando o launcher perde o foco.
    if (!destination || destination === 'quit') this.freezer?.thaw();
    else if (this.game) this.freezer?.park();
    win.destroy();
    if (this.demo || destination === 'quit' || this.main.isDestroyed()) return;
    if (!destination && external && this.targetWindow?.restore()) return;
    if (!destination && restoreQuick && this.previous?.restore()) return;
    if (!destination && this.sameGame() && this.previous?.restore()) return;
    // Menu aberto sobre o launcher com um jogo atrás: Continuar volta ao jogo.
    if (!destination && !this.quickOnly && this.game && this.sameGame() && this.freezer?.front(this.game)) return;
    if (this.main.isMinimized()) this.main.restore();
    this.main.show();
    this.main.focus();
    if (destination) this.main.webContents.send('pause:route', destination);
  }

  /** O jogo acabou: fecha o menu e volta ao launcher, sem tentar trazer a janela do jogo de volta. */
  private leave() { this.game = undefined; this.quick = false; this.previous = undefined; this.dismiss(); }

  private sameGame() {
    const now = this.current();
    return !!now && (typeof now.target === 'object' || now.target === this.game?.target) && now.start === this.game?.start && now.source === this.game.source &&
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
    if (typeof game.target !== 'object') {
      const dir = game.dir, list = typeof game.target === 'number' ? () => dir ? steamTargets(dir) : Promise.resolve([]) : () => this.targets?.(game) ?? Promise.resolve([]);
      const same = () => this.window === win && this.sameGame();
      const end = (targets: Target[], force: boolean) => typeof game.target === 'number' ? closeSteam(dir!, targets, same, force) : closeTargets(list, targets, same, force);
      const targets = await list();
      if (this.window !== win || !this.sameGame() || !targets.length)
        return { error: 'Nenhum processo confirmado na pasta deste jogo.' };
      // Fechou de verdade, ou sobrou só um processo de apoio sem janela. O jogo tem tempo de gravar o save.
      const shown = hasWindow(targets);
      const gone = async (tries: number) => {
        for (let i = 0; i < tries && same(); i++) {
          if (!targets.some(alive) || shown && i >= 20 && !hasWindow(targets)) return true;
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        return !same();
      };
      return this.ask(title, targets.map(p => path.basename(p.file)).join(' · '), 'Fechar jogo', async () => {
        this.freezer?.thaw();
        if (!this.sameGame()) return unavailable;
        // Um processo de apoio pode recusar o pedido; quem decide é o jogo ter saído ou não.
        await end(targets, false);
        if (await gone(80)) { if (this.window === win) this.leave(); return {}; }
        return this.ask('O jogo não respondeu. Forçar?', 'Você pode perder progresso não salvo.', 'Forçar', async () => {
          if (!this.sameGame()) return unavailable;
          await end(targets.filter(alive), true);
          if (!await gone(30)) return { error: 'Não foi possível fechar o jogo.' };
          if (this.window === win) this.leave();
          return {};
        });
      });
    }
    const pid = game.pid;
    if (!pid) return { error: 'O emulador original já saiu.' };
    return this.ask(title, 'O progresso não salvo pode ser perdido.', 'Fechar jogo', async () => {
      if (!this.sameGame()) return unavailable;
      this.freezer?.thaw();
      await closeRetro(pid, false);
      // Dá tempo ao emulador para gravar os saves no encerramento normal.
      for (let i = 0; i < 30 && this.window === win && this.sameGame(); i++)
        await new Promise(resolve => setTimeout(resolve, 100));
      if (this.window !== win || !this.sameGame()) {
        if (this.window === win) this.leave();
        return {};
      }
      return this.ask('O jogo não respondeu. Forçar?', 'Você pode perder progresso não salvo.', 'Forçar', async () => {
        if (!this.sameGame() || !await closeRetro(pid, true)) return unavailable;
        if (this.window === win) this.leave();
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
      if (action === 'resume') { this.dismiss(); return {}; }
      if(action==='type'){
        if(this.mode==='keyboard' && !this.demo && !this.targetWindow?.active())return {error:'Volte à janela indicada para digitar.'};
        if(this.demo || this.mode!=='keyboard' || !this.targetWindow?.active() || typeof token!=='string')return unavailable;
        return typeKey(token)?{}:unavailable;
      }
      if(action==='mouse'||action==='keyboard'){
        if (!this.demo && (!inputAvailable || !this.targetWindow)) return unavailable;
        if (!this.demo && !this.hasController()) return { error: 'Conecte um controle compatível com XInput.' };
        this.configureMode(action);
        if(!this.demo && !this.targetWindow?.active() && !this.targetWindow?.restore()){this.dismiss();return unavailable;}
      }
      if(this.mode)return {mode:this.mode,title:this.demo?'Janela de exemplo':this.targetWindow?.title,theme:this.theme()};
      if (action === 'panel') {
        this.quick = true;
        return { panel: true };
      }
      if (action === 'state') {
        if (this.quick) return { panel:true };
        if (!this.game) return {};
        const { title, cover, start, source, home } = this.game;
        return { game: { title, cover, start, source, ...home && { home: { ...home, pad: this.hasController() } } } };
      }
      if (action === 'cancel') return {};
      if (action === 'close' && this.game && this.sameGame()) return await this.prepareClose(win, this.game);
      if (this.demo) return unavailable;
      if (action === 'home' || action === 'settings' || action === 'discord') { this.dismiss(action); return {}; }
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
          const ok = action === 'shutdown' ? await this.powerOff() : suspend();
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
