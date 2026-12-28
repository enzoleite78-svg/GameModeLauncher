import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { FpsReading } from '../shared/fps';
import type { QuickMetrics } from '../shared/quickPanel';
import { PerformanceMonitor, type PlayingGame } from './performance';

export function cpuTimes(cpus: ReturnType<typeof os.cpus>) {
  return cpus.reduce((sum, { times }) => ({
    idle: sum.idle + times.idle, total: sum.total + Object.values(times).reduce((a,b)=>a+b,0),
  }), { idle: 0, total: 0 });
}
export function cpuUsage(before: ReturnType<typeof cpuTimes> | undefined, after: ReturnType<typeof cpuTimes>) {
  if (!before || after.total <= before.total) return;
  return Math.round(Math.max(0, Math.min(1, 1-(after.idle-before.idle)/(after.total-before.total)))*100);
}

export function networkKind(adapters: ReturnType<typeof os.networkInterfaces>) {
  const active = Object.entries(adapters).filter(([, addrs])=>addrs?.some(a=>!a.internal)).map(([name])=>name);
  if (active.some(name=>/wi.fi|wireless|wlan/i.test(name))) return 'Wi-Fi';
  if (active.some(name=>/ethernet|^eth\d|^en\d/i.test(name))) return 'Ethernet';
  return active.length ? 'Adaptador não identificado' : 'Sem adaptador ativo';
}
export function diskReadout(stats: { blocks:number; bavail:number; bsize:number }) {
  return { total:stats.blocks*stats.bsize, free:stats.bavail*stats.bsize };
}

// Home e Armazenamento usam apenas statfs. Não ativam telemetria ou consultas de rede.
export async function diskSpace(roots:string[], signal?:AbortSignal) {
  const disks = [];
  for (const root of new Set(roots.map(p=>path.parse(p).root.toUpperCase()).filter(Boolean))) {
    if (signal?.aborted) break;
    const stat = await fs.statfs(root).catch(()=>null);
    if (stat && stat.blocks>0) disks.push({ label:root,...diskReadout(stat) });
  }
  return disks;
}

// Percorre em fila, sem seguir links, com cancelamento a cada entrada.
export async function folderBytes(root: string, signal: AbortSignal) {
  let total = 0;
  const pending = [root];
  try {
    if ((await fs.lstat(root)).isSymbolicLink()) return;
    while (pending.length && !signal.aborted) {
      const dir = pending.pop()!;
      for await (const entry of await fs.opendir(dir)) {
        if (signal.aborted) return;
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) pending.push(file);
        else if (entry.isFile()) total += (await fs.lstat(file)).size;
      }
    }
    if (!signal.aborted) return total;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' && !signal.aborted) {
      // Uma pasta ainda inexistente conta como zero. Arquivo removido durante a leitura pede nova tentativa.
      if (!(await fs.stat(root).catch(()=>null))) return 0;
    }
  }
}

export interface QuickSources {
  game(): PlayingGame & { title: string } | undefined;
  battery(): QuickMetrics['battery'];
  /** Processos do jogo, para achar a placa que ele usa. */
  pids?: (game: PlayingGame) => Promise<number[]>;
  pads(): NonNullable<QuickMetrics['pads']>;
  storage(): { roots: string[]; captures: string; saves: string };
  probe?: (signal: AbortSignal) => Promise<boolean>;
  performance?: Pick<PerformanceMonitor, 'read' | 'stop'>;
  /** Leitura do medidor aberto. O painel nunca liga o contador de quadros. */
  fps?: () => FpsReading;
}

/** Só o painel expandido inicia rede, discos e leitura dos controles. */
export class QuickPanelService {
  private status?: { online: boolean; ms?: number };
  private lastProbe = -Infinity;
  private controller?: AbortController;
  private heavy?: Promise<void>;
  private files = new Map<string, { size?: number; until: number }>();
  private disks?: QuickMetrics['disks'];
  private folders?: QuickMetrics['folders'];
  private previous?: ReturnType<typeof cpuTimes>;
  private lastBasic?: { at:number; result:QuickMetrics };

  private performance: Pick<PerformanceMonitor, 'read' | 'stop'>;

  constructor(private sources: QuickSources) { this.performance = sources.performance ?? new PerformanceMonitor({ pids: sources.pids }); }
  /** Medidor por cima do jogo. O painel e ele dividem as mesmas leituras. */
  private metering = false;
  get opened() { return !!this.controller; }
  open() { this.controller ??= new AbortController(); }
  close() {
    this.controller?.abort();
    if (this.controller && !this.metering) this.performance.stop();
    this.controller = undefined;
    this.status = undefined;
    this.disks = undefined;
    this.folders = undefined;
  }
  /** `detail`: algum item do medidor precisa da placa de vídeo ou da velocidade da CPU. */
  meter(detail: boolean, now = Date.now()) {
    if (this.metering && !detail && !this.controller) this.performance.stop();
    this.metering = detail;
    return { ...this.basic(now), performance: detail ? this.performance.read(this.sources.game(), now) : undefined };
  }
  closeMeter() {
    if (this.metering && !this.controller) this.performance.stop();
    this.metering = false;
    if (!this.controller) this.stopBasic();
  }
  private playing(): QuickMetrics['game'] { const game = this.sources.game(); return game && { title: game.title, start: game.start }; }
  invalidateFolders() {
    this.files.clear();
    this.folders=undefined;
  }
  stopBasic() { this.previous = undefined; this.lastBasic = undefined; }

  basic(now = Date.now()): QuickMetrics {
    // HUD e painel podem coexistir. Compartilha o mesmo intervalo de CPU.
    if (this.lastBasic && now - this.lastBasic.at < 800) return { ...this.lastBasic.result, game:this.playing() };
    const next = cpuTimes(os.cpus());
    const total = os.totalmem();
    const result = { cpu:cpuUsage(this.previous,next), ram:total?Math.round((1-os.freemem()/total)*100):0,
      battery:this.sources.battery(), game:this.playing() };
    this.previous = next;
    this.lastBasic = { at:now, result };
    return result;
  }

  snapshot(now = Date.now()): QuickMetrics | undefined {
    const signal = this.controller?.signal;
    if (!signal) return;
    if (now-this.lastProbe >= 10000) {
      this.lastProbe = now;
      void this.probe(signal);
    }
    if (!this.heavy) {
      this.heavy = this.storage(signal,now).catch(()=>{}).finally(()=>{this.heavy=undefined;});
    }
    // Não usamos MSAcpi_ThermalZoneTemperature. Pede administrador e costuma
    // reportar zonas ACPI que não correspondem à temperatura da CPU/GPU.
    const basic = this.basic(now);
    const fps = this.sources.fps?.();
    return { ...basic, fps:fps && {state:fps.state,fps:fps.fps}, performance:this.performance.read(this.sources.game()), pads:this.sources.pads(), network:{kind:networkKind(os.networkInterfaces()),...this.status},
      disks:this.disks, folders:this.folders };
  }

  private async probe(signal:AbortSignal) {
    const start = performance.now();
    const limited = AbortSignal.any([signal,AbortSignal.timeout(4000)]);
    const request = this.sources.probe ?? (async (s:AbortSignal) => {
      const reply = await fetch('https://www.msftconnecttest.com/connecttest.txt',{method:'HEAD',signal:s,redirect:'manual'});
      return reply.ok;
    });
    const online = await request(limited).catch(()=>false);
    if (!signal.aborted) this.status = { online, ms:online?Math.round(performance.now()-start):undefined };
  }

  private async storage(signal:AbortSignal, now:number) {
    const { roots,captures,saves } = this.sources.storage();
    const disks = await diskSpace(roots,signal);
    if (!signal.aborted) this.disks = disks;
    // Os tamanhos podem demorar em bibliotecas grandes. Publica discos antes de percorrer as pastas.
    const count = async (dir:string) => {
      if (signal.aborted) return;
      const cached = this.files.get(dir);
      if (cached && cached.until>now) return cached.size;
      const size = await folderBytes(dir,signal);
      if (!signal.aborted) {
        if(this.files.size>=16)this.files.clear();
        this.files.set(dir,{size,until:now+300000});
      }
      return size;
    };
    const shots = await count(captures);
    const backups = await count(saves);
    if (!signal.aborted) this.folders = { captures:shots,saves:backups };
  }
}
