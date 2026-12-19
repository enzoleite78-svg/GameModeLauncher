// Lançamento de jogos retrô (v0.5, PLAN.md etapa 4).
//
// Entrada: só o id do jogo (e, em "Abrir com…", o id de um emulador). Tudo o mais sai do catálogo validado.
// Execução: `spawn(exe, args, { shell: false })` — argumentos em array, o caminho do jogo vai inteiro
// num argumento só, sem passar por cmd.exe. Ports/recomps executam o próprio .exe (cwd = pasta dele).
//
// Ciclo: launching → running (processo criado) → stopped (processo saiu e nenhum outro com o mesmo exe
// continua vivo; alguns emuladores se relançam). Ao parar: grava a sessão em retro.play e devolve o foco.
// Saída em menos de 3 s com código ≠ 0 vira erro "O emulador fechou logo ao abrir".
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import type { CatalogStore } from './catalog';
import { statSafe } from './retro';
import { RETROARCH_CORES, buildArgs, gameKey, validArgs, type Emulator, type RetroGame } from '../shared/retro';
import type { RetroRun } from '../shared/types';

export interface LaunchHooks {
  /** Estado para a interface (evento retro:run). */
  state(s: RetroRun): void;
  /** Jogo confirmado rodando: armar F11. Parado: desarmar e devolver o foco ao launcher. */
  running(game: RetroGame): void;
  stopped(): void;
  /** Ainda há processo com este nome de exe? Injetável para os testes; padrão usa `tasklist`. */
  alive?(exeName: string): Promise<boolean>;
  /** Intervalo da checagem de relançamento (padrão 2,5 s). */
  pollMs?: number;
}

/** `tasklist` sem shell: lista processos pelo nome do executável. */
export function tasklistAlive(exeName: string): Promise<boolean> {
  return new Promise(resolve => {
    const p = spawn('tasklist', ['/FI', `IMAGENAME eq ${exeName}`, '/FO', 'CSV', '/NH'], { shell: false, windowsHide: true });
    let out = '';
    p.stdout.on('data', d => { out += d; });
    p.on('error', () => resolve(false));
    p.on('close', () => resolve(out.toLowerCase().includes(`"${exeName.toLowerCase()}"`)));
  });
}

export class RetroLauncher {
  private current: { game: RetroGame; child: ChildProcess; start: number; exe: string } | null = null;

  constructor(private catalog: CatalogStore, private hooks: LaunchHooks) {}

  get runningId() { return this.current?.game.id ?? null; }

  /** Escolhe o emulador: o pedido ("Abrir com…") → o do jogo → padrão do console → alternativo. */
  resolveEmulator(game: RetroGame, requested?: string | null): Emulator | null {
    const r = this.catalog.retro;
    const cfg = this.catalog.retroSystem(game.system);
    const serves = (id: string | null | undefined) => r.emulators.find(e => e.id === id && e.systems.includes(game.system)) ?? null;
    if (requested) return serves(requested);
    return serves(game.emulator) ?? serves(cfg.emulator) ?? serves(cfg.alt);
  }

  /**
   * Monta o comando sem executar (usado por launch e pelos testes).
   * Lança erro com mensagem pronta para a interface quando falta algo.
   */
  async command(id: unknown, emulatorId?: unknown) {
    if (!gameKey(id)) throw new Error('Jogo inválido.');
    const game = this.catalog.retro.games.find(g => g.id === id);
    if (!game) throw new Error('Jogo não encontrado na biblioteca.');
    if (!(await statSafe(game.path))?.isFile()) throw new Error('O arquivo do jogo não foi encontrado (disco desconectado ou arquivo movido).');
    if (game.kind !== 'rom') {
      return { game, exe: game.path, args: [...(game.args ?? [])], cwd: path.dirname(game.path) };
    }
    if (emulatorId !== undefined && emulatorId !== null && typeof emulatorId !== 'string') throw new Error('Emulador inválido.');
    const emu = this.resolveEmulator(game, emulatorId as string | null | undefined);
    const sys = game.system;
    if (!emu) throw new Error(emulatorId ? 'Esse emulador não atende este console.' : 'Configure um emulador para este console.');
    if (!(await statSafe(emu.exe))?.isFile()) throw new Error(`Não encontrei o ${emu.name} em ${emu.exe}.`);
    // Os argumentos próprios do jogo valem para o emulador que ele usa normalmente (jogo → padrão → alternativo).
    // "Abrir com" outro emulador usa os argumentos daquele emulador: um "-b -e {rom}" do Dolphin não serve para outro.
    const usual = this.resolveEmulator(game);
    const own = this.catalog.retro.profiles?.[game.id]?.args;
    const args = own && emu.id === usual?.id ? own : emu.args;
    if (!validArgs(args, emu.preset)) throw new Error('Os argumentos do jogo não são compatíveis com este emulador.');
    let core: string | null = null;
    if (args.some(a => a.includes('{core}'))) {
      const name = RETROARCH_CORES[sys];
      if (!name) throw new Error('O RetroArch não tem core definido para este console.');
      core = path.join(path.dirname(emu.exe), 'cores', `${name}_libretro.dll`);
      if (!(await statSafe(core))?.isFile()) throw new Error(`Core ${name} não encontrado na pasta cores do RetroArch.`);
    }
    return { game, exe: emu.exe, args: buildArgs(args, game.path, core), cwd: emu.workdir ?? path.dirname(emu.exe) };
  }

  async launch(id: unknown, emulatorId?: unknown) {
    if (this.current) throw new Error('Já existe um jogo retrô aberto.');
    const { game, exe, args, cwd } = await this.command(id, emulatorId);
    this.hooks.state({ gameId: game.id, phase: 'launching' });
    const start = Date.now();
    const child = spawn(exe, args, { cwd, shell: false, windowsHide: false, detached: false, stdio: 'ignore' });
    const current = { game, child, start, exe };
    this.current = current;
    child.once('spawn', () => {
      if (this.current !== current) return;
      this.hooks.state({ gameId: game.id, phase: 'running' });
      this.hooks.running(game);
    });
    child.once('error', err => void this.finish(current, null, `Não foi possível abrir: ${(err as NodeJS.ErrnoException).code ?? err.message}`));
    child.once('exit', code => {
      const quick = Date.now() - start < 3000 && code !== 0;
      void this.finish(current, code, quick ? `O emulador fechou logo ao abrir (código ${code}).` : undefined);
    });
  }

  private async finish(current: NonNullable<RetroLauncher['current']>, code: number | null, error?: string) {
    if (this.current !== current) return;
    // Emuladores que se relançam: espera não haver mais processo com o mesmo nome de exe.
    if (!error) {
      const alive = this.hooks.alive ?? tasklistAlive;
      const name = path.basename(current.exe);
      while (this.current === current && await alive(name)) await new Promise(r => setTimeout(r, this.hooks.pollMs ?? 2500));
    }
    if (this.current !== current) return;
    this.current = null;
    const end = Date.now();
    let historyFailed = false;
    if (!error && end > current.start) {
      await this.catalog.recordRetroSession(current.game.id, { start: current.start, end, durationMs: end - current.start })
        .catch(() => { historyFailed = true; });
    }
    this.hooks.state({ gameId: current.game.id, phase: 'stopped', error, historyFailed, code });
    this.hooks.stopped();
  }
}
