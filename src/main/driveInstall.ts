// Instalação das ROMs do Google Drive: fila com um jogo por vez, retomada e conferência.
//
//  1. Tudo é baixado em <disco>\GameModeLauncher\baixando\<pedido>\<arquivo>.parte, na mesma unidade do destino.
//  2. Tamanho e MD5 iguais aos do Drive → o arquivo perde o ".parte". Sem isso ele nunca sai daquela pasta.
//     Um compactado é aberto ali mesmo, numa pasta nova (archive.ts); o que está dentro passa a ser a lista de arquivos do
//     pedido. Ele só é apagado depois do jogo no lugar e registrado: se algo falhar, dá para tentar de novo sem baixar.
//  3. Com o jogo inteiro pronto, ele muda para <disco>\GameModeLauncher\roms\<Família>\<Console>\, sem nunca trocar o que
//     já existe lá, e a leitura normal do Retrô o põe na biblioteca.
//
// O registro (instalados.json) é gravado antes da mudança. Só o que está nele, e ainda igual, pode ser desinstalado.
import { createHash, randomBytes, randomUUID, type Hash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, renameSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { clash, openPacked, unpack } from './archive';
import { DriveProblem, problemOf, sleep, type DriveReader } from './driveApi';
import type { FoundFile } from './driveScan';
import { readJson, writeJson } from './jsonFile';
import { noLinks } from './realPath';
import { gamesInside, type Inside } from './retroScan';
import { DRIVE_TEXT, familyOf, PACK_CODES, plainName, PROGRAM, safeName, type DriveCode, type DriveDisk, type DriveJob, type DrivePhase, type DriveRemoval } from '../shared/driveRoms';
import { absPath, systemById, validSystem } from '../shared/retro';

/** Restos que o macOS e o Windows deixam em compactados. */
const JUNK = /(?:^|\\)(?:__MACOSX(?:\\|$)|\._[^\\]*$|\.DS_Store$|Thumbs\.db$|desktop\.ini$)/i;
const HOME = 'GameModeLauncher', PART = '.parte', MB = 1024 ** 2;
const FAT_LIMIT = 4 * 1024 ** 3 - 1;

interface Job {
  id: string; rom: string; title: string; system: string; root: string; disk: string;
  /** Qual disco é (volumeOf). Falta nos pedidos antigos e quando o Windows não diz. */
  vol?: string;
  /** Pasta do jogo dentro da do console. null = um arquivo só, solto na pasta do console. */
  folder: string | null;
  /** Vazio enquanto a pasta de um jogo do Wii U não foi listada. */
  files: FoundFile[];
  /** Jogo em pasta: id dela no Drive. `size` vale até a lista chegar; `stale` pede a lista de novo. */
  unit?: string; size?: number; stale?: boolean;
  /** Compactados do jogo, com nomes simples dados pelo launcher. `name` = nome do jogo no Drive; `grow` = tamanho extraído esperado. */
  pack?: { name: string; grow: number; files: FoundFile[] };
  /** Já extraído: pasta, dentro da de trabalho, onde estão os `files`. */
  out?: string;
  /** Quantos jogos vieram no compactado, quando é mais de um. */
  many?: number;
  phase: DrivePhase; code?: DriveCode; received: number;
  /** A mudança para a pasta final já começou: o que estiver igual lá é deste pedido. */
  placing?: boolean;
  /** Os arquivos já estão na pasta do console: cancelar não apaga nada. */
  placed?: boolean;
}
export interface InstalledFile { path: string; size: number; md5: string; mtime: number }
export interface Installed { rom: string; title: string; system: string; root: string; /** Como em Job. */ vol?: string; /** Pasta própria do jogo. */ folder: string | null; files: InstalledFile[]; at: number }
export interface Volume { root: string; label: string; /** 'FAT32', 'NTFS'… vazio = não se sabe. */ system: string; removable: boolean }

export interface DriveInstallOptions {
  dir: string;
  reader: Pick<DriveReader, 'open' | 'about'>;
  /** Todos os arquivos de um jogo em pasta. */
  unit: (folder: string, signal: AbortSignal) => Promise<FoundFile[]>;
  volumes: () => Volume[];
  playing: () => boolean;
  whilePlaying: () => boolean;
  /** A pasta pode entrar na biblioteca? Devolve o motivo quando não pode. */
  accepts: (system: string, dir: string, sub: boolean) => string | null;
  /** Registra a pasta do console, se faltar, e lê de novo. Devolve o id do jogo. */
  deliver: (system: string, dir: string, files: string[]) => Promise<string | null>;
  trash: (file: string) => Promise<void>;
  changed: () => void;
  progress: () => void;
  tuning?: { /** Folga que nunca é usada. */ spare?: number; /** De quanto em quanto o que chegou é firmado no disco. */ sync?: number; wait?: number; maxWait?: number; poll?: number; stall?: number; /** tar.exe, trocado nos testes. */ tar?: string };
}

const exists = (file: string) => fs.lstat(file).catch((err: NodeJS.ErrnoException) => { if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return null; throw err; });
const inside = (dir: string, file: string) => { const rel = path.relative(dir, file); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel); };
const yieldNow = () => new Promise<void>(resolve => setImmediate(resolve));
/** Pausa pedida pelo próprio launcher, porque um jogo abriu. */
class Playing extends Error { name = 'Playing'; }

/**
 * Número de série do volume: a letra sozinha não basta, porque outro pendrive pode ganhar a mesma. Só os 32 bits de baixo,
 * que são iguais nas duas formas em que o Windows o informa. '' = não se sabe, e aí vale só a letra.
 */
const volumeOf = (st: { dev: bigint } | null) => { const n = BigInt.asUintN(32, st?.dev ?? 0n); return n ? String(n) : ''; };
interface Place { root: string; vol?: string }
/** 'on' = o mesmo disco de quando o jogo foi pedido. 'other' = a letra existe, com outro número: outro pendrive, ou o mesmo formatado. */
export type DiskState = 'on' | 'other' | 'off';
export async function diskState({ root, vol }: Place): Promise<DiskState> {
  const st = await fs.stat(root, { bigint: true }).catch(() => null), now = volumeOf(st);
  return !st?.isDirectory() ? 'off' : !vol || !now || vol === now ? 'on' : 'other';
}
const present = async (at: Place) => { if (await diskState(at) !== 'on') throw new DriveProblem('disk-gone'); };
/** Cria cada pasta que falta e recusa atalhos: uma junção no caminho levaria o jogo para outro lugar. */
export async function makeDir(disk: Place, parts: string[]) {
  await present(disk);
  let at = disk.root;
  for (const part of parts) {
    at = path.join(at, part);
    await fs.mkdir(at).catch((err: NodeJS.ErrnoException) => { if (err.code !== 'EEXIST') throw err; });
    const st = await fs.lstat(at);
    if (!st.isDirectory() || st.isSymbolicLink()) throw new DriveProblem('write');
  }
  if (!await noLinks(at)) throw new DriveProblem('write');
  return at;
}
/** O mesmo arquivo com dois nomes, e não dois arquivos iguais. */
async function twoNames(a: string, b: string) {
  const [x, y] = await Promise.all([a, b].map(f => fs.lstat(f, { bigint: true }).catch(() => null)));
  return !!x?.isFile() && !!y?.isFile() && x.ino > 0n && x.ino === y.ino && x.dev === y.dev;
}
/** Muda o nome sem nunca trocar o que já existe. O rename do Windows trocaria sem avisar. */
async function moveNew(from: string, to: string) {
  try { await fs.link(from, to); } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') throw new DriveProblem('exists');
    if (code === 'ENOENT') throw err;
    // exFAT e FAT32 não têm esse recurso: confere e muda em seguida.
    if (await exists(to)) throw new DriveProblem('exists');
    return fs.rename(from, to);
  }
  await fs.unlink(from);
}
async function sumOf(file: string, hash: Hash, signal?: AbortSignal, end?: number) {
  if (end === 0) return hash;
  for await (const chunk of createReadStream(file, { highWaterMark: 256 * 1024, ...(end !== undefined && { end: end - 1 }) })) { signal?.throwIfAborted(); hash.update(chunk as Buffer); await yieldNow(); }
  return hash;
}
const sameFile = async (file: string, want: { size: number; md5: string }, signal?: AbortSignal) => {
  const st = await exists(file);
  return !!st?.isFile() && st.size === want.size && (await sumOf(file, createHash('md5'), signal)).digest('hex') === want.md5;
};

/** A pasta mais funda que tem todos os jogos. */
function topOf(games: Inside[]) {
  let top = games[0].folder ? games[0].at[0] : path.dirname(games[0].at[0]);
  for (const p of games.flatMap(g => g.folder ? g.at : g.at.map(f => path.dirname(f)))) while (p !== top && !inside(top, p)) top = path.dirname(top);
  return top;
}
/** Arquivos que valem. Num jogo em pasta tudo faz parte. Em volta de um disco, programas não têm o que fazer. */
async function contents(top: string, whole: boolean) {
  return (await fs.readdir(top, { withFileTypes: true, recursive: true })).filter(e => e.isFile()).map(e => path.relative(top, path.join(e.parentPath, e.name))).filter(rel => !JUNK.test(rel) && (whole || !PROGRAM.test(rel)));
}

const sizeOf = (j: Pick<Job, 'files' | 'size'>) => j.files.length ? j.files.reduce((n, f) => n + f.size, 0) : j.size ?? 0;
const BIG = 8 * MB;

const goodRel = (rel: unknown, any = false) => typeof rel === 'string' && rel.length < 400 && (any || !PROGRAM.test(rel)) && rel.split('\\').every(p => any ? plainName(p) : !!p && safeName(p) === p);
const goodFile = (f: FoundFile, any = false) => !!f && typeof f.id === 'string' && /^[\w-]{1,200}$/.test(f.id) && goodRel(f.rel, any) && Number.isSafeInteger(f.size) && f.size >= 0 && /^[a-f0-9]{32}$/.test(f.md5);
/** Pasta de uma extração. O nome muda a cada tentativa: um tar.exe que sobrou de uma queda não mexe na nova. */
const OUT = /^x[0-9a-f]{6}$/;
const goodVol = (v: unknown) => v === undefined || typeof v === 'string' && /^\d{1,10}$/.test(v);
const goodJob = (j: Job) => !!j && /^[0-9a-f]{12}$/.test(j.id) && typeof j.rom === 'string' && typeof j.title === 'string' && validSystem(j.system) && absPath(j.root) && typeof j.disk === 'string' && goodVol(j.vol) &&
  (j.folder === null || goodRel(j.folder) && !j.folder.includes('\\')) && (j.unit === undefined || typeof j.unit === 'string' && /^[\w-]{1,200}$/.test(j.unit) && j.folder !== null && Number.isSafeInteger(j.size)) && Array.isArray(j.files) && (j.files.length > 0 || !!j.unit) && j.files.every(f => goodFile(f, j.out !== undefined)) &&
  (j.pack === undefined ? j.out === undefined : Array.isArray(j.pack.files) && j.pack.files.length > 0 && j.pack.files.every(f => goodFile(f)) && typeof j.pack.name === 'string' && Number.isSafeInteger(j.pack.grow) && (j.out === undefined || goodRel(j.out, true) && OUT.test(j.out.split('\\')[0])));
const goodInstalled = (g: Installed) => !!g && typeof g.rom === 'string' && typeof g.title === 'string' && validSystem(g.system) && absPath(g.root) && goodVol(g.vol) && (g.folder === null || goodRel(g.folder)) &&
  Array.isArray(g.files) && g.files.length > 0 && g.files.every(f => absPath(f?.path) && inside(consoleDir(g.root, g.system), f.path) && Number.isSafeInteger(f.size) && /^[a-f0-9]{32}$/.test(f.md5));

const consoleParts = (system: string) => [HOME, 'roms', familyOf(system), safeName(systemById(system)!.name)];
export const consoleDir = (root: string, system: string) => path.join(root, ...consoleParts(system));

export class DriveInstaller {
  private jobs: Job[] = [];
  private games: Installed[] = [];
  private done: DriveJob[] = [];
  private current?: { job: Job; stop: AbortController; run: Promise<void> };
  /** Bytes prontos de cada arquivo do pedido atual. */
  private got = new Map<string, number>();
  private live = new Map<string, { hash: Hash; size: number }>();
  /** Partes já conferidas nesta sessão. As de antes perdem o último trecho, que uma queda de energia pode ter estragado. */
  private trusted = new Set<string>();
  private retryAt = 0;
  /** Extração em andamento. */
  private open?: { done: number; total: number };
  private speed = 0; private mark = { at: 0, bytes: 0 };
  private told = 0;
  private enabled = false;
  private tokens = new Map<string, Volume & Place>();
  private removal?: { token: string; until: number; game: Installed; same: InstalledFile[] };
  private lastDisk = '';
  /** Um arquivo de estado estava ilegível: o que aconteceu com ele. */
  notice?: string;
  private readonly t: Required<NonNullable<DriveInstallOptions['tuning']>>;

  constructor(private readonly o: DriveInstallOptions) {
    this.t = { spare: 512 * MB, sync: 64 * MB, wait: 2000, maxWait: 300_000, poll: 3000, stall: 45_000, tar: undefined!, ...o.tuning };
    const queue = this.load<Job>('fila.json', 'jobs', goodJob), games = this.load<Installed>('instalados.json', 'games', goodInstalled);
    this.jobs = queue.items.map(j => ({ ...j, received: Number(j.received) || 0, phase: ['paused', 'question', 'error'].includes(j.phase) ? j.phase : 'queued' }));
    this.lastDisk = typeof queue.disk === 'string' ? queue.disk : '';
    this.games = games.items;
    // O recuperado é firmado já: sem isso, a próxima abertura não acharia nem o principal nem a cópia inteira.
    try { if (queue.fix) this.save(); if (games.fix) this.saveGames(); } catch { /* sem espaço, por exemplo: a próxima gravação tenta de novo */ }
  }
  private file(name: string) { return path.join(this.o.dir, name); }
  /**
   * Lê um arquivo de estado. Estragado, ele é guardado com outro nome (nunca perdido) e vale a cópia, gravada logo depois
   * do principal: uma queda no meio sempre deixa um dos dois inteiro.
   */
  private load<T>(name: string, key: 'jobs' | 'games', good: (item: T) => boolean): { items: T[]; disk?: unknown; fix?: boolean } {
    const file = this.file(name), copy = file + '.copia';
    // Um item com defeito não leva os outros junto, no principal nem na cópia.
    const read = (from: string) => { const v = readJson<Record<string, unknown>>(from), all = v?.[key]; return Array.isArray(all) ? { items: (all as T[]).filter(good), whole: (all as T[]).every(good), disk: v!.disk } : null; };
    const first = read(file);
    if (first?.whole) return first;
    const second = read(copy), broken = existsSync(file);
    if (!broken && !existsSync(copy)) return { items: [] };
    const best = second && (second.whole || second.items.length >= (first?.items.length ?? 0)) ? second : first ?? { items: [] };
    const aside = (from: string, end: string) => { try { renameSync(from, this.file(name.replace('.json', '') + '-ilegivel-' + Date.now() + end + '.json')); return true; } catch { return false; /* preso por outro programa */ } };
    const fix = (!broken || aside(file, '')) && (!!second?.whole || !existsSync(copy) || aside(copy, '-copia'));
    if (!broken && second?.whole) return { ...best, fix };
    const what = name === 'fila.json' ? 'A lista de downloads' : 'O registro dos jogos instalados pelo Google Drive';
    this.notice = [this.notice, second?.whole ? what + ' estava com defeito e foi recuperado da cópia. O arquivo com defeito foi guardado.'
      : what + ' estava com defeito e não deu para recuperar tudo. Nenhum jogo foi apagado, e o arquivo com defeito foi guardado.'].filter(Boolean).join(' ');
    return { ...best, fix };
  }
  private keep(name: string, value: unknown) {
    const file = this.file(name);
    writeJson(file, value);
    // Só depois do principal estar firme no disco.
    try { copyFileSync(file, file + '.copia.tmp'); renameSync(file + '.copia.tmp', file + '.copia'); } catch { /* a próxima gravação tenta de novo */ }
  }
  private save() { this.keep('fila.json', { jobs: this.jobs, disk: this.lastDisk }); }
  private saveGames() { this.keep('instalados.json', { games: this.games }); }

  /** Continua o que ficou pela metade. */
  start() { this.enabled = true; this.next(); }
  async stop() { this.enabled = false; this.current?.stop.abort(); await this.current?.run; }
  get installed(): readonly Installed[] { return this.games; }
  busy(rom: string) { return this.jobs.some(j => j.rom === rom); }

  list(): DriveJob[] {
    return [...this.jobs.map(j => {
      const now = this.current?.job === j, open = now && j.phase === 'extracting' ? this.open ?? { done: 0, total: j.pack?.grow || sizeOf(j) } : undefined, total = open?.total ?? sizeOf(j), received = open?.done ?? (now && this.got.size ? this.received() : j.received), moving = now && j.phase === 'downloading' && this.speed > 0;
      return { id: j.id, rom: j.rom, title: j.title, system: j.system, disk: j.disk, phase: j.phase, received, total, speed: moving ? Math.round(this.speed) : 0,
        eta: moving ? Math.ceil((total - received) / this.speed) : null, ...(j.code && ['error', 'waiting', 'question'].includes(j.phase) && { code: j.code, message: DRIVE_TEXT[j.code] }),
        ...(j.phase === 'waiting' && { retryAt: this.retryAt }), ...(j.placed && { placed: true }) };
    }), ...this.done];
  }
  private received() { let n = 0; for (const v of this.got.values()) n += v; return n; }

  // ---- discos ----
  async disks(size: number, biggest: number): Promise<DriveDisk[]> {
    this.tokens.clear();
    const out: DriveDisk[] = [];
    for (const v of this.o.volumes()) {
      const st = await Promise.race([fs.statfs(v.root).catch(() => null), sleep(3000).then(() => null)]);
      if (!st?.blocks) continue;
      const token = randomUUID(), free = Math.max(0, st.bavail * st.bsize - this.pending(v.root));
      const vol = await Promise.race([fs.stat(v.root, { bigint: true }).then(volumeOf, () => ''), sleep(3000).then(() => '')]);
      this.tokens.set(token, { ...v, ...(vol && { vol }) });
      out.push({ token, label: v.label, free, total: st.blocks * st.bsize, suggested: false,
        ...(free < size + this.t.spare ? { problem: 'Não cabe neste disco.' } : /^FAT/i.test(v.system) && biggest > FAT_LIMIT && { problem: 'Este disco é FAT32 e não aceita arquivos de 4 GB ou mais.' }),
        ...(v.removable && { warning: 'Disco removível: o jogo só abre com ele ligado.' }) });
    }
    const fit = out.filter(d => !d.problem), last = fit.find(d => d.label === this.lastDisk);
    // Sem uma escolha anterior, o fixo com mais espaço.
    const best = last ?? fit.sort((a, b) => Number(!!a.warning) - Number(!!b.warning) || b.free - a.free)[0];
    if (best) best.suggested = true;
    return out;
  }
  /** O que os outros pedidos ainda vão ocupar neste disco. */
  private pending(root: string) {
    return this.jobs.filter(j => j.root === root).reduce((n, j) => n + Math.max(0, sizeOf(j) - (this.current?.job === j && this.got.size ? this.received() : j.received)) + this.growing(j), 0);
  }

  /** O que a extração deste pedido ainda vai ocupar. */
  private growing(j: Job) { return !j.pack || j.out !== undefined ? 0 : Math.max(0, this.current?.job === j && this.open ? this.open.total - this.open.done : j.pack.grow); }

  // ---- fila ----
  async add(rom: { id: string; title: string; system: string; files: FoundFile[]; /** Jogo em pasta, listado depois: id no Drive e tamanho visto na busca. */ unit?: string; size: number; /** Compactado: nome do jogo e tamanho extraído esperado. */ pack?: { name: string; grow: number } }, token: unknown) {
    const volume = typeof token === 'string' ? this.tokens.get(token) : undefined;
    if (!volume) throw new Error('A lista de discos mudou. Escolha o disco de novo.');
    if (this.busy(rom.id)) throw new Error('Este jogo já está na fila.');
    if (this.jobs.length >= 200) throw new Error('A fila está cheia. Espere alguns downloads terminarem.');
    await present(volume);
    if (!rom.unit && !rom.files.length || !rom.files.every(f => goodFile(f))) throw new DriveProblem('name');
    const size = sizeOf(rom), st = await fs.statfs(volume.root).catch(() => null);
    if (!st) throw new DriveProblem('disk-gone');
    if (st.bavail * st.bsize - this.pending(volume.root) < size + (rom.pack?.grow ?? 0) + this.t.spare) throw new DriveProblem('disk-full');
    if (/^FAT/i.test(volume.system) && rom.files.some(f => f.size > FAT_LIMIT)) throw new Error('Este disco é FAT32 e não aceita arquivos de 4 GB ou mais. Escolha outro.');
    // Vários arquivos vão numa pasta própria: "track01.bin" existe em muitos jogos.
    const folder = rom.pack ? safeName(rom.pack.name, 80) || 'Jogo' : rom.unit || rom.files.length > 1 ? safeName(rom.title, 80) || 'Jogo' : null;
    // O tar.exe só entende letras simples na linha de comando: o compactado ganha um nome nosso.
    const packs = rom.pack ? rom.files.map((f, i) => ({ ...f, rel: `pacote${i + 1}${path.extname(f.rel).toLowerCase()}` })) : [];
    const job: Job = { id: randomBytes(6).toString('hex'), rom: rom.id, title: rom.title.slice(0, 200), system: rom.system, root: volume.root, disk: volume.label, ...(volume.vol && { vol: volume.vol }), folder, files: rom.files, ...(rom.pack && { files: packs, pack: { ...rom.pack, files: packs } }), ...(rom.unit && { unit: rom.unit, size: rom.size }), phase: 'queued', received: 0 };
    const refused = this.o.accepts(job.system, consoleDir(job.root, job.system), folder !== null);
    if (refused) throw new Error(refused);
    if (this.targets(job).some(t => t.length > 255)) throw new DriveProblem('name');
    if (this.busy(rom.id)) throw new Error('Este jogo já está na fila.');
    this.jobs.push(job);
    this.lastDisk = volume.label;
    this.done = this.done.filter(d => d.rom !== rom.id);
    this.save(); this.o.changed(); this.next();
    return job.id;
  }

  async act(id: unknown, action: unknown) {
    const job = this.jobs.find(j => j.id === id);
    if (!job) { const before = this.done.length; this.done = this.done.filter(d => d.id !== id); if (before !== this.done.length) return this.o.changed(); throw new Error('Este download não está mais na fila.'); }
    if (action === 'pause') {
      if (job.phase === 'finishing') throw new Error('Este jogo já está terminando.');
      if (job.phase === 'question' || job.phase === 'error') return;
      await this.halt(job, 'paused');
    } else if (action === 'resume') {
      if (!['paused', 'error'].includes(job.phase)) { if (job.phase === 'waiting') this.wake?.(); return; }
      // Um compactado que não serviu pode ter sido trocado no Drive. Sem conexão, vale o que já foi baixado.
      if (job.code === 'changed') await this.renew(job); else if (job.pack && job.code && PACK_CODES.includes(job.code)) await this.renew(job).catch(() => {});
      job.phase = 'queued'; job.code = undefined;
    } else if (action === 'both') {
      if (job.phase !== 'question') throw new Error('Este download não está esperando uma resposta.');
      await this.otherName(job);
      job.phase = 'queued'; job.code = undefined; job.placing = undefined;
    } else if (action === 'cancel') {
      if (this.current?.job === job && job.phase === 'finishing') throw new Error('Este jogo já está terminando.');
      await this.halt(job, 'paused');
      // Parou no meio da mudança de pasta: nada fica pela metade no console.
      if (job.placing) try { await this.undo(job); } catch (err) {
        const { code } = await this.explain(job, err);
        // Sem o disco não dá para desfazer: o pedido espera por ele, com tudo anotado.
        if (code === 'disk-gone') { this.set(job, 'error', code); this.save(); this.next(); throw new Error('O disco deste jogo não está disponível. Ligue o disco para cancelar.'); }
      }
      await this.clean(job);
      this.jobs = this.jobs.filter(j => j !== job);
    } else throw new Error('Ação inválida.');
    this.save(); this.o.changed(); this.next();
  }
  private wake?: () => void;
  private halting = new Set<Job>();
  /** Para o pedido, se for o atual, e só volta quando o arquivo estiver fechado. */
  private async halt(job: Job, phase: DrivePhase) {
    const now = this.current;
    // Sem a marca, a fila pegaria este mesmo pedido de novo assim que ele parasse.
    this.halting.add(job);
    try { if (now?.job === job) { now.stop.abort(); await now.run; } } finally { this.halting.delete(job); }
    if (this.jobs.includes(job)) { job.phase = phase; job.code = undefined; }
  }
  /** Login de volta: o que parou por causa dele continua. */
  signedIn() { for (const j of this.jobs) if (j.phase === 'error' && (j.code === 'login' || j.code === 'scope')) { j.phase = 'queued'; j.code = undefined; } this.save(); this.next(); }
  /** Conta desligada: a fila fica guardada, parada. */
  async signedOut() {
    const on = this.enabled;
    await this.stop();
    for (const j of this.jobs) if (['queued', 'waiting', 'playing', 'checking', 'downloading', 'extracting'].includes(j.phase)) { j.phase = 'error'; j.code = 'login'; }
    this.save();
    this.enabled = on;
  }

  private next() {
    if (!this.enabled || this.current) return;
    const job = this.jobs.find(j => j.phase === 'queued' && !this.halting.has(j));
    if (!job) return;
    const stop = new AbortController();
    this.current = { job, stop, run: Promise.resolve() };
    this.current.run = this.work(job, stop.signal).catch(() => {}).finally(() => { this.current = undefined; this.got.clear(); this.speed = 0; this.o.changed(); this.next(); });
  }
  private set(job: Job, phase: DrivePhase, code?: DriveCode) { job.phase = phase; job.code = code; this.o.changed(); }

  private async work(job: Job, signal: AbortSignal) {
    let fails = 0, before = -1;
    for (;;) {
      try {
        await this.quiet(job, signal);
        await present(job);
        if (job.unit && (!job.files.length || job.stale)) await this.listUnit(job, signal);
        if (!job.placing || !await this.moved(job)) {
          this.set(job, 'checking');
          if ((!job.pack || job.out !== undefined) && await this.already(job, signal)) return await this.finish(job, false);
          job.placed = undefined;
          if (!job.pack) await this.fetchAll(job, signal);
          else if (await this.unpacked(job, signal) && await this.already(job, signal)) return await this.finish(job, false);
        }
        signal.throwIfAborted();
        return await this.finish(job, true);
      } catch (err) {
        // Parado enquanto conferia: vale o que já se sabia, não zero.
        if (this.got.size) job.received = this.received();
        if (signal.aborted) { if (['checking', 'downloading', 'waiting', 'playing', 'extracting'].includes(job.phase)) job.phase = 'queued'; this.save(); return; }
        if (err instanceof Playing) continue;
        const problem = await this.explain(job, err);
        if (problem.soft) {
          // Se andou desde a última queda, a espera recomeça pequena.
          fails = job.received > before ? 1 : fails + 1; before = job.received;
          const ms = Math.min(this.t.maxWait, this.t.wait * 2 ** (fails - 1));
          this.retryAt = Date.now() + ms;
          this.set(job, 'waiting', problem.code);
          await Promise.race([sleep(ms, signal).catch(() => {}), new Promise<void>(resolve => { this.wake = resolve; })]);
          this.wake = undefined;
          if (signal.aborted) { job.phase = 'queued'; this.save(); return; }
          continue;
        }
        this.set(job, problem.code === 'exists' ? 'question' : 'error', problem.code);
        this.save();
        return;
      }
    }
  }
  /** Jogo em pasta: a lista completa só chega agora, com o pedido já na fila. */
  private async listUnit(job: Job, signal: AbortSignal) {
    this.set(job, 'checking');
    const files = await this.o.unit(job.unit!, signal);
    if (!files.every(f => goodFile(f))) throw new DriveProblem('name');
    const now = new Map(files.map(f => [f.rel, f.md5]));
    // O que mudou no Drive desde a última vez não serve mais.
    for (const f of job.files) if (now.get(f.rel) !== f.md5) await this.drop(job, f);
    job.files = files; job.stale = undefined;
    if (this.targets(job).some(t => t.length > 255)) throw new DriveProblem('name');
    if (/^FAT/i.test(this.o.volumes().find(v => v.root === job.root)?.system ?? '') && files.some(f => f.size > FAT_LIMIT)) throw new DriveProblem('fat');
    this.save();
  }
  private async drop(job: Job, f: FoundFile) {
    const file = path.join(this.workDir(job), f.rel);
    for (const end of ['', PART]) { this.live.delete(file + end); await fs.unlink(file + end).catch(() => {}); }
  }
  private async explain(job: Job, err: unknown): Promise<DriveProblem> {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOSPC') return new DriveProblem('disk-full');
    if (typeof code === 'string' && /^E[A-Z]+$/.test(code)) return new DriveProblem(await diskState(job) === 'on' ? 'write' : 'disk-gone');
    const problem = problemOf(err);
    // O tar.exe só diz que falhou. O disco que sumiu ou encheu não é defeito do compactado.
    if (job.pack && PACK_CODES.includes(problem.code)) {
      if (await diskState(job) !== 'on') return new DriveProblem('disk-gone');
      const st = problem.code === 'archive' && await fs.statfs(job.root).catch(() => null);
      if (st && st.bavail * st.bsize < 16 * MB) return new DriveProblem('disk-full');
    }
    return problem;
  }
  /** Espera o jogo aberto fechar. */
  private async quiet(job: Job, signal: AbortSignal) {
    while (this.o.playing() && !this.o.whilePlaying()) { if (job.phase !== 'playing') this.set(job, 'playing'); await sleep(this.t.poll, signal); }
  }

  // ---- download ----
  private workDir = (job: Job) => path.join(job.root, HOME, 'baixando', job.id);
  /** Onde os `files` do pedido esperam a mudança: a pasta de trabalho ou, num compactado, a do jogo já extraído. */
  private stock = (job: Job) => path.join(this.workDir(job), job.out ?? '');
  private async space(job: Job, need: number) {
    await present(job);
    const st = await fs.statfs(job.root).catch(() => null);
    if (!st) throw new DriveProblem('disk-gone');
    if (st.bavail * st.bsize < need + this.t.spare) throw new DriveProblem('disk-full');
  }
  private async fetchAll(job: Job, signal: AbortSignal) {
    const work = await makeDir(job, [HOME, 'baixando', job.id]);
    const got = new Map<string, number>();
    for (const [i, f] of job.files.entries()) {
      if (i % 200 === 199) await yieldNow();
      const at = path.join(work, f.rel), ready = await exists(at), part = ready ? null : await exists(at + PART);
      got.set(f.rel, Math.min(f.size, (ready ?? part)?.size ?? 0));
    }
    signal.throwIfAborted();
    this.got = got;
    await this.space(job, job.files.reduce((n, f) => n + f.size, 0) - this.received() + this.growing(job));
    this.speed = 0; this.mark = { at: Date.now(), bytes: this.received() };
    this.set(job, 'downloading');
    // Arquivos pequenos (jogos em pasta têm milhares) vão de quatro em quatro; os grandes, um por vez.
    const small = job.files.filter(f => f.size < BIG), big = job.files.filter(f => f.size >= BIG);
    const attempt = new AbortController(), both = AbortSignal.any([signal, attempt.signal]);
    let failed: unknown;
    const lane = async (list: FoundFile[]) => {
      for (let f = list.shift(); f && !both.aborted; f = list.shift()) try { await this.fetch(job, work, f, both); } catch (err) { failed ??= err; attempt.abort(); return; }
    };
    await Promise.all([1, 2, 3, 4].map(() => lane(small)));
    if (!failed) await lane(big);
    signal.throwIfAborted();
    if (failed) throw failed;
  }

  private async fetch(job: Job, work: string, f: FoundFile, signal: AbortSignal) {
    const ready = path.join(work, f.rel), part = ready + PART;
    if ((await exists(ready))?.size === f.size) { this.got.set(f.rel, f.size); return; }
    const sub = path.dirname(f.rel);
    if (sub !== '.') await makeDir({ root: work }, sub.split('\\'));
    const old = await exists(part);
    if (old && !old.isFile()) throw new DriveProblem('write');
    let at = old?.size ?? 0;
    if (!this.trusted.has(part)) at = Math.max(0, at - this.t.sync);
    this.trusted.add(part);
    if (at > f.size) at = 0;
    const handle = await fs.open(part, old ? 'r+' : 'wx');
    let hash = createHash('md5'), failure: unknown;
    try {
      await handle.truncate(at);
      if (at) {
        // Só continua se o arquivo do Drive ainda for o mesmo.
        await this.unchanged(f, signal);
        const kept = this.live.get(part);
        if (kept?.size === at) hash = kept.hash; else await sumOf(part, hash, signal, at);
      } else if (f.size >= BIG) await this.unchanged(f, signal); // Melhor saber agora do que depois de gigabytes.
      this.live.delete(part);
      this.got.set(f.rel, at);
      if (at < f.size) {
        const stall = new AbortController(), body = AbortSignal.any([signal, stall.signal]);
        let clock = setTimeout(() => stall.abort(), this.t.stall);
        try {
          const res = await this.o.reader.open(f.id, at, body);
          if (res.status === 206) {
            const range = /^bytes (\d+)-\d+\/(\d+)$/.exec(res.headers.get('content-range') ?? '');
            if (!range || Number(range[1]) !== at || Number(range[2]) !== f.size) { await res.body?.cancel(); throw new DriveProblem('changed'); }
          } else if (res.status === 200) {
            // Veio inteiro: recomeça do zero em vez de emendar no lugar errado.
            if (at) { at = 0; hash = createHash('md5'); await handle.truncate(0); this.got.set(f.rel, 0); }
          } else { await res.body?.cancel(); throw new DriveProblem('changed'); }
          let parts: Uint8Array[] = [], held = 0, unsynced = 0;
          const flush = async () => {
            if (!held) return;
            const block = Buffer.concat(parts, held);
            parts = []; held = 0;
            for (let done = 0; done < block.length;) done += (await handle.write(block, done, block.length - done, at + done)).bytesWritten;
            hash.update(block);
            at += block.length; unsynced += block.length;
            this.count(f.rel, at);
            if (unsynced >= this.t.sync) { unsynced = 0; await handle.datasync(); await this.space(job, 0); }
          };
          try {
            for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
              clearTimeout(clock); clock = setTimeout(() => stall.abort(), this.t.stall);
              parts.push(chunk); held += chunk.byteLength;
              if (at + held > f.size) throw new DriveProblem('changed');
              if (held >= MB) await flush();
              if (this.o.playing() && !this.o.whilePlaying()) throw new Playing();
            }
          } catch (err) {
            await flush();
            throw err;
          }
          await flush();
        } catch (err) {
          signal.throwIfAborted();
          // Queda no meio do corpo: o Node só diz "terminated".
          const code = (err as NodeJS.ErrnoException).code;
          throw err instanceof Playing || err instanceof DriveProblem || problemOf(err).code !== 'other' || typeof code === 'string' && /^E(NOSPC|IO|PERM|ACCES|NOENT|BUSY|ROFS|NXIO|NODEV)$/.test(code) ? err : new DriveProblem('offline');
        } finally { clearTimeout(clock); }
        if (at < f.size) throw new DriveProblem('offline');
      }
      await handle.datasync();
    } catch (err) { failure = err; } finally { await handle.close().catch(() => {}); }
    if (failure) {
      if (failure instanceof DriveProblem && failure.code === 'changed') await fs.unlink(part).catch(() => {}); else this.live.set(part, { hash, size: at });
      throw failure;
    }
    if (hash.digest('hex') !== f.md5) {
      await fs.unlink(part).catch(() => {});
      this.got.set(f.rel, 0);
      await this.unchanged(f, signal);
      throw new DriveProblem('corrupt');
    }
    await fs.rename(part, ready);
  }
  private async unchanged(f: FoundFile, signal: AbortSignal) {
    const now = await this.o.reader.about(f.id, signal);
    if (now.size !== f.size || now.md5 !== f.md5) throw new DriveProblem('changed');
    if (!now.ok) throw new DriveProblem('denied');
  }
  private count(rel: string, size: number) {
    this.got.set(rel, size);
    const now = Date.now(), gone = now - this.mark.at;
    if (gone >= 1000) {
      const bytes = this.received(), rate = Math.max(0, bytes - this.mark.bytes) / gone * 1000;
      this.speed = this.speed ? this.speed * .75 + rate * .25 : rate;
      this.mark = { at: now, bytes };
    }
    if (now - this.told >= 500) { this.told = now; this.o.progress(); }
  }
  // ---- compactados ----
  /** Baixa, extrai e troca a lista do pedido pelo que havia dentro. true = extraiu agora. */
  private async unpacked(job: Job, signal: AbortSignal) {
    const pack = job.pack!, work = this.workDir(job);
    if (job.out !== undefined) {
      let whole = true;
      for (const f of job.files) if ((await exists(path.join(this.stock(job), f.rel)))?.size !== f.size) { whole = false; break; }
      if (whole) return false;
    }
    // Uma extração pela metade nunca é aproveitada: recomeça do zero, com o compactado que já está aqui.
    job.out = undefined; job.files = pack.files; job.received = 0;
    this.save();
    await this.scrap(job);
    await this.fetchAll(job, signal);
    job.received = sizeOf(job); this.got.clear(); this.speed = 0;
    this.set(job, 'extracting');
    const out = 'x' + randomBytes(3).toString('hex'), lists = [];
    for (const f of pack.files) lists.push(await openPacked(work, f.rel, signal, this.t.tar));
    const total = lists.reduce((n, l) => n + l.total, 0);
    if (/^FAT/i.test(this.o.volumes().find(v => v.root === job.root)?.system ?? '') && lists.some(l => l.entries.some(e => e.size > FAT_LIMIT))) throw new DriveProblem('fat');
    pack.grow = total;
    await this.space(job, total);
    const at = await makeDir(job, [HOME, 'baixando', job.id, out]), sums = new Map<string, string>();
    let before = 0;
    this.open = { done: 0, total };
    this.o.changed();
    try {
      for (const [i, f] of pack.files.entries()) {
        // Dois compactados do mesmo jogo (disco 1 e disco 2) são abertos lado a lado e juntados depois.
        const made = await unpack(work, f.rel, pack.files.length > 1 ? await this.beside(job, out, i) : out, lists[i], signal, done => {
          this.open!.done = before + done;
          if (this.o.playing() && !this.o.whilePlaying()) throw new Playing();
          if (Date.now() - this.told >= 500) { this.told = Date.now(); this.o.progress(); }
        }, this.t.tar, Math.min(this.t.spare, 64 * MB));
        before += lists[i].total;
        for (const m of made) if (m.md5) sums.set((pack.files.length > 1 ? i + '\\' : '') + m.rel, m.md5);
      }
    } finally { this.open = undefined; }
    this.set(job, 'checking');
    if (pack.files.length > 1) await this.join(job, at, sums);
    const found = await this.pick(job, at, sums, signal);
    await present(job);
    Object.assign(job, found, { out: path.join(out, found.out), received: found.files.reduce((n, f) => n + f.size, 0) });
    if (!job.files.every(f => goodFile(f, true)) || this.targets(job).some(t => t.length > 255)) { job.out = undefined; job.files = pack.files; throw new DriveProblem('name'); }
    this.save();
    return true;
  }
  private async beside(job: Job, out: string, i: number) { await makeDir(job, [HOME, 'baixando', job.id, out, String(i)]); return out + '\\' + i; }
  /** Discos em compactados separados: uma pasta só, se nenhum nome se repetir. Senão, cada disco fica na sua, com o nome do jogo. */
  private async join(job: Job, at: string, sums: Map<string, string>) {
    const name = safeName(job.pack!.name, 80) || 'Jogo', all: { from: string; rel: string }[] = [], lists: string[] = [];
    let apart = false;
    const shift = async (from: string, to: string) => { const sum = sums.get(path.relative(at, from)); await moveNew(from, to); if (sum) sums.set(path.relative(at, to), sum); };
    for (const i of job.pack!.files.keys()) {
      const dir = path.join(at, String(i)), games = await gamesInside(job.system, dir);
      // Um jogo em pasta tem sempre os mesmos nomes por dentro.
      if (!games.length || games.some(g => g.folder)) { apart = true; break; }
      const top = topOf(games);
      for (const rel of await contents(top, false)) all.push({ from: path.join(top, rel), rel });
      lists.push(...games.map(g => path.relative(top, g.at[0])));
    }
    const keys = all.map(f => f.rel.replaceAll('\\', '/').toLowerCase());
    if (apart || new Set(keys).size < keys.length || clash(keys)) {
      for (const i of job.pack!.files.keys()) {
        const to = `${name} (Disc ${i + 1})`;
        await fs.rename(path.join(at, String(i)), path.join(at, to));
        for (const [rel, sum] of [...sums]) if (rel.startsWith(i + '\\')) sums.set(to + rel.slice(String(i).length), sum);
      }
      return;
    }
    for (const f of all) {
      const sub = path.dirname(f.rel);
      await makeDir({ root: at }, ['j', ...sub === '.' ? [] : sub.split('\\')]);
      await shift(f.from, path.join(at, 'j', f.rel));
    }
    // Vários .cue só viram um jogo com uma lista de discos. O PCSX2 não abre essa lista.
    if (job.system !== 'ps2' && systemById(job.system)!.exts.includes('.m3u') && lists.length > 1 && lists.every(f => /\.cue$/i.test(f))) await fs.writeFile(path.join(at, 'j', name + '.m3u'), lists.join('\n') + '\n', { flag: 'wx' });
  }
  /** O jogo de verdade no meio do que foi extraído: a pasta mais funda que tem tudo, sem o lixo em volta. */
  private async pick(job: Job, at: string, sums: Map<string, string>, signal: AbortSignal) {
    const games = await gamesInside(job.system, at), real = games.filter(g => !g.extra);
    if (!real.length) throw new DriveProblem('empty');
    const top = topOf(games), whole = real.some(g => g.folder), files: FoundFile[] = [], main = new Set(real.flatMap(g => g.at));
    for (const rel of await contents(top, whole)) {
      const file = path.join(top, rel);
      signal.throwIfAborted();
      files.push({ id: 'x', rel, size: (await fs.lstat(file)).size, md5: sums.get(path.relative(at, file)) ?? (await sumOf(file, createHash('md5'), signal)).digest('hex') });
    }
    // O arquivo que faz o jogo aparecer fica em primeiro: é o último a chegar na pasta do console.
    const lead = (f: FoundFile) => /\.m3u$/i.test(f.rel) ? 3 : /\.(?:cue|gdi)$/i.test(f.rel) ? 2 : +(main.has(path.join(top, f.rel)) || /(?:^|\\)(?:eboot\.bin|default\.xex|title\.tmd|app\.xml)$/i.test(f.rel));
    files.sort((a, b) => lead(b) - lead(a));
    const stem = safeName(job.pack!.name, 80) || 'Jogo', many = real.length > 1 ? real.length : undefined;
    if (whole || files.length > 1) return { files, out: path.relative(at, top), folder: job.folder ?? stem, many };
    // Um arquivo só fica solto, como os outros. EBOOT.PBP e afins não dizem qual é o jogo: ganham o nome do compactado.
    const ext = path.extname(files[0].rel), plain = path.basename(files[0].rel, ext);
    if (/^(?:eboot|disc|disk|game|jogo|default|rom|image|track)[\s_-]*\d*$/i.test(plain)) { const rel = stem + ext; await moveNew(path.join(top, files[0].rel), path.join(top, rel)); files[0].rel = rel; }
    return { files, out: path.relative(at, top), folder: null, many };
  }
  /** Tira as extrações deste pedido. São pastas que o próprio launcher criou, com nome próprio, e nada segue atalhos. */
  private async scrap(job: Job) {
    const work = this.workDir(job);
    if (!await exists(work) || !await noLinks(work).catch(() => false)) return;
    for (const name of await fs.readdir(work)) if (OUT.test(name)) await fs.rm(path.join(work, name), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
  }

  /** O arquivo do Drive é outro: o pedido passa a valer para o de agora, do zero. */
  private async renew(job: Job) {
    if (job.unit) { job.stale = true; return; }
    if (job.pack) {
      const files: FoundFile[] = [];
      for (const f of job.pack.files) { const now = await this.o.reader.about(f.id); files.push({ ...f, size: now.size, md5: now.md5 }); if (now.md5 !== f.md5) { const at = path.join(this.workDir(job), f.rel); for (const end of ['', PART]) { this.live.delete(at + end); await fs.unlink(at + end).catch(() => {}); } } }
      job.pack.files = files;
      if (job.out === undefined) job.files = files;
      return;
    }
    const files: FoundFile[] = [];
    for (const f of job.files) {
      const now = job.files.length > 64 ? f : await this.o.reader.about(f.id);
      files.push({ ...f, size: now.size, md5: now.md5 });
    }
    // Uma lista de faixas nova pode citar outros arquivos: aí é preciso ler a pasta de novo.
    if (job.files.length > 64 || job.files.some((f, i) => /\.(cue|m3u|gdi)$/i.test(f.rel) && f.md5 !== files[i].md5)) throw new Error('Este jogo mudou no Drive. Cancele, atualize a lista e instale de novo.');
    for (const [i, f] of files.entries()) if (f.md5 !== job.files[i].md5) await this.drop(job, f);
    job.files = files;
  }

  // ---- pasta final ----
  private targets(job: Job) { const dir = path.join(consoleDir(job.root, job.system), job.folder ?? ''); return job.files.map(f => path.join(dir, f.rel)); }
  /** O jogo já está inteiro e igual no destino? Um arquivo diferente com o mesmo nome vira pergunta. */
  private async already(job: Job, signal: AbortSignal) {
    const targets = this.targets(job);
    let found = 0;
    for (const t of targets) if (await exists(t)) found++;
    if (!found) return false;
    for (const [i, t] of targets.entries()) if (!await sameFile(t, job.files[i], signal)) throw new DriveProblem('exists');
    return true;
  }
  /** Retomada no meio da mudança: cada arquivo ou já chegou, ou ainda está pronto na pasta de trabalho. */
  private async moved(job: Job) {
    await present(job);
    const targets = this.targets(job), work = this.stock(job);
    for (const [i, f] of job.files.entries()) if ((await exists(path.join(work, f.rel)))?.size !== f.size && (await exists(targets[i]))?.size !== f.size) { await this.undo(job); return false; }
    return true;
  }
  private async finish(job: Job, ours: boolean) {
    this.set(job, 'finishing');
    const dir = consoleDir(job.root, job.system), targets = this.targets(job), work = this.stock(job);
    if (ours) {
      const resumed = !!job.placing;
      await makeDir(job, consoleParts(job.system));
      if (!job.placing) {
        for (const t of targets) if (await exists(t)) throw new DriveProblem('exists');
        job.placing = true;
        this.save();
      }
      // Data zero = não foi este pedido que pôs o arquivo lá agora: desinstalar vai conferir o conteúdo.
      const game: Installed = { rom: job.rom, title: job.title, system: job.system, root: job.root, ...(job.vol && { vol: job.vol }), folder: job.folder, at: Date.now(), files: targets.map((t, i) => ({ path: t, size: job.files[i].size, md5: job.files[i].md5, mtime: 0 })) };
      // O registro de um disco que não é este fica: o jogo continua lá, e pode ser desinstalado quando ele voltar.
      const old = this.games.filter(g => g.rom === job.rom || g.files.some(f => targets.includes(f.path))), gone = new Set<Installed>();
      for (const g of old) if (await diskState(g) === 'on') gone.add(g);
      this.games = [...this.games.filter(g => !gone.has(g)), game];
      this.saveGames();
      // O arquivo que o emulador abre chega por último: a leitura das pastas nunca vê o jogo pela metade.
      for (const [i, f] of [...job.files.entries()].reverse()) {
        const from = path.join(work, f.rel);
        if (i % 50 === 49) await yieldNow();
        const ready = await exists(from);
        if (!ready) {
          if (await exists(targets[i])) continue;
          // Nem lá, nem cá: o disco saiu no meio, ou alguém apagou o arquivo.
          await present(job);
          throw new DriveProblem('write');
        }
        const sub = [...job.folder ? [job.folder] : [], ...f.rel.split('\\').slice(0, -1)];
        if (sub.length) await makeDir({ root: dir }, sub);
        try { await moveNew(from, targets[i]); } catch (err) {
          if (!(err instanceof DriveProblem) || err.code !== 'exists') throw err;
          // A energia caiu entre criar o nome novo e tirar o antigo: é o mesmo arquivo, com dois nomes.
          if (resumed && await sameFile(targets[i], f)) await fs.unlink(from);
          else { await this.undo(job); throw err; }
          game.files[i].mtime = Math.floor((await fs.stat(targets[i])).mtimeMs);
          continue;
        }
        game.files[i].mtime = Math.floor(ready.mtimeMs);
      }
      this.saveGames();
      await present(job);
      await this.clean(job);
      job.placing = undefined;
      this.save();
    }
    // Já estava tudo no lugar: o que foi baixado e extraído não serve mais.
    if (!ours && job.pack) await this.clean(job);
    job.placed = true;
    let game: string | null = null;
    try { game = await this.o.deliver(job.system, dir, targets); } catch { /* fica para tentar de novo */ }
    if (!game) throw new DriveProblem('library');
    const total = job.files.reduce((n, f) => n + f.size, 0);
    this.jobs = this.jobs.filter(j => j !== job);
    this.done = [...this.done, { id: job.id, rom: job.rom, title: job.title, system: job.system, disk: job.disk, phase: 'done' as const, received: total, total, speed: 0, eta: null, game, ...(job.many && { message: `Vieram ${job.many} jogos neste compactado. Todos estão na biblioteca, e desinstalar tira todos.` }) }].slice(-10);
    this.save();
  }
  /** Devolve à pasta de trabalho o que este pedido já tinha mudado de lugar, e só o que ainda está igual. */
  private async undo(job: Job) {
    // Com o disco desligado, tudo parece ter sumido. Nada muda no registro sem ele, nem se ele sair no meio.
    await present(job);
    const targets = this.targets(job), work = this.stock(job), dir = consoleDir(job.root, job.system), mine = this.games.find(g => g.rom === job.rom && g.vol === job.vol && g.files[0]?.path === targets[0]);
    if (mine) for (const [i, f] of job.files.entries()) {
      const back = path.join(work, f.rel), st = await exists(targets[i]);
      // O disco saiu entre dar o nome novo e tirar o antigo: sai o novo. Só com certeza: uma cópia da pessoa, mesmo igual, fica.
      if (st && await twoNames(targets[i], back)) { await fs.unlink(targets[i]); continue; }
      if (!st || await exists(back) || !(mine.files[i]?.mtime && Math.floor(st.mtimeMs) === mine.files[i].mtime && st.size === f.size) && !await sameFile(targets[i], f)) continue;
      await makeDir(job, [HOME, 'baixando', job.id, ...(job.out?.split('\\') ?? []), ...f.rel.split('\\').slice(0, -1)]);
      await moveNew(targets[i], back);
    }
    if (job.folder) await this.sweep(path.join(dir, job.folder), targets);
    await present(job);
    this.games = this.games.filter(g => g !== mine);
    this.saveGames();
    job.placing = undefined;
    this.save();
  }
  /** Tira as pastas que ficaram vazias. Uma pasta com qualquer coisa dentro fica. */
  private async sweep(own: string, files: string[]) {
    const dirs = new Set<string>([own]);
    for (const f of files) for (let d = path.dirname(f); inside(own, d); d = path.dirname(d)) dirs.add(d);
    for (const d of [...dirs].sort((a, b) => b.length - a.length)) await fs.rmdir(d).catch(() => {});
  }
  /** Os dois ficam: o novo ganha "(2)" no nome. */
  private async otherName(job: Job) {
    const dir = consoleDir(job.root, job.system), first = job.files[0], ext = path.extname(first.rel), stem = job.folder ?? first.rel.slice(0, first.rel.length - ext.length);
    for (let i = 2; i < 100; i++) {
      const name = `${stem} (${i})` + (job.folder ? '' : ext);
      if (await exists(path.join(dir, name))) continue;
      if (path.join(dir, name).length > 255) break;
      if (job.folder) job.folder = name;
      else {
        const work = this.stock(job);
        for (const end of ['', PART]) await fs.rename(path.join(work, first.rel) + end, path.join(work, name) + end).catch(() => {});
        job.files = [{ ...first, rel: name }];
      }
      return;
    }
    throw new DriveProblem('name');
  }
  /** Só a pasta de trabalho deste pedido, arquivo por arquivo. O que não é dele fica. */
  private async clean(job: Job) {
    const work = this.workDir(job);
    if (!await exists(work) || !await noLinks(work).catch(() => false)) return;
    const dirs = new Set<string>([work]);
    await this.scrap(job);
    for (const f of job.pack?.files ?? job.files) {
      const file = path.join(work, f.rel);
      for (const end of ['', PART]) { this.live.delete(file + end); this.trusted.delete(file + end); await fs.unlink(file + end).catch(() => {}); }
      for (let d = path.dirname(file); inside(work, d); d = path.dirname(d)) dirs.add(d);
    }
    for (const d of [...dirs].sort((a, b) => b.length - a.length)) await fs.rmdir(d).catch(() => {});
    await fs.rmdir(path.dirname(work)).catch(() => {});
  }

  // ---- desinstalar ----
  async review(rom: string): Promise<DriveRemoval> {
    this.removal = undefined;
    if (!this.games.some(g => g.rom === rom)) throw new Error('Este jogo não foi instalado por aqui.');
    if (this.o.playing()) throw new Error('Feche o jogo antes de desinstalar.');
    const game = await this.record(rom);
    const same: InstalledFile[] = [];
    let kept = 0;
    for (const f of game.files) if (await this.untouched(f)) same.push(f); else if (await exists(f.path)) kept++;
    const token = randomUUID();
    this.removal = { token, until: Date.now() + 120_000, game, same };
    return { token, title: game.title, files: same.length, bytes: same.reduce((n, f) => n + f.size, 0), kept };
  }
  /** Ainda é o arquivo que foi instalado, e o caminho não passa por um atalho. */
  private async untouched(f: InstalledFile) {
    const st = await exists(f.path);
    if (!st?.isFile() || st.size !== f.size || !await noLinks(f.path)) return false;
    return f.mtime > 0 && Math.floor(st.mtimeMs) === f.mtime || sameFile(f.path, f);
  }
  /** Vai para a Lixeira. Saves e qualquer outro arquivo ao lado ficam onde estão. */
  /** O registro que vale nos discos ligados agora. O mesmo jogo pode estar em dois pendrives. */
  private async record(rom: string): Promise<Installed> {
    const all = await Promise.all(this.games.filter(g => g.rom === rom).map(async g => ({ g, state: await diskState(g) }))), on = all.filter(x => x.state === 'on').map(x => x.g);
    for (const g of on) for (const f of g.files) if (await exists(f.path)) return g;
    // Outro número na mesma letra: só é aceito com todos os arquivos iguais. O registro antigo fica, porque pode ser de outro pendrive.
    next: for (const { g } of all.filter(x => x.state === 'other')) {
      const vol = volumeOf(await fs.stat(g.root, { bigint: true }).catch(() => null)), files: InstalledFile[] = [];
      for (const f of g.files) {
        const st = await exists(f.path);
        if (!st || !await noLinks(f.path) || !await sameFile(f.path, f)) continue next;
        files.push({ ...f, mtime: Math.floor(st.mtimeMs) });
      }
      const mine = { ...g, vol, files };
      // Trocado durante a conferência: não vale.
      await present(mine);
      this.games = [...this.games, mine];
      this.saveGames();
      return mine;
    }
    if (on[0]) return on[0];
    throw new DriveProblem('disk-gone');
  }
  async remove(token: unknown) {
    const r = this.removal;
    this.removal = undefined;
    if (!r || r.token !== token || Date.now() > r.until) throw new Error('A confirmação venceu. Tente de novo.');
    if (this.o.playing()) throw new Error('Feche o jogo antes de desinstalar.');
    const { game, same } = r, dir = consoleDir(game.root, game.system), own = game.folder && path.join(dir, game.folder);
    await present(game);
    let whole = !!own && same.length === game.files.length && await this.onlyThese(own, same);
    if (whole) {
      for (const f of same) if (!await this.untouched(f)) throw new Error('Os arquivos mudaram. Tente de novo.');
      // Conferir milhares de arquivos demora: um save pode ter aparecido na pasta enquanto isso.
      whole = await this.onlyThese(own!, same);
    }
    if (whole) await this.discard(own!); else for (const f of same) if (await this.untouched(f)) await this.discard(f.path);
    if (own) await this.sweep(own, same.map(f => f.path));
    // Saiu no meio: o registro fica, para terminar com ele de volta.
    await present(game);
    this.games = this.games.filter(g => g !== game);
    this.saveGames();
    this.done = this.done.filter(d => d.rom !== game.rom);
    this.o.changed();
    return game.system;
  }
  /** Só pela Lixeira. Sem ela, o arquivo fica: apagar de vez nunca é uma saída. */
  private async discard(file: string) {
    try { await this.o.trash(file); } catch { throw new Error('O Windows não conseguiu usar a Lixeira neste disco, e o launcher não apaga de vez. O que não foi para a Lixeira continua no lugar.'); }
  }
  /** A pasta do jogo só tem o que foi instalado: pode ir inteira, num item só da Lixeira. */
  private async onlyThese(dir: string, files: InstalledFile[]) {
    const names = new Set(files.map(f => f.path.toLowerCase()));
    if (!await noLinks(dir).catch(() => false)) return false;
    for (const e of await fs.readdir(dir, { withFileTypes: true, recursive: true })) {
      if (!e.isDirectory() && !names.has(path.join(e.parentPath, e.name).toLowerCase())) return false;
    }
    return true;
  }
}
