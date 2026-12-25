// Motor de artes do Retrô (v1.3): capa, cartucho/disco, verso, lombada, logo e fundo, sem conta nem chave.
//
//  - Capas: miniaturas do libretro, pelo espelho oficial no GitHub (uma lista de nomes por console).
//  - GameCube e Wii: capa, disco, verso e lombada do GameTDB, pelo código gravado no próprio jogo (v1.8).
//  - O resto: base aberta do LaunchBox, baixada uma vez quando a pessoa pede (cerca de 112 MB) e resumida por console.
//
// As fontes, a tabela de plataformas e a normalização de títulos vêm do BoxShelf (main/covers.js e main/lbindex.js,
// https://github.com/sassiestrhihno/boxshelf-source, GPL-3.0). As imagens só chegam em tempo de execução.
// Nada substitui arte local, escolhida à mão ou removida pela pessoa. A interface escolhe por token.
import { romStem } from './wiiu';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createInflateRaw } from 'node:zlib';
import type { CatalogStore } from './catalog';
import type { RetroArtStore } from './retroArt';
import { IMAGE_LIMIT, imageInfo, readLimited } from './retroArt';
import { FOUND_KINDS, type BoxArtOption, type BoxArtOptions, type BoxArtStatus, type FoundKind } from '../shared/boxArt';
import { displayTitle, type RetroGame } from '../shared/retro';

// console → [repositório do libretro-thumbnails, plataforma do LaunchBox]
const SOURCES: Record<string, [string | null, string]> = {
  nes: ['Nintendo_-_Nintendo_Entertainment_System', 'Nintendo Entertainment System'],
  snes: ['Nintendo_-_Super_Nintendo_Entertainment_System', 'Super Nintendo Entertainment System'],
  n64: ['Nintendo_-_Nintendo_64', 'Nintendo 64'],
  gc: ['Nintendo_-_GameCube', 'Nintendo GameCube'],
  wii: ['Nintendo_-_Wii', 'Nintendo Wii'],
  wiiu: ['Nintendo_-_Wii_U', 'Nintendo Wii U'],
  switch: [null, 'Nintendo Switch'],
  gb: ['Nintendo_-_Game_Boy', 'Nintendo Game Boy'],
  gbc: ['Nintendo_-_Game_Boy_Color', 'Nintendo Game Boy Color'],
  gba: ['Nintendo_-_Game_Boy_Advance', 'Nintendo Game Boy Advance'],
  nds: ['Nintendo_-_Nintendo_DS', 'Nintendo DS'],
  n3ds: ['Nintendo_-_Nintendo_3DS', 'Nintendo 3DS'],
  ps1: ['Sony_-_PlayStation', 'Sony Playstation'],
  ps2: ['Sony_-_PlayStation_2', 'Sony Playstation 2'],
  ps3: ['Sony_-_PlayStation_3', 'Sony Playstation 3'],
  psp: ['Sony_-_PlayStation_Portable', 'Sony PSP'],
  vita: ['Sony_-_PlayStation_Vita', 'Sony Playstation Vita'],
  xbox: ['Microsoft_-_Xbox', 'Microsoft Xbox'],
  x360: ['Microsoft_-_Xbox_360', 'Microsoft Xbox 360'],
  sms: ['Sega_-_Master_System_-_Mark_III', 'Sega Master System'],
  md: ['Sega_-_Mega_Drive_-_Genesis', 'Sega Genesis'],
  saturn: ['Sega_-_Saturn', 'Sega Saturn'],
  dc: ['Sega_-_Dreamcast', 'Sega Dreamcast'],
  pce: ['NEC_-_PC_Engine_-_TurboGrafx_16', 'NEC TurboGrafx-16'],
  arcade: ['FBNeo_-_Arcade_Games', 'Arcade'],
};
const TDB_REGIONS: Record<string, string[]> = { E: ['US'], N: ['US'], J: ['JA'], K: ['KO'], P: ['EN', 'FR', 'DE', 'ES', 'IT', 'NL'], D: ['DE', 'EN'], F: ['FR', 'EN'], S: ['ES', 'EN'], I: ['IT', 'EN'], H: ['NL', 'EN'] };
const TDB_NAMES: Record<string, Region> = { US: 'us', JA: 'jp', KO: 'other' };
/** Onde fica o código do disco em cada formato de GameCube e Wii. */
const DISC_ID: Record<string, number> = { '.iso': 0, '.gcm': 0, '.rvz': 0x58, '.wia': 0x58, '.ciso': 0x8000, '.wbfs': 0x200 };
const OFFLINE = 'O site do LaunchBox está fora do ar agora. O launcher tenta de novo mais tarde.';
const BASE = 'https://gamesdb.launchbox-app.com/Metadata.zip';
const TYPES: Record<string, FoundKind> = { 'Box - Front': 'front', 'Box - Back': 'back', 'Box - Spine': 'spine',
  'Cart - Front': 'media', Disc: 'media', 'Clear Logo': 'logo', 'Fanart - Background': 'hero' };
const DAY = 864e5;
const VERSION = 1;

const ROMAN: Record<string, number> = { ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15, xvi: 16 };
const ROMAN_RE = new RegExp('\\b(' + Object.keys(ROMAN).sort((a, b) => b.length - a.length).join('|') + ')\\b', 'g');
/** Título comparável: sem acento, artigo, pontuação nem algarismo romano. */
export function norm(s: string) {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/\.?['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').replace(/\b(the|a|an)\b/g, ' ').replace(ROMAN_RE, r => String(ROMAN[r])).replace(/\s+/g, ' ').trim();
}
export const bare = (s: string) => s.replace(/\s*[([][^)\]]*[)\]]/g, '').trim();
/** "Jogo 2 - Subtítulo" → "jogo 2". Vazio quando não há subtítulo. */
const short = (s: string) => { const at = bare(s).search(/ - |: /); return at > 0 ? norm(bare(s).slice(0, at)) : ''; };
/** "Série - Subtítulo 3D" → "subtitulo". Só com duas palavras ou mais: uma sozinha é comum demais para identificar o jogo. */
const tail = (s: string) => {
  const found = /(?: - |: )(.+)$/.exec(bare(s)), name = found ? norm(found[1]).replace(/ 3d$/, '') : '';
  return name.includes(' ') ? name : '';
};
/** Console escrito no fim do nome do arquivo, solto ou grudado ("Jogo3ds"). */
const SUFFIX: Record<string, string> = { n3ds: '3ds|cia|cci', nds: 'nds', gba: 'gba', gbc: 'gbc', n64: 'n64', snes: 'snes', wiiu: 'wiiu', switch: 'nsw', ps1: 'psx|ps1', ps2: 'ps2', ps3: 'ps3', psp: 'psp' };
/** Nome sem o que o Windows e os programas de cópia acrescentam: "- Copia", "Copy of", "Decrypted" e o console no fim. */
export function cleanName(name: string, system: string) {
  const ends = ['\\s+-\\s*(copia|cópia|copy)(\\s*\\d+)?', '[\\s_-]+(decrypted|encrypted|descriptografad[oa]|trimmed)', ...SUFFIX[system] ? ['[\\s_.-]*(' + SUFFIX[system] + ')'] : []];
  const end = new RegExp('(' + ends.join('|') + ')$', 'i');
  let out = bare(name.normalize('NFC')).replace(/^(c[oó]pia de|copy of)\s+/i, ''), before;
  do { before = out; out = out.replace(end, '').trim(); } while (out !== before);
  return out || bare(name);
}
/** Quanto dois títulos se parecem (0 a 1), pelas palavras em comum. "bower" e "bowser" contam como quase iguais. */
export function likeness(a: string, b: string) {
  const x = a.split(' ').filter(Boolean), y = b.split(' ').filter(Boolean);
  if (!x.length || !y.length) return 0;
  const near = (p: string, q: string) => {
    if (p === q) return 1;
    if (Math.min(p.length, q.length) < 4) return 0;
    if (p.startsWith(q) || q.startsWith(p)) return .8;
    p = p.replace(/s$/, ''); q = q.replace(/s$/, '');
    if (Math.abs(p.length - q.length) > 1) return 0;
    let i = 0, j = 0;
    while (p[i] !== undefined && p[i] === q[i]) i++;
    while (j < Math.min(p.length, q.length) - i && p.at(-1 - j) === q.at(-1 - j)) j++;
    return Math.max(p.length, q.length) - i - j <= 1 ? .8 : 0;
  };
  // Palavras curtas e números pesam menos: "2" ou "of" não identificam um jogo.
  const weight = (w: string) => w.length > 3 ? 2 : 1, sum = (l: string[]) => l.reduce((n, w) => n + weight(w), 0);
  const met = (from: string[], to: string[]) => from.reduce((n, w) => n + weight(w) * Math.max(...to.map(v => near(w, v))), 0);
  // Um pedaço do nome (duas palavras ou mais) vale quase tanto quanto o nome inteiro.
  const part = x.length > 1 ? met(x, y) / sum(x) * .9 : 0, letters = initials(b);
  return Math.max((met(x, y) + met(y, x)) / (sum(x) + sum(y)), part > .7 ? part : 0, letters.length > 3 && x.includes(letters) ? .95 : 0);
}
/** "super mario 3d land" → "sm3dl". Vazio com menos de quatro palavras. */
const initials = (name: string) => { const words = name.split(' '); return words.length < 4 ? '' : words.map(w => /\d/.test(w) ? w : w[0]).join(''); };
const safeName = (s: string) => s.replace(/[&*/:`<>?\\|"]/g, '_');

type Region = 'us' | 'world' | 'eu' | 'br' | 'jp' | 'other';
function region(text: string): Region {
  if (/\b(usa|u\.s\.a\.|united states|north america|canada)\b/i.test(text)) return 'us';
  if (/\bworld\b/i.test(text)) return 'world';
  if (/\b(europe|pal|uk|united kingdom|germany|france|spain|italy|netherlands|sweden|australia)\b/i.test(text)) return 'eu';
  if (/\b(brazil|brasil)\b/i.test(text)) return 'br';
  if (/\bjapan\b/i.test(text)) return 'jp';
  return 'other';
}
const LABEL: Record<Region, string> = { us: 'Estados Unidos', world: 'Mundial', eu: 'Europa', br: 'Brasil', jp: 'Japão', other: '' };
const ORDER: Region[] = ['us', 'world', 'br', 'eu', 'other', 'jp'];
/** A região do próprio arquivo primeiro; depois a ordem geral. */
const rank = (own: Region, r: Region) => r === own && own !== 'other' ? -1 : ORDER.indexOf(r);

/** Base resumida de um console: títulos comparáveis e imagens [tipo, região, arquivo]. */
interface Entry { t: string; n: string[]; i: [FoundKind, string, string][] }
/** Jogo do PC na base: código da Steam (0 = sem), título, nomes comparáveis, fundos e frente da caixa. */
export interface PcEntry { s: number; t: string; n: string[]; i: string[]; c?: string }
interface Found { label: string; source: BoxArtOption['source']; url: string; /** Parte da capa inteira do GameTDB (verso | lombada | frente). */ cut?: 'back' | 'spine' }

const XML: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function field(block: string, name: string) {
  const at = block.indexOf('<' + name + '>');
  if (at < 0) return '';
  const raw = block.slice(at + name.length + 2, block.indexOf('</' + name + '>', at)).trim();
  // Cópia própria: uma fatia manteria vivo o pedaço inteiro do XML.
  return Buffer.from(raw.replace(/&(amp|lt|gt|quot|apos);/g, (_, k: string) => XML[k])).toString();
}

/** Lê o índice de um .zip comum: nome → posição dos dados comprimidos. */
export async function zipEntries(file: string) {
  const handle = await fs.open(file, 'r');
  try {
    const { size } = await handle.stat();
    const tail = Buffer.alloc(Math.min(size, 66_000));
    await handle.read(tail, 0, tail.length, size - tail.length);
    const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
    if (end < 0) throw new Error('Pacote incompleto.');
    const length = tail.readUInt32LE(end + 12), start = tail.readUInt32LE(end + 16);
    if (length > 4e6 || start + length > size) throw new Error('Pacote inválido.');
    const list = Buffer.alloc(length);
    await handle.read(list, 0, length, start);
    const out = new Map<string, { start: number; end: number }>();
    for (let at = 0; at + 46 <= length;) {
      const name = list.toString('utf8', at + 46, at + 46 + list.readUInt16LE(at + 28));
      const packed = list.readUInt32LE(at + 20), header = Buffer.alloc(30), local = list.readUInt32LE(at + 42);
      await handle.read(header, 0, 30, local);
      const data = local + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
      if (list.readUInt16LE(at + 10) === 8 && data + packed <= size) out.set(name, { start: data, end: data + packed - 1 });
      at += 46 + list.readUInt16LE(at + 28) + list.readUInt16LE(at + 30) + list.readUInt16LE(at + 32);
    }
    return out;
  } finally { await handle.close(); }
}

/** Percorre os blocos <Nome>…</Nome> de um XML comprimido, sem extrair o arquivo (a base passa de 500 MB). */
async function blocks(file: string, range: { start: number; end: number }, names: string[], each: (name: string, block: string) => void,
  progress: (ratio: number) => void, stopped: () => boolean) {
  const input = createReadStream(file, range), stream = input.pipe(createInflateRaw());
  input.on('error', e => stream.destroy(e));
  stream.setEncoding('utf8');
  let text = '';
  try {
    for await (const chunk of stream) {
      if (stopped()) throw new Error('Busca interrompida.');
      text += chunk;
      let at = 0;
      for (;;) {
        const open = text.indexOf('<', at);
        if (open < 0) { at = text.length; break; }
        const tagEnd = text.indexOf('>', open);
        if (tagEnd < 0) { at = open; break; }
        const name = text.slice(open + 1, tagEnd);
        if (!names.includes(name)) { at = tagEnd + 1; continue; }
        const close = text.indexOf('</' + name + '>', tagEnd);
        if (close < 0) { at = open; break; }
        each(name, text.slice(tagEnd + 1, close));
        at = close + name.length + 3;
      }
      text = text.slice(at);
      if (text.length > 4e6) throw new Error('Base em formato inesperado.');
      progress(input.bytesRead / (range.end - range.start + 1));
    }
  } finally { input.destroy(); stream.destroy(); }
}

export interface BoxArtSources {
  catalog: CatalogStore;
  art: Pick<RetroArtStore, 'foundArt'>;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  playing: () => boolean;
  changed: () => void;
  /** Opção "Capas automáticas". */
  auto: () => boolean;
  /** Reduz imagens grandes demais para a estante. Ausente = guarda como veio. */
  shrink?: (bytes: Buffer, w: number, h: number) => Buffer;
  /** Recorta uma faixa vertical, de `from` a `to` (0 a 1). Ausente = sem verso e lombada do GameTDB. */
  crop?: (bytes: Buffer, from: number, to: number) => Buffer;
}

export class BoxArt {
  private state: BoxArtStatus = { phase: 'idle', done: 0, total: 0, saved: 0 };
  private run?: Promise<void>;
  private stop = false;
  private queued = new Map<string, RetroGame>();
  private pc?: Promise<PcEntry[] | null>;
  private lists = new Map<string, Promise<Map<string, string[]> | null>>();
  private bases = new Map<string, Promise<Entry[]>>();
  private tokens = new Map<string, { id: string; kind: FoundKind; url: string; cut?: Found['cut']; bytes?: Promise<Buffer> }>();
  /** Próxima tentativa automática de baixar a base. */
  private baseAfter = 0;
  /** Endereços que falharam nesta sessão: não insistir a cada leitura das pastas. */
  private missed = new Set<string>();

  constructor(private root: string, private io: BoxArtSources) {}

  async status(): Promise<BoxArtStatus> {
    return { ...this.state, baseAt: (await this.baseInfo())?.at };
  }

  private async baseInfo() {
    try {
      const info = JSON.parse((await readLimited(path.join(this.root, 'base.json'), 4096)).toString()) as { v: number; at: number };
      return info.v === VERSION && Number.isFinite(info.at) ? info : undefined;
    } catch { return undefined; }
  }

  /** Fundos do PC, do mesmo pacote. `download` baixa a base uma vez se ela faltar (com nova tentativa só depois de 3 horas). */
  async pcBase(download: boolean): Promise<PcEntry[] | null> {
    const read = () => this.pc ??= readLimited(path.join(this.root, 'base-pc.json'), 60e6).then(b => JSON.parse(b.toString()) as PcEntry[]).catch(() => { this.pc = undefined; return null; });
    let list = await read();
    if (list || !download) return list;
    while (this.run) await this.run;
    if (list = await read()) return list;
    if (Date.now() < this.baseAfter) return null;
    this.baseAfter = Date.now() + 3 * 3600e3;
    this.work(async () => {
      while (this.io.playing() && !this.stop) await new Promise(r => setTimeout(r, 3000).unref());
      if (this.stop) return '';
      await this.buildBase();
      if (this.io.auto()) await this.fill(this.io.catalog.retro.games);
      return '';
    });
    await this.run;
    return read();
  }
  private hasPc = () => fs.access(path.join(this.root, 'base-pc.json')).then(() => true, () => false);

  // ---- rodadas ----

  /** Pedido da pessoa: baixa a base se faltar (ou se tiver mais de 90 dias) e completa todos os jogos. */
  start(mode: unknown) {
    if (mode !== 'all' && mode !== 'base') throw new Error('Busca inválida.');
    if (this.run) return;
    this.missed.clear();
    this.work(async () => {
      const info = await this.baseInfo();
      let warning = '';
      if (!info || Date.now() - info.at > 90 * DAY || !await this.hasPc()) try { await this.buildBase(); }
      catch (e) {
        if (this.stop) throw e;
        if (!info) warning = e instanceof Error && e.message === OFFLINE ? OFFLINE : 'A base de cartuchos e discos não pôde ser baixada. Só as capas foram buscadas.';
      }
      if (mode === 'all') await this.fill(this.io.catalog.retro.games);
      else if (warning) throw new Error(warning === OFFLINE ? OFFLINE : 'A base não pôde ser baixada. Confira a conexão e tente de novo.');
      return warning;
    });
  }

  /** Depois de uma leitura das pastas: completa em silêncio o que falta aos jogos novos. */
  auto(games: RetroGame[]) {
    if (!this.io.auto()) return;
    for (const g of games) this.queued.set(g.id, g);
    if (!this.run) this.next();
  }

  private next() {
    if (!this.queued.size) return;
    const games = [...this.queued.values()];
    this.queued.clear();
    this.work(async () => {
      // As capas vêm primeiro, por serem leves. A base com o resto é baixada sozinha uma única vez, fora das partidas.
      await this.fill(games);
      if (this.stop || !this.io.auto() || Date.now() < this.baseAfter || await this.baseInfo() || !games.some(g => !g.hidden && !g.missing && SOURCES[this.system(g)])) return '';
      this.baseAfter = Date.now() + 3 * 3600e3;
      while (this.io.playing() && !this.stop) await new Promise(r => setTimeout(r, 3000).unref());
      if (this.stop) return '';
      try { await this.buildBase(); } catch { return ''; }
      await this.fill(this.io.catalog.retro.games);
      return '';
    });
  }

  /** Montar a caixa de um jogo: completa cada parte que falta com a melhor opção encontrada. */
  async complete(id: unknown) {
    const game = this.game(id), base = !!await this.baseInfo();
    let saved = 0;
    await Promise.all(this.wanted(game, base).map(async kind => {
      const [best] = await this.find(game, kind);
      if (best && await this.io.art.foundArt(game.id, kind, await this.image(best.url, best.cut), 'auto')) saved++;
    }).map(p => p.catch(() => {})));
    return saved;
  }

  /** Frente da caixa de um jogo que ainda não está na biblioteca (ROMs do Google Drive). Não guarda nada. null = não existe; sem conexão, dá erro. */
  async cover(game: RetroGame): Promise<Buffer | null> {
    const system = this.system(game);
    if (!SOURCES[system]) return null;
    const [best] = await this.find(game, 'front');
    if (best) return this.image(best.url);
    if (SOURCES[system][0] && !await this.list(system)) throw new Error(OFFLINE);
    return null;
  }

  cancel() { this.stop = true; this.queued.clear(); }
  idle() { return this.run ?? Promise.resolve(); }

  private work(task: () => Promise<string>) {
    this.stop = false;
    this.state = { phase: 'art', done: 0, total: 0, saved: 0 };
    this.run = task().then(message => message, e => this.stop ? 'Busca interrompida.' : e instanceof Error && (e.message === OFFLINE || /^A base/.test(e.message)) ? e.message :
      'A busca parou. Confira a conexão e tente de novo.').then(message => {
      this.state = { ...this.state, phase: 'idle', message: message || undefined };
      this.run = undefined;
      this.next();
    });
  }

  private wanted(game: RetroGame, base: boolean) {
    const retro = this.io.catalog.retro;
    const art = retro.art?.[game.id], hidden = retro.artHidden?.[game.id] ?? [];
    return FOUND_KINDS.filter(k => !art?.[k] && !hidden.includes(k) && !(k === 'front' && game.cover) && (base || k === 'front' || k !== 'logo' && k !== 'hero' && ['gc', 'wii'].includes(this.system(game))));
  }

  private async fill(games: RetroGame[]) {
    const base = !!await this.baseInfo();
    const list = games.filter(g => !g.hidden && !g.missing && SOURCES[this.system(g)] && this.wanted(g, base).length)
      // Um console por vez: a lista e a base dele são lidas uma única vez.
      .sort((a, b) => this.system(a).localeCompare(this.system(b)));
    this.state = { ...this.state, phase: 'art', done: 0, total: list.length };
    let at = 0;
    const worker = async () => {
      while (at < list.length && !this.stop) {
        const game = list[at++];
        // Durante a partida a rede e o disco ficam para o jogo.
        while (this.io.playing() && !this.stop) await new Promise(r => setTimeout(r, 3000).unref());
        for (const kind of this.wanted(game, base)) {
          if (this.stop) break;
          const [best] = await this.find(game, kind).catch(() => []);
          if (!best || this.missed.has(best.url + kind)) continue;
          try {
            if (await this.io.art.foundArt(game.id, kind, await this.image(best.url, best.cut), 'auto')) { this.state.saved++; this.io.changed(); }
          } catch { this.missed.add(best.url + kind); }
        }
        this.state.done++;
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }

  // ---- fontes ----

  /** Ports e recomps usam as artes do console de origem. */
  private system(game: RetroGame) { return game.origin ?? game.system; }

  private async names(game: RetroGame) {
    const stem = romStem(game.path);
    const all = [displayTitle(this.io.catalog.retro, game), game.title];
    // Ports têm nome de programa e jogos em pasta têm nomes como EBOOT: só o título vale.
    if (game.kind === 'rom' && !/^(eboot|game|default|disc|track)\b/i.test(stem)) all.unshift(stem);
    if (this.system(game) === 'arcade') {
      const real = (await this.arcade())[stem.toLowerCase()];
      if (real) all.unshift(real);
    }
    // O libretro grava "_" no lugar de "&" e afins: vale também o título sem esses sinais.
    const keys = (names: string[]) => [...new Set(names.flatMap(n => [norm(n), norm(safeName(n))]).filter(Boolean))];
    return { stem, keys: keys(all.map(bare)), clean: keys(all.map(n => cleanName(n, this.system(game)))), own: region([stem, ...game.tags].join(' ')) };
  }

  /** Só para a pessoa escolher: títulos parecidos com o do jogo (ou com o que ela escreveu), do mais ao menos parecido. */
  private async similar(game: RetroGame, kind: FoundKind, query?: string): Promise<Found[]> {
    const system = this.system(game), wanted = query ? [norm(query)] : (await this.names(game)).clean;
    const near = (names: string[]) => Math.max(0, ...names.flatMap(n => wanted.map(w => likeness(w, n))));
    const covers = kind === 'front' ? await this.list(system) : null, out: (Found & { rank: number })[] = [];
    for (const [key, names] of covers ?? []) { const s = near([key]); if (s >= .5) for (const name of names) out.push({ label: name, source: 'libretro', rank: -s, url: this.thumb(SOURCES[system][0]!, name) }); }
    if (await this.baseInfo()) for (const e of await this.base(system)) {
      const files = e.i.filter(i => i[0] === kind), s = files.length ? near(e.n) : 0;
      if (s >= .5) for (const [, where, file] of files) out.push({ label: e.t + (LABEL[region(where)] ? ' · ' + LABEL[region(where)] : ''), source: 'LaunchBox', rank: -s, url: 'https://images.launchbox-app.com/' + encodeURIComponent(file) });
    }
    return out.sort((a, b) => a.rank - b.rank).slice(0, 24);
  }

  private async find(game: RetroGame, kind: FoundKind, query?: string): Promise<Found[]> {
    const system = this.system(game), { stem, keys: exact, clean, own } = await this.names(game);
    const covers = kind === 'front' || !query ? await this.list(system) : null, entries = await this.baseInfo() ? await this.base(system) : [];
    let keys = exact;
    const known = (list: string[]) => list.some(k => covers?.has(k)) || entries.some(e => e.n.some(n => list.includes(n)));
    if (!query && !known(exact)) {
      // Nome incompleto: vale só se um único jogo do console começar com ele ou, senão, tiver esse subtítulo.
      const partial = (part: (s: string) => string) => {
        const wanted = new Set([...exact, ...clean, ...part === tail ? clean.map(k => k.replace(/ 3d$/, '')) : []]);
        return [...new Set([...[...covers ?? []].flatMap(([k, [name]]) => wanted.has(part(name)) ? [k] : []),
          ...entries.flatMap(e => wanted.has(part(e.t)) ? [e.n[0]] : [])])];
      };
      if (known(clean)) keys = clean;
      else {
        let names = partial(short);
        if (!names.length) names = partial(tail);
        if (!names.length) {
          // Só as iniciais ("SM3DL"): com número no meio, para não confundir com uma palavra.
          const short = new Set(clean.flatMap(k => k.split(' ')).filter(w => w.length > 3 && /\d/.test(w) && /[a-z].*[a-z]/.test(w)));
          if (short.size) names = [...new Set([...covers?.keys() ?? [], ...entries.map(e => e.n[0])].filter(n => short.has(initials(n))))];
        }
        if (names.length === 1) keys = names;
      }
    }
    const words = query ? norm(query).split(' ').filter(Boolean) : [];
    const fits = (names: string[]) => query ? names.some(n => words.every(w => (' ' + n).includes(' ' + w))) : names.some(n => keys.includes(n));
    const out: (Found & { rank: number })[] = [];
    if (kind === 'front') {
      const hits = !covers ? [] : query ? [...covers].filter(([n]) => fits([n])).flatMap(([, v]) => v) : keys.flatMap(k => covers.get(k) ?? []);
      for (const name of new Set(hits)) out.push({ label: name, source: 'libretro', rank: name === stem || name === safeName(stem) ? -2 : rank(own, region(name)) + (/\((beta|proto|demo|hack|pirate)|\[/i.test(name) ? 10 : 0),
        url: this.thumb(SOURCES[system][0]!, name) });
    }
    for (const e of entries) if (fits(e.n)) for (const [k, where, file] of e.i) if (k === kind) {
      const r = region(where);
      // Mesma região: a miniatura do libretro vem antes, por seguir o nome do arquivo.
      out.push({ label: e.t + (LABEL[r] ? ' · ' + LABEL[r] : ''), source: 'LaunchBox', rank: rank(own, r) + .5, url: 'https://images.launchbox-app.com/' + encodeURIComponent(file) });
    }
    if (!query) out.push(...await this.tdb(game, kind));
    return out.sort((a, b) => a.rank - b.rank);
  }

  /** GameTDB: o endereço sai do código do disco, então o jogo nunca é confundido com outro. */
  private async tdb(game: RetroGame, kind: FoundKind): Promise<(Found & { rank: number })[]> {
    const at = DISC_ID[path.extname(game.path).toLowerCase()];
    if (!['gc', 'wii'].includes(game.system) || game.kind !== 'rom' || at === undefined || kind === 'logo' || kind === 'hero') return [];
    const cut = kind === 'back' || kind === 'spine' ? kind : undefined;
    if (cut && !this.io.crop) return [];
    const id = Buffer.alloc(6);
    try { const f = await fs.open(game.path, 'r'); try { await f.read(id, 0, 6, at); } finally { await f.close(); } } catch { return []; }
    const code = id.toString('latin1');
    if (!/^[A-Z0-9]{6}$/.test(code)) return [];
    return (TDB_REGIONS[code[3]] ?? ['US', 'EN']).map((r, i) => ({ label: `${game.title} · ${LABEL[TDB_NAMES[r] ?? 'eu'] || 'Coreia'}`, source: 'GameTDB' as const, cut,
      rank: (kind === 'front' ? 8 : 6) + i, url: `https://art.gametdb.com/wii/${cut ? 'coverfullHQ' : kind === 'media' ? 'disc' : 'coverHQ'}/${r}/${code}.png` }));
  }

  private thumb = (repo: string, name: string) =>
    `https://raw.githubusercontent.com/libretro-thumbnails/${repo}/master/Named_Boxarts/${encodeURIComponent(name + '.png')}`;

  private async get(url: string, limit: number, ms = 30_000) {
    const res = await this.io.fetch(url, { headers: { 'User-Agent': 'GameModeLauncher' }, redirect: 'error', signal: AbortSignal.timeout(ms) });
    if (!res.ok || !res.body) { await res.body?.cancel(); throw new Error('Resposta indisponível.'); }
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += part.byteLength;
      if (size > limit) throw new Error('Resposta acima do limite.');
      parts.push(part);
    }
    return Buffer.concat(parts, size);
  }

  private async image(url: string, cut?: Found['cut']) {
    let bytes: Buffer = await this.get(url, IMAGE_LIMIT);
    // Capas repetidas são atalhos no repositório: o conteúdo é só o nome do arquivo de destino.
    if (bytes.length < 300 && url.startsWith('https://raw.githubusercontent.com/')) {
      const target = bytes.toString('utf8').trim();
      if (/^[^/\\\x00-\x1f]{1,250}\.png$/.test(target)) bytes = await this.get(url.slice(0, url.lastIndexOf('/') + 1) + encodeURIComponent(target), IMAGE_LIMIT);
    }
    if (cut) {
      const full = imageInfo(bytes);
      if (full.w < full.h * 1.2) throw new Error('Esta imagem não é a capa inteira.');
      // Estojo de DVD aberto: 129,5 mm de verso, 14 mm de lombada e 129,5 mm de frente.
      bytes = cut === 'back' ? this.io.crop!(bytes, 0, .474) : this.io.crop!(bytes, .474, .526);
    }
    const { w, h } = imageInfo(bytes);
    if (this.io.shrink && (Math.max(w, h) > 1600 || bytes.length > 1.5e6)) {
      const small = this.io.shrink(bytes, w, h);
      if (small.length && small.length < bytes.length) bytes = small;
    }
    return bytes;
  }

  /** Nomes de capa do console: comparável → nomes reais. Cópia local por 30 dias. */
  private list(system: string) {
    let known = this.lists.get(system);
    if (!known) {
      known = this.readList(system).catch(() => { this.lists.delete(system); return null; });
      this.lists.set(system, known);
    }
    return known;
  }

  private async readList(system: string) {
    const repo = SOURCES[system]?.[0];
    if (!repo) return null;
    const file = path.join(this.root, 'capas-' + system + '.json');
    const saved = await readLimited(file, 8e6).then(b => JSON.parse(b.toString()) as { at: number; names: string[] }).catch(() => undefined);
    let names = saved?.names;
    if (!saved || Date.now() - saved.at > 30 * DAY) try {
      const data = JSON.parse((await this.get(`https://api.github.com/repos/libretro-thumbnails/${repo}/git/trees/master:Named_Boxarts`, 30e6)).toString()) as { tree?: { path?: unknown }[] };
      const next = (data.tree ?? []).flatMap(e => typeof e.path === 'string' && /^[^/\\\x00-\x1f]{1,250}\.png$/.test(e.path) ? [e.path.slice(0, -4)] : []);
      if (!next.length) throw new Error('Lista vazia.');
      names = next;
      await this.write(file, { at: Date.now(), names });
    } catch (e) { if (!names) throw e; }
    const map = new Map<string, string[]>();
    for (const name of names!) {
      const key = norm(bare(name));
      const list = map.get(key);
      if (list) list.push(name); else map.set(key, [name]);
    }
    return map;
  }

  private async write(file: string, data: unknown) {
    await fs.mkdir(this.root, { recursive: true });
    const tmp = path.join(this.root, randomUUID() + '.tmp');
    try { await fs.writeFile(tmp, JSON.stringify(data), { flag: 'wx' }); await fs.rename(tmp, file); }
    finally { await fs.unlink(tmp).catch(() => {}); }
  }

  private base(system: string) {
    let known = this.bases.get(system);
    if (!known) {
      known = readLimited(path.join(this.root, 'base-' + system + '.json'), 60e6).then(b => JSON.parse(b.toString()) as Entry[]).catch(() => []);
      this.bases.set(system, known);
      // Dois consoles na memória bastam para a busca em lote e para o seletor.
      if (this.bases.size > 2) this.bases.delete(this.bases.keys().next().value!);
    }
    return known;
  }

  private arcadeNames?: Promise<Record<string, string>>;
  private arcade() {
    return this.arcadeNames ??= readLimited(path.join(this.root, 'base-mame.json'), 20e6).then(b => JSON.parse(b.toString()) as Record<string, string>)
      .catch((): Record<string, string> => { this.arcadeNames = undefined; return {}; });
  }

  private async buildBase() {
    await fs.mkdir(this.root, { recursive: true });
    const file = path.join(this.root, 'base.zip');
    const step = (ratio: number) => { this.state = { ...this.state, phase: 'base', total: 100, done: Math.floor(ratio * 100) }; };
    step(0);
    try {
      const res = await this.io.fetch(BASE, { headers: { 'User-Agent': 'GameModeLauncher' }, redirect: 'error', signal: AbortSignal.timeout(30 * 60_000) });
      if (!res.ok || !res.body) { await res.body?.cancel(); throw new Error(res.status >= 500 || res.status === 429 ? OFFLINE : 'Resposta indisponível.'); }
      const expected = Number(res.headers.get('content-length')) || 115e6;
      const out = await fs.open(file, 'w');
      try {
        let size = 0;
        for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
          if (this.stop) throw new Error('Busca interrompida.');
          size += part.byteLength;
          if (size > 400e6) throw new Error('Resposta acima do limite.');
          await out.write(part);
          step(Math.min(1, size / expected) * .85);
        }
      } finally { await out.close(); }
      const zip = await zipEntries(file), data = zip.get('Metadata.xml'), mame = zip.get('Mame.xml');
      if (!data) throw new Error('Base em formato inesperado.');
      const systems = new Map(Object.entries(SOURCES).map(([id, [, platform]]) => [platform, id]));
      const games = new Map<string, Entry>(), found = new Map<string, Entry[]>(), windows = new Map<string, PcEntry>();
      await blocks(file, data, ['Game', 'GameAlternateName', 'GameImage'], (name, block) => {
        const id = field(block, 'DatabaseID');
        if (name === 'Game') {
          const platform = field(block, 'Platform'), system = systems.get(platform), title = field(block, 'Name');
          if (platform === 'Windows' && id && title) {
            const steam = Number(field(block, 'SteamAppId'));
            windows.set(id, { s: Number.isInteger(steam) && steam > 0 && steam <= 0xffffffff ? steam : 0, t: title.slice(0, 160), n: [norm(bare(title))], i: [] });
          }
          if (!system || !id || !title) return;
          const entry: Entry = { t: title.slice(0, 160), n: [norm(bare(title))], i: [] };
          games.set(id, entry);
          const list = found.get(system);
          if (list) list.push(entry); else found.set(system, [entry]);
          return;
        }
        const pc = windows.get(id);
        if (pc) {
          const image = field(block, 'FileName'), type = field(block, 'Type');
          if (name === 'GameAlternateName') { const other = norm(bare(field(block, 'AlternateName'))); if (other && pc.n.length < 12 && !pc.n.includes(other)) pc.n.push(other); }
          else if (!/^[\w-]{1,80}\.(png|jpe?g|webp)$/i.test(image)) return;
          else if (type === 'Fanart - Background' && pc.i.length < 10) pc.i.push(image);
          else if (type === 'Box - Front') pc.c ??= image;
          return;
        }
        const entry = games.get(id);
        if (!entry) return;
        if (name === 'GameAlternateName') {
          const other = norm(bare(field(block, 'AlternateName')));
          if (other && entry.n.length < 24 && !entry.n.includes(other)) entry.n.push(other);
          return;
        }
        const kind = TYPES[field(block, 'Type')], image = field(block, 'FileName');
        // Algumas de cada tipo bastam para escolher sem inchar a base.
        if (kind && /^[\w-]{1,80}\.(png|jpe?g|webp)$/i.test(image) && entry.i.filter(i => i[0] === kind).length < 12)
          entry.i.push([kind, field(block, 'Region').slice(0, 40), image]);
      }, r => step(.85 + r * .13), () => this.stop);
      if (!games.size) throw new Error('Base em formato inesperado.');
      const arcade: Record<string, string> = {};
      if (mame) await blocks(file, mame, ['MameFile'], (_, block) => {
        const key = field(block, 'FileName').toLowerCase();
        if (/^[a-z0-9_]{1,32}$/.test(key)) arcade[key] = field(block, 'Name').slice(0, 160);
      }, () => {}, () => this.stop);
      for (const [system, list] of found) await this.write(path.join(this.root, 'base-' + system + '.json'), list.filter(e => e.i.length));
      await this.write(path.join(this.root, 'base-mame.json'), arcade);
      await this.write(path.join(this.root, 'base-pc.json'), [...windows.values()].filter(e => e.i.length || e.c));
      this.pc = undefined;
      await this.write(path.join(this.root, 'base.json'), { v: VERSION, at: Date.now() });
      this.bases.clear();
      this.arcadeNames = undefined;
    } finally { await fs.unlink(file).catch(() => {}); }
  }

  // ---- escolha à mão ----

  private game(id: unknown) {
    const game = this.io.catalog.retro.games.find(g => g.id === id);
    if (!game) throw new Error('Jogo retrô inválido.');
    return game;
  }

  async options(id: unknown, kind: unknown, query?: unknown): Promise<BoxArtOptions> {
    const game = this.game(id);
    if (!FOUND_KINDS.includes(kind as FoundKind)) throw new Error('Tipo de arte inválido.');
    if (query !== undefined && (typeof query !== 'string' || query.length > 200)) throw new Error('Busca inválida.');
    const base = !!await this.baseInfo();
    if (!SOURCES[this.system(game)]) return { items: [], base, title: '', message: 'Este console não tem busca de artes.' };
    const words = query?.trim() || undefined, title = words ?? cleanName(displayTitle(this.io.catalog.retro, game), this.system(game));
    let all = (await this.find(game, kind as FoundKind, words)).slice(0, 48), similar = false;
    if (!all.length) { all = await this.similar(game, kind as FoundKind, words); similar = all.length > 0; }
    // Os endereços do GameTDB são montados: só aparece o que existe mesmo.
    const ready = new Map<Found, Buffer>();
    await Promise.all(all.filter(f => f.source === 'GameTDB').map(async f => { const b = await this.image(f.url, f.cut).catch(() => null); if (b) ready.set(f, b); }));
    const found = all.filter(f => f.source !== 'GameTDB' || ready.has(f));
    const items = found.map(f => {
      const token = randomUUID();
      this.tokens.set(token, { id: game.id, kind: kind as FoundKind, url: f.url, cut: f.cut, ...(ready.has(f) ? { bytes: Promise.resolve(ready.get(f)!) } : {}) });
      return { token, label: f.label, source: f.source };
    });
    while (this.tokens.size > 200) this.tokens.delete(this.tokens.keys().next().value!);
    const offline = kind === 'front' && SOURCES[this.system(game)][0] && !await this.list(this.system(game));
    return { items, base, title, similar: similar && items.length > 0 || undefined, message: items.length ? undefined : offline ? 'Não foi possível consultar as capas agora. Confira a conexão.' :
      !base && kind !== 'front' ? 'Verso, lombada, disco, logo e fundo vêm de uma base que ainda não foi baixada neste PC. Baixe uma vez e ela vale para todos os jogos.' : undefined };
  }

  private preview(token: string) {
    const item = this.tokens.get(token);
    if (!item) return undefined;
    item.bytes ??= this.image(item.url, item.cut).catch(e => { item.bytes = undefined; throw e; });
    return item.bytes;
  }

  async pick(id: unknown, kind: unknown, token: unknown) {
    const item = typeof token === 'string' ? this.tokens.get(token) : undefined;
    if (!item || item.id !== id || item.kind !== kind) throw new Error('A lista mudou. Abra a busca de novo.');
    await this.io.art.foundArt(item.id, item.kind, await this.preview(token as string)!, 'manual');
  }

  async serve(url: URL) {
    if (url.hostname !== 'boxart') return null;
    try {
      const bytes = await this.preview(url.pathname.slice(1));
      if (!bytes) return new Response(null, { status: 404 });
      const { kind } = imageInfo(bytes);
      return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': 'image/' + (kind === 'jpg' ? 'jpeg' : kind), 'Cache-Control': 'no-store' } });
    } catch { return new Response(null, { status: 404 }); }
  }
}
