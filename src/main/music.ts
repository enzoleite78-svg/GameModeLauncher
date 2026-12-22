// Música de fundo do modo PC (v1.3): um arquivo do usuário copiado para userData/sounds/musica.<ext>.
// O arquivo é lido em pedaços; nada é carregado inteiro na memória.
import { dialog, type BrowserWindow } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { MusicTrack } from '../shared/settings';
import type { CatalogStore } from './catalog';
import { audioHeader } from './consoleSounds';
import { noLinks } from './realPath';

export const MUSIC_LIMIT = 60 * 1024 ** 2;
const CHUNK = 1024 ** 2;
const mime = { wav: 'audio/wav', ogg: 'audio/ogg', mp3: 'audio/mpeg' };

export class Music {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private catalog: CatalogStore, private dir: string) {}

  async import(win: BrowserWindow) {
    const result = await dialog.showOpenDialog(win, { title: 'Música de fundo', properties: ['openFile'],
      filters: [{ name: 'Áudio (MP3, OGG, WAV)', extensions: Object.keys(mime) }] });
    const source = result.filePaths[0];
    return result.canceled || !source ? null : this.add(source);
  }

  private change<T>(op: () => Promise<T>) {
    const run = this.queue.then(() => {
      if (this.catalog.snapshot().readOnly) throw new Error('Catálogo somente leitura.');
      return op();
    });
    this.queue = run.catch(() => {});
    return run;
  }

  private file(track: MusicTrack) { return path.join(this.dir, `musica-${track.id}.${track.ext}`); }

  add(source: string): Promise<MusicTrack> {
    return this.change(async () => {
      const stat = await fs.lstat(source);
      if (!stat.isFile() || !await noLinks(source)) throw new Error('Selecione um arquivo de áudio comum.');
      if (stat.size > MUSIC_LIMIT) throw new Error('A música precisa ter até 60 MB.');
      const handle = await fs.open(source, 'r');
      const head = Buffer.alloc(16);
      try { await handle.read(head, 0, 16, 0); } finally { await handle.close(); }
      const ext = audioHeader(head);
      if (!ext || path.extname(source).toLowerCase() !== '.' + ext) throw new Error('Escolha um MP3, OGG ou WAV válido.');
      await fs.mkdir(this.dir, { recursive: true });
      if (!await noLinks(this.dir)) throw new Error('Pasta de sons inválida.');
      const name = [...path.basename(source, path.extname(source))].filter(c => c.charCodeAt(0) >= 32).join('').trim().slice(0, 120) || 'Música';
      const track: MusicTrack = { id: randomUUID().slice(0, 8), ext, name };
      const previous = this.catalog.music;
      try {
        await fs.copyFile(source, this.file(track), fs.constants.COPYFILE_EXCL);
        await this.catalog.saveMusic(track);
      } catch (err) { await this.discard(track); throw err; }
      if (previous) await this.discard(previous);
      return track;
    });
  }

  remove() {
    return this.change(async () => {
      const previous = this.catalog.music;
      if (!previous) return;
      await this.catalog.saveMusic(null);
      await this.discard(previous);
    });
  }

  // Só a cópia feita pelo launcher é apagada. O arquivo original do usuário nunca muda.
  private async discard(track: MusicTrack) {
    const file = this.file(track);
    if (await noLinks(file).catch(() => false)) await fs.unlink(file).catch(() => {});
  }

  async serve(url: URL, range: string | null): Promise<Response | null> {
    const id = /^\/music\/([0-9a-f]{8})$/.exec(url.pathname)?.[1];
    if (url.hostname !== 'sound' || !id) return null;
    const track = this.catalog.music;
    const missing = new Response(null, { status: 404 });
    if (!track || track.id !== id || !await noLinks(this.file(track)).catch(() => false)) return missing;
    const handle = await fs.open(this.file(track), 'r').catch(() => null);
    if (!handle) return missing;
    try {
      const { size } = await handle.stat();
      const asked = /^bytes=(\d+)-(\d*)$/.exec(range ?? '');
      const start = asked ? Number(asked[1]) : 0;
      if (!size || size > MUSIC_LIMIT) return missing;
      if (start >= size) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
      const end = Math.min(asked?.[2] ? Number(asked[2]) : size - 1, size - 1, start + CHUNK - 1);
      const bytes = Buffer.alloc(Math.max(0, end - start + 1));
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, start);
      // O player do Chromium pede o restante ao receber uma resposta parcial.
      return new Response(new Uint8Array(bytes.subarray(0, bytesRead)), { status: 206, headers: { 'content-type': mime[track.ext],
        'content-length': String(bytesRead), 'content-range': `bytes ${start}-${start + bytesRead - 1}/${size}`, 'accept-ranges': 'bytes',
        'cache-control': 'no-store', 'access-control-allow-origin': '*' } });
    } finally { await handle.close(); }
  }
}
