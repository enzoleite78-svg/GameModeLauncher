// v1.3: durante a abertura de um jogo o launcher fica por cima de tudo (os diálogos da Steam passam atrás).
// Quando a janela do jogo aparece, ela vem para a frente. Só lê janelas e pede foco ao Windows.
export interface FrontWindow { hwnd: number | bigint; pid: number; width?: number; height?: number }
export interface FrontIO {
  windows(pids: Set<number>): FrontWindow[];
  /** Processo dono da janela em primeiro plano. */
  foreground(): number;
  self: number;
  /** Processos da própria Steam: enquanto só ela disputa o foco, o launcher continua por cima. */
  steam(): Set<number>;
  top(on: boolean): void;
  focusSelf(): void;
  focus(hwnd: number | bigint): boolean;
  /** Põe o launcher atrás dessa janela. Ter o foco não basta: o Windows pode deixar o launcher desenhado por cima. */
  behind(hwnd: number | bigint): void;
  /** Último recurso: sai da frente para o Windows ativar o jogo. */
  yield(): void;
  now(): number;
}

const LIMIT = 120_000;   // desiste da janela do jogo
const COVER = 60_000;    // tempo máximo por cima de tudo
const SETTLE = 60_000;   // troca de janela (abertura → jogo) ainda acompanhada

export class GameFront {
  private timer?: NodeJS.Timeout;
  private pids?: () => Set<number>;
  private started = 0;
  private confirmedAt?: number;
  private shownAt?: number;
  private shown?: () => void;
  private covering = false;
  private elsewhere?: number;
  private attempts = new Map<string, number>();
  constructor(private io: FrontIO, private interval = 400) {}
  get watching() { return !!this.pids; }

  begin(pids: () => Set<number>, cover = true, shown?: () => void) {
    this.end();
    this.shown = shown;
    this.pids = pids;
    this.started = this.io.now();
    this.cover(cover);
    this.timer = setInterval(() => this.tick(), this.interval);
    this.timer.unref?.();
  }
  /** A Steam ou a loja confirmou que o jogo está rodando. */
  confirmed() { if (this.pids) this.confirmedAt ??= this.io.now(); }
  end() {
    clearInterval(this.timer);
    this.timer = undefined;
    this.pids = undefined;
    this.shown = undefined;
    this.confirmedAt = this.shownAt = this.elsewhere = undefined;
    this.attempts.clear();
    this.cover(false);
  }
  /** O usuário pediu para ver a Steam, ou abriu o menu do launcher. */
  uncover() { this.cover(false); }

  private cover(on: boolean) {
    if (on === this.covering) return;
    this.covering = on;
    this.io.top(on);
  }

  tick() {
    if (!this.pids) return;
    const now = this.io.now();
    if (now - this.started > LIMIT || this.shownAt !== undefined && now - this.shownAt > SETTLE) { this.end(); return; }
    const pids = this.pids();
    const front = this.io.foreground();
    const window = this.io.windows(pids)
      .filter(w => w.width === undefined || w.width >= 160 && w.height! >= 120)
      .sort((a, b) => (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0))[0];
    if (window) {
      this.shownAt ??= now;
      this.cover(false);
      const key = String(window.hwnd);
      if (pids.has(front)) {
        this.attempts.set(key, 9);
        this.io.behind(window.hwnd);
        const shown = this.shown;
        this.shown = undefined;
        shown?.();
        return;
      }
      // Cada janela só é trazida enquanto o launcher ou a Steam ocupam a frente: um Alt+Tab do usuário vale.
      const tries = this.attempts.get(key) ?? 0;
      if (tries >= 3 || front !== this.io.self && front !== 0 && !this.io.steam().has(front)) return;
      this.attempts.set(key, tries + 1);
      if (tries < 2) this.io.focus(window.hwnd); else this.io.yield();
      return;
    }
    if (this.shownAt !== undefined) return;
    if (this.confirmedAt !== undefined && now - this.confirmedAt > (pids.size ? 30_000 : 10_000)) {
      // O jogo abriu por outro programa (EA App, Ubisoft Connect): não esconder a janela dele.
      const own = front === this.io.self;
      this.end();
      if (own) this.io.yield();
      return;
    }
    if (!this.covering) return;
    if (now - this.started > COVER) { this.cover(false); return; }
    if (front === this.io.self) { this.elsewhere = undefined; return; }
    if (this.io.steam().has(front)) { this.elsewhere = undefined; this.io.focusSelf(); return; }
    // O usuário foi para outro programa: não prender a tela.
    this.elsewhere ??= now;
    if (now - this.elsewhere > 2500) this.cover(false);
  }
}
