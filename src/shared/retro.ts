// Modo RETRÔ (v0.5): consoles, emuladores, jogos e validação.
//
// Este arquivo é compartilhado entre o processo principal e a interface, então não usa Node.
// O que entra no catálogo passa por `validRetro` na leitura e antes de cada gravação (catalog.ts).
//
// Segurança (ver PLAN.md, "Regras"):
// - A interface só manda ids (sistema, jogo, emulador); caminhos ficam no catálogo e são resolvidos no main.
// - Argumentos de emulador são sempre um array (sem shell). `{rom}` marca onde entra o caminho do jogo
//   e `{core}` (só RetroArch) o arquivo do core do sistema.
import { validRegionOrder, type Region } from './retroVersions';
import { validSession, type PlaySession } from './backlog';

export type Media = 'cart' | 'disc' | 'card';

export interface RetroSystem {
  id: string;
  name: string;
  maker: string;
  /** Matiz (0–360) da identidade do console nas telas e nas capas geradas. */
  hue: number;
  /** Extensões aceitas pelo scanner, minúsculas e com ponto. */
  exts: string[];
  /** Tipo de mídia que o Museu desenha (cartucho, disco ou cartão). */
  media: Media;
  /** Id do modelo em retro3d/consoleModels.js; null = o Museu usa o console genérico. */
  model: string | null;
}

const DISC = ['.cue', '.m3u', '.chd', '.iso', '.pbp', '.gdi', '.cso'];

/** Ordem = ordem das prateleiras do Museu. `ports` é sempre a última. */
export const SYSTEMS: RetroSystem[] = [
  { id: 'nes', name: 'NES', maker: 'Nintendo', hue: 350, exts: ['.nes', '.fds', '.unf', '.zip', '.7z'], media: 'cart', model: 'nes' },
  { id: 'snes', name: 'Super Nintendo', maker: 'Nintendo', hue: 265, exts: ['.sfc', '.smc', '.zip', '.7z'], media: 'cart', model: 'snes' },
  { id: 'n64', name: 'Nintendo 64', maker: 'Nintendo', hue: 145, exts: ['.z64', '.n64', '.v64', '.zip', '.7z'], media: 'cart', model: 'n64' },
  { id: 'gc', name: 'GameCube', maker: 'Nintendo', hue: 262, exts: ['.iso', '.gcm', '.rvz', '.ciso', '.gcz'], media: 'disc', model: 'gc' },
  { id: 'wii', name: 'Wii', maker: 'Nintendo', hue: 200, exts: ['.iso', '.rvz', '.wbfs', '.wia', '.gcz'], media: 'disc', model: 'wii' },
  { id: 'wiiu', name: 'Wii U', maker: 'Nintendo', hue: 195, exts: ['.wua', '.wud', '.wux', '.rpx'], media: 'disc', model: 'wiiu' },
  { id: 'switch', name: 'Switch', maker: 'Nintendo', hue: 355, exts: ['.nsp', '.xci'], media: 'card', model: 'switch' },
  { id: 'gb', name: 'Game Boy', maker: 'Nintendo', hue: 95, exts: ['.gb', '.zip', '.7z'], media: 'cart', model: 'gb' },
  { id: 'gbc', name: 'Game Boy Color', maker: 'Nintendo', hue: 300, exts: ['.gbc', '.zip', '.7z'], media: 'cart', model: 'gbc' },
  { id: 'gba', name: 'Game Boy Advance', maker: 'Nintendo', hue: 245, exts: ['.gba', '.zip', '.7z'], media: 'cart', model: 'gba' },
  { id: 'nds', name: 'Nintendo DS', maker: 'Nintendo', hue: 210, exts: ['.nds', '.zip', '.7z'], media: 'card', model: 'nds' },
  { id: 'n3ds', name: 'Nintendo 3DS', maker: 'Nintendo', hue: 5, exts: ['.3ds', '.cci', '.cxi', '.3dsx', '.app'], media: 'card', model: 'n3ds' },
  { id: 'ps1', name: 'PlayStation', maker: 'Sony', hue: 220, exts: [...DISC, '.bin', '.img', '.ecm'], media: 'disc', model: 'ps1' },
  { id: 'ps2', name: 'PlayStation 2', maker: 'Sony', hue: 230, exts: ['.iso', '.chd', '.cso', '.zso', '.gz', '.cue', '.m3u', '.bin'], media: 'disc', model: 'ps2' },
  { id: 'ps3', name: 'PlayStation 3', maker: 'Sony', hue: 0, exts: ['.iso', '.pkg', '.bin'], media: 'disc', model: 'ps3' },
  { id: 'psp', name: 'PSP', maker: 'Sony', hue: 250, exts: ['.iso', '.cso', '.pbp', '.chd'], media: 'disc', model: 'psp' },
  { id: 'vita', name: 'PS Vita', maker: 'Sony', hue: 240, exts: ['.vpk', '.zip'], media: 'card', model: 'vita' },
  { id: 'xbox', name: 'Xbox', maker: 'Microsoft', hue: 120, exts: ['.iso', '.xiso'], media: 'disc', model: 'xbox' },
  { id: 'x360', name: 'Xbox 360', maker: 'Microsoft', hue: 100, exts: ['.iso', '.xex', '.zar'], media: 'disc', model: 'x360' },
  { id: 'sms', name: 'Master System', maker: 'Sega', hue: 10, exts: ['.sms', '.zip', '.7z'], media: 'cart', model: null },
  { id: 'md', name: 'Mega Drive', maker: 'Sega', hue: 0, exts: ['.md', '.gen', '.smd', '.bin', '.zip', '.7z'], media: 'cart', model: null },
  { id: 'saturn', name: 'Saturn', maker: 'Sega', hue: 25, exts: [...DISC, '.bin'], media: 'disc', model: null },
  { id: 'dc', name: 'Dreamcast', maker: 'Sega', hue: 30, exts: ['.gdi', '.cdi', '.chd', '.cue', '.m3u'], media: 'disc', model: null },
  { id: 'pce', name: 'PC Engine', maker: 'NEC', hue: 45, exts: ['.pce', '.cue', '.chd', '.zip'], media: 'card', model: null },
  { id: 'arcade', name: 'Arcade', maker: 'Vários', hue: 55, exts: ['.zip', '.7z'], media: 'card', model: null },
  // Ports e Recomps (etapa 7): executáveis nativos, organizados pelo console de origem.
  { id: 'ports', name: 'Ports e Recomps', maker: 'PC nativo', hue: 160, exts: ['.exe'], media: 'disc', model: null },
];

export const systemById = (id: unknown) => SYSTEMS.find(s => s.id === id);
export const validSystem = (id: unknown): id is string => !!systemById(id);

/** Cores do RetroArch por sistema (arquivo em <pasta do RetroArch>/cores/<core>_libretro.dll). */
export const RETROARCH_CORES: Record<string, string> = {
  nes: 'mesen', snes: 'snes9x', n64: 'mupen64plus_next', gb: 'gambatte', gbc: 'gambatte', gba: 'mgba',
  nds: 'melonds', ps1: 'swanstation', psp: 'ppsspp', sms: 'genesis_plus_gx', md: 'genesis_plus_gx',
  saturn: 'mednafen_saturn', dc: 'flycast', pce: 'mednafen_pce', arcade: 'fbneo', gc: 'dolphin', wii: 'dolphin',
};

export interface EmulatorPreset {
  id: string;
  name: string;
  /** Nomes de executável esperados (minúsculos). Servem para "Detectar" e para avisar se o exe escolhido não bate. */
  exes: string[];
  systems: string[];
  args: string[];
}

// Argumentos conferidos na documentação de cada emulador (linha de comando em modo "abrir e jogar").
// Todos pedem tela cheia. Cada emulador cadastrado guarda a própria cópia: mudar uma lista daqui só vale para os novos,
// e quem já cadastrou depende de updateArgs().
export const EMULATOR_PRESETS: EmulatorPreset[] = [
  { id: 'retroarch', name: 'RetroArch', exes: ['retroarch.exe'], systems: Object.keys(RETROARCH_CORES), args: ['-f', '-L', '{core}', '{rom}'] },
  { id: 'dolphin', name: 'Dolphin', exes: ['dolphin.exe'], systems: ['gc', 'wii'], args: ['-b', '-C', 'Dolphin.Display.Fullscreen=True', '-e', '{rom}'] },
  { id: 'cemu', name: 'Cemu', exes: ['cemu.exe'], systems: ['wiiu'], args: ['-f', '-g', '{rom}'] },
  { id: 'ryujinx', name: 'Ryujinx', exes: ['ryujinx.exe'], systems: ['switch'], args: ['--fullscreen', '{rom}'] },
  { id: 'azahar', name: 'Azahar', exes: ['azahar.exe', 'lime3ds.exe', 'citra-qt.exe'], systems: ['n3ds'], args: ['-f', '{rom}'] },
  { id: 'melonds', name: 'melonDS', exes: ['melonds.exe'], systems: ['nds'], args: ['-f', '{rom}'] },
  { id: 'mgba', name: 'mGBA', exes: ['mgba.exe'], systems: ['gb', 'gbc', 'gba'], args: ['-f', '{rom}'] },
  { id: 'mesen', name: 'Mesen', exes: ['mesen.exe'], systems: ['nes', 'snes', 'gb', 'gbc', 'sms', 'pce'], args: ['--fullscreen', '{rom}'] },
  { id: 'snes9x', name: 'Snes9x', exes: ['snes9x.exe', 'snes9x-x64.exe'], systems: ['snes'], args: ['-fullscreen', '{rom}'] },
  { id: 'duckstation', name: 'DuckStation', exes: ['duckstation-qt-x64-releaseltcg.exe', 'duckstation.exe'], systems: ['ps1'], args: ['-batch', '-fullscreen', '--', '{rom}'] },
  { id: 'pcsx2', name: 'PCSX2', exes: ['pcsx2-qt.exe', 'pcsx2.exe'], systems: ['ps2'], args: ['-batch', '-fullscreen', '--', '{rom}'] },
  { id: 'rpcs3', name: 'RPCS3', exes: ['rpcs3.exe'], systems: ['ps3'], args: ['--no-gui', '--fullscreen', '{rom}'] },
  { id: 'ppsspp', name: 'PPSSPP', exes: ['ppssppwindows64.exe', 'ppssppwindows.exe'], systems: ['psp'], args: ['--fullscreen', '{rom}'] },
  { id: 'vita3k', name: 'Vita3K', exes: ['vita3k.exe'], systems: ['vita'], args: ['-F', '-r', '{rom}'] },
  { id: 'xemu', name: 'xemu', exes: ['xemu.exe'], systems: ['xbox'], args: ['-full-screen', '-dvd_path', '{rom}'] },
  { id: 'xenia', name: 'Xenia', exes: ['xenia_canary.exe', 'xenia.exe'], systems: ['x360'], args: ['--fullscreen', '{rom}'] },
  { id: 'flycast', name: 'Flycast', exes: ['flycast.exe'], systems: ['dc'], args: ['-config', 'window:fullscreen=yes', '{rom}'] },
];

/** Listas de fábrica até a 1.8.8: abriam em janela. */
const OLD_ARGS: Record<string, string[]> = { dolphin: ['-b', '-e', '{rom}'], rpcs3: ['--no-gui', '{rom}'], flycast: ['{rom}'] };
const ARGS_VERSION = 1;

export const presetById = (id: unknown) => EMULATOR_PRESETS.find(p => p.id === id);

export interface Emulator {
  /** `emu-` + 8 caracteres [a-z0-9], gerado no main. */
  id: string;
  /** Preset de origem (null = personalizado). Só muda os textos de ajuda e permite `{core}` (RetroArch). */
  preset: string | null;
  name: string;
  /** Caminho absoluto do .exe, escolhido pelo diálogo nativo. */
  exe: string;
  args: string[];
  /** Diretório de trabalho; null = pasta do exe. */
  workdir: string | null;
  systems: string[];
}

/** Último save state que o emulador consegue abrir direto. */
export interface RetroResume { at: number; thumb?: string }

export interface SystemConfig {
  /** Pastas de jogos (absolutas). Remover daqui nunca apaga arquivos. */
  dirs: string[];
  /** Ler subpastas. */
  recursive: boolean;
  /** Emulador padrão e alternativo (ids de `emulators`). */
  emulator: string | null;
  alt: string | null;
  artDir?: string | null;
  saves?: string | null;
  states?: string | null;
  bios?: string | null;
  textures?: string | null;
  /** A pessoa mandou esquecer uma pasta de saves: a busca automática não a põe de volta. */
  ownFolders?: boolean;
  /** Quem pôs cada pasta: `auto` acompanha o emulador; `person` nunca muda sozinha. Ausente nas antigas. */
  folderBy?: { saves?: 'auto' | 'person'; states?: 'auto' | 'person' };
  saveAuto?: boolean;
  saveKeep?: number;
  shader?: string | null;
}

export const RETRO_FOLDERS = { saves: 'Saves', states: 'Save states', bios: 'BIOS', textures: 'Texturas', artDir: 'Artes locais' } as const;
export type RetroFolder = keyof typeof RETRO_FOLDERS;
/** Pasta que o emulador do console usa hoje, para a pessoa confirmar. */
export interface FolderHints { emulator: string; saves: string | null; states: string | null }

// O aviso mostra somente os ids daquela leitura, mesmo depois de outro scan.
export function recentRetroGames(games: RetroGame[], ids: readonly string[]) {
  const selected = new Set(ids);
  return games.filter(g => selected.has(g.id) && !g.hidden);
}

export type GameKind = 'rom' | 'port' | 'recomp';

export interface RetroGame {
  /** `r` + 12 hex: hash de sistema + caminho relativo à pasta (estável entre scans; ver retroScan.ts). */
  id: string;
  /** Sistema da prateleira. Ports e recomps ficam em `ports` e guardam a origem em `origin`. */
  system: string;
  origin?: string;
  title: string;
  /** Tags do nome do arquivo: "USA", "Rev 1", "!"… (uso na v0.6). */
  tags: string[];
  /** Arquivo que o emulador abre (absoluto). Em ports/recomps é o .exe. */
  path: string;
  /** Todos os arquivos do jogo (discos, .bin de um .cue…), absolutos. Inclui `path`. */
  files: string[];
  size: number;
  mtime: number;
  /** Quando entrou na biblioteca (ms). */
  added: number;
  /** Arquivo não encontrado no último scan (disco desconectado, movido…). O registro é preservado. */
  missing: boolean;
  kind: GameKind;
  /** Emulador escolhido só para este jogo (substitui o padrão do sistema). */
  emulator: string | null;
  /** Ocultado da estante pelo usuário (o arquivo continua lá; o scanner não o traz de volta). */
  hidden: boolean;
  /** Capa local ao lado da ROM ou em covers/ (absoluta), se existir. */
  cover: string | null;
  /** Só ports/recomps: argumentos do executável. */
  args?: string[];
  /** Só ports/recomps: aparece junto com os jogos do console de origem, e não em Ports e Recomps. */
  atOrigin?: boolean;
}

/** Prateleira onde o jogo aparece. `system` continua dizendo como ele abre. */
export const shelfOf = (g: RetroGame) => g.atOrigin && g.origin ? g.origin : g.system;

/** Uso por jogo retrô (separado de userData/backlogs, que só aceitam ids da Steam). */
export interface RetroPlay {
  favorite: boolean;
  sessions: PlaySession[];
}

// Dados separados da lista que o scanner reescreve.
export const META_FIELDS = { title: 'Título', year: 'Ano', dev: 'Estúdio', pub: 'Publicadora',
  genre: 'Gênero', players: 'Jogadores', desc: 'Descrição', rating: 'Avaliação (0 a 5)' } as const;
export type MetaField = keyof typeof META_FIELDS;
/** `auto`: imagem trazida pelo motor de artes (boxArt.ts). */
export type RetroSource = 'local' | 'screenscraper' | 'manual' | 'auto';

export interface RetroMeta {
  title?: string;
  year?: number;
  dev?: string;
  pub?: string;
  genre?: string;
  players?: string;
  desc?: string;
  rating?: number;
  source: RetroSource;
  ssId?: number;
  locked: string[];
}

export const ART_KINDS = ['front', 'back', 'spine', 'full', 'media', 'mediaBack', 'logo', 'hero', 'shot'] as const;
export type ArtKind = typeof ART_KINDS[number];
export interface ArtRef { file: string; source: RetroSource; locked: boolean; w: number; h: number }
export type RetroArt = Partial<Record<ArtKind, ArtRef>>;
// A versão do arquivo invalida a textura do Museu e o cache do navegador.
export function retroArtUrl(data: RetroData, id: string, kind: ArtKind) {
  const file = data.art?.[id]?.[kind]?.file;
  return file ? 'gameimg://retroart/' + id + '/' + kind + '?v=' + file : undefined;
}

export interface RetroProfile { args?: string[]; shader?: string | null }
export interface RetroVersions { manual: Record<string, string>; primary: Record<string, string> }

/** Título mostrado: o editado à mão (meta.title) vence o nome tirado do arquivo pelo scanner. */
export function displayTitle(d: Pick<RetroData, 'meta'>, g: RetroGame) {
  return d.meta?.[g.id]?.title ?? g.title;
}

export type ConsoleSoundExt = 'mp3' | 'wav' | 'ogg';
export const validConsoleSoundExt = (ext: unknown): ext is ConsoleSoundExt =>
  ext === 'mp3' || ext === 'wav' || ext === 'ogg';

export interface RetroData {
  // A referência guarda só o formato. O processo principal deriva o caminho do console.
  consoleSounds?: Partial<Record<string, ConsoleSoundExt>>;
  meta?: Record<string, RetroMeta>;
  art?: Record<string, RetroArt>;
  // Slots que o usuário deixou vazios de propósito.
  artHidden?: Record<string, ArtKind[]>;
  /** Referências escolhidas no diálogo, preservadas se o jogo sair da lista. */
  manuals?: Record<string, string>;
  profiles?: Record<string, RetroProfile>;
  versions?: RetroVersions;
  regionOrder?: Region[];
  systems: Record<string, SystemConfig>;
  emulators: Emulator[];
  /** Até onde os argumentos de fábrica já foram atualizados. Ausente nos catálogos antigos. */
  argsVersion?: number;
  games: RetroGame[];
  play: Record<string, RetroPlay>;
  /** Ports/recomps: .exe que o usuário mandou ignorar na revisão (não voltam a aparecer como "a revisar"). */
  ignored?: string[];
}

export const emptyRetro = (): RetroData => ({ systems: {}, emulators: [], argsVersion: ARGS_VERSION, games: [], play: {} });

/** Troca uma única vez os argumentos antigos de fábrica pelos atuais. Os que a pessoa mudou ficam. */
export function updateArgs(d: RetroData): RetroData {
  if (d.argsVersion !== undefined) return d;
  return { ...d, argsVersion: ARGS_VERSION, emulators: d.emulators.map(e => {
    const old = e.preset ? OLD_ARGS[e.preset] : undefined;
    return old && old.join('\0') === e.args.join('\0') ? { ...e, args: [...presetById(e.preset)!.args] } : e;
  }) };
}
export const emptySystem = (): SystemConfig => ({ dirs: [], recursive: true, emulator: null, alt: null });

// ---- validação ----

export const LIMITS = { ignored: 5000, dirs: 20, emulators: 40, games: 50000, args: 30, arg: 260, path: 1024, name: 80, files: 64, sessions: 500 };

const CONTROL = /[\x00-\x1f\x7f]/;
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max && !CONTROL.test(v);

/** Caminho absoluto do Windows (C:\… ou \\servidor\…), sem caracteres de controle nem segmentos "..". */
export function absPath(v: unknown): v is string {
  return str(v, LIMITS.path) && (/^[a-zA-Z]:[\\/]/.test(v) || /^\\\\[^\\/]+[\\/][^\\/]+/.test(v)) &&
    !/[<>"|?*]/.test(v.slice(2)) && !v.split(/[\\/]/).includes('..');
}

export const emulatorId = (v: unknown): v is string => typeof v === 'string' && /^emu-[a-z0-9]{8}$/.test(v);
export const gameKey = (v: unknown): v is string => typeof v === 'string' && /^r[0-9a-f]{12}$/.test(v);

/** Argumentos válidos: até 30, cada um ≤ 260, sem controle; `{rom}` aparece exatamente uma vez no total. */
export function validArgs(args: unknown, preset: string | null, requireRom = true): args is string[] {
  if (!Array.isArray(args) || args.length > LIMITS.args) return false;
  if (!args.every(a => typeof a === 'string' && a.length <= LIMITS.arg && !CONTROL.test(a))) return false;
  const roms = args.reduce((n: number, a: string) => n + a.split('{rom}').length - 1, 0);
  if (requireRom ? roms !== 1 : roms !== 0) return false;
  return preset === 'retroarch' || !args.some(a => a.includes('{core}'));
}

export function validEmulator(e: Emulator): boolean {
  return !!e && emulatorId(e.id) && (e.preset === null || !!presetById(e.preset)) && str(e.name, LIMITS.name) &&
    absPath(e.exe) && /\.exe$/i.test(e.exe) && validArgs(e.args, e.preset) &&
    (e.workdir === null || absPath(e.workdir)) &&
    Array.isArray(e.systems) && e.systems.length > 0 && e.systems.every(validSystem) && new Set(e.systems).size === e.systems.length;
}

export function validSystemConfig(c: SystemConfig): boolean {
  return !!c && Array.isArray(c.dirs) && c.dirs.length <= LIMITS.dirs && c.dirs.every(absPath) &&
    new Set(c.dirs.map(d => d.toLowerCase())).size === c.dirs.length && typeof c.recursive === 'boolean' &&
    (c.emulator === null || emulatorId(c.emulator)) && (c.alt === null || emulatorId(c.alt)) &&
    [c.artDir, c.saves, c.states, c.bios, c.textures].every(v => v == null || absPath(v)) && validShader(c.shader) &&
    (c.ownFolders === undefined || typeof c.ownFolders === 'boolean') &&
    (c.folderBy === undefined || !!c.folderBy && typeof c.folderBy === 'object' && Object.entries(c.folderBy).every(([k, v]) => (k === 'saves' || k === 'states') && (v === undefined || v === 'auto' || v === 'person'))) &&
    (c.saveAuto === undefined || typeof c.saveAuto === 'boolean') &&
    (c.saveKeep === undefined || typeof c.saveKeep === 'number' && Number.isInteger(c.saveKeep) && c.saveKeep >= 1 && c.saveKeep <= 50);
}

export function validRetroGame(g: RetroGame): boolean {
  const port = g?.kind === 'port' || g?.kind === 'recomp';
  return !!g && gameKey(g.id) && validSystem(g.system) && (port ? g.system === 'ports' && validSystem(g.origin) : g.kind === 'rom' && g.origin === undefined) &&
    str(g.title, 200) && Array.isArray(g.tags) && g.tags.length <= 12 && g.tags.every(t => str(t, 40)) &&
    absPath(g.path) && Array.isArray(g.files) && g.files.length >= 1 && g.files.length <= LIMITS.files && g.files.every(absPath) &&
    g.files.includes(g.path) &&
    [g.size, g.mtime, g.added].every(n => Number.isSafeInteger(n) && n >= 0) &&
    typeof g.missing === 'boolean' && typeof g.hidden === 'boolean' &&
    (g.emulator === null || emulatorId(g.emulator)) && (g.cover === null || absPath(g.cover)) &&
    (port ? /\.exe$/i.test(g.path) && validArgs(g.args ?? [], null, false) && (g.atOrigin === undefined || typeof g.atOrigin === 'boolean') : g.args === undefined && g.atOrigin === undefined);
}

// Preset local validado no catálogo e novamente dentro da pasta do emulador ao lançar.
export function validShader(value: unknown) {
  return value == null || (absPath(value) && /\.(slangp|glslp)$/i.test(value));
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

const validSource = (v: unknown) => v === 'local' || v === 'screenscraper' || v === 'manual' || v === 'auto';

export function validMetaValue(key: MetaField, value: unknown): boolean {
  if (key === 'year') return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 9999;
  if (key === 'rating') return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 5;
  if (key === 'desc') return typeof value === 'string' && value.length <= 4000 && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value);
  return str(value, 200) && value.trim().length > 0;
}

function validMeta(value: unknown): boolean {
  return record(value) && validSource(value.source) &&
    (value.ssId === undefined || (Number.isSafeInteger(value.ssId) && Number(value.ssId) > 0)) &&
    Array.isArray(value.locked) && new Set(value.locked).size === value.locked.length &&
    value.locked.every(key => typeof key === 'string' && Object.hasOwn(META_FIELDS, key)) &&
    Object.entries(value).every(([key, v]) => ['source', 'ssId', 'locked'].includes(key) ||
      (Object.hasOwn(META_FIELDS, key) && validMetaValue(key as MetaField, v)));
}

function validArt(value: unknown): boolean {
  return record(value) && Object.entries(value).every(([kind, ref]) =>
    ART_KINDS.includes(kind as ArtKind) && record(ref) &&
    // Só um nome raster dentro da pasta do jogo, sem caminhos ou nomes de dispositivo.
    typeof ref.file === 'string' && /^[a-z0-9_-]{1,120}\.(png|jpe?g|webp)$/i.test(ref.file) &&
    !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])\./i.test(ref.file) &&
    validSource(ref.source) && typeof ref.locked === 'boolean' &&
    [ref.w, ref.h].every(n => Number.isSafeInteger(n) && Number(n) > 0));
}

function validProfile(value: unknown): boolean {
  return record(value) && Object.keys(value).every(k => k === 'args' || k === 'shader') &&
    (value.args === undefined || validArgs(value.args, 'retroarch')) && validShader(value.shader);
}

function validVersions(value: unknown): boolean {
  return record(value) && record(value.manual) && record(value.primary) &&
    Object.entries(value.manual).every(([id, key]) => gameKey(id) && (key === '' || str(key, 512))) &&
    Object.entries(value.primary).every(([key, id]) => str(key, 512) && gameKey(id));
}

function optionalGameMap(value: unknown, validate: (entry: unknown) => boolean) {
  return value === undefined || (record(value) && Object.entries(value).every(([id, entry]) => gameKey(id) && validate(entry)));
}

export function validRetro(d: RetroData): boolean {
  if (!d || typeof d !== 'object' || !d.systems || typeof d.systems !== 'object' || Array.isArray(d.systems)) return false;
  if (!Object.entries(d.systems).every(([id, c]) => validSystem(id) && validSystemConfig(c))) return false;
  if (d.consoleSounds !== undefined && (!record(d.consoleSounds) ||
      !Object.entries(d.consoleSounds).every(([id, ext]) => validSystem(id) && validConsoleSoundExt(ext)))) return false;
  if (!Array.isArray(d.emulators) || d.emulators.length > LIMITS.emulators || !d.emulators.every(validEmulator) ||
      new Set(d.emulators.map(e => e.id)).size !== d.emulators.length) return false;
  if (d.argsVersion !== undefined && !Number.isSafeInteger(d.argsVersion)) return false;
  const emus = new Set(d.emulators.map(e => e.id));
  // Referências a emuladores precisam existir (removeEmulator limpa todas).
  if (!Object.values(d.systems).every(c => (!c.emulator || emus.has(c.emulator)) && (!c.alt || emus.has(c.alt)))) return false;
  if (!Array.isArray(d.games) || d.games.length > LIMITS.games || !d.games.every(validRetroGame) ||
      new Set(d.games.map(g => g.id)).size !== d.games.length || !d.games.every(g => !g.emulator || emus.has(g.emulator))) return false;
  if (d.ignored !== undefined && (!Array.isArray(d.ignored) || d.ignored.length > LIMITS.ignored || !d.ignored.every(absPath))) return false;
  if (!optionalGameMap(d.meta, validMeta) || !optionalGameMap(d.art, validArt) ||
      !optionalGameMap(d.artHidden, v => Array.isArray(v) && v.every(k => ART_KINDS.includes(k)) && new Set(v).size === v.length) ||
      !optionalGameMap(d.manuals, absPath) || !optionalGameMap(d.profiles, validProfile) || (d.versions !== undefined && !validVersions(d.versions)) || (d.regionOrder !== undefined && !validRegionOrder(d.regionOrder))) return false;
  return !!d.play && typeof d.play === 'object' && !Array.isArray(d.play) &&
    Object.entries(d.play).every(([id, p]) => gameKey(id) && !!p && typeof p.favorite === 'boolean' &&
      Array.isArray(p.sessions) && p.sessions.length <= LIMITS.sessions && p.sessions.every(validSession));
}

// ---- argumentos ----

/**
 * Divide um texto digitado em argumentos, como a linha de comando do Windows faria com aspas duplas:
 * `-b -e "{rom}"` → ['-b', '-e', '{rom}']. Não interpreta variáveis, pipes nem nada de shell.
 */
export function splitArgs(text: string): string[] {
  const out: string[] = [];
  let cur = '', quoted = false, has = false;
  for (const ch of text) {
    if (ch === '"') { quoted = !quoted; has = true; continue; }
    if (!quoted && /\s/.test(ch)) { if (has || cur) out.push(cur); cur = ''; has = false; continue; }
    cur += ch;
  }
  if (has || cur) out.push(cur);
  return out;
}

/** Só para exibir (prévia do comando). Nunca usar para executar. */
export function joinArgs(args: string[]): string {
  return args.map(a => a === '' || /[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a).join(' ');
}

/**
 * Monta os argumentos finais. `rom` é o caminho do jogo; `core` o caminho do core do RetroArch (ou null).
 * Cada argumento continua separado: o spawn sem shell entrega o caminho inteiro, com espaços.
 */
export function buildArgs(template: string[], rom: string, core: string | null = null): string[] {
  return template.map(a => {
    if (a.includes('{core}')) {
      if (!core) throw new Error('Este sistema não tem core do RetroArch definido.');
      a = a.split('{core}').join(core);
    }
    return a.split('{rom}').join(rom);
  });
}

/** Tira as tags do nome do arquivo: "Super Game (USA) (Rev 1) [!]" → título "Super Game", tags ['USA', 'Rev 1', '!']. */
/**
 * Ports/recomps: executáveis que nunca são o jogo (desinstaladores, instaladores, redistribuíveis, crash handlers...).
 * Comparado com o nome do arquivo sem a pasta. Pastas com nomes assim também são puladas (PORT_IGNORE_DIR).
 */
export const PORT_IGNORE = /^(unins.*|.*setup.*|.*install.*|vc_?redist.*|dxsetup|dxwebsetup|directx.*|dotnet.*|ndp\d.*|unitycrashhandler.*|crashpad.*|.*crash_?(handler|report(er)?).*|ue[45]?prereq.*|createdump|notification_helper|.*updater|.*patcher|7za?|python[w\d.]*|cefsharp.*|uninstall.*)\.exe$/i;
export const PORT_IGNORE_DIR = /^(_?commonredist|redist|redistributables?|directx|vcredist|dotnet|__installer|installers?|support|_?unins.*)$/i;

/** Pontas que não são do título: extensão dupla ("Jogo.nkit.iso", "Jogo.wbfs.zip"), resto de arquivo auxiliar ("Jogo.ini.iso") e ".side". Só coladas ao ponto: "Vol. 2" e "S.T.A.L.K.E.R." ficam. */
const TAIL = /(?<=[^\s.])\.(?:ini|cfg|txt|nfo|bak|tmp|part\d+|iso|nkit|wbfs|rvz|wia|gcm|gcz|ciso|cso|chd|cue|bin|img|nes|sfc|smc|n64|z64|v64|gbc?|gba|nds|3ds|cia|cci|nsp|nsz|xci|xcz|zip|7z|rar)$/i;
export function trimTail(name: string) {
  let out = name.trim(), before;
  // ".side" também é uma palavra: só sai em minúsculas, de um nome escrito com espaços e sem outros pontos colados.
  do { before = out; out = out.replace(TAIL, ''); if (/^(?!.*\.\S+\.side$).*\s.*[^\s.]\.side$/.test(out)) out = out.slice(0, -5); } while (out !== before);
  return out;
}
export function parseTitle(fileName: string): { title: string; tags: string[] } {
  const base = trimTail(fileName.replace(/\.[^.]+$/, ''));
  const tags = [...base.matchAll(/[([]([^)\]]{1,40})[)\]]/g)].map(m => m[1].trim()).filter(Boolean).slice(0, 12);
  const title = trimTail(base.replace(/\s*[([][^)\]]*[)\]]/g, '')).replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return { title: (title || base).slice(0, 200), tags };
}

// ---------------- Conquistas nos emuladores (v1.2, C4) ----------------

/** Uma chave do retroarch.cfg que vai mudar. `before` null = chave ausente (será acrescentada). */
export interface CheevosChange { key: string; before: string | null; after: string }
export interface CheevosReview {
  /** null quando já está tudo ligado. */
  token: string | null;
  file: string;
  changes: CheevosChange[];
  /** Usuário do RetroAchievements salvo no launcher (o RetroArch recebe o mesmo). */
  hasUsername: boolean;
  running: boolean;
}

/** Onde ligar o RetroAchievements em cada emulador próprio (só texto, nada é alterado). */
export const CHEEVOS_MENUS: Record<string, string> = {
  duckstation: 'Configurações → Conquistas',
  pcsx2: 'Configurações → Conquistas',
  ppsspp: 'Configurações → Ferramentas → RetroAchievements',
  dolphin: 'Ferramentas → Conquistas (Dolphin 2407 ou mais novo)',
  flycast: 'Settings → Achievements',
};
