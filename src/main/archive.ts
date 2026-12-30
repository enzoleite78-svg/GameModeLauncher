// Compactados guardados no Drive (.zip, .rar e .7z). O conteúdo não é confiável: a lista é conferida antes de extrair e a
// pasta, depois. Quem decide o formato é a assinatura do arquivo, não a extensão.
//
//  .zip        → aberto aqui mesmo. O tar.exe pula nomes em outro alfabeto e não conhece o Deflate64, que o próprio Windows
//                usa em arquivos com mais de 2 GB.
//  .rar e .7z  → o tar.exe do Windows, sem shell e em prioridade baixa. No .rar, a senha e as partes são vistas antes, no
//                cabeçalho: o tar.exe extrairia lixo sem reclamar.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream';
import { crc32, createInflateRaw } from 'node:zlib';
import { DriveProblem } from './driveApi';
import { inflate64 } from './inflate64';
import { plainName } from '../shared/driveRoms';

export interface PackedFile { name: string; size: number; folder: boolean }
interface ZipEntry extends PackedFile { packed: number; method: number; crc: number; at: number }
export interface Packed { kind: 'zip' | 'tar'; entries: PackedFile[]; total: number; /** Ver looseName. */ loose?: boolean }
/** `md5`: só quando saiu de graça durante a extração. */
export interface Unpacked { rel: string; size: number; md5?: string }

const GB = 1024 ** 3, MANY = 30_000, HUGE = 400 * GB, RATIO = 300, TAIL = 65_557, INDEX = 32 * 1024 ** 2, SLACK = 1024 ** 2;
type Read = (at: number, size: number) => Promise<Buffer>;

/** ARQUIV~1: nome curto do MS-DOS. No disco, ele pode ser o apelido de outro arquivo. */
const SHORT = /^(?=[^.]{1,8}(?:\.|$))[^.\s]+~\d+(?:\.[^.\s]{1,3})?$/;
/** Pacotes de emulador têm nomes que o Windows aceita, mas que uma ROM não teria: espaço na frente ou marca invisível de direção. */
const looseName = (name: string) => plainName(name.replace(/\p{Cf}/gu, '').replace(/^ +/, ''));
/** Um arquivo no lugar onde outro precisa de uma pasta: "a" junto com "a/b". */
export function clash(files: string[]) {
  const dirs = new Set<string>();
  for (const f of files) for (let at = f.lastIndexOf('/'); at > 0; at = f.lastIndexOf('/', at - 1)) dirs.add(f.slice(0, at));
  return files.some(f => dirs.has(f));
}
/** Nomes de dentro: nada que saia da pasta, vire outro lugar no Windows ou troque um arquivo já extraído. */
function check(entries: PackedFile[], packed: number, loose = false) {
  const seen = new Set<string>(), files: string[] = [];
  let total = 0, short = false;
  if (entries.length > MANY) throw new DriveProblem('bomb');
  for (const e of entries) {
    const parts = e.name.replace(/[/\\]+$/, '').split(/[/\\]/).filter(p => p !== '.');
    if (/^[/\\]/.test(e.name) || parts.includes('..') || /[:\0]/.test(e.name) || !Number.isSafeInteger(e.size) || e.size < 0) throw new DriveProblem('unsafe');
    if (!parts.every(loose ? looseName : plainName)) throw new DriveProblem('name');
    const key = parts.join('/').toLowerCase();
    if (!e.folder && seen.has(key)) throw new DriveProblem('unsafe');
    seen.add(key);
    files.push(e.folder ? key + '/' : key);
    short ||= parts.some(p => SHORT.test(p));
    total += e.size;
  }
  if (total > HUGE || total > GB && total > packed * RATIO) throw new DriveProblem('bomb');
  if (short || clash(files)) throw new DriveProblem('archive');
  return total;
}

// ---- zip ----
const CP850 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0';
const utf8 = new TextDecoder('utf-8', { fatal: true });
// Sem a marca de UTF-8, o Windows e o 7-Zip gravam na página de código do MS-DOS; outros programas gravam UTF-8 mesmo assim.
const nameOf = (b: Buffer) => { try { return utf8.decode(b); } catch { return Array.from(b, x => x < 128 ? String.fromCharCode(x) : CP850[x - 128]).join(''); } };

/** O índice fica no fim do .zip: com ele dá para saber o tamanho extraído sem baixar o resto. null = não é um .zip. */
export async function zipIndex(read: Read, size: number): Promise<ZipEntry[] | null> {
  if (size < 22) return null;
  const from = Math.max(0, size - TAIL), tail = await read(from, size - from), broken = () => new DriveProblem('archive');
  // Números de 64 bits de um índice estragado podem não caber em lugar nenhum: nada passa do tamanho do arquivo.
  const big64 = (b: Buffer, at: number, most = size) => { const n = b.readBigUInt64LE(at); if (n > BigInt(most)) throw broken(); return Number(n); };
  let end = tail.length - 22;
  while (end >= 0 && (tail.readUInt32LE(end) !== 0x06054b50 || end + 22 + tail.readUInt16LE(end + 20) > tail.length)) end--;
  if (end < 0) return null;
  if (tail.readUInt16LE(end + 4) || tail.readUInt16LE(end + 6)) { if (tail.readUInt16LE(end + 4) !== 0xffff) throw new DriveProblem('volumes'); }
  let count = tail.readUInt16LE(end + 10), length = tail.readUInt32LE(end + 12), start = tail.readUInt32LE(end + 16);
  if (count === 0xffff || length === 0xffffffff || start === 0xffffffff) {
    if (end >= 20 && tail.readUInt32LE(end - 20) === 0x07064b50) {
      const big = await read(big64(tail, end - 12), 56);
      if (big.length < 56 || big.readUInt32LE(0) !== 0x06064b50) throw broken();
      count = big64(big, 32); length = big64(big, 40); start = big64(big, 48);
    } else if (start === 0xffffffff) throw broken();
  }
  if (count > MANY) throw new DriveProblem('bomb');
  if (length > INDEX || start + length > size) throw broken();
  const dir = start >= from ? tail.subarray(start - from, start - from + length) : await read(start, length), out: ZipEntry[] = [];
  for (let i = 0, at = 0; i < count; i++) {
    if (at + 46 > dir.length || dir.readUInt32LE(at) !== 0x02014b50) throw broken();
    const flags = dir.readUInt16LE(at + 8), n = dir.readUInt16LE(at + 28), x = dir.readUInt16LE(at + 30), mode = dir[at + 5] === 3 ? dir.readUInt16LE(at + 40) >> 12 : 0;
    if (at + 46 + n + x > dir.length) throw broken();
    const name = nameOf(dir.subarray(at + 46, at + 46 + n)), e: ZipEntry = { name, folder: /[/\\]$/.test(name) || mode === 4, size: dir.readUInt32LE(at + 24), packed: dir.readUInt32LE(at + 20), method: dir.readUInt16LE(at + 10), crc: dir.readUInt32LE(at + 16), at: dir.readUInt32LE(at + 42) };
    const extra = dir.subarray(at + 46 + n, at + 46 + n + x);
    for (let k = 0; k + 4 <= extra.length;) {
      const id = extra.readUInt16LE(k), stop = k + 4 + extra.readUInt16LE(k + 2);
      if (id === 1) { let p = k + 4; for (const f of ['size', 'packed', 'at'] as const) if (e[f] === 0xffffffff) { if (p + 8 > Math.min(stop, extra.length)) throw broken(); e[f] = big64(extra, p, f === 'size' ? Number.MAX_SAFE_INTEGER : size); p += 8; } }
      k = stop;
    }
    // Pastas (4) e arquivos comuns (8). Atalhos e o resto podem levar para fora.
    if (mode && mode !== 4 && mode !== 8) throw new DriveProblem('unsafe');
    if (flags & 0x2041) throw new DriveProblem('locked');
    if (e.at + 30 > size || e.at + e.packed > size) throw broken();
    if (e.folder) e.size = 0;
    out.push(e);
    at += 46 + n + x + dir.readUInt16LE(at + 32);
  }
  return out;
}
/** Tamanho extraído de um .zip que ainda está no Drive. null = não deu para saber. */
export async function zipSize(read: Read, size: number) {
  const list = await zipIndex(read, size);
  return list && { total: check(list, size), biggest: Math.max(0, ...list.map(e => e.size)) };
}
const plainZip = (e: PackedFile) => e.folder || [0, 8, 9].includes((e as ZipEntry).method);

async function unzip(file: string, to: string, entries: ZipEntry[], signal: AbortSignal, moved: (bytes: number) => void) {
  const out: Unpacked[] = [], made = new Set<string>(), head = Buffer.alloc(30), zip = await fs.open(file, 'r');
  try {
    for (const e of entries) {
      signal.throwIfAborted();
      const rel = e.name.replace(/[/\\]+$/, '').split(/[/\\]/).filter(p => p !== '.').join('\\'), dir = path.join(to, e.folder ? rel : path.dirname(rel));
      if (!made.has(dir)) { await fs.mkdir(dir, { recursive: true }); made.add(dir); }
      if (e.folder) continue;
      const { bytesRead } = await zip.read(head, 0, 30, e.at);
      if (bytesRead < 30 || head.readUInt32LE(0) !== 0x04034b50) throw new DriveProblem('archive');
      const start = e.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), md5 = createHash('md5'), target = await fs.open(path.join(to, rel), 'wx');
      let size = 0, crc = 0;
      try {
        if (e.packed) {
          const raw = createReadStream(file, { start, end: start + e.packed - 1, highWaterMark: 256 * 1024 });
          // O erro chega por quem lê a saída.
          const body: AsyncIterable<Buffer> = e.method === 0 ? raw : e.method === 9 ? inflate64(raw) : pipeline(raw, createInflateRaw({ chunkSize: 256 * 1024 }), () => {});
          for await (const part of body) {
            signal.throwIfAborted();
            size += part.length;
            if (size > e.size) throw new DriveProblem('archive');
            crc = crc32(part, crc); md5.update(part);
            for (let done = 0; done < part.length;) done += (await target.write(part, done)).bytesWritten;
            moved(part.length);
          }
        }
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        // Falha do disco ou pausa passa adiante; o resto é o conteúdo.
        if (signal.aborted || err instanceof DriveProblem || typeof code === 'string' && /^E[A-Z]+$/.test(code) || (err as Error).name === 'Playing') throw err;
        throw new DriveProblem('archive');
      } finally { await target.close(); }
      if (size !== e.size || crc !== e.crc) throw new DriveProblem('archive');
      out.push({ rel, size, md5: md5.digest('hex') });
    }
  } finally { await zip.close(); }
  return out;
}

// ---- rar ----
/** Percorre os cabeçalhos. O tar.exe não avisa de senha no RAR 4, nem que falta o resto de um arquivo em partes. */
async function checkRar(read: Read, size: number) {
  const five = (await read(0, 8))[6] === 1;
  for (let at = five ? 8 : 7, n = 0; at < size && n < MANY * 3; n++) {
    const b = await read(at, five ? 4096 : 64);
    if (b.length < 7) return;
    if (five) {
      let p = 4;
      const num = () => { let v = 0; for (let s = 0; s < 63 && p < b.length; s += 7) { const x = b[p++]; v += (x & 127) * 2 ** s; if (x < 128) break; } return v; };
      const long = num(), next = p + long, type = num(), flags = num(), extra = flags & 1 ? num() : 0, data = flags & 2 ? num() : 0;
      if (type === 4) throw new DriveProblem('locked');
      if (type === 1 && num() & 1 || flags & 0x18) throw new DriveProblem('volumes');
      // Dados a mais de cada arquivo: 1 = senha, 5 = atalho.
      if (type === 2 && extra) for (p = next - extra; p < Math.min(next, b.length);) { const len = num(), stop = p + len, id = num(); if (id === 1) throw new DriveProblem('locked'); if (id === 5) throw new DriveProblem('unsafe'); p = Math.max(stop, p); }
      if (type === 5) return;
      at += next + data;
    } else {
      const type = b[2], flags = b.readUInt16LE(3), long = b.readUInt16LE(5);
      if (type === 0x73 && flags & 0x80 || type === 0x74 && flags & 4) throw new DriveProblem('locked');
      if (type === 0x73 && flags & 1 || type === 0x74 && flags & 3) throw new DriveProblem('volumes');
      if (type === 0x7b || long < 7) return;
      at += long + (flags & 0x8000 && b.length >= 11 ? b.readUInt32LE(7) : 0) + (type === 0x74 && flags & 0x100 && b.length >= 36 ? b.readUInt32LE(32) * 2 ** 32 : 0);
    }
  }
}

// ---- tar.exe ----
const TAR = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
/** Roda o tar.exe do Windows e entrega cada linha. Os nomes dos arquivos nunca vão para o registro. */
function tar(tool: string, args: string[], cwd: string, signal: AbortSignal, line: { out?: (s: string) => void; err?: (s: string) => boolean | void }) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const child = spawn(tool, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { SystemRoot: process.env.SystemRoot } });
    let failed: Error | undefined, said = '', stopped: unknown;
    const stop = () => { stopped ??= signal.reason ?? new Error('Parado.'); child.kill(); };
    signal.addEventListener('abort', stop, { once: true });
    if (child.pid) try { os.setPriority(child.pid, os.constants.priority.PRIORITY_LOW); } catch { /* já terminou */ }
    const lines = (stream: NodeJS.ReadableStream, each: (s: string) => void) => {
      let rest = '';
      stream.setEncoding('latin1').on('data', (s: string) => { const all = (rest + s).split(/\r?\n/); rest = all.pop()!; try { all.forEach(each); } catch (err) { stopped ??= err; child.kill(); } });
      stream.on('end', () => { if (rest && !stopped) try { each(rest); } catch (err) { stopped ??= err; } });
    };
    lines(child.stdout, s => line.out?.(s));
    lines(child.stderr, s => { if (!line.err?.(s)) said = (said + s + '\n').slice(-20_000); });
    child.on('error', err => { failed = err; });
    // Só depois de fechado de verdade é que a pasta pode ser limpa.
    child.on('close', status => {
      signal.removeEventListener('abort', stop);
      if (stopped) return reject(stopped);
      if (failed) return reject(new DriveProblem((failed as NodeJS.ErrnoException).code === 'ENOENT' ? 'tool' : 'other'));
      if (!status) return resolve();
      reject(new DriveProblem(/no space left|not enough space|disk full/i.test(said) ? 'disk-full' : /unreadable filename/i.test(said) ? 'letters' : /encrypt|passphrase/i.test(said) ? 'locked' : /unsupported|not supported/i.test(said) ? 'method' : 'archive'));
    });
  });
}

/** Lista e confere, sem extrair nada. `file` fica dentro de `dir`, com um nome simples dado pelo launcher. */
export async function openPacked(dir: string, name: string, signal: AbortSignal, tool = TAR, loose = false): Promise<Packed> {
  const file = path.join(dir, name), handle = await fs.open(file, 'r');
  try {
    const { size } = await handle.stat(), read: Read = async (at, n) => { signal.throwIfAborted(); const b = Buffer.alloc(Math.max(0, Math.min(n, size - at))); return b.subarray(0, (await handle.read(b, 0, b.length, at)).bytesRead); };
    const magic = (await read(0, 8)).toString('latin1');
    if (/^PK(?:\x03\x04|\x05\x06|\x07\x08)/.test(magic)) {
      const entries = await zipIndex(read, size);
      if (!entries) throw new DriveProblem('archive');
      const total = check(entries, size, loose);
      // Compactações raras (LZMA, Zstandard…) ficam para o tar.exe.
      return { kind: entries.every(plainZip) ? 'zip' : 'tar', entries, total, loose };
    }
    const rar = /^Rar!\x1a\x07(?:\x00|\x01\x00)/.test(magic);
    if (!rar && !magic.startsWith('7z\xbc\xaf\x27\x1c')) throw new DriveProblem('archive');
    if (rar) await checkRar(read, size);
    const entries: PackedFile[] = [];
    await tar(tool, ['-tvf', name], dir, signal, { out: s => {
      const m = /^(.)\S{9}\s+\d+\s+\S+\s+\S+\s+(\d+)\s+\S+\s+\S+\s+\S+ (.*)$/.exec(s);
      if (!m) throw new DriveProblem('archive');
      if (m[1] !== '-' && m[1] !== 'd') throw new DriveProblem('unsafe');
      if (entries.length > MANY) throw new DriveProblem('bomb');
      entries.push({ name: m[3], size: Number(m[2]), folder: m[1] === 'd' });
    } });
    return { kind: 'tar', entries, total: check(entries, size, loose), loose };
  } finally { await handle.close(); }
}
/** Extrai para `to`, uma pasta nova dentro de `dir`. `tell` recebe os bytes prontos e pode parar tudo lançando um erro. `floor` = espaço livre que sempre sobra. */
export async function unpack(dir: string, name: string, to: string, list: Packed, signal: AbortSignal, tell: (bytes: number) => void, tool = TAR, floor = 64 * 1024 ** 2): Promise<Unpacked[]> {
  let done = 0;
  const at = path.join(dir, to);
  if (list.kind === 'zip') return unzip(path.join(dir, name), at, list.entries as ZipEntry[], signal, n => tell(done += n));
  // O tar.exe diz o nome de cada arquivo ao começar. O que ele grava é visto no disco: um tamanho mentido para antes de encher tudo.
  const halt = new AbortController(), both = AbortSignal.any([signal, halt.signal]);
  let next = -1, busy = false, seen = 0, extra = 0;
  /** Quanto o arquivo passou do anunciado. */
  const over = async (e: PackedFile | undefined) => {
    if (!e || e.folder) return { size: 0, more: 0 };
    const size = await fs.stat(path.join(at, e.name)).then(s => s.size, () => 0);
    return { size: Math.min(size, e.size), more: Math.max(0, size - e.size) };
  };
  const look = async () => {
    const disk = await fs.statfs(dir), now = next;
    if (disk.bavail * disk.bsize < floor) throw new DriveProblem('disk-full');
    for (; seen < now; seen++) extra += (await over(list.entries[seen])).more;
    const { size, more } = await over(list.entries[now]);
    if (extra + more > SLACK) throw new DriveProblem('archive');
    if (now === next) tell(done + size);
  };
  const clock = setInterval(() => {
    if (busy) return;
    busy = true;
    void look().catch(err => halt.abort(err)).finally(() => { busy = false; });
  }, 250);
  try {
    await tar(tool, ['-xvf', name, '-C', to], dir, both, { err: s => { if (!s.startsWith('x ')) return false; done += list.entries[next]?.size ?? 0; next++;
      // O defeito vem na mesma linha do nome: "x a.bin: Unsupported…".
      return s === 'x ' + list.entries[next]?.name; } });
  } finally { clearInterval(clock); }
  return inspect(at, list);
}
/** O que ficou mesmo no disco. Nada de atalhos, e nada além do que a lista prometeu. */
async function inspect(top: string, list: Packed) {
  const out: Unpacked[] = [];
  let total = 0;
  const walk = async (dir: string, rel: string): Promise<void> => {
    for (const name of await fs.readdir(dir)) {
      const file = path.join(dir, name), st = await fs.lstat(file);
      if (st.isSymbolicLink() || !st.isDirectory() && (!st.isFile() || st.nlink > 1)) throw new DriveProblem('unsafe');
      if (!(list.loose ? looseName : plainName)(name)) throw new DriveProblem('name');
      if (st.isDirectory()) { await walk(file, rel + name + '\\'); continue; }
      total += st.size;
      out.push({ rel: rel + name, size: st.size });
    }
  };
  await walk(top, '');
  if (total !== list.total || out.length !== list.entries.filter(e => !e.folder).length) throw new DriveProblem('archive');
  return out;
}
