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
import { findResume, findRetroArchResume } from './retroResume';
import fs from 'node:fs/promises';
import { resolveShader } from './retroRuntime';
import { vitaArgs } from './vita3k';
import type { Machine } from './saveLayouts';
import { RETROARCH_CORES, buildArgs, gameKey, validArgs, type Emulator, type RetroGame } from '../shared/retro';
import type { RetroRun } from '../shared/types';

export interface LaunchHooks {
  /** Estado para a interface (evento retro:run). */
  state(s: RetroRun): void;
  /** Jogo confirmado rodando: armar F11. Parado: desarmar e devolver o foco ao launcher. */
  running(game: RetroGame): void;
  stopped(): void;
  /** O backup automático observa os saves antes e depois do emulador. */
  beforeGame?(game: RetroGame): Promise<void>;
  afterGame?(game: RetroGame): Promise<void>;
  saveError?(): void;
  /** Recusa abrir quando a pasta de saves do emulador não está disponível. */
  /** Devolve os argumentos que não valem nesta partida. */
  ready?(emu: Emulator): Promise<readonly string[] | void>;
  /** Argumentos a mais desta partida, lidos depois de `ready`. */
  extra?(emu: Emulator, args: readonly string[]): readonly string[];
  /** Pastas deste PC, para saber o que já está instalado no Vita3K. */
  machine?: Pick<Machine, 'roaming'>;
  /** Pasta de save states que o emulador usa hoje. */
  statesDir?(emu: Emulator): Promise<string | null>;
  /** Ainda há processo com este nome de exe? Injetável para os testes; padrão usa `tasklist`. */
  alive?(exeName: string): Promise<boolean>;
  /** Intervalo da checagem de relançamento (padrão 2,5 s). */
  pollMs?: number;
}

/** `tasklist` sem shell: lista processos pelo nome do executável. */
export function tasklistAlive(exeName: string, strict = false): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const p = spawn('tasklist', ['/FI', `IMAGENAME eq ${exeName}`, '/FO', 'CSV', '/NH'], { shell: false, windowsHide: true });
    let out = '';
    p.stdout.on('data', d => { out += d; });
    const unknown = () => strict ? reject(new Error('Não foi possível confirmar se o emulador está fechado.')) : resolve(false);
    const timeout = setTimeout(() => { p.kill(); unknown(); }, 3000).unref();
    p.on('error', () => { clearTimeout(timeout); unknown(); });
    p.on('close', code => {
      clearTimeout(timeout);
      if (strict && code !== 0) unknown();
      else resolve(out.toLowerCase().includes(`"${exeName.toLowerCase()}"`));
    });
  });
}

export class RetroLauncher {
  private starting = false;
  private current: { game: RetroGame; child: ChildProcess; start: number; exe: string; finishing: boolean } | null = null;

  constructor(private catalog: CatalogStore, private hooks: LaunchHooks) {}

  get runningId() { return this.current?.game.id ?? null; }
  // Um emulador relançado pode ter outro PID. Nunca encerrar por nome.
  get pauseSession() {
    const run = this.current;
    if (!run) return;
    const pid = path.basename(run.exe).toLowerCase() !== 'steam.exe' && !run.finishing && run.child.exitCode === null && !run.child.signalCode ? run.child.pid : undefined;
    return { game: run.game, start: run.start, pid };
  }
  /** Executável da partida atual, só no processo principal (trazer a janela para a frente). */
  get executable() { return this.current?.exe; }
  get busy() { return this.starting || !!this.current; }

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
    const preset = emu.preset === 'retroarch' ?
      (emu.id === usual?.id ? this.catalog.retro.profiles?.[game.id]?.shader : null) ?? this.catalog.retroSystem(sys).shader : null;
    let shaderArgs: string[] = [];
    if (preset) {
      const file = await resolveShader(emu, preset);
      if (!file) throw new Error('Preset de shader indisponível. Escolha outro nas configurações do Retrô.');
      if (args.some(arg => /^--set-shader(?:=|$)/.test(arg))) throw new Error('Remova --set-shader dos argumentos para usar o preset configurado.');
      // A opção entra antes do conteúdo e passa pelo mesmo validador dos argumentos editados.
      shaderArgs = ['--set-shader', file];
      if (!validArgs([...shaderArgs, ...args], emu.preset)) throw new Error('Os argumentos com shader excedem o limite do emulador.');
    }
    const cwd = emu.workdir ?? path.dirname(emu.exe);
    const vita = emu.preset === 'vita3k' || path.basename(emu.exe).toLowerCase() === 'vita3k.exe';
    const run = vita ? await vitaArgs(args, game.path, emu.exe, cwd, this.hooks.machine) : args;
    const drop = await this.hooks.ready?.(emu) ?? [];
    return { game, exe: emu.exe, args: [...shaderArgs, ...this.hooks.extra?.(emu, args) ?? [], ...buildArgs(run.filter(a => !drop.includes(a)), game.path, core)], cwd };
  }

  /** Save state mais novo do jogo no emulador que ele usa normalmente. */
  async resume(id: unknown) {
    const game = gameKey(id) ? this.catalog.retro.games.find(g => g.id === id) : undefined;
    if (!game) throw new Error('Jogo não encontrado na biblioteca.');
    const emu = this.resolveEmulator(game);
    if (emu?.preset === 'retroarch') {
      const args = this.catalog.retro.profiles?.[game.id]?.args ?? emu.args;
      // Quem já escolhe um estado ou outra configuração nos argumentos manda.
      if (args.some(a => /^(?:-e|-S|-c|--entryslot|--savestate|--config|--appendconfig)(?:=|$)/.test(a))) return null;
      const at = args.findIndex(a => a === '-L' || a === '--libretro'), core = at < 0 ? '' : args[at + 1] ?? '';
      const name = RETROARCH_CORES[game.system];
      return findRetroArchResume(game, emu.exe, core === '{core}' ? name ? name + '_libretro.dll' : null : core || null);
    }
    return findResume(game, emu, this.catalog.retro.play[game.id]?.sessions ?? [],
      [this.catalog.retroSystem(game.system).states, emu && await this.hooks.statesDir?.(emu)]);
  }

  async launch(id: unknown, emulatorId?: unknown, resume = false) {
    if (this.busy) throw new Error('Já existe um jogo retrô aberto.');
    this.starting = true;
    try {
      const state = resume ? await this.resume(id) : null;
      if (resume && !state) throw new Error('O save state deste jogo não foi encontrado.');
      // A cópia nunca substitui um arquivo existente e some quando o jogo fecha.
      if (state?.entry) await fs.copyFile(state.file, state.entry, fs.constants.COPYFILE_EXCL);
      const clean = () => { if (state?.entry) void fs.rm(state.entry, { force: true }).catch(() => {}); };
      try { await this.spawnGame(id, emulatorId, state?.args, clean); } catch (err) { clean(); throw err; }
    }
    finally { this.starting = false; }
  }

  private async spawnGame(id: unknown, emulatorId: unknown, before: string[] = [], clean?: () => void) {
    const { game, exe, args: usual, cwd } = await this.command(id, emulatorId);
    const args = [...before, ...usual];
    this.hooks.state({ gameId: game.id, phase: 'launching' });
    await this.hooks.beforeGame?.(game).catch(() => this.hooks.saveError?.());
    const start = Date.now();
    const child = spawn(exe, args, { cwd, shell: false, windowsHide: false, detached: false, stdio: 'ignore' });
    const current = { game, child, start, exe, finishing: false };
    this.current = current;
    child.once('spawn', () => {
      if (this.current !== current) return;
      this.hooks.state({ gameId: game.id, phase: 'running' });
      this.hooks.running(game);
    });
    child.once('error', () => clean?.());
    child.once('error', err => void this.finish(current, null, `Não foi possível abrir: ${(err as NodeJS.ErrnoException).code ?? err.message}`));
    child.once('close', () => clean?.());
    child.once('exit', code => {
      const quick = Date.now() - start < 3000 && code !== 0;
      void this.finish(current, code, quick ? `O emulador fechou logo ao abrir (código ${code}).` : undefined);
    });
  }

  private async finish(current: NonNullable<RetroLauncher['current']>, code: number | null, error?: string) {
    if (this.current !== current || current.finishing) return;
    current.finishing = true;
    // Emuladores que se relançam: espera não haver mais processo com o mesmo nome de exe.
    if (!error) {
      const alive = this.hooks.alive ?? tasklistAlive;
      const name = path.basename(current.exe);
      while (this.current === current && await alive(name)) await new Promise(r => setTimeout(r, this.hooks.pollMs ?? 2500));
    }
    if (this.current !== current) return;
    const end = Date.now();
    let historyFailed = false;
    if (!error && end > current.start) {
      await this.catalog.recordRetroSession(current.game.id, { start: current.start, end, durationMs: end - current.start })
        .catch(() => { historyFailed = true; });
    }
    if (!error) await this.hooks.afterGame?.(current.game).catch(() => this.hooks.saveError?.());
    this.current = null;
    this.hooks.state({ gameId: current.game.id, phase: 'stopped', error, historyFailed, code });
    this.hooks.stopped();
  }
}
