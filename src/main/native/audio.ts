// Saídas de som do Windows (v1.8): lista as ligadas e troca a padrão. A lista usa a Core Audio pública; a troca usa
// IPolicyConfig, a mesma interface do painel de som do Windows, que não é documentada. Se faltar, só a troca é recusada.
import { dll, native } from './dll';

export interface AudioOutput { id: string; name: string; active: boolean }

const guid = (text: string) => {
  const h = text.replace(/-/g, ''), b = Buffer.from(h, 'hex');
  b.subarray(0, 4).reverse(); b.subarray(4, 6).reverse(); b.subarray(6, 8).reverse();
  return b;
};
const enumeratorClass = guid('bcde0395-e52f-467c-8e3d-c4579291692e'), enumeratorId = guid('a95664d2-9614-4f35-a746-de8db63617e6');
const policyClass = guid('870af99c-171d-4f9e-af0d-e63df40c2bc9'), policyId = guid('f8679f50-850a-41cf-9c72-430f290290c8');
const friendlyName = Buffer.concat([guid('a45c254e-df1c-4efd-8020-67d146a850e0'), Buffer.from([14, 0, 0, 0])]);
const RENDER = 0, ACTIVE = 1, MULTIMEDIA = 1;

type Pointer = unknown;
let com: ReturnType<typeof load> | undefined;
function load() {
  const koffi = native(), ole = dll('ole32');
  const start = ole?.('CoInitializeEx', 'int32', 'void *', 'uint32'), create = ole?.('CoCreateInstance', 'int32', 'void *', 'void *', 'uint32', 'void *', 'void *');
  const free = ole?.('CoTaskMemFree', 'void', 'void *'), clear = ole?.('PropVariantClear', 'int32', 'void *');
  if (!koffi || !start || !create || !free || !clear) return null;
  const pointer = 'void *';
  const protos = {
    release: koffi.proto('__stdcall', 'GmlRelease', 'uint32', [pointer]),
    list: koffi.proto('__stdcall', 'GmlEnumEndpoints', 'int32', [pointer, 'int32', 'uint32', pointer]),
    standard: koffi.proto('__stdcall', 'GmlDefaultEndpoint', 'int32', [pointer, 'int32', 'int32', pointer]),
    out: koffi.proto('__stdcall', 'GmlOut', 'int32', [pointer, pointer]),
    item: koffi.proto('__stdcall', 'GmlItem', 'int32', [pointer, 'uint32', pointer]),
    value: koffi.proto('__stdcall', 'GmlValue', 'int32', [pointer, pointer, pointer]),
    choose: koffi.proto('__stdcall', 'GmlChoose', 'int32', [pointer, 'str16', 'int32']),
  };
  // No processo do Electron o COM já está ligado; a chamada extra é inofensiva.
  start(null, 2);
  const call = (object: Pointer, slot: number, proto: keyof typeof protos, ...args: unknown[]) => {
    const table = koffi.decode(object as never, pointer);
    return koffi.call(koffi.decode(table, slot * 8, pointer), protos[proto], object, ...args) as number;
  };
  const got = (cell: Buffer) => koffi.decode(cell, pointer) as Pointer;
  const text = (at: Pointer) => at ? koffi.decode(at as never, 'char16', -1) as string : '';
  /** Usa o objeto e o solta em seguida, mesmo com erro. */
  function using<T>(open: (cell: Buffer) => number, work: (object: Pointer) => T): T | undefined {
    const cell = Buffer.alloc(8);
    if (open(cell) !== 0 || !cell.readBigUInt64LE()) return undefined;
    const object = got(cell);
    try { return work(object); } finally { call(object, 2, 'release'); }
  }
  const make = (cls: Buffer, id: Buffer) => (cell: Buffer) => create(cls, null, 23, id, cell) as number;
  return { call, got, text, using, make, free, clear };
}
const ready = () => { if (com === undefined) { try { com = load(); } catch { com = null; } } return process.arch === 'ia32' ? null : com; };

export function audioOutputs(): AudioOutput[] {
  const c = ready();
  if (!c) return [];
  const idOf = (device: Pointer) => {
    const cell = Buffer.alloc(8);
    if (c.call(device, 5, 'out', cell) !== 0) return '';
    const at = c.got(cell), id = c.text(at);
    c.free(at);
    return id;
  };
  try {
    return c.using(c.make(enumeratorClass, enumeratorId), all => {
      const current = c.using(cell => c.call(all, 4, 'standard', RENDER, MULTIMEDIA, cell), idOf);
      return c.using(cell => c.call(all, 3, 'list', RENDER, ACTIVE, cell), items => {
        const count = Buffer.alloc(4), out: AudioOutput[] = [];
        if (c.call(items, 3, 'out', count) !== 0) return out;
        for (let i = 0; i < Math.min(64, count.readUInt32LE()); i++) c.using(cell => c.call(items, 4, 'item', i, cell), device => {
          const id = idOf(device);
          const name = c.using(cell => c.call(device, 4, 'item', 0, cell), store => {
            const value = Buffer.alloc(24);
            if (c.call(store, 5, 'value', friendlyName, value) !== 0) return '';
            try { return value.readUInt16LE() === 31 ? c.text(c.got(value.subarray(8))) : ''; } finally { c.clear(value); }
          });
          if (id) out.push({ id, name: name || 'Saída ' + (i + 1), active: id === current });
        });
        return out.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      });
    }) ?? [];
  } catch { return []; }
}

/** Só troca para uma saída ligada agora. Vale para jogos, música e chamadas, como no painel do Windows. */
export function setAudioOutput(id: string): boolean {
  const c = ready();
  if (!c || !audioOutputs().some(o => o.id === id)) return false;
  try {
    return c.using(c.make(policyClass, policyId), policy => [0, 1, 2].map(role => c.call(policy, 13, 'choose', id, role)).every(r => r === 0)) === true
      && audioOutputs().some(o => o.id === id && o.active);
  } catch { return false; }
}
