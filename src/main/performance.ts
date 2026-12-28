// Monitor de desempenho: escolhe a placa, recusa valor suspeito e só lê enquanto alguém está olhando.
import os from 'node:os';
import type { PerformanceReadout } from '../shared/quickPanel';
import { openSensors, type Adapter, type Board, type Counters, type NvBoard, type Sensors } from './native/gpu';
import { steamTargets } from './native/windows';

const between = (value: number | undefined, low: number, high: number) => value !== undefined && value >= low && value <= high ? value : undefined;

/** Como o Gerenciador de Tarefas: soma os programas em cada motor da placa e mostra o motor mais ocupado. */
export function gpuUse(counters: Counters, luid: string, pids?: ReadonlySet<number>) {
  const engines = new Map<string, number>();
  for (const e of counters.engines ?? []) if (e.luid === luid && (!pids || pids.has(e.pid))) engines.set(e.engine, (engines.get(e.engine) ?? 0) + e.use);
  return Math.min(100, Math.max(0, ...engines.values()));
}

/** A placa que o jogo usa. Jogo parado no menu mantém a última; sem jogo, a principal do PC. */
export function chooseAdapter(adapters: Adapter[], counters: Counters | undefined, game?: { pids: ReadonlySet<number>; last?: string }) {
  const main = [...adapters].sort((a, b) => Number(b.discrete) - Number(a.discrete) || b.dedicated - a.dedicated)[0];
  if (!game || adapters.length < 2) return main;
  const busiest = (pids?: ReadonlySet<number>) => counters && adapters.map(a => ({ a, use: gpuUse(counters, a.luid, pids) })).sort((x, y) => y.use - x.use).find(x => x.use > 1)?.a;
  // Sem os processos do jogo (Epic, GOG ou adicionado à mão), vale a placa que está trabalhando mais.
  return (game.pids.size ? busiest(game.pids) : busiest()) ?? adapters.find(a => a.luid === game.last) ?? main;
}

/** Só passa o que faz sentido. O resto fica de fora e a tela diz que não está disponível. */
export function readout(adapter: Adapter | undefined, counters: Counters | undefined, board: Board, nv: NvBoard | undefined, cpuBase: number, fanSeen = false): PerformanceReadout {
  const result: PerformanceReadout = {};
  const cpu = between(counters?.cpu === undefined ? undefined : counters.cpu * cpuBase / 100, 200, 9000);
  if (cpu) result.cpuMhz = Math.round(cpu);
  if (!adapter) return result;
  if (counters?.engines) result.gpu = Math.round(gpuUse(counters, adapter.luid));
  // Vídeo integrado usa a RAM do PC: soma as duas partes.
  const merged = adapter.integrated || !adapter.discrete && adapter.dedicated < 1 << 29;
  const used = counters && (counters.dedicated.get(adapter.luid) ?? 0) + (merged ? counters.shared.get(adapter.luid) ?? 0 : 0);
  const total = adapter.dedicated + (merged ? adapter.shared : 0);
  if (used && (!total || used <= total)) result.vram = { used, ...total && { total } };
  const temperature = between(nv?.temperature, 10, 120) ?? between(board.temperature, 10, 120);
  if (temperature) result.gpuTemp = Math.round(temperature);
  const clock = between(board.clock, 10, 6000);
  if (clock) result.gpuMhz = Math.round(clock);
  const watts = between(nv?.watts, 0.5, 1500);
  if (watts) result.gpuWatts = Math.round(watts);
  // Zero é real na NVIDIA, que respondeu à pergunta. No caminho comum, só depois de a ventoinha ter girado.
  const percent = between(nv?.fanPercent, 0, 100), rpm = between(board.fanRpm, fanSeen ? 0 : 1, 10000);
  if (percent !== undefined) result.fan = { percent };
  else if (rpm !== undefined) result.fan = { rpm };
  return result;
}

export interface PlayingGame { start: number; pid?: number; dir?: string }
interface Options {
  open?: () => Promise<Sensors | undefined>;
  pids?: (game: PlayingGame) => Promise<number[]>;
  cpuBase?: () => number;
  /** Entre as duas primeiras coletas: o uso é uma diferença. */
  warm?: number;
}
const gamePids = async (game: PlayingGame) => game.pid ? [game.pid] : game.dir ? (await steamTargets(game.dir)).map(p => p.pid) : [];

/** `read` devolve na hora a última leitura e pede outra em segundo plano. `stop` solta tudo. */
export class PerformanceMonitor {
  private wanted = false;
  private running?: Promise<void>;
  private sensors?: Sensors;
  private last?: PerformanceReadout;
  private lastAt = -Infinity;
  private retryAt = -Infinity;
  private game?: { start: number; pids: Set<number>; until: number; last?: string };
  private fans = new Set<string>();
  constructor(private o: Options = {}) {}

  read(game?: PlayingGame, now = Date.now()) {
    this.wanted = true;
    if (!this.running && now - this.lastAt >= 800 && now >= this.retryAt) {
      this.lastAt = now;
      this.running = this.sample(game, now).catch(() => this.failed(now)).then(() => this.wanted ? undefined : this.drop()).finally(() => { this.running = undefined; });
    }
    return this.last;
  }
  stop() {
    this.wanted = false;
    this.last = this.game = undefined;
    this.lastAt = this.retryAt = -Infinity;
    // Uma leitura no meio termina primeiro e depois solta: nada é fechado enquanto está em uso.
    this.running ??= this.drop().finally(() => { this.running = undefined; });
  }
  /** A tarefa em andamento, para os testes esperarem. */
  get idle() { return this.running ?? Promise.resolve(); }

  private async drop() {
    const sensors = this.sensors;
    this.sensors = undefined;
    this.fans.clear();
    await sensors?.close().catch(() => {});
  }
  /** O driver pode reiniciar no meio: solta tudo e tenta de novo depois, sem insistir. */
  private async failed(now: number) {
    this.last = this.wanted ? {} : undefined;
    this.retryAt = this.wanted ? now + 30000 : -Infinity;
    await this.drop();
  }

  private async sample(game: PlayingGame | undefined, now: number) {
    const fresh = !this.sensors;
    const sensors = this.sensors ??= await (this.o.open ?? openSensors)();
    if (!sensors) throw new Error('Sem sensores.');
    if (!this.wanted) return;
    let counters = await sensors.counters();
    if (fresh) {
      await new Promise(resolve => setTimeout(resolve, this.o.warm ?? 500));
      if (!this.wanted) return;
      counters = await sensors.counters();
    }
    if (!game) this.game = undefined;
    else if (this.game?.start !== game.start || now >= this.game.until) {
      const last = this.game?.start === game.start ? this.game.last : undefined;
      // Só faz diferença com duas placas. Um programa de abertura troca de processo: confere de novo a cada 15 s.
      const pids = sensors.adapters.length > 1 ? await (this.o.pids ?? gamePids)(game).catch(() => []) : [];
      this.game = { start: game.start, pids: new Set(pids), until: now + 15000, last };
    }
    const adapter = chooseAdapter(sensors.adapters, counters, this.game);
    if (this.game) this.game.last = adapter?.luid;
    const board = adapter ? await sensors.board(adapter) : {};
    const nv = adapter && await sensors.nvidia(adapter);
    if (adapter && board.fanRpm) this.fans.add(adapter.luid);
    if (!counters && !nv && board.temperature === undefined && board.clock === undefined) throw new Error('Nenhum sensor respondeu.');
    const result = readout(adapter, counters, board, nv, (this.o.cpuBase ?? (() => os.cpus()[0]?.speed ?? 0))(), !!adapter && this.fans.has(adapter.luid));
    if (this.wanted) this.last = result;
  }
}
