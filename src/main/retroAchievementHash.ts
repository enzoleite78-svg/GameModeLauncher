import fs from 'node:fs/promises';
import path from 'node:path';
import { noLinks } from './realPath';
import { createHash } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import type { RetroGame } from '../shared/retro';

// IDs oficiais e formatos de cartucho aceitos. Listas, discos e arquivos compactados não entram na identificação.
// https://docs.retroachievements.org/guidelines/content/working-with-the-right-rom
export const RA_CARTS: Readonly<Record<string, { id: number; extensions: readonly string[] }>> = {
  md: { id: 1, extensions: ['.md', '.gen', '.smd', '.bin'] },
  n64: { id: 2, extensions: ['.z64', '.v64', '.n64'] },
  snes: { id: 3, extensions: ['.sfc', '.smc'] },
  gb: { id: 4, extensions: ['.gb'] },
  gba: { id: 5, extensions: ['.gba'] },
  gbc: { id: 6, extensions: ['.gbc'] },
  nes: { id: 7, extensions: ['.nes', '.unf'] },
  pce: { id: 8, extensions: ['.pce'] },
  sms: { id: 11, extensions: ['.sms'] },
  nds: { id: 18, extensions: ['.nds'] },
};
const HASH_LIMIT = 64 * 1024 ** 2;
export const validRaHash = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{32}$/i.test(value);
export const isRaDisc = (game: RetroGame) => game.kind === 'rom' &&
  (['gc', 'wii', 'wiiu', 'ps1', 'ps2', 'ps3', 'psp', 'xbox', 'x360', 'saturn', 'dc'].includes(game.system) ||
    /\.(cue|m3u|chd|iso|gdi|cso|pbp|fds)$/i.test(game.path));

function revision(s: Awaited<ReturnType<fs.FileHandle['stat']>>) {
  return [s.dev, s.ino, s.size, s.mtimeMs, s.ctimeMs].join('/');
}

// MD5 é o identificador de conteúdo do protocolo. Os blocos limitam memória e cedem a fila entre leituras.
// https://docs.retroachievements.org/developer-docs/game-identification
// https://github.com/RetroAchievements/rcheevos/blob/master/src/rhash/hash_rom.c
async function digest(file: string, system: string, idle: () => Promise<void>, expected: string) {
  await idle();
  if (!await noLinks(file)) return null;
  const fd = await fs.open(file, 'r');
  try {
    const st = await fd.stat();
    if (!st.isFile() || revision(st) !== expected || !st.size) return null;
    const size = st.size;
    const head = Buffer.alloc(512);
    const buffer = Buffer.alloc(256 * 1024);
    const md5 = createHash('md5');

    async function read(out: Buffer, pos: number, bytes: number) {
      let done = 0;
      while (done < bytes) {
        const { bytesRead } = await fd.read(out, done, bytes - done, pos + done);
        if (!bytesRead) break;
        done += bytesRead;
      }
      return done;
    }
    const headerSize = Math.min(head.length, size);
    if (await read(head, 0, headerSize) !== headerSize) return null;
    if (head.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4]))) return null;

    async function add(start: number, bytes: number, swap = 0) {
      if (start + bytes > size) return false;
      for (let pos = 0; pos < bytes; pos += buffer.length) {
        await idle();
        const count = Math.min(buffer.length, bytes - pos);
        if (await read(buffer, start + pos, count) !== count) return false;
        const data = buffer.subarray(0, count);
        if (swap === 2) data.swap16();
        if (swap === 4) data.swap32();
        md5.update(data);
        await wait(1);
      }
      return true;
    }

    if (system === 'nds') {
      // DS combina quatro trechos. O prefixo SuperCard não integra os offsets internos da imagem.
      let base = 0;
      if (size < 512) return null;
      if (head.readUInt32BE(0) === 0x2e0000ea && head.readUInt32BE(0xb0) === 0x44469600) {
        base = 512;
        if (await read(head, base, 512) !== 512) return null;
      }
      const arm9 = head.readUInt32LE(0x20), size9 = head.readUInt32LE(0x2c);
      const arm7 = head.readUInt32LE(0x30), size7 = head.readUInt32LE(0x3c);
      const icon = head.readUInt32LE(0x68) + base;
      if (!(size9 + size7) || size9 + size7 > 16 * 1024 ** 2) return null;
      md5.update(head.subarray(0, 0x160));
      if (!await add(arm9 + base, size9) || !await add(arm7 + base, size7)) return null;
      const banner = Buffer.alloc(0xa00);
      // O rcheevos completa com zeros quando o banner de um homebrew termina antes de 0xA00.
      if (icon < size && await read(banner, icon, Math.min(banner.length, size - icon)) !== Math.min(banner.length, size - icon)) return null;
      md5.update(banner);
    } else {
      let start = 0, swap = 0;
      if (system === 'nes' && head.readUInt32BE() === 0x4e45531a) start = 16;
      if (system === 'snes' && size % 8192 === 512) start = 512;
      if (system === 'pce' && (size & 512)) start = 512;
      if (system === 'n64') {
        const order = head.readUInt32BE();
        if (order === 0x37804012) swap = 2;
        else if (order === 0x40123780) swap = 4;
        else if (order !== 0x80371240) return null;
        if (size < 4 || size % 4) return null;
      }
      const length = Math.min(size, HASH_LIMIT) - start;
      if (length <= 0 || !await add(start, length, swap)) return null;
    }
    return revision(await fd.stat()) === expected && revision(await fs.stat(file)) === expected ? md5.digest('hex') : null;
  } finally { await fd.close(); }
}

// Serializa os cálculos e segura só os resultados recentes. Alterar o arquivo invalida o carimbo.
export class RetroAchievementHashes {
  private queue = Promise.resolve();
  private files = new Map<string, Promise<string | null>>();

  constructor(private playing: () => boolean = () => false) {}

  async get(game: RetroGame) {
    if (game.kind !== 'rom' || game.missing || !RA_CARTS[game.system]?.extensions.includes(path.extname(game.path).toLowerCase())) return null;
    const stat = await fs.lstat(game.path).catch(() => null);
    if (!stat?.isFile()) return null;
    const stamp = revision(stat);
    const key = JSON.stringify([game.system, game.path, stamp]);
    const existing = this.files.get(key);
    if (existing) return existing;
    const work = this.queue.then(() => digest(game.path, game.system, async () => {
      while (this.playing()) await wait(100);
    }, stamp)).catch(() => null);
    this.queue = work.then(() => {});
    this.files.set(key, work);
    if (this.files.size > 512) this.files.delete(this.files.keys().next().value!);
    return work;
  }
}
