// Vídeo e foto de fundo da Biblioteca: arquivos da pessoa, lidos do lugar onde já estão. O launcher nunca copia, muda nem apaga
// esses arquivos. O caminho fica só em userData (library-video.json e library-photo.json), fora do catálogo e da conta;
// a interface recebe um código.
import { dialog, type BrowserWindow } from 'electron';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { LibraryFile } from '../shared/libraryBackground';
import { readJson, writeJson } from './jsonFile';
import { noLinks } from './realPath';

const CHUNK = 4 * 1024 ** 2;
/** Uma foto de celular ou câmera cabe com folga. Acima disso, abrir a imagem gastaria memória demais. */
export const PHOTO_BYTES = 60 * 1024 ** 2, PHOTO_PIXELS = 120e6;
interface Saved { id: string; path: string; name: string }

/** Todo MP4 começa com uma caixa `ftyp`. Se o Windows só trocou a extensão, ela não está lá. */
export const mp4Header = (b: Uint8Array) => b.length >= 12 && String.fromCharCode(...b.subarray(4, 8)) === 'ftyp';

/** Tipo e tamanho de uma foto, lidos do próprio conteúdo. null = não é uma imagem que o launcher abre. */
export function photoInfo(bytes: Uint8Array): { type: string; width: number; height: number } | null {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length), text = (at: number, size: number) => b.toString('latin1', at, at + size);
  const info = (type: string, width: number, height: number) => width > 0 && height > 0 ? { type: 'image/' + type, width, height } : null;
  if (b.length < 30) return null;
  if (b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return text(12, 4) === 'IHDR' ? info('png', b.readUInt32BE(16), b.readUInt32BE(20)) : null;
  if (/^GIF8[79]a/.test(text(0, 6))) return info('gif', b.readUInt16LE(6), b.readUInt16LE(8));
  if (text(0, 2) === 'BM') return b.readUInt32LE(14) >= 40 ? info('bmp', Math.abs(b.readInt32LE(18)), Math.abs(b.readInt32LE(22))) : null;
  if (text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') {
    const kind = text(12, 4);
    if (kind === 'VP8X') return info('webp', b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1);
    if (kind === 'VP8 ') return info('webp', b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff);
    if (kind === 'VP8L') { const n = b.readUInt32LE(21); return info('webp', (n & 0x3fff) + 1, (n >>> 14 & 0x3fff) + 1); }
    return null;
  }
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  // JPEG: anda de bloco em bloco até o que diz o tamanho.
  for (let at = 2; at + 9 < b.length;) {
    if (b[at] !== 0xff) return null;
    const mark = b[at + 1];
    if (mark === 0xff) { at++; continue; }
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return info('jpeg', b.readUInt16BE(at + 7), b.readUInt16BE(at + 5));
    if (mark === 0xd9 || mark === 0xda) return null;
    at += 2 + (mark === 0x01 || mark >= 0xd0 && mark <= 0xd7 ? 0 : b.readUInt16BE(at + 2));
  }
  return null;
}

/** Trecho pedido pelo player. null = fora do arquivo. */
export function videoRange(header: string | null, size: number, limit = CHUNK): { start: number; end: number } | null {
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(header ?? '') ?? [];
  let start = 0, end = size - 1;
  if (from) { start = Number(from); if (to) end = Math.min(end, Number(to)); }
  else if (to) start = Math.max(0, size - Number(to));
  if (!size || start > end || !Number.isSafeInteger(start)) return null;
  return { start, end: Math.min(end, start + limit - 1) };
}

/** O que muda entre o vídeo e a foto. */
interface Kind {
  ending: RegExp; title: string; filter: { name: string; extensions: string[] }; fallback: string;
  wrongType: string; notPlain: string; blocked: string;
  /** Lê o conteúdo e explica o problema, se houver. */
  check: (handle: fs.FileHandle) => Promise<void>;
}

class OwnFile {
  protected saved: Saved | null;
  constructor(private file: string, private kind: Kind, private locked: () => boolean) {
    const v = readJson<Saved>(file);
    const valid = !!v && typeof v === 'object' && /^[0-9a-f]{16}$/.test(v.id) &&
      typeof v.path === 'string' && path.isAbsolute(v.path) && kind.ending.test(v.path) && typeof v.name === 'string' && v.name.length > 0 && v.name.length <= 120;
    this.saved = valid ? v : null;
  }

  async choose(win: BrowserWindow) {
    const result = await dialog.showOpenDialog(win, { title: this.kind.title, properties: ['openFile'], filters: [this.kind.filter] });
    const source = result.filePaths[0];
    return result.canceled || !source ? null : this.add(source);
  }

  async add(source: string): Promise<LibraryFile> {
    if (this.locked()) throw new Error('Catálogo somente leitura.');
    if (!path.isAbsolute(source) || !this.kind.ending.test(source)) throw new Error(this.kind.wrongType);
    const stat = await fs.lstat(source).catch(() => null);
    if (!stat?.isFile() || !await noLinks(source).catch(() => false)) throw new Error(this.kind.notPlain);
    const handle = await fs.open(source, 'r').catch(() => { throw new Error(this.kind.blocked); });
    try { await this.kind.check(handle); } finally { await handle.close(); }
    const name = [...path.basename(source, path.extname(source))].filter(c => c.charCodeAt(0) >= 32).join('').trim().slice(0, 120) || this.kind.fallback;
    const saved: Saved = { id: randomBytes(8).toString('hex'), path: path.resolve(source), name };
    writeJson(this.file, saved);
    this.saved = saved;
    return { id: saved.id, name };
  }

  protected async there() {
    return !!this.saved && !!(await fs.lstat(this.saved.path).catch(() => null))?.isFile();
  }

  async current(): Promise<LibraryFile | null> {
    if (!this.saved) return null;
    const { id, name } = this.saved;
    return await this.there() ? { id, name } : { id, name, missing: true };
  }
}

const missing = () => new Response(null, { status: 404 });

export class LibraryVideos extends OwnFile {
  constructor(file: string, locked: () => boolean = () => false) {
    super(file, { ending: /\.(mp4|m4v)$/i, title: 'Vídeo de fundo da Biblioteca', filter: { name: 'Vídeo MP4', extensions: ['mp4', 'm4v'] }, fallback: 'Meu vídeo',
      wrongType: 'Escolha um vídeo MP4.', notPlain: 'Escolha um arquivo de vídeo comum, não um atalho.',
      blocked: 'O Windows não deixou abrir este vídeo. Confira se outro programa está usando o arquivo.',
      check: async handle => {
        const head = Buffer.alloc(12);
        await handle.read(head, 0, 12, 0);
        if (!mp4Header(head)) throw new Error('Este arquivo não é um MP4 de verdade. Converta o vídeo para MP4 e escolha de novo.');
      } }, locked);
  }

  /** gameimg://sound/video/<código>, em pedaços: nada é carregado inteiro na memória. */
  async serve(url: URL, range: string | null): Promise<Response | null> {
    if (url.hostname !== 'sound' || !url.pathname.startsWith('/video/')) return null;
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

/** Lê a foto inteira, já com o tipo e o tamanho conferidos. */
async function readPhoto(handle: fs.FileHandle) {
  if ((await handle.stat()).size > PHOTO_BYTES) throw new Error('Esta foto passa de 60 MB. Escolha uma menor.');
  const bytes = await handle.readFile(), info = photoInfo(bytes);
  if (!info) throw new Error('Este arquivo não é uma foto que o launcher abre. Escolha uma imagem JPG, PNG, WebP, BMP ou GIF.');
  if (info.width * info.height > PHOTO_PIXELS) throw new Error('Esta foto é grande demais para o fundo. Escolha uma de até 120 megapixels.');
  return { bytes, type: info.type };
}

export class LibraryPhotos extends OwnFile {
  constructor(file: string, locked: () => boolean = () => false) {
    super(file, { ending: /\.(jpe?g|jfif|png|webp|bmp|gif)$/i, title: 'Foto de fundo da Biblioteca', filter: { name: 'Fotos e imagens', extensions: ['jpg', 'jpeg', 'jfif', 'png', 'webp', 'bmp', 'gif'] },
      fallback: 'Minha foto', wrongType: 'Escolha uma imagem JPG, PNG, WebP, BMP ou GIF.', notPlain: 'Escolha um arquivo de foto comum, não um atalho.',
      blocked: 'O Windows não deixou abrir esta foto. Confira se outro programa está usando o arquivo.', check: async handle => { await readPhoto(handle); } }, locked);
  }

  /** gameimg://library/photo/<código>. O conteúdo é conferido de novo: o arquivo pode ter mudado desde a escolha. */
  async serve(url: URL): Promise<Response | null> {
    if (url.hostname !== 'library') return null;
    const saved = this.saved;
    if (!saved || url.pathname !== '/photo/' + saved.id || !await this.there()) return missing();
    const handle = await fs.open(saved.path, 'r').catch(() => null);
    if (!handle) return missing();
    try {
      const { bytes, type } = await readPhoto(handle);
      return new Response(new Uint8Array(bytes), { headers: { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
    } catch { return new Response(null, { status: 415 }); } finally { await handle.close(); }
  }
}
