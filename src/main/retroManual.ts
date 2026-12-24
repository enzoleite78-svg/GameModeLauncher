import { romStem } from './wiiu';
import { dialog, shell, type BrowserWindow } from 'electron';
import fs, { type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { realEntry } from './realPath';
import { inflateRaw } from 'node:zlib';
import { promisify } from 'node:util';
import type { CatalogStore } from './catalog';
import { gameKey } from '../shared/retro';
import { imageInfo, inside, readLimited } from './retroArt';

export const MAX_PAGES = 500;
export const PAGE_LIMIT = 30 * 1024 ** 2;
export const MANUAL_LIMIT = 300 * 1024 ** 2;
const IMAGE = /\.(png|jpe?g|webp)$/i;
const inflate = promisify(inflateRaw);
const order = new Intl.Collator('pt-BR', { numeric: true });
interface ZipPage { name: string; flags: number; method: number; offset: number; packed: number; size: number }
type ManualIndex = { kind: 'folder'; pages: string[] } | { kind: 'zip'; pages: ZipPage[] } | { kind: 'pdf' };

async function readAt(file: FileHandle, size: number, position: number) {
  const bytes = Buffer.alloc(size);
  let offset = 0;
  while (offset < size) {
    const { bytesRead } = await file.read(bytes, offset, size - offset, position + offset);
    if (!bytesRead) throw new Error('Arquivo ZIP incompleto.');
    offset += bytesRead;
  }
  return bytes;
}

function validZipName(name: string) {
  return !!name && !name.startsWith('/') && !/[:\\\x00-\x1f\x7f]/.test(name) &&
    name.replace(/\/$/, '').split('/').every(part => part && part !== '..' && part !== '.');
}

// Lê o diretório central, sem extrair nada em disco. ZIP64, volumes e criptografia ficam fora do formato aceito.
export async function zipIndex(file: FileHandle): Promise<ZipPage[]> {
  const { size } = await file.stat();
  if (size < 22 || size > MANUAL_LIMIT + 8 * 1024 ** 2) throw new Error('Tamanho do CBZ inválido.');
  const tailSize = Math.min(size, 22 + 65535);
  const tail = await readAt(file, tailSize, size - tailSize);
  let end = tail.length - 22;
  while (end >= 0 && (tail.readUInt32LE(end) !== 0x06054b50 || end + 22 + tail.readUInt16LE(end + 20) !== tail.length)) end--;
  if (end < 0 || tail.readUInt32LE(end + 4) !== 0) throw new Error('Diretório ZIP inválido.');
  const count = tail.readUInt16LE(end + 10), length = tail.readUInt32LE(end + 12), start = tail.readUInt32LE(end + 16);
  if (count !== tail.readUInt16LE(end + 8) || count > 2000 || length > 4 * 1024 ** 2 || start + length !== size - tailSize + end)
    throw new Error('Diretório ZIP inválido.');
  const central = await readAt(file, length, start);
  const pages: ZipPage[] = [];
  let pos = 0, total = 0;
  for (let n = 0; n < count; n++) {
    if (pos + 46 > length || central.readUInt32LE(pos) !== 0x02014b50) throw new Error('Entrada ZIP inválida.');
    const flags = central.readUInt16LE(pos + 8), method = central.readUInt16LE(pos + 10);
    const packed = central.readUInt32LE(pos + 20), bytes = central.readUInt32LE(pos + 24);
    const names = central.readUInt16LE(pos + 28);
    const next = pos + 46 + names + central.readUInt16LE(pos + 30) + central.readUInt16LE(pos + 32);
    const offset = central.readUInt32LE(pos + 42);
    if (next > length || central.readUInt16LE(pos + 34) || (central.readUInt32LE(pos + 38) >>> 28) === 0xa || flags & 0x2041)
      throw new Error('Entrada ZIP não suportada.');
    const name = central.toString('utf8', pos + 46, pos + 46 + names);
    if (!validZipName(name) || name.includes('\ufffd')) throw new Error('Nome dentro do ZIP inválido.');
    total += bytes;
    if (bytes > PAGE_LIMIT || packed > PAGE_LIMIT || total > MANUAL_LIMIT || offset + 30 + packed > start)
      throw new Error('O CBZ ultrapassa o limite de tamanho.');
    if (IMAGE.test(name)) {
      if (!bytes || !packed || (method !== 0 && method !== 8) || (method === 0 && packed !== bytes))
        throw new Error('Compressão da página não suportada.');
      pages.push({ name, flags, method, offset, packed, size: bytes });
      if (pages.length > MAX_PAGES) throw new Error('O manual passa de 500 páginas.');
    }
    pos = next;
  }
  if (pos !== length || !pages.length || new Set(pages.map(p => p.name.toLowerCase())).size !== pages.length)
    throw new Error('O CBZ não contém uma lista válida de páginas.');
  return pages.sort((a, b) => order.compare(a.name, b.name));
}

export async function zipPage(file: FileHandle, page: ZipPage) {
  const header = await readAt(file, 30, page.offset);
  if (header.readUInt32LE(0) !== 0x04034b50 || header.readUInt16LE(6) !== page.flags || header.readUInt16LE(8) !== page.method)
    throw new Error('Cabeçalho ZIP inválido.');
  const nameLength = header.readUInt16LE(26), extra = header.readUInt16LE(28);
  const name = await readAt(file, nameLength, page.offset + 30);
  if (name.toString('utf8') !== page.name) throw new Error('A página diverge do diretório central.');
  const packed = await readAt(file, page.packed, page.offset + 30 + nameLength + extra);
  // Limita a saída real mesmo se o tamanho informado no diretório central for falso.
  const bytes = page.method === 0 ? packed : await inflate(packed, { maxOutputLength: page.size });
  if (bytes.length !== page.size) throw new Error('Tamanho da página inválido.');
  return bytes;
}

export async function inspectManual(file: string, folder: boolean): Promise<ManualIndex> {
  if (folder) {
    const pages: string[] = [];
    for (const e of await fs.readdir(file, { withFileTypes: true }))
      if (IMAGE.test(e.name) && (await realEntry(file, e)).isFile()) pages.push(e.name);
    pages.sort(order.compare);
    if (!pages.length || pages.length > MAX_PAGES) throw new Error('A pasta deve ter entre 1 e 500 imagens.');
    let size = 0;
    for (const name of pages) {
      const stat = await fs.stat(path.join(file, name));
      size += stat.size;
      if (stat.size > PAGE_LIMIT || size > MANUAL_LIMIT) throw new Error('O manual ultrapassa o limite de tamanho.');
    }
    return { kind: 'folder', pages };
  }
  const ext = path.extname(file).toLowerCase();
  if (ext !== '.pdf' && ext !== '.cbz') throw new Error('Escolha uma pasta de imagens, CBZ ou PDF.');
  const handle = await fs.open(file, 'r');
  try {
    if (ext === '.pdf') {
      if ((await readAt(handle, 5, 0)).toString() !== '%PDF-') throw new Error('PDF inválido.');
      return { kind: 'pdf' };
    }
    return { kind: 'zip', pages: await zipIndex(handle) };
  } finally { await handle.close(); }
}

export class RetroManuals {
  private indexes = new Map<string, { stamp: string; index: ManualIndex }>();
  private reads = Promise.resolve();
  constructor(private catalog: CatalogStore) {}

  private game(id: unknown) {
    if (!gameKey(id)) throw new Error('Identificador de jogo inválido.');
    const game = this.catalog.retro.games.find(g => g.id === id);
    if (!game) throw new Error('Jogo não encontrado.');
    return game;
  }

  async choose(win: BrowserWindow, id: unknown, folder: boolean) {
    const game = this.game(id);
    const result = await dialog.showOpenDialog(win, folder ? { title: 'Escolher pasta de páginas', properties: ['openDirectory'] }
      : { title: 'Escolher manual', properties: ['openFile'], filters: [{ name: 'Manuais', extensions: ['pdf', 'cbz'] }] });
    if (result.canceled || !result.filePaths[0]) return;
    const file = await fs.realpath(result.filePaths[0]);
    await inspectManual(file, folder);
    await this.catalog.saveRetroManual(game.id, file);
  }

  private async resolve(id: unknown) {
    const game = this.game(id);
    const chosen = this.catalog.retro.manuals?.[game.id];
    const artDir = this.catalog.retroSystem(game.system).artDir;
    let file = chosen ? await fs.realpath(chosen).catch(() => null) : null;
    const stem = romStem(game.path);
    const unique = !this.catalog.retro.games.some(g => g.id !== game.id && g.system === game.system &&
      romStem(g.path).toLowerCase() === stem.toLowerCase());
    if (!chosen && artDir && unique) {
      const root = await fs.realpath(artDir).catch(() => null);
      if (root) {
        for (const ext of ['.cbz', '.pdf', '']) {
          const found = await fs.realpath(path.join(root, 'manuals', stem + ext)).catch(() => null);
          if (found && inside(root, found)) { file = found; break; }
        }
      }
    }
    if (!file) return null;
    const stat = await fs.stat(file);
    if (!stat.isDirectory() && !stat.isFile()) return null;
    const stamp = file + ':' + stat.mtimeMs + ':' + stat.size;
    const cached = this.indexes.get(game.id);
    const index = cached?.stamp === stamp ? cached.index : await inspectManual(file, stat.isDirectory());
    this.indexes.set(game.id, { stamp, index });
    return { file, index, count: index.kind === 'pdf' ? 0 : index.pages.length, version: stat.mtimeMs, local: !chosen };
  }

  async info(id: unknown) {
    const found = await this.resolve(id);
    return found && { kind: found.index.kind === 'pdf' ? 'pdf' as const : 'pages' as const,
      count: found.count, version: found.version, local: found.local };
  }

  async openPdf(id: unknown) {
    const found = await this.resolve(id);
    if (!found || found.index.kind !== 'pdf' || path.extname(found.file).toLowerCase() !== '.pdf')
      throw new Error('Escolha um manual PDF.');
    if (await shell.openPath(found.file)) throw new Error('Não foi possível abrir o manual.');
  }

  async serve(url: URL) {
    if (url.hostname !== 'manual') return null;
    // Cada página pode ter até 30 MB; processar uma por vez limita o pico de memória.
    const read = this.reads.then(() => this.servePage(url));
    this.reads = read.then(() => {}, () => {});
    return read;
  }

  private async servePage(url: URL) {
    const [, id, n, extra] = url.pathname.split('/');
    if (!gameKey(id) || !/^\d{1,3}$/.test(n ?? '') || extra !== undefined) return new Response(null, { status: 404 });
    try {
      const found = await this.resolve(id);
      const i = Number(n) - 1;
      if (!found || found.index.kind === 'pdf' || i < 0 || i >= found.count) throw new Error();
      let bytes: Buffer;
      if (found.index.kind === 'folder') {
        const page = await fs.realpath(path.join(found.file, found.index.pages[i]));
        if (!inside(found.file, page)) throw new Error();
        bytes = await readLimited(page, PAGE_LIMIT);
      } else {
        const file = await fs.open(found.file, 'r');
        try { bytes = await zipPage(file, found.index.pages[i]); } finally { await file.close(); }
      }
      const { kind } = imageInfo(bytes);
      return new Response(new Uint8Array(bytes), { headers: {
        'Content-Type': 'image/' + (kind === 'jpg' ? 'jpeg' : kind),
        'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache',
      } });
    } catch { return new Response(null, { status: 404 }); }
  }
}
