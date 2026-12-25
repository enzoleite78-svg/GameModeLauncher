// Jogos do Wii U em pasta (v1.8). O Cemu abre direto a pasta do jogo (code, content e meta) e a pasta do console
// (title.tmd com os .app). Atualizações e DLCs só valem quando estão na memória do Cemu (mlc01) ou em uma pasta de
// jogos cadastrada nele: as que estão fora podem ser copiadas daqui, do mesmo jeito que o próprio Cemu faz.
import fs from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { randomUUID } from 'node:crypto';
import type { Emulator } from '../shared/retro';
import type { WiiUGame, WiiUStates } from '../shared/wiiu';
import { cemuRoot } from './saveLayouts';

export interface WiiTitle {
  dir: string;
  /** 16 dígitos, minúsculos. */
  id: string;
  version: number;
  kind: 'folder' | 'nus';
  /** O que o Cemu recebe: o .rpx principal ou o title.tmd. */
  main: string;
  /** Região, pelo código do produto. */
  region?: string;
  name?: string;
  /** Falta o title.tik: o Cemu não consegue abrir. */
  locked?: boolean;
}
const REGION: Record<string, string> = { E: 'USA', P: 'Europe', J: 'Japan' };
export const tag = (xml: string, name: string) => new RegExp(`<${name}\\b[^>]*>([^<]*)<`).exec(xml)?.[1].trim();
const text = async (file: string) => { const s = await fs.stat(file).catch(() => null); return s?.isFile() && s.size < 1024 * 1024 ? fs.readFile(file, 'utf8').catch(() => '') : ''; };
const isDir = (p: string) => fs.stat(p).then(s => s.isDirectory(), () => false);
const plainXml = (s: string) => s.replace(/&(apos|quot|lt|gt|amp);/g, (_, e: string) => ({ apos: "'", quot: '"', lt: '<', gt: '>', amp: '&' })[e]!).replace(/\s+/g, ' ').trim();

/** Reconhece uma pasta de jogo, atualização ou DLC. null = pasta comum. */
export async function readTitle(dir: string): Promise<WiiTitle | null> {
  const app = await text(path.join(dir, 'code', 'app.xml')), id = tag(app, 'title_id')?.toLowerCase();
  if (id && /^[0-9a-f]{16}$/.test(id)) {
    if (!await isDir(path.join(dir, 'content')) || !await isDir(path.join(dir, 'meta'))) return null;
    const [cos, meta, names] = await Promise.all([text(path.join(dir, 'code', 'cos.xml')), text(path.join(dir, 'meta', 'meta.xml')), fs.readdir(path.join(dir, 'code')).catch(() => [] as string[])]);
    const list = names.filter(n => /\.rpx$/i.test(n)), wanted = tag(cos, 'argstr')?.split(/\s/)[0].toLowerCase();
    const rpx = list.find(n => n.toLowerCase() === wanted) ?? list[0];
    if (!rpx && !/^0005000c/.test(id)) return null;
    return { dir, id, version: parseInt(tag(app, 'title_version') ?? '0', 16) || 0, kind: 'folder', main: path.join(dir, 'code', rpx ?? ''), region: REGION[tag(meta, 'product_code')?.at(-1) ?? ''],
      name: plainXml(tag(meta, 'longname_en') || tag(meta, 'longname_ja') || '') || undefined };
  }
  const main = path.join(dir, 'title.tmd'), stat = await fs.stat(main).catch(() => null);
  if (!stat?.isFile() || stat.size < 0x1e0 || stat.size > 4 * 1024 * 1024) return null;
  const file = await fs.open(main, 'r').catch(() => null);
  if (!file) return null;
  const head = Buffer.alloc(0x1e0);
  try { if ((await file.read(head, 0, head.length, 0)).bytesRead < head.length) return null; } finally { await file.close(); }
  const nus = head.toString('hex', 0x18c, 0x194);
  if (!nus.startsWith('0005')) return null;
  return { dir, id: nus, version: head.readUInt16BE(0x1dc), kind: 'nus', main, locked: !await fs.stat(path.join(dir, 'title.tik')).then(s => s.isFile(), () => false) };
}
export const isBase = (t: Pick<WiiTitle, 'id'>) => /^0005000[02]/.test(t.id);
const isExtra = (t: WiiTitle) => /^0005000[ce]/.test(t.id);

/** Nome para procurar capa e mostrar: o da pasta do jogo, e não o do arquivo interno ("tenst.rpx", "title.tmd", "EBOOT.BIN", "default.xex"). */
export function romStem(file: string) {
  const dir = path.dirname(file), base = path.basename(file).toLowerCase();
  if (base === 'title.tmd' || base === 'default.xex') return path.basename(dir);
  if (base === 'default_mp.xex') return path.basename(dir) + ' (multijogador)';
  if (base === 'eboot.bin' && path.basename(dir).toLowerCase() === 'usrdir') { const up = path.dirname(dir); return path.basename(path.basename(up).toLowerCase() === 'ps3_game' ? path.dirname(up) : up); }
  if (base.endsWith('.rpx') && path.basename(dir).toLowerCase() === 'code') return path.basename(path.dirname(dir));
  return path.parse(file).name;
}
/** O mesmo jogo em pasta e no formato do console aparece uma vez: a pasta abre mais rápido e o Cemu instala dela. */
export function uniqueBases(titles: WiiTitle[]) {
  const best = new Map<string, WiiTitle>();
  for (const t of titles.filter(isBase)) {
    const old = best.get(t.id);
    if (!old || old.kind === 'nus' && t.kind === 'folder' || old.locked && !t.locked) best.set(t.id, t);
  }
  return [...best.values()];
}

const inside = (root: string, file: string) => { const rel = path.relative(root.toLowerCase(), file.toLowerCase()); return !rel || !rel.startsWith('..') && !path.isAbsolute(rel); };
const unxml = (s: string) => plainXml(s);

/** Memória e pastas de jogos do Cemu. Só lê. */
export async function cemuPlaces(emu: Pick<Emulator, 'exe' | 'args'>, roaming: string) {
  const root = await cemuRoot(emu.exe, roaming), xml = await text(path.join(root, 'settings.xml'));
  if (!xml) return null;
  const at = emu.args.findIndex(a => /^--?m(?:lc)?$/.test(a)), arg = at >= 0 ? emu.args[at + 1] : emu.args.find(a => /^--?m(?:lc)?=/.test(a))?.split('=')[1];
  const raw = arg ?? unxml(tag(xml, 'mlc_path') ?? ''), app = path.dirname(emu.exe);
  const paths = [...(/<GamePaths>([\s\S]*?)<\/GamePaths>/.exec(xml)?.[1] ?? '').matchAll(/<Entry>([^<]*)<\/Entry>/g)].map(m => path.resolve(unxml(m[1])));
  // Um .wua guarda o código dentro dele; o Cemu já o anotou na lista dele.
  const cache = await text(path.join(root, 'title_list_cache.xml')), known = new Map<string, string>();
  for (const m of cache.matchAll(/<title titleId="([0-9a-f]{16})"[^>]*>[\s\S]*?<path>([^<]*)<\/path>/gi)) if (/^0005000[02]/.test(m[1])) known.set(path.resolve(unxml(m[2])).toLowerCase(), m[1].toLowerCase());
  return { mlc: raw ? path.resolve(app, raw) : path.join(root, 'mlc01'), paths, known };
}

export interface WiiUOptions {
  emulator(): Emulator | undefined;
  roaming(): string;
  games(): { id: string; path: string }[];
  /** O Cemu está aberto. */
  running(): boolean;
  /** Atualização antiga, trocada pela nova: vai para a Lixeira. */
  trash(dir: string): Promise<void>;
  changed(): void;
}
interface Wanted { title: WiiTitle; label: string }
interface Entry { state: WiiUGame['state']; items: Wanted[] }
const SPARE = 256 * 1024 ** 2;

export class WiiU {
  private titles: WiiTitle[] = [];
  private busy?: { game: string; done: number; total: number; stop: AbortController };
  constructor(private readonly o: WiiUOptions) {}

  found(titles: WiiTitle[]) { this.titles = titles; this.o.changed(); }

  private async entries() {
    const out = new Map<string, Entry>(), emu = this.o.emulator();
    const byMain = new Map(this.titles.map(t => [t.main.toLowerCase(), t]));
    const place = emu && await cemuPlaces(emu, this.o.roaming());
    for (const g of this.o.games()) {
      const own = byMain.get(g.path.toLowerCase());
      if (own?.locked) { out.set(g.id, { state: 'broken', items: [] }); continue; }
      const id = own?.id ?? place?.known.get(g.path.toLowerCase());
      if (!place || !id) continue;
      const items: Wanted[] = [];
      for (const [high, label] of [['0005000e', 'Atualização'], ['0005000c', 'DLC']]) {
        const list = this.titles.filter(t => isExtra(t) && t.id === high + id.slice(8));
        if (!list.length) continue;
        const newest = Math.max(...list.map(t => t.version));
        const at = await readTitle(path.join(place.mlc, 'usr', 'title', high, id.slice(8))).catch(() => null);
        if (at && at.version >= newest || list.some(t => !t.locked && t.version === newest && place.paths.some(p => inside(p, t.dir)))) continue;
        const best = list.filter(t => t.version === newest).sort((a, b) => Number(b.kind === 'folder') - Number(a.kind === 'folder'))[0];
        items.push({ title: best, label });
      }
      if (items.length) out.set(g.id, { state: items.some(i => i.title.kind === 'folder') ? 'needed' : 'manual', items });
    }
    return out;
  }
  async states(): Promise<WiiUStates> {
    const out: WiiUStates = {};
    if (!this.titles.length) return out;
    for (const [id, e] of await this.entries()) {
      const mine = this.busy?.game === id ? this.busy : undefined;
      out[id] = { state: mine ? 'installing' : e.state, percent: mine ? Math.min(99, Math.floor(mine.done / Math.max(1, mine.total) * 100)) : 0,
        items: e.items.map(i => ({ label: i.label, version: i.title.version, manual: i.title.kind === 'nus' })) };
    }
    return out;
  }
  /** Pasta que a pessoa escolhe em Arquivo → Instalar do Cemu. */
  async folder(id: unknown) {
    const e = (await this.entries()).get(String(id)), first = e?.items.find(i => i.title.kind === 'nus');
    if (!first) throw new Error('Este jogo não tem nada para instalar.');
    return first.title.dir;
  }
  cancel() { this.busy?.stop.abort(); }

  async install(id: unknown) {
    if (this.busy) throw new Error('Já há uma instalação em andamento.');
    const stop = new AbortController(), busy = this.busy = { game: String(id), done: 0, total: 0, stop };
    let last = 0;
    try {
      const items = (await this.entries()).get(busy.game)?.items.filter(i => i.title.kind === 'folder') ?? [];
      const emu = this.o.emulator(), place = emu && await cemuPlaces(emu, this.o.roaming());
      if (!items.length || !place) throw new Error('Este jogo não tem nada para instalar.');
      if (this.o.running()) throw new Error('Feche o Cemu antes de instalar.');
      const plans = await Promise.all(items.map(async i => ({ ...i, files: await listFiles(i.title.dir) })));
      busy.total = plans.reduce((n, p) => n + p.files.reduce((m, f) => m + f.size, 0), 0);
      await fs.mkdir(path.join(place.mlc, 'usr', 'title'), { recursive: true });
      const disk = await fs.statfs(place.mlc);
      if (disk.bavail * disk.bsize < busy.total + SPARE) throw new Error('Não há espaço livre no disco do Cemu para instalar.');
      this.o.changed();
      for (const p of plans) {
        // Copia ao lado e só troca no fim: parar no meio nunca deixa uma atualização pela metade.
        const work = path.join(place.mlc, 'usr', 'launcher-' + randomUUID().slice(0, 8)), copy = path.join(work, 'novo');
        const target = path.join(place.mlc, 'usr', 'title', p.title.id.slice(0, 8), p.title.id.slice(8));
        try {
          for (const f of p.files) {
            stop.signal.throwIfAborted();
            const to = path.join(copy, f.rel);
            await fs.mkdir(path.dirname(to), { recursive: true });
            await pipeline(createReadStream(path.join(p.title.dir, f.rel)), new Transform({ transform: (chunk: Buffer, _, next) => {
              busy.done += chunk.length;
              if (Date.now() - last > 400) { last = Date.now(); this.o.changed(); }
              next(null, chunk);
            } }), createWriteStream(to), { signal: stop.signal });
            if ((await fs.stat(to)).size !== f.size) throw new Error('A cópia ficou diferente do original. Nada foi trocado no Cemu.');
          }
          const ready = await readTitle(copy);
          if (ready?.id !== p.title.id || ready.version !== p.title.version) throw new Error('A cópia não pôde ser conferida. Nada foi trocado no Cemu.');
          if (this.o.running()) throw new Error('O Cemu foi aberto durante a instalação. Feche e tente de novo.');
          await fs.mkdir(path.dirname(target), { recursive: true });
          const old = path.join(work, 'anterior'), had = await isDir(target);
          if (had) await fs.rename(target, old);
          try { await fs.rename(copy, target); } catch (err) { if (had) await fs.rename(old, target); throw err; }
          if (had) await this.o.trash(old);
        } finally {
          // Só o que esta instalação criou. Se a versão anterior não foi para a Lixeira, ela fica guardada aqui.
          await fs.rm(copy, { recursive: true, force: true }).catch(() => {});
          await fs.rmdir(work).catch(() => {});
        }
      }
    } catch (err) {
      if (stop.signal.aborted) throw new Error('Instalação cancelada.');
      throw err;
    } finally { this.busy = undefined; this.o.changed(); }
  }
}

async function listFiles(root: string) {
  const out: { rel: string; size: number }[] = [];
  const walk = async (rel: string) => {
    for (const e of await fs.readdir(path.join(root, rel), { withFileTypes: true })) {
      const next = path.join(rel, e.name), stat = await fs.lstat(path.join(root, next));
      if (stat.isDirectory()) await walk(next);
      else if (stat.isFile()) out.push({ rel: next, size: stat.size });
    }
  };
  for (const part of ['code', 'content', 'meta']) await walk(part);
  return out;
}
