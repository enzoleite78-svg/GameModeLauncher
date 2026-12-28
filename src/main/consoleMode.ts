// Modo Console: reiniciar ou sair da conta e entrar direto no launcher, sem barra de tarefas nem programas de início.
// Muda só o valor Shell deste usuário, que vale uma vez: o guardião (consoleGuard.ts) o desfaz antes de abrir o launcher.
// Não é o antigo Modo Jogo (playMode.ts), que ficou no GameModeOn.
import fs from 'node:fs';
import path from 'node:path';
import type { ConsoleModeChange, ConsoleModeState, ConsoleSample } from '../shared/consoleMode';
import { GUARD, guardScript, isOurs, marks, safeShell, shellValue, type GuardTools } from './consoleGuard';
import { dropFile, readJson, writeJson } from './jsonFile';
import type { StartupApp } from './startupApps';

export interface ConsoleIO {
  /** O valor deste usuário, o do PC e se uma regra da empresa ou da família manda no lugar deles. Erro = não dá para saber. */
  shell(): { user: string | null; machine: string | null; ruled: boolean };
  setShell(value: string | null): boolean;
  /** A barra de tarefas existe? */
  taskbar(): boolean;
  explorer(): Promise<boolean>;
  /** Roda o ensaio do guardião, que não muda nada. */
  rehearse(guard: string): Promise<boolean>;
  power(kind: 'restart' | 'signout'): Promise<boolean>;
  /** O launcher foi aberto pelo guardião e ele continua aberto? */
  guarded(): boolean;
  apps(): Promise<StartupApp[]>;
  isOpen(file: string): boolean;
  open(app: StartupApp): Promise<boolean>;
  sample(): Omit<ConsoleSample, 'at'>;
  /** Quando a pessoa entrou no Windows. Nulo = não dá para saber. */
  entered(): number | null;
  wait(ms: number): Promise<void>;
}
export interface ConsoleOptions {
  /** Pasta `preparo` do PC. */
  dir: string; launcher: string; tools: GuardTools; io: ConsoleIO;
  safe: boolean; packaged: boolean;
  /** Aberto pelo guardião nesta entrada (SESSION_ARG). */
  session: boolean;
  quit(): void;
  icon?: { state(): ConsoleModeState['icon']; set(on: boolean): void };
  now?: () => number;
}
interface Saved { always: boolean; keep: string[]; before: string | null; armedAt: number; console: ConsoleSample | null; desktop: ConsoleSample | null }

const EXPLORER = /^(?:(?:%systemroot%|%windir%|[a-z]:\\windows)\\)?explorer\.exe$/i;
const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const sampleOf = (v: unknown): ConsoleSample | null => {
  const s = v as ConsoleSample | null;
  return s && number(s.at) && number(s.memoryMb) && number(s.totalMb) && number(s.processes) ? { at: s.at, memoryMb: s.memoryMb, totalMb: s.totalMb, processes: s.processes } : null;
};

/** Ao voltar à área de trabalho, o Windows abre os programas de início, e o launcher pode ser um deles: essa abertura não vale. */
export function startupEcho(dir: string, args: readonly string[], sessionArg: string, entered: number | null, now = Date.now()) {
  if (!args.includes('--console') || args.includes(sessionArg)) return false;
  try {
    const at = fs.statSync(path.join(dir, 'console', marks.desktop)).mtimeMs;
    return at > (entered ?? 0) && now - at < 180_000;
  } catch { return false; }
}

const PAUSED = 'O Modo Console ao ligar o PC está em pausa, porque a última entrada não terminou bem. A próxima entrada no Windows será a normal. Para retomar, escolha “Modo Console” de novo ou use “Reiniciar no Modo Console” e saia dele normalmente.';
const PAUSED_HERE = 'O Modo Console ao ligar o PC está em pausa, porque a entrada anterior não terminou bem. Ele volta a valer se esta sessão terminar bem: volte à área de trabalho, feche o launcher ou desligue o PC por ele.';

export class ConsoleMode {
  private data: Saved;
  private busy = false;
  /** Por assunto: `modo` ou o token do programa. */
  private notes = new Map<string, string>();
  private staying = false;
  /** O que um pedido de desligar ainda sem fim mudou: as entradas que apagou e se foi ele que armou o "sempre". */
  private pending: { entries: Buffer | null; rearmed: boolean } | null = null;
  /** Um tempo depois de o desligamento ser aceito, ou de o Windows avisar que vai fechar. */
  private giveBack?: NodeJS.Timeout;
  /** O Windows avisou que está fechando a sessão. */
  private closing = false;
  /** Desta sessão: a interface ainda não apareceu (ou não respondeu), está em conferência, ou está de pé. */
  private seen: 'no' | 'checking' | 'yes' = 'no';
  private fell = false;
  private pulse?: number;
  private beats = 0;
  constructor(private o: ConsoleOptions) {
    const s = readJson<Partial<Saved>>(this.file) ?? {};
    this.data = { always: s.always === true, keep: Array.isArray(s.keep) ? s.keep.filter(x => typeof x === 'string' && /^[a-f0-9]{16}$/.test(x)).slice(0, 60) : [],
      before: typeof s.before === 'string' && EXPLORER.test(s.before) ? s.before : null, armedAt: number(s.armedAt) ? s.armedAt : 0, console: sampleOf(s.console), desktop: sampleOf(s.desktop) };
  }
  private get file() { return path.join(this.o.dir, 'modo-console.json'); }
  private get guard() { return path.join(this.o.dir, GUARD); }
  private mark(name: string) { return path.join(this.o.dir, 'console', name); }
  private get value() { return shellValue(this.o.tools, this.guard); }
  private save(patch: Partial<Saved>) { const next = { ...this.data, ...patch }; writeJson(this.file, next); this.data = next; }
  private put(name: string) { fs.mkdirSync(this.mark('.'), { recursive: true }); fs.writeFileSync(this.mark(name), ''); }

  /** Entrou pelo Modo Console e a área de trabalho ainda não voltou. */
  get desktopless() { return this.o.session && !this.o.io.taskbar(); }
  private get armed() { try { return isOurs(this.o.io.shell().user); } catch { return false; } }

  private blocked(): string | null {
    if (this.o.safe) return 'Indisponível no modo seguro.';
    if (!this.o.packaged) return 'Só funciona no launcher instalado pelo GameModeHub.';
    if (!safeShell(this.value)) return 'O caminho da pasta deste usuário do Windows é longo demais ou tem vírgula, % ou ^. O Modo Console não funcionaria com segurança.';
    try {
      const now = this.o.io.shell();
      if (now.ruled) return 'Uma regra deste PC já define o que abre ao entrar no Windows. Nada foi mudado.';
      if (!now.machine || !EXPLORER.test(now.machine) || now.user !== null && !isOurs(now.user) && !EXPLORER.test(now.user))
        return 'Outro programa já toma o lugar da área de trabalho neste PC. Nada foi mudado.';
    } catch { return 'Não consegui ler o ajuste do Windows. Nada foi mudado.'; }
    return null;
  }

  /** O bastante para a pergunta do ícone, sem olhar os programas de início. */
  brief() { const reason = this.blocked(); return { supported: !reason, reason }; }
  private icon(reason: string | null): ConsoleModeState['icon'] {
    const now = this.o.icon?.state() ?? { on: false, reason: null };
    return { on: now.on, reason: now.on ? null : reason ?? now.reason };
  }
  async state(): Promise<ConsoleModeState> {
    const reason = this.blocked(), armed = this.armed, paused = this.data.always && this.bad > 0, apps = reason ? [] : await this.o.io.apps().catch(() => []);
    return { supported: !reason, reason, armed, always: this.data.always, paused, desktopless: this.desktopless, icon: this.icon(reason),
      // Armado, a próxima entrada é no Modo Console, e o aviso da pausa diria o contrário.
      notes: [...paused && !armed ? [this.desktopless ? PAUSED_HERE : PAUSED] : [], ...this.notes.values()],
      samples: { console: this.data.console, desktop: this.data.desktop },
      apps: apps.map(a => ({ id: a.id, name: a.name, chosen: this.data.keep.includes(a.id), suggested: /^GameModeSync\b/i.test(a.name) })) };
  }

  async change(change: ConsoleModeChange): Promise<ConsoleModeState> {
    if (this.busy) throw new Error('O Modo Console ainda está trabalhando.');
    this.busy = true;
    try {
      const kind = change?.kind;
      if (kind === 'restart' || kind === 'signout') {
        const was = this.armed;
        await this.arm();
        if (!await this.power(() => this.o.io.power(kind))) {
          if (!was) this.disarm();
          throw new Error(kind === 'restart' ? 'O Windows não aceitou reiniciar.' : 'O Windows não aceitou sair da conta.');
        }
        if (this.pending) this.pending.rearmed = false; // Agora quem armou foi a pessoa.
        this.notes.delete('modo');
      } else if (kind === 'icon' && typeof change.on === 'boolean') {
        const reason = change.on ? this.blocked() : null;
        if (reason) throw new Error(reason);
        this.o.icon?.set(change.on);
      } else if (kind === 'cancel') { this.stay(); this.stop(); }
      else if (kind === 'always' && change.on === false) this.stop();
      else if (kind === 'always' && change.on === true) {
        const was = this.armed;
        await this.arm();
        try { this.save({ always: true }); } catch { if (!was) this.disarm(); throw new Error('Não consegui salvar a escolha. O disco pode estar cheio. A próxima entrada continua como estava.'); }
        this.ended();
        this.notes.delete('modo');
      } else if (kind === 'desktop') { this.seen = 'yes'; await this.desktop(); } // Quem pediu usou a interface.
      else if (kind === 'keep' && typeof change.on === 'boolean') {
        const found = (await this.o.io.apps()).find(a => a.id === change.id);
        if (!found) throw new Error('Este programa não está mais na lista.');
        this.save({ keep: [...this.data.keep.filter(x => x !== found.id), ...change.on ? [found.id] : []].slice(-60) });
        this.notes.delete(found.id);
      } else throw new Error('Opção inválida.');
    } finally { this.busy = false; }
    return this.state();
  }
  /** Primeiro o Windows, depois o disco: nem um disco cheio impede de cancelar. Vale também no modo seguro. */
  private stop() {
    this.pending = null;
    const failed: string[] = [];
    try { this.disarm(); } catch (error) { failed.push((error as Error).message); }
    try { this.save({ always: false }); }
    catch {
      // Nesta abertura já não rearma. Na próxima, o arquivo antigo ainda diria "sempre".
      this.data = { ...this.data, always: false };
      failed.push('Não consegui salvar a escolha. O disco pode estar cheio: libere espaço e escolha “Área de trabalho normal” de novo, ou o Modo Console pode voltar.');
    }
    if (failed.length) throw new Error(failed.join(' '));
    this.notes.delete('modo');
  }

  /** Anota, grava o guardião, ensaia e só então muda o Windows. Confere lendo de volta. */
  private async arm() {
    const reason = this.blocked();
    if (reason) throw new Error(reason);
    const user = this.o.io.shell().user;
    fs.mkdirSync(this.mark('.'), { recursive: true });
    this.save({ before: isOurs(user) ? this.data.before : user, armedAt: this.now() });
    this.writeGuard();
    if (!await this.o.io.rehearse(this.guard).catch(() => false)) throw new Error('O Windows não deixou o ensaio do Modo Console rodar. Nada foi mudado.');
    // O ensaio demora um pouco: outro programa pode ter mudado o valor nesse meio-tempo.
    const late = this.blocked();
    if (late) throw new Error(late);
    this.set();
  }
  private set() {
    if (this.o.io.setShell(this.value) && this.o.io.shell().user === this.value) return;
    this.disarm();
    throw new Error('O Windows não guardou o ajuste. A próxima entrada continua normal.');
  }
  private now() { return (this.o.now ?? Date.now)(); }
  private writeGuard() {
    const text = guardScript(this.o.tools, this.o.launcher);
    // Em uso pelo cmd nesta sessão: só troca se mudou, para não embaralhar a leitura linha a linha.
    try { if (fs.readFileSync(this.guard, 'utf8') === text) return; } catch { /* Ainda não existe. */ }
    const temp = this.guard + '.tmp', fd = fs.openSync(temp, 'w');
    try { fs.writeSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(temp, this.guard);
  }
  /** Devolve o valor de antes, só se o atual ainda for nosso. */
  private disarm() {
    let done = false;
    try { done = !isOurs(this.o.io.shell().user) || this.o.io.setShell(this.data.before) && !isOurs(this.o.io.shell().user); } catch { /* Abaixo. */ }
    if (!done) throw new Error('O Windows não deixou desfazer o Modo Console. Tente de novo.');
  }

  private async desktop() {
    // No modo seguro não há como conferir a barra: sair basta, porque o guardião abre a área de trabalho.
    if (this.o.safe) { this.o.quit(); return; }
    if (this.o.io.taskbar()) { this.barHere(); return; }
    // Com o nosso valor no lugar, o Explorer abriria só uma janela de pastas.
    this.disarm();
    for (let turn = 0; turn < 3; turn++) {
      await this.o.io.explorer().catch(() => false);
      for (let i = 0; i < 16; i++) {
        if (this.o.io.taskbar()) {
          // Só com a barra na tela o guardião fica sabendo que não precisa abrir nem limpar nada.
          this.barHere();
          this.settle();
          await this.o.io.wait(3000);
          await this.keepAlways();
          return;
        }
        await this.o.io.wait(500);
      }
    }
    throw new Error('A área de trabalho não abriu. Aperte Ctrl+Shift+Esc e encerre o GameModeLauncher: ela volta em seguida.');
  }
  /** A barra existe, mesmo aberta por fora: o guardião não precisa abrir nem limpar nada. */
  private barHere() {
    if (this.o.session && this.o.io.taskbar()) try { this.put(marks.desktop); } catch { /* Sem o recado, ele abre uma janela a mais. */ }
  }
  /** Em pausa, não rearma: uma abertura normal não prova que o Modo Console voltou a funcionar. */
  private async keepAlways() {
    if (this.o.session && this.seen !== 'yes' || !this.data.always || this.bad || this.armed || this.o.safe || !this.o.packaged) return;
    try { await this.arm(); } catch (error) { this.notes.set('modo', (error as Error).message); }
  }

  /** Entradas pelo Modo Console que não terminaram bem, sem contar a atual. */
  private get bad() {
    try { return Math.max(0, fs.readFileSync(this.mark(marks.entries), 'utf8').split('x').length - 1 - (this.o.session ? 1 : 0)); } catch { return 0; }
  }
  /** Curta demais para saber: esta entrada não conta como boa nem como ruim. As anteriores continuam anotadas. */
  private unsure() {
    const before = this.bad;
    this.seen = 'no'; // Uma vez só: a linha desta entrada já saiu.
    if (!before) this.ended();
    else try { fs.writeFileSync(this.mark(marks.entries), 'x\r\n'.repeat(before)); } catch { /* Conta como ruim: o lado seguro. */ }
  }
  /** O fim da sessão: boa só se a interface respondeu; ruim se ela não apareceu ou não respondeu. */
  private settle() { if (this.seen === 'yes') this.ended(); else if (this.seen === 'checking') this.unsure(); }
  /** A interface caiu de novo e o launcher vai fechar sozinho: entrada ruim, mesmo que já tivesse respondido e rearmado. */
  failed() {
    // Com o PC desligando, o Windows derruba a interface: não é defeito.
    if (!this.o.session || this.staying) return;
    this.fell = true;
    this.seen = 'no';
    try { if (!fs.existsSync(this.mark(marks.entries))) { fs.mkdirSync(this.mark('.'), { recursive: true }); fs.writeFileSync(this.mark(marks.entries), 'x\r\n'); } } catch { /* Sem a anotação, ao menos não rearma. */ }
    try { this.disarm(); } catch { /* O guardião também limpa. */ }
  }
  /** Só quando uma sessão do Modo Console termina bem ou a pessoa liga o "sempre" de novo. */
  private ended() { this.pending = null; try { dropFile(this.mark(marks.entries)); } catch { /* Conta como ruim: o lado seguro. */ } }

  /** Um número que muda. O arquivo fica aberto e do mesmo tamanho: nem um disco cheio parece um launcher travado. */
  beat() {
    try {
      if (this.pulse === undefined) { fs.mkdirSync(this.mark('.'), { recursive: true }); this.pulse = fs.openSync(this.mark(marks.alive), 'w'); }
      fs.writeSync(this.pulse, String(++this.beats % 1e6).padStart(6, '0') + '\r\n', 0);
    } catch { /* O guardião abre a área de trabalho por garantia. */ }
  }
  /** A interface apareceu. `alive` confere de novo, segundos depois, antes de rearmar. */
  async ready(alive: () => Promise<boolean>) {
    if (this.o.session && this.pulse === undefined) { this.beat(); setInterval(() => this.beat(), 10_000).unref(); }
    this.seen = 'checking';
    if (this.o.safe || !this.o.packaged) return;
    const entered = this.o.io.entered();
    // A pessoa entrou de novo no Windows depois de armar e a barra está aqui com o valor intacto: este Windows não usou o ajuste.
    if (!this.o.session && this.armed && entered !== null && this.data.armedAt < entered && this.o.io.taskbar())
      return this.giveUp('Este Windows não usou o Modo Console ao entrar. Ele foi desligado.');
    if (this.data.always && this.bad >= 2) return this.giveUp('O Modo Console não terminou bem em duas entradas seguidas. Ao ligar o PC, volta a abrir a área de trabalho normal.');
    await this.o.io.wait(5000);
    while (this.busy) await this.o.io.wait(500);
    this.seen = await alive().catch(() => false) && !this.fell ? 'yes' : 'no';
    if (this.seen === 'no') return;
    this.busy = true;
    try {
      // O guardião apaga o nosso valor; o que a pessoa tinha antes volta aqui.
      if (this.o.session && this.data.before !== null && this.o.io.shell().user === null) this.o.io.setShell(this.data.before);
      await this.keepAlways();
    } catch { /* Sem ler o Windows, nada muda. */ } finally { this.busy = false; }
    if (!this.desktopless) return;
    for (const app of (await this.o.io.apps().catch(() => [])).filter(a => this.data.keep.includes(a.id))) {
      if (!this.desktopless) return;
      if (this.o.io.isOpen(app.file)) continue;
      if (!await this.o.io.open(app).catch(() => false)) this.notes.set(app.id, `Não consegui abrir: ${app.name}.`);
      await this.o.io.wait(1500);
    }
  }
  private giveUp(text: string) {
    let more = '';
    try { this.stop(); } catch (error) { more = ' ' + (error as Error).message; }
    this.notes.set('modo', text + more);
  }
  measure() {
    if (this.o.safe || !this.o.packaged) return;
    const at = { at: this.now(), ...this.o.io.sample() };
    // Uma sessão que começou sem a área de trabalho e depois a abriu não representa nenhuma das duas.
    if (this.desktopless) this.save({ console: at }); else if (!this.o.session) this.save({ desktop: at });
  }

  /** Reinício do launcher. Verdadeiro: o guardião o abre de novo, e abrir por conta própria criaria dois. */
  again() {
    this.staying = true;
    this.barHere();
    if (!this.desktopless || !this.o.io.guarded()) return false;
    try { this.put(marks.again); return true; } catch { return false; }
  }
  /** Reiniciar, desligar ou sair da conta. O guardião é avisado antes, para não abrir a área de trabalho no caminho. */
  async power(ask: () => Promise<boolean>) {
    clearTimeout(this.giveBack);
    this.closing = false;
    const entries = this.mark(marks.entries), was = this.armed;
    // Um pedido anterior que algum programa segurou já apagou as entradas: vale o que ele guardou.
    const pending = { entries: this.o.session && fs.existsSync(entries) ? fs.readFileSync(entries) : this.pending?.entries ?? null, rearmed: this.pending?.rearmed ?? false };
    this.staying = true;
    if (this.o.session) {
      this.seen = 'yes'; // Quem pediu usou a interface.
      try { this.put(marks.leaving); } catch { /* O desligamento vale mais que o recado. */ }
      this.barHere();
      this.ended();
    }
    this.pending = pending;
    await this.keepAlways();
    if (!was && this.armed) pending.rearmed = true;
    if (!await ask().catch(() => false)) {
      const rearmed = this.pending?.rearmed;
      this.unleave();
      if (rearmed) try { this.disarm(); } catch (error) { this.notes.set('modo', (error as Error).message); }
      return false;
    }
    // Um programa pode segurar, e a pessoa desistir: depois de um minuto, fechar volta a ser fechar.
    // Se o Windows já avisou enquanto respondia, vale o prazo maior de sessionEnd().
    if (!this.closing) this.hold(60_000);
    return true;
  }
  /** O pedido não valeu: as entradas anotadas, e com elas a pausa, voltam. */
  private unleave() {
    this.stay();
    if (this.pending?.entries) try { fs.writeFileSync(this.mark(marks.entries), this.pending.entries); } catch { /* Segue. */ }
    this.pending = null;
  }
  /** Desiste só do reinício pedido pelo ícone: a escolha de como o PC liga, e a pausa dela, ficam como estavam. */
  undo() {
    if (this.busy) throw new Error('O Modo Console ainda está trabalhando.');
    this.unleave();
    if (!this.data.always || this.bad) this.disarm();
  }
  /** Um prazo só, para o recado não ficar para sempre. */
  private hold(ms: number) { clearTimeout(this.giveBack); this.giveBack = setTimeout(() => this.stay(), ms); this.giveBack.unref(); }
  /** O PC não vai mais desligar. */
  private stay() { clearTimeout(this.giveBack); this.staying = this.closing = false; try { dropFile(this.mark(marks.leaving)); } catch { /* O guardião espera no máximo um minuto. */ } }
  /**
   * O Windows avisou que está fechando a sessão. Só dá tempo para o que é imediato.
   * No Modo Console, só conta como boa e rearma se a interface respondeu. Se ela nunca apareceu, a entrada fica anotada
   * como ruim; se apareceu e a pessoa saiu antes da conferência, não conta, e a próxima entrada é a normal.
   */
  sessionEnd() {
    // O prazo de um pedido anterior não pode apagar o recado agora. Se o PC continuar ligado mesmo assim, fechar volta a ser fechar.
    this.hold(120_000);
    this.staying = this.closing = true;
    // Com um pedido em curso, as entradas já saíram e ele ainda pode ser desfeito.
    if (this.o.session) { try { this.put(marks.leaving); } catch { /* Segue. */ } if (!this.pending) this.settle(); }
    try { if (this.data.always && (!this.o.session || this.seen === 'yes') && !this.bad && !this.armed && !this.blocked() && fs.existsSync(this.guard)) { this.save({ armedAt: this.now() }); this.set(); } } catch { /* Fica para a próxima abertura. */ }
  }
  /** Antes de o launcher fechar. Se falhar, o guardião abre a área de trabalho. */
  async leave() {
    for (let i = 0; this.busy && i < 80; i++) await this.o.io.wait(500);
    if (this.staying || this.busy || !this.o.packaged) return;
    // No modo seguro, quem abre a área de trabalho é o guardião.
    if (this.o.safe) { if (this.o.session) this.settle(); return; }
    this.busy = true;
    try { if (this.desktopless) await this.desktop(); else { this.barHere(); if (this.o.session) this.settle(); await this.keepAlways(); } } finally { this.busy = false; }
  }
}
