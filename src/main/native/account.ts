// Conta do Windows que está usando o launcher e os grupos dela. Só lê; mudar um grupo passa por `elevate`, com o aviso do Windows.
import path from 'node:path';
import { dll, native, system32 } from './dll';

export function sidText(sid: Buffer) {
  if (sid.length < 8 || sid[0] !== 1 || sid.length < 8 + sid[1] * 4) return '';
  return ['S-1', sid.readUIntBE(2, 6), ...Array.from({ length: sid[1] }, (_, i) => sid.readUInt32LE(8 + i * 4))].join('-');
}
const bind = () => {
  const adv = dll('advapi32'), kernel = dll('kernel32'), net = dll('netapi32'), session = dll('wtsapi32');
  return {
    token: adv?.('OpenProcessToken', 'int', 'intptr_t', 'uint32', 'void *'), info: adv?.('GetTokenInformation', 'int', 'uintptr_t', 'int', 'void *', 'uint32', 'void *'),
    name: adv?.('LookupAccountSidW', 'int', 'void *', 'void *', 'void *', 'void *', 'void *', 'void *', 'void *'), text: adv?.('ConvertStringSidToSidW', 'int', 'str16', 'void *'),
    copy: kernel?.('RtlMoveMemory', 'void', 'void *', 'uintptr_t', 'uintptr_t'), close: kernel?.('CloseHandle', 'int', 'uintptr_t'), free: kernel?.('LocalFree', 'uintptr_t', 'uintptr_t'),
    members: net?.('NetLocalGroupGetMembers', 'uint32', 'void *', 'str16', 'uint32', 'void *', 'uint32', 'void *', 'void *', 'void *'), freeNet: net?.('NetApiBufferFree', 'uint32', 'uintptr_t'),
    session: session?.('WTSQuerySessionInformationW', 'int', 'uintptr_t', 'uint32', 'int', 'void *', 'void *'), freeSession: session?.('WTSFreeMemory', 'void', 'uintptr_t'),
  };
};
let bound: ReturnType<typeof bind> | undefined;
const api = () => bound ??= bind();

/** SID copiado de um endereço nativo: 8 bytes fixos e 4 por parte. */
function sidAt(at: bigint) {
  const { copy } = api(), head = Buffer.alloc(8);
  if (!copy || !at) return Buffer.alloc(0);
  copy(head, at, 8);
  const sid = Buffer.alloc(8 + Math.min(15, head[1]) * 4);
  copy(sid, at, sid.length);
  return sid;
}
/** Informação do nosso próprio token. Os endereços dentro dela apontam para o mesmo buffer. */
function token(kind: number) {
  const { token, info, close } = api(), handle = Buffer.alloc(8), size = Buffer.alloc(4);
  if (!token || !info || !close || process.arch === 'ia32' || !token(-1, 8, handle)) return;
  try {
    info(handle.readBigUInt64LE(), kind, null, 0, size);
    const data = Buffer.alloc(size.readUInt32LE());
    return data.length && info(handle.readBigUInt64LE(), kind, data, data.length, size) ? data : undefined;
  } finally { close(handle.readBigUInt64LE()); }
}
function nameOf(sid: Buffer) {
  const name = Buffer.alloc(1024), domain = Buffer.alloc(1024), a = Buffer.alloc(4), b = Buffer.alloc(4);
  a.writeUInt32LE(512); b.writeUInt32LE(512);
  if (!sid.length || !api().name?.(null, sid, name, a, domain, b, Buffer.alloc(4))) return;
  const text = (x: Buffer) => x.toString('utf16le').split('\0', 1)[0];
  return { name: text(name), domain: text(domain) };
}

/** A conta do processo. `trusted`: é a mesma que entrou nesta sessão do Windows, e não outra usada para abrir o launcher. */
export function currentAccount(): { sid: string; trusted: boolean } | undefined {
  const user = token(1);
  if (!user) return;
  const raw = sidAt(user.readBigUInt64LE()), sid = sidText(raw), own = nameOf(raw), { session, freeSession, copy } = api();
  const ask = (kind: number) => {
    const out = Buffer.alloc(8), size = Buffer.alloc(4);
    if (!session?.(0, 0xffffffff, kind, out, size)) return '';
    const text = Buffer.alloc(size.readUInt32LE());
    copy?.(text, out.readBigUInt64LE(), text.length); freeSession?.(out.readBigUInt64LE());
    return text.toString('utf16le').split('\0', 1)[0];
  };
  const same = (a: string, b: string) => !!a && a.toLowerCase() === b.toLowerCase();
  return sid ? { sid, trusted: !!own && same(ask(5), own.name) && same(ask(7), own.domain) } : undefined;
}
/** O grupo vale para os programas abertos agora? Um grupo novo só entra ao sair da conta e voltar. */
export function inToken(group: string) {
  const data = token(2);
  if (!data) return false;
  // TOKEN_GROUPS: quantidade e pares de endereço e atributos. 4 = ligado; 16 = só para negar.
  return Array.from({ length: data.readUInt32LE() }, (_, i) => 8 + i * 16).some(at => (data.readUInt32LE(at + 8) & 0x14) === 4 && sidText(sidAt(data.readBigUInt64LE(at))) === group);
}
/** SIDs de um grupo deste PC, ou undefined quando o Windows não deixou ler. */
export function groupMembers(group: string): string[] | undefined {
  const { members, freeNet, text, free, copy } = api(), out = Buffer.alloc(8);
  if (!members || !freeNet || !free || !copy || process.arch === 'ia32' || !text?.(group, out)) return;
  const sid = sidAt(out.readBigUInt64LE());
  free(out.readBigUInt64LE());
  // O nome muda com o idioma do Windows: vem do próprio SID.
  const name = nameOf(sid)?.name, list = Buffer.alloc(8), read = Buffer.alloc(4), total = Buffer.alloc(4);
  if (!name || members(null, name, 0, list, 0xffffffff, read, total, null) !== 0) return;
  const at = list.readBigUInt64LE(), rows = Buffer.alloc(read.readUInt32LE() * 8);
  try {
    if (rows.length) copy(rows, at, rows.length);
    return Array.from({ length: rows.length / 8 }, (_, i) => sidText(sidAt(rows.readBigUInt64LE(i * 8))));
  } finally { if (at) freeNet(at); }
}

type Async = { async(...args: unknown[]): void };
const later = (fn: unknown, ...args: unknown[]) => new Promise<number>(resolve => {
  try { (fn as Async).async(...args, (error: unknown, value: number) => resolve(error ? 0 : value)); } catch { resolve(0); }
});
/** `slow`: não terminou a tempo e ainda pode concluir. */
export type RunResult = 'ok' | 'failed' | 'refused' | 'slow';
/** Abre um programa do Windows por ShellExecuteEx, sem shell e sem janela, e espera terminar. `runas` mostra o aviso de administrador. */
export async function runAndWait(verb: 'runas' | 'open', file: string, parameters: string): Promise<RunResult> {
  const koffi = native(), shell = dll('shell32'), kernel = dll('kernel32');
  const execute = shell?.('ShellExecuteExW', 'int', 'void *'), wait = kernel?.('WaitForSingleObject', 'uint32', 'uintptr_t', 'uint32');
  const code = kernel?.('GetExitCodeProcess', 'int', 'uintptr_t', 'void *'), close = kernel?.('CloseHandle', 'int', 'uintptr_t');
  if (!koffi || process.arch === 'ia32' || !execute || !wait || !code || !close) return 'failed';
  const text = [verb, file, parameters, system32].map(t => Buffer.from(t + '\0', 'utf16le')), info = Buffer.alloc(112);
  // NOCLOSEPROCESS | NOASYNC | FLAG_NO_UI. Sem janela (SW_HIDE).
  info.writeUInt32LE(112); info.writeUInt32LE(0x540, 4);
  text.forEach((t, i) => info.writeBigUInt64LE(BigInt(koffi.address(t)), 16 + i * 8));
  const started = await later(execute, info), handle = info.readBigUInt64LE(104);
  void text;
  // SE_ERR_ACCESSDENIED: a pessoa disse não.
  if (!started || !handle) return info.readBigUInt64LE(56) === 5n ? 'refused' : 'failed';
  try {
    const exit = Buffer.alloc(4);
    if (await later(wait, handle, 60000) !== 0) return 'slow';
    return code(handle, exit) && exit.readUInt32LE() === 0 ? 'ok' : 'failed';
  } finally { close(handle); }
}
export const powershell = path.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
