import { BrowserWindow, screen } from 'electron';
import { inputAvailable, typeKey } from './native/sendInput';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { alive, closeRetro, closeSteam, closeTargets, hasWindow, openedBy, previousWindow, processFamily, shutdown, steamTargets, suspend, volume, type Target } from './native/windows';
import type { PauseInfo, PauseReply } from '../shared/pause';

export interface RunningGame extends PauseInfo {
  target: number | string | { retro: string };
  dir?: string;
  pid?: number;
}
type Pending = { token: string; execute: () => Promise<PauseReply> };
/** Vários processos do mesmo programa aparecem uma vez, com a quantidade. */
const names = (files: string[]) => {
  const all = files.map(file => path.basename(file));
  return [...new Set(all)].map(name => { const n = all.filter(x => x === name).length; return n > 1 ? `${name} (${n})` : name; }).join(' · ');
};
/** Só o que cabe na pergunta, até 8 nomes. O resto não é fechado escondido: vai para a pergunta seguinte. */
const fit = (list: Target[]) => { const shown = new Set([...new Set(list.map(t => path.basename(t.file)))].slice(0, 8)); return list.filter(t => shown.has(path.basename(t.file))); };
const unavailable = { error: 'Ação indisponível neste PC.' };

// O Windows encolhe a janela nova para o espaço fora da barra de tarefas. Só o tamanho pedido depois vale para o monitor inteiro.
function cover(win: BrowserWindow, area: Electron.Rectangle) {
  win.setBounds(area);
  // Entre monitores com escalas diferentes, o tamanho muda na travessia: repete já no destino.
  const now = win.getBounds();
  if (now.width !== area.width || now.height !== area.height) win.setBounds(area);
}

// Uma janela por abertura. Destruir ao sair descarta também os listeners,
// o documento e qualquer confirmação pendente da sessão anterior.
export class Overlay {
  window?: BrowserWindow;
  hasController = () => false;
  /** v1.3: congela o jogo enquanto o menu está aberto e o devolve à frente (index.ts). */
  freezer?: { freeze(game: RunningGame): void; thaw(): void; /** Nenhum destes ficou parado (sem lista: nada ficou). */ released?(targets?: Target[]): boolean; park(): void; front(game: RunningGame): boolean };
  /** Processos de um jogo da Epic, da GOG ou adicionado à mão (index.ts). */
  targets?: (game: RunningGame) => Promise<Target[]>;
  /** O menu abriu ou fechou: o medidor sai da frente na hora. */
  changed?: () => void;
  /** Desligar o PC (index.ts avisa antes o Modo Console). */
  powerOff = shutdown;
  private watch?: NodeJS.Timeout;
  mode?: 'keyboard' | 'mouse';
  // O alvo é escolhido antes de o menu receber o foco.
  private targetWindow?: ReturnType<typeof previousWindow>;
  private pending?: Pending;
  private busy = false;
  /** Fechando um emulador, ou com uma resposta disso na tela: o fim da partida não tira o menu antes da hora. */
  private held = false;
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
    this.changed?.();
    const fill = () => { if (this.window === win && !this.mode && !this.demo) cover(win, screen.getDisplayMatching(win.getBounds()).bounds); };
    if(initial === 'mouse')this.configureMode(initial);
    else if (!this.demo) cover(win, display.bounds);
    // Um jogo em tela cheia exclusiva devolve a resolução do Windows quando o menu aparece.
    screen.on('display-metrics-changed', fill);
    win.once('closed', () => screen.off('display-metrics-changed', fill));
    win.setAlwaysOnTop(true, 'screen-saver');
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', e => e.preventDefault());
    // Menu que não abre ou trava não pode deixar o jogo parado.
    const fail = () => { if (this.window === win) this.dismiss(); };
    const opening = this.demo ? undefined : setTimeout(fail, 10_000);
    let stalled: NodeJS.Timeout | undefined;
    win.on('unresponsive', () => { stalled ??= setTimeout(fail, 10_000); });
    win.on('responsive', () => { clearTimeout(stalled); stalled = undefined; });
    win.once('closed', () => { clearTimeout(opening); clearTimeout(stalled); });
    win.webContents.on('render-process-gone', fail);
    win.once('close', e => { e.preventDefault(); this.dismiss(); });
    win.once('ready-to-show', () => {
      clearTimeout(opening);
      if (this.window !== win || this.demo) return;
      win.showInactive();
      fill();
      if (!this.mode) win.focus();
      // O menu precisa estar visível e com o foco antes de o jogo parar de responder às mensagens.
      const game = this.game;
      if (game && !this.mode) setTimeout(() => { if (this.window === win && !this.busy && !this.mode && this.sameGame()) this.freezer?.freeze(game); }, 120);
    });
    // O jogo fechou sozinho com o menu aberto: o menu sai junto.
    clearInterval(this.watch);
    if (this.game && !this.demo) this.watch = setInterval(() => { if (this.window !== win) return; if (!this.busy && !this.held && !this.mode && !this.current()) this.leave(); }, 700);
    this.watch?.unref?.();
    void win.loadURL(this.url).catch(fail);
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
    if (destination === 'quit' && this.held) {
      // O fim da partida traz o launcher para a frente; o foco volta para o menu.
      setTimeout(() => { if (this.window === win) win.focus(); }, 150);
      return;
    }
    this.held = false;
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
    this.changed?.();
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

  /** O jogo acabou: fecha o menu e volta ao launcher, sem tentar trazer a janela do jogo de volta. Se outro já começou, vai para ele. */
  private leave() { this.follow(); this.quick = false; this.dismiss(); }
  private follow() {
    const now = this.current();
    this.game = now && now.start !== this.game?.start ? now : undefined;
    this.previous = undefined;
  }

  private sameGame() {
    const now = this.current();
    return !!now && (typeof now.target === 'object' || now.target === this.game?.target) && now.start === this.game?.start && now.source === this.game.source &&
      now.pid === this.game.pid && now.dir === this.game.dir;
  }

  private ask(title: string, detail: string, accept: string, execute: Pending['execute'], wait?: string) {
    const token = randomUUID();
    this.pending = { token, execute };
    return { prompt: { token, title, detail, accept, wait } };
  }

  /** Uma pergunta só. Depois do sim, o launcher força sozinho o que não fechar. Só o jogo que não descongela pede outro sim. */
  private async prepareClose(win: BrowserWindow, game: RunningGame): Promise<PauseReply> {
    const confirm = (files: string[], execute: Pending['execute']) => this.ask('Fechar ' + game.title + '?',
      'O que você não salvou dentro do jogo será perdido. Vai fechar: ' + names(files), 'Fechar jogo', execute,
      'Fechando o jogo… Se ele não sair em alguns segundos, o launcher força.');
    if (this.demo) return confirm(['Jogo.exe', 'Motor.exe'], async () => unavailable);
    const same = () => this.window === win && this.sameGame();
    if (typeof game.target !== 'object') {
      const dir = game.dir, list = typeof game.target === 'number' ? () => dir ? steamTargets(dir) : Promise.resolve([]) : () => this.targets?.(game) ?? Promise.resolve([]);
      const targets = await list();
      if (!same() || !targets.length) return { error: 'Nenhum processo confirmado na pasta deste jogo.' };
      return confirm(targets.map(t => t.file), () => this.closeGame(win, targets, same, (left, force) =>
        typeof game.target === 'number' ? closeSteam(dir!, left, same, force) : closeTargets(list, left, same, force)));
    }
    const family = game.pid ? fit(processFamily(game.pid)) : [];
    if (!family.length) return { error: 'O emulador original já saiu.' };
    return confirm(family.map(t => t.file), () => this.closeFamily(win, game, family));
  }

  /** A partida acaba quando o emulador sai, mas um programa que ele abriu pode continuar: a conferência vai até o fim da lista confirmada. */
  private async closeFamily(win: BrowserWindow, game: RunningGame, family: Target[]): Promise<PauseReply> {
    const same = () => { const now = this.current(); return this.window === win && (!now || typeof now.target === 'object' && now.start === game.start); };
    return this.closeGame(win, family, same, async (left, force) =>
      same() && (await Promise.all(left.filter(alive).map(t => closeRetro(t.pid, force)))).every(Boolean), async () => {
      // Abriu depois da pergunta: não foi confirmado, então não fecha sem perguntar.
      let late = openedBy(family);
      if (late.length) { await new Promise(resolve => setTimeout(resolve, 1000)); late = late.filter(alive); }
      if (!late.length) return;
      if (!same()) return this.other(win);
      late = fit(late);
      return this.ask('Fechar também o que ficou aberto?', 'O jogo tinha aberto e ainda não fechou: ' + names(late.map(t => t.file)) + '. O que não foi salvo será perdido.',
        'Fechar', () => this.closeFamily(win, game, late), 'Fechando… Se não sair em alguns segundos, o launcher força.');
    });
  }

  /** Outra partida começou no meio: parou de conferir, então não dá para dizer que fechou. O menu passa a ser o do jogo novo. */
  private other(win: BrowserWindow): PauseReply {
    if (this.window === win) this.follow();
    return { error: 'Outro jogo abriu. O anterior pode continuar aberto.' };
  }

  /** Descongela e confere, até 3 vezes. */
  private async released(win: BrowserWindow, targets?: Target[]) {
    for (let i = 0; i < 3; i++) {
      if (i) await new Promise(resolve => setTimeout(resolve, 80));
      if (this.window !== win) return false;
      this.freezer?.thaw();
      if (this.freezer?.released?.(targets) !== false) return true;
    }
    return false;
  }

  // Primeiro o pedido normal: é nele que o jogo e o emulador gravam o save. Só os processos confirmados são forçados.
  private async closeGame(win: BrowserWindow, targets: Target[], same: () => boolean,
    end: (left: Target[], force: boolean) => Promise<boolean>, rest?: () => Promise<PauseReply | undefined>, approved = false): Promise<PauseReply> {
    if (!same()) return unavailable;
    this.held = !!rest;
    const running = await this.released(win, targets);
    if (!same()) return unavailable;
    // Parado, ele não atende ao pedido normal nem grava o save: forçar assim só com outro sim.
    if (!running && !approved) return this.ask('Fechar mesmo assim?', 'O jogo está parado e não voltou a rodar. Se fechar agora, o que não foi salvo será perdido.',
      'Fechar mesmo assim', () => this.closeGame(win, targets, same, end, rest, true), 'Fechando…');
    const shown = hasWindow(targets);
    const gone = async (tries: number, saving: number) => {
      for (let i = 0; same() && targets.some(alive); i++) {
        const closed = shown && !hasWindow(targets);
        // No PC pode sobrar só um processo de apoio, sem janela: o jogo já fechou.
        if (closed && !rest && i >= 20) return true;
        if (i >= (closed ? saving : tries)) return false;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      return true;
    };
    // Um processo de apoio pode recusar o pedido; quem decide é o jogo ter saído ou não.
    if (running) await end(targets, false);
    // 5 s com a janela aberta. Emulador que já fechou a janela pode estar gravando o save: até 15 s.
    if (!running || !await gone(50, 150)) {
      await end(targets.filter(alive), true);
      if (!await gone(30, 30)) return { error: 'Não foi possível fechar o jogo.' };
    }
    if (rest && !same() && targets.some(alive)) return this.other(win);
    const more = await rest?.();
    if (more) return more;
    if (this.window === win) { this.held = false; this.leave(); }
    return {};
  }

  async command(action: unknown, token?: unknown): Promise<PauseReply> {
    const win = this.window;
    if (!win || this.busy) return unavailable;
    this.busy = true;
    try {
      const pending = this.pending;
      // Um sim repetido ou antigo não desfaz a pergunta que está na tela.
      if (action === 'confirm' && token !== pending?.token) return unavailable;
      this.pending = undefined;
      this.held = false;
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
        return { game: { title, cover, start, source, ...home && { home: { ...home, paused: this.current()?.home?.paused, pad: this.hasController() } } } };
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
      if (action === 'confirm' && pending) return await pending.execute();
      if (action === 'shutdown' || action === 'suspend') {
        const label = action === 'shutdown' ? 'Desligar' : 'Suspender';
        const go = async () => {
          const ok = action === 'shutdown' ? await this.powerOff() : suspend();
          if (!ok) return unavailable;
          if (this.window === win) this.dismiss();
          return {};
        };
        return this.ask(label + ' o PC?', 'Salve seu progresso antes de continuar.', label, async () => {
          const running = await this.released(win);
          if (this.window !== win) return unavailable;
          return running ? go() : this.ask(label + ' mesmo assim?', 'O jogo está parado e não voltou a rodar. O que não foi salvo nele pode ser perdido.', label + ' mesmo assim', go);
        });
      }
      return unavailable;
    } catch { return unavailable; }
    finally { if (this.window === win) this.busy = false; }
  }
}
