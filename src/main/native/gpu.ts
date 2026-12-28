// Leituras da placa de vídeo e da velocidade da CPU, sem driver nem administrador: contadores do Windows (PDH),
// D3DKMT (gdi32) e, só na NVIDIA, a nvml.dll que vem com o driver. Tudo em segundo plano (`async` do koffi).
// Aqui só se lê. Escolher a placa e recusar valor suspeito fica em `performance.ts`.
import { dll, native } from './dll';

export interface Adapter { luid: string; vendor: number; /** Placa separada do processador. */ discrete: boolean; integrated: boolean;
  dedicated: number; shared: number; maxFan: number; bus: number; handle: number }
export interface Counters {
  /** Por motor da placa: quanto cada processo usa. Só entradas acima de zero. */
  engines?: { luid: string; engine: string; pid: number; use: number }[];
  dedicated: Map<string, number>; shared: Map<string, number>;
  /** % da velocidade base; passa de 100 no turbo. */
  cpu?: number;
}
export interface Board { temperature?: number; fanRpm?: number; clock?: number }
export interface NvBoard { temperature?: number; watts?: number; fanPercent?: number }
/** Falha de um item vem como undefined; só esse item some. */
export interface Sensors {
  adapters: Adapter[];
  counters(): Promise<Counters | undefined>;
  board(adapter: Adapter): Promise<Board>;
  nvidia(adapter: Adapter): Promise<NvBoard | undefined>;
  close(): Promise<void>;
}

type Call = { async(...args: unknown[]): void };
/** Uma função ausente ou que falhe vira undefined. */
function run(fn: unknown, ...args: unknown[]) {
  return new Promise<number | undefined>(resolve => {
    if (!fn) { resolve(undefined); return; }
    try { (fn as Call).async(...args, (error: unknown, value: number) => resolve(error ? undefined : value >>> 0)); }
    catch { resolve(undefined); }
  });
}

/** `pid_12_luid_0x00000000_0x00018A51_phys_0_eng_3_engtype_3D`, ou só `luid_…` nos contadores de memória. */
export function instance(name: string) {
  const m = /^(?:pid_(\d+)_)?luid_0x([0-9a-f]+)_0x([0-9a-f]+)_phys_\d+(?:_eng_(\d+))?/i.exec(name);
  return m && { pid: Number(m[1] ?? 0), luid: (m[2] + m[3]).toLowerCase(), engine: m[4] ?? '' };
}
/** PDH_FMT_COUNTERVALUE_ITEM_W em 64 bits: endereço do nome, estado e valor. Os nomes ficam no mesmo buffer. */
export function counterItems(data: Buffer, base: bigint, count: number) {
  const found: { name: string; value: number }[] = [];
  for (let i = 0; i < count && (i + 1) * 24 <= data.length; i++) {
    const at = i * 24, value = data.readDoubleLE(at + 16), from = Number(data.readBigUInt64LE(at) - base);
    // 0 e 1: valor válido. Quase todos são zero e nem precisam do nome.
    if (data.readUInt32LE(at + 8) > 1 || !(value > 0) || !Number.isFinite(value) || from < 0 || from >= data.length) continue;
    let end = from;
    while (end + 1 < data.length && data.readUInt16LE(end)) end += 2;
    found.push({ name: data.toString('utf16le', from, end), value });
  }
  return found;
}

/** As funções são achadas uma vez só: abrir e fechar o painel não carrega DLL de novo. */
let bound: ReturnType<typeof bind> | undefined;
function bind() {
  const gdi = dll('gdi32'), pdh = dll('pdh');
  return {
    enumerate: gdi?.('D3DKMTEnumAdapters2', 'int32', 'void *'),
    query: gdi?.('D3DKMTQueryAdapterInfo', 'int32', 'void *'),
    release: gdi?.('D3DKMTCloseAdapter', 'int32', 'void *'),
    open: pdh?.('PdhOpenQueryW', 'uint32', 'void *', 'uintptr_t', 'void *'),
    add: pdh?.('PdhAddEnglishCounterW', 'uint32', 'uintptr_t', 'str16', 'uintptr_t', 'void *'),
    collect: pdh?.('PdhCollectQueryData', 'uint32', 'uintptr_t'),
    list: pdh?.('PdhGetFormattedCounterArrayW', 'uint32', 'uintptr_t', 'uint32', 'void *', 'void *', 'void *'),
    shut: pdh?.('PdhCloseQuery', 'uint32', 'uintptr_t'),
  };
}
let boundNv: ReturnType<typeof bindNv> | undefined;
function bindNv() {
  const nvml = dll('nvml');
  return {
    init: nvml?.('nvmlInit_v2', 'int32'), stop: nvml?.('nvmlShutdown', 'int32'),
    find: nvml?.('nvmlDeviceGetHandleByPciBusId_v2', 'int32', 'str', 'void *'),
    temperature: nvml?.('nvmlDeviceGetTemperature', 'int32', 'uintptr_t', 'uint32', 'void *'),
    power: nvml?.('nvmlDeviceGetPowerUsage', 'int32', 'uintptr_t', 'void *'),
    fan: nvml?.('nvmlDeviceGetFanSpeed', 'int32', 'uintptr_t', 'void *'),
  };
}

const MAX_ADAPTERS = 16, MORE = 0x800007d2;
const paths = { engine: '\\GPU Engine(*)\\Utilization Percentage', dedicated: '\\GPU Adapter Memory(*)\\Dedicated Usage',
  shared: '\\GPU Adapter Memory(*)\\Shared Usage', cpu: '\\Processor Information(_Total)\\% Processor Performance' };
type Path = keyof typeof paths;

export async function openSensors(): Promise<Sensors | undefined> {
  const koffi = native();
  // Os endereços abaixo são de 64 bits, como o próprio launcher publicado.
  if (!koffi || process.arch === 'ia32') return;
  const api = bound ??= bind();

  async function ask(handle: number, type: number, size: number, prepare?: (data: Buffer) => void) {
    const data = Buffer.alloc(size), packet = Buffer.alloc(24);
    prepare?.(data);
    packet.writeUInt32LE(handle, 0); packet.writeUInt32LE(type, 4);
    packet.writeBigUInt64LE(BigInt(koffi!.address(data)), 8); packet.writeUInt32LE(size, 16);
    return await run(api.query, packet) === 0 ? data : undefined;
  }

  const handles: number[] = [], adapters: Adapter[] = [];
  let query = 0n, nvReady: Promise<boolean> | undefined;
  const counters = new Map<Path, bigint>(), buffers = new Map<Path, Buffer>(), cards = new Map<string, bigint | undefined>();

  const close = async () => {
    if (query) await run(api.shut, query);
    query = 0n; counters.clear(); buffers.clear(); cards.clear();
    for (const handle of handles.splice(0)) { const b = Buffer.alloc(4); b.writeUInt32LE(handle); await run(api.release, b); }
    if (nvReady && await nvReady) await run(boundNv?.stop);
    nvReady = undefined;
  };

  async function read(path: Path) {
    const counter = counters.get(path);
    if (!counter) return;
    let data = buffers.get(path) ?? Buffer.alloc(1 << 16);
    // A lista cresce entre a pergunta e a leitura quando um programa abre.
    for (let i = 0; i < 4; i++) {
      const size = Buffer.alloc(4), count = Buffer.alloc(4);
      size.writeUInt32LE(data.length);
      // PDH_FMT_DOUBLE | PDH_FMT_NOCAP100: o turbo da CPU passa de 100%.
      const status = await run(api.list, counter, 0x8200, size, count, data);
      if (status === MORE) { data = Buffer.alloc(Math.min(1 << 24, Math.max(size.readUInt32LE(), data.length) * 2)); continue; }
      if (status !== 0) return;
      buffers.set(path, data);
      return counterItems(data, BigInt(koffi!.address(data)), count.readUInt32LE());
    }
  }

  try {
    const list = Buffer.alloc(MAX_ADAPTERS * 20), request = Buffer.alloc(16);
    request.writeUInt32LE(MAX_ADAPTERS); request.writeBigUInt64LE(BigInt(koffi.address(list)), 8);
    if (await run(api.enumerate, request) === 0) for (let i = 0; i < Math.min(MAX_ADAPTERS, request.readUInt32LE()); i++) handles.push(list.readUInt32LE(i * 20));
    for (const [i, handle] of handles.entries()) {
      const kind = (await ask(handle, 15, 4))?.readUInt32LE() ?? 0;
      // Desenha de verdade (1) e não é a placa de programa do Windows (4) nem uma tela virtual (64).
      if (!(kind & 1) || kind & 0x44) continue;
      const memory = await ask(handle, 3, 24), ids = await ask(handle, 31, 28), place = await ask(handle, 6, 12), caps = await ask(handle, 63, 40);
      adapters.push({ handle, luid: list.toString('hex', i * 20 + 4, i * 20 + 12).replace(/^(..)(..)(..)(..)(..)(..)(..)(..)$/, '$8$7$6$5$4$3$2$1'),
        discrete: !!(kind & 16), integrated: !!(kind & 32), vendor: ids?.readUInt32LE(4) ?? 0, bus: place?.readUInt32LE() ?? 0xffffffff,
        dedicated: Number(memory?.readBigUInt64LE() ?? 0n), shared: Number(memory?.readBigUInt64LE(16) ?? 0n), maxFan: caps?.readUInt32LE(24) ?? 0 });
    }
    const out = Buffer.alloc(8);
    if (await run(api.open, null, 0, out) === 0) {
      query = out.readBigUInt64LE();
      for (const key of Object.keys(paths) as Path[]) {
        const counter = Buffer.alloc(8);
        if (await run(api.add, query, paths[key], 0, counter) === 0) counters.set(key, counter.readBigUInt64LE());
      }
    }
  } catch { await close(); return; }

  return {
    adapters, close,
    async counters() {
      if (!query || await run(api.collect, query) !== 0) return;
      const memory = async (key: Path) => new Map((await read(key) ?? []).flatMap(x => { const at = instance(x.name); return at ? [[at.luid, x.value] as const] : []; }));
      return {
        engines: (await read('engine'))?.flatMap(x => { const at = instance(x.name); return at ? [{ ...at, use: x.value }] : []; }),
        dedicated: await memory('dedicated'), shared: await memory('shared'), cpu: (await read('cpu'))?.[0]?.value,
      };
    },
    async board(adapter) {
      const now = await ask(adapter.handle, 62, 64), node = await ask(adapter.handle, 61, 56);
      return { temperature: now && now.readUInt32LE(56) / 10, fanRpm: now?.readUInt32LE(48), clock: node && Number(node.readBigUInt64LE(8)) / 1e6 };
    },
    async nvidia(adapter) {
      if (adapter.vendor !== 0x10de || adapter.bus > 255) return;
      const nv = boundNv ??= bindNv();
      nvReady ??= run(nv.init).then(status => status === 0);
      if (!await nvReady) return;
      if (!cards.has(adapter.luid)) {
        const out = Buffer.alloc(8);
        const status = await run(nv.find, '00000000:' + adapter.bus.toString(16).padStart(2, '0') + ':00.0', out);
        cards.set(adapter.luid, status === 0 ? out.readBigUInt64LE() : undefined);
      }
      const card = cards.get(adapter.luid);
      if (!card) return;
      const value = async (fn: unknown, ...args: unknown[]) => { const b = Buffer.alloc(4); return await run(fn, card, ...args, b) === 0 ? b.readUInt32LE() : undefined; };
      const power = await value(nv.power);
      return { temperature: await value(nv.temperature, 0), watts: power === undefined ? undefined : power / 1000, fanPercent: await value(nv.fan) };
    },
  };
}
