// Modo RETRÔ no processo principal (v0.5).
//
// Responsabilidades, por etapa do PLAN.md:
//  2. Configuração: pastas por console, emuladores (presets, personalizado, "Detectar"), estados dos caminhos.
//  3. Scanner e monitoramento: em retroScan.ts; esta classe só agenda (`scan`) e avisa a interface.
//  4. Lançamento: em retroLaunch.ts.
//
// Regras (não quebrar):
//  - Caminhos só entram pelo diálogo nativo ou por um token criado aqui ("Detectar"); a interface manda ids.
//  - Nada aqui apaga, move ou executa arquivos do usuário. "Remover" mexe só no catálogo.
//  - Checagem de caminho tem tempo-limite: um disco de rede fora do ar não pode travar a tela.
import { dialog, shell, type BrowserWindow } from 'electron';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { realEntry } from './realPath';
import type { CatalogStore } from './catalog';
import type { RetroModels } from './retroModels';
import type { emulatorPlaces } from './cloudPlaces';
import { BIOS } from '../shared/bios';
import { checkBios, listShaders, resolveShader } from './retroRuntime';
import { imageKind } from './avatar';
import {
  EMULATOR_PRESETS, SYSTEMS, absPath, emptySystem, emulatorId, presetById, splitArgs, validArgs, validSystem,
  META_FIELDS, RETRO_FOLDERS, type RetroFolder, type FolderHints, validMetaValue, type MetaField, type Emulator, type SystemConfig,
  shelfOf,
} from '../shared/retro';
import { groupKey, validRegionOrder, type RetroDigests } from '../shared/retroVersions';
import type { RetroState, SystemStatus, DetectCandidate } from '../shared/types';

/** stat com tempo-limite (3 s). Retorna null se não existir, não responder ou der erro. */
export function statSafe(file: string, ms = 3000) {
  return Promise.race([
    fs.stat(file).catch(() => null),
    new Promise<null>(resolve => setTimeout(() => resolve(null), ms).unref?.()),
  ]);
}

/** A pasta sumiu de verdade: o disco dela está ligado. */
const gone = async (folder: string) => !(await statSafe(folder))?.isDirectory() && !!(await statSafe(path.parse(folder).root));
const newId = (prefix: string) => prefix + randomBytes(4).toString('hex');

export class RetroService {
  /** Resultados de "Detectar", válidos por 10 min: a interface escolhe por token, nunca manda o caminho. */
  private detected = new Map<string, DetectCandidate & { exe: string; at: number }>();

  constructor(private catalog: CatalogStore, private changed: () => void, private scanSoon: (system: string | null) => void,
    private models: RetroModels, private hashes: () => RetroDigests = () => ({}),
    private places: (emu: Emulator) => ReturnType<typeof emulatorPlaces> = async () => ({ places: [] })) {}

  /** Estado completo para a interface: dados do catálogo + estado de cada console. */
  async state(): Promise<RetroState> {
    return { data: this.catalog.retro, status: await this.status(), models: await this.models.list(), hashes: this.hashes() };
  }

  // As chaves de grupo são calculadas aqui. IPC recebe apenas IDs do catálogo.
  async versions(id: unknown, operation: unknown, target: unknown) {
    await this.catalog.saveRetroVersions(data => {
      const game = data.games.find(g => g.id === id && !g.hidden);
      if (!game) throw new Error('Jogo retrô inválido.');
      const key = groupKey(data, game);
      const manual = { ...data.versions?.manual }, primary = { ...data.versions?.primary };
      if (operation === 'primary' && !game.missing) primary[key] = game.id;
      else if (operation === 'split' || operation === 'join') {
        if (primary[key] === game.id) delete primary[key];
        if (operation === 'split') manual[game.id] = '';
        else {
          const other = data.games.find(g => g.id === target && g.id !== id && !g.hidden && g.system === game.system);
          if (!other || groupKey(data, other) === key) throw new Error('Escolha um jogo de outro grupo do mesmo console.');
          manual[game.id] = groupKey(data, other);
        }
      } else throw new Error('Ação de versão inválida.');
      return { manual, primary };
    });
    this.changed();
    return this.state();
  }

  async regions(order: unknown) {
    if (!validRegionOrder(order)) throw new Error('Ordem de regiões inválida.');
    await this.catalog.saveRetroRegions(order);
    this.changed();
    return this.state();
  }

  /**
   * Estado de cada console (PLAN.md etapa 2):
   *  none    = Não configurado (sem pasta nem emulador)
   *  partial = Configurado (falta a pasta ou o emulador)
   *  missing = Caminho não encontrado (alguma pasta ou o exe do emulador não existe agora)
   *  ready   = Pronto para jogar
   * Ports e Recomps não precisam de emulador.
   */
  async status(): Promise<Record<string, SystemStatus>> {
    const r = this.catalog.retro;
    const out: Record<string, SystemStatus> = {};
    const exists = new Map<string, Promise<boolean>>();
    const check = (p: string, dir: boolean) => {
      const key = (dir ? 'd:' : 'f:') + p.toLowerCase();
      if (!exists.has(key)) exists.set(key, statSafe(p).then(s => !!s && (dir ? s.isDirectory() : s.isFile())));
      return exists.get(key)!;
    };
    await Promise.all(SYSTEMS.map(async s => {
      const cfg = r.systems[s.id] ?? emptySystem();
      const emu = r.emulators.find(e => e.id === cfg.emulator) ?? null;
      const missing: string[] = [];
      for (const d of cfg.dirs) if (!await check(d, true)) missing.push(d);
      if (emu && !await check(emu.exe, false)) missing.push(emu.exe);
      const games = r.games.filter(g => shelfOf(g) === s.id && !g.hidden).length;
      const needsEmu = s.id !== 'ports';
      // Ports cadastrados à mão (sem pasta monitorada) também contam como "pronto".
      const hasDirs = cfg.dirs.length > 0 || (!needsEmu && this.catalog.retro.games.some(g => g.system === 'ports')), hasEmu = !needsEmu || !!emu;
      const state = missing.length ? 'missing' : hasDirs && hasEmu ? 'ready' : hasDirs || (needsEmu && emu) ? 'partial' : 'none';
      out[s.id] = { state, missing, games };
    }));
    return out;
  }

  private system(id: unknown): SystemConfig {
    if (!validSystem(id)) throw new Error('Console inválido.');
    return this.catalog.retroSystem(id);
  }

  /** Adiciona uma pasta de jogos pelo diálogo nativo e já agenda a leitura dela. */
  async addDir(win: BrowserWindow, system: unknown) {
    this.system(system);
    // A pasta indicada no GameModeHub só é o ponto de partida do diálogo.
    const result = await dialog.showOpenDialog(win, { title: 'Pasta de jogos', defaultPath: this.catalog.hubSuggestions.romFolder, properties: ['openDirectory'] });
    const dir = result.filePaths[0];
    if (result.canceled || !dir) return null;
    await this.registerDir(system, dir);
    this.scanSoon(system as string);
    return this.done();
  }
  /** Põe uma pasta na lista do console. O caminho vem do diálogo nativo ou da instalação do Google Drive, nunca da interface. */
  async registerDir(system: unknown, dir: string) {
    const cfg = this.system(system);
    if (!absPath(dir)) throw new Error('Esse caminho não é aceito (use uma pasta local ou de rede).');
    if (cfg.dirs.some(d => d.toLowerCase() === dir.toLowerCase())) throw new Error('Essa pasta já está na lista.');
    if (cfg.dirs.length >= 20) throw new Error('Limite de 20 pastas por console.');
    await this.catalog.saveRetroSystem(system as string, { ...cfg, dirs: [...cfg.dirs, dir] });
  }

  /** Tira a pasta da lista. Os arquivos continuam no disco; os jogos dela somem na próxima leitura. */
  async removeDir(system: unknown, index: unknown) {
    const cfg = this.system(system);
    if (!Number.isInteger(index) || (index as number) < 0 || (index as number) >= cfg.dirs.length) throw new Error('Pasta inválida.');
    await this.catalog.saveRetroSystem(system as string, { ...cfg, dirs: cfg.dirs.filter((_, i) => i !== index) });
    this.scanSoon(system as string);
    return this.done();
  }

  /** Subpastas, emulador padrão e alternativo. O emulador precisa atender o console. */
  // Caminho novo vem do seletor nativo ou da configuração do emulador, lida aqui na hora. Abrir e esquecer usam só a referência atual.
  async folder(id: unknown, key: unknown, action: unknown, win?: BrowserWindow) {
    if (!validSystem(id) || typeof key !== 'string' || !Object.hasOwn(RETRO_FOLDERS, key)) throw new Error('Pasta inválida.');
    const kind = key as RetroFolder;
    if (action === 'open') {
      const folder = this.system(id)[kind];
      if (!folder || !(await statSafe(folder))?.isDirectory()) throw new Error('Pasta indisponível.');
      if (await shell.openPath(folder)) throw new Error('Não foi possível abrir a pasta.');
      return this.state();
    }
    let folder: string | null = null;
    if (action === 'choose' && win) {
      const result = await dialog.showOpenDialog(win, { title: 'Pasta · ' + RETRO_FOLDERS[kind], properties: ['openDirectory'] });
      if (result.canceled || !result.filePaths[0]) return this.state();
      folder = result.filePaths[0];
    } else if (action === 'use') {
      const hints = kind === 'saves' || kind === 'states' ? await this.folderHints(id) : null;
      folder = hints?.[kind as 'saves' | 'states'] ?? null;
      if (!folder) throw new Error('Não encontrei mais essa pasta. Escolha a pasta à mão.');
    } else if (action !== 'clear') throw new Error('Ação indisponível.');
    await this.catalog.saveRetroSystem(id, { ...this.system(id), [kind]: folder,
      ...((kind === 'saves' || kind === 'states') && { ownFolders: action === 'clear', folderBy: { ...this.system(id).folderBy, [kind]: action === 'clear' ? undefined : 'person' } }) });
    if (kind === 'artDir') this.scanSoon(id);
    return this.done();
  }

  /** Onde o emulador deste console guarda os saves hoje. Só leitura. */
  async folderHints(id: unknown): Promise<FolderHints | null> {
    const { emu } = this.runtime(id, null);
    if (!emu) return null;
    const { places } = await this.places(emu);
    const at = (slug: string) => places.find(p => p.slug === slug)?.folder ?? null;
    // O Dolphin atende dois consoles, cada um com a própria pasta.
    const saves = emu.preset === 'dolphin' ? at(id === 'wii' ? 'wii' : 'gamecube') : at('saves');
    return { emulator: emu.name, saves, states: at('states') };
  }

  /**
   * Preenche as pastas de saves vazias com as que o emulador já usa. Só guarda a referência: nada é movido, e uma pasta
   * escolhida pela pessoa (ou que ela mandou esquecer) fica como está. Devolve o que achou.
   */
  async fillFolders(ids?: string[]): Promise<string[]> {
    const { filled, moved, kinds } = await this.repairFolders(ids);
    return filled.length || moved.length ? kinds : [];
  }
  /**
   * O mesmo, e ainda conserta a referência que ficou para trás quando o emulador mudou a pasta de lugar.
   * Sozinho, só preenche as vazias. A pedido (`asked`), as que o robô pôs passam para a do emulador, e as antigas, sem dono anotado,
   * só se a pasta não existe mais, com o disco dela ligado. A escolhida pela pessoa nunca muda.
   */
  async repairFolders(ids: string[] = Object.keys(this.catalog.retro.systems), asked = false) {
    const filled: string[] = [], moved: string[] = [], kinds = new Set<string>();
    for (const id of ids) {
      if (this.system(id).ownFolders) continue;
      const hints = await this.folderHints(id).catch(() => null);
      if (!hints) continue;
      const seen = this.system(id), patch: Partial<Record<'saves' | 'states', string>> = {};
      for (const k of ['saves', 'states'] as const) {
        const now = seen[k], next = hints[k], by = seen.folderBy?.[k];
        if (!absPath(next) || now?.toLowerCase() === next.toLowerCase()) continue;
        if (!now || asked && (by === 'auto' || !by && await gone(now))) patch[k] = next;
      }
      // Lido de novo: a pessoa pode ter mudado algo enquanto o disco respondia.
      const cfg = this.system(id), keys = (Object.keys(patch) as (keyof typeof patch)[]).filter(k => (cfg[k] ?? null) === (seen[k] ?? null) && cfg.folderBy?.[k] === seen.folderBy?.[k]);
      if (cfg.ownFolders || !keys.length || cfg.emulator !== seen.emulator) continue;
      await this.catalog.saveRetroSystem(id, { ...cfg, ...Object.fromEntries(keys.map(k => [k, patch[k]])), folderBy: { ...cfg.folderBy, ...Object.fromEntries(keys.map(k => [k, 'auto'])) } });
      for (const k of keys) kinds.add(RETRO_FOLDERS[k]);
      (keys.some(k => cfg[k]) ? moved : filled).push(id);
    }
    if (asked && (filled.length || moved.length)) this.changed();
    return { filled, moved, kinds: [...kinds] };
  }
  /** Pasta mostrada pela pessoa em "Pastas de saves": vale para os consoles que usam este emulador, menos os que ela mandou esquecer e os que já têm outra escolhida à mão (devolvidos em `kept`). */
  async adoptFolder(emulator: string, slug: string, folder: string) {
    const kind = slug === 'states' ? 'states' : 'saves', emu = this.catalog.retro.emulators.find(e => e.id === emulator);
    if (!emu || !absPath(folder)) throw new Error('Pasta inválida.');
    const kept: string[] = [], mine = Object.entries(this.catalog.retro.systems).filter(([id, cfg]) => !(cfg.ownFolders || (cfg.emulator ?? cfg.alt) !== emulator || !emu.systems.includes(id) || slug === 'wii' && id !== 'wii' || slug === 'gamecube' && id !== 'gc'));
    for (const [id, cfg] of mine) {
      const now = cfg[kind];
      // Com um console só, a escolha é para ele. As antigas, sem dono anotado, também podem ser da pessoa.
      if (mine.length > 1 && now && now.toLowerCase() !== folder.toLowerCase() && cfg.folderBy?.[kind] !== 'auto' && !await gone(now)) { kept.push(id); continue; }
      await this.catalog.saveRetroSystem(id, { ...cfg, [kind]: folder, folderBy: { ...cfg.folderBy, [kind]: 'person' } });
    }
    this.changed();
    return { kept };
  }
  /** Depois de abrir o launcher e de fechar um jogo: o emulador pode ter acabado de criar as pastas. */
  async refreshFolders() { if ((await this.fillFolders()).length) await this.done(); }

  artDirectory(win: BrowserWindow, id: unknown, clear: boolean) {
    return this.folder(id, 'artDir', clear ? 'clear' : 'choose', win);
  }

  private runtime(id: unknown, gameId: unknown) {
    const cfg = this.system(id);
    const game = gameId == null ? null : this.game(gameId);
    if (game && (game.system !== id || game.kind !== 'rom')) throw new Error('Jogo inválido para este console.');
    const emu = [game?.emulator, cfg.emulator, cfg.alt].map(key => this.catalog.retro.emulators.find(e =>
      e.id === key && e.systems.includes(id as string))).find(Boolean);
    return { cfg, game, emu };
  }

  async shaderOptions(id: unknown, gameId: unknown) {
    const { emu } = this.runtime(id, gameId);
    if (emu?.preset !== 'retroarch') return [];
    return (await listShaders(emu)).map(({ token, label }) => ({ token, label }));
  }

  async shader(id: unknown, gameId: unknown, token: unknown) {
    const { cfg, game, emu } = this.runtime(id, gameId);
    if (emu?.preset !== 'retroarch') throw new Error('Shaders estão disponíveis no RetroArch.');
    let shader: string | null = null;
    if (token !== null) {
      if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new Error('Preset inválido.');
      const option = (await listShaders(emu)).find(item => item.token === token);
      shader = option ? await resolveShader(emu, option.file) : null;
      if (!shader) throw new Error('Preset indisponível.');
    }
    if (game) await this.catalog.saveRetroProfile(game.id, prev => ({ ...prev, shader }));
    else await this.catalog.saveRetroSystem(id as string, { ...cfg, shader });
    return this.done();
  }

  async saveOptions(id: unknown, auto: unknown, keep: unknown) {
    if (!validSystem(id) || typeof auto !== 'boolean' || typeof keep !== 'number') throw new Error('Preferência de backups inválida.');
    await this.catalog.saveRetroSystem(id, { ...this.system(id), saveAuto: auto, saveKeep: keep });
    return this.done();
  }

  checkFirmware(id: unknown) {
    const { cfg, emu } = this.runtime(id, null);
    const roots = new Set<string>();
    if (cfg.bios) roots.add(cfg.bios);
    if (emu?.preset === 'retroarch') roots.add(path.join(path.dirname(emu.exe), 'system'));
    return checkBios(BIOS[id as string] ?? [], [...roots]);
  }

  async setSystem(system: unknown, patch: { recursive?: unknown; emulator?: unknown; alt?: unknown }) {
    const cfg = this.system(system);
    const next = { ...cfg };
    const before = patch?.emulator !== undefined ? await this.folderHints(system).catch(() => null) : null;
    const serves = (id: unknown) => id === null ||
      (emulatorId(id) && this.catalog.retro.emulators.some(e => e.id === id && e.systems.includes(system as string)));
    if (patch?.recursive !== undefined) {
      if (typeof patch.recursive !== 'boolean') throw new Error('Valor inválido.');
      next.recursive = patch.recursive;
    }
    for (const k of ['emulator', 'alt'] as const) if (patch?.[k] !== undefined) {
      if (!serves(patch[k])) throw new Error('Esse emulador não atende este console.');
      next[k] = patch[k] as string | null;
    }
    if (next.emulator !== cfg.emulator) {
      next.ownFolders = undefined;
      // A pasta era a do emulador anterior: dá lugar à do novo. Uma escolhida à mão continua.
      for (const k of ['saves', 'states'] as const) if (before?.[k] && next[k]?.toLowerCase() === before[k].toLowerCase()) { next[k] = null; next.folderBy = { ...next.folderBy, [k]: undefined }; }
    }
    await this.catalog.saveRetroSystem(system as string, next);
    if (next.emulator !== cfg.emulator) await this.fillFolders([system as string]);
    if (patch?.recursive !== undefined) this.scanSoon(system as string);
    return this.done();
  }

  /**
   * Cadastra um emulador escolhendo o .exe no diálogo. `preset` null = personalizado (argumentos ['{rom}']).
   * Se o console ainda não tiver emulador padrão, este vira o padrão. Nome de exe diferente do esperado só gera aviso.
   */
  async addEmulator(win: BrowserWindow, preset: unknown, system: unknown) {
    this.system(system);
    const p = preset === null ? null : presetById(preset);
    if (preset !== null && !p) throw new Error('Emulador desconhecido.');
    const result = await dialog.showOpenDialog(win, {
      title: p ? `Executável do ${p.name}` : 'Executável do emulador',
      properties: ['openFile'], filters: [{ name: 'Programas', extensions: ['exe'] }],
    });
    const exe = result.filePaths[0];
    if (result.canceled || !exe) return null;
    const warning = p && !p.exes.includes(path.basename(exe).toLowerCase())
      ? `O arquivo escolhido não se chama ${p.exes[0]}. Confira se é o ${p.name}.` : undefined;
    const id = await this.register(p?.id ?? null, exe, system as string);
    const folders = await this.fillFolders([system as string]);
    return { state: await this.done(), id, warning, folders };
  }

  private async register(preset: string | null, exe: string, system: string | null) {
    if (!absPath(exe) || !/\.exe$/i.test(exe)) throw new Error('Escolha um arquivo .exe.');
    if (this.catalog.retro.emulators.length >= 40) throw new Error('Limite de 40 emuladores.');
    const p = presetById(preset);
    const emu: Emulator = {
      id: newId('emu-'), preset: p?.id ?? null, name: p?.name ?? (path.basename(exe, path.extname(exe)).slice(0, 80) || 'Emulador'),
      exe, args: p ? [...p.args] : ['{rom}'], workdir: null,
      systems: p ? [...p.systems] : [system ?? 'nes'],
    };
    await this.catalog.saveEmulator(emu);
    // Primeiro emulador de cada console vira o padrão (só onde ainda não há um).
    for (const s of emu.systems) {
      const cfg = this.catalog.retroSystem(s);
      if (!cfg.emulator && (s === system || !system)) await this.catalog.saveRetroSystem(s, { ...cfg, emulator: emu.id });
    }
    return emu.id;
  }

  /** Emulador que o launcher baixou, ou que já estava na pasta dele (emulatorStore.ts). Vira o padrão só nos consoles sem nenhum. */
  async adopt(preset: string, exe: string, systems: readonly string[]) {
    const mine = this.catalog.retro.emulators.find(e => e.exe.toLowerCase() === exe.toLowerCase());
    const id = mine?.id ?? await this.register(preset, exe, systems[0] ?? null);
    const serves = this.catalog.retro.emulators.find(e => e.id === id)!.systems;
    for (const s of systems) {
      const cfg = this.catalog.retroSystem(s);
      if (!cfg.emulator && serves.includes(s)) await this.catalog.saveRetroSystem(s, { ...cfg, emulator: id });
    }
    await this.fillFolders([...systems]);
    this.changed();
    return id;
  }

  /** Muda nome, argumentos (texto digitado, dividido sem shell) e sistemas atendidos. */
  async updateEmulator(id: unknown, patch: { name?: unknown; args?: unknown; systems?: unknown }) {
    const emu = this.catalog.retro.emulators.find(e => e.id === id);
    if (!emu) throw new Error('Emulador inválido.');
    const next: Emulator = { ...emu };
    if (patch?.name !== undefined) {
      if (typeof patch.name !== 'string' || !patch.name.trim()) throw new Error('Dê um nome ao emulador.');
      next.name = patch.name.trim().slice(0, 80);
    }
    if (patch?.args !== undefined) {
      if (typeof patch.args !== 'string' || patch.args.length > 4000) throw new Error('Argumentos inválidos.');
      const args = splitArgs(patch.args);
      if (!validArgs(args, emu.preset))
        throw new Error(emu.preset === 'retroarch' ? 'Use {rom} exatamente uma vez ({core} é opcional).' : 'Use {rom} exatamente uma vez para indicar o jogo.');
      next.args = args;
    }
    if (patch?.systems !== undefined) {
      if (!Array.isArray(patch.systems) || !patch.systems.length || !patch.systems.every(validSystem))
        throw new Error('Escolha ao menos um console.');
      next.systems = [...new Set(patch.systems as string[])];
    }
    await this.catalog.saveEmulator(next);
    // Consoles que deixaram de ser atendidos perdem a referência (padrão/alternativo).
    for (const [s, cfg] of Object.entries(this.catalog.retro.systems)) {
      if (next.systems.includes(s)) continue;
      if (cfg.emulator === emu.id || cfg.alt === emu.id)
        await this.catalog.saveRetroSystem(s, { ...cfg, emulator: cfg.emulator === emu.id ? null : cfg.emulator, alt: cfg.alt === emu.id ? null : cfg.alt });
    }
    return this.done();
  }

  /** Diretório de trabalho do emulador (null = pasta do exe). */
  async emulatorWorkdir(win: BrowserWindow, id: unknown, reset: unknown) {
    const emu = this.catalog.retro.emulators.find(e => e.id === id);
    if (!emu) throw new Error('Emulador inválido.');
    let workdir: string | null = null;
    if (reset !== true) {
      const result = await dialog.showOpenDialog(win, { title: 'Pasta de trabalho do emulador', defaultPath: path.dirname(emu.exe), properties: ['openDirectory'] });
      if (result.canceled || !result.filePaths[0]) return null;
      if (!absPath(result.filePaths[0])) throw new Error('Esse caminho não é aceito.');
      workdir = result.filePaths[0];
    }
    await this.catalog.saveEmulator({ ...emu, workdir });
    return this.done();
  }

  /** Remove só o cadastro (o emulador continua instalado). */
  async removeEmulator(id: unknown) {
    if (!emulatorId(id)) throw new Error('Emulador inválido.');
    await this.catalog.removeEmulator(id);
    return this.done();
  }

  /** "Testar emulador": confere se o .exe existe. Não executa nada. */
  async testEmulator(id: unknown) {
    const emu = this.catalog.retro.emulators.find(e => e.id === id);
    if (!emu) throw new Error('Emulador inválido.');
    const st = await statSafe(emu.exe);
    return st?.isFile() ? { ok: true, message: `${emu.name} encontrado.` } : { ok: false, message: `Não encontrei ${emu.exe}.` };
  }

  /**
   * "Detectar": procura executáveis conhecidos (EMULATOR_PRESETS[].exes) até 2 níveis abaixo da pasta escolhida.
   * Só lê nomes de arquivo; não abre nem executa nada. Para em 3000 entradas.
   */
  async detect(win: BrowserWindow) {
    const result = await dialog.showOpenDialog(win, { title: 'Pasta onde ficam os emuladores', properties: ['openDirectory'] });
    const root = result.filePaths[0];
    if (result.canceled || !root) return null;
    const known = new Map(EMULATOR_PRESETS.flatMap(p => p.exes.map(e => [e, p] as const)));
    const have = new Set(this.catalog.retro.emulators.map(e => e.exe.toLowerCase()));
    const found: (DetectCandidate & { exe: string; at: number })[] = [];
    let seen = 0;
    const walk = async (dir: string, depth: number): Promise<void> => {
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      const folders: string[] = [];
      for (const e of entries) {
        if (++seen > 20000) return;
        const full = path.join(dir, e.name), type = await realEntry(dir, e);
        if (type.isDirectory() && depth < 2 && !e.name.startsWith('.')) folders.push(full);
        const p = type.isFile() ? known.get(e.name.toLowerCase()) : undefined;
        if (p && absPath(full) && !have.has(full.toLowerCase()))
          found.push({ token: randomBytes(8).toString('hex'), preset: p.id, name: p.name, file: path.relative(root, full), exe: full, at: Date.now() });
      }
      // Os .exe da pasta vêm antes das subpastas: caches enormes não escondem o emulador.
      for (const folder of folders) await walk(folder, depth + 1);
    };
    await walk(root, 0);
    this.detected.clear();
    for (const f of found) this.detected.set(f.token, f);
    return found.map(({ token, preset, name, file }) => ({ token, preset, name, file }));
  }

  /** Cadastra os candidatos escolhidos em "Detectar" (por token). */
  async addDetected(tokens: unknown) {
    if (!Array.isArray(tokens) || tokens.length > 40) throw new Error('Seleção inválida.');
    for (const t of tokens) {
      const c = typeof t === 'string' ? this.detected.get(t) : undefined;
      if (!c || Date.now() - c.at > 600000) throw new Error('A detecção expirou. Procure de novo.');
      this.detected.delete(t as string);
      await this.register(c.preset, c.exe, null);
    }
    await this.fillFolders();
    return this.done();
  }

  /**
   * gameimg://retro/<gameId>/cover — capa local achada pelo scanner (mesmo nome do jogo, .png/.jpg/.webp).
   * Só serve o caminho guardado no catálogo, até 12 MB, conferindo os bytes mágicos.
   */
  async serve(url: URL): Promise<Response | null> {
    if (url.hostname !== 'retro') return null;
    const [, id, kind] = url.pathname.split('/');
    const game = kind === 'cover' ? this.catalog.retro.games.find(g => g.id === id) : undefined;
    const st = game?.cover ? await statSafe(game.cover) : null;
    if (!game?.cover || !st?.isFile() || st.size > 12 * 1024 * 1024) return new Response(null, { status: 404 });
    const bytes = await fs.readFile(game.cover).catch(() => null);
    const type = bytes && imageKind(bytes);
    if (!bytes || !type || type === 'gif') return new Response(null, { status: 404 });
    return new Response(new Uint8Array(bytes), { headers: { 'content-type': type === 'jpg' ? 'image/jpeg' : 'image/' + type, 'cache-control': 'no-cache',
      // O Museu usa a capa como textura WebGL (img.crossOrigin = 'anonymous'): sem este cabeçalho o canvas fica "sujo" e a textura falha.
      'access-control-allow-origin': '*' } });
  }

  // ---- Ficha do jogo (etapa 5) ----

  private game(id: unknown) {
    const g = this.catalog.retro.games.find(x => x.id === id);
    if (!g) throw new Error('Jogo não encontrado.');
    return g;
  }

  async favorite(id: unknown, on: unknown) {
    this.game(id);
    if (typeof on !== 'boolean') throw new Error('Valor inválido.');
    await this.catalog.setRetroFavorite(id as string, on);
    return this.done();
  }

  /** Ocultar tira da estante sem apagar nada; o scanner preserva o "oculto". */
  async hide(id: unknown, on: unknown) {
    this.game(id);
    if (typeof on !== 'boolean') throw new Error('Valor inválido.');
    await this.catalog.patchRetroGame(id as string, { hidden: on });
    return this.done();
  }

  /** Emulador próprio do jogo (null = usa o padrão do console). Precisa atender o console. */
  // ---- Modelos .glb (etapa 6): a validação fica em RetroModels ----
  async modelImport(win: BrowserWindow, system: unknown, part: unknown) {
    return (await this.models.import(win, system, part)) ? this.state() : null;
  }
  async modelRemove(system: unknown, part: unknown) { await this.models.remove(system, part); return this.state(); }
  async modelOptions(system: unknown, options: unknown) { await this.models.setOptions(system, options); return this.state(); }

  async gameEmulator(id: unknown, emulator: unknown) {
    const g = this.game(id);
    if (emulator !== null && !this.catalog.retro.emulators.some(e => e.id === emulator && e.systems.includes(g.system)))
      throw new Error('Esse emulador não atende este console.');
    await this.catalog.patchRetroGame(g.id, { emulator: emulator as string | null });
    return this.done();
  }

  // O IPC aceita só um campo conhecido. O main define a origem e registra a trava.
  async gameMeta(id: unknown, field: unknown, raw: unknown) {
    const g = this.game(id);
    if (typeof field !== 'string' || !Object.hasOwn(META_FIELDS, field) ||
        typeof raw !== 'string' || raw.length > 4000) throw new Error('Metadado inválido.');
    const key = field as MetaField;
    const text = raw.trim();
    const numeric = key === 'year' || key === 'rating';
    const value = numeric ? Number(text.replace(',', '.')) : text;
    if (text && ((numeric && !/^\d+(?:[.,]\d+)?$/.test(text)) || !validMetaValue(key, value))) {
      throw new Error('Valor inválido para ' + META_FIELDS[key].toLowerCase() + '.');
    }
    await this.catalog.saveRetroMeta(g.id, previous => {
      const meta = { ...previous, source: 'manual' as const, locked: [...new Set([...(previous?.locked ?? []), key])] };
      // Apagar o valor também é uma escolha manual. No título, volta a valer o nome do arquivo.
      if (text) Object.assign(meta, { [key]: value });
      else delete meta[key];
      return meta;
    });
    return this.done();
  }

  // Argumentos vêm como texto do editor e viram uma lista validada, sem shell.
  async gameArgs(id: unknown, text: unknown) {
    const g = this.game(id);
    if (g.kind !== 'rom' || (text !== null && (typeof text !== 'string' || text.length > 4000))) {
      throw new Error('Argumentos inválidos.');
    }
    const config = this.catalog.retroSystem(g.system);
    const emu = [g.emulator, config.emulator, config.alt].map(id =>
      this.catalog.retro.emulators.find(e => e.id === id && e.systems.includes(g.system))).find(Boolean);
    const args = typeof text === 'string' ? splitArgs(text) : undefined;
    if (args && !validArgs(args, emu?.preset ?? null)) {
      throw new Error('Use {rom} uma vez. {core} só funciona com RetroArch.');
    }
    await this.catalog.saveRetroProfile(g.id, previous => ({ ...previous, args }));
    return this.done();
  }

  /** Mostra o arquivo do jogo no Explorador (não abre nem executa o arquivo). */
  async reveal(id: unknown) {
    const g = this.game(id);
    if (!(await statSafe(g.path))) throw new Error('O arquivo não foi encontrado agora.');
    shell.showItemInFolder(g.path);
  }

  private async done() {
    this.changed();
    return this.state();
  }
}
