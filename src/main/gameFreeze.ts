import fs from 'node:fs';
import path from 'node:path';

// v1.3: o jogo fica congelado enquanto o menu do botão Home está aberto. Os jogos leem o controle mesmo
// em segundo plano; congelar é o único jeito de o direcional não mexer nos dois, sem injeção nem driver.
export interface FreezeTarget { pid: number; created: string; file: string }
export interface FreezeIO {
  suspend(pid: number): boolean;
  resume(pid: number): boolean;
  /** Instante de criação atual do PID: distingue um processo novo que reaproveitou o número. */
  created(pid: number): string | undefined;
  /** Arquivo com os PIDs congelados, para descongelar na próxima abertura se o launcher cair. */
  journal: string;
  /** Algo congelou ou voltou a rodar. */
  changed?(): void;
}
const same = (a: FreezeTarget, b: FreezeTarget) => a.pid === b.pid && a.created === b.created;

// Jogos com antitrapaça ou servidor persistente não são congelados.
const guarded = /easyanticheat|easy anti-cheat|battleye|anticheat|anti-cheat|vanguard|gameguard|^be(?:service|launcher)|start_protected_game/i;
const online = new Set([730, 570, 440, 578080, 252490, 1172470, 359550, 1085660, 230410]);
export function freezable(target: number | string, names: readonly string[]) {
  if (typeof target === 'number' && online.has(target)) return false;
  return !names.some(name => guarded.test(name));
}

export class GameFreeze {
  private frozen: FreezeTarget[] = [];
  /** O Windows recusou retomar: continuam no registro, com nova tentativa a cada 5 s. */
  private pending: FreezeTarget[] = [];
  /** Acesso negado: quase sempre o número já é de um programa protegido. Não conta como jogo preso, mas ninguém o dá como solto. */
  private denied = new WeakSet<FreezeTarget>();
  private retry?: NodeJS.Timeout;
  constructor(private io: FreezeIO) {}
  get active() { return this.frozen.length > 0; }
  /** Nenhum destes está parado. Sem lista, vale para tudo o que o launcher congelou. */
  released(targets?: readonly Pick<FreezeTarget, 'pid' | 'created'>[]) {
    return ![...this.frozen, ...this.pending].some(f => !targets ? !this.denied.has(f) : targets.some(t => same(f, t as FreezeTarget)));
  }

  freeze(targets: readonly FreezeTarget[]) {
    if (this.active || !targets.length) return this.active;
    const list = targets.filter(t => this.io.created(t.pid) === t.created);
    if (!list.length || list.some(t => this.pending.some(p => same(p, t)))) return false;
    // O registro vem antes: uma queda no meio ainda permite descongelar depois.
    try {
      fs.mkdirSync(path.dirname(this.io.journal), { recursive: true });
      this.save(list);
    } catch { return false; }
    this.frozen = list.filter(t => this.io.suspend(t.pid));
    this.write();
    return this.active;
  }

  thaw() {
    this.pending.push(...this.frozen);
    this.frozen = [];
    this.resumePending();
  }

  // A nova tentativa nunca solta a pausa da partida atual.
  private resumePending() {
    clearTimeout(this.retry);
    if (!this.pending.length) return;
    const left = this.pending.filter(t => this.stuck(t));
    if (left.length < this.pending.length) { this.pending = left; this.write(); }
    if (left.length) this.retry = setTimeout(() => this.resumePending(), 5000).unref();
  }

  private stuck(t: FreezeTarget) {
    const created = this.io.created(t.pid);
    if (created !== undefined) this.denied.delete(t);
    if (created !== undefined) return created === t.created && !this.io.resume(t.pid);
    // Sem identidade: o sinal zero só consulta se o processo existe.
    try { process.kill(t.pid, 0); this.denied.delete(t); return true; }
    catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ESRCH') return false;
      this.denied.add(t);
      return true;
    }
  }

  private save(current: readonly FreezeTarget[]) {
    const all = [...this.pending, ...current], temp = this.io.journal + '.tmp';
    if (!all.length) return fs.rmSync(this.io.journal, { force: true });
    fs.writeFileSync(temp, JSON.stringify(all.map(({ pid, created }) => ({ pid, created }))));
    fs.renameSync(temp, this.io.journal);
  }
  private write() {
    try { this.save(this.frozen); } catch { /* A próxima abertura confere o instante de criação antes de agir. */ }
    this.io.changed?.();
  }

  /** Descongela o que uma execução anterior deixou parado. */
  recover() {
    try {
      const list: unknown = JSON.parse(fs.readFileSync(this.io.journal, 'utf8'));
      if (Array.isArray(list)) for (const t of list)
        if (Number.isSafeInteger(t?.pid) && t.pid > 0 && typeof t.created === 'string') this.pending.push({ pid: t.pid, created: t.created, file: '' });
    } catch { /* Sem registro pendente. */ }
    // O que ainda não voltar continua no registro.
    if (this.pending.length) this.thaw(); else this.write();
  }
}
