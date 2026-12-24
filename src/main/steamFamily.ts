// Jogos emprestados pela família da Steam. Só leitura de arquivos deste PC: a Steam guarda, por conta, a
// licença de cada pacote com o dono dela (licensecache) e os jogos de cada pacote (packageinfo.vdf).
// Do registro de licenças só saem o pacote e se o dono é outra pessoa; o resto é ignorado.
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Game } from '../shared/types';
import { playable } from './steam';
import { appInfoFiles, binary, child, readAppInfo } from './steamCloud';

/** Sequência pseudoaleatória da Steam, usada para guardar o licensecache. */
function sequence(seed: number) {
  const M = 2147483647, iv: number[] = [];
  let n = seed < 0 ? seed : -seed, y = 0;
  const step = () => { const k = Math.trunc(n / 127773); n = 16807 * (n - k * 127773) - 2836 * k; if (n < 0) n += M; };
  const next = () => {
    if (n <= 0 || !y) {
      n = -n < 1 ? 1 : -n;
      for (let j = 39; j >= 0; j--) { step(); if (j < 32) iv[j] = n; }
      y = iv[0];
    }
    step();
    const j = Math.floor(y / (1 + Math.floor((M - 1) / 32)));
    y = iv[j]; iv[j] = n;
    return y;
  };
  const size = 95, limit = 0x7fffffff - 0x80000000 % size;
  return () => { let v; do v = next(); while (v > limit); return 32 + v % size; };
}
export function unlock(data: Buffer, account: number) {
  const next = sequence(account | 0), out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i++) out[i] = data[i] ^ next();
  return out;
}

function* fields(b: Buffer): Generator<[number, number | Buffer | null]> {
  let i = 0;
  const number = () => {
    let v = 0, scale = 1, x: number;
    do { if (i >= b.length || scale > 2 ** 63) throw new Error('fim'); x = b[i++]; v += (x & 127) * scale; scale *= 128; } while (x & 128);
    return v;
  };
  while (i < b.length) {
    const tag = number(), id = Math.floor(tag / 8), type = tag % 8;
    if (type === 0) yield [id, number()];
    else if (type === 1 || type === 5) { yield [id, null]; i += type === 1 ? 8 : 4; }
    else if (type === 2) { const n = number(); if (i + n > b.length) throw new Error('fim'); yield [id, b.subarray(i, i + n)]; i += n; }
    else throw new Error('tipo');
  }
}
/** Pacote e se a licença é de outra pessoa. */
export function readLicenses(data: Buffer, account: number): { id: number; shared: boolean }[] {
  const out: { id: number; shared: boolean }[] = [];
  // Os 4 últimos bytes são a conferência do arquivo.
  for (const [id, value] of fields(unlock(data, account).subarray(0, -4))) {
    if (id !== 2 || !Buffer.isBuffer(value)) continue;
    let pack = -1, owner = account;
    for (const [k, v] of fields(value)) if (typeof v === 'number') { if (k === 1) pack = v; else if (k === 12) owner = v; }
    if (pack >= 0) out.push({ id: pack, shared: owner !== account });
  }
  return out;
}

export function readPackages(b: Buffer, wanted: Set<number>): Map<number, number[]> {
  const magic = b.readUInt32LE(0), out = new Map<number, number[]>();
  if (magic >>> 8 !== 0x065655 || (magic & 255) < 0x27 || (magic & 255) > 0x28) throw new Error('Formato desconhecido.');
  const head = (magic & 255) === 0x28 ? 32 : 24;
  for (let at = 8; ;) {
    const id = b.readUInt32LE(at);
    if (id === 0xffffffff) return out;
    const end = { at: 0 }, node = binary(b, at + 4 + head, b.length, null, end);
    if (wanted.has(id)) out.set(id, Object.values(child(child(node, String(id)) ?? node, 'appids') ?? {}).filter((n): n is number => typeof n === 'number' && n > 0));
    at = end.at;
  }
}

export interface FamilyLibrary { /** Só de outra pessoa da família. */ ids: Set<number>; /** Os que dá para instalar, com nome. */ games: Game[] }

export class SteamFamily {
  private saved?: { stamp: string; data: FamilyLibrary };
  constructor(private readonly steam: () => string | null, private readonly account: () => string | null) {}

  has(appId: number) { return !!this.saved?.data.games.some(g => g.appId === appId); }

  /** null = sem família, sem Steam ou formato que o launcher não conhece. */
  async read(): Promise<FamilyLibrary | null> {
    const root = this.steam(), account = this.account();
    if (!root || !account || !/^\d{1,10}$/.test(account)) return null;
    try {
      const licenses = path.join(root, 'userdata', account, 'config', 'licensecache'), packages = path.join(root, 'appcache', 'packageinfo.vdf');
      const infos = await appInfoFiles(root), stats = await Promise.all([licenses, packages, ...infos].map(f => fs.stat(f)));
      const stamp = [account, ...stats.map(s => s.mtimeMs + ':' + s.size)].join();
      if (this.saved?.stamp === stamp) return this.saved.data;
      const list = readLicenses(await fs.readFile(licenses), Number(account)), packs = readPackages(await fs.readFile(packages), new Set(list.map(l => l.id)));
      const ids = new Set<number>();
      for (const l of list) if (l.shared) for (const app of packs.get(l.id) ?? []) ids.add(app);
      for (const l of list) if (!l.shared) for (const app of packs.get(l.id) ?? []) ids.delete(app);
      const names = new Map<number, string>();
      if (ids.size) for (const file of infos) try {
        readAppInfo(await fs.readFile(file), ids, names, raw => {
          const common = child(child(raw, 'appinfo') ?? raw, 'common');
          // DLC, trilhas e ferramentas ficam de fora, e também o que a loja não deixa emprestar.
          return String(common?.type).toLowerCase() === 'game' && !Number(common?.exfgls) ? String(common?.name ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 200) : '';
        });
      } catch { /* outra parte pode servir */ }
      const games = [...names].filter(([id, name]) => name && playable(id, name)).map(([id, name]): Game => ({ id: `steam:${id}`, source: 'steam', store: 'steam', appId: id, name,
        installed: false, sizeBytes: 0, playtimeMin: 0, lastPlayed: 0, family: true }));
      this.saved = { stamp, data: { ids, games } };
      return this.saved.data;
    } catch { return null; }
  }
}
