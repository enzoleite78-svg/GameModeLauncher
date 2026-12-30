// Scanner do modo Retrô (v0.5, PLAN.md etapa 3).
//
// Fluxo de uma leitura (`scanSystem`):
//   1. `listDir` lista as pastas do console (subpastas opcionais), só com as extensões do console
//      e imagens (capas). Cede o loop a cada 200 entradas e para em 20 mil arquivos por pasta.
//   2. `groupGames` junta arquivos do mesmo jogo: .cue → .bin, .m3u → discos, .gdi → faixas,
//      "Disc 1/Disc 2" sem .m3u → um jogo (abre o disco 1). Arquivo referenciado não vira jogo separado.
//   3. Arquivos novos ou alterados só entram depois de duas leituras iguais (tamanho e data) com
//      `stableMs` de intervalo: um jogo ainda sendo copiado não é catalogado pela metade.
//   4. `merge` junta com o que já estava no catálogo: mantém id, data de entrada, emulador próprio e "oculto";
//      arquivo que sumiu vira `missing` (não é apagado); se reaparecer em outra pasta do mesmo console
//      com o mesmo nome e tamanho, é relocalizado com o mesmo id. Jogos de pastas tiradas da lista saem.
//      Os de PS3 e Xbox 360 em pasta têm todos o mesmo nome de arquivo: vale o nome da pasta ou, se ela mudou de nome,
//      um único sumido e um único novo iguais.
//
// O scanner NUNCA executa, move, renomeia ou apaga arquivos. Só lê nomes, tamanhos, datas e o texto de .cue/.m3u/.gdi.
import { createHash } from 'node:crypto';
import { watch, type FSWatcher } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { realEntry } from './realPath';
import { innerFile, ownEntry, titleFinder, type FolderTitle, type TitleFinder } from './folderGames';
import { romStem, uniqueBases, type WiiTitle } from './wiiu';
import type { CatalogStore } from './catalog';
import { LIMITS, parseTitle, systemById, type RetroGame, type SystemConfig } from '../shared/retro';

export interface FileInfo { path: string; size: number; mtime: number }
export interface Candidate { path: string; files: FileInfo[]; title: string; tags: string[]; cover: string | null; root: string }
export interface ScanOptions {
  /** Intervalo entre as duas leituras de um arquivo novo (padrão 3 s; os testes usam menos). */
  stableMs?: number;
  /** Limite de arquivos por pasta (padrão 20 mil). */
  maxFiles?: number;
  /** Enriquecer a lista confirmada na mesma fila das leituras. */
  afterScan?: (games: RetroGame[], config: SystemConfig) => Promise<void>;
  /** Jogos, atualizações e DLCs do Wii U em pasta, a cada leitura desse console. */
  wiiu?: (titles: WiiTitle[]) => void;
  /** Contador de leituras de texto (.cue/.m3u/.gdi), usado pelos testes da leitura incremental. */
  reads?: { count: number };
}
export interface ScanResult { games: RetroGame[]; added: string[]; truncated: string[]; unreachable: string[] }

export const IMAGES = new Set(['.png', '.jpg', '.jpeg', '.webp']);
/** Arquivos que nunca são jogos, mesmo com extensão aceita por algum console. */
export const AUX = /\.(sav|srm|state\d*|st\d|sta|txt|nfo|xml|dat|ini|cfg|bak|tmp|part|crdownload)$/i;
export const DISC_TAG = /^(disc|disk|cd)\s*([0-9]+)/i;
/** "Jogo (USA) (Disc 1)" → "Jogo (USA)". */
export const undisc = (name: string) => name.replace(/\s*[([](?:disc|disk|cd)\s*[0-9][^)\]]*[)\]]/gi, '').trim() || name;
/** "Jogo [ABCE01]\\ABCE01.wbfs": o arquivo só tem o código do disco, e o nome está na pasta com o mesmo código. */
export function codeTitle(title: string, folder: string) {
  if (!/^(?=.*\d)[A-Z0-9]{6}$/i.test(title) || !folder.toUpperCase().includes('[' + title.toUpperCase() + ']')) return title;
  return parseTitle(folder + '.x').title;
}
/** Tamanho máximo de um .cue, .m3u ou .gdi. */
export const LIST_LIMIT = 256 * 1024;
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

/** Id estável: hash de console + caminho relativo à pasta cadastrada (minúsculo, barras normais). */
export function gameIdFor(system: string, root: string, file: string) {
  const rel = path.relative(root, file).replace(/\\/g, '/').toLowerCase();
  return 'r' + createHash('sha1').update(system + '|' + rel).digest('hex').slice(0, 12);
}

/**
 * Lista uma pasta. Retorna jogos possíveis (extensões do console) e imagens (para capas).
 * `null` = pasta inacessível agora (disco desconectado, sem permissão).
 */
export async function listDir(dir: string, recursive: boolean, exts: Set<string>, max = 20000, titles?: TitleFinder) {
  const files: FileInfo[] = [];
  const images = new Map<string, string>(); // "<pasta>|<nome sem extensão>" minúsculo → caminho
  let count = 0, truncated = false;
  const hidden = new Set<string>();
  // `inGame`: dentro de uma pasta de jogo, só vale o que não é parte dele.
  const walk = async (d: string, depth: number, inGame: boolean): Promise<boolean> => {
    let handle;
    try { handle = await fs.opendir(d); } catch { return false; }
    try {
      for await (const e of handle) {
        if (++count % 200 === 0) await tick();
        if (files.length >= max) { truncated = true; break; }
        if (e.name.startsWith('.') || e.name.startsWith('$')) continue;
        const full = path.join(d, e.name);
        if (hidden.has(full.toLowerCase())) continue;
        const type = await realEntry(d, e);
        if (type.isDirectory()) {
          if (inGame && titles!.inner!.dirs.test(e.name)) continue;
          // Uma pasta de jogo (Wii U, PS3, Xbox 360) é um item só. Nas duas últimas pode haver outros jogos ao lado do conteúdo.
          const title = await titles?.read(full).catch(() => null);
          if (title) {
            titles!.found.push(title);
            if (titles!.inner && !title.home && recursive && depth < 12) await walk(full, depth + 1, true);
            continue;
          }
          // `covers/` é lida mesmo sem subpastas: é onde ficam as capas.
          if ((recursive && depth < 12) || e.name.toLowerCase() === 'covers') await walk(full, depth + 1, inGame);
          continue;
        }
        if (!type.isFile()) continue; // links e outros tipos ficam de fora
        const ext = path.extname(e.name).toLowerCase();
        if (IMAGES.has(ext)) {
          const owner = path.basename(d).toLowerCase() === 'covers' ? path.dirname(d) : d;
          images.set((owner + '|' + path.basename(e.name, ext)).toLowerCase(), full);
          continue;
        }
        if (!exts.has(ext) || AUX.test(e.name) || inGame && titles!.inner!.files.test(e.name)) continue;
        const st = await fs.stat(full).catch(() => null);
        if (st?.isFile()) files.push({ path: full, size: st.size, mtime: Math.floor(st.mtimeMs) });
      }
    } finally { await handle.close().catch(() => {}); }
    return true;
  };
  const own = await titles?.read(dir).catch(() => null);
  if (own) { titles!.found.push(own); if (!titles!.inner || own.home) return { files, images, truncated }; }
  // Um jogo solto na pasta cadastrada não esconde os vizinhos: na dúvida, eles aparecem.
  if (own && !titles!.single) { own.root = true; hidden.add(ownEntry(own).toLowerCase()); if (own.multi) hidden.add(own.multi.toLowerCase()); }
  const ok = await walk(dir, 0, !!own && !!titles!.single);
  return ok ? { files, images, truncated } : null;
}

/** Nomes citados por um .cue (linhas FILE), .m3u (uma por linha) ou .gdi (5ª coluna), como estão escritos. */
export function listedNames(ext: string, text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    let name: string | undefined;
    if (ext === '.cue') name = /^FILE\s+(?:"([^"]+)"|(\S+))/i.exec(line)?.slice(1).find(Boolean);
    else if (ext === '.m3u') name = line && !line.startsWith('#') ? line : undefined;
    else name = /^\d+\s+\d+\s+\d+\s+\d+\s+(?:"([^"]+)"|(\S+))/.exec(line)?.slice(1).find(Boolean);
    if (name) out.push(name);
  }
  return out;
}
/** Só arquivos dentro da pasta da lista (evita "..\..\" apontando para fora). */
export function besideList(dir: string, names: string[]) {
  return names.map(name => path.resolve(dir, name)).filter(full => full.toLowerCase().startsWith(dir.toLowerCase() + path.sep));
}
export async function references(file: string, reads?: { count: number }): Promise<string[]> {
  const ext = path.extname(file).toLowerCase();
  if (!['.cue', '.m3u', '.gdi'].includes(ext)) return [];
  const st = await fs.stat(file).catch(() => null);
  if (!st || st.size > LIST_LIMIT) return []; // listas de faixas são pequenas; outro conteúdo é ignorado
  if (reads) reads.count++;
  return besideList(path.dirname(file), listedNames(ext, await fs.readFile(file, 'utf8').catch(() => '')));
}

/** Agrupa os arquivos listados em jogos (ver cabeçalho). `cache` evita reler listas que não mudaram. */
export async function groupGames(root: string, files: FileInfo[], images: Map<string, string>,
  cache: Map<string, { mtime: number; refs: string[] }>, reads?: { count: number }): Promise<Candidate[]> {
  const byPath = new Map(files.map(f => [f.path.toLowerCase(), f]));
  const refsOf = async (f: FileInfo) => {
    const hit = cache.get(f.path.toLowerCase());
    if (hit && hit.mtime === f.mtime) return hit.refs;
    const refs = await references(f.path, reads);
    cache.set(f.path.toLowerCase(), { mtime: f.mtime, refs });
    // Um diretório que recebe arquivos novos continuamente não faz o cache crescer sem limite.
    if (cache.size > LIMITS.games) cache.delete(cache.keys().next().value!);
    return refs;
  };
  // 1) listas (.m3u primeiro: um .m3u pode citar .cue que por sua vez citam .bin)
  const claimed = new Set<string>();
  const lists = files.filter(f => /\.(m3u|cue|gdi)$/i.test(f.path))
    .sort((a, b) => Number(/\.m3u$/i.test(b.path)) - Number(/\.m3u$/i.test(a.path)));
  const groups: { main: FileInfo; files: FileInfo[] }[] = [];
  for (const list of lists) {
    if (claimed.has(list.path.toLowerCase())) continue;
    const members: FileInfo[] = [list];
    const queue = await refsOf(list);
    for (let i = 0; i < queue.length && members.length < LIMITS.files; i++) {
      const f = byPath.get(queue[i].toLowerCase());
      if (!f || members.includes(f)) continue;
      members.push(f);
      claimed.add(f.path.toLowerCase());
      if (/\.cue$/i.test(f.path)) queue.push(...await refsOf(f));
    }
    claimed.add(list.path.toLowerCase());
    groups.push({ main: list, files: members });
  }
  // 2) arquivos soltos; "Disc N" do mesmo título e pasta viram um jogo só
  const discs = new Map<string, { n: number; f: FileInfo }[]>();
  for (const f of files) {
    if (claimed.has(f.path.toLowerCase()) || lists.includes(f)) continue;
    const { title, tags } = parseTitle(path.basename(f.path));
    const disc = tags.map(t => DISC_TAG.exec(t)).find(Boolean);
    if (!disc) { groups.push({ main: f, files: [f] }); continue; }
    const key = (path.dirname(f.path) + '|' + title + '|' + tags.filter(t => !DISC_TAG.test(t)).join('|')).toLowerCase();
    if (!discs.has(key)) discs.set(key, []);
    discs.get(key)!.push({ n: Number(disc[2]), f });
  }
  for (const set of discs.values()) {
    set.sort((a, b) => a.n - b.n);
    groups.push({ main: set[0].f, files: set.map(d => d.f).slice(0, LIMITS.files) });
  }
  return groups.map(g => {
    const dir = path.dirname(g.main.path), { title: named, tags } = parseTitle(path.basename(g.main.path)), title = codeTitle(named, path.basename(dir));
    const base = path.basename(g.main.path, path.extname(g.main.path)).toLowerCase();
    // capa: mesmo nome (com ou sem as tags) na pasta do jogo ou em covers/
    const cover = images.get((dir + '|' + base).toLowerCase()) ?? images.get((dir + '|' + title).toLowerCase()) ?? null;
    return { path: g.main.path, files: g.files, title, tags: tags.filter(t => !DISC_TAG.test(t)), cover, root };
  });
}

function folderCandidate(system: string, t: FolderTitle, root: string, images: Map<string, string>, file: FileInfo): Candidate {
  const folder = path.basename(t.dir), named = parseTitle(folder + '.wiiu'), generic = /^[0-9a-f]{8,16}$/i.test(named.title) || /^(?:game|jogo|usa|eur|jpn|base)$/i.test(named.title);
  // O PARAM.SFO do PS3 traz o nome oficial. Nos outros, o da pasta costuma ser o melhor.
  const title = (generic || system === 'ps3') && t.name || named.title;
  // Os códigos do nome da pasta ([AXYE01], [00050000101ABC00]) não dizem nada a quem joga.
  const tags = [...new Set([...t.region ? [t.region] : [], ...named.tags.filter(x => !/^[A-Z]{4}(?:[A-Z0-9]{2}|[- ]?\d{5})?$/.test(x) && !/^(?:[0-9A-F]{16}|unpacked|v\d+|[\d.,]+ [MG]B)$/i.test(x))])];
  const cover = images.get((path.dirname(t.dir) + '|' + folder).toLowerCase()) ?? images.get((path.dirname(t.dir) + '|' + title).toLowerCase()) ?? images.get((path.dirname(file.path) + '|' + path.parse(file.path).name).toLowerCase()) ?? null;
  return { path: file.path, files: [file], title: file.path === t.multi ? title + ' (multijogador)' : title, tags, cover, root };
}

/** Um jogo achado fora da biblioteca: a pasta dele, ou os arquivos. */
export interface Inside { at: string[]; folder: boolean; /** Atualização ou DLC: vai junto, mas não conta como jogo. */ extra: boolean }
/** Jogos de uma pasta que não é da biblioteca (um compactado recém-aberto), pelas mesmas regras da leitura normal. */
export async function gamesInside(system: string, dir: string): Promise<Inside[]> {
  const titles = titleFinder(system);
  if (titles) titles.single = true;
  const listed = await listDir(dir, true, new Set(systemById(system)!.exts), undefined, titles), all = titles?.found ?? [];
  if (!listed) return [];
  const bases: FolderTitle[] = system === 'wiiu' ? uniqueBases(all as WiiTitle[]) : all.filter(t => !t.extra);
  // No PS3, um .bin fora de uma pasta de jogo não abre.
  const files = system === 'ps3' ? listed.files.filter(f => !/\.bin$/i.test(f.path)) : listed.files;
  return [...all.map(t => ({ at: [t.home ?? t.dir], folder: true, extra: !bases.includes(t) })), ...(await groupGames(dir, files, new Map(), new Map())).map(g => ({ at: g.files.map(f => f.path), folder: false, extra: false }))];
}

/**
 * Lê um console inteiro e devolve a lista nova de jogos DESTE console (já mesclada com `previous`).
 * `previous` = jogos do catálogo deste console. Ver o cabeçalho para as regras de mescla.
 */
export async function scanSystem(system: string, cfg: SystemConfig, previous: RetroGame[],
  cache: Map<string, { mtime: number; refs: string[] }>, opts: ScanOptions = {}): Promise<ScanResult> {
  const sys = systemById(system);
  if (!sys) return { games: previous, added: [], truncated: [], unreachable: [] };
  // Ports/recomps não são lidos daqui: entram só pela revisão (retroPorts.ts). Aqui só atualizamos "missing".
  if (system === 'ports') {
    const games = await Promise.all(previous.map(async g => {
      const missing = !(await fs.stat(g.path).catch(() => null))?.isFile();
      return missing === g.missing ? g : { ...g, missing };
    }));
    return { games, added: [], truncated: [], unreachable: [] };
  }
  const exts = new Set(sys.exts);
  const truncated: string[] = [], unreachable: string[] = [];
  const found: Candidate[] = [];
  const titles = titleFinder(system), folders: { title: FolderTitle; root: string; images: Map<string, string> }[] = [];
  for (const dir of cfg.dirs) {
    const before = titles?.found.length ?? 0;
    const listed = await listDir(dir, cfg.recursive, exts, opts.maxFiles, titles);
    if (!listed) { unreachable.push(dir); continue; }
    if (listed.truncated) truncated.push(dir);
    found.push(...await groupGames(dir, listed.files, listed.images, cache, opts.reads));
    for (const title of titles?.found.slice(before) ?? []) folders.push({ title, root: dir, images: listed.images });
  }
  if (titles) {
    const bases: FolderTitle[] = system === 'wiiu' ? uniqueBases(titles.found as WiiTitle[]) : titles.found.filter(t => !t.extra);
    for (const title of bases) {
      const { root, images } = folders.find(f => f.title === title)!;
      for (const main of title.multi ? [title.main, title.multi] : [title.main]) {
        const st = await fs.stat(main).catch(() => null);
        if (st) found.push(folderCandidate(system, title, root, images, { path: main, size: st.size, mtime: Math.floor(st.mtimeMs) }));
      }
    }
    if (system === 'wiiu') opts.wiiu?.(titles.found as WiiTitle[]);
  }

  const prevById = new Map(previous.map(g => [g.id, g]));
  const sizeOf = (c: Candidate) => c.files.reduce((n, f) => n + f.size, 0);
  const mtimeOf = (c: Candidate) => Math.max(...c.files.map(f => f.mtime));

  // 3) estabilidade: só para jogos novos ou com tamanho/data diferentes do catálogo
  const unsettled = found.filter(c => {
    const old = prevById.get(gameIdFor(system, c.root, c.path));
    return !old || old.size !== sizeOf(c) || old.mtime !== mtimeOf(c);
  });
  const changing = new Set<string>();
  if (unsettled.length) {
    await new Promise(resolve => setTimeout(resolve, opts.stableMs ?? 3000));
    for (const c of unsettled) for (const f of c.files) {
      const st = await fs.stat(f.path).catch(() => null);
      if (!st || st.size !== f.size || Math.floor(st.mtimeMs) !== f.mtime) changing.add(c.path.toLowerCase());
    }
  }

  // 4) mescla
  const now = Date.now();
  const games: RetroGame[] = [];
  const used = new Set<string>();
  const added: string[] = [];
  // ids que apareceram nesta leitura (para a relocalização não roubar o id de um jogo presente)
  const foundIds = new Set(found.map(c => gameIdFor(system, c.root, c.path)));
  const under = (file: string, dirs: string[]) => dirs.find(d => file.toLowerCase().startsWith((d.endsWith(path.sep) ? d : d + path.sep).toLowerCase()));
  const present = (file: string) => fs.stat(file).then(s => s.isFile(), () => false);
  // relocalização: jogo que sumiu, mesmo nome de arquivo e mesmo tamanho
  const moved = new Map<string, RetroGame>(), taken = new Set<string>();
  const fresh = [...new Map(found.map(c => [gameIdFor(system, c.root, c.path), c] as const).reverse())].reverse().filter(([id]) => !prevById.has(id));
  const alike = (file: string, size: number, c: Candidate) => size === sizeOf(c) && path.basename(file).toLowerCase() === path.basename(c.path).toLowerCase();
  // Todo jogo de PS3 em pasta abre um EBOOT.BIN: primeiro vale o nome da pasta.
  const inFolder = (c: Candidate) => /^(?:eboot\.bin|default(?:_mp)?\.xex)$/i.test(path.basename(c.path));
  const lost = previous.filter(g => !foundIds.has(g.id)), move = (id: string, g: RetroGame) => { moved.set(id, g); taken.add(g.id); };
  for (const [id, c] of fresh) {
    if (changing.has(c.path.toLowerCase())) continue;
    const old = lost.find(g => !taken.has(g.id) && alike(g.path, g.size, c) && (!inFolder(c) || romStem(g.path).toLowerCase() === romStem(c.path).toLowerCase()));
    if (old) move(id, old);
  }
  // Pasta com outro nome: só sem dúvida. Um disco desligado não conta como jogo que sumiu.
  for (const [id, c] of fresh) {
    if (moved.has(id) || !inFolder(c) || changing.has(c.path.toLowerCase())) continue;
    const gone: RetroGame[] = [];
    for (const g of lost) if (!taken.has(g.id) && alike(g.path, g.size, c) && !under(g.path, unreachable) && !await present(g.path)) gone.push(g);
    if (gone.length === 1 && !fresh.some(([other, x]) => other !== id && !moved.has(other) && alike(x.path, sizeOf(x), c))) move(id, gone[0]);
  }
  for (const c of found) {
    if (changing.has(c.path.toLowerCase())) continue; // ainda copiando: entra numa próxima leitura
    let id = gameIdFor(system, c.root, c.path);
    let old = prevById.get(id);
    if (!old) {
      old = moved.get(id);
      if (old) id = old.id;
    }
    if (used.has(id)) continue; // mesmo jogo em duas pastas cadastradas: fica o primeiro
    used.add(id);
    if (!old) added.push(id);
    games.push({
      id, system, title: c.title || path.basename(c.path), tags: c.tags, path: c.path, files: c.files.map(f => f.path),
      size: sizeOf(c), mtime: mtimeOf(c), added: old?.added ?? now, missing: false, kind: 'rom',
      emulator: old?.emulator ?? null, hidden: old?.hidden ?? false, cover: c.cover,
    });
  }
  // jogos que não apareceram: continuam como "missing" se a pasta ainda está cadastrada
  for (const g of previous) {
    if (used.has(g.id)) continue;
    if (!under(g.path, cfg.dirs)) continue; // pasta tirada da lista: o jogo sai (uso/favorito ficam em retro.play pelo id)
    // arquivo em cópia que já existia no catálogo também fica (sem marcar missing)
    const copying = found.some(c => changing.has(c.path.toLowerCase()) && gameIdFor(system, c.root, c.path) === g.id);
    // Arquivo interno de um jogo em pasta, lido como jogo por versões antigas: não sumiu, só não é um jogo. O uso fica pelo id.
    if (!copying && titles && innerFile(titles, g.path) && await present(g.path)) continue;
    games.push({ ...g, missing: copying ? g.missing : true });
  }
  return { games, added, truncated, unreachable };
}

// ---- Agendamento e monitoramento ----

export interface ScanReport { system: string; added: number; addedIds: string[]; truncated: string[]; unreachable: string[] }

/**
 * Fila de leituras + fs.watch nas pastas cadastradas.
 *  - `scan(system|null)`: agenda (null = todos). Pedidos iguais em sequência se juntam; roda um de cada vez.
 *  - Ao iniciar: leitura incremental de tudo (`start`).
 *  - Mudança numa pasta: nova leitura do console 2 s depois da última mudança (debounce).
 *  - Pasta inacessível (disco removido): tenta vigiar de novo a cada 60 s e lê quando voltar.
 * `report` recebe o resumo de cada leitura (o main transforma em toast "3 jogos novos no SNES").
 */
export class RetroScanner {
  private queue = Promise.resolve();
  private pending = new Set<string>();
  private watchers = new Map<string, { w: FSWatcher | null; system: string; recursive: boolean }>();
  private timers = new Map<string, NodeJS.Timeout>();
  private retry: NodeJS.Timeout | null = null;
  private cache = new Map<string, { mtime: number; refs: string[] }>();
  private cacheRoots = new Set<string>();
  private disposed = false;

  constructor(private catalog: CatalogStore, private report: (r: ScanReport) => void, private opts: ScanOptions = {}) {}

  start() {
    if (this.disposed || this.retry) return this.queue;
    this.syncWatchers();
    this.retry = setInterval(() => this.reconnect(), 60000);
    this.retry.unref?.();
    return this.scan(null);
  }

  /** Agenda a leitura de um console (ou de todos, com null) e resolve quando ela terminar. */
  scan(system: string | null): Promise<void> {
    if (this.disposed) return this.queue;
    const systems = system ? [system] : Object.keys(this.catalog.retro.systems);
    const fresh = systems.filter(s => !this.pending.has(s));
    fresh.forEach(s => this.pending.add(s));
    const run = this.queue.then(async () => {
      for (const s of fresh) {
        this.pending.delete(s);
        if (this.disposed) return;
        await this.scanOne(s).catch(err => console.error('[retro] leitura falhou', s, err));
      }
      this.syncWatchers();
    });
    this.queue = run.catch(() => {});
    return run;
  }

  private async scanOne(system: string) {
    const all = this.catalog.retro.games;
    const previous = all.filter(g => g.system === system && g.kind === 'rom');
    const result = await scanSystem(system, this.catalog.retroSystem(system), previous, this.cache, this.opts);
    if (this.disposed) { this.cache.clear(); return; }
    // Relê o catálogo: o usuário pode ter ocultado/trocado emulador durante a leitura.
    const latest = this.catalog.retro.games;
    const byId = new Map(latest.map(g => [g.id, g]));
    const merged = result.games.map(g => {
      const now = byId.get(g.id);
      return now ? { ...g, hidden: now.hidden, emulator: now.emulator } : g;
    });
    const others = latest.filter(g => !(g.system === system && g.kind === 'rom'));
    const next = [...others, ...merged];
    const same = next.length === latest.length && JSON.stringify(next) === JSON.stringify(latest);
    if (!same) await this.catalog.saveRetroGames(next);
    if (this.disposed) return;
    await this.opts.afterScan?.(next.filter(g => g.system === system), this.catalog.retroSystem(system));
    if (this.disposed) return;
    this.report({ system, added: result.added.length, addedIds: result.added, truncated: result.truncated, unreachable: result.unreachable });
  }

  /** Um watcher por pasta cadastrada; fecha os de pastas que saíram da lista. */
  private syncWatchers() {
    if (this.disposed) return;
    const wanted = new Map<string, { system: string; recursive: boolean }>();
    const roots = new Set<string>();
    for (const [system, cfg] of Object.entries(this.catalog.retro.systems)) {
      for (const dir of cfg.dirs) roots.add(path.resolve(dir).toLowerCase());
      for (const dir of [...cfg.dirs, ...(cfg.artDir ? [cfg.artDir] : [])]) {
        wanted.set(dir, { system, recursive: cfg.recursive || cfg.artDir === dir });
      }
    }
    for (const [dir, entry] of this.watchers) {
      const next = wanted.get(dir);
      if (next?.system === entry.system && next.recursive === entry.recursive) continue;
      this.watchers.delete(dir);
      entry.w?.close();
    }
    for (const [dir, next] of wanted) if (!this.watchers.has(dir)) {
      this.watchers.set(dir, { ...next, w: this.watch(dir, next.system, next.recursive) });
    }
    if (roots.size === this.cacheRoots.size && [...roots].every(root => this.cacheRoots.has(root))) return;
    this.cacheRoots = roots;
    // Só percorre o cache quando as raízes mudam. Uma unidade cadastrada e desconectada mantém seus descritores.
    for (const file of this.cache.keys()) {
      let parent = path.dirname(file);
      while (!roots.has(parent) && path.dirname(parent) !== parent) parent = path.dirname(parent);
      if (!roots.has(parent)) this.cache.delete(file);
    }
  }

  private watch(dir: string, system: string, recursive: boolean): FSWatcher | null {
    try {
      const w = watch(dir, { recursive, persistent: false }, () => this.debounce(system));
      w.on('error', () => {
        w.close();
        const entry = this.watchers.get(dir);
        if (entry?.w !== w) return;
        entry.w = null;
        this.debounce(system);
      });
      return w;
    } catch {
      return null; // pasta inacessível agora; reconnect() tenta de novo
    }
  }

  private debounce(system: string) {
    if (this.disposed) return;
    clearTimeout(this.timers.get(system));
    this.timers.set(system, setTimeout(() => { this.timers.delete(system); void this.scan(system); }, 2000));
  }

  /** A cada 60 s: pastas sem watcher que voltaram (disco reconectado) ganham watcher e uma leitura. */
  private reconnect() {
    for (const [dir, entry] of this.watchers) {
      if (entry.w) continue;
      void fs.stat(dir).then(st => {
        if (!st.isDirectory() || this.disposed || entry.w || this.watchers.get(dir) !== entry) return;
        entry.w = this.watch(dir, entry.system, entry.recursive);
        if (entry.w) void this.scan(entry.system);
      }, () => {});
    }
  }

  dispose() {
    this.disposed = true;
    if (this.retry) clearInterval(this.retry);
    this.retry = null;
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    for (const e of this.watchers.values()) e.w?.close();
    this.watchers.clear();
    this.pending.clear();
    this.cache.clear();
    this.cacheRoots.clear();
  }
}
