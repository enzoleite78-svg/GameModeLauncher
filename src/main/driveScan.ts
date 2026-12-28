// Leitura das pastas escolhidas no Google Drive → jogos possíveis. Usa as mesmas regras do scanner do Retrô para juntar
// .cue/.m3u/.gdi/"Disc N" (retroScan.ts) e a pasta de jogo do Wii U (wiiu.ts). Só lê nomes, tamanhos e listas de faixas.
import { createHash } from 'node:crypto';
import path from 'node:path';
import { AUX, besideList, DISC_TAG, groupGames, IMAGES, LIST_LIMIT, listedNames, type FileInfo } from './retroScan';
import { isBase, tag } from './wiiu';
import { DriveProblem, type DriveFile, type DriveListing, type DriveReader } from './driveApi';
import { BIOS } from '../shared/bios';
import { consolesFor, DRIVE_LIMITS, notGame, PROGRAM, safeName, skipFolder } from '../shared/driveRoms';
import { LIMITS, parseTitle } from '../shared/retro';

export interface FoundFile { id: string; /** Caminho dentro da pasta do jogo, com barras do Windows. */ rel: string; size: number; md5: string }
export interface FoundRom {
  id: string; title: string; tags: string[]; ext: string;
  /** Pastas do Drive, da mais próxima à escolhida. */
  folders: { id: string; name: string }[];
  size: number; count: number;
  /** Vazio quando o jogo é uma pasta inteira: ela é listada de novo na hora de instalar. */
  files: FoundFile[];
  /** Jogo em pasta (Wii U, PS3, Xbox 360): id da pasta no Drive. */
  folder?: string;
  problem?: 'incomplete' | 'program' | 'denied' | 'name' | 'parts' | 'unread' | 'volumes';
  /** Pode ser só uma atualização ou DLC. */
  maybe?: boolean;
}
/** O que ficou de fora, por motivo: uma extensão (".rar"), ou bios, notes, update, program, folder e lost (pasta que não abriu). */
export type Left = Record<string, { count: number; names: string[] }>;
export function leave(left: Left, why: string, name: string) {
  const l = left[why] ??= { count: 0, names: [] };
  l.count++;
  if (l.names.length < 12) l.names.push(name.slice(0, 120));
}
export interface FoundList { at: number; roms: FoundRom[]; left: Left; truncated: boolean; missing: string[];
  /** Pastas de dentro que não abriram desta vez. */
  lost: string[];
  /** Listas e códigos já lidos, pelo MD5: a próxima busca não baixa de novo. */
  texts: Record<string, string[]> }

// Jogos em pasta têm milhares de arquivos cada: contam à parte, para não tirar o lugar dos outros.
// O próprio Drive não aceita mais de 100 níveis de pastas.
const { files: FILES, folders: FOLDERS } = DRIVE_LIMITS, DEPTH = 100, UNIT_FILES = 30_000, ALL_UNITS = 500_000, UNIT_FOLDERS = 50_000, BATCH = 30, ROOT = 'C:\\d';
const LISTS = /\.(cue|m3u|gdi)$/i, TRACK = /^track\s*\d+/i;
const biosSums = new Set(Object.values(BIOS).flatMap(list => list.flatMap(b => b.md5)));
export const shortId = (prefix: string, id: string) => prefix + createHash('sha1').update(id).digest('hex').slice(0, 12);
/** Recusa que vale só para aquele item. Login, conexão e limite diário param a busca. */
const onlyThis = (err: unknown) => err instanceof DriveProblem && ['gone', 'denied', 'quota', 'abusive'].includes(err.code);
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

interface Node { id: string; name: string; parent?: Node; depth: number; dirs: Node[]; files: DriveFile[]; /** Dentro de um jogo em pasta: nada é pulado pelo nome. */ unit?: boolean; /** Não abriu. */ lost?: boolean }
const has = (list: { name: string }[], name: string) => list.some(x => x.name.toLowerCase() === name);
const isWiiU = (l: DriveListing | Node) => { const dirs = 'dirs' in l ? l.dirs : l.folders; return ['code', 'content', 'meta'].every(n => has(dirs, n)); };

const down = (n: Node | undefined, name: string) => n?.dirs.find(d => d.name.toLowerCase() === name);
/** Pasta de jogo do PS3 (disco ou disco rígido) ou do Xbox 360. null = pasta comum. */
function unitOf(l: DriveListing | Node): '.ps3' | '.xex' | null {
  const dirs = 'dirs' in l ? l.dirs : l.folders;
  return has(dirs, 'ps3_game') || has(l.files, 'ps3_disc.sfb') || has(dirs, 'usrdir') && has(l.files, 'param.sfo') ? '.ps3' : has(l.files, 'default.xex') ? '.xex' : null;
}
/** Compactado em partes: o nome sem a parte. */
const PIECE = /^(.+?)(?:\.part\d+\.rar|\.(?:zip|rar|7z)\.\d{3}|\.[rz]\d\d)$/i;

/** Árvore de pastas do Drive, em largura e em lotes. Atalhos em círculo param no conjunto de visitadas. */
async function readTree(reader: DriveReader, roots: { id: string; name: string }[], limits: { files: number; folders: number; depth: number; units?: number }, seen: (files: number) => void, signal: AbortSignal, all = false) {
  const tops: Node[] = roots.map(r => ({ ...r, depth: 0, dirs: [], files: [], unit: all })), visited = new Set(tops.map(t => t.id)), missing: string[] = [], lost: string[] = [], left: Left = {};
  let level = [...tops], files = 0, inUnits = 0, folders = tops.length, unitFolders = 0, truncated = false;
  while (level.length) {
    const next: Node[] = [];
    for (let i = 0; i < level.length; i += level[0].depth ? BATCH : 1) {
      signal.throwIfAborted();
      const batch = level.slice(i, i + (level[0].depth ? BATCH : 1)).filter(n => {
        const full = n.unit && !all ? inUnits >= limits.units! : files >= limits.files;
        if (full) { truncated = true; n.lost = true; }
        return !full;
      });
      if (!batch.length) continue;
      let found: Map<string, DriveListing>;
      try {
        // A pasta escolhida é conferida sozinha: se ela sumiu, as outras continuam.
        if (!batch[0].depth && !all) await reader.alive(batch[0].id, signal);
        found = await reader.inside(batch.map(n => n.id), Math.max(limits.files - files, 0) + (all ? 1000 : 100_000), signal);
      } catch (err) {
        if (!batch[0].depth && !all && err instanceof DriveProblem && (err.code === 'gone' || err.code === 'denied')) { missing.push(batch[0].id); continue; }
        if (all || !batch[0].depth || !onlyThis(err)) throw err;
        // Uma pasta ruim recusa o lote inteiro: vai uma por uma, e só ela fica de fora.
        found = new Map();
        for (const n of batch) try { found.set(n.id, (await reader.inside([n.id], 100_000, signal)).get(n.id)!); } catch (e) {
          if (!onlyThis(e)) throw e;
          n.lost = true; lost.push(n.id); leave(left, 'lost', n.name);
        }
      }
      for (const node of batch) {
        const list = found.get(node.id);
        if (!list) continue;
        const unit = node.unit || isWiiU(list) || !!unitOf(list);
        node.files = list.files;
        if (list.more) truncated = true;
        if (unit && !all) inUnits += list.files.length; else files += list.files.length;
        for (const f of list.folders) {
          if (visited.has(f.id)) continue;
          if ((unit && !all ? unitFolders >= UNIT_FOLDERS : folders >= limits.folders) || node.depth >= limits.depth) { truncated = true; continue; }
          if (!unit && (skipFolder(f.name) || f.name.startsWith('.'))) { leave(left, 'folder', f.name); continue; }
          visited.add(f.id);
          if (unit && !all) unitFolders++; else folders++;
          const child: Node = { ...f, parent: node, depth: node.depth + 1, dirs: [], files: [], unit };
          node.dirs.push(child); next.push(child);
        }
      }
      seen(files + inUnits);
    }
    level = next;
  }
  return { tops, missing, lost, left, truncated: truncated || files > limits.files };
}

/** Todos os arquivos de um jogo em pasta, com nomes iguais aos do Drive: mudar um nome quebraria o jogo. */
export async function readUnit(reader: DriveReader, folder: string, signal: AbortSignal): Promise<FoundFile[]> {
  const { tops, truncated } = await readTree(reader, [{ id: folder, name: '' }], { files: UNIT_FILES, folders: FOLDERS, depth: 20 }, () => {}, signal, true);
  if (truncated) throw new DriveProblem('incomplete');
  const out = unitFiles(tops[0]);
  if (typeof out === 'string') throw new DriveProblem(out === 'denied' ? 'denied' : 'name');
  if (!out.length) throw new DriveProblem('gone');
  return out;
}
type Bad = 'name' | 'program' | 'denied' | 'unread';
function unitFiles(top: Node): FoundFile[] | Bad {
  const out: FoundFile[] = [], names = new Set<string>();
  const walk = (n: Node, rel: string): Bad | undefined => {
    if (n.lost) return 'unread';
    for (const f of n.files) {
      const at = rel + f.name, key = at.toLowerCase();
      if (PROGRAM.test(f.name)) return 'program';
      if (safeName(f.name) !== f.name || names.has(key)) return 'name';
      if (!f.ok) return 'denied';
      names.add(key);
      out.push({ id: f.id, rel: at, size: f.size, md5: f.md5 });
    }
    for (const d of n.dirs) {
      const key = (rel + d.name).toLowerCase();
      if (safeName(d.name) !== d.name || names.has(key)) return 'name';
      names.add(key);
      const bad = walk(d, rel + d.name + '\\');
      if (bad) return bad;
    }
  };
  return walk(top, '') ?? out;
}

export async function findRoms(reader: DriveReader, chosen: { id: string; name: string }[], old: FoundList | null, seen: (files: number) => void, signal: AbortSignal): Promise<FoundList> {
  const { tops, missing, lost, left, truncated } = await readTree(reader, chosen, { files: FILES, folders: FOLDERS, depth: DEPTH, units: ALL_UNITS }, seen, signal);
  const roms: FoundRom[] = [], texts: Record<string, string[]> = {};
  /** null = o Google recusou este arquivo. Não é guardado: a próxima busca tenta de novo. */
  const known = async (file: DriveFile, read: () => Promise<string[]>) => {
    const key = file.md5 + path.extname(file.name).toLowerCase(), saved = old?.texts[key] ?? texts[key];
    try { return texts[key] = Array.isArray(saved) ? saved : (await read()).slice(0, 400).map(s => s.slice(0, 400)); }
    catch (err) { if (onlyThis(err)) return null; throw err; }
  };
  const trail = (n?: Node): FoundRom['folders'] => n ? [{ id: n.id, name: n.name.slice(0, 200) }, ...trail(n.parent)] : [];
  const unit = (n: Node, ext: string, problem?: FoundRom['problem']) => {
    let size = 0, count = 0;
    const sum = (x: Node) => { for (const f of x.files) { size += f.size; count++; } x.dirs.forEach(sum); };
    sum(n);
    const { title, tags } = parseTitle(safeName(n.name) + ext), files = problem ? null : unitFiles(n);
    // Os códigos do nome da pasta não dizem nada a quem joga (a mesma limpeza do scanner).
    roms.push({ id: shortId('d', n.id), title, tags: tags.filter(t => !/^[A-Z]{4}(?:[A-Z0-9]{2})?$/.test(t) && !/^(?:[0-9A-F]{16}|unpacked|v\d+)$/i.test(t)), ext, folders: trail(n.parent ?? n), size, count, files: [], folder: n.id,
      ...(problem ? { problem } : typeof files === 'string' && { problem: files }) });
  };

  const files: FileInfo[] = [], byPath = new Map<string, { file: DriveFile; node: Node }>(), refs = new Map<string, { mtime: number; refs: string[] }>(), broken = new Set<string>(), unread = new Set<string>(), maybe = new Set<string>();
  const walk = async (n: Node, dir: string): Promise<void> => {
    signal.throwIfAborted();
    if (isWiiU(n)) {
      const app = n.dirs.find(d => d.name.toLowerCase() === 'code')!.files.find(f => f.name.toLowerCase() === 'app.xml');
      const code = app ? await known(app, async () => [tag((await reader.head(app.id, 64 * 1024, signal)).toString('utf8'), 'title_id')?.toLowerCase() ?? '']) : [], id = code?.[0] ?? '';
      if (!code) unit(n, '.wiiu', 'unread'); else if (!/^[0-9a-f]{16}$/.test(id)) unit(n, '.wiiu', 'incomplete'); else if (isBase({ id })) unit(n, '.wiiu'); else leave(left, 'update', n.name);
      return;
    }
    const tmd = n.files.find(f => f.name.toLowerCase() === 'title.tmd');
    if (tmd) {
      const code = await known(tmd, async () => [(await reader.head(tmd.id, 0x194, signal)).toString('hex', 0x18c)]), id = code?.[0] ?? '';
      if (!code) unit(n, '.wiiu', 'unread'); else if (isBase({ id })) unit(n, '.wiiu', has(n.files, 'title.tik') ? undefined : 'incomplete'); else leave(left, 'update', n.name);
      return;
    }
    const kind = unitOf(n);
    if (kind) return unit(n, kind, kind === '.xex' || has(down(down(n, 'ps3_game') ?? n, 'usrdir')?.files ?? [], 'eboot.bin') ? undefined : 'incomplete');
    // Partes de um compactado: um aviso só para todas elas.
    const pieces = new Map<string, DriveFile[]>(), cut = (f: DriveFile) => PIECE.exec(f.name)?.[1].toLowerCase();
    for (const f of n.files) { const stem = cut(f); if (stem) pieces.set(stem, [...pieces.get(stem) ?? [], f]); }
    const whole = (f: DriveFile) => { const stem = cut(f) ?? (/\.(?:rar|zip)$/i.test(f.name) ? f.name.slice(0, -4).toLowerCase() : ''); return pieces.has(stem) ? stem : null; };
    for (const f of n.files) { const stem = whole(f); if (stem && !cut(f)) pieces.get(stem)!.push(f); }
    for (const list of pieces.values()) {
      const first = list.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))[0], ext = /\.7z\.\d+$/i.test(first.name) ? '.7z' : /\.(?:zip\.\d+|z\d\d|zip)$/i.test(first.name) ? '.zip' : '.rar', { title, tags } = parseTitle(safeName(PIECE.exec(first.name)?.[1] ?? first.name.slice(0, -4)) + ext);
      roms.push({ id: shortId('d', first.id), title, tags, ext, folders: trail(n), size: list.reduce((t, f) => t + f.size, 0), count: list.length, files: [], problem: 'volumes' });
    }

    const used = new Set<string>();
    const unique = (name: string) => {
      const ext = path.extname(name), stem = name.slice(0, name.length - ext.length);
      let out = name;
      for (let i = 2; used.has(out.toLowerCase()); i++) out = `${stem} (${i})${ext}`;
      used.add(out.toLowerCase());
      return out;
    };
    for (const f of n.files.filter(x => !whole(x)).sort((a, b) => b.when.localeCompare(a.when) || a.id.localeCompare(b.id))) {
      if (files.length % 500 === 499) await tick();
      let name = safeName(f.name);
      const ext = path.extname(name).toLowerCase();
      if (IMAGES.has(ext)) continue;
      const not = PROGRAM.test(name) ? 'program' : biosSums.has(f.md5) ? 'bios' : !ext || AUX.test(name) ? 'notes' : notGame(name, ext);
      if (not && not !== 'maybe') { leave(left, not, f.name); continue; }
      // EBOOT.PBP não diz qual é o jogo: vale o nome da pasta dele.
      if (/^eboot\.pbp$/i.test(name) && n.parent) name = safeName(n.name, 140) + ext;
      const full = path.join(dir, unique(name));
      files.push({ path: full, size: f.size, mtime: 0 });
      byPath.set(full.toLowerCase(), { file: f, node: n });
      if (not) maybe.add(full.toLowerCase());
      if (LISTS.test(name)) {
        const names = f.size > LIST_LIMIT ? [] : await known(f, async () => listedNames(ext, (await reader.head(f.id, LIST_LIMIT, signal)).toString('utf8').replace(/^\uFEFF/, '')));
        // Sem a lista, as faixas com o nome dela vão junto: soltas, pareceriam jogos.
        const stem = name.slice(0, -ext.length).toLowerCase(), own = (x: string) => { const at = /^(.*?)(?: \(track.*)?\.(?:bin|img|iso|raw|wav)$/i.exec(x)?.[1]; return at?.toLowerCase() === stem; };
        const inside = besideList(dir, names ?? n.files.map(x => safeName(x.name)).filter(own));
        refs.set(full.toLowerCase(), { mtime: 0, refs: inside });
        if (!names) unread.add(full.toLowerCase());
        else if (!names.length || inside.length < names.length) broken.add(full.toLowerCase());
      }
    }
    for (const d of n.dirs) await walk(d, path.join(dir, unique(safeName(d.name) || '_')));
  };
  for (const [i, top] of tops.entries()) if (!missing.includes(top.id)) await walk(top, path.join(ROOT, String(i)));

  // O cache do agrupador tem limite; as listas daqui já estão todas lidas, então ele nunca procura no disco.
  const cache = { get: (k: string) => refs.get(k) ?? { mtime: 0, refs: [] }, set: () => cache, size: 0 } as unknown as Map<string, { mtime: number; refs: string[] }>;
  const sets = new Map<string, { main: FileInfo; files: FileInfo[]; title: string; tags: string[]; discs: number[]; total: number; problem?: FoundRom['problem'] }>();
  for (const g of await groupGames(ROOT, files, new Map(), cache)) {
    const main = g.files[0], ext = path.extname(main.path).toLowerCase(), all = parseTitle(path.basename(main.path)).tags, track = all.some(t => TRACK.test(t)) && !LISTS.test(ext);
    if (!consolesFor(ext).length) { for (const f of g.files) leave(left, ext, path.basename(f.path)); continue; }
    const members = new Set(g.files.map(f => f.path.toLowerCase()));
    const wanted = g.files.flatMap(f => refs.get(f.path.toLowerCase())?.refs ?? []);
    const problem: FoundRom['problem'] = g.files.some(f => unread.has(f.path.toLowerCase())) ? 'unread' : g.files.some(f => broken.has(f.path.toLowerCase())) || track ? 'incomplete'
      : !wanted.every(w => members.has(w.toLowerCase())) ? wanted.length >= LIMITS.files ? 'parts' : 'incomplete' : undefined;
    const numbers = g.files.flatMap(f => { const t = parseTitle(path.basename(f.path)).tags.map(x => DISC_TAG.exec(x)).find(Boolean); return t && (LISTS.test(f.path) || !LISTS.test(ext)) ? [Number(t[2])] : []; });
    const total = Math.max(0, ...all.map(t => Number(/\bof\s+(\d+)/i.exec(t)?.[1] ?? 0)));
    const tags = g.tags.filter(t => !TRACK.test(t)), dir = path.dirname(main.path);
    // "Jogo (Disc 1).cue" e "Jogo (Disc 2).cue" são o mesmo jogo: vêm juntos. Faixas soltas sem .cue também contam uma vez só.
    const key = track || !/\.m3u$/.test(ext) && all.some(t => DISC_TAG.test(t)) ? [dir, g.title, ext, ...tags].join('|').toLowerCase() : main.path;
    const same = sets.get(key);
    if (same) { same.files.push(...g.files.filter(f => !same.files.includes(f))); same.discs.push(...numbers); same.total = Math.max(same.total, total); same.problem ??= problem; continue; }
    sets.set(key, { main, files: [...g.files], title: g.title, tags, discs: /\.m3u$/.test(ext) ? [] : numbers, total, problem });
  }
  const same = new Set<string>();
  for (const s of sets.values()) {
    const at = (f: FileInfo) => byPath.get(f.path.toLowerCase())!, from = at(s.main), ext = path.extname(s.main.path).toLowerCase();
    const discs = [...new Set(s.discs)].sort((a, b) => a - b);
    // O disco principal é sempre o primeiro.
    if (discs.length) s.files.sort((a, b) => a.path.localeCompare(b.path, 'en', { numeric: true }));
    const main = discs.length ? s.files.find(f => path.extname(f.path).toLowerCase() === ext)! : s.main;
    let problem = s.problem;
    if (discs.length && (discs.some((n, i) => n !== i + 1) || s.total > discs.length)) problem ??= 'incomplete';
    if (s.files.length > LIMITS.files) problem ??= 'parts';
    if (s.files.some(f => !at(f).file.ok)) problem ??= 'denied';
    const dir = path.dirname(s.main.path), list = [main, ...s.files.filter(f => f !== main)].map(f => ({ id: at(f).file.id, rel: path.relative(dir, f.path), size: f.size, md5: at(f).file.md5 }));
    // O mesmo arquivo em duas pastas do Drive aparece uma vez.
    const sum = list.map(f => f.md5).sort().join();
    if (same.has(sum)) continue;
    same.add(sum);
    roms.push({ id: shortId('d', at(main).file.id), title: s.title, tags: s.tags, ext, folders: trail(from.node), size: list.reduce((n, f) => n + f.size, 0), count: list.length, files: list, ...(problem && { problem }), ...(maybe.has(main.path.toLowerCase()) && { maybe: true }) });
  }
  const ids = new Set<string>();
  return { at: Date.now(), roms: roms.filter(r => !ids.has(r.id) && ids.add(r.id)), left, truncated, missing, lost, texts };
}
