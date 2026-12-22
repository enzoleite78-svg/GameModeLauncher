// Troféus locais do RPCS3 (v1.2, C3). Só leitura: TROPCONF.SFM (lista) e TROPUSR.DAT (desbloqueios)
// em dev_hdd0/home/<usuário>/trophy/<NPCOMMID>/, respeitando a pasta do vfs.yml. Nada é gravado.
import fs from 'node:fs/promises';
import path from 'node:path';
import { noLinks } from './realPath';
import { rpcs3Root } from './saveLayouts';
import { readLimited } from './retroArt';

export type Grade = 'bronze' | 'silver' | 'gold' | 'platinum';
export interface Trophy { id: number; name: string; description: string; grade: Grade; hidden: boolean; unlocked: boolean; date?: number }
export interface TrophySet { id: string; npcommid: string; title: string; dir: string; trophies: Trophy[] }

const CONF_LIMIT = 2 * 1024 ** 2;
const USR_LIMIT = 1024 ** 2;
const ICON_LIMIT = 1024 ** 2;
const VFS_LIMIT = 64 * 1024;
export const NPCOMMID = /^[A-Z]{4}\d{5}_\d{2}$/;
export const SET_ID = /^\d{8}-[A-Z]{4}\d{5}_\d{2}$/;
const USER = /^\d{8}$/;
const GRADES: Record<string, Grade> = { B: 'bronze', S: 'silver', G: 'gold', P: 'platinum' };
// CellRtcTick: microssegundos desde 0001-01-01 UTC.
const RTC_UNIX = 62_135_596_800_000_000n;

const decode = (text: string) => text
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#x([0-9a-f]{1,6});|&#(\d{1,7});|&(amp|lt|gt|quot|apos);/gi, (_, hex, dec, name) => {
    if (name) return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[name.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  })
  .replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();

const tag = (xml: string, name: string) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]) : '';
};

/** TROPCONF.SFM: XML com a lista de troféus. Lança erro se não for um arquivo de troféus. */
export function parseConf(bytes: Buffer) {
  const raw = bytes.toString('utf8');
  const start = raw.indexOf('<trophyconf');
  const end = raw.lastIndexOf('</trophyconf>');
  if (start < 0 || end < start) throw new Error('TROPCONF.SFM sem <trophyconf>.');
  const xml = raw.slice(start, end);
  const npcommid = tag(xml, 'npcommid');
  const title = tag(xml, 'title-name').slice(0, 160);
  const trophies: Omit<Trophy, 'unlocked' | 'date'>[] = [];
  const seen = new Set<number>();
  for (const m of xml.matchAll(/<trophy\s([^>]*)>([\s\S]*?)<\/trophy>/g)) {
    if (trophies.length >= 512) break;
    const attr = (name: string) => m[1].match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`))?.[1];
    const id = Number(attr('id'));
    const grade = GRADES[(attr('ttype') ?? '').toUpperCase()];
    if (!Number.isInteger(id) || id < 0 || id > 999 || !grade || seen.has(id)) continue;
    seen.add(id);
    trophies.push({ id, grade, hidden: attr('hidden') === 'yes',
      name: tag(m[2], 'name').slice(0, 200) || 'Troféu ' + id, description: tag(m[2], 'detail').slice(0, 600) });
  }
  if (!trophies.length) throw new Error('TROPCONF.SFM sem troféus.');
  return { npcommid: NPCOMMID.test(npcommid) ? npcommid : '', title, trophies };
}

/** TROPUSR.DAT (big-endian): tabela tipo 6 com estado e data de cada troféu. */
export function parseUsr(bytes: Buffer) {
  if (bytes.length < 48 || bytes.readUInt32BE(0) !== 0x818f54ad) throw new Error('TROPUSR.DAT inválido.');
  const tables = bytes.readUInt32BE(8);
  if (tables > 16) throw new Error('TROPUSR.DAT com tabelas demais.');
  const unlocked = new Map<number, number | undefined>();
  for (let t = 0; t < tables; t++) {
    const at = 48 + t * 32;
    if (at + 32 > bytes.length) throw new Error('TROPUSR.DAT truncado.');
    if (bytes.readUInt32BE(at) !== 6) continue;
    const count = bytes.readUInt32BE(at + 12);
    const offset = Number(bytes.readBigUInt64BE(at + 16));
    if (count > 1024 || !Number.isSafeInteger(offset)) throw new Error('Tabela de troféus inválida.');
    let pos = offset;
    for (let i = 0; i < count; i++) {
      if (pos + 48 > bytes.length) throw new Error('Tabela de troféus truncada.');
      const size = bytes.readUInt32BE(pos + 4);
      if (bytes.readUInt32BE(pos) !== 6 || size < 32 || size > 4096) throw new Error('Entrada de troféu inválida.');
      if (pos + 16 + size > bytes.length) throw new Error('Entrada de troféu truncada.');
      const id = bytes.readUInt32BE(pos + 16);
      if (bytes.readUInt32BE(pos + 20) === 1 && id <= 999) {
        const tick = bytes.readBigUInt64BE(pos + 32);
        const ms = tick > RTC_UNIX ? Number((tick - RTC_UNIX) / 1000n) : NaN;
        // Datas fora de 2006 a 2100 são lixo do arquivo: o troféu conta, a data não.
        unlocked.set(id, ms >= 1_136_073_600_000 && ms < 4_102_444_800_000 ? ms : undefined);
      }
      pos += 16 + size;
    }
  }
  return unlocked;
}

async function readFile(file: string, limit: number) {
  if (!await noLinks(file)) throw new Error('Atalho recusado.');
  return readLimited(file, limit);
}

/** Pasta dev_hdd0 do RPCS3: vfs.yml (config/ nas versões novas) ou a padrão ao lado do .exe. */
export async function hdd0(exe: string) {
  const root = await rpcs3Root(exe);
  for (const file of [path.join(root, 'config', 'vfs.yml'), path.join(root, 'vfs.yml')]) {
    let text: string;
    try { text = (await readFile(file, VFS_LIMIT)).toString('utf8'); } catch { continue; }
    const line = text.split(/\r?\n/).find(l => /^\s*["']?\/dev_hdd0\/["']?\s*:/.test(l));
    let value = line?.slice(line.indexOf(':', line.indexOf('dev_hdd0')) + 1).trim().replace(/^["']|["']$/g, '');
    if (!value) continue;
    value = value.replace(/\$\(EmulatorDir\)/gi, root + path.sep);
    if (/[\0\n]/.test(value)) continue;
    return path.resolve(root, value);
  }
  return path.join(root, 'dev_hdd0');
}

export class Rpcs3Trophies {
  /** Pastas dos conjuntos achados na última leitura; os ícones só saem daqui. */
  private dirs = new Map<string, string>();

  constructor(private readonly exe: () => string | undefined, private readonly warn: (message: string) => void = () => {}) {}

  get configured() { return !!this.exe(); }

  /** Lista os conjuntos (pasta e arquivo de desbloqueio), sem ler os XML. */
  async locate() {
    const exe = this.exe();
    if (!exe) return [];
    const home = path.join(await hdd0(exe), 'home');
    const found: { id: string; dir: string }[] = [];
    for (const user of await fs.readdir(home).catch(() => [] as string[])) {
      if (!USER.test(user)) continue;
      const trophy = path.join(home, user, 'trophy');
      if (!await noLinks(trophy).catch(() => false)) continue;
      for (const name of await fs.readdir(trophy).catch(() => [] as string[])) {
        if (NPCOMMID.test(name) && found.length < 2000) found.push({ id: user + '-' + name, dir: path.join(trophy, name) });
      }
    }
    return found;
  }

  /** Lê um conjunto. Problemas viram aviso no diagnóstico e o conjunto é ignorado. */
  async read(id: string, dir: string): Promise<TrophySet | null> {
    try {
      const conf = parseConf(await readFile(path.join(dir, 'TROPCONF.SFM'), CONF_LIMIT));
      let unlocked = new Map<number, number | undefined>();
      try { unlocked = parseUsr(await readFile(path.join(dir, 'TROPUSR.DAT'), USR_LIMIT)); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      const npcommid = id.slice(9);
      this.dirs.set(id, dir);
      return { id, npcommid, dir, title: conf.title || npcommid,
        trophies: conf.trophies.map(t => ({ ...t, unlocked: unlocked.has(t.id), date: unlocked.get(t.id) })) };
    } catch (error) {
      this.warn(`Troféus do RPCS3 ignorados (${id}): ${(error as Error).message}`);
      return null;
    }
  }

  async all() {
    const sets: TrophySet[] = [];
    for (const { id, dir } of await this.locate()) {
      const set = await this.read(id, dir);
      if (set) sets.push(set);
    }
    return sets;
  }

  /** Assinatura barata (tamanho e data dos TROPUSR.DAT) para o pop-up só reler quando algo mudar. */
  async signature() {
    const parts: string[] = [];
    for (const { id, dir } of await this.locate()) {
      const info = await fs.stat(path.join(dir, 'TROPUSR.DAT')).catch(() => null);
      parts.push(id + ':' + (info ? info.size + '/' + info.mtimeMs : '-'));
    }
    return parts.join('|');
  }

  /** gameimg://trophy/<conjunto>/<n> (TROPnnn.PNG) ou /icon (ICON0.PNG). */
  async serve(url: URL) {
    if (url.hostname !== 'trophy') return null;
    const [, set, item, extra] = url.pathname.split('/');
    const dir = this.dirs.get(set);
    const file = item === 'icon' ? 'ICON0.PNG' : /^\d{1,3}$/.test(item ?? '') ? 'TROP' + item.padStart(3, '0') + '.PNG' : '';
    if (!SET_ID.test(set ?? '') || !dir || !file || extra !== undefined) return new Response(null, { status: 404 });
    try {
      const bytes = await readFile(path.join(dir, file), ICON_LIMIT);
      if (bytes.readUInt32BE(0) !== 0x89504e47) return new Response(null, { status: 404 });
      return new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png', 'cache-control': 'max-age=3600' } });
    } catch { return new Response(null, { status: 404 }); }
  }
}

/** NPCOMMID do TROPDIR de um jogo em pasta (…/PS3_GAME/USRDIR/EBOOT.BIN). ISO e PKG ficam sem vínculo. */
export async function gameTrophyIds(gamePath: string) {
  if (path.basename(gamePath).toUpperCase() !== 'EBOOT.BIN') return [];
  const tropdir = path.join(path.dirname(path.dirname(gamePath)), 'TROPDIR');
  if (!await noLinks(tropdir).catch(() => false)) return [];
  return (await fs.readdir(tropdir).catch(() => [] as string[])).filter(n => NPCOMMID.test(n)).slice(0, 8);
}

export const normalTitle = (title: string) => title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[™®©]/g, '').replace(/\(.*?\)|\[.*?\]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
