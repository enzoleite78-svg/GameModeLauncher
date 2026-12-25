// Registro do Windows em Unicode. O `reg.exe` devolve os acentos na página de código do console.
import { dll } from './dll';

const api = dll('advapi32');
const get = api?.('RegGetValueW', 'int32', 'uintptr_t', 'str16', 'str16', 'uint32', 'void *', 'void *', 'void *');
const set = api?.('RegSetKeyValueW', 'int32', 'uintptr_t', 'str16', 'str16', 'uint32', 'void *', 'uint32');
const drop = api?.('RegDeleteKeyValueW', 'int32', 'uintptr_t', 'str16', 'str16');
const open = api?.('RegOpenKeyExW', 'int32', 'uintptr_t', 'str16', 'uint32', 'uint32', 'void *');
const each = api?.('RegEnumValueW', 'int32', 'uintptr_t', 'uint32', 'void *', 'void *', 'void *', 'void *', 'void *', 'void *');
const close = api?.('RegCloseKey', 'int32', 'uintptr_t');

// As raízes são LONG com sinal, estendidas para o tamanho do ponteiro.
const root = (id: number) => process.arch === 'ia32' ? id : BigInt.asUintN(64, BigInt(id | 0));
export const HKCU = root(0x80000001), HKLM = root(0x80000002);
export type Key = number | bigint;

const ABSENT = new Set([2, 3]);
const text = (data: Buffer) => data.toString('utf16le').split('\0', 1)[0];

/** Nulo só quando o valor não existe. Qualquer outra falha é erro: "não sei" nunca vale como "vazio". */
export function readText(key: Key, path: string, name: string): string | null {
  const size = Buffer.alloc(4), data = Buffer.alloc(32768);
  size.writeUInt32LE(data.length);
  // REG_SZ | REG_EXPAND_SZ, sem trocar as variáveis.
  const code = get?.(key, path, name, 0x10000006, null, data, size) as number | undefined;
  if (code !== undefined && ABSENT.has(code)) return null;
  if (code !== 0) throw new Error('Registro ilegível.');
  return text(data.subarray(0, size.readUInt32LE()));
}
export function writeText(key: Key, path: string, name: string, value: string) {
  const data = Buffer.from(value + '\0', 'utf16le');
  return set?.(key, path, name, 1, data, data.length) === 0;
}
export function deleteValue(key: Key, path: string, name: string) {
  const code = drop?.(key, path, name) as number | undefined;
  return code !== undefined && (code === 0 || ABSENT.has(code));
}
/** Os valores de uma chave, só leitura. Texto quando é texto; os bytes sempre. */
export function listValues(key: Key, path: string): { name: string; text: string | null; data: Buffer }[] {
  const handle = Buffer.alloc(8), found: { name: string; text: string | null; data: Buffer }[] = [];
  if (!each || !close || open?.(key, path, 0, 0x20019, handle) !== 0) return found; // KEY_READ
  const at = process.arch === 'ia32' ? handle.readUInt32LE() : handle.readBigUInt64LE();
  try {
    for (let i = 0; i < 500; i++) {
      const name = Buffer.alloc(32768), length = Buffer.alloc(4), type = Buffer.alloc(4), data = Buffer.alloc(32768), size = Buffer.alloc(4);
      length.writeUInt32LE(16384); size.writeUInt32LE(data.length);
      const code = each(at, i, name, length, null, type, data, size);
      if (code === 234) continue; // Grande demais para um comando de verdade.
      if (code !== 0) break;
      const used = data.subarray(0, size.readUInt32LE()), kind = type.readUInt32LE();
      found.push({ name: name.toString('utf16le', 0, length.readUInt32LE() * 2), text: kind === 1 || kind === 2 ? text(used) : null, data: used });
    }
  } finally { close(at); }
  return found;
}
