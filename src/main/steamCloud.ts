// Nuvem da Steam (v1.7): quais jogos têm Steam Cloud e como ficou a última sincronização. Só leitura local.
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseVdf, vobj, vstr } from './vdf';

/** O que a própria Steam sabe de um jogo. */
export interface CloudInfo { listed: boolean; quota: number; rules: boolean }
export type SteamCloudState = 'synced' | 'pending' | 'conflict' | 'off' | 'idle';

type Node = { [key: string]: string | number | Node };
const SHARD = 0x0756442a;

/** KeyValues binário. As chaves vêm de uma tabela de textos (formato novo) ou no próprio lugar (antigo). */
function binary(b: Buffer, start: number, end: number, strings: string[] | null): Node {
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
      else if (type === 7) { node[key] = Number(b.readBigUInt64LE(i)); i += 8; }
      else throw new Error('tipo');
    }
  };
  return read(0);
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
const child = (node: Node | undefined, key: string) => { const v = node?.[key]; return v && typeof v === 'object' ? v : undefined; };

function info(raw: Node): CloudInfo {
  const app = child(raw, 'appinfo') ?? raw, ufs = child(app, 'ufs');
  return { listed: child(child(app, 'common'), 'category')?.category_23 !== undefined,
    quota: Number(ufs?.quota) || 0, rules: Object.keys(child(ufs, 'savefiles') ?? {}).length > 0 };
}

/** Um arquivo appinfo: o único de antes (versões 28 e 29) ou uma das 256 partes de hoje. */
export function readAppInfo(b: Buffer, wanted: Set<number>, out = new Map<number, CloudInfo>()) {
  const add = (id: number, start: number, end: number, strings: string[] | null) => {
    // Um registro estranho não derruba os outros.
    try { out.set(id, info(binary(b, start, end, strings))); } catch { /* fica sem informação */ }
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

const STATES: Record<string, SteamCloudState> = { synchronized: 'synced', changesincloud: 'pending', changeslocally: 'pending', conflictingchanges: 'conflict' };

export class SteamCloud {
  private data?: { stamp: string; ids: string; map: Map<number, CloudInfo> };
  constructor(private readonly steam: () => string | null) {}

  /** Jogos com Steam Cloud, entre os pedidos. null = a Steam não está aqui ou o formato mudou. */
  async supported(ids: number[], account?: string | null): Promise<Set<number> | null> {
    const root = this.steam();
    if (!root) return null;
    const infos = await this.read(root, ids);
    if (!infos) return null;
    const found = new Set<number>();
    for (const id of ids) {
      const x = infos.get(id);
      // Alguns jogos sincronizam sem anunciar na loja: têm espaço reservado e regras, ou já enviaram arquivos.
      if (x && (x.listed || x.quota > 0 && x.rules) || (!x || x.quota > 0) && account && await exists(path.join(root, 'userdata', account, String(id), 'remotecache.vdf'))) found.add(id);
    }
    return found;
  }

  private async read(root: string, ids: number[]) {
    try {
      const cache = path.join(root, 'appcache'), parts = path.join(cache, 'appinfo');
      const names = (await fs.readdir(parts).catch(() => [] as string[])).filter(n => /^appinfo_[0-9a-f]{2}\.vdf$/i.test(n));
      const files = names.length ? names.map(n => path.join(parts, n)) : [path.join(cache, 'appinfo.vdf')];
      const stats = await Promise.all(files.map(f => fs.stat(f)));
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
const exists = (p: string) => fs.stat(p).then(() => true, () => false);
