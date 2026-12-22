import { dialog, type BrowserWindow } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { validSystem, type ConsoleSoundExt } from '../shared/retro';
import type { CatalogStore } from './catalog';
import { noLinks } from './realPath';
import { soundKind } from './soundPacks';

export const CONSOLE_SOUND_LIMIT = 3 * 1024 ** 2;
const mime = { wav: 'audio/wav', ogg: 'audio/ogg', mp3: 'audio/mpeg' };

export function consoleSoundKind(bytes: Uint8Array): ConsoleSoundExt | null {
  return bytes.length > CONSOLE_SOUND_LIMIT ? null : audioHeader(bytes);
}

/** Formato pelos primeiros bytes, sem confiar na extensão. */
export function audioHeader(bytes: Uint8Array): ConsoleSoundExt | null {
  const kind = soundKind(bytes);
  if (kind) return kind;
  if ((bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
      (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) return 'mp3';
  return null;
}

// Limita a leitura mesmo se o arquivo crescer depois de abrir. Não aceita atalhos.
async function readSound(file: string) {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || !await noLinks(file)) throw new Error('Selecione um arquivo de áudio comum.');
  const handle = await fs.open(file, 'r');
  try {
    const { size } = await handle.stat();
    if (size > CONSOLE_SOUND_LIMIT) throw new Error('O som precisa ter até 3 MB.');
    const bytes = Buffer.allocUnsafe(size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== size) throw new Error('O arquivo de áudio mudou durante a leitura.');
    return bytes.subarray(0, offset);
  } finally { await handle.close(); }
}

export class ConsoleSounds {
  private queue = Promise.resolve();
  constructor(private catalog: CatalogStore, private dir: string) {}

  async import(win: BrowserWindow, id: unknown) {
    if (!validSystem(id)) throw new Error('Console inválido.');
    const result = await dialog.showOpenDialog(win, {
      title: 'Som ao entrar no console', properties: ['openFile'],
      filters: [{ name: 'Áudio', extensions: Object.keys(mime) }],
    });
    if (result.canceled || !result.filePaths[0]) return false;
    await this.add(id, result.filePaths[0]);
    return true;
  }

  private change<T>(op: () => Promise<T>) {
    const result = this.queue.then(() => {
      if (this.catalog.snapshot().readOnly) throw new Error('Catálogo somente leitura.');
      return op();
    });
    this.queue = result.then(() => {}, () => {});
    return result;
  }

  add(id: unknown, source: string) {
    if (!validSystem(id)) throw new Error('Console inválido.');
    return this.change(async () => {
      const bytes = await readSound(source);
      const ext = consoleSoundKind(bytes);
      if (!ext || path.extname(source).toLowerCase() !== '.' + ext) throw new Error('Escolha um MP3, WAV ou OGG válido.');
      const parent = path.dirname(this.dir);
      await fs.mkdir(parent, { recursive: true });
      if (!await noLinks(parent)) throw new Error('Pasta de sons inválida.');
      await fs.mkdir(this.dir, { recursive: true });
      if (!await noLinks(this.dir)) throw new Error('Pasta de sons inválida.');
      const previous = this.catalog.retro.consoleSounds?.[id];
      const temp = path.join(this.dir, randomUUID() + '.tmp');
      const dest = this.file(id, ext);
      // A troca atômica preserva a cópia anterior se a escrita falhar. A referência só muda após a cópia.
      try {
        await fs.writeFile(temp, bytes, { flag: 'wx' });
        await fs.rename(temp, dest);
        if (previous !== ext) {
          try { await this.catalog.saveConsoleSound(id, ext); }
          catch (err) {
            await this.discard(dest);
            throw err;
          }
        }
      } finally { await this.discard(temp); }
      if (previous && previous !== ext) await this.discard(this.file(id, previous));
    });
  }

  remove(id: unknown) {
    if (!validSystem(id)) throw new Error('Console inválido.');
    return this.change(async () => {
      const previous = this.catalog.retro.consoleSounds?.[id];
      if (!previous) return;
      // Remover volta ao padrão. Só a cópia do launcher pode ser descartada.
      await this.catalog.saveConsoleSound(id);
      await this.discard(this.file(id, previous));
    });
  }

  private file(id: string, ext: ConsoleSoundExt) { return path.join(this.dir, id + '.' + ext); }

  private async discard(file: string) {
    if (await noLinks(file).catch(() => false)) await fs.unlink(file).catch(() => {});
  }

  async serve(url: URL): Promise<Response> {
    const id = /^\/console\/([a-z\d-]+)$/.exec(url.pathname)?.[1];
    const ext = validSystem(id) ? this.catalog.retro.consoleSounds?.[id] : undefined;
    if (id && ext) {
      const bytes = await readSound(this.file(id, ext)).catch(() => null);
      if (bytes && consoleSoundKind(bytes) === ext) return new Response(new Uint8Array(bytes), {
        // A origem do renderer muda entre dev e app empacotado. Só esta rota de mídia usa CORS.
        headers: { 'content-type': mime[ext], 'cache-control': 'no-store', 'access-control-allow-origin': '*' },
      });
    }
    return new Response(null, { status: 404 });
  }
}
