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
}

// Jogos com antitrapaça ou servidor persistente não são congelados.
const guarded = /easyanticheat|easy anti-cheat|battleye|anticheat|anti-cheat|vanguard|gameguard|^be(?:service|launcher)|start_protected_game/i;
const online = new Set([730, 570, 440, 578080, 252490, 1172470, 359550, 1085660, 230410]);
export function freezable(target: number | string, names: readonly string[]) {
  if (typeof target === 'number' && online.has(target)) return false;
  return !names.some(name => guarded.test(name));
}

export class GameFreeze {
  private frozen: FreezeTarget[] = [];
  constructor(private io: FreezeIO) {}
  get active() { return this.frozen.length > 0; }

  freeze(targets: readonly FreezeTarget[]) {
    if (this.active || !targets.length) return this.active;
    const list = targets.filter(t => this.io.created(t.pid) === t.created);
    // O registro vem antes: uma queda no meio ainda permite descongelar depois.
    try {
      fs.mkdirSync(path.dirname(this.io.journal), { recursive: true });
      fs.writeFileSync(this.io.journal, JSON.stringify(list.map(({ pid, created }) => ({ pid, created }))));
    } catch { return false; }
    this.frozen = list.filter(t => this.io.suspend(t.pid));
    this.write();
    return this.active;
  }

  thaw() {
    const list = this.frozen;
    this.frozen = [];
    if (!list.length) return;
    for (const t of list) if (this.io.created(t.pid) === t.created) this.io.resume(t.pid);
    this.write();
  }

  private write() {
    try {
      if (this.frozen.length) fs.writeFileSync(this.io.journal, JSON.stringify(this.frozen.map(({ pid, created }) => ({ pid, created }))));
      else fs.rmSync(this.io.journal, { force: true });
    } catch { /* A próxima abertura confere o instante de criação antes de agir. */ }
  }

  /** Descongela o que uma execução anterior deixou parado. */
  recover() {
    try {
      const list: unknown = JSON.parse(fs.readFileSync(this.io.journal, 'utf8'));
      if (Array.isArray(list)) for (const t of list.slice(0, 64))
        if (Number.isSafeInteger(t?.pid) && typeof t.created === 'string' && this.io.created(t.pid) === t.created) this.io.resume(t.pid);
    } catch { /* Sem registro pendente. */ }
    try { fs.rmSync(this.io.journal, { force: true }); } catch { /* sem registro */ }
  }
}
