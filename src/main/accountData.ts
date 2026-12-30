// Dados do launcher na conta (v1.7): preferências, favoritos, progresso, coleções, notas, horas e conquistas em
// GameModeHub/Configs/Launcher/<perfil>. Chaves, senhas, caminhos, jogos e emuladores nunca saem deste PC.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';
import { validateCatalog, type Catalog } from './catalog';
import { editedGroup, erasedGroup } from './franchiseNames';
import { CloudRace, type CloudStore } from './cloudStore';
import { emptyRetro, LIMITS, type RetroData } from '../shared/retro';
import { validAvatar } from '../shared/avatars';
import { validSections } from '../shared/preferences';
import { automatic } from '../shared/collections';
import { SHELF_KEY, type ShelfEntry, type ShelfSource } from '../shared/achievementShelf';
import type { PlaySession } from '../shared/backlog';
import { validSettingsPatch, type Settings } from '../shared/settings';
import type { CloudAccountData } from '../shared/cloud';

export type AccountData = Pick<Catalog, 'controllers' | 'emulatorPads' | 'avatar' | 'homeMotion' | 'homeSections' | 'organization' | 'franchiseMemory' | 'collections' | 'userData' | 'backlogs'> &
  { settings: Partial<Settings>; play: RetroData['play'] };
export interface SavedAchievements { source: ShelfSource; key: string; title: string; entries: ShelfEntry[] }

/** Preferências que dependem deste PC, da tela ou dos programas instalados nele. */
const LOCAL = new Set<string>(['autoUpdate', 'steamSilentStart', 'returnAfterGame', 'shutdownOnMenuExit', 'hidDirect', 'pauseFreeze', 'launchOnTop', 'cloudAuto', 'epicLibrary', 'gogLibrary',
  'autoHdr', 'twoScreens', 'extraButtons', 'syncStart', 'diskWarning', 'fluidity', 'textScale', 'retroBox', 'volume', 'musicVolume', 'mouseSpeed',
  'libraryBackground', 'libraryDim', 'libraryVideoVolume', 'libraryVideoMuted', 'libraryPhotoFit'] satisfies (keyof Settings)[]);
type Tree = Record<string, unknown>;
/** Tudo o que vai para a conta. Um campo que esta versão não conhece fica lá, intacto. */
const FIELDS = new Set<string>(['settings', 'controllers', 'emulatorPads', 'avatar', 'homeMotion', 'homeSections', 'organization', 'franchiseMemory', 'collections', 'userData', 'backlogs', 'play'] satisfies (keyof AccountData)[]);
const tidy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const tree = (v: unknown): v is Tree => !!v && typeof v === 'object' && !Array.isArray(v);
const entries = (v: unknown) => tree(v) ? Object.entries(v).filter(([k]) => k !== '__proto__') : [];

/** O que este PC leva para a conta. Um avatar ou som que só existe aqui deixa valer o que já estava lá. */
export function pick(c: Catalog, base?: AccountData): AccountData {
  const settings = Object.fromEntries(entries(c.settings).filter(([k]) => !LOCAL.has(k))) as Partial<Settings>;
  if (settings.soundPack?.startsWith('user-')) { delete settings.soundPack; if (base?.settings.soundPack) settings.soundPack = base.settings.soundPack; }
  return tidy({ settings, controllers: c.controllers, emulatorPads: c.emulatorPads, avatar: c.avatar === 'custom' ? base?.avatar : c.avatar, homeMotion: c.homeMotion, homeSections: c.homeSections,
    organization: c.organization, franchiseMemory: c.franchiseMemory, collections: c.collections, userData: c.userData, backlogs: c.backlogs ?? {}, play: c.retro?.play ?? {} });
}
/** Põe os dados da conta no catálogo, sem tocar no que é deste PC. */
export function place(c: Catalog, d: AccountData): Catalog {
  const settings = { ...Object.fromEntries(entries(c.settings).filter(([k]) => LOCAL.has(k))), ...d.settings } as Partial<Settings>;
  if (c.settings?.soundPack?.startsWith('user-')) settings.soundPack = c.settings.soundPack;
  const { controllers, emulatorPads, homeMotion, homeSections, organization, franchiseMemory, collections, userData, backlogs } = d;
  if (d.avatar !== undefined && !validAvatar(d.avatar) || homeMotion !== undefined && typeof homeMotion !== 'boolean' || homeSections !== undefined && !validSections(homeSections)) throw new Error('Dados inválidos.');
  return validateCatalog(tidy({ ...c, settings, avatar: c.avatar === 'custom' ? c.avatar : d.avatar ?? c.avatar,
    controllers: controllers ?? c.controllers, emulatorPads: emulatorPads ?? c.emulatorPads, homeMotion: homeMotion ?? c.homeMotion, homeSections: homeSections ?? c.homeSections, organization: organization ?? c.organization, franchiseMemory: franchiseMemory ?? c.franchiseMemory,
    collections: collections ?? c.collections, userData: userData ?? c.userData, backlogs, retro: { ...(c.retro ?? emptyRetro()), play: d.play } }));
}

/** Uma partida nunca some: vale a soma dos dois lados. */
function sessions(a: PlaySession[], b: PlaySession[]) {
  const all = new Map<string, PlaySession>();
  for (const s of [...a, ...b]) {
    const key = s.start + ':' + (s.steamId64 ?? ''), old = all.get(key);
    if (!old || s.end > old.end) all.set(key, s);
  }
  return [...all.values()].sort((x, y) => y.start - x.start);
}
const hasId = (v: unknown): v is { id: string } => tree(v) && typeof v.id === 'string';

/** Junta três lados: `base` é como estava na última vez. Sem base (primeira vez), soma as listas e a conta decide o resto. */
export function join(base: unknown, mine: unknown, theirs: unknown, name = ''): unknown {
  if (same(mine, theirs)) return mine;
  if (name === 'sessions' && Array.isArray(mine) && Array.isArray(theirs)) return sessions(mine, theirs);
  if (tree(mine) && tree(theirs)) {
    const was = tree(base) ? base : {}, out: Tree = {};
    for (const key of new Set([...entries(mine), ...entries(theirs)].map(([k]) => k))) {
      const v = join(Object.hasOwn(was, key) ? was[key] : undefined, mine[key], theirs[key], key);
      if (v !== undefined) out[key] = v;
    }
    return out;
  }
  if (base !== undefined && same(mine, base)) return theirs;
  if (base !== undefined && same(theirs, base)) return mine;
  if (mine === undefined) return theirs;
  if (theirs === undefined) return mine;
  if (Array.isArray(mine) && Array.isArray(theirs) && name !== 'homeSections' && name !== 'order') {
    const was = Array.isArray(base) ? base : [];
    if ([...mine, ...theirs].every(v => typeof v === 'string')) {
      const a = new Set(mine), b = new Set(theirs), old = new Set(was);
      return [...new Set([...mine, ...theirs])].filter(v => !old.has(v) || a.has(v) && b.has(v));
    }
    if ([...mine, ...theirs].every(hasId)) {
      const map = (list: unknown[]) => new Map(list.filter(hasId).map(v => [v.id, v])), a = map(mine), b = map(theirs), old = map(was);
      return [...new Set([...a.keys(), ...b.keys()])].map(id => join(old.get(id), a.get(id), b.get(id))).filter(v => v !== undefined);
    }
  }
  return base === undefined ? theirs : mine;
}
/** Franquias do robô: o que foi apagado, ou tirado, em um dos PCs não volta pelo outro. */
function keepGone(base: AccountData | undefined, sides: AccountData[], out: AccountData) {
  const find = (d: AccountData | undefined, id: string) => d?.organization?.franchises.find(f => f.id === id), made = (d: AccountData | undefined, id: string) => d?.franchiseMemory?.made[id];
  if (!out.organization) return;
  out.organization = { ...out.organization, franchises: out.organization.franchises.flatMap(f => {
    let gameIds = f.gameIds;
    for (const side of sides) {
      const put = made(side, f.id), here = find(side, f.id), was = find(base, f.id), before = made(base, f.id);
      if (!here && !was && !before) {
        // Primeira vez que os dois lados se veem: o que a pessoa já tinha mudado na franquia do robô fica.
        const theirs = sides.find(s => find(s, f.id)), list = made(theirs, f.id);
        if (list && editedGroup(f, list)) continue;
        if (list && erasedGroup(f, side.franchiseMemory?.gone)) return [];
      }
      if (!put) continue;
      // Se a falta já era conhecida e o outro lado tem, foi a pessoa que pôs de volta.
      if (!here) { if (was || !before) return []; continue; }
      gameIds = gameIds.filter(id => here.gameIds.includes(id) || !put.includes(id) || !!before?.includes(id) && !was?.gameIds.includes(id));
    }
    return [{ ...f, gameIds }];
  }) };
}
/** `join` mais os cuidados que dependem do sentido dos dados. */
export function joinData(base: AccountData | undefined, mine: AccountData, theirs: AccountData): AccountData {
  const d = join(base, mine, theirs) as AccountData;
  keepGone(base, [mine, theirs], d);
  if (d.collections) {
    const ids = new Set([...automatic, ...d.collections.folders].map(f => f.id));
    d.collections = { ...d.collections, pinned: d.collections.pinned.filter(id => ids.has(id)) };
  }
  for (const p of Object.values(d.play)) p.sessions = p.sessions.slice(0, LIMITS.sessions);
  return tidy(d);
}

// ---------- conquistas ----------
const sorted = (list: SavedAchievements[]) => list.sort((a, b) => a.source < b.source ? -1 : a.source > b.source ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
/** Os textos de `a` ficam; o que `b` desbloqueou entra. Só cresce, então dois PCs sempre chegam ao mesmo resultado. */
export function joinEntries(a: ShelfEntry[], b: ShelfEntry[]) {
  if (a.length !== b.length) return a.length > b.length ? a : b;
  const best = (x: ShelfEntry, y: ShelfEntry) => y.unlocked && (!x.unlocked || y.hardcore && !x.hardcore) ? y
    : y.unlocked && x.unlocked && x.date === undefined && y.date !== undefined ? { ...x, date: y.date } : x;
  // As ganhas vêm primeiro na lista, então a ordem muda de um PC para o outro: junta pelo nome (e pela descrição, se o nome se repete).
  // Um lado com repetidas e faltas é o estrago da junção antiga, por posição: vale a lista inteira do outro.
  for (const key of [(e: ShelfEntry) => e.name, (e: ShelfEntry) => e.name + '\n' + e.description]) for (const [whole, other] of [[a, b], [b, a]]) {
    const names = new Set(whole.map(key)), found = new Map<string, ShelfEntry>();
    if (names.size !== whole.length || !other.every(e => names.has(key(e)))) continue;
    for (const y of other) { const old = found.get(key(y)); found.set(key(y), old ? best(old, y) : y); }
    return whole.map(x => { const y = found.get(key(x)); return y ? best(x, y) : x; });
  }
  // Troféu oculto não tem nome, e o outro PC pode estar em outra língua: aí a ordem é sempre a mesma.
  return a.map((x, i) => best(x, b[i]));
}
export function joinAchievements(a: SavedAchievements[], b: SavedAchievements[]) {
  const all = new Map(a.map(g => [g.source + ':' + g.key, g]));
  for (const g of b) { const key = g.source + ':' + g.key, old = all.get(key); all.set(key, old ? { ...old, entries: joinEntries(old.entries, g.entries) } : g); }
  return sorted([...all.values()]);
}
const text = (v: unknown, max: number) => typeof v === 'string' ? v.slice(0, max) : '';
/** Só campos conhecidos passam: o arquivo vem de fora. O ícone é sempre do próprio PC. */
export function readAchievements(raw: unknown): SavedAchievements[] {
  if (!Array.isArray(raw)) return [];
  return sorted(raw.slice(0, 15_000).flatMap((g: SavedAchievements) => {
    if (!tree(g) || !Object.hasOwn(SHELF_KEY, String(g.source)) || typeof g.key !== 'string' || !SHELF_KEY[g.source].test(g.key) || !Array.isArray(g.entries)) return [];
    return [{ source: g.source, key: g.key, title: text(g.title, 200) || 'Jogo', entries: g.entries.slice(0, 5000).filter(tree).map(e => ({ name: text(e.name, 300), description: text(e.description, 1000), unlocked: e.unlocked === true, icon: null,
      ...(Number.isSafeInteger(e.date) && e.date! > 0 && { date: e.date }), ...(Number.isFinite(e.points) && { points: e.points }), ...(e.hardcore === true && { hardcore: true }), ...(e.hidden === true && { hidden: true }),
      ...(['bronze', 'silver', 'gold', 'platinum'].includes(String(e.grade)) && { grade: e.grade }) })) }];
  }));
}

// ---------- sincronizar ----------
interface State { version: 1; on: boolean; at: number; id?: string; base?: AccountData }
interface Remote { versao: number; id: string; quandoUtc: string; aparelho: string; dados: AccountData }
export interface AccountSyncOptions {
  dir: string;
  store: () => CloudStore;
  /** Nome da pasta deste perfil. */
  profile: () => string;
  deviceName: string;
  /** Falha se o catálogo deste PC abriu só para leitura: um catálogo vazio nunca pode parecer "apaguei tudo". */
  catalog: () => Catalog;
  update: (change: (current: Catalog) => Catalog) => Promise<void>;
  achievements: () => Promise<SavedAchievements[]>;
  /** O catálogo recebeu algo da conta. */
  applied: () => void;
  changed: () => void;
}
const LIMIT = 24 * 1024 ** 2;

export class AccountSync {
  private saved?: Promise<State>;
  private queue: Promise<unknown> = Promise.resolve();
  private error = '';
  private working = 0;
  private shelved = 0;
  private seen?: SavedAchievements[];
  private readonly file: string;
  constructor(private readonly o: AccountSyncOptions) { this.file = path.join(o.dir, 'launcher.json'); }

  private state() {
    return this.saved ??= fs.readFile(this.file, 'utf8').then((t): State => {
      const s = JSON.parse(t) as State;
      return { version: 1, on: s.on === true, at: Number(s.at) || 0, id: s.id, base: s.base };
    }).catch((): State => ({ version: 1, on: false, at: 0 }));
  }
  private async write(file: string, data: unknown) {
    await fs.mkdir(this.o.dir, { recursive: true });
    await fs.writeFile(file + '.tmp', JSON.stringify(data), { flush: true });
    await fs.rename(file + '.tmp', file);
  }
  private async keep(change: Partial<State>) { const next = { ...await this.state(), ...change }; await this.write(this.file, next); this.saved = Promise.resolve(next); }
  get folder() { return '/Configs/Launcher/' + this.o.profile(); }
  async view(): Promise<CloudAccountData> { const { on, at } = await this.state(); return { on, at, busy: this.working > 0, error: this.error, folder: 'GameModeHub' + this.folder }; }
  async turn(on: boolean) { await this.keep({ on }); this.error = ''; if (on) await this.run(true); else this.o.changed(); }
  /** As conquistas da conta, do último encontro com ela (valem sem internet). */
  async achievements() {
    if (!(await this.state()).on) return [];
    return this.seen ??= await fs.readFile(path.join(this.o.dir, 'conquistas.json'), 'utf8').then(t => readAchievements(JSON.parse(t)), () => []);
  }

  /** Junta este PC com a conta. Uma vez por vez; um erro fica na tela e nada é alterado. */
  run(full = false, signal?: AbortSignal) {
    const go = this.queue.then(async () => {
      if (!(await this.state()).on) return;
      this.working++; this.o.changed();
      try { await this.data(signal); if (full || Date.now() - this.shelved > 30 * 60_000) await this.shelf(signal); await this.keep({ at: Date.now() }); this.error = ''; }
      catch (err) { this.error = (err as Error).message; }
      finally { this.working--; this.o.changed(); }
    });
    this.queue = go.catch(() => {});
    return go;
  }

  private async data(signal?: AbortSignal) {
    const store = this.o.store(), file = this.folder + '/dados.json';
    for (let attempt = 0; ; attempt++) {
      const state = await this.state(), read = await store.read(file, signal);
      if (read && read.data.length > LIMIT) throw new Error('Os dados do launcher na conta estão grandes demais.');
      let remote: Remote | null = null;
      if (read) {
        try { remote = JSON.parse(read.data.toString()) as Remote; } catch { /* abaixo */ }
        if (!tree(remote) || !tree(remote.dados) || typeof remote.id !== 'string') throw new Error('Os dados do launcher na conta estão danificados. Nada foi alterado.');
        if (!(remote.versao <= 1)) throw new Error('Estes dados são de um launcher mais novo. Atualize este PC.');
      }
      // Outra conta, pasta recriada ou catálogo novo neste PC: a lembrança antiga não vale e nada pode parecer apagado.
      const here = this.o.catalog(), base = remote && remote.id === state.id && here.accountMark === state.id ? state.base : undefined, mine = pick(here, base);
      let merged = mine, full: AccountData = mine;
      if (remote) {
        const { settings: all, ...rest } = remote.dados, known: Tree = {}, unknown: Tree = {};
        const others = Object.fromEntries(entries(rest).filter(([k]) => FIELDS.has(k))) as Omit<AccountData, 'settings'>, later = Object.fromEntries(entries(rest).filter(([k]) => !FIELDS.has(k)));
        // Uma opção que esta versão não conhece continua na conta para o PC que conhece.
        for (const [k, v] of entries(all)) (!LOCAL.has(k) && validSettingsPatch({ [k]: v }) ? known : unknown)[k] = v;
        const theirs: AccountData = { ...others, userData: others.userData ?? mine.userData, backlogs: others.backlogs ?? {}, play: others.play ?? {}, settings: known };
        try { place(here, theirs); merged = joinData(base, mine, theirs); place(here, merged); }
        catch { throw new Error('Os dados do launcher na conta estão danificados. Nada foi alterado.'); }
        full = { ...later, ...merged, settings: { ...merged.settings, ...unknown } };
      }
      const id = remote?.id ?? randomUUID();
      if (!remote || !same(full, remote.dados)) {
        const body: Remote = { versao: 1, id, quandoUtc: new Date().toISOString(), aparelho: this.o.deviceName, dados: full };
        try { await store.write(file, Buffer.from(JSON.stringify(body)), read?.tag ?? '', signal); }
        catch (err) { if (err instanceof CloudRace && attempt < 3) continue; throw err; }
      }
      if (!same(merged, mine)) {
        await this.write(path.join(this.o.dir, 'launcher-antes.json'), { quando: Date.now(), dados: mine });
        // O que mudou neste PC enquanto a rede respondia também entra.
        await this.o.update(current => place(current, joinData(mine, pick(current, base), merged)));
        this.o.applied();
      }
      await this.keep({ id, base: merged });
      if (here.accountMark !== id) await this.o.update(current => ({ ...current, accountMark: id }));
      return;
    }
  }

  private async shelf(signal?: AbortSignal) {
    const store = this.o.store(), file = this.folder + '/conquistas.json', mine = readAchievements(await this.o.achievements());
    for (let attempt = 0; ; attempt++) {
      const read = await store.read(file, signal);
      let theirs: SavedAchievements[] = [];
      if (read) {
        const raw = read.data.length > LIMIT ? null : await Promise.resolve().then(() => JSON.parse(read.data.toString()) as { versao: number; jogos: unknown }).catch(() => null);
        if (!tree(raw) || !(Number(raw.versao) <= 1)) throw new Error('As conquistas guardadas na conta estão ilegíveis. Nada foi alterado.');
        theirs = readAchievements(raw.jogos);
      }
      const all = joinAchievements(theirs, mine);
      if (!same(all, theirs)) {
        try { await store.write(file, Buffer.from(JSON.stringify({ versao: 1, jogos: all })), read?.tag ?? '', signal); }
        catch (err) { if (err instanceof CloudRace && attempt < 3) continue; throw err; }
      }
      if (!same(all, this.seen)) await this.write(path.join(this.o.dir, 'conquistas.json'), all);
      this.seen = all; this.shelved = Date.now();
      return;
    }
  }
}
