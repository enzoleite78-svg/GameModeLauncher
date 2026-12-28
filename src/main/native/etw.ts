// Quadros dos jogos pelos eventos do Windows (ETW). Nada entra no jogo: nem injeção, nem abrir o processo dele.
// Roda só dentro de `fpsWorker.ts`. Os números dos eventos são os do próprio Windows (Get-WinEvent -ListProvider).
import { dll, native } from './dll';

export type FrameSource = 'runtime' | 'kernel';
/** `key` separa as janelas do mesmo jogo; `at` em milissegundos desde 1970. */
export interface Frame { pid: number; source: FrameSource; key: string; at: number }
export interface FrameSession { /** Vulkan, OpenGL e parte dos emuladores só aparecem no núcleo de vídeo do Windows. */ kernel(on: boolean): Promise<void>; close(): Promise<void>; /** Termina quando a sessão acaba, por nós ou por fora. */ ended: Promise<void> }
export class FrameError extends Error { constructor(readonly status: number) { super('ETW ' + status); } get denied() { return this.status === 5; } }

export const SESSION = 'GameModeLauncher-FPS';
interface Provider { source: FrameSource; id: string; events: number[]; keyword: bigint }
export const providers = {
  dxgi: { source: 'runtime', id: 'ca11c036-0102-4a2d-a6ad-f03cfed5d3c9', events: [42, 55], keyword: 2n },
  d3d9: { source: 'runtime', id: '783aca0a-790e-4d7f-8451-aa850511c6b9', events: [1], keyword: 2n },
  // Só a palavra "Present": a de desempenho pode pesar em algumas versões do Windows.
  kernel: { source: 'kernel', id: '802ec45a-1e99-4b83-9920-87c98277ba9d', events: [184], keyword: 0x8000000n },
} satisfies Record<string, Provider>;

export function guidBytes(id: string) {
  const b = Buffer.from(id.replaceAll('-', ''), 'hex');
  b.subarray(0, 4).reverse(); b.subarray(4, 6).reverse(); b.subarray(6, 8).reverse();
  return b;
}
const known = new Map<string, Provider>(Object.values(providers).map(p => [guidBytes(p.id).toString('hex'), p]));

export const HEADER = 112, DATA = 12;
/** EVENT_RECORD em 64 bits. `data` traz só o começo do evento: janela ou cadeia de imagens e as opções. */
export function decodeFrame(header: Buffer, data: Buffer): Frame | undefined {
  const provider = known.get(header.toString('hex', 24, 40)), id = header.readUInt16LE(40);
  if (!provider?.events.includes(id)) return;
  const frame = (key: string): Frame => ({ pid: header.readUInt32LE(12), source: provider.source, key: provider.id.slice(0, 4) + key, at: Number(header.readBigInt64LE(16) - 116444736000000000n) / 10000 });
  // Núcleo: contexto (4 bytes) e janela (8).
  if (provider.source === 'kernel') return data.length < 12 ? undefined : frame(data.toString('hex', 4, 12));
  const pointer = header.readUInt16LE(4) & 0x20 ? 4 : 8;
  if (data.length < pointer + 4) return;
  // DXGI_PRESENT_TEST: o jogo só perguntou se a janela está visível, sem desenhar.
  if (provider === providers.dxgi && data.readUInt32LE(pointer) & 1) return;
  return frame(data.toString('hex', 0, pointer));
}

/** EVENT_TRACE_PROPERTIES com espaço para o nome. Tempo real, sem arquivo, entrega a cada segundo. */
export function sessionProperties() {
  const b = Buffer.alloc(120 + 256);
  b.writeUInt32LE(b.length, 0); b.writeUInt32LE(1, 40); b.writeUInt32LE(0x20000, 44);
  b.writeUInt32LE(64, 48); b.writeUInt32LE(4, 52); b.writeUInt32LE(16, 56);
  b.writeUInt32LE(0x100, 64); b.writeUInt32LE(1, 68); b.writeUInt32LE(120, 116);
  return b;
}
/** EVENT_FILTER_EVENT_ID: só os eventos da lista chegam. */
export function eventFilter(events: number[]) {
  const b = Buffer.alloc(4 + events.length * 2);
  b[0] = 1; b.writeUInt16LE(events.length, 2);
  events.forEach((id, i) => b.writeUInt16LE(id, 4 + i * 2));
  return b;
}
/** ENABLE_TRACE_PARAMETERS (48 bytes) apontando para um EVENT_FILTER_DESCRIPTOR. */
export function enableParameters(descriptor: bigint) {
  const b = Buffer.alloc(48);
  b.writeUInt32LE(2, 0); b.writeUInt32LE(0x10, 4); b.writeBigUInt64LE(descriptor, 32); b.writeUInt32LE(1, 40);
  return b;
}

/** Lê os eventos de uma sessão ao vivo ou de um arquivo gravado (só nas conferências). `data` copia o começo do evento. */
export function consume(from: { session: string } | { file: string }, onRecord: (header: Buffer, data: () => Buffer) => void): Promise<number> {
  const koffi = native(), api = dll('advapi32');
  const open = api?.('OpenTraceW', 'uint64', 'void *'), run = api?.('ProcessTrace', 'uint32', 'void *', 'uint32', 'void *', 'void *'), close = api?.('CloseTrace', 'uint32', 'uint64');
  if (!koffi || process.arch === 'ia32' || !open || !run || !close) throw new FrameError(-1);
  const bytes = (at: unknown, size: number) => Buffer.from(koffi.decode(at, koffi.array('uint8', size)) as Uint8Array);
  const callback = koffi.register((record: unknown) => {
    try {
      const header = bytes(record, HEADER), size = Math.min(DATA, header.readUInt16LE(86));
      onRecord(header, () => size ? bytes(koffi.decode(record, 96, 'void *'), size) : Buffer.alloc(0));
    } catch { /* Um evento estranho não derruba a contagem. */ }
  }, koffi.pointer(koffi.proto('__stdcall', null, 'void', ['void *'])));
  // EVENT_TRACE_LOGFILEW: arquivo ou sessão, modo com EVENT_RECORD e a função que recebe.
  const live = 'session' in from, name = Buffer.from((live ? from.session : from.file) + '\0', 'utf16le'), log = Buffer.alloc(448);
  log.writeBigUInt64LE(BigInt(koffi.address(name)), live ? 8 : 0); log.writeUInt32LE(live ? 0x10000100 : 0x10000000, 28); log.writeBigUInt64LE(BigInt(koffi.address(callback)), 424);
  const trace = BigInt(open(log) as number | bigint);
  if (trace === 0xffffffffffffffffn) { koffi.unregister(callback); throw new FrameError(-2); }
  const traces = Buffer.alloc(8); traces.writeBigUInt64LE(trace);
  return new Promise(resolve => (run as unknown as { async(...args: unknown[]): void }).async(traces, 1, null, null, (_: unknown, status: number) => {
    // O nome e o registro precisam existir até aqui.
    void name; void log; close(trace); koffi.unregister(callback); resolve(status);
  }));
}

/** `name` é só deste launcher (cada perfil tem o seu, e só abre uma vez): se já existe, é sobra de uma queda dele e é encerrada antes.
 *  Ao fechar usa o identificador. Se o leitor falhar, encerra pelo nome do perfil para evitar um identificador reaproveitado. */
export async function openFrames(wants: (pid: number) => boolean, onFrame: (frame: Frame) => void, name = SESSION): Promise<FrameSession> {
  const koffi = native(), api = dll('advapi32');
  const start = api?.('StartTraceW', 'uint32', 'void *', 'str16', 'void *'), control = api?.('ControlTraceW', 'uint32', 'uint64', 'str16', 'void *', 'uint32');
  const enable = api?.('EnableTraceEx2', 'uint32', 'uint64', 'void *', 'uint32', 'uint8', 'uint64', 'uint64', 'uint32', 'void *');
  if (!koffi || process.arch === 'ia32' || !start || !control || !enable) throw new FrameError(-1);

  const handle = Buffer.alloc(8);
  let status = start(handle, name, sessionProperties());
  if (status === 183) { control(0, name, sessionProperties(), 1); status = start(handle, name, sessionProperties()); }
  if (status) throw new FrameError(status);
  const session = handle.readBigUInt64LE();
  // Depois do fim, o Windows pode dar o mesmo identificador a outra sessão.
  let over = false;
  const stop = () => { if (!over) { over = true; control(session, null, sessionProperties(), 1); } };
  const turn = (p: Provider, on: boolean) => {
    const filter = eventFilter(p.events), descriptor = Buffer.alloc(16);
    descriptor.writeBigUInt64LE(BigInt(koffi.address(filter))); descriptor.writeUInt32LE(filter.length, 8); descriptor.writeUInt32LE(0x80000200, 12);
    return enable(session, guidBytes(p.id), on ? 1 : 0, 4, on ? p.keyword : 0, 0, 0, on ? enableParameters(BigInt(koffi.address(descriptor))) : null) as number;
  };
  try {
    const failed = turn(providers.dxgi, true) || turn(providers.d3d9, true);
    if (failed) throw new FrameError(failed);
    const ended = consume({ session: name }, (header, data) => {
      if (!wants(header.readUInt32LE(12))) return;
      const frame = decodeFrame(header, data());
      if (frame) onFrame(frame);
    }).then(status => {
      // Uma falha de ProcessTrace encerra o leitor, mas a sessão pode continuar ativa.
      if (status && !over) control(0, name, sessionProperties(), 1);
      over = true;
    });
    return { ended, async kernel(on) { turn(providers.kernel, on); }, async close() { stop(); await ended; } };
  } catch (error) { stop(); throw error; }
}
