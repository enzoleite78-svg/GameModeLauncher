// ROMs no Google Drive da pessoa: conta própria (só leitura), pastas escolhidas, lista do que dá para instalar e fila.
// A lista fica só neste PC, em userData/roms-drive. Nada daqui entra na biblioteca, nas estatísticas ou na nuvem antes de
// instalado. Nenhum nome de arquivo do Drive vai para o registro: os erros só têm textos prontos.
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { CatalogStore } from './catalog';
import { GoogleLogin, googleKey, HOSTS, type GoogleHosts, type GoogleKey } from './cloudStore';
import { DRIVE_READ, DriveProblem, DriveReader, problemOf } from './driveApi';
import { diskState, DriveInstaller, type DiskState, type DriveInstallOptions } from './driveInstall';
import { findRoms, leave, readUnit, shortId, type FoundFile, type FoundList, type FoundRom, type Left } from './driveScan';
import { ImageCache } from './imageCache';
import { readJson, writeJson } from './jsonFile';
import { codeTitle, undisc } from './retroScan';
import { romStem } from './wiiu';
import { zipSize } from './archive';
import { consolesFor, DRIVE_TEXT, folderConsoles, guessConsole, PACK_CODES, safeName, unpacks, type DriveAccount, type DriveBrowse, type DriveCode, type DriveLeft, type DriveNeed, type DriveRom, type DriveRomsView } from '../shared/driveRoms';
import { LIMITS, parseTitle, trimTail, type RetroGame } from '../shared/retro';
import { groupKey, type RetroDigests } from '../shared/retroVersions';

/** A letra e o volume: outro pendrive na mesma letra é outro disco. */
const diskKey = (d: { root: string; vol?: string }) => d.root + '|' + (d.vol ?? '');
interface Account { key?: GoogleKey; token?: string; name?: string }
interface Choices { folders: { id: string; name: string }[]; /** Console por pasta (id do Drive) e por jogo. */ byFolder: Record<string, string>; byRom: Record<string, string>; whilePlaying: boolean }
interface Place { id: string | null; name: string; page: string; up: string | null; /** Só pastas de verdade podem ser escolhidas. */ real: boolean }

export interface DriveRomsOptions {
  dir: string;
  catalog: CatalogStore;
  digests: () => RetroDigests;
  /** Muda quando `digests` muda. */
  digestRevision: () => number;
  protect: (text: string) => Promise<string>;
  unprotect: (text: string) => Promise<string>;
  /** Chave que vem na versão publicada. A da pessoa, se houver, vale no lugar dela. */
  embeddedKey: string;
  /** Conta da nuvem dos saves, só para o Google já sugerir a mesma. */
  suggest?: () => Promise<string | undefined>;
  openUrl: (url: string) => Promise<unknown>;
  volumes: DriveInstallOptions['volumes'];
  playing: () => boolean;
  /** Põe a pasta na lista do console, se faltar, e lê as pastas dele. */
  register: (system: string, dir: string) => Promise<void>;
  scan: (system: string) => Promise<void>;
  trash: (file: string) => Promise<void>;
  /** Capa pelo robô de artes. null = não existe; undefined = busca desligada; erro = não deu para procurar. */
  cover: (game: RetroGame) => Promise<Buffer | null | undefined>;
  changed: () => void;
  progress: () => void;
  hosts?: GoogleHosts;
  request?: typeof fetch;
  pause?: number;
  tuning?: DriveInstallOptions['tuning'];
}

const UNIT: Record<string, string> = { '.wiiu': 'wiiu', '.ps3': 'ps3', '.xex': 'x360' };
const PROBLEM: Record<NonNullable<FoundRom['problem']>, string> = {
  incomplete: 'Faltam arquivos deste jogo no Drive. Confira se todos os discos e faixas estão na mesma pasta.',
  program: 'Tem um programa no meio dos arquivos deste jogo. Por segurança, o launcher não baixa.',
  denied: DRIVE_TEXT.denied, name: DRIVE_TEXT.name,
  parts: 'Este jogo tem partes demais para o launcher.', volumes: DRIVE_TEXT.volumes,
  unread: 'O Google não deixou ler a lista de arquivos deste jogo agora. Procure de novo mais tarde.',
};
const LEFT: Record<string, string> = {
  lost: 'Pastas que não abriram desta vez. Procure de novo mais tarde.',
  console: 'Pastas de consoles que o launcher não tem.',
  update: 'Atualizações e DLCs soltas. Sozinhas, elas não são um jogo.',
  folder: 'Pastas puladas pelo nome, como BIOS, saves, capas e atualizações.',
  bios: 'BIOS e arquivos de sistema dos consoles.',
  program: 'Programas. Por segurança, o launcher não baixa.',
  notes: 'Saves, textos e outros arquivos de apoio.',
};
const isRegion = (tag: string) => tag.split(',').some(t => /^(?:usa?|europ[ea]|eur?|ja?pa?n|jpn?|jap[aã]o|world|mundo|bra[sz]il|br|asia|[áa]sia|korea|china|taiwan|france|germany|spain|italy|uk|australia|canada|[uejw])$/i.test(t.trim()));
const LIST = /\.(cue|m3u|gdi)$/i, base = (p: string) => p.split(/[/\\]/).at(-1)!.toLowerCase(), tick = () => new Promise<void>(resolve => setImmediate(resolve));
interface Built { version: number; roms: DriveRom[]; installed: DriveRomsView['installed']; left: DriveLeft[]; skipped: number }
/** Recusas que valem para a conta inteira, e não para um arquivo. */
const BLOCKED: DriveCode[] = ['api-off', 'policy', 'scope'];
const REFRESH = 6 * 3600e3, MAX_FOLDERS = 20;
const record = (v: unknown): v is Record<string, string> => !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(x => typeof x === 'string');

export class DriveRoms {
  readonly install: DriveInstaller;
  private readonly login: GoogleLogin;
  private readonly reader: DriveReader;
  private readonly covers: ImageCache;
  private account?: Promise<Account>;
  private expired = false;
  private problem?: string;
  private signing?: AbortController;
  private choices: Choices;
  private found: FoundList | null;
  private places = new Map<string, Place>();
  private scanning?: { stop: AbortController; run: Promise<void>; seen: number };
  private message?: string;
  /** Capas que não existem, e as que falharam (quando tentar de novo). */
  private uncovered = new Set<string>();
  private failed = new Map<string, { until: number; times: number }>();
  private covering = new Map<string, Promise<Buffer | null>>();
  private waiting: { key: string; game: RetroGame; done: (bytes: Buffer | null) => void }[] = [];
  private drawing = 0;
  private built?: { key: unknown[]; run: Promise<Built> };
  private version = 0;
  private announce?: NodeJS.Timeout;

  constructor(private readonly o: DriveRomsOptions) {
    const saved = readJson<Choices>(this.file('pastas.json')), list = readJson<FoundList>(this.file('lista.json'));
    this.choices = { folders: Array.isArray(saved?.folders) ? saved.folders.filter(f => typeof f?.id === 'string' && /^[\w-]{1,200}$/.test(f.id) && typeof f.name === 'string').slice(0, MAX_FOLDERS) : [],
      byFolder: record(saved?.byFolder) ? saved.byFolder : {}, byRom: record(saved?.byRom) ? saved.byRom : {}, whilePlaying: saved?.whilePlaying === true };
    this.found = list && Array.isArray(list.roms) && Array.isArray(list.missing) && list.texts && Number.isFinite(list.at) ? { ...list, // O nome é refeito com as regras de hoje: a lista guardada não precisa de outra busca.
      roms: list.roms.map(r => ({ ...r, title: codeTitle(trimTail(r.title), r.folders?.[0]?.name ?? ''), ...((r.problem as string) === 'folder' && { problem: undefined }) })), left: list.left ?? {}, lost: list.lost ?? [] } : null;
    this.covers = new ImageCache(this.file('capas'), 100 * 1024 ** 2);
    const hosts = o.hosts ?? HOSTS;
    this.login = new GoogleLogin(() => this.key(), {
      read: async () => (await this.read()).token ?? null,
      save: async token => { if (!token) this.expired = true; await this.save({ token: token ?? undefined }); this.touch(); },
    }, hosts, o.request, DRIVE_READ);
    this.reader = new DriveReader(this.login, hosts, o.request, o.pause);
    this.install = new DriveInstaller({ dir: o.dir, reader: this.reader, unit: (folder, signal) => readUnit(this.reader, folder, signal), volumes: o.volumes, playing: o.playing, whilePlaying: () => this.choices.whilePlaying, trash: o.trash,
      changed: () => this.touch(), progress: o.progress, tuning: o.tuning, accepts: (system, dir, sub) => this.accepts(system, dir, sub),
      deliver: async (system, dir, files) => {
        const refused = this.accepts(system, dir, false);
        if (refused) throw new Error(refused);
        if (!this.covered(system, dir)) await o.register(system, dir);
        await o.scan(system);
        return this.gameAt(files)?.id ?? null;
      } });
  }
  private file(name: string) { return path.join(this.o.dir, name); }
  /** Avisa a tela uma vez, mesmo com várias mudanças juntas. */
  private touch() { this.announce ??= setTimeout(() => { this.announce = undefined; this.o.changed(); }, 60); }

  /** Ao abrir o launcher: retoma a fila e confere as pastas se a última busca já tem algumas horas. */
  async start() {
    if ((await this.state()).state !== 'connected') return;
    this.install.start();
    if (this.choices.folders.length && Date.now() - (this.found?.at ?? 0) > REFRESH) void this.refresh().catch(() => {});
  }
  async stop() { this.signing?.abort(); this.scanning?.stop.abort(); await this.install.stop(); }

  // ---- conta ----
  private read() {
    return this.account ??= (async (): Promise<Account> => {
      let text: string;
      try { text = await fs.readFile(this.file('conta.json'), 'utf8'); } catch { return {}; }
      try {
        const a = JSON.parse(await this.o.unprotect(text)) as Account;
        return { key: googleKey(a.key && { client_id: a.key.id, client_secret: a.key.secret }) ?? undefined, token: typeof a.token === 'string' ? a.token : undefined, name: typeof a.name === 'string' ? a.name.slice(0, 120) : undefined };
      } catch { return {}; }
    })();
  }
  private async save(change: Partial<Account>) {
    const next = { ...await this.read(), ...change }, file = this.file('conta.json');
    await fs.mkdir(this.o.dir, { recursive: true });
    await fs.writeFile(file + '.tmp', await this.o.protect(JSON.stringify(next)));
    await fs.rename(file + '.tmp', file);
    this.account = Promise.resolve(next);
  }
  private async key() { return (await this.read()).key ?? googleKey(this.o.embeddedKey); }
  private async state(): Promise<DriveAccount> {
    const a = await this.read(), ownKey = !!a.key;
    if (this.signing) return { state: 'signing-in', ownKey };
    if (!await this.key()) return { state: 'no-key', ownKey };
    if (a.token) return { state: 'connected', name: a.name, ownKey };
    return { state: this.expired ? 'expired' : 'signed-out', ownKey, ...(this.problem && { problem: this.problem }) };
  }
  /** Guarda a chave da pessoa, cifrada. O conteúdo nunca vai para a tela nem para o registro. */
  async useKey(file: string) {
    const stat = await fs.stat(file), key = stat.size < 20_000 ? googleKey(await fs.readFile(file, 'utf8')) : null;
    if (!key) throw new Error('Esse arquivo não é a chave de aplicativo do Google (JSON do tipo "App para computador").');
    // O login só vale com a chave que o pediu.
    if ((await this.key())?.id !== key.id) await this.login.leave();
    await this.save({ key: key.id === googleKey(this.o.embeddedKey)?.id ? undefined : key });
    this.expired = false; this.problem = undefined;
    this.touch();
    return this.state();
  }
  async enter() {
    if (this.signing) throw new Error('O login já está aberto no navegador.');
    const cancel = this.signing = new AbortController();
    this.touch();
    this.problem = undefined;
    const a = await this.read(), who = [a.name, await this.o.suggest?.().catch(() => undefined)].find(x => /^[^\s@]+@[^\s@]+$/.test(x ?? ''));
    let off: DriveProblem | undefined;
    try {
      await this.login.enter(url => this.o.openUrl(url + (who ? '&login_hint=' + encodeURIComponent(who) : '')), AbortSignal.any([cancel.signal, AbortSignal.timeout(300_000)]));
      this.expired = false;
      this.message = undefined;
      // O nome é só enfeite, mas uma recusa aqui vale para tudo.
      await this.reader.owner(AbortSignal.timeout(20_000)).then(name => this.save({ name }), err => { const p = problemOf(err); if (BLOCKED.includes(p.code)) off = p; });
      if (off) await this.refused(off);
    } catch (err) {
      if (cancel.signal.aborted) throw err;
      const text = err instanceof Error ? err.message : '';
      this.problem = /arquivo da chave/.test(text) && !a.key ? 'O Google recusou a chave deste launcher. Não é problema da sua conta: procure uma versão nova no GameModeHub.' : text;
      throw new Error(this.problem);
    } finally { this.signing = undefined; this.touch(); }
    if (off?.code === 'scope') throw off;
    this.install.start();
    this.install.signedIn();
    // Entrou, mas nada vai abrir antes disso: melhor saber já.
    if (off) throw off;
    if (this.choices.folders.length) void this.refresh().catch(() => {});
    return this.state();
  }
  cancelEnter() { this.signing?.abort(); }
  /** Sem a permissão, o login não serve para nada: a tela volta a oferecer a entrada, com o motivo. */
  private async refused(p: DriveProblem) {
    if (p.code !== 'scope') { this.message = p.message; return; }
    this.problem = p.message;
    await this.login.leave();
  }
  /** Desliga: apaga o login, as pastas escolhidas e a lista. Os jogos instalados e o registro deles ficam. */
  async leave() {
    this.signing?.abort();
    await this.halt();
    await this.install.signedOut();
    // Sem a chave do launcher, a da pessoa fica: ela não teria como entrar de novo.
    await this.save({ token: undefined, name: undefined, ...(googleKey(this.o.embeddedKey) && { key: undefined }) });
    await this.login.leave();
    this.expired = false; this.problem = undefined; this.message = undefined; this.found = null;
    this.choices = { ...this.choices, folders: [], byFolder: {}, byRom: {} };
    this.places.clear(); this.uncovered.clear(); this.failed.clear();
    writeJson(this.file('pastas.json'), this.choices);
    rmSync(this.file('lista.json'), { force: true });
    await this.covers.clear().catch(() => {});
    this.touch();
    return this.state();
  }
  private async needLogin() { if ((await this.state()).state !== 'connected') throw new Error('Entre na sua conta do Google primeiro.'); }

  // ---- pastas ----
  private place(p: Place) {
    const token = randomUUID();
    this.places.set(token, p);
    while (this.places.size > 5000) this.places.delete(this.places.keys().next().value!);
    return token;
  }
  /** null = início. Só lista nomes de pastas. */
  async browse(token: unknown): Promise<DriveBrowse> {
    await this.needLogin();
    if (token === null) {
      this.places.clear();
      return { title: 'Google Drive', up: null, choose: null, chosen: false, more: null, folders: [['root', 'Meu Drive'], [null, 'Compartilhados comigo']].map(([id, name]) => ({
        token: this.place({ id, name: name!, page: '', up: null, real: false }), name: name!, chosen: false })) };
    }
    const at = typeof token === 'string' ? this.places.get(token) : undefined;
    if (!at) throw new Error('A lista mudou. Abra as pastas de novo.');
    const { folders, next } = await this.reader.folders(at.id, at.page, AbortSignal.timeout(60_000)).catch(async err => { const p = problemOf(err); if (BLOCKED.includes(p.code)) { await this.refused(p); this.touch(); } throw err; }), chosen = new Set(this.choices.folders.map(f => f.id));
    // Abriu: o que faltava já vale.
    if (BLOCKED.some(code => this.message === DRIVE_TEXT[code])) { this.message = undefined; this.touch(); }
    // A página seguinte aponta para o mesmo lugar: "voltar" continua subindo um nível.
    const self = at.page ? this.place({ ...at, page: '' }) : token as string;
    return { title: at.name, up: at.up, choose: at.real ? self : null, chosen: !!at.id && chosen.has(at.id), more: next ? this.place({ ...at, page: next }) : null,
      folders: folders.map(f => ({ token: this.place({ id: f.id, name: f.name.slice(0, 200), page: '', up: self, real: true }), name: f.name.slice(0, 200), chosen: chosen.has(f.id) })) };
  }
  async choose(token: unknown) {
    const at = typeof token === 'string' ? this.places.get(token) : undefined;
    if (!at?.real || !at.id) throw new Error('Escolha uma pasta de dentro do Drive.');
    if (this.choices.folders.some(f => f.id === at.id)) throw new Error('Essa pasta já está na lista.');
    if (this.choices.folders.length >= MAX_FOLDERS) throw new Error(`Limite de ${MAX_FOLDERS} pastas.`);
    this.keep({ folders: [...this.choices.folders, { id: at.id, name: at.name }] });
    void this.again();
  }
  /** Tira a pasta da lista. Nada muda no Drive nem nos jogos instalados. */
  async forget(id: unknown) {
    const folder = this.choices.folders.find(f => shortId('p', f.id) === id);
    if (!folder) throw new Error('Pasta inválida.');
    this.keep({ folders: this.choices.folders.filter(f => f !== folder) });
    if (this.found) { this.found = { ...this.found, roms: this.found.roms.filter(r => r.folders.at(-1)?.id !== folder.id) }; writeJson(this.file('lista.json'), this.found); }
    if (this.choices.folders.length) void this.again(); else await this.halt();
    this.touch();
  }
  private keep(change: Partial<Choices>) { this.choices = { ...this.choices, ...change }; writeJson(this.file('pastas.json'), this.choices); this.touch(); }
  options(patch: unknown) {
    const on = (patch as { whilePlaying?: unknown })?.whilePlaying;
    if (typeof on !== 'boolean') throw new Error('Opção inválida.');
    this.keep({ whilePlaying: on });
  }
  /** "Qual é o console?": vale para o jogo ou para uma pasta inteira, e fica lembrado. null = esquecer a resposta. */
  console(kind: unknown, id: unknown, system: unknown) {
    const roms = this.found?.roms ?? [];
    if (kind === 'game') {
      const rom = roms.find(r => r.id === id);
      if (!rom || rom.folder || system !== null && !consolesFor(rom.ext).includes(system as string)) throw new Error('Esse console não abre este arquivo.');
      const { [rom.id]: _, ...rest } = this.choices.byRom;
      this.keep({ byRom: system === null ? rest : { ...rest, [rom.id]: system as string } });
    } else if (kind === 'folder') {
      const folder = [...this.choices.folders, ...roms.flatMap(r => r.folders)].find(f => shortId('p', f.id) === id);
      if (!folder || system !== null && !this.systems.includes(system as string)) throw new Error('Console inválido.');
      const { [folder.id]: _, ...rest } = this.choices.byFolder;
      this.keep({ byFolder: system === null ? rest : { ...rest, [folder.id]: system as string } });
    } else throw new Error('Escolha inválida.');
  }
  private systems = [...new Set(['.zip', '.7z', '.rar', '.iso', '.bin', '.cue', '.chd', '.nds', '.3ds', '.xci', '.vpk', '.xex', '.gdi', '.wua', '.rvz', '.pbp', '.n64', '.gba', '.gbc', '.gb'].flatMap(consolesFor))];

  // ---- busca ----
  refresh(): Promise<void> {
    if (this.scanning) return this.scanning.run;
    const stop = new AbortController(), now = this.scanning = { stop, seen: 0, run: Promise.resolve() }, chosen = this.choices.folders;
    this.message = undefined;
    now.run = (async () => {
      try {
        await this.needLogin();
        const list = await findRoms(this.reader, chosen, this.found, n => { now.seen = n; this.o.progress(); }, stop.signal);
        stop.signal.throwIfAborted();
        // Uma pasta que não respondeu mantém o que se sabia dela.
        const lost = new Set([...list.missing, ...list.lost]), ids = new Set(list.roms.map(r => r.id));
        list.roms.push(...(this.found?.roms ?? []).filter(r => (r.folders.some(f => lost.has(f.id)) || lost.has(r.folder ?? '')) && !ids.has(r.id)));
        this.found = list;
        this.uncovered.clear(); this.failed.clear();
        writeJson(this.file('lista.json'), list);
      } catch (err) {
        if (stop.signal.aborted) return;
        if (problemOf(err).code === 'scope') await this.refused(problemOf(err));
        else this.message = err instanceof Error && err.message.startsWith('Entre na') ? err.message : problemOf(err).code === 'offline' ? 'Sem conexão. Mostrando a última lista guardada.' : problemOf(err).message;
      } finally { this.scanning = undefined; this.touch(); }
    })();
    this.touch();
    return now.run;
  }
  private async halt() { this.scanning?.stop.abort(); await this.scanning?.run; }
  private async again() { await this.halt(); await this.refresh(); }
  /** Para a busca. A lista anterior continua valendo. */
  cancelRefresh() { return this.halt(); }

  // ---- lista ----
  private system(rom: FoundRom) {
    if (rom.folder) return { system: UNIT[rom.ext] ?? null, options: [] as string[] };
    return guessConsole(rom.folders.map(f => ({ name: f.name, picked: this.choices.byFolder[f.id] })), rom.ext, this.choices.byRom[rom.id]);
  }
  /** O jogo da biblioteca que abre um destes arquivos. O jogo em pasta aponta só para o programa principal. */
  private gameAt(files: string[]) { const at = new Set(files.map(f => f.toLowerCase())); return this.o.catalog.retro.games.find(g => !g.missing && g.files.some(f => at.has(f.toLowerCase()))); }

  /** Conta, busca e fila são leves e vão sempre. A lista só vai quando mudou desde `known`. */
  async view(known?: unknown): Promise<DriveRomsView> {
    const { version, roms, installed, left, skipped } = await this.list(), found = this.found, missing = new Set(found?.missing);
    return { account: await this.state(), folders: this.choices.folders.map(f => ({ id: shortId('p', f.id), name: f.name, system: this.choices.byFolder[f.id] ?? null, missing: missing.has(f.id) })),
      scan: { running: !!this.scanning, seen: this.scanning?.seen ?? 0, at: found?.at ?? 0, message: this.message, truncated: found?.truncated ?? false, skipped, left },
      version, roms: known === version ? null : roms, installed, jobs: this.install.list(), options: { whilePlaying: this.choices.whilePlaying }, ...(this.install.notice && { notice: this.install.notice }) };
  }
  /** A lista pronta, refeita só quando muda algo de que ela depende. */
  private async list(): Promise<Built> {
    const roots = new Map<string, DiskState>();
    for (const g of this.install.installed) if (!roots.has(diskKey(g))) roots.set(diskKey(g), await Promise.race([diskState(g), new Promise<DiskState>(r => setTimeout(() => r('off'), 3000).unref())]));
    const { games, meta, versions } = this.o.catalog.retro;
    const key = [this.found, this.choices.byFolder, this.choices.byRom, this.install.installed, games.length ? games : null, meta, versions, this.o.digestRevision(), [...roots].join()];
    if (this.built && key.every((k, i) => k === this.built!.key[i])) return this.built.run;
    const run = this.build(roots, ++this.version);
    this.built = { key, run };
    run.catch(() => { if (this.built?.run === run) this.built = undefined; });
    return run;
  }
  /** Com milhares de jogos, cede a vez entre um pedaço e outro: nada aqui pode travar a navegação. */
  private async build(roots: Map<string, DiskState>, version: number): Promise<Built> {
    const retro = this.o.catalog.retro, digests = this.o.digests(), found = this.found, reg = this.install.installed;
    const inFolder = new Map<string, RetroGame>(), byPath = new Map<string, RetroGame>(), bySum = new Map<string, RetroGame>(), byName = new Map<string, RetroGame[]>(), byTitle = new Map<string, RetroGame>();
    let n = 0;
    for (const g of retro.games) {
      if (++n % 250 === 0) await tick();
      if (g.kind !== 'rom' || g.missing) continue;
      for (const f of g.files) byPath.set(f.toLowerCase(), g);
      const d = digests[g.id], name = g.system + '|' + base(g.path), key = groupKey(retro, g);
      if (d) bySum.set(g.system + d.md5 + d.size, g);
      const same = byName.get(name);
      if (same) same.push(g); else byName.set(name, [g]);
      if (!byTitle.has(key)) byTitle.set(key, g);
      // Um jogo em pasta pode mostrar o nome oficial. A pasta tem o nome que a pessoa conhece.
      const own = groupKey(retro, { ...g, ...parseTitle(romStem(g.path) + '.x') });
      if (own !== key && !inFolder.has(own)) inFolder.set(own, g);
    }
    const match = (g: RetroGame) => ({ id: g.id, title: retro.meta?.[g.id]?.title ?? g.title, tags: g.tags });
    /** `all`: todos os arquivos já estão na biblioteca. Senão, `near` é o que mais se parece. */
    const owned = (r: FoundRom, system: string) => {
      const names = new Map(r.files.map(f => [base(f.rel), f])), have = new Set<FoundFile>(), need = r.files.filter(f => !LIST.test(f.rel));
      let hit: RetroGame | undefined, near: RetroGame | undefined;
      for (const f of r.files) for (const g of new Set([bySum.get(system + f.md5 + f.size), ...byName.get(system + '|' + base(f.rel)) ?? []])) {
        if (!g) continue;
        const d = digests[g.id], exact = d && r.files.find(x => x.md5 === d.md5 && x.size === d.size), own = g.files.flatMap(p => names.get(base(p)) ?? []);
        const whole = own.length === g.files.length && own.reduce((t, x) => t + x.size, 0) === g.size;
        // Nome e tamanho só valem enquanto o conteúdo não é conhecido.
        if (d ? !exact : !whole) { near ??= g; continue; }
        if (exact) have.add(exact);
        if (whole) for (const x of own) have.add(x);
        hit ??= g;
      }
      return { all: !!hit && need.every(f => have.has(f)), near: hit ?? near };
    };
    // De qual registro é cada jogo da biblioteca. Vale primeiro o disco certo. Com outro disco na mesma letra, basta aqui o que a
    // biblioteca já viu no lugar; o conteúdo só é conferido na hora de desinstalar.
    const home = new Map<string, { rom: string; game: RetroGame }>(), places = new Map<string, DiskState[]>();
    for (const want of ['on', 'other'] as const) for (const g of reg) {
      const game = roots.get(diskKey(g)) === want && g.files.map(f => byPath.get(f.path.toLowerCase())).find(Boolean);
      if (game && !home.has(game.id) && (want === 'on' || g.files.length > 1 || game.size === g.files[0].size)) home.set(game.id, { rom: g.rom, game });
    }
    for (const g of reg) places.set(g.rom, [...places.get(g.rom) ?? [], roots.get(diskKey(g)) ?? 'off']);
    const here = new Map([...home.values()].map(h => [h.rom, h.game])), roms: DriveRom[] = [], left: Left = structuredClone(found?.left ?? {});
    for (const r of found?.roms ?? []) {
      if (++n % 250 === 0) await tick();
      const { system, options, reason } = { reason: undefined, ...this.system(r) };
      if (reason === 'skip') {
        const other = r.folders.find(f => folderConsoles(f.name)?.ids.length === 0);
        leave(left, other ? 'console' : r.ext, other?.name ?? r.title);
        continue;
      }
      const rom: DriveRom = { id: r.id, title: r.title, tags: r.tags, system, options, size: r.size, files: r.count, status: 'new', ...(r.maybe && { maybe: true }),
        folders: r.folders.map(f => ({ id: shortId('p', f.id), name: f.name })), cover: 'gameimg://drive/' + r.id };
      roms.push(rom);
      const game = here.get(r.id);
      if (game) { rom.status = 'installed'; rom.match = match(game); continue; }
      if (places.get(r.id)?.every(p => p === 'off')) { rom.status = 'away'; rom.note = 'Instalado em um disco que não está ligado agora.'; continue; }
      if (system) {
        const pack = unpacks(system, r.ext), title = groupKey(retro, this.pretend(r, system)), { all, near } = pack ? { all: false, near: undefined } : owned(r, system), alike = near ?? byTitle.get(title) ?? inFolder.get(title);
        if (alike) rom.match = match(alike);
        if (pack) rom.packed = true;
        // O conteúdo de um compactado não dá para comparar: vale o nome, com a mesma região.
        const tags = alike && [...alike.tags, ...parseTitle(romStem(alike.path) + '.x').tags].map(t => t.toLowerCase());
        // Sem região no Drive, não dá para saber se é a mesma da biblioteca.
        if (all || pack && tags && r.tags.every(t => tags.includes(t.toLowerCase())) && (r.tags.some(isRegion) || !tags.some(isRegion))) { rom.status = 'have'; continue; }
        if (alike) rom.note = 'Possível repetido: já existe um jogo com este nome na biblioteca.';
      }
      if (r.problem) { rom.status = r.problem === 'incomplete' ? 'incomplete' : 'blocked'; rom.note = PROBLEM[r.problem]; }
      else if (reason === 'unsupported') { rom.status = 'blocked'; rom.note = `O launcher não abre arquivos ${r.ext} do console desta pasta.`; }
      else if (!system) rom.status = 'question';
    }
    const known = new Set(found?.roms.map(r => r.id));
    const order = Object.keys(LEFT), place = (why: string) => why.startsWith('.') ? 1.5 : order.indexOf(why);
    return { version, roms, installed: [...home.values()].map(h => ({ rom: h.rom, game: h.game.id, again: known.has(h.rom) })),
      skipped: Object.values(left).reduce((t, l) => t + l.count, 0),
      left: Object.entries(left).sort((x, y) => place(x[0]) - place(y[0]) || y[1].count - x[1].count).map(([why, l]) => ({ why: LEFT[why] ?? `Arquivos ${why}: o launcher não abre este formato.`, count: l.count, names: [...new Set(l.names)] })) };
  }
  /** O jogo como o Retrô o veria, só para comparar nomes e procurar a capa. O caminho não existe. */
  private pretend(r: FoundRom, system: string): RetroGame {
    // A pasta vai junto porque pode trazer o código do disco.
    const file = path.join(this.o.dir, 'nada', safeName(r.folders[0]?.name ?? '') || '_', r.files[0]?.rel ?? r.title + '.wua');
    return { id: 'r' + r.id.slice(1), system, title: r.title, tags: r.tags, path: file, files: [file], size: r.size, mtime: 0, added: 0, missing: false, kind: 'rom', emulator: null, hidden: false, cover: null };
  }

  // ---- instalar ----
  private rom(id: unknown) {
    const r = this.found?.roms.find(x => x.id === id);
    if (!r) throw new Error('A lista mudou. Escolha o jogo de novo.');
    return r;
  }
  /** A pasta já é lida por este console? */
  private covered(system: string, dir: string) {
    const cfg = this.o.catalog.retroSystem(system), at = path.resolve(dir).toLowerCase();
    return cfg.dirs.some(d => { const root = path.resolve(d).toLowerCase(); return root === at || cfg.recursive && at.startsWith(root.endsWith(path.sep) ? root : root + path.sep); });
  }
  private accepts(system: string, dir: string, sub: boolean): string | null {
    const cfg = this.o.catalog.retroSystem(system);
    if (this.o.catalog.snapshot().readOnly) return 'Catálogo em somente leitura.';
    if (sub && !cfg.recursive) return 'Este jogo fica numa pasta própria. Ligue "Ler subpastas" neste console para instalar.';
    return !this.covered(system, dir) && cfg.dirs.length >= LIMITS.dirs ? `Este console já tem ${LIMITS.dirs} pastas. Tire uma para instalar.` : null;
  }
  async disks(id: unknown) {
    const r = this.rom(id);
    const { need, biggest } = await this.need(id);
    return this.install.disks(need, biggest);
  }
  private sizes = new Map<string, { total: number; biggest: number } | null>();
  /** Quanto espaço a instalação pede. Num .zip, o índice no fim do arquivo já diz o tamanho extraído. */
  async need(id: unknown): Promise<DriveNeed & { biggest: number; grow?: number }> {
    const r = this.rom(id), { system } = this.system(r), biggest = Math.max(0, ...r.files.map(f => f.size));
    if (r.folder || !system || !unpacks(system, r.ext)) return { download: r.size, need: r.size, sure: true, biggest };
    let grow = 0, most = biggest, sure = true;
    for (const f of r.files) {
      let size = this.sizes.get(f.md5);
      if (size === undefined) try {
        size = r.ext === '.zip' ? await zipSize((at, n) => this.reader.bytes(f.id, at, n, AbortSignal.timeout(20_000)), f.size) : null;
        this.sizes.set(f.md5, size);
      } catch (err) {
        // Senha, partes ou conteúdo suspeito: melhor saber agora do que depois de baixar tudo. Sem conexão, fica para depois.
        if (err instanceof DriveProblem && PACK_CODES.includes(err.code)) throw new Error(err.message);
        size = null;
      }
      if (size) { grow += size.total; most = Math.max(most, size.biggest); } else { grow += f.size; sure = false; }
    }
    return { download: r.size, need: r.size + grow, sure, biggest: most, grow };
  }
  async begin(id: unknown, disk: unknown) {
    const r = this.rom(id);
    await this.needLogin();
    const now = (await this.list()).roms.find(x => x.id === r.id);
    if (now?.status !== 'new' || !now.system) throw new Error(now?.status === 'question' ? 'Escolha o console deste jogo primeiro.' : now?.note ?? 'Você já tem este jogo.');
    const { grow } = await this.need(id);
    this.install.start();
    return this.install.add({ ...(grow !== undefined && { pack: { name: r.files.length > 1 ? undisc(path.parse(r.files[0].rel).name) : path.parse(r.files[0].rel).name, grow } }), id: r.id, title: r.title, system: now.system, files: r.files, unit: r.folder, size: r.size }, disk);
  }
  review(id: unknown) { return this.install.review(String(id)); }
  async uninstall(token: unknown) { await this.o.scan(await this.install.remove(token)); this.touch(); }

  // ---- capas ----
  /** gameimg://drive/<id>. Guardada neste PC; nunca procurada durante um jogo. */
  async serve(url: URL): Promise<Response | null> {
    if (url.hostname !== 'drive') return null;
    // 404 = não tem capa, e a tela não pergunta de novo. 503 = ainda não deu para saber: ela tenta mais tarde.
    const none = (status = 404) => new Response(null, { status, headers: { 'access-control-allow-origin': '*' } }), rom = this.found?.roms.find(r => r.id === url.pathname.slice(1)), system = rom && this.system(rom).system;
    if (!rom || !system) return none();
    const key = rom.id + '-' + system, bytes = await fs.readFile(this.file(path.join('capas', key))).catch(() => null) ?? await this.draw(key, this.pretend(rom, system));
    return bytes ? new Response(new Uint8Array(bytes), { headers: { 'content-type': bytes[0] === 0x89 ? 'image/png' : bytes[0] === 0x52 ? 'image/webp' : 'image/jpeg', 'cache-control': 'no-cache', 'access-control-allow-origin': '*' } }) : none(this.uncovered.has(key) ? 404 : 503);
  }
  /** Três por vez, a mais recente primeiro: é a que está na tela. As muito antigas já passaram e são descartadas. */
  private draw(key: string, game: RetroGame): Promise<Buffer | null> {
    if (this.uncovered.has(key) || this.o.playing() || (this.failed.get(key)?.until ?? 0) > Date.now()) return Promise.resolve(null);
    const known = this.covering.get(key);
    if (known) {
      const i = this.waiting.findIndex(w => w.key === key);
      if (i >= 0) this.waiting.push(...this.waiting.splice(i, 1));
      return known;
    }
    const run = new Promise<Buffer | null>(done => { this.waiting.push({ key, game, done }); }).finally(() => this.covering.delete(key));
    this.covering.set(key, run);
    while (this.waiting.length > 120) this.waiting.shift()!.done(null);
    this.nextCover();
    return run;
  }
  private nextCover() {
    while (this.drawing < 3 && this.waiting.length) {
      const { key, game, done } = this.waiting.pop()!;
      this.drawing++;
      void this.findCover(key, game).then(done, () => done(null)).finally(() => { this.drawing--; this.nextCover(); });
    }
  }
  private async findCover(key: string, game: RetroGame) {
    if (this.o.playing()) return null;
    let image: Buffer | null | undefined;
    try { image = await this.o.cover(game); } catch {
      // Sem internet, por exemplo. Isso passa: a próxima vez que a capa aparecer tenta de novo, com espera crescente.
      const times = (this.failed.get(key)?.times ?? 0) + 1;
      this.failed.set(key, { times, until: Date.now() + Math.min(600_000, 5000 * 2 ** times) });
      return null;
    }
    this.failed.delete(key);
    if (image) await this.covers.write(this.file(path.join('capas', key)), image, this.covers.generation).catch(() => {}); else if (image === null) this.uncovered.add(key);
    return image ?? null;
  }
}
