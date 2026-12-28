// A pergunta "Reiniciar no Modo Console?", aberta pelo ícone da área de trabalho. É uma janela pequena própria: aparece
// rápido com o launcher fechado, sem carregar a biblioteca, e na frente dele quando já está aberto.
import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import type { ConsoleAskCommand, ConsoleAskState } from '../shared/consoleMode';
import type { ConsoleMode } from './consoleMode';

export interface AskOptions {
  mode(): Pick<ConsoleMode, 'brief' | 'change' | 'undo'>;
  /** Nome do jogo aberto. */
  game(): Promise<string | null>;
  /** Por que não dá para reiniciar agora. */
  blocked(): string | null;
  look(): ConsoleAskState['look'];
  url: string;
  parent(): BrowserWindow | null;
}
const COLUMNS = 46, LINES = 31;

export class ConsoleAsk {
  window?: BrowserWindow;
  private leaving = false;
  /** A janela já apareceu uma vez. */
  private shown = false;
  private busy = false;
  constructor(private o: AskOptions) {}

  /** Só mostra a pergunta. Chamar de novo traz a mesma para a frente. */
  open() {
    // Ainda abrindo, ela aparece sozinha. Depois, volta para a frente mesmo que tenha ficado escondida.
    if (this.window) { if (this.shown) { this.window.show(); this.window.focus(); } return; }
    this.leaving = this.shown = false;
    const parent = this.o.parent(), area = (parent ? screen.getDisplayMatching(parent.getBounds()) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())).workArea;
    // Legível na TV: a letra segue a largura da tela, como no launcher, e o tamanho do texto escolhido.
    const unit = Math.min(Math.max(area.width * .0084, 14), 28) * this.o.look().textScale / 100;
    const width = Math.round(Math.min(COLUMNS * unit, area.width * .94)), height = Math.round(Math.min(LINES * unit, area.height * .94));
    const win = this.window = new BrowserWindow({
      width, height, x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2), useContentSize: false,
      show: false, frame: false, resizable: false, maximizable: false, fullscreenable: false, backgroundColor: '#11131f', title: 'Modo Console',
      ...parent && { parent, modal: true },
      webPreferences: { preload: path.join(__dirname, '../preload/index.cjs'), sandbox: true, contextIsolation: true },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', e => e.preventDefault());
    win.webContents.on('render-process-gone', () => win.destroy());
    // Se a tela não avisar que está pronta, aparece assim mesmo: uma janela escondida ficaria aberta sem ninguém ver.
    const late = setTimeout(() => this.show(), 5000);
    win.on('closed', () => { clearTimeout(late); if (this.window === win) this.window = undefined; });
    void win.loadURL(this.o.url).catch(() => { if (!win.isDestroyed()) win.destroy(); });
  }
  private show() { const win = this.window; if (win && !win.isDestroyed() && !this.shown) { this.shown = true; win.show(); win.focus(); } }
  close() { this.window?.close(); }

  private async state(): Promise<ConsoleAskState> {
    return { ...this.o.mode().brief(), game: await this.o.game().catch(() => null), look: this.o.look(), leaving: this.leaving };
  }
  /** Só a janela da pergunta chega aqui (index.ts confere a origem). */
  async command(command: ConsoleAskCommand): Promise<ConsoleAskState> {
    const kind = command?.kind;
    if (kind === 'state') return this.state();
    if (kind === 'shown') { this.show(); return this.state(); }
    if (kind !== 'restart' && kind !== 'cancel' && kind !== 'close') throw new Error('Opção inválida.');
    if (this.busy) throw new Error('O Modo Console ainda está trabalhando.');
    this.busy = true;
    try {
      if (kind === 'restart' && !this.leaving) {
        const now = await this.state();
        // Um jogo aberto depois da pergunta: mostra o aviso e espera a pessoa confirmar de novo.
        if (now.game && command.game !== now.game) return now;
        const wait = this.o.blocked();
        if (wait) throw new Error(wait);
        await this.o.mode().change({ kind: 'restart' });
        this.leaving = true;
      } else if (kind === 'cancel' && this.leaving) {
        this.o.mode().undo();
        this.leaving = false;
      }
    } finally { this.busy = false; }
    // Já reiniciando, só o botão Cancelar desiste: fechar deixaria o modo preparado sem a pessoa saber.
    if (kind === 'restart' || this.leaving) return this.state();
    const last = await this.state();
    setImmediate(() => this.close());
    return last;
  }
}
