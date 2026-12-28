// Vídeo de fundo da Biblioteca: um MP4 da pessoa, lido do lugar onde ele já está. O launcher nunca copia, muda nem apaga
// esse arquivo. O caminho fica só em userData/library-video.json, fora do catálogo e da conta; a interface recebe um código.
import { dialog, type BrowserWindow } from 'electron';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { LibraryVideo } from '../shared/libraryBackground';
import { readJson, writeJson } from './jsonFile';
import { noLinks } from './realPath';

const CHUNK = 4 * 1024 ** 2;
const VIDEO = /\.(mp4|m4v)$/i;
interface Saved { id: string; path: string; name: string }

const valid = (v: Saved | null): v is Saved => !!v && typeof v === 'object' && /^[0-9a-f]{16}$/.test(v.id) &&
  typeof v.path === 'string' && path.isAbsolute(v.path) && VIDEO.test(v.path) && typeof v.name === 'string' && v.name.length > 0 && v.name.length <= 120;

/** Todo MP4 começa com uma caixa `ftyp`. Se o Windows só trocou a extensão, ela não está lá. */
export const mp4Header = (b: Uint8Array) => b.length >= 12 && String.fromCharCode(...b.subarray(4, 8)) === 'ftyp';

/** Trecho pedido pelo player. null = fora do arquivo. */
export function videoRange(header: string | null, size: number, limit = CHUNK): { start: number; end: number } | null {
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(header ?? '') ?? [];
  let start = 0, end = size - 1;
  if (from) { start = Number(from); if (to) end = Math.min(end, Number(to)); }
  else if (to) start = Math.max(0, size - Number(to));
  if (!size || start > end || !Number.isSafeInteger(start)) return null;
  return { start, end: Math.min(end, start + limit - 1) };
}

export class LibraryVideos {
  private saved: Saved | null;
  constructor(private file: string, private locked: () => boolean = () => false) {
    const v = readJson<Saved>(file);
    this.saved = valid(v) ? v : null;
  }

  async choose(win: BrowserWindow) {
    const result = await dialog.showOpenDialog(win, { title: 'Vídeo de fundo da Biblioteca', properties: ['openFile'],
      filters: [{ name: 'Vídeo MP4', extensions: ['mp4', 'm4v'] }] });
    const source = result.filePaths[0];
    return result.canceled || !source ? null : this.add(source);
  }

  async add(source: string): Promise<LibraryVideo> {
    if (this.locked()) throw new Error('Catálogo somente leitura.');
    if (!path.isAbsolute(source) || !VIDEO.test(source)) throw new Error('Escolha um vídeo MP4.');
    const stat = await fs.lstat(source).catch(() => null);
    if (!stat?.isFile() || !await noLinks(source).catch(() => false)) throw new Error('Escolha um arquivo de vídeo comum, não um atalho.');
    const handle = await fs.open(source, 'r').catch(() => { throw new Error('O Windows não deixou abrir este vídeo. Confira se outro programa está usando o arquivo.'); });
    const head = Buffer.alloc(12);
    try { await handle.read(head, 0, 12, 0); } finally { await handle.close(); }
    if (!mp4Header(head)) throw new Error('Este arquivo não é um MP4 de verdade. Converta o vídeo para MP4 e escolha de novo.');
    const name = [...path.basename(source, path.extname(source))].filter(c => c.charCodeAt(0) >= 32).join('').trim().slice(0, 120) || 'Meu vídeo';
    const saved: Saved = { id: randomBytes(8).toString('hex'), path: path.resolve(source), name };
    writeJson(this.file, saved);
    this.saved = saved;
    return { id: saved.id, name };
  }

  private async there() {
    return !!this.saved && !!(await fs.lstat(this.saved.path).catch(() => null))?.isFile();
  }

  async current(): Promise<LibraryVideo | null> {
    if (!this.saved) return null;
    const { id, name } = this.saved;
    return await this.there() ? { id, name } : { id, name, missing: true };
  }

  /** gameimg://sound/video/<código>, em pedaços: nada é carregado inteiro na memória. */
  async serve(url: URL, range: string | null): Promise<Response | null> {
    if (url.hostname !== 'sound' || !url.pathname.startsWith('/video/')) return null;
    const missing = () => new Response(null, { status: 404 });
    const saved = this.saved;
    if (!saved || url.pathname !== '/video/' + saved.id || !await this.there()) return missing();
    const handle = await fs.open(saved.path, 'r').catch(() => null);
    if (!handle) return missing();
    try {
      const { size } = await handle.stat();
      const part = videoRange(range, size);
      if (!part) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
      const bytes = Buffer.allocUnsafe(part.end - part.start + 1);
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, part.start);
      if (!bytesRead) return missing();
      // O player do Chromium pede o restante ao receber uma resposta parcial.
      return new Response(new Uint8Array(bytes.buffer, bytes.byteOffset, bytesRead), { status: 206, headers: { 'content-type': 'video/mp4',
        'content-length': String(bytesRead), 'content-range': `bytes ${part.start}-${part.start + bytesRead - 1}/${size}`, 'accept-ranges': 'bytes',
        'cache-control': 'no-store' } });
    } catch { return missing(); } finally { await handle.close(); }
  }
}
