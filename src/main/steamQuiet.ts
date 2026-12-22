import path from 'node:path';

// Steam silenciosa (v1.1): a Steam abre em segundo plano e, durante a abertura de um jogo,
// as janelas dela que só atrapalham (biblioteca, amigos, ofertas) são minimizadas sem
// roubar o foco. Nada é fechado. Diálogos que pedem uma decisão (atualização, conflito
// do Steam Cloud, login, EULA) nunca são escondidos: o launcher avisa e oferece mostrar.

export interface SteamWindow { hwnd: number | bigint; title: string; owned: boolean }
export interface QuietIO {
  /** PIDs de steam.exe e steamwebhelper.exe da instalação encontrada. */
  steamPids(): Set<number>;
  windows(pids: Set<number>): SteamWindow[];
  minimize(hwnd: number | bigint): void;
  /** Uma janela da Steam pede atenção (título já sem caracteres de controle). */
  attention(title: string): void;
  now(): number;
}

// Títulos das janelas que podem ser minimizadas com segurança. Em pt-BR e inglês.
const passive = /^(?:steam|friends list|lista de amigos|amigos|special offers|ofertas especiais|steam - what's new|steam - novidades)$/i;
export function passiveWindow(w: Pick<SteamWindow, 'title' | 'owned'>) {
  return !w.owned && passive.test(w.title.trim());
}

/** Arquivos da própria Steam, sempre dentro da pasta encontrada no registro. */
export function steamProcess(steamDir: string, file: string) {
  const rel = path.win32.relative(steamDir, file);
  if (!rel || rel.startsWith('..') || path.win32.isAbsolute(rel)) return false;
  return /^(?:steam|steamwebhelper)\.exe$/i.test(path.win32.basename(file));
}

// "Iniciando…", "Executando passos de instalação…": terminam sozinhas, só demoram na primeira vez.
const working = /iniciando|preparando|instalando|launching|preparing|installing|steam dialog|di[aá]logo da steam/i;
export class SteamQuiet {
  private timer?: NodeJS.Timeout;
  private until = 0;
  private seen = new Map<string, number>();
  private warned = new Set<string>();
  /** Diálogo mais recente que pediu atenção (só no processo principal). */
  attentionWindow?: number | bigint;

  constructor(private readonly io: QuietIO, private readonly interval = 500, private readonly patience = 6000) {}

  /** Vigia a Steam por `ms` a partir de agora. Chamadas seguidas só estendem o prazo. */
  watch(ms: number) {
    this.until = Math.max(this.until, this.io.now() + ms);
    if (this.timer) return;
    this.seen.clear();
    this.warned.clear();
    this.timer = setInterval(() => this.tick(), this.interval);
    this.timer.unref?.();
    this.tick();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = undefined;
    this.until = 0;
  }

  tick() {
    const now = this.io.now();
    if (now > this.until) { this.stop(); return; }
    const pids = this.io.steamPids();
    if (!pids.size) return;
    const live = new Set<string>();
    for (const w of this.io.windows(pids)) {
      const key = String(w.hwnd);
      live.add(key);
      if (passiveWindow(w)) { this.io.minimize(w.hwnd); continue; }
      if (!w.title.trim()) continue;
      // Janelas curtas ("Preparando para iniciar…") somem sozinhas. Só avisa se ficarem.
      const since = this.seen.get(key) ?? now;
      this.seen.set(key, since);
      if (now - since >= (working.test(w.title) ? this.patience * 7 : this.patience) && !this.warned.has(key)) {
        this.warned.add(key);
        this.attentionWindow = w.hwnd;
        this.io.attention(w.title.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 120));
      }
    }
    for (const key of this.seen.keys()) if (!live.has(key)) this.seen.delete(key);
  }
}
