// Avatar próprio: diálogo nativo, até 8 MB, conteúdo conferido pelos bytes mágicos e cópia em userData/avatar/.
import { dialog, type BrowserWindow } from 'electron';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { CatalogStore } from './catalog';

export const AVATAR_LIMIT = 8 * 1024 ** 2;
const TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' } as const;
type Kind = keyof typeof TYPES;

/** Tipo real da imagem pelo cabeçalho, independente da extensão. */
export function imageKind(bytes: Uint8Array): Kind | null {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(1, 4) === 'PNG' && bytes[4] === 0x0d && bytes[5] === 0x0a) return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.length >= 6 && (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a')) return 'gif';
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  return null;
}

export class AvatarStore {
  constructor(private catalog: CatalogStore, private dir: string) {}

  /** Abre o diálogo; null quando o usuário cancela. */
  async import(win: BrowserWindow) {
    const result = await dialog.showOpenDialog(win, {
      title: 'Escolher imagem do avatar', properties: ['openFile'],
      filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }],
    });
    const source = result.filePaths[0];
    if (result.canceled || !source) return null;
    const handle = await fs.open(source, 'r');
    let bytes: Buffer;
    try {
      const st = await handle.stat();
      if (!st.isFile()) throw new Error('Arquivo inválido.');
      if (st.size > AVATAR_LIMIT) throw new Error('A imagem passa de 8 MB.');
      bytes = await handle.readFile();
    } finally {
      await handle.close();
    }
    return this.save(bytes);
  }

  /** PNG desenhado pelo criador de avatares. */
  async create(bytes: unknown) {
    if (!(bytes instanceof Uint8Array) || imageKind(bytes) !== 'png') throw new Error('Use uma imagem PNG.');
    return this.save(Buffer.from(bytes));
  }

  async save(bytes: Buffer) {
    if (bytes.length > AVATAR_LIMIT) throw new Error('A imagem passa de 8 MB.');
    const kind = imageKind(bytes);
    if (!kind) throw new Error('Use uma imagem PNG, JPG, WEBP ou GIF.');
    const name = `avatar-${randomBytes(4).toString('hex')}.${kind}`;
    await fs.mkdir(this.dir, { recursive: true });
    const tmp = path.join(this.dir, name + '.tmp');
    await fs.writeFile(tmp, bytes, { flush: true });
    await fs.rename(tmp, path.join(this.dir, name));
    const previous = this.catalog.customAvatar;
    try {
      await this.catalog.saveCustomAvatar(name);
    } catch (err) {
      await fs.rm(path.join(this.dir, name), { force: true });
      throw err;
    }
    if (previous && previous !== name) await fs.rm(path.join(this.dir, previous), { force: true }).catch(() => {});
    return name;
  }

  /** gameimg://avatar/custom */
  async serve(url: URL): Promise<Response | null> {
    if (url.hostname !== 'avatar' || url.pathname !== '/custom') return null;
    const name = this.catalog.customAvatar;
    if (!name) return new Response(null, { status: 404 });
    try {
      const bytes = await fs.readFile(path.join(this.dir, name));
      const kind = imageKind(bytes);
      if (!kind) return new Response(null, { status: 415 });
      return new Response(new Uint8Array(bytes), { headers: { 'content-type': TYPES[kind], 'cache-control': 'no-store' } });
    } catch {
      return new Response(null, { status: 404 });
    }
  }
}
