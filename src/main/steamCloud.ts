// Nuvem da Steam (v1.7): quais jogos têm Steam Cloud e como ficou a última sincronização. Só leitura local.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseVdf, vobj, vstr } from './vdf';
import { isWide } from './ludusavi';

/** O que a própria Steam sabe de um jogo. */
export interface CloudInfo { listed: boolean; quota: number; rules: boolean }
export type SteamCloudState = 'synced' | 'pending' | 'conflict' | 'off' | 'idle';

export interface SteamCheck { total: number; same: number; changed: string[]; missing: string[]; /** A Steam ainda não confirmou. */ waiting: number; /** Em pastas que o launcher não sabe conferir. */ unknown: number }

export type Node = { [key: string]: string | number | Node };
const SHARD = 0x0756442a;

/** KeyValues binário. As chaves vêm de uma tabela de textos (formato novo) ou no próprio lugar (antigo). */
export function binary(b: Buffer, start: number, end: number, strings: string[] | null, stopped?: { at: number }): Node {
  let i = start;
  const text = () => {
    const stop = b.indexOf(0, i);
    if (stop < 0 || stop >= end) throw new Error('texto');
    const s = b.toString('utf8', i, stop);
    i = stop + 1;
    return s;
  };
  const read = (depth: number): Node => {
    if (depth > 32) throw new Error('fundo demais');
    const node: Node = Object.create(null);
    for (;;) {
      if (i >= end) throw new Error('fim');
      const type = b[i++];
      if (type === 8) return node;
      let key: string | undefined;
      if (strings) { key = strings[b.readUInt32LE(i)]; i += 4; } else key = text();
      if (key === undefined) throw new Error('chave');
      if (type === 0) node[key] = read(depth + 1);
      else if (type === 1) node[key] = text();
      else if (type === 2) { node[key] = b.readInt32LE(i); i += 4; }
      else if (type === 7 || type === 10) { node[key] = Number(b.readBigUInt64LE(i)); i += 8; }
      else throw new Error('tipo');
    }
  };
  const node = read(0);
  if (stopped) stopped.at = i;
  return node;
}

const table = (b: Buffer, at: number, count: number) => {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const stop = b.indexOf(0, at);
    if (stop < 0) throw new Error('tabela');
    out.push(b.toString('utf8', at, stop));
    at = stop + 1;
  }
  return out;
};
export const child = (node: Node | undefined, key: string) => { const v = node?.[key]; return v && typeof v === 'object' ? v : undefined; };

function info(raw: Node): CloudInfo {
  const app = child(raw, 'appinfo') ?? raw, ufs = child(app, 'ufs');
  return { listed: child(child(app, 'common'), 'category')?.category_23 !== undefined,
    quota: Number(ufs?.quota) || 0, rules: Object.keys(child(ufs, 'savefiles') ?? {}).length > 0 };
}

/** Um arquivo appinfo: o único de antes (versões 28 e 29) ou uma das 256 partes de hoje. */
export function readAppInfo<T = CloudInfo>(b: Buffer, wanted: Set<number>, out = new Map<number, T>(), pick: (raw: Node) => T = info as (raw: Node) => T) {
  const add = (id: number, start: number, end: number, strings: string[] | null) => {
    // Um registro estranho não derruba os outros.
    try { out.set(id, pick(binary(b, start, end, strings))); } catch { /* fica sem informação */ }
  };
  const magic = b.readUInt32LE(0);
  if (magic === SHARD) {
    const count = b.readUInt32LE(16), rows = b.readUInt32LE(20), texts = b.readUInt32LE(24), size = b.readUInt32LE(28);
    if (rows !== count * 80 || 44 + rows + size > b.length) throw new Error('Formato desconhecido.');
    const strings = table(b, 44 + rows, texts), base = 44 + rows + size;
    for (let k = 0; k < count; k++) {
      const row = 44 + k * 80, id = b.readUInt32LE(row);
      // Cada registro começa com um SHA-1 de 20 bytes.
      if (wanted.has(id)) { const at = base + b.readUInt32LE(row + 4); add(id, at + 20, Math.min(b.length, at + b.readUInt32LE(row + 8)), strings); }
    }
    return out;
  }
  if (magic !== 0x07564428 && magic !== 0x07564429) throw new Error('Formato desconhecido.');
  let at = 8, strings: string[] | null = null;
  if (magic === 0x07564429) { const t = Number(b.readBigInt64LE(8)); strings = table(b, t + 4, b.readUInt32LE(t)); at = 16; }
  while (at + 8 <= b.length) {
    const id = b.readUInt32LE(at);
    if (!id) break;
    const end = at + 8 + b.readUInt32LE(at + 4);
    if (wanted.has(id)) add(id, at + 68, Math.min(end, b.length), strings);
    at = end;
  }
  return out;
}

export async function appInfoFiles(root: string) {
  const cache = path.join(root, 'appcache'), parts = path.join(cache, 'appinfo');
  const names = (await fs.readdir(parts).catch(() => [] as string[])).filter(n => /^appinfo_[0-9a-f]{2}\.vdf$/i.test(n));
  return names.length ? names.map(n => path.join(parts, n)) : [path.join(cache, 'appinfo.vdf')];
}

const STATES: Record<string, SteamCloudState> = { synchronized: 'synced', changesincloud: 'pending', changeslocally: 'pending', conflictingchanges: 'conflict' };

export class SteamCloud {
  private data?: { stamp: string; ids: string; map: Map<number, CloudInfo> };
  constructor(private readonly steam: () => string | null) {}

  /** Pasta da Steam. */
  root() { return this.steam(); }

  /** Jogos com Steam Cloud, entre os pedidos. null = a Steam não está aqui ou o formato mudou. */
  async supported(ids: number[], account?: string | null): Promise<Set<number> | null> {
    const root = this.steam();
    if (!root) return null;
    const infos = await this.read(root, ids);
    if (!infos) return null;
    const found = new Set<number>(), seen = account ? await this.synced(root, account) : new Set<number>();
    for (const id of ids) {
      const x = infos.get(id);
      // Alguns jogos sincronizam sem anunciar na loja: têm espaço reservado e regras, ou já enviaram arquivos.
      if (x && (x.listed || x.quota > 0 && x.rules) || (!x || x.quota > 0) && account && (seen.has(id) || await exists(path.join(root, 'userdata', account, String(id), 'remotecache.vdf')))) found.add(id);
    }
    return found;
  }

  /** Jogos que a Steam já sincronizou nesta conta, mesmo sem anunciar a nuvem na loja. */
  private async synced(root: string, account: string) {
    const out = new Set<number>();
    try {
      const apps = vobj(parseVdf(await fs.readFile(path.join(root, 'userdata', account, 'config', 'localconfig.vdf'), 'utf8')), 'UserLocalConfigStore', 'Software', 'Valve', 'Steam', 'apps') ?? {};
      for (const id of Object.keys(apps)) if (vstr(vobj(apps, id), 'cloud', 'last_sync_state')) out.add(Number(id));
    } catch { /* sem o arquivo, valem as outras pistas */ }
    return out;
  }

  /** Pastas onde a Steam anotou os saves de um jogo. `whole` falso: parte deles fica em lugar que o launcher não conhece ou solta numa pasta de vários jogos. */
  async saves(id: number, account: string | null, dirs: Partial<Record<number, string>>): Promise<{ folders: string[]; whole: boolean }> {
    const root = this.steam(), folders = new Set<string>();
    let whole = true;
    if (!root || !account) return { folders: [], whole };
    const user = path.join(root, 'userdata', account, String(id)), byBase = new Map<string, string[][]>();
    let list: ReturnType<typeof vobj>;
    try { list = vobj(parseVdf(await fs.readFile(path.join(user, 'remotecache.vdf'), 'utf8')), String(id)); } catch { return { folders: [], whole }; }
    for (const name of Object.keys(list ?? {})) {
      const f = vobj(list, name);
      if (!f) continue;
      const where = Number(vstr(f, 'root')), base = dirs[where], parts = name.replace(/^%\w+%[\\/]?/, '').split(/[\\/]/).filter(Boolean);
      if (where === 0) folders.add(path.join(user, 'remote'));
      else if (!base || !parts.length || parts.some(p => p === '..' || p === '.')) whole = false;
      else byBase.set(base, [...byBase.get(base) ?? [], parts.slice(0, -1)]);
    }
    // Desce até uma pasta que seja só deste jogo: nunca a base, uma pasta de vários jogos nem a do estúdio.
    const down = (base: string, files: string[][], depth: number, first = true) => {
      const groups = new Map<string, string[][]>();
      for (const f of files) if (f.length <= depth) whole = false; else { const k = f[depth].toLowerCase(); groups.set(k, [...groups.get(k) ?? [], f]); }
      for (const g of groups.values()) {
        const at = path.join(base, ...g[0].slice(0, depth + 1)), direct = g.some(f => f.length === depth + 1);
        if (isWide(at)) down(base, g, depth + 1); else if (!direct && first) down(base, g, depth + 1, false); else folders.add(at);
      }
    };
    for (const [base, files] of byBase) down(base, files, 0);
    const here: string[] = [];
    for (const f of folders) if (await fs.stat(f).then(s => s.isDirectory(), () => false)) here.push(f);
    return { folders: here.slice(0, 8), whole };
  }

  /** Compara os arquivos deste PC com os que a Steam anotou na última sincronização. Só lê. `found` recebe o caminho dos iguais. */
  async integrity(id: number, account: string | null, dirs: Partial<Record<number, string>>, signal?: AbortSignal, found?: string[]): Promise<SteamCheck | null> {
    const root = this.steam();
    if (!root || !account) return null;
    const user = path.join(root, 'userdata', account, String(id));
    let list: ReturnType<typeof vobj>;
    try { list = vobj(parseVdf(await fs.readFile(path.join(user, 'remotecache.vdf'), 'utf8')), String(id)); } catch { return null; }
    const out: SteamCheck = { total: 0, same: 0, changed: [], missing: [], waiting: 0, unknown: 0 };
    for (const name of Object.keys(list ?? {})) {
      const f = vobj(list, name);
      if (!f) continue;
      signal?.throwIfAborted();
      out.total++;
      if (vstr(f, 'syncstate') !== '1') { out.waiting++; continue; }
      const where = Number(vstr(f, 'root')), base = where === 0 ? path.join(user, 'remote') : dirs[where], file = base && path.resolve(base, name.replace(/^%\w+%[\\/]?/, ''));
      if (!base || !file || path.relative(base, file).startsWith('..')) { out.unknown++; continue; }
      const stat = await fs.stat(file).catch(() => null);
      if (!stat?.isFile()) out.missing.push(name);
      else if (stat.size !== Number(vstr(f, 'size')) || await sha1(file, signal) !== vstr(f, 'sha')?.toLowerCase()) out.changed.push(name);
      else { out.same++; found?.push(file); }
    }
    return out;
  }

  private async read(root: string, ids: number[]) {
    try {
      const files = await appInfoFiles(root), stats = await Promise.all(files.map(f => fs.stat(f)));
      const stamp = stats.map(s => s.mtimeMs + ':' + s.size).join(), key = [...ids].sort((a, b) => a - b).join();
      if (this.data?.stamp === stamp && this.data.ids === key) return this.data.map;
      const wanted = new Set(ids), map = new Map<number, CloudInfo>();
      let read = 0;
      for (const file of files) try { readAppInfo(await fs.readFile(file), wanted, map); read++; } catch { /* outra parte pode servir */ }
      if (!read) return null;
      this.data = { stamp, ids: key, map };
      return map;
    } catch { return null; }
  }

  /** Quando a Steam escreveu pela última vez a situação dos jogos e a lista de arquivos deste. 0 = nunca. */
  async stamps(id: number, account: string | null) {
    const root = this.steam(), at = (...p: string[]) => fs.stat(path.join(root!, 'userdata', account!, ...p)).then(s => s.mtimeMs, () => 0);
    return !root || !account ? { state: 0, list: 0 } : { state: await at('config', 'localconfig.vdf'), list: await at(String(id), 'remotecache.vdf') };
  }

  /** Como a Steam deixou a nuvem deste jogo, para a conta em uso. */
  async state(id: number, account: string | null): Promise<SteamCloudState> {
    const root = this.steam();
    if (!root || !account) return 'idle';
    const user = path.join(root, 'userdata', account);
    const apps = async (file: string, top: string) => {
      try { return vobj(parseVdf(await fs.readFile(file, 'utf8')), top, 'Software', 'Valve', 'Steam', 'apps', String(id)); } catch { return undefined; }
    };
    const shared = await apps(path.join(user, '7', 'remote', 'sharedconfig.vdf'), 'UserRoamingConfigStore');
    if (vstr(shared, 'cloudenabled') === '0') return 'off';
    const last = vstr(await apps(path.join(user, 'config', 'localconfig.vdf'), 'UserLocalConfigStore'), 'cloud', 'last_sync_state');
    return last ? STATES[last] ?? 'idle' : 'idle';
  }
}
async function sha1(file: string, signal?: AbortSignal) {
  const hash = createHash('sha1');
  for await (const chunk of createReadStream(file, { signal })) hash.update(chunk as Buffer);
  return hash.digest('hex');
}
const exists = (p: string) => fs.stat(p).then(() => true, () => false);
