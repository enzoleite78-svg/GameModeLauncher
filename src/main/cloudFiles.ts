// Pastas de saves vistas pela nuvem (v1.7): lista com SHA-256, comparação e cópia. Mesmas regras do GameModeSync.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { realEntry } from './realPath';

export interface CloudFile { caminho: string; tamanho: number; sha256: string; pacote?: string; entrada?: string }
export interface Snapshot { files: CloudFile[]; bytes: number; newest: number; /** Só arquivos zerados, como um memory card nunca usado. */ blank: boolean; error?: string; missing?: boolean;
  /** Arquivos presos pelo jogo e mudados desde a última leitura: estão na lista com o SHA-256 `HELD`. Só quando `look` aceita. */ held?: string[] }
/** No lugar do SHA-256 de um arquivo que não deu para ler. */
export const HELD = '0'.repeat(64);

const MAX_FILES = 20_000, MAX_BYTES = 2 ** 31, MAX_DEPTH = 16;
const IGNORED = new Set(['desktop.ini', 'thumbs.db', '.ds_store', 'steam_autocloud.vdf', '.stfolder', '.stignore', '.syncthing']);
/** Nomes que não são save: nem lidos daqui, nem comparados quando outro aparelho os enviou. */
const ignored = (rel: string) => {
  const parts = rel.toLowerCase().split(/[\\/]/), name = parts[parts.length - 1];
  return IGNORED.has(name) || name.endsWith('.gms-tmp') || name.startsWith('~$') || parts.some(p => p === '.stfolder' || p === '.stversions');
};

export class SaveBusy extends Error {}
const powerOf2 = (n: number) => n >= 512 && (n & (n - 1)) === 0;

/** Põe no lugar um arquivo do próprio launcher. O antivírus ou o indexador do Windows pode prender o antigo por um instante. Nunca para saves. */
export async function swapIn(temp: string, target: string) {
  for (let wait = 20; ; wait *= 2) try { return await fs.rename(temp, target); } catch (err) {
    if (wait > 320 || !['EPERM', 'EACCES', 'EBUSY'].includes((err as NodeJS.ErrnoException).code ?? '')) throw err;
    await new Promise(r => setTimeout(r, wait));
  }
}
/** SHA-256 e, na mesma leitura, se o arquivo está em branco (tudo 0x00 ou tudo 0xFF). */
export async function hashFile(file: string, copy?: (chunk: Buffer) => Promise<unknown> | void) {
  const handle = await fs.open(file, 'r');
  try {
    const { size, mtimeMs, ctimeMs } = await handle.stat(), hash = createHash('sha256');
    // Saves de GBA têm 16 bytes de relógio no fim: eles não contam.
    const until = size > 16 && powerOf2(size - 16) ? size - 16 : Infinity;
    const buffer = Buffer.allocUnsafe(Math.min(1 << 18, Math.max(1, size)));
    let at = 0, first = -1, blank = true;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, at);
      if (!bytesRead) break;
      const chunk = buffer.subarray(0, bytesRead);
      hash.update(chunk);
      if (copy) await copy(chunk);
      if (blank) {
        const part = chunk.subarray(0, Math.max(0, Math.min(bytesRead, until - at)));
        if (part.length) {
          if (first < 0) { first = part[0]; blank = first === 0 || first === 0xff; }
          if (blank && part.some(x => x !== first)) blank = false;
        }
      }
      at += bytesRead;
    }
    const end = await handle.stat();
    if (at !== size || end.size !== size || end.mtimeMs !== mtimeMs || end.ctimeMs !== ctimeMs) throw new SaveBusy('O save mudou enquanto era lido.');
    return { sha: hash.digest('hex'), blank, size };
  } finally { await handle.close(); }
}

const known = new Map<string, { size: number; mtime: number; ctime: number; ino: number; sha: string; blank: boolean }>();

/** `fresh` relê tudo; sem ele, arquivos que não mudaram de data nem tamanho usam a última leitura. `open`: o jogo está abrindo, então um arquivo preso não impede de ver os outros. */
export async function look(folder: string, fresh = true, open = false, tries = 5): Promise<Snapshot> {
  const files: CloudFile[] = [], held: string[] = [];
  let bytes = 0, newest = 0, data = false;
  const fail = (error: string, missing?: boolean): Snapshot => ({ files: [], bytes: 0, newest: 0, blank: false, error, missing });
  const walk = async (dir: string, rel: string, depth: number): Promise<string | undefined> => {
    if (depth > MAX_DEPTH) return;
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const kind = await realEntry(dir, entry), name = rel + entry.name, full = path.join(dir, entry.name);
      if (kind.isDirectory()) { const e = await walk(full, name + '/', depth + 1); if (e) return e; continue; }
      if (!kind.isFile() || ignored(name)) continue;
      if (files.length >= MAX_FILES) return 'A pasta tem mais de 20 mil arquivos: não parece uma pasta de saves.';
      const stat = await fs.stat(full).catch(err => { if (open && tries < 2 && err.code === 'ENOENT') return null; throw err; });
      if (!stat) continue;
      if ((bytes += stat.size) > MAX_BYTES) return 'A pasta passa de 2 GB: não parece uma pasta de saves.';
      let seen = known.get(full);
      // Uma cópia trazida pela Steam pode manter a data e o tamanho do arquivo anterior.
      const meta = { size: stat.size, mtime: stat.mtimeMs, ctime: stat.ctimeMs, ino: stat.ino };
      if (seen && (seen.size !== meta.size || seen.mtime !== meta.mtime || seen.ctime !== meta.ctime || seen.ino !== meta.ino)) seen = undefined;
      if (fresh || !seen || Date.now() - stat.mtimeMs < 3000) {
        const read = await hashFile(full).catch(err => {
          if (open && (err.code !== 'ENOENT' || tries < 2)) {
            if (err instanceof SaveBusy || err.code === 'ENOENT') seen = undefined;
            return null;
          }
          throw err;
        });
        if (read) {
          seen = { ...meta, sha: read.sha, blank: read.blank };
          if (known.size > MAX_FILES) known.clear();
          known.set(full, seen);
        } else if (!seen) { held.push(name); seen = { ...meta, sha: HELD, blank: false }; }
      }
      data ||= !seen.blank;
      newest = Math.max(newest, stat.mtimeMs);
      files.push({ caminho: name, tamanho: stat.size, sha256: seen.sha });
    }
  };
  try {
    if (!(await fs.stat(folder)).isDirectory()) return fail('A pasta não existe.', true);
    const error = await walk(folder, '', 0);
    if (error) return fail(error);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      // Um arquivo temporário que sumiu durante a leitura não é a pasta que sumiu.
      if (await fs.stat(folder).then(() => false, e => e.code === 'ENOENT')) return fail('A pasta não existe.', true);
      if (tries < 2) return fail('O save mudou enquanto era lido.');
      await new Promise(r => setTimeout(r, 30));
      return look(folder, fresh, open, tries - 1);
    }
    return fail(err instanceof SaveBusy ? err.message : 'Não consegui ler a pasta dos saves.');
  }
  files.sort((a, b) => a.caminho.toLowerCase() < b.caminho.toLowerCase() ? -1 : 1);
  return { files, bytes, newest, blank: files.length > 0 && !data, ...(held.length && { held }) };
}

export const kept = (files: CloudFile[]) => files.filter(f => !ignored(f.caminho));
export const byPath = (files: CloudFile[]) => new Map(kept(files).map(f => [f.caminho.toLowerCase(), f]));
export function sameFiles(a: CloudFile[] | null | undefined, b: CloudFile[] | null | undefined) {
  if (!a || !b) return !a && !b;
  const map = byPath(a), other = kept(b);
  return kept(a).length === other.length && other.every(f => map.get(f.caminho.toLowerCase())?.sha256 === f.sha256);
}

/** Junta a pasta e um caminho vindo da nuvem. Recusa qualquer coisa que saia dela. */
export function within(folder: string, rel: unknown) {
  if (typeof rel !== 'string' || !rel || rel.length > 1000 || /[:*?"<>|\x00-\x1f]/.test(rel) ||
      rel.split(/[\\/]/).some(p => !p || /[. ]$/.test(p) || /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(p))) throw new Error('A nuvem tem um nome de arquivo inválido.');
  return path.join(folder, ...rel.split(/[\\/]/));
}

export const overlap = (a: string, b: string) => {
  const inside = (parent: string, sub: string) => { const r = path.relative(parent.toLowerCase(), sub.toLowerCase()); return !r || r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r); };
  return inside(a, b) || inside(b, a);
};

/** Cópia inteira, sem seguir atalhos. */
export async function copyFolder(from: string, to: string, files: CloudFile[]) {
  for (const f of files) {
    const target = within(to, f.caminho), source = within(from, f.caminho);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(source, target);
    const { mtime } = await fs.stat(source);
    await fs.utimes(target, mtime, mtime);
  }
}
