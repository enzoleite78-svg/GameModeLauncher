// Imagem de fundo das telas do Wii U, do 3DS e do DS (v1.8): escolhida pela pessoa no diálogo do Windows e copiada para o perfil.
import { dialog, type BrowserWindow } from 'electron';
import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ScreenKind } from '../shared/gameplay';
import { imageKind } from './avatar';

const LIMIT = 20 * 1024 ** 2;
const kinds: readonly ScreenKind[] = ['wiiu', '3ds', 'ds'];
const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

export class ScreenArt {
  private names: Partial<Record<ScreenKind, string>> = {};
  constructor(private dir: string) {
    try {
      for (const name of readdirSync(dir)) {
        const m = /^(wiiu|3ds|ds)-[0-9a-f]{8}\.(png|jpg|webp|gif)$/.exec(name);
        if (m) this.names[m[1] as ScreenKind] = name;
      }
    } catch { /* nenhuma escolhida */ }
  }

  url(kind: ScreenKind) { const name = this.names[kind]; return name ? 'gameimg://screen/' + name : ''; }
  get all() { return { wiiu: this.url('wiiu'), '3ds': this.url('3ds'), ds: this.url('ds') }; }

  async choose(win: BrowserWindow, kind: unknown) {
    const k = this.kind(kind);
    const result = await dialog.showOpenDialog(win, { title: 'Escolher imagem de fundo', properties: ['openFile'], filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }] });
    const source = result.filePaths[0];
    if (result.canceled || !source) return this.all;
    const st = await fs.stat(source);
    if (!st.isFile()) throw new Error('Arquivo inválido.');
    if (st.size > LIMIT) throw new Error('A imagem passa de 20 MB.');
    return this.save(k, await fs.readFile(source));
  }
  async save(kind: ScreenKind, bytes: Buffer) {
    const type = imageKind(bytes);
    if (!type) throw new Error('Use uma imagem PNG, JPG, WEBP ou GIF.');
    const name = `${kind}-${randomBytes(4).toString('hex')}.${type}`, file = path.join(this.dir, name);
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(file + '.tmp', bytes, { flush: true });
    await fs.rename(file + '.tmp', file);
    const old = this.names[kind];
    this.names[kind] = name;
    if (old) await fs.rm(path.join(this.dir, old), { force: true }).catch(() => {});
    return this.all;
  }
  /** Volta ao fundo desenhado. Apaga só a cópia do launcher. */
  async clear(kind: unknown) {
    const k = this.kind(kind), old = this.names[k];
    delete this.names[k];
    if (old) await fs.rm(path.join(this.dir, old), { force: true });
    return this.all;
  }
  private kind(kind: unknown) {
    if (!kinds.includes(kind as ScreenKind)) throw new Error('Console inválido.');
    return kind as ScreenKind;
  }

  async serve(url: URL) {
    if (url.hostname !== 'screen') return null;
    const name = url.pathname.slice(1);
    const bytes = Object.values(this.names).includes(name) ? await fs.readFile(path.join(this.dir, name)).catch(() => null) : null;
    return bytes ? new Response(new Uint8Array(bytes), { headers: { 'content-type': TYPES[name.split('.').pop()!], 'access-control-allow-origin': '*' } }) : new Response(null, { status: 404 });
  }
}
