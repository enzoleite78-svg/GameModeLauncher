// Processo separado que conta os quadros. Se ele falhar, o launcher e o jogo seguem normais.
// Se o launcher cair, o canal fecha e a sessão do Windows é encerrada aqui.
import { FrameError, openFrames, type Frame, type FrameSession, type FrameSource } from './native/etw';

export type ToWorker = { pids: number[] } | { stop: true };
export type FromWorker = { fps: number; ms: number; graph: number[] } | { idle: true } | { failed: 'denied' | 'error' };

const SLOTS = 30, WINDOW = 1000, STALE = 2500, STREAMS = 64, FRAMES = 4096;
/** Conta por janela do jogo e por uma fonte só, para o mesmo quadro não valer duas vezes. */
export class FrameCounter {
  private streams = new Map<string, { source: FrameSource; times: number[] }>();
  add(frame: Frame) {
    const id = frame.source + ':' + frame.pid + ':' + frame.key;
    let stream = this.streams.get(id);
    if (!stream) {
      if (this.streams.size >= STREAMS) return;
      this.streams.set(id, stream = { source: frame.source, times: [] });
    }
    stream.times.push(frame.at);
    if (stream.times.length > FRAMES) stream.times.splice(0, FRAMES / 2);
  }
  clear(source?: FrameSource) { for (const [id, s] of this.streams) if (!source || s.source === source) this.streams.delete(id); }
  /** A janela mais ativa de uma fonte. */
  private best(source: FrameSource, now: number) {
    let best = 0, chosen: number[] = [];
    for (const [id, s] of this.streams) {
      if (s.source !== source) continue;
      const last = s.times.reduce((a, b) => Math.max(a, b), -Infinity);
      if (now - last > STALE) { this.streams.delete(id); continue; }
      s.times = s.times.filter(t => t > last - WINDOW * 2);
      const recent = s.times.filter(t => t > last - WINDOW), used = recent.length > 1 ? recent : s.times;
      const first = used.reduce((a, b) => Math.min(a, b), Infinity);
      const fps = used.length > 1 && last > first ? (used.length - 1) * 1000 / (last - first) : 0;
      if (fps > best) { best = fps; chosen = s.times; }
    }
    return { fps: best, times: chosen };
  }
  read(now: number) {
    const runtime = this.best('runtime', now), kernel = this.best('kernel', now);
    // Abaixo de 5 pode ser só uma janelinha do programa: aí vale o núcleo, se ele tiver mais.
    const { fps, times } = runtime.fps >= 5 || runtime.fps >= kernel.fps ? runtime : kernel;
    return { fps: fps > 0 && fps <= 2000 ? fps : 0, runtime: runtime.fps >= 5, times };
  }
}

/** Último segundo em partes iguais. Um quadro demorado ocupa todas as partes que durou, então o tranco aparece. */
export function frameGraph(times: readonly number[]) {
  const sorted = [...times].sort((a, b) => a - b), last = sorted.at(-1) ?? 0, start = last - WINDOW, slots = Array<number>(SLOTS).fill(0);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] <= start) continue;
    const took = sorted[i] - sorted[i - 1], slot = (t: number) => Math.min(SLOTS - 1, Math.max(0, Math.floor((t - start) * SLOTS / WINDOW)));
    for (let k = slot(sorted[i - 1]); k <= slot(sorted[i]); k++) slots[k] = Math.max(slots[k], took);
  }
  return slots.filter(t => t > 0).map(t => Math.round(t * 10) / 10);
}

interface Port { on(event: 'message' | 'disconnect', listener: (message: ToWorker) => void): unknown; send?(message: FromWorker, done?: (error: Error | null) => void): unknown }
export function serve(port: Port, exit: (code: number) => void, open = openFrames, tickMs = 1000, name?: string) {
  const counter = new FrameCounter();
  let pids = new Set<number>(), session: FrameSession | undefined, timer: NodeJS.Timeout | undefined, stopping = false, kernel = false, quiet = 0;
  // O launcher pode ter acabado de sair: falhar ao responder não é problema.
  const say = (message: FromWorker) => { try { port.send?.(message, () => {}); } catch { /* canal fechado */ } };
  const stop = async (code: number) => {
    if (stopping) return;
    stopping = true;
    clearInterval(timer);
    // Encerrar a sessão é imediato; o limite é para nunca deixar este processo preso.
    await Promise.race([session?.close().catch(() => {}), new Promise(r => setTimeout(r, 2000))]);
    // Sem sessão ainda: quem está abrindo confere `stopping` e fecha.
    if (session || code) exit(code);
  };
  port.on('disconnect', () => void stop(0));
  port.on('message', message => {
    if ('stop' in message) { void stop(0); return; }
    if (!Array.isArray(message.pids)) return;
    const next = new Set(message.pids.filter(p => Number.isInteger(p) && p > 0));
    if (next.size !== pids.size || [...next].some(p => !pids.has(p))) { counter.clear(); quiet = 0; }
    pids = next;
  });
  const tick = async () => {
    if (!pids.size) { say({ idle: true }); return; }
    const { fps, runtime, times } = counter.read(Date.now());
    quiet = runtime ? 0 : quiet + 1;
    // O núcleo de vídeo só é ligado para jogos que não aparecem no caminho comum, e sai quando não faz falta.
    if (runtime ? kernel : !kernel && quiet >= 3) { kernel = !kernel; counter.clear('kernel'); await session?.kernel(kernel); }
    say(fps ? { fps: Math.round(fps), ms: Math.round(10000 / fps) / 10, graph: frameGraph(times) } : { idle: true });
  };
  const ready = open(pid => pids.has(pid), frame => counter.add(frame), name).then(async opened => {
    session = opened;
    if (stopping) { await opened.close().catch(() => {}); exit(0); return; }
    timer = setInterval(() => void tick().catch(() => stop(1)), tickMs);
    // Outro programa encerrou a nossa sessão.
    void opened.ended.then(() => { if (!stopping) { say({ failed: 'error' }); void stop(1); } });
  }, error => { say({ failed: error instanceof FrameError && error.denied ? 'denied' : 'error' }); if (stopping) exit(1); else void stop(1); });
  return { ready, stop };
}

if (process.argv[2] === '--fps' && process.send) {
  const worker = serve(process as unknown as Port, code => { setTimeout(() => process.exit(code), 50); }, openFrames, 1000, process.argv[3]);
  process.on('uncaughtException', () => { void worker.stop(1); });
}
