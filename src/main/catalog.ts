import { emptyBacklog, gameId, guideURL, validBacklogs, validJournal, validSession,
  type Backlog, type Journal, type PlaySession } from '../shared/backlog';
import type { ArtType, Artwork } from '../shared/artwork';
import { validArt, validSelections, type Selection, type Selections } from './artSelection';
import { defaults, validOrganization, type Organization } from '../shared/organization';
import { emptyCollections, validCollections, type Collections } from '../shared/collections';
import { defaultSections, validSections, type HomeSection } from '../shared/preferences';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Avatar, CatalogSnapshot, Game, SavedLibrary, UserData } from '../shared/types';
import { isUserData } from '../shared/userData';

interface Catalog {
  version: 1;
  organization?: Organization;
  collections?: Collections;
  homeSections?: HomeSection[];
  homeMotion?: boolean;
  fullscreen?: boolean;
  onboardingDone?: boolean;
  avatar?: Avatar;
  encryptedSteamKey?: string;
  encryptedGridKey?: string;
  selections?: Selections;
  backlogs?: Record<string, Backlog>;
  library: SavedLibrary | null;
  userData: UserData;
  migrated: boolean;
}

function validGame(g: Game) {
  return g && g.source === 'steam' && Number.isSafeInteger(g.appId) && g.appId > 0 &&
    g.id === `steam:${g.appId}` && typeof g.name === 'string' && typeof g.installed === 'boolean' &&
    [g.sizeBytes, g.playtimeMin, g.lastPlayed].every(Number.isFinite);
}

function validLibrary(lib: SavedLibrary) {
  return lib && (lib.steamId64 == null || (typeof lib.steamId64 === 'string' && /^\d{17}$/.test(lib.steamId64))) &&
    Array.isArray(lib.games) && lib.games.every(validGame) &&
    (lib.profile === null || (typeof lib.profile?.name === 'string' && typeof lib.profile.hasAvatar === 'boolean'));
}

async function read(file: string): Promise<Catalog | null> {
  try {
    const data = JSON.parse(await fs.readFile(file, 'utf8'));
    if (data?.version !== 1 || (data.homeMotion !== undefined && typeof data.homeMotion !== 'boolean') ||
        (data.backlogs !== undefined && !validBacklogs(data.backlogs)) ||
        (data.selections !== undefined && !validSelections(data.selections)) ||
        (data.encryptedGridKey !== undefined && typeof data.encryptedGridKey !== 'string') || (data.organization !== undefined && !validOrganization(data.organization)) ||
        (data.collections !== undefined && !validCollections(data.collections)) ||
        !isUserData(data.userData) || typeof data.migrated !== 'boolean' ||
        (data.library !== null && !validLibrary(data.library))) throw new Error('Catálogo incompatível');
    return data;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

export class CatalogStore {
  private readonly file: string;
  private data: Catalog = { version: 1, library: null, userData: { favorites: [], progress: {} }, migrated: false };
  private pending = Promise.resolve();
  private readOnly = false;
  private backup = false;

  constructor(dir: string) {
    this.file = path.join(dir, 'catalog.json');
  }

  async load() {
    try {
      const saved = await read(this.file);
      if (saved) {
        this.data = saved;
        this.backup = true;
      }
    } catch {
      // Não substituir arquivos de versão futura, corrompidos ou sem permissão.
      this.readOnly = true;
      this.data = await read(this.file + '.bak').catch(() => null) ?? this.data;
    }
  }

  snapshot(): CatalogSnapshot {
    const { library, userData, migrated, avatar, onboardingDone } = this.data;
    return {
      artwork: Object.fromEntries(Object.keys(this.data.selections ?? {}).map(id => [id, this.artwork(Number(id))])),
      organization: this.data.organization ?? defaults,
      collections: this.data.collections ?? emptyCollections,
      library, userData, migrated, readOnly: this.readOnly,
      homeMotion: this.data.homeMotion,
      homeSections: validSections(this.data.homeSections) ? this.data.homeSections : defaultSections,
      onboardingDone: onboardingDone === true,
      avatar: avatar === 'planet' || avatar === 'bolt' ? avatar : 'steam',
    };
  }

  get fullscreen() {
    return typeof this.data.fullscreen === 'boolean' ? this.data.fullscreen : undefined;
  }

  saveFullscreen(fullscreen: boolean) {
    return this.update((current) => ({ ...current, fullscreen }));
  }

  saveOrganization(data: Organization) {
    if (!validOrganization(data)) throw new Error('Organização inválida');
    const organization = structuredClone(data);
    return this.update(current => ({ ...current, organization }));
  }

  saveCollections(data: Collections) {
    if (!validCollections(data)) throw new Error('Coleções inválidas');
    const folders = data.folders.map(({ id, name, color, opacity, gameIds }) =>
      ({ id, name: name.trim(), color, opacity, gameIds: [...gameIds] }));
    const pinned = [...data.pinned];
    return this.update(current => ({ ...current, collections: { folders, pinned } }));
  }

  async saveHomeMotion(enabled: boolean, migrate = false) {
    if (typeof enabled !== 'boolean' || typeof migrate !== 'boolean') throw new Error('Preferência inválida.');
    await this.update(current => migrate && current.homeMotion !== undefined
      ? current : { ...current, homeMotion: enabled });
    return this.data.homeMotion!;
  }

  saveSections(sections: HomeSection[]) {
    if (!validSections(sections)) throw new Error('Seções inválidas');
    const homeSections = sections.map(({ id, enabled }) => ({ id, enabled }));
    return this.update((current) => ({ ...current, homeSections }));
  }

  completeOnboarding(avatar: Avatar) {
    if (avatar !== 'steam' && avatar !== 'planet' && avatar !== 'bolt') throw new Error('Avatar inválido');
    return this.update((current) => ({ ...current, avatar, onboardingDone: true }));
  }

  get encryptedSteamKey() {
    return this.data.encryptedSteamKey;
  }

  get encryptedGridKey() {
    return this.data.encryptedGridKey;
  }

  saveEncryptedSteamKey(bytes: Buffer, provider: 'steam' | 'grid' = 'steam') {
    const field = provider === 'grid' ? 'encryptedGridKey' : 'encryptedSteamKey';
    return this.update(current => ({ ...current, [field]: bytes.toString('base64') }));
  }

  selection(appId: number, kind: ArtType) {
    return this.data.selections?.[appId]?.[kind];
  }

  artwork(appId: number): Artwork {
    const selected = this.data.selections?.[appId] ?? {};
    return Object.fromEntries(Object.entries(selected).map(([kind, art]) => [kind, art.id]));
  }

  saveArt(appId: number, kind: ArtType, art: Selection | null) {
    if (!validArt(appId, kind, art)) throw new Error('Arte inválida');
    return this.update(current => {
      const selections = { ...current.selections };
      const choices = { ...selections[appId] };
      if (art) choices[kind] = { id: art.id, url: art.url };
      else delete choices[kind];
      if (Object.keys(choices).length) selections[appId] = choices;
      else delete selections[appId];
      return { ...current, selections };
    });
  }

  backlog(appId: number): Backlog {
    return this.data.backlogs?.[gameId(appId)] ?? emptyBacklog();
  }

  playerBacklog(appId: number, player: string | null): Backlog {
    const data = this.backlog(appId);
    return { ...data, sessions: player ? data.sessions.filter(s => s.steamId64 === player) : [] };
  }

  guide(appId: number, index: number) {
    const url = Number.isInteger(index) && index >= 0 && guideURL(this.backlog(appId).guides[index]?.url);
    if (!url) throw new Error('Guia inválido.');
    return url;
  }

  private updateBacklog(appId: number, change: (previous: Backlog) => Backlog) {
    const id = gameId(appId);
    return this.update(current => ({
      ...current, backlogs: { ...current.backlogs, [id]: change(current.backlogs?.[id] ?? emptyBacklog()) },
    }));
  }

  saveJournal(appId: number, data: Journal) {
    if (!validJournal(data)) throw new Error('Dados do jogo inválidos.');
    const { rating, checkpoint, objectives } = data;
    const guides = data.guides.map(({ title, url }) => ({ title: title.trim(), url: guideURL(url)! }));
    return this.updateBacklog(appId, ({ sessions }) => ({ rating, checkpoint, objectives, guides, sessions }));
  }

  recordSession(appId: number, session: PlaySession) {
    if (!validSession(session)) throw new Error('Sessão inválida.');
    return this.updateBacklog(appId, previous => ({ ...previous, sessions: [session, ...previous.sessions] }));
  }

  saveUser(userData: UserData, migrate = false) {
    if (!isUserData(userData)) throw new Error('Dados pessoais inválidos');
    return this.update((current) => {
      if (!migrate) return { ...current, userData };
      if (current.migrated) return current;
      const existing = current.userData;
      return {
        ...current, migrated: true,
        userData: {
          favorites: [...new Set([...existing.favorites, ...userData.favorites])],
          progress: { ...userData.progress, ...existing.progress },
        },
      };
    });
  }

  saveLibrary(library: SavedLibrary) {
    if (!validLibrary(library)) throw new Error('Biblioteca inválida');
    return this.update((current) => ({ ...current, library }));
  }

  flush() {
    return this.pending;
  }

  // Aplicar cada alteração à última versão confirmada, inclusive durante o scan.
  private update(change: (current: Catalog) => Catalog) {
    const write = this.pending.then(async () => {
      if (this.readOnly) throw new Error('Catálogo somente leitura');
      const next = change(this.data);
      if (next === this.data) return;
      const tmp = this.file + '.tmp';
      await fs.writeFile(tmp, JSON.stringify(next), { flush: true });
      if (this.backup) await fs.copyFile(this.file, this.file + '.bak');
      await fs.rename(tmp, this.file);
      this.backup = true;
      this.data = next;
    });
    this.pending = write.catch(() => {});
    return write;
  }
}
