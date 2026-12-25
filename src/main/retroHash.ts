import fs from 'node:fs/promises';
import path from 'node:path';
import { noLinks } from './realPath';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import type { RetroGame } from '../shared/retro';
import type { RetroDigest, RetroDigests } from '../shared/retroVersions';
import { references } from './retroScan';
import { readLimited } from './retroArt';

const LIMIT = 512 * 1024 ** 2;
const LIST = /\.(cue|m3u|gdi)$/i;
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let x = i;
  for (let bit = 0; bit < 8; bit++) x = (x & 1 ? 0xedb88320 : 0) ^ (x >>> 1);
  return x >>> 0;
});

interface CachedDigest { size: number; mtime: number; digest: RetroDigest | null }
interface Source { stamp: string; file: string | null }
interface Saved { version: 1; files: Record<string, CachedDigest>; sources: Record<string, Source> }

// Para listas de discos, segue a primeira entrada catalogada até a primeira faixa real.
export async function firstHashFile(g: RetroGame) {
  let file = g.path;
  const visited = new Set<string>();
  const known = new Map(g.files.map(f => [f.toLowerCase(), f]));
  while (LIST.test(file)) {
    const key = file.toLowerCase();
    if (visited.has(key) || visited.size >= 8) return null;
    visited.add(key);
    if (!await noLinks(file)) return null;
    const firstRef = (await references(file))[0];
    const first = firstRef && known.get(firstRef.toLowerCase());
    if (!first) return null;
    file = first;
  }
  return file;
}

export class RetroHashes {
  private cache: Saved = { version: 1, files: {}, sources: {} };
  private loaded?: Promise<void>;
  private queue = Promise.resolve();
  private tasks = new Map<string, Promise<RetroDigest | null>>();
  private known: RetroDigests = {};
  private dirty = false;
  /** Muda junto com `snapshot`, que é sempre o mesmo objeto. */
  revision = 0;

  constructor(private file: string, private playing: () => boolean, private changed: () => void = () => {}) {}

  get snapshot() { return this.known; }

  private load() {
    return this.loaded ??= readLimited(this.file, 32 * 1024 ** 2).then(bytes => {
      const saved = JSON.parse(bytes.toString()) as Saved;
      if (saved?.version === 1 && saved.sources && saved.files) this.cache = saved;
    }).catch(() => {});
  }

  private async persist() {
    if (!this.dirty) return;
    const tmp = this.file + '.' + randomUUID() + '.tmp';
    try {
      await fs.writeFile(tmp, JSON.stringify(this.cache), { flag: 'wx' });
      await fs.rename(tmp, this.file);
      this.dirty = false;
    } finally { await fs.unlink(tmp).catch(() => {}); }
  }

  private async idle() {
    while (this.playing()) await wait(80);
  }

  scan(games: RetroGame[]) {
    // Mantém apenas o próximo jogo de cada console na fila, para a busca sob demanda entrar entre eles.
    void (async () => {
      for (const game of games) await this.get(game);
      const run = this.queue.then(() => this.persist());
      this.queue = run.catch(() => {});
      await run;
    })().catch(() => {});
  }

  get(game: RetroGame): Promise<RetroDigest | null> {
    if (game.missing || game.kind !== 'rom') return Promise.resolve(null);
    const key = game.id + ':' + game.path + ':' + game.size + ':' + game.mtime;
    const existing = this.tasks.get(key);
    if (existing) return existing;
    const work = this.queue.then(async () => {
      await this.load();
      await this.idle();
      const result = await this.digest(game).catch(() => null);
      const previous = this.known[game.id];
      if (JSON.stringify(result ?? undefined) !== JSON.stringify(previous)) {
        if (result) this.known[game.id] = result;
        else delete this.known[game.id];
        this.revision++;
        this.changed();
      }
      return result;
    }).finally(() => this.tasks.delete(key));
    this.queue = work.then(() => {}, () => {});
    this.tasks.set(key, work);
    return work;
  }

  // A consulta sob demanda também persiste, sem regravar quando o resultado veio do cache.
  async identify(game: RetroGame) {
    const result = await this.get(game);
    const run = this.queue.then(() => this.persist());
    this.queue = run.catch(() => {});
    await run.catch(() => {});
    return result;
  }

  async drain() { await this.queue; await this.persist(); }

  private async digest(game: RetroGame) {
    let file: string | null = game.path;
    if (LIST.test(game.path)) {
      // O mtime agregado do scanner pode pertencer a outra faixa. Carimba cada descritor separadamente.
      const descriptors = await Promise.all(game.files.filter(f => LIST.test(f)).map(async f => {
        const st = await fs.stat(f).catch(() => null);
        return [f, st?.size, st?.mtimeMs];
      }));
      const stamp = JSON.stringify([game.files, descriptors]);
      const previous = this.cache.sources[game.path];
      if (previous?.stamp === stamp && (previous.file === null || game.files.includes(previous.file))) file = previous.file;
      else {
        file = await firstHashFile(game);
        this.cache.sources[game.path] = { stamp, file };
        this.dirty = true;
      }
    }
    if (!file || !game.files.includes(file) || LIST.test(file)) return null;
    if (!await noLinks(file)) return null; // junction fora da origem não vira identificação
    const st = await fs.stat(file);
    if (!st.isFile()) return null;
    const previous = this.cache.files[file];
    if (previous?.size === st.size && previous.mtime === st.mtimeMs && (previous.digest === null ? st.size > LIMIT :
      previous.digest?.size === st.size && /^[a-f0-9]{8}$/.test(previous.digest.crc) &&
      /^[a-f0-9]{32}$/.test(previous.digest.md5) && /^[a-f0-9]{40}$/.test(previous.digest.sha1))) return previous.digest;
    let digest: RetroDigest | null = null;
    if (st.size <= LIMIT) {
      const fd = await fs.open(file, 'r');
      let size = 0, crc = 0xffffffff;
      const md5 = createHash('md5'), sha1 = createHash('sha1'), buffer = Buffer.alloc(256 * 1024);
      try {
        while (size < st.size) {
          await this.idle();
          const { bytesRead } = await fd.read(buffer, 0, Math.min(st.size - size, buffer.length), size);
          if (!bytesRead) return null;
          const chunk = buffer.subarray(0, bytesRead);
          for (const byte of chunk) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
          md5.update(chunk); sha1.update(chunk); size += bytesRead;
          // Cede tempo à interface e verifica se começou uma partida antes do próximo bloco.
          await wait(1);
        }
        const after = await fd.stat();
        if (after.size !== st.size || after.mtimeMs !== st.mtimeMs) return null;
        digest = { size, crc: ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0'),
          md5: md5.digest('hex'), sha1: sha1.digest('hex') };
      } finally { await fd.close(); }
    }
    this.cache.files[file] = { size: st.size, mtime: st.mtimeMs, digest };
    this.dirty = true;
    return digest;
  }
}
