// Baixa um emulador do lugar oficial, só depois do sim da pessoa (a API da tela está no fim de shared/emulatorStore.ts).
//
//  1. A oferta só consulta a origem. O token dela é o "sim": vale para aquele emulador, naquele disco.
//  2. Tudo acontece em <disco>\GameModeLauncher\Emuladores\.baixando-<id>, na mesma unidade do destino.
//  3. Tamanho e soma conferidos → o pacote é aberto por archive.ts → o programa esperado tem de estar lá e ser de 64 bits.
//  4. A pasta pronta muda de nome uma vez só. Se já existe uma com aquele nome, a nova ganha outro: nada é trocado.
//
// Nada do que foi baixado é executado aqui. Só a pasta .baixando, criada e anotada por nós, é apagada.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { openPacked, unpack } from './archive';
import type { CatalogStore } from './catalog';
import { DriveProblem, sleep } from './driveApi';
import { diskState, makeDir, type Volume } from './driveInstall';
import { firstRun, needsRuntime, RUNTIME_FILES, runtimeNote } from './emulatorFirstRun';
import { SOURCES, StoreProblem, StoreWeb, type Release } from './emulatorSources';
import { readJson, writeJson } from './jsonFile';
import { noLinks } from './realPath';
import { demoOffer, RUNTIME, STORE, STORE_TEXT, storeLinks, storeNotes, SUGGESTED, type StoreCode, type StoreDisk, type StoreItem, type StoreJob, type StoreNeeds, type StoreOffer, type StorePhase, type StoreTarget, type StoreView } from '../shared/emulatorStore';
import { absPath, EMULATOR_PRESETS, gameKey, presetById, RETROARCH_CORES, validSystem, type Emulator } from '../shared/retro';

const HOME = ['GameModeLauncher', 'Emuladores'], TEMP = /^\.baixando-[0-9a-f]{12}$/, MB = 1024 ** 2, OFFER = 30 * 60_000;
type Core = Release & { name: string; dll: string };
interface Installed { preset: string; version: string; date: string; dir: string; exe: string; sha256: string; at: number }
interface State { /** Última escolha da pessoa. */ disk?: string; temp: string[]; installed: Installed[] }
interface Plan { kind: 'download' | 'core' | 'ready'; preset: string; system: string | null; game?: string; release?: Release; core?: Core; /** Programa que já está no PC. */ exe?: string }
interface Job extends Plan { id: string; /** SHA-256 que a oferta mostrou: o "sim" vale só para esse arquivo. */ promised?: string; root: string; phase: StorePhase; received: number; total: number; speed: number; code?: StoreCode; emulator?: string; stop: AbortController; run?: Promise<void> }

export interface EmulatorStoreOptions {
  dir: string;
  catalog: CatalogStore;
  volumes: () => Volume[];
  playing: () => boolean;
  /** Cadastra o emulador e o torna padrão nos consoles sem nenhum (RetroService.adopt). */
  adopt: (preset: string, exe: string, systems: readonly string[]) => Promise<string>;
  changed: (jobs: StoreJob[]) => void;
  request?: typeof fetch;
  /** Pasta do sistema, para saber se o Visual C++ está instalado. */
  system32?: string;
  tuning?: { spare?: number; wait?: number; poll?: number; stall?: number; tries?: number; tar?: string };
}

/** O emulador que abre este console ou este jogo hoje, na mesma ordem de retroLaunch.resolveEmulator. */
function usual(catalog: CatalogStore, system: string, own?: string | null): Emulator | undefined {
  const { emulators } = catalog.retro, cfg = catalog.retroSystem(system);
  return [own, cfg.emulator, cfg.alt].map(id => emulators.find(e => e.id === id && e.systems.includes(system))).find(Boolean);
}
const coreFile = (exe: string, system: string) => path.join(path.dirname(exe), 'cores', RETROARCH_CORES[system] + '_libretro.dll');
/** RetroArch no lugar, mas sem o núcleo deste console. */
const coreless = async (e: Emulator, system: string) => e.preset === 'retroarch' && !!RETROARCH_CORES[system] && e.args.some(a => a.includes('{core}')) && await isFile(e.exe) && !await isFile(coreFile(e.exe, system));
function aim(catalog: CatalogStore, target: unknown) {
  const t = (target && typeof target === 'object' ? target : {}) as { game?: unknown; system?: unknown; preset?: unknown };
  const game = gameKey(t.game) ? catalog.retro.games.find(g => g.id === t.game) : undefined;
  if (t.game !== undefined && !game) throw new Error('Jogo inválido.');
  if (t.system !== undefined && !validSystem(t.system)) throw new Error('Console inválido.');
  const system = game?.system ?? t.system as string | undefined ?? null;
  return { game, system, preset: t.preset, none: !!game && game.kind !== 'rom' || system === 'ports' };
}
/** O que falta para abrir, só com o que está neste PC: responde na hora, com ou sem internet. */
export async function storeNeeds(catalog: CatalogStore, target: unknown): Promise<StoreNeeds> {
  const { game, system, none } = aim(catalog, target);
  if (none) return 'nothing';
  if (!system) throw new Error('Console inválido.');
  const now = usual(catalog, system, game?.emulator);
  return !now ? 'emulator' : await coreless(now, system) ? 'core' : 'nothing';
}

const isFile = (f: string) => fs.stat(f).then(s => s.isFile(), () => false);
const exists = (f: string) => fs.lstat(f).then(() => true, (err: NodeJS.ErrnoException) => { if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return false; throw err; });
class Playing extends Error {}
/** Programa de Windows de 64 bits: a assinatura e a arquitetura ficam no começo do arquivo. */
async function is64(file: string) {
  const handle = await fs.open(file, 'r');
  try {
    const head = Buffer.alloc(4096), { bytesRead } = await handle.read(head, 0, head.length, 0), at = bytesRead >= 64 ? head.readUInt32LE(0x3c) : 0;
    return head.toString('latin1', 0, 2) === 'MZ' && at > 0 && at + 6 <= bytesRead && head.readUInt32LE(at) === 0x4550 && head.readUInt16LE(at + 4) === 0x8664;
  } finally { await handle.close(); }
}
/** Outros programas (antivírus, indexação) seguram por instantes os arquivos novos. */
async function moveDir(from: string, to: string) {
  for (let i = 0; ; i++) {
    if (await exists(to)) throw new StoreProblem('write');
    try { return await fs.rename(from, to); } catch (err) { if (i >= 20 || !/^E(?:PERM|ACCES|BUSY)$/.test((err as NodeJS.ErrnoException).code ?? '')) throw err; await sleep(250); }
  }
}
function problemOf(err: unknown): StoreProblem {
  if (err instanceof StoreProblem) return err;
  if (err instanceof DriveProblem) return new StoreProblem(err.code === 'disk-full' || err.code === 'disk-gone' || err.code === 'tool' || err.code === 'write' ? err.code : ['unsafe', 'bomb', 'name', 'locked'].includes(err.code) ? 'unsafe' : 'archive');
  const code = (err as NodeJS.ErrnoException)?.code;
  return new StoreProblem(code === 'ENOSPC' ? 'disk-full' : typeof code === 'string' && /^E[A-Z]+$/.test(code) ? 'write' : 'other');
}
const goodInstalled = (i: Installed) => !!i && !!presetById(i.preset) && typeof i.version === 'string' && absPath(i.dir) && absPath(i.exe) && typeof i.at === 'number';

export class EmulatorStore {
  private readonly web: StoreWeb;
  private readonly file: string;
  private state: State;
  private jobs: Job[] = [];
  private offers = new Map<string, { plan: Plan; disks: Map<string, string>; suggested: string | null; until: number }>();
  private enabled = true;
  private told = 0;
  private cleaning?: Promise<void>;
  private readonly t: { spare: number; wait: number; poll: number; stall: number; tries: number; tar?: string };

  constructor(private readonly o: EmulatorStoreOptions) {
    this.web = new StoreWeb(o.request);
    this.file = path.join(o.dir, 'estado.json');
    this.t = { spare: 256 * MB, wait: 2000, poll: 3000, stall: 45_000, tries: 5, ...o.tuning };
    const s = readJson<State>(this.file);
    this.state = { ...(typeof s?.disk === 'string' && absPath(s.disk) && { disk: s.disk }), temp: Array.isArray(s?.temp) ? s.temp.filter(t => absPath(t) && this.ours(t)) : [], installed: Array.isArray(s?.installed) ? s.installed.filter(goodInstalled) : [] };
  }
  private save() { writeJson(this.file, this.state); }
  /** Pasta de trabalho criada por esta classe. */
  private ours(dir: string) { const p = path.parse(path.resolve(dir)); return TEMP.test(p.base) && p.dir.toLowerCase().endsWith(path.sep + path.join(...HOME).toLowerCase()); }

  /** Tira o que ficou pela metade quando o launcher fechou ou o PC desligou. */
  start() { return this.cleaning ??= (async () => { for (const dir of [...this.state.temp]) await this.clean(dir).catch(() => {}); })(); }
  async stop() { this.enabled = false; for (const j of this.jobs) j.stop.abort(); await Promise.allSettled(this.jobs.map(j => j.run)); }
  private async clean(dir: string) {
    // Disco desligado: fica anotado para a próxima vez.
    if (!existsSync(path.parse(dir).root)) return;
    if (await exists(dir)) {
      if (!await noLinks(dir)) return;
      await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
    this.state.temp = this.state.temp.filter(t => t !== dir);
    this.save();
  }

  // ---- o que mostrar ----
  list(): StoreJob[] {
    return this.jobs.map(j => ({ id: j.id, preset: j.preset, name: presetById(j.preset)!.name, system: j.system, kind: j.kind, ...(j.release && { version: j.release.version }), phase: j.phase, received: j.received, total: j.total, speed: Math.round(j.speed),
      ...(j.code && ['error', 'waiting'].includes(j.phase) && { code: j.code, message: STORE_TEXT[j.code] }), ...(j.emulator && { emulator: j.emulator }), ...(j.game && { game: j.game }), ...this.guide(j.preset, j.system) }));
  }
  view(): StoreView {
    const items: StoreItem[] = EMULATOR_PRESETS.map(p => {
      const mine = this.state.installed.findLast(i => i.preset === p.id);
      return { preset: p.id, name: p.name, systems: p.systems, from: STORE[p.id].from, license: STORE[p.id].license, have: this.o.catalog.retro.emulators.some(e => e.preset === p.id), ...(STORE[p.id].manual && { manual: STORE[p.id].manual }), links: storeLinks(p.id),
        ...(mine && { installed: { version: mine.version, at: mine.at } }) };
    });
    return { items, jobs: this.list() };
  }
  private guide(preset: string, system: string | null) {
    const at = this.o.system32 ?? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
    const missing = needsRuntime(preset) && RUNTIME_FILES.some(f => !existsSync(path.join(at, f)));
    return { notes: [...missing ? [runtimeNote(preset)] : [], ...storeNotes(preset, system)], links: [...missing ? [{ id: 'runtime', label: RUNTIME.label }] : [], ...storeLinks(preset)] };
  }

  // ---- oferta ----
  /** Um que já esteja neste PC: cadastrado, ou na pasta Emuladores. */
  private async here(preset: string) {
    for (const e of this.o.catalog.retro.emulators) if (e.preset === preset && await isFile(e.exe)) return e.exe;
    const p = presetById(preset)!, dirs = [...this.state.installed.filter(i => i.preset === preset).map(i => i.dir), ...this.o.volumes().filter(v => !v.removable).map(v => path.join(v.root, ...HOME, p.name))];
    for (const dir of dirs) {
      const names = await fs.readdir(dir).catch(() => [] as string[]), exe = names.find(n => p.exes.includes(n.toLowerCase()));
      if (exe && await isFile(path.join(dir, exe)) && await noLinks(path.join(dir, exe)).catch(() => false)) return path.join(dir, exe);
    }
    return null;
  }

  async offer(target: StoreTarget): Promise<StoreOffer | null> {
    const { game, system, preset: asked, none } = aim(this.o.catalog, target);
    if (none) return null;
    let preset = asked, exe: string | null = null, core = false;
    if (preset === undefined) {
      if (!system) throw new Error('Emulador inválido.');
      const now = usual(this.o.catalog, system, game?.emulator);
      if (now) {
        // Tem emulador. No RetroArch ainda pode faltar o núcleo deste console.
        if (!await coreless(now, system)) return null;
        preset = 'retroarch'; exe = now.exe; core = true;
      } else {
        const list = SUGGESTED[system] ?? [], mine = list.find(p => this.o.catalog.retro.emulators.some(e => e.preset === p));
        preset = mine ?? list[0];
      }
    }
    const p = presetById(preset);
    if (!p || !Object.hasOwn(STORE, p.id) || system && !p.systems.includes(system)) throw new Error('Emulador inválido para este console.');
    const about = STORE[p.id], base = { preset: p.id, name: p.name, system, ...(game && { game: game.id }), from: about.from, license: about.license, ...this.guide(p.id, system), disks: [] as StoreDisk[],
      others: (system ? SUGGESTED[system] ?? [] : []).filter(x => x !== p.id).map(x => ({ preset: x, name: presetById(x)!.name })) };
    exe ??= await this.here(p.id);
    const missing = p.id === 'retroarch' && !!system && !!exe && !await isFile(coreFile(exe, system));
    const plan: Plan = { kind: core || missing ? 'core' : exe ? 'ready' : 'download', preset: p.id, system, ...(game && { game: game.id }), ...(exe && { exe }) };
    if (plan.kind === 'ready') return { ...base, kind: 'ready', token: this.remember(plan, []) };
    if (about.manual || !Object.hasOwn(SOURCES, p.id)) return { ...base, kind: 'manual', problem: about.manual ?? STORE_TEXT.gone };
    try { await this.lookUp(plan); } catch (err) {
      const problem = problemOf(err);
      return { ...base, kind: problem.code === 'gone' ? 'manual' : 'offline', problem: problem.message };
    }
    const size = this.sizeOf(plan), need = size * 6, disks = plan.kind === 'core' ? [] : await this.disks(plan, need);
    return { ...base, kind: plan.kind, token: this.remember(plan, disks), version: (plan.release ?? plan.core)!.version, date: (plan.release ?? plan.core)!.date, size, need, check: [plan.release, plan.core].every(x => !x || x.sha256) ? 'sha256' : 'site', ...(plan.core && { core: plan.core.name }), disks: disks.map(({ root: _, ...d }) => d) };
  }
  private sizeOf = (p: Plan) => (p.release?.size ?? 0) + (p.core?.size ?? 0);
  private async lookUp(plan: Plan, signal: AbortSignal = AbortSignal.timeout(60_000)) {
    if (plan.kind === 'download') plan.release = await this.web.find(plan.preset, signal);
    if (plan.preset === 'retroarch' && plan.system) plan.core = await this.web.core(plan.system, signal);
  }
  private remember(plan: Plan, disks: (StoreDisk & { root: string })[]) {
    const now = Date.now(), token = randomUUID();
    for (const [k, v] of this.offers) if (v.until < now) this.offers.delete(k);
    this.offers.set(token, { plan, disks: new Map(disks.filter(d => !d.problem).map(d => [d.token, d.root])), suggested: disks.find(d => d.suggested)?.root ?? null, until: now + OFFER });
    return token;
  }
  /** Sugerido: o último escolhido, o dos jogos deste console, o que tem mais jogos do Retrô e, por fim, o fixo com mais espaço. */
  private async disks(plan: Plan, need: number) {
    const out: (StoreDisk & { root: string })[] = [], retro = this.o.catalog.retro, name = presetById(plan.preset)!.name;
    for (const v of this.o.volumes()) {
      const st = await Promise.race([fs.statfs(v.root).catch(() => null), sleep(3000).then(() => null)]);
      if (!st?.blocks) continue;
      const free = st.bavail * st.bsize;
      out.push({ token: randomUUID(), root: v.root, label: v.label, free, suggested: false, folder: path.join(v.root, ...HOME, name), ...(free < need + this.t.spare && { problem: STORE_TEXT['disk-full'] }), ...(v.removable && { warning: 'Disco removível: o emulador só abre com ele ligado.' }) });
    }
    const inside = (root: string, file: string) => file.toLowerCase().startsWith(root.toLowerCase()), games = (d: { root: string }) => retro.games.filter(g => g.kind === 'rom' && inside(d.root, g.path)).length;
    const fit = out.filter(d => !d.problem), fixed = fit.filter(d => !d.warning), dirs = plan.system ? this.o.catalog.retroSystem(plan.system).dirs : [];
    const best = fit.find(d => d.root === this.state.disk) ?? fixed.find(d => dirs.some(x => inside(d.root, x))) ?? fixed.filter(d => games(d)).sort((a, b) => games(b) - games(a))[0] ?? [...fixed].sort((a, b) => b.free - a.free)[0] ?? fit[0];
    if (best) best.suggested = true;
    return out;
  }

  // ---- fila ----
  /** O "sim" da pessoa. */
  async get(token: unknown, disk: unknown): Promise<string> {
    const offer = typeof token === 'string' ? this.offers.get(token) : undefined;
    if (!offer || offer.until < Date.now()) throw new Error('Esta oferta venceu. Procure o emulador de novo.');
    const { plan } = offer, root = plan.kind === 'download' ? disk == null ? offer.suggested : offer.disks.get(String(disk)) : path.parse(plan.exe!).root;
    if (!root) throw new Error(disk == null ? STORE_TEXT['disk-full'] : 'Escolha o disco de novo.');
    if (this.jobs.some(j => j.preset === plan.preset && !['done', 'error'].includes(j.phase))) throw new Error('Este emulador já está sendo baixado.');
    this.offers.delete(token as string);
    this.jobs = this.jobs.filter(j => j.preset !== plan.preset);
    if (plan.kind === 'download' && disk != null) { this.state.disk = root; this.save(); }
    const job: Job = { ...plan, promised: plan.release?.sha256, id: randomBytes(6).toString('hex'), root, phase: 'queued', received: 0, total: this.sizeOf(plan), speed: 0, stop: new AbortController() };
    this.jobs.push(job);
    this.tell(); this.next();
    return job.id;
  }
  async act(id: unknown, action: unknown) {
    const job = this.jobs.find(j => j.id === id);
    if (!job) throw new Error('Este download não está mais na lista.');
    const over = job.phase === 'done' || job.phase === 'error';
    if (action === 'cancel') {
      if (job.phase === 'finishing') throw new Error('Este emulador já está terminando.');
      job.stop.abort(); await job.run;
      // Terminou enquanto a pessoa cancelava: fica na lista como pronto.
      if ((job.phase as StorePhase) !== 'done') this.jobs = this.jobs.filter(j => j !== job);
    } else if (action === 'dismiss') {
      if (!over) throw new Error('Cancele o download primeiro.');
      this.jobs = this.jobs.filter(j => j !== job);
    } else if (action === 'retry') {
      if (job.phase !== 'error') return;
      Object.assign(job, { phase: 'queued', code: undefined, received: 0, speed: 0, stop: new AbortController(), run: undefined });
    } else throw new Error('Ação inválida.');
    this.tell(); this.next();
  }
  private tell(soon = false) { if (soon && Date.now() - this.told < 400) return; this.told = Date.now(); this.o.changed(this.list()); }
  private set(job: Job, phase: StorePhase, code?: StoreCode) { job.phase = phase; job.code = code; job.speed = 0; this.tell(); }
  /** Um por vez. */
  private next() {
    if (!this.enabled || this.jobs.some(j => j.run && !['done', 'error'].includes(j.phase))) return;
    const job = this.jobs.find(j => j.phase === 'queued');
    if (!job) return;
    job.run = this.work(job, job.stop.signal).catch(err => { if (job.stop.signal.aborted) this.jobs = this.jobs.filter(j => j !== job); else this.set(job, 'error', problemOf(err).code); }).finally(() => { this.tell(); this.next(); });
  }
  private async quiet(job: Job, signal: AbortSignal) {
    while (this.o.playing()) { if (job.phase !== 'playing') this.set(job, 'playing'); await sleep(this.t.poll, signal); }
  }

  private async work(job: Job, signal: AbortSignal) {
    await this.start();
    signal.throwIfAborted();
    if (job.kind !== 'ready') await this.install(job, signal);
    await this.finish(job, job.exe!);
  }
  private async install(job: Job, signal: AbortSignal) {
    await this.quiet(job, signal);
    this.set(job, 'checking');
    // De novo a cada tentativa: a versão pode ter mudado desde a pergunta.
    await this.lookUp(job, AbortSignal.any([signal, AbortSignal.timeout(60_000)])).catch(err => { signal.throwIfAborted(); throw err; });
    if (job.promised && job.release?.sha256 !== job.promised) throw new StoreProblem('recheck');
    job.total = this.sizeOf(job); job.received = 0;
    if (await diskState({ root: job.root }) !== 'on') throw new StoreProblem('disk-gone');
    const base = await makeDir({ root: job.root }, HOME), temp = path.join(base, '.baixando-' + job.id);
    await this.space(job, job.total * 2);
    this.state.temp.push(temp); this.save();
    try {
      await fs.mkdir(temp);
      const main = job.release && await this.part(job, job.release, temp, 1, signal), core = job.core && await this.part(job, job.core, temp, 2, signal);
      const dll = core && job.core ? path.join(core, job.core.dll) : null;
      if (dll && (!await isFile(dll) || !await is64(dll))) throw new StoreProblem('program');
      if (!main) {
        this.set(job, 'finishing');
        return await this.addCore(dll!, job.exe!);
      }
      const found = await this.program(main, job.preset), dir = path.dirname(found);
      for (const [rel, text] of firstRun(job.preset)) {
        const at = path.join(dir, rel);
        if (text === null) { await fs.mkdir(at, { recursive: true }); continue; }
        await fs.mkdir(path.dirname(at), { recursive: true });
        // Se um dia o pacote já trouxer o arquivo, vale o dele.
        await fs.writeFile(at, text, { flag: 'wx' }).catch((err: NodeJS.ErrnoException) => { if (err.code !== 'EEXIST') throw err; });
      }
      if (dll) await this.addCore(dll, found);
      signal.throwIfAborted();
      this.set(job, 'finishing');
      const dest = await this.free(base, presetById(job.preset)!.name);
      await moveDir(dir, dest);
      const exe = path.join(dest, path.basename(found)), r = job.release!;
      // Daqui em diante os arquivos já estão no lugar: tentar de novo só cadastra.
      job.kind = 'ready'; job.exe = exe;
      this.state.installed = [...this.state.installed.filter(i => i.exe !== exe), { preset: job.preset, version: r.version, date: r.date, dir: dest, exe, sha256: r.sha256 ?? '', at: Date.now() }].slice(-100);
      this.save();
    } finally { await this.clean(temp).catch(() => {}); }
  }
  private async finish(job: Job, exe: string) {
    this.set(job, 'finishing');
    if (!await isFile(exe)) throw new StoreProblem('program');
    // O console que pediu e aqueles em que este é o sugerido. Pela lista, todos os que ele atende. Só vale onde não há nenhum.
    const systems = job.system ? [...new Set([job.system, ...presetById(job.preset)!.systems.filter(s => SUGGESTED[s]?.[0] === job.preset)])] : [];
    try { job.emulator = await this.o.adopt(job.preset, exe, systems); } catch { throw new StoreProblem('library'); }
    job.received = job.total;
    this.set(job, 'done');
  }

  /** Baixa, confere e extrai. Devolve a pasta com o conteúdo. */
  private async part(job: Job, r: Release, temp: string, n: number, signal: AbortSignal) {
    const name = `pacote${n}${path.extname(new URL(r.url).pathname)}`, before = n > 1 ? job.release?.size ?? 0 : 0;
    await this.pull(job, r, path.join(temp, name), before, signal);
    await this.quiet(job, signal);
    this.set(job, 'extracting');
    const magic = Buffer.alloc(6), handle = await fs.open(path.join(temp, name), 'r');
    try { await handle.read(magic, 0, 6, 0); } finally { await handle.close(); }
    // archive.ts também abre .rar, que nenhum emulador usa.
    if (magic.toString('latin1', 0, 4) !== 'PK\x03\x04' && magic.toString('latin1') !== '7z\xbc\xaf\x27\x1c') throw new StoreProblem('archive');
    const list = await openPacked(temp, name, signal, this.t.tar, true), out = 'x' + n;
    await this.space(job, list.total);
    await fs.mkdir(path.join(temp, out));
    job.received = 0; job.total = list.total;
    // Um jogo aberto no meio da extração não a interrompe: são segundos, em prioridade baixa.
    await unpack(temp, name, out, list, signal, done => { job.received = done; this.tell(true); }, this.t.tar, Math.min(this.t.spare, 64 * MB));
    await fs.rm(path.join(temp, name), { force: true });
    job.total = this.sizeOf(job); job.received = before + r.size;
    return path.join(temp, out);
  }
  private async space(job: Job, need: number) {
    const st = await fs.statfs(job.root).catch(() => null);
    if (!st) throw new StoreProblem('disk-gone');
    if (st.bavail * st.bsize < need + this.t.spare) throw new StoreProblem('disk-full');
  }
  private async pull(job: Job, r: Release, file: string, before: number, signal: AbortSignal) {
    const handle = await fs.open(file, 'wx');
    let hash = createHash('sha256'), at = 0, fails = 0, best = 0, mark = { when: Date.now(), at: 0 };
    try {
      while (at < r.size) {
        await this.quiet(job, signal);
        if (job.phase !== 'downloading') this.set(job, 'downloading');
        const stall = new AbortController();
        let clock = setTimeout(() => stall.abort(), this.t.stall);
        try {
          const res = await this.web.open(r.url, r.hosts, { signal: AbortSignal.any([signal, stall.signal]), headers: { 'accept-encoding': 'identity', ...(at && { range: `bytes=${at}-`, ...(r.etag && { 'if-range': r.etag }) }) } });
          if (at && res.status !== 206) { at = 0; hash = createHash('sha256'); await handle.truncate(0); }
          if (at) { const range = /^bytes (\d+)-\d+\/(\d+)$/.exec(res.headers.get('content-range') ?? ''); if (!range || Number(range[1]) !== at || Number(range[2]) !== r.size) throw new StoreProblem('changed'); }
          else { const size = res.headers.get('content-length'); if (size !== null && Number(size) !== r.size) { await res.body?.cancel(); throw new StoreProblem('changed'); } }
          for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
            clearTimeout(clock); clock = setTimeout(() => stall.abort(), this.t.stall);
            if (at + chunk.length > r.size) throw new StoreProblem('changed');
            for (let done = 0; done < chunk.length;) done += (await handle.write(chunk, done, chunk.length - done, at + done)).bytesWritten;
            hash.update(chunk); at += chunk.length;
            const gone = Date.now() - mark.when;
            if (gone >= 1000) { const rate = Math.max(0, at - mark.at) / gone * 1000; job.speed = job.speed ? job.speed * .75 + rate * .25 : rate; mark = { when: Date.now(), at }; }
            job.received = before + at; this.tell(true);
            if (this.o.playing()) throw new Playing();
          }
          if (at < r.size) throw new StoreProblem('offline');
        } catch (err) {
          signal.throwIfAborted();
          if (err instanceof Playing) continue;
          const code = (err as NodeJS.ErrnoException).code, disk = typeof code === 'string' && /^E(?:NOSPC|IO|PERM|ACCES|NOENT|BUSY|ROFS|NXIO|BADF)$/.test(code) && !!(err as NodeJS.ErrnoException).syscall?.match(/write|truncate|open/);
          // Queda no meio do arquivo: o Node só diz "terminated".
          const problem = disk ? problemOf(err) : err instanceof StoreProblem ? err : new StoreProblem('offline');
          if (problem.code !== 'offline' && problem.code !== 'busy') throw problem;
          if (at > best) { best = at; fails = 0; }
          if (++fails >= this.t.tries) throw problem;
          this.set(job, 'waiting', problem.code);
          await sleep(this.t.wait * 2 ** (fails - 1), signal);
          mark = { when: Date.now(), at };
        } finally { clearTimeout(clock); }
      }
      await handle.datasync();
    } finally { await handle.close().catch(() => {}); }
    if (r.sha256 && hash.digest('hex') !== r.sha256) throw new StoreProblem('corrupt');
  }
  /** O programa esperado, na raiz do pacote ou uma pasta abaixo, e só um. */
  private async program(dir: string, preset: string) {
    const exes = presetById(preset)!.exes, found: string[] = [];
    const look = async (at: string, deep: number): Promise<void> => {
      for (const e of await fs.readdir(at, { withFileTypes: true })) {
        if (e.isFile() && exes.includes(e.name.toLowerCase())) found.push(path.join(at, e.name));
        else if (e.isDirectory() && deep) await look(path.join(at, e.name), deep - 1);
      }
    };
    await look(dir, 1);
    if (found.length !== 1 || !await is64(found[0])) throw new StoreProblem('program');
    return found[0];
  }
  /** Só acrescenta: um núcleo que já existe fica como está. */
  private async addCore(dll: string, exe: string) {
    const dir = path.join(path.dirname(exe), 'cores'), to = path.join(dir, path.basename(dll)), temp = to + '.launcher-tmp';
    await fs.mkdir(dir, { recursive: true });
    if (await exists(to)) return;
    try { await fs.copyFile(dll, temp); await fs.rename(temp, to); } finally { await fs.rm(temp, { force: true }).catch(() => {}); }
  }
  /** Nome livre: "PCSX2", "PCSX2 2"… */
  private async free(base: string, name: string) {
    for (let n = 1; n < 50; n++) { const dir = path.join(base, n > 1 ? `${name} ${n}` : name); if (!await exists(dir)) return dir; }
    throw new StoreProblem('write');
  }
}

/** Perfil de teste e captura: as mesmas respostas, sem rede e sem baixar nada. */
export class DemoStore {
  private jobs: StoreJob[] = [];
  private offers = new Map<string, StoreOffer>();
  private clocks = new Map<string, NodeJS.Timeout>();
  constructor(private o: Pick<EmulatorStoreOptions, 'catalog' | 'changed' | 'adopt'> & { root: string }) {}
  async start() {}
  async stop() { for (const c of this.clocks.values()) clearInterval(c); }
  view(): StoreView {
    return { items: EMULATOR_PRESETS.map(p => ({ preset: p.id, name: p.name, systems: p.systems, from: STORE[p.id].from, license: STORE[p.id].license, have: this.o.catalog.retro.emulators.some(e => e.preset === p.id), ...(STORE[p.id].manual && { manual: STORE[p.id].manual }), links: storeLinks(p.id) })), jobs: this.jobs };
  }
  async offer(t: { game?: string; system?: string; preset?: string }): Promise<StoreOffer | null> {
    const retro = this.o.catalog.retro, game = retro.games.find(g => g.id === t?.game), system = game?.system ?? (validSystem(t?.system) ? t.system : null);
    if (game && game.kind !== 'rom' || system === 'ports') return null;
    if (!t.preset && system && await storeNeeds(this.o.catalog, t) === 'nothing') return null;
    const preset = t.preset ?? (system && usual(this.o.catalog, system, game?.emulator)?.preset || SUGGESTED[system ?? '']?.[0]);
    if (!presetById(preset)) throw new Error('Emulador inválido.');
    const offer = demoOffer(preset!, system, game?.id);
    if (offer.token) this.offers.set(offer.token, offer);
    return offer;
  }
  async get(token: unknown): Promise<string> {
    const offer = this.offers.get(String(token));
    if (!offer) throw new Error('Esta oferta venceu. Procure o emulador de novo.');
    const id = randomBytes(6).toString('hex'), job: StoreJob = { id, preset: offer.preset, name: offer.name, system: offer.system, kind: 'download', version: offer.version, phase: 'downloading', received: 0, total: offer.size!, speed: 16e6, ...(offer.game && { game: offer.game }), notes: offer.notes, links: offer.links };
    this.jobs = [...this.jobs.filter(j => j.preset !== offer.preset), job];
    this.run(job);
    return id;
  }
  private run(job: StoreJob) {
    this.clocks.set(job.id, setInterval(() => {
      job.received = Math.min(job.total, job.received + job.total / 10);
      if (job.received >= job.total) { clearInterval(this.clocks.get(job.id)); job.phase = 'finishing'; void this.done(job); }
      this.o.changed(this.jobs);
    }, 200));
    this.o.changed(this.jobs);
  }
  private async done(job: StoreJob) {
    const p = presetById(job.preset)!, exe = path.join(this.o.root, ...HOME, p.name, p.exes[0]);
    await fs.mkdir(path.dirname(exe), { recursive: true });
    await fs.writeFile(exe, '');
    if (p.id === 'retroarch' && job.system) { const core = coreFile(exe, job.system); await fs.mkdir(path.dirname(core), { recursive: true }); await fs.writeFile(core, ''); }
    job.emulator = await this.o.adopt(job.preset, exe, job.system ? [job.system] : []);
    job.phase = 'done'; job.speed = 0;
    this.o.changed(this.jobs);
  }
  async act(id: unknown, action: unknown) {
    const job = this.jobs.find(j => j.id === id);
    if (!job) throw new Error('Este download não está mais na lista.');
    clearInterval(this.clocks.get(job.id));
    if (action === 'retry') { job.received = 0; job.phase = 'downloading'; return this.run(job); }
    this.jobs = this.jobs.filter(j => j !== job);
    this.o.changed(this.jobs);
  }
}
