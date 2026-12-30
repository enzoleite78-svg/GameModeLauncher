import { hubTodoList, type HubTodo } from '../shared/hub';
import { validAvatar } from '../shared/avatars';
import { emptyBacklog, gameId, guideURL, validBacklogs, validJournal, validSession,
  type Backlog, type Journal, type PlaySession } from '../shared/backlog';
import type { ArtType, Artwork } from '../shared/artwork';
import { validArt, validSelections, type Selection, type Selections } from './artSelection';
import { defaults, validMemory, validOrganization, type FranchiseMemory, type Organization } from '../shared/organization';
import { join } from './accountData';
import { emptyCollections, validCollections, type Collections } from '../shared/collections';
import { defaultSections, validSections, type HomeSection } from '../shared/preferences';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { Avatar, CatalogSnapshot, Game, SavedLibrary, UserData } from '../shared/types';
import { validModApp, type ModApp } from '../shared/backup';
import { isUserData } from '../shared/userData';
import { emptyRetro, emptySystem, updateArgs, validRetro, validSystem, validSystemConfig, validEmulator, 
  gameKey, type Emulator, type RetroData, type RetroGame, type SystemConfig, type RetroMeta, type RetroArt, type RetroProfile, type RetroVersions, type ArtKind, type ArtRef } from '../shared/retro';
import { defaultControllers, validControllers, type Controllers } from '../shared/controllers';
import { emptyEmulatorPads, validEmulatorPads, type EmulatorPadsConfig } from '../shared/emulatorPads';
import { normalizeSettings, packId, packSounds, validMusic, validSettingsPatch, type MusicTrack, type Settings, type SoundPack } from '../shared/settings';
import { validRestoreArea, type RestoreArea } from '../shared/maintenance';
import { resetArea } from './maintenance';

const AVATAR_FILE = /^avatar-[a-z0-9]{8}\.(png|jpg|webp|gif)$/;

function validPacks(value: unknown): value is SoundPack[] {
  return Array.isArray(value) && value.length <= 20 && value.every(p => p && packId(p.id) && p.id.startsWith('user-') &&
    typeof p.name === 'string' && p.name.length > 0 && p.name.length <= 60 &&
    Array.isArray(p.sounds) && p.sounds.every((s: unknown) => (packSounds as readonly unknown[]).includes(s))) &&
    new Set(value.map(p => p.id)).size === value.length;
}

export interface Catalog {
  version: 1;
  organization?: Organization;
  /** Memória do robô das franquias. */
  franchiseMemory?: FranchiseMemory;
  collections?: Collections;
  homeSections?: HomeSection[];
  homeMotion?: boolean;
  fullscreen?: boolean;
  onboardingDone?: boolean;
  avatar?: Avatar;
  controllers?: Controllers;
  /** v1.9: controle nos emuladores. Só as escolhas; o que é deste PC fica fora do catálogo. */
  emulatorPads?: EmulatorPadsConfig;
  settings?: Partial<Settings>;
  prefsMigrated?: boolean;
  capturesDir?: string;
  modApps?: Partial<Record<ModApp,string>>;
  /** v1.1: pastas sugeridas pelo GameModeHub. Só mudam onde os diálogos abrem. */
  /** Contas que a pessoa pediu no GameModeHub e ainda não viu. Lista vazia = não pediu nenhuma. */
  hubTodo?: HubTodo[];
  hubSuggestions?: { romFolder?: string; importBackup?: string };
  /** v1.2: desvio do giroscópio parado, por controle HID ("dualsense:<série>"). Vínculo deste PC. */
  motionCalibration?: Record<string, [number, number, number]>;
  /** v1.7: com quais dados da conta este catálogo já se juntou. Some junto com ele, e aí a próxima vez só soma. */
  accountMark?: string;
  customAvatar?: string;
  soundPacks?: SoundPack[];
  /** v1.3: música de fundo do modo PC (o arquivo fica só neste PC). */
  music?: MusicTrack;
  /** Modo Retrô (v0.5): consoles, emuladores, jogos e uso. Ver src/shared/retro.ts. */
  retro?: RetroData;
  encryptedSteamKey?: string;
  encryptedGridKey?: string;
  encryptedScreenCredentials?: string;
  encryptedRaCredentials?: string;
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

function validMods(value:unknown) {
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([id,file])=>
    validModApp(id)&&typeof file==='string'&&file.length<=1024&&path.isAbsolute(file)&&/\.exe$/i.test(file));
}

function validSuggestions(value:unknown){
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([key,dir])=>
    (key==='romFolder'||key==='importBackup')&&typeof dir==='string'&&dir.length<=1024&&path.isAbsolute(dir));
}

export function validCalibration(value:unknown){
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length<=32&&
    Object.entries(value).every(([key,bias])=>/^(dualsense|switch-pro):[\w:-]{1,64}$/.test(key)&&Array.isArray(bias)&&bias.length===3&&
      bias.every(n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=40));
}

export function validateCatalog(raw:unknown):Catalog {
    const data=raw as Catalog;
    if (data?.version !== 1 || (data.homeMotion !== undefined && typeof data.homeMotion !== 'boolean') ||
        (data.backlogs !== undefined && !validBacklogs(data.backlogs)) ||
        (data.selections !== undefined && !validSelections(data.selections)) ||
        (data.encryptedRaCredentials !== undefined && (typeof data.encryptedRaCredentials !== 'string' ||
          !/^[A-Za-z0-9+/]{8,2048}={0,2}$/.test(data.encryptedRaCredentials))) ||
        (data.encryptedScreenCredentials !== undefined && typeof data.encryptedScreenCredentials !== 'string') ||
        (data.encryptedGridKey !== undefined && typeof data.encryptedGridKey !== 'string') || (data.organization !== undefined && !validOrganization(data.organization)) ||
        (data.collections !== undefined && !validCollections(data.collections)) ||
        (data.controllers !== undefined && !validControllers(data.controllers)) ||
        (data.settings !== undefined && !validSettingsPatch(data.settings)) ||
        (data.prefsMigrated !== undefined && typeof data.prefsMigrated !== 'boolean') ||
        (data.capturesDir !== undefined && (typeof data.capturesDir !== 'string' || !path.isAbsolute(data.capturesDir))) ||
        (data.customAvatar !== undefined && (typeof data.customAvatar !== 'string' || !AVATAR_FILE.test(data.customAvatar))) ||
        (data.soundPacks !== undefined && !validPacks(data.soundPacks)) ||
        (data.retro !== undefined && !validRetro(data.retro)) ||
        !isUserData(data.userData) || typeof data.migrated !== 'boolean' ||
        (data.library !== null && !validLibrary(data.library))) throw new Error('Catálogo incompatível');
    if(data.accountMark!==undefined&&(typeof data.accountMark!=='string'||data.accountMark.length>64))throw new Error('Catálogo incompatível');
    if(data.emulatorPads!==undefined&&!validEmulatorPads(data.emulatorPads))throw new Error('Catálogo incompatível');
    if(data.franchiseMemory!==undefined&&!validMemory(data.franchiseMemory))throw new Error('Catálogo incompatível');
    if(data.music!==undefined&&!validMusic(data.music))throw new Error('Catálogo incompatível');
    if(data.modApps!==undefined&&!validMods(data.modApps))throw new Error('Catálogo incompatível');
    if(data.hubSuggestions!==undefined&&!validSuggestions(data.hubSuggestions))throw new Error('Catálogo incompatível');
    if(data.motionCalibration!==undefined&&!validCalibration(data.motionCalibration))throw new Error('Catálogo incompatível');
    return data;
}

async function read(file:string):Promise<Catalog|null>{
  try{return validateCatalog(JSON.parse(await fs.readFile(file,'utf8')));}
  catch(err){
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
  private revision=0;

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
    // Só na memória: vai para o arquivo junto da próxima mudança do Retrô.
    if (this.data.retro) this.data = { ...this.data, retro: updateArgs(this.data.retro) };
  }

  // A projeção portátil é montada no processo principal a partir da lista de campos permitidos.
  backupState() { return structuredClone(this.data); }
  backupRevision() { return this.revision; }
  get modApps() { return this.data.modApps??{}; }
  get hubSuggestions() { return this.data.hubSuggestions??{}; }

  get music() { return this.data.music; }
  saveMusic(track:MusicTrack|null) {
    if(track&&!validMusic(track))throw new Error('Música inválida.');
    return this.update(current=>({...current,music:track??undefined}));
  }

  get motionCalibration() { return this.data.motionCalibration??{}; }
  /** Grava (ou apaga, com null) a calibração de um controle. Guarda no máximo 32. */
  saveMotionCalibration(key:string,bias:[number,number,number]|null) {
    return this.update(current=>{
      const next={...current.motionCalibration};
      delete next[key];
      if(bias)next[key]=bias;
      const entries=Object.entries(next).slice(-32);
      const value=Object.fromEntries(entries);
      if(!validCalibration(value))throw new Error('Calibração inválida.');
      return {...current,motionCalibration:entries.length?value:undefined};
    });
  }

  saveHubSuggestions(value:{romFolder?:string;importBackup?:string}) {
    const clean=Object.fromEntries(Object.entries(value).filter(([,dir])=>dir!==undefined));
    if(!Object.keys(clean).length)return Promise.resolve();
    if(!validSuggestions(clean))throw new Error('Sugestão inválida.');
    return this.update(current=>({...current,hubSuggestions:{...current.hubSuggestions,...clean}}));
  }

  saveHubTodo(todo:HubTodo[]|undefined) { return this.update(current=>({...current,hubTodo:todo})); }

  saveModApp(id:ModApp, file?:string) {
    if(!validModApp(id)||file!==undefined&&!validMods({[id]:file}))throw new Error('Aplicativo inválido.');
    return this.update(current=>{
      const modApps={...current.modApps};
      if(file)modApps[id]=file;
      else delete modApps[id];
      return {...current,modApps};
    });
  }

  restorePortable(newData:Catalog, revision:number, manuals:Record<string,string>) {
    return this.update(current=>{
      if(revision!==this.revision)throw new Error('Os dados atuais mudaram. Revise a importação novamente.');
      const local=current.retro??emptyRetro();
      const retro=newData.retro ? {...newData.retro,systems:local.systems,emulators:local.emulators,argsVersion:local.argsVersion,
        // Manuais são vínculos locais, como as pastas: os importados só substituem o mesmo jogo.
        games:local.games,ignored:local.ignored,profiles:local.profiles,consoleSounds:local.consoleSounds,manuals:{...local.manuals,...manuals}} : current.retro;
      return validateCatalog({...newData,retro,music:current.music,capturesDir:current.capturesDir,modApps:current.modApps,hubSuggestions:current.hubSuggestions,hubTodo:current.hubTodo,motionCalibration:current.motionCalibration,
        encryptedSteamKey:current.encryptedSteamKey,encryptedGridKey:current.encryptedGridKey,
        encryptedScreenCredentials:current.encryptedScreenCredentials,encryptedRaCredentials:current.encryptedRaCredentials,
        migrated:true,prefsMigrated:true});
    });
  }

  /** Os dados e a troca usados pela conta (v1.7). A mudança parte sempre da última versão gravada. */
  get accountState() { if (this.readOnly) throw new Error('O catálogo deste PC está só para leitura.'); return structuredClone(this.data); }
  updateAccount(change: (current: Catalog) => Catalog) { return this.update(current => validateCatalog(change(current))); }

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
      hubTodo: hubTodoList(this.data.hubTodo),
      avatar: validAvatar(avatar) && (avatar !== 'custom' || this.data.customAvatar) ? avatar : 'steam',
      controllers: this.controllers,
      settings: this.settings,
      capturesDir: this.data.capturesDir ?? null,
      soundPacks: this.data.soundPacks ?? [],
      customAvatar: this.data.customAvatar ?? null,
    };
  }

  get controllers() { return this.data.controllers ?? defaultControllers; }

  async saveControllers(value:unknown) {
    if (!validControllers(value)) throw new Error('Perfil ou atalho inválido. Os atalhos precisam ser diferentes.');
    await this.update(current=>({...current,controllers:value}));
    return this.controllers;
  }

  get emulatorPads() { return this.data.emulatorPads ?? emptyEmulatorPads; }
  /** Parte sempre da última versão: a conta pode ter gravado no meio. */
  saveEmulatorPads(change: (current: EmulatorPadsConfig) => EmulatorPadsConfig) {
    return this.update(current => {
      const emulatorPads = change(current.emulatorPads ?? emptyEmulatorPads);
      if (!validEmulatorPads(emulatorPads)) throw new Error('Configuração de controle inválida.');
      return { ...current, emulatorPads };
    });
  }

  get settings(): Settings {
    return normalizeSettings(this.data.settings);
  }

  get capturesDir() {
    return this.data.capturesDir;
  }

  get customAvatar() {
    return this.data.customAvatar;
  }

  get soundPacks() {
    return this.data.soundPacks ?? [];
  }

  /** Grava só os campos enviados. Com migrate, aplica uma única vez (preferências antigas do localStorage). */
  async saveSettings(patch: Partial<Settings>, migrate = false) {
    if (!validSettingsPatch(patch) || typeof migrate !== 'boolean') throw new Error('Preferência inválida.');
    const clean = { ...patch };
    await this.update(current => migrate && current.prefsMigrated ? current
      : { ...current, prefsMigrated: current.prefsMigrated || migrate, settings: { ...current.settings, ...clean } });
    return this.settings;
  }

  async saveCapturesDir(dir: string | null) {
    if (dir !== null && (typeof dir !== 'string' || !path.isAbsolute(dir))) throw new Error('Pasta inválida.');
    return this.update(current => {
      const next = { ...current };
      if (dir) next.capturesDir = dir; else delete next.capturesDir;
      return next;
    });
  }

  async saveCustomAvatar(file: string) {
    if (!AVATAR_FILE.test(file)) throw new Error('Avatar inválido.');
    return this.update(current => ({ ...current, customAvatar: file, avatar: 'custom' }));
  }

  async saveAvatar(avatar: Avatar) {
    if (!validAvatar(avatar) || (avatar === 'custom' && !this.data.customAvatar)) throw new Error('Avatar inválido');
    return this.update(current => ({ ...current, avatar }));
  }

  async saveSoundPacks(packs: SoundPack[]) {
    if (!validPacks(packs)) throw new Error('Pacotes inválidos.');
    const soundPacks = packs.map(p => ({ id: p.id, name: p.name, sounds: [...p.sounds] }));
    return this.update(current => {
      const settings = { ...current.settings };
      if (settings.soundPack && !Object.hasOwn({ default: 1, arcade: 1, soft: 1 }, settings.soundPack) &&
          !soundPacks.some(p => p.id === settings.soundPack)) settings.soundPack = 'default';
      return { ...current, soundPacks, settings };
    });
  }

  // ---- Retrô (v0.5) ----
  // Tudo passa por retroUpdate, que valida o resultado inteiro com validRetro antes de gravar.
  // Nenhum método aqui toca em arquivos do usuário: "remover" mexe só nas referências.

  get retro(): RetroData {
    return this.data.retro ?? emptyRetro();
  }

  private retroUpdate(change: (current: RetroData) => RetroData) {
    return this.update(current => {
      const previous = current.retro ?? emptyRetro();
      const next = change(previous);
      if (next === previous) return current;
      if (!validRetro(next)) throw new Error('Configuração retrô inválida.');
      return { ...current, retro: next };
    });
  }

  // As cópias de áudio são locais. O catálogo guarda a extensão validada ou volta ao padrão.
  saveConsoleSound(id: string, ext?: import('../shared/retro').ConsoleSoundExt) {
    if (!validSystem(id)) throw new Error('Console inválido.');
    return this.retroUpdate(r => {
      const consoleSounds = { ...r.consoleSounds };
      if (ext === undefined) delete consoleSounds[id];
      else consoleSounds[id] = ext;
      return { ...r, consoleSounds };
    });
  }

  /** Grava a configuração de um console (pastas, subpastas, emulador padrão e alternativo). */
  async saveRetroSystem(id: string, config: SystemConfig) {
    if (!validSystem(id) || !validSystemConfig(config)) throw new Error('Console inválido.');
    const clean: SystemConfig = { dirs: [...config.dirs], recursive: config.recursive, emulator: config.emulator, alt: config.alt,
      artDir: config.artDir, saves: config.saves, states: config.states, bios: config.bios,
      textures: config.textures, shader: config.shader, ownFolders: config.ownFolders, folderBy: config.folderBy, saveAuto: config.saveAuto, saveKeep: config.saveKeep };
    await this.retroUpdate(r => ({ ...r, systems: { ...r.systems, [id]: clean } }));
  }

  retroSystem(id: string): SystemConfig {
    return this.retro.systems[id] ?? emptySystem();
  }

  /** Adiciona ou substitui (mesmo id) um emulador. */
  async saveEmulator(emu: Emulator) {
    if (!validEmulator(emu)) throw new Error('Emulador inválido.');
    const clean: Emulator = { id: emu.id, preset: emu.preset, name: emu.name, exe: emu.exe, args: [...emu.args],
      workdir: emu.workdir, systems: [...emu.systems] };
    await this.retroUpdate(r => ({ ...r, emulators: r.emulators.some(e => e.id === emu.id)
      ? r.emulators.map(e => e.id === emu.id ? clean : e) : [...r.emulators, clean] }));
  }

  /** Remove só o cadastro; consoles e jogos que apontavam para ele voltam para "sem emulador". */
  async removeEmulator(id: string) {
    await this.retroUpdate(r => ({
      ...r,
      emulators: r.emulators.filter(e => e.id !== id),
      systems: Object.fromEntries(Object.entries(r.systems).map(([k, s]) =>
        [k, { ...s, emulator: s.emulator === id ? null : s.emulator, alt: s.alt === id ? null : s.alt }])),
      games: r.games.map(g => g.emulator === id ? { ...g, emulator: null } : g),
    }));
  }

  /** Usado pelo scanner: substitui a lista inteira de jogos (já mesclada com a anterior em retroScan.ts). */
  async saveRetroGames(games: RetroGame[]) {
    await this.retroUpdate(r => ({ ...r, games }));
  }

  // As alterações entram na mesma fila do scanner. Remover a ROM mantém os mapas por id.
  saveRetroMeta(id: string, value: RetroMeta | ((previous: RetroMeta | undefined) => RetroMeta)) {
    if (!gameKey(id)) throw new Error('Jogo inválido.');
    return this.retroUpdate(r => {
      const previous = r.meta?.[id];
      const meta = typeof value === 'function' ? value(previous) : value;
      return { ...r, meta: { ...r.meta, [id]: meta } };
    });
  }

  saveRetroArt(id: string, art: RetroArt) {
    if (!gameKey(id)) throw new Error('Jogo inválido.');
    return this.retroUpdate(r => ({ ...r, art: { ...r.art, [id]: art } }));
  }

  // Grava o slot e a escolha de deixá-lo vazio na mesma operação.
  patchRetroArt(id: string, kind: ArtKind, ref: ArtRef | undefined, hidden: boolean) {
    if (!gameKey(id)) throw new Error('Jogo inválido.');
    return this.retroUpdate(r => {
      const art = { ...r.art?.[id] };
      if (ref) art[kind] = ref;
      else delete art[kind];
      const kinds = (r.artHidden?.[id] ?? []).filter(k => k !== kind);
      if (hidden) kinds.push(kind);
      return { ...r, art: { ...r.art, [id]: art }, artHidden: { ...r.artHidden, [id]: kinds } };
    });
  }

  // Relê as travas dentro da fila, inclusive se o usuário editou durante o scan.
  mergeLocalRetroMeta(id: string, incoming: RetroMeta) {
    const current = this.retro.meta?.[id];
    const merge = (previous: RetroMeta | undefined) => {
      const locked = previous?.locked ?? [];
      const values = Object.fromEntries(Object.entries(incoming).filter(([key]) => !locked.includes(key)));
      return { ...previous, ...values, locked, source: previous?.source ?? 'local' } as RetroMeta;
    };
    if (JSON.stringify(current) === JSON.stringify(merge(current))) return Promise.resolve();
    return this.saveRetroMeta(id, merge);
  }

  /** Completa só os campos vazios. Campo travado (escrito ou apagado pela pessoa) nunca muda. */
  async mergeFoundRetroMeta(id: string, found: Partial<RetroMeta>) {
    const fresh = (previous: RetroMeta | undefined) => Object.fromEntries(Object.entries(found).filter(([k, v]) =>
      v !== undefined && previous?.[k as keyof RetroMeta] === undefined && !previous?.locked.includes(k)));
    let saved = false;
    await this.retroUpdate(r => {
      const previous = r.meta?.[id], values = fresh(previous);
      if (!r.games.some(g => g.id === id) || !Object.keys(values).length) return r;
      saved = true;
      return { ...r, meta: { ...r.meta, [id]: { source: 'auto', locked: [], ...previous, ...values } as RetroMeta } };
    });
    return saved;
  }

  saveRetroProfile(id: string, profile: RetroProfile | ((previous: RetroProfile | undefined) => RetroProfile)) {
    if (!gameKey(id)) throw new Error('Jogo inválido.');
    return this.retroUpdate(r => {
      const next = typeof profile === 'function' ? profile(r.profiles?.[id]) : profile;
      return { ...r, profiles: { ...r.profiles, [id]: next } };
    });
  }

  // A seleção guarda uma referência ao original, que permanece intocado.
  saveRetroManual(id: string, file: string) {
    if (!gameKey(id)) throw new Error('Jogo inválido.');
    return this.retroUpdate(r => ({ ...r, manuals: { ...r.manuals, [id]: file } }));
  }

  // Resolve as versões na fila, sobre a mesma revisão que será gravada.
  saveRetroVersions(value: RetroVersions | ((data: RetroData) => RetroVersions)) {
    return this.retroUpdate(r => ({ ...r, versions: typeof value === 'function' ? value(r) : value }));
  }

  saveRetroRegions(regionOrder: NonNullable<RetroData['regionOrder']>) {
    return this.retroUpdate(r => ({ ...r, regionOrder }));
  }

  /** Ports/recomps ignorados na revisão (retroPorts.ts). */
  async saveRetroIgnored(ignored: string[]) {
    await this.retroUpdate(r => ({ ...r, ignored }));
  }

  /** Muda campos que o usuário controla num jogo: emulador próprio e ocultar. */
  async patchRetroGame(id: string, patch: { emulator?: string | null; hidden?: boolean }) {
    if (!gameKey(id) || !this.retro.games.some(g => g.id === id)) throw new Error('Jogo inválido.');
    await this.retroUpdate(r => ({ ...r, games: r.games.map(g => g.id !== id ? g : {
      ...g,
      ...(patch.emulator !== undefined ? { emulator: patch.emulator } : {}),
      ...(patch.hidden !== undefined ? { hidden: patch.hidden } : {}),
    }) }));
  }

  async setRetroFavorite(id: string, favorite: boolean) {
    if (!gameKey(id) || typeof favorite !== 'boolean') throw new Error('Jogo inválido.');
    await this.retroUpdate(r => ({ ...r, play: { ...r.play, [id]: { favorite, sessions: r.play[id]?.sessions ?? [] } } }));
  }

  /** Sessão de jogo retrô (mais recente primeiro; guarda as 500 últimas por jogo). */
  async recordRetroSession(id: string, session: PlaySession) {
    if (!gameKey(id) || !validSession(session)) throw new Error('Sessão inválida.');
    await this.retroUpdate(r => {
      const prev = r.play[id] ?? { favorite: false, sessions: [] };
      return { ...r, play: { ...r.play, [id]: { favorite: prev.favorite, sessions: [session, ...prev.sessions].slice(0, 500) } } };
    });
  }

  get fullscreen() {
    return typeof this.data.fullscreen === 'boolean' ? this.data.fullscreen : undefined;
  }

  saveFullscreen(fullscreen: boolean) {
    return this.update((current) => ({ ...current, fullscreen }));
  }

  get organization() { return this.data.organization ?? defaults; }
  get franchiseMemory(): FranchiseMemory { return this.data.franchiseMemory ?? { made: {} }; }
  private edits = 0;
  private edited = new Map<string, number>();
  /** Conta as edições da pessoa. O robô guarda o número e depois pergunta se uma franquia foi mexida desde então, mesmo que tenha voltado a ficar igual. */
  get franchiseEdits() { return this.edits; }
  franchiseEditedSince(id: string, mark: number) { return (this.edited.get(id) ?? 0) > mark; }
  /** `before` é o que a tela mostrava: o que o robô ou a conta gravaram depois disso não se perde. Devolve o que ficou gravado. */
  saveOrganization(data: Organization, before?: Organization) {
    if (!validOrganization(data) || before !== undefined && !validOrganization(before)) throw new Error('Organização inválida');
    const mine = structuredClone(data), was = structuredClone(before), kept = new Set(mine.franchises.map(f => f.id)), deleted = new Set(was?.franchises.map(f => f.id).filter(id => !kept.has(id)));
    let organization = mine;
    return this.update(current => {
      const now = current.organization?.franchises ?? [], shown = was?.franchises ?? now;
      for (const id of new Set([...shown, ...mine.franchises].map(f => f.id))) if (!isDeepStrictEqual(shown.find(f => f.id === id), mine.franchises.find(f => f.id === id))) this.edited.set(id, ++this.edits);
      if (was && current.organization) organization = join(was, mine, current.organization) as Organization;
      // Apagada na tela, apagada fica, mesmo que tenha ganhado um jogo nesse meio-tempo.
      organization = { ...organization, franchises: organization.franchises.filter(f => !deleted.has(f.id)) };
      // Jogo que a pessoa pôs numa franquia do robô: se ela tirar depois, ele não devolve.
      const made = { ...current.franchiseMemory?.made };
      for (const f of organization.franchises) if (Object.hasOwn(made, f.id)) made[f.id] = [...new Set([...made[f.id], ...f.gameIds])];
      // Qualquer franquia apagada fica lembrada como estava: o robô não refaz o grupo, nem com outro nome ou com jogos novos.
      const lost = shown.filter(f => !kept.has(f.id)).map(f => now.find(x => x.id === f.id) ?? f);
      const gone = lost.length ? Object.fromEntries([...Object.entries(current.franchiseMemory?.gone ?? {}), ...lost.map(f => [f.id, { name: f.name, gameIds: f.gameIds }] as const)].slice(-500)) : current.franchiseMemory?.gone;
      return { ...current, organization, ...((current.franchiseMemory || gone) && { franchiseMemory: { ...current.franchiseMemory, made, ...(gone && { gone }) } }) };
    }).then(() => structuredClone(organization));
  }
  /** Troca feita pelo robô, sempre a partir da última versão gravada. Sem mudança, nada é gravado. */
  updateFranchises(change: (organization: Organization, memory: FranchiseMemory) => { organization: Organization; memory: FranchiseMemory }) {
    return this.update(current => {
      const was = current.organization ?? defaults, old = current.franchiseMemory ?? { made: {} }, { organization, memory } = change(was, old);
      if (organization === was && memory === old) return current;
      if (!validOrganization(organization) || !validMemory(memory)) throw new Error('Organização inválida');
      return { ...current, organization: structuredClone(organization), franchiseMemory: structuredClone(memory) };
    });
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
    if (!validAvatar(avatar) || (avatar === 'custom' && !this.data.customAvatar)) throw new Error('Avatar inválido');
    return this.update((current) => ({ ...current, avatar, onboardingDone: true, hubTodo: undefined }));
  }

  // O catálogo guarda a dupla do RetroAchievements já cifrada pelo processo principal.
  get encryptedRaCredentials() { return this.data.encryptedRaCredentials; }

  saveEncryptedRaCredentials(bytes: Buffer | null) {
    return this.update(current => ({ ...current, encryptedRaCredentials: bytes?.toString('base64') }));
  }

  get encryptedScreenCredentials() { return this.data.encryptedScreenCredentials; }

  saveEncryptedScreenCredentials(bytes: Buffer | null) {
    return this.update(current => ({ ...current, encryptedScreenCredentials: bytes?.toString('base64') }));
  }

  // Campos travados são lidos sobre a revisão que será gravada, inclusive durante uma importação.
  mergeScreenMeta(id: string, incoming: RetroMeta, keepTitle: boolean) {
    return this.retroUpdate(r => {
      if (!r.games.some(g => g.id === id)) return r;
      const previous = r.meta?.[id];
      const locked = previous?.locked ?? [];
      const values = Object.fromEntries(Object.entries(incoming).filter(([key]) => !locked.includes(key) && !(keepTitle && key === 'title')));
      const next = { ...previous, ...values, locked, source: 'screenscraper' } as RetroMeta;
      return JSON.stringify(previous) === JSON.stringify(next) ? r : { ...r, meta: { ...r.meta, [id]: next } };
    });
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

  backlog(appId: number | string): Backlog {
    return this.data.backlogs?.[gameId(appId)] ?? emptyBacklog();
  }

  playerBacklog(appId: number | string, player: string | null): Backlog {
    const data = this.backlog(appId);
    return { ...data, sessions: typeof appId === 'string' ? data.sessions.filter(s => !s.steamId64) : player ? data.sessions.filter(s => s.steamId64 === player) : [] };
  }

  // Os dados pessoais locais de Epic/GOG não dependem da conta Steam.
  statisticsSessions(player:string|null) {
    return Object.entries(this.data.backlogs??{}).map(([id,backlog])=>[
      id,backlog.sessions.filter(s=>id.startsWith('steam:')?!!player&&s.steamId64===player:!s.steamId64),
    ] as const);
  }

  /** Últimos jogos da conta pelo histórico de sessões do launcher. */
  recentSessions(player: string | null, limit = 6) {
    if (!player) return [];
    return Object.entries(this.data.backlogs ?? {}).flatMap(([id, b]) => {
      if (!id.startsWith('steam:')) return [];
      const mine = b.sessions.filter(s => s.steamId64 === player);
      if (!mine.length) return [];
      return [{ appId: Number(id.slice(6)), lastEnd: Math.max(...mine.map(s => s.end)),
        totalMs: mine.reduce((sum, s) => sum + s.durationMs, 0), sessions: mine.length }];
    }).sort((a, b) => b.lastEnd - a.lastEnd).slice(0, limit);
  }

  guide(appId: number | string, index: number) {
    const url = Number.isInteger(index) && index >= 0 && guideURL(this.backlog(appId).guides[index]?.url);
    if (!url) throw new Error('Guia inválido.');
    return url;
  }

  private updateBacklog(appId: number | string, change: (previous: Backlog) => Backlog) {
    const id = gameId(appId);
    return this.update(current => ({
      ...current, backlogs: { ...current.backlogs, [id]: change(current.backlogs?.[id] ?? emptyBacklog()) },
    }));
  }

  saveJournal(appId: number | string, data: Journal) {
    if (!validJournal(data)) throw new Error('Dados do jogo inválidos.');
    const { rating, checkpoint, objectives } = data;
    const guides = data.guides.map(({ title, url }) => ({ title: title.trim(), url: guideURL(url)! }));
    return this.updateBacklog(appId, ({ sessions }) => ({ rating, checkpoint, objectives, guides, sessions }));
  }

  recordSession(appId: number | string, session: PlaySession) {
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

  restoreDefaults(area: RestoreArea, backup: (previous: unknown) => Promise<void>) {
    if (!validRestoreArea(area)) throw new Error('Área inválida.');
    // A cópia e a alteração usam a mesma revisão dentro da fila do catálogo.
    return this.update(async current => {
      const { next, previous } = resetArea(current, area);
      validateCatalog(next);
      await backup(previous);
      return next;
    });
  }

  // Aplicar cada alteração à última versão confirmada, inclusive durante o scan.
  private update(change: (current: Catalog) => Catalog | Promise<Catalog>) {
    const write = this.pending.then(async () => {
      if (this.readOnly) throw new Error('Catálogo somente leitura');
      const next = await change(this.data);
      if (next === this.data) return;
      const tmp = this.file + '.tmp';
      await fs.writeFile(tmp, JSON.stringify(next), { flush: true });
      if (this.backup) await fs.copyFile(this.file, this.file + '.bak');
      await fs.rename(tmp, this.file);
      this.backup = true;
      this.data = next;
      this.revision++;
    });
    this.pending = write.catch(() => {});
    return write;
  }
}
