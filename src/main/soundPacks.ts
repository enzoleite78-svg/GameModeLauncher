// Sound packs do usuário: pasta com move/select/back/open/launch/capture/mode em .wav ou .ogg (até 1 MB cada),
// conferidos pelos bytes mágicos e copiados para userData/sounds/<pack>/.
import { dialog, type BrowserWindow } from 'electron';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { packId, packSounds, type PackSound, type SoundPack } from '../shared/settings';
import type { CatalogStore } from './catalog';

export const SOUND_LIMIT = 1024 ** 2;

export function soundKind(bytes: Uint8Array): 'wav' | 'ogg' | null {
  const ascii = (a: number, b: number) => String.fromCharCode(...bytes.subarray(a, b));
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return 'wav';
  if (bytes.length >= 4 && ascii(0, 4) === 'OggS') return 'ogg';
  return null;
}

export class SoundPacks {
  constructor(private catalog: CatalogStore, private dir: string) {}

  async import(win: BrowserWindow) {
    const result = await dialog.showOpenDialog(win, { title: 'Pasta do sound pack', properties: ['openDirectory'] });
    const source = result.filePaths[0];
    if (result.canceled || !source) return null;
    return this.add(source, path.basename(source));
  }

  /** Lê só os nomes fixos; som inválido ou grande demais recusa o pack inteiro. */
  async add(source: string, rawName: string): Promise<SoundPack> {
    if (this.catalog.soundPacks.length >= 20) throw new Error('Limite de 20 packs.');
    const entries = new Map((await fs.readdir(source)).map(n => [n.toLowerCase(), n]));
    const found: { name: PackSound; bytes: Buffer; kind: 'wav' | 'ogg' }[] = [];
    for (const name of packSounds) {
      const file = entries.get(name + '.wav') ?? entries.get(name + '.ogg');
      if (!file) continue;
      const full = path.join(source, file);
      const st = await fs.lstat(full);
      if (!st.isFile()) continue;
      if (st.size > SOUND_LIMIT) throw new Error(`${file} passa de 1 MB.`);
      const bytes = await fs.readFile(full);
      const kind = soundKind(bytes);
      if (!kind || !file.toLowerCase().endsWith('.' + kind)) throw new Error(`${file} não é um .wav ou .ogg válido.`);
      found.push({ name, bytes, kind });
    }
    if (!found.length) throw new Error('Nenhum som com os nomes esperados (move, select, back, open, launch, capture, mode).');
    const id = 'user-' + randomBytes(4).toString('hex');
    const target = path.join(this.dir, id);
    await fs.mkdir(target, { recursive: true });
    try {
      for (const s of found) await fs.writeFile(path.join(target, `${s.name}.${s.kind}`), s.bytes);
      const name = [...rawName].filter(c => c.charCodeAt(0) >= 32).join('').trim().slice(0, 60) || 'Meu pack';
      const pack = { id, name, sounds: found.map(s => s.name) };
      await this.catalog.saveSoundPacks([...this.catalog.soundPacks, pack]);
      return pack;
    } catch (err) {
      await fs.rm(target, { recursive: true, force: true });
      throw err;
    }
  }

  async remove(id: unknown) {
    if (!packId(id) || !id.startsWith('user-')) throw new Error('Pack inválido.');
    await this.catalog.saveSoundPacks(this.catalog.soundPacks.filter(p => p.id !== id));
    await fs.rm(path.join(this.dir, id), { recursive: true, force: true });
    return this.catalog.settings;
  }

  async file(id: string, name: string) {
    const pack = this.catalog.soundPacks.find(p => p.id === id);
    if (!pack || !(packSounds as readonly string[]).includes(name) || !pack.sounds.includes(name as PackSound)) return null;
    for (const ext of ['wav', 'ogg'] as const) {
      const bytes = await fs.readFile(path.join(this.dir, id, `${name}.${ext}`)).catch(() => null);
      if (bytes && soundKind(bytes) === ext) return { bytes, type: ext === 'wav' ? 'audio/wav' : 'audio/ogg' };
    }
    return null;
  }

  /** gameimg://sound/<pack>/<som> */
  async serve(url: URL): Promise<Response | null> {
    if (url.hostname !== 'sound') return null;
    const [, id, name] = url.pathname.split('/');
    const found = await this.file(id ?? '', name ?? '');
    return found ? new Response(new Uint8Array(found.bytes), { headers: { 'content-type': found.type } })
      : new Response(null, { status: 404 });
  }
}
