import { dialog, type BrowserWindow } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { noLinks } from './realPath';
import { imageKind } from './avatar';
import type { CatalogStore } from './catalog';
import { ART_KINDS, gameKey, validMetaValue, type ArtKind, type ArtRef, type RetroGame, type RetroMeta, type SystemConfig } from '../shared/retro';

export const IMAGE_LIMIT = 12 * 1024 ** 2;
const XML_LIMIT = 20 * 1024 ** 2;

// Os nomes são os do layout ES-DE. Uma textura completa ocupa o tipo full.
const ES_DIRS: Partial<Record<ArtKind, string>> = {
  front: 'covers', back: 'backcovers', full: '3dboxes', media: 'physicalmedia',
  logo: 'marquees', hero: 'fanart', shot: 'screenshots',
};
const XML_ART: Record<string, ArtKind> = { image: 'front', thumbnail: 'front', marquee: 'logo',
  fanart: 'hero', screenshot: 'shot', boxback: 'back', boxspine: 'spine', physicalmedia: 'media' };
const XML_META = { name: 'title', desc: 'desc', releasedate: 'year', developer: 'dev',
  publisher: 'pub', genre: 'genre', players: 'players', rating: 'rating' } as const;
const EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'];

export async function readLimited(file: string, limit: number) {
  const handle = await fs.open(file, 'r');
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > limit) throw new Error('Arquivo inválido ou maior que o limite.');
    // Limita a leitura mesmo se o arquivo crescer depois do stat.
    const bytes = Buffer.alloc(info.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset > info.size) throw new Error('O arquivo mudou durante a leitura.');
    return bytes.subarray(0, offset);
  } finally { await handle.close(); }
}

// Lê apenas os cabeçalhos PNG, JPEG e WebP. Nenhum pixel é decodificado.
export function imageInfo(b: Buffer) {
  const kind = imageKind(b);
  let w = 0, h = 0;
  if (kind === 'png' && b.length >= 33 && b.readUInt32BE(4) === 0x0d0a1a0a &&
      b.readUInt32BE(8) === 13 && b.toString('ascii', 12, 16) === 'IHDR') {
    w = b.readUInt32BE(16); h = b.readUInt32BE(20);
  } else if (kind === 'jpg') {
    for (let i = 2; i + 3 < b.length && b[i++] === 255;) {
      while (b[i] === 255) i++;
      const tag = b[i++];
      if (tag === 0xda || tag === 0xd9 || i + 2 > b.length) break;
      const len = b.readUInt16BE(i);
      if (len < 2 || i + len > b.length) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(tag) && len >= 8) {
        h = b.readUInt16BE(i + 3); w = b.readUInt16BE(i + 5); break;
      }
      i += len;
    }
  } else if (kind === 'webp' && b.length >= 30 && b.readUInt32LE(4) === b.length - 8) {
    const chunk = b.toString('ascii', 12, 16), len = b.readUInt32LE(16);
    if (len <= b.length - 20) {
      if (chunk === 'VP8X' && len === 10) { w = 1 + b.readUIntLE(24, 3); h = 1 + b.readUIntLE(27, 3); }
      if (chunk === 'VP8L' && len >= 5 && b[20] === 0x2f) {
        const bits = b.readUInt32LE(21); w = 1 + (bits & 0x3fff); h = 1 + ((bits >>> 14) & 0x3fff);
      }
      if (chunk === 'VP8 ' && len >= 10 && b.readUIntLE(23, 3) === 0x2a019d) {
        w = b.readUInt16LE(26) & 0x3fff; h = b.readUInt16LE(28) & 0x3fff;
      }
    }
  }
  if (!kind || kind === 'gif' || !w || !h || w > 16384 || h > 16384 || w * h > 64 * 1024 ** 2)
    throw new Error('Use uma imagem PNG, JPG ou WEBP válida, com até 64 megapixels.');
  return { kind, w, h };
}

function decodeXml(s: string) {
  return s.replace(/&(amp|lt|gt|quot|apos|#\d{1,7}|#x[0-9a-fA-F]{1,6});/g, (_, token: string) => {
    if (token.startsWith('#')) {
      const n = token.startsWith('#x') ? parseInt(token.slice(2), 16) : Number(token.slice(1));
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
    }
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[token];
  });
}

type XmlGame = Record<string, string>;

// Aceita somente gameList/game e seus campos de texto. Não há DTD, entidades externas nem recursão.
export function parseGameList(xml: string): XmlGame[] {
  if (Buffer.byteLength(xml) > XML_LIMIT) throw new Error('Lista de jogos maior que 20 MB.');
  const out: XmlGame[] = [], stack: string[] = [];
  let game: XmlGame | undefined, value = '', root = false;
  const tokens = /<!--[\s\S]*?-->|<\?xml\s[^?]*\?>|<!\[CDATA\[[\s\S]*?\]\]>|<\/?[A-Za-z][\w-]*\s*\/?>|[^<]+|</gy;
  let m: RegExpExecArray | null;
  let end = 0;
  while ((m = tokens.exec(xml))) {
    const token = m[0];
    end = tokens.lastIndex;
    if (token.startsWith('<!--') || (!root && token.startsWith('<?xml'))) continue;
    if (token.startsWith('<![CDATA[') || !token.startsWith('<')) {
      if (stack.length === 3) value += token.startsWith('<![CDATA[') ? token.slice(9, -3) : decodeXml(token);
      else if (token.trim()) throw new Error('Texto fora de um campo da lista.');
      continue;
    }
    const tag = /^<(\/?)([A-Za-z][\w-]*)\s*(\/?)>$/.exec(token);
    if (!tag) throw new Error('Marcação XML não suportada.');
    const [, close, name, empty] = tag;
    if (close) {
      if (stack.pop() !== name) throw new Error('Lista XML incompleta.');
      if (stack.length === 2 && game && !Object.hasOwn(game, name)) game[name] = value.trim();
      if (stack.length === 1 && game) { out.push(game); game = undefined; }
    } else {
      if (stack.length === 0 && (root || name !== 'gameList')) throw new Error('Raiz XML inválida.');
      if (stack.length >= 3 || (stack.length === 1 && name !== 'game' && name !== 'folder'))
        throw new Error('Aninhamento XML não suportado.');
      if (stack.length === 0) root = true;
      if (stack.length === 1 && name === 'game') game = Object.create(null) as XmlGame;
      value = '';
      if (empty) { if (name === 'game') game = undefined; }
      else stack.push(name);
    }
  }
  if (!root || stack.length || end !== xml.length) throw new Error('Lista XML incompleta.');
  return out;
}

// Restringe referências XML à pasta de origem, inclusive quando há junctions ou links.
export function inside(root: string, candidate: string) {
  const relative = path.relative(root, candidate);
  return relative !== '' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

async function within(root: string, candidate: string) {
  if (!inside(root, candidate)) return null;
  const file = await fs.realpath(candidate).catch(() => null);
  return file && inside(root, file) ? file : null;
}

function xmlPath(root: string, relative: string) {
  if (!relative || path.isAbsolute(relative) || /[:\x00-\x1f]/.test(relative)) return null;
  const file = path.resolve(root, relative);
  return inside(root, file) ? file : null;
}

function xmlMeta(entry: XmlGame): RetroMeta {
  const out: RetroMeta = { source: 'local', locked: [] };
  for (const [name, field] of Object.entries(XML_META)) {
    const raw = entry[name];
    if (!raw) continue;
    const value = field === 'year' ? Number(/^\d{4}/.exec(raw)?.[0])
      : field === 'rating' ? Number(raw) * 5 : raw;
    if (validMetaValue(field, value)) Object.assign(out, { [field]: value });
  }
  return out;
}

export class RetroArtStore {
  private queue = Promise.resolve();
  // Carimbo (fontes + arte atual) por jogo, gravado em retroart/seen.json: abrir o launcher não relê nem regrava
  // todas as imagens de novo. Só o que mudou desde a última leitura é copiado.
  private seen = new Map<string, string>();
  private seenLoaded?: Promise<void>;
  private seenDirty = false;
  private lists = new Map<string, { stamp: string; entries: Map<string, XmlGame> }>();

  constructor(private catalog: CatalogStore, private root: string) {}

  // Uma fila para importação e manutenção evita corrida com Restaurar automática.
  private enqueue<T>(work: () => Promise<T>) {
    const next = this.queue.then(work);
    this.queue = next.then(() => {}, () => {});
    return next;
  }

  private loadSeen() {
    return this.seenLoaded ??= readLimited(path.join(this.root, 'seen.json'), 8 * 1024 ** 2).then(b => {
      const data = JSON.parse(b.toString('utf8'));
      if (data && typeof data === 'object' && !Array.isArray(data))
        for (const [id, stamp] of Object.entries(data)) if (gameKey(id) && typeof stamp === 'string') this.seen.set(id, stamp);
    }).catch(() => {});
  }

  private async saveSeen() {
    if (!this.seenDirty) return;
    this.seenDirty = false;
    await fs.mkdir(this.root, { recursive: true });
    const tmp = path.join(this.root, randomUUID() + '.tmp');
    try {
      await fs.writeFile(tmp, JSON.stringify(Object.fromEntries(this.seen)), { flag: 'wx' });
      await fs.rename(tmp, path.join(this.root, 'seen.json'));
    } catch { this.seenDirty = true; } finally { await fs.unlink(tmp).catch(() => {}); }
  }

  private forget(id: string) {
    if (this.seen.delete(id)) this.seenDirty = true;
  }

  private game(id: unknown) {
    const game = this.catalog.retro.games.find(g => g.id === id);
    if (!game) throw new Error('Jogo retrô inválido.');
    return game;
  }

  private async folder(id: string) {
    const dir = path.join(this.root, id);
    await fs.mkdir(dir, { recursive: true });
    // O diretório das cópias não pode redirecionar operações para arquivos do usuário.
    if (!await noLinks(dir)) throw new Error('Pasta de arte inválida.');
    return dir;
  }

  private async copy(id: string, kind: ArtKind, source: string, locked: boolean): Promise<ArtRef> {
    const bytes = await readLimited(source, IMAGE_LIMIT);
    return this.writeImage(id, kind, bytes, locked ? 'manual' : 'local');
  }

  private async writeImage(id: string, kind: ArtKind, bytes: Buffer, source: ArtRef['source']): Promise<ArtRef> {
    const locked = source === 'manual';
    const { kind: ext, w, h } = imageInfo(bytes);
    const hash = createHash('sha1').update(bytes).digest('hex').slice(0, 16);
    const file = kind + '-' + hash + '.' + ext;
    const dir = await this.folder(id);
    const dest = path.join(dir, file);
    // O nome leva o hash do conteúdo: se já existe, é a mesma imagem e não precisa regravar.
    if (await fs.lstat(dest).then(s => s.isFile(), () => false)) return { file, w, h, source, locked };
    const tmp = path.join(dir, randomUUID() + '.tmp');
    try {
      await fs.writeFile(tmp, bytes, { flag: 'wx', flush: true });
      await fs.rename(tmp, dest);
    } finally { await fs.unlink(tmp).catch(() => {}); }
    return { file, w, h, source, locked };
  }

  // A importação remota compartilha a fila, verifica os bloqueios e conserva a arte própria do port.
  screenArt(id: string, kind: ArtKind, bytes: Buffer) {
    return this.enqueue(async () => {
      const game = this.game(id);
      const current = this.catalog.retro.art?.[id]?.[kind];
      if (current?.locked || this.catalog.retro.artHidden?.[id]?.includes(kind) ||
          (game.kind !== 'rom' && current?.source === 'local')) return;
      const ref = await this.writeImage(id, kind, bytes, 'screenscraper');
      if (ref.file !== current?.file || ref.source !== current.source) await this.replace(id, kind, ref, false);
    });
  }

  /** Imagem do motor de artes. A automática só ocupa um lugar vazio; a escolhida à mão vence tudo e fica travada. */
  foundArt(id: string, kind: ArtKind, bytes: Buffer, source: 'auto' | 'manual') {
    return this.enqueue(async () => {
      const game = this.game(id);
      if (source === 'auto' && (this.catalog.retro.art?.[id]?.[kind] || kind === 'front' && game.cover ||
          this.catalog.retro.artHidden?.[id]?.includes(kind))) return false;
      await this.replace(id, kind, await this.writeImage(id, kind, bytes, source), false);
      return true;
    });
  }

  async serve(url: URL) {
    if (url.hostname !== 'retroart') return null;
    const [, id, type, extra] = url.pathname.split('/');
    if (!gameKey(id) || extra !== undefined || !ART_KINDS.includes(type as ArtKind)) return new Response(null, { status: 404 });
    const ref = this.catalog.retro.art?.[id]?.[type as ArtKind];
    if (!ref) return new Response(null, { status: 404 });
    try {
      const dir = path.join(this.root, id);
      const file = path.join(dir, ref.file);
      if (!await noLinks(file)) throw new Error();
      const bytes = await readLimited(file, IMAGE_LIMIT);
      const { kind } = imageInfo(bytes);
      return new Response(new Uint8Array(bytes), { headers: {
        'Content-Type': 'image/' + (kind === 'jpg' ? 'jpeg' : kind),
        'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache',
      } });
    } catch { return new Response(null, { status: 404 }); }
  }

  async choose(win: BrowserWindow, id: unknown, type: unknown, fixture?: string) {
    const game = this.game(id);
    if (!ART_KINDS.includes(type as ArtKind)) throw new Error('Tipo de arte inválido.');
    const result = fixture ? { filePaths: [fixture], canceled: false } : await dialog.showOpenDialog(win, {
      title: 'Escolher imagem', properties: ['openFile'], filters: [{ name: 'Imagens', extensions: EXTENSIONS.map(e => e.slice(1)) }],
    });
    if (result.canceled || !result.filePaths[0]) return;
    return this.enqueue(async () => {
      const kind = type as ArtKind;
      const ref = await this.copy(game.id, kind, result.filePaths[0], true);
      await this.replace(game.id, kind, ref, false);
    });
  }

  // Remover mantém a ausência como escolha manual; restaurar libera o slot e roda a descoberta.
  edit(id: unknown, type: unknown, restore: boolean) {
    const game = this.game(id);
    if (!ART_KINDS.includes(type as ArtKind)) throw new Error('Tipo de arte inválido.');
    return this.enqueue(async () => {
      await this.loadSeen();
      await this.replace(game.id, type as ArtKind, undefined, !restore);
      this.forget(game.id);
      if (restore && !game.missing) {
        const games = this.catalog.retro.games.filter(g => g.system === game.system);
        await this.refreshGame(game, this.catalog.retroSystem(game.system), this.uniqueStem(games, game));
      }
      await this.saveSeen();
    });
  }

  private async replace(id: string, kind: ArtKind, ref: ArtRef | undefined, hidden: boolean) {
    const before = this.catalog.retro.art?.[id]?.[kind];
    await this.catalog.patchRetroArt(id, kind, ref, hidden);
    if (before && before.file !== ref?.file) {
      const file = path.join(this.root, id, before.file);
      if (await noLinks(file).catch(() => false)) await fs.unlink(file).catch(() => {});
    }
  }

  private uniqueStem(games: RetroGame[], game: RetroGame) {
    const stem = path.parse(game.path).name.toLowerCase();
    return !games.some(g => g.id !== game.id && path.parse(g.path).name.toLowerCase() === stem);
  }

  scan(games: RetroGame[], config: SystemConfig) {
    return this.enqueue(async () => {
      await this.loadSeen();
      const counts = new Map<string, number>();
      for (const game of games) {
        const key = path.parse(game.path).name.toLowerCase();
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      for (const game of games) if (!game.missing) {
        const unique = counts.get(path.parse(game.path).name.toLowerCase()) === 1;
        await this.refreshGame(game, config, unique).catch(() => {});
      }
      await this.saveSeen();
    });
  }

  private async list(root: string) {
    const file = await within(root, path.join(root, 'gamelist.xml'));
    const info = file && await fs.stat(file).catch(() => null);
    if (!file || !info) return new Map<string, XmlGame>();
    const stamp = info.mtimeMs + ':' + info.size;
    const known = this.lists.get(file);
    if (known?.stamp === stamp) return known.entries;
    const entries = new Map<string, XmlGame>();
    const list = await readLimited(file, XML_LIMIT).then(b => parseGameList(b.toString('utf8').replace(/^\uFEFF/, ''))).catch(() => []);
    // Indexar o caminho evita varrer o XML inteiro para cada ROM.
    for (const entry of list) {
      const target = xmlPath(root, entry.path)?.toLowerCase();
      if (target && !entries.has(target)) entries.set(target, entry);
    }
    this.lists.set(file, { stamp, entries });
    return entries;
  }

  private async refreshGame(game: RetroGame, config: SystemConfig, unique: boolean) {
    // Apenas caminhos explícitos do gamelist ou a convenção local do mesmo basename.
    const rom = await fs.realpath(game.path);
    const roots = [...new Set([path.dirname(rom), ...config.dirs, config.artDir].filter((d): d is string => !!d))];
    const artDir = config.artDir && await fs.realpath(config.artDir).catch(() => null);
    const name = path.parse(rom).name;
    const sources = new Map<ArtKind, string>();
    let meta: RetroMeta | undefined;
    for (const dir of roots) {
      const root = await fs.realpath(dir).catch(() => null);
      if (!root) continue;
      const list = await this.list(root);
      let entry = list.get(rom.toLowerCase());
      // Uma lista ao lado da mídia pode usar caminhos relativos à raiz configurada das ROMs.
      if (!entry && root === artDir && unique && list.size) {
        for (const dir of config.dirs) {
          const base = await fs.realpath(dir).catch(() => null);
          if (!base || !inside(base, rom)) continue;
          const key = path.join(root, path.relative(base, rom)).toLowerCase();
          entry = list.get(key);
          if (entry) break;
        }
      }
      if (!entry) continue;
      meta ??= xmlMeta(entry);
      for (const [field, kind] of Object.entries(XML_ART)) {
        const guessed = xmlPath(root, entry[field]);
        const file = guessed && await within(root, guessed);
        if (file && !sources.has(kind)) sources.set(kind, file);
      }
    }
    // Um nome repetido no mesmo console exige referência explícita pelo gamelist ou seleção manual.
    if (artDir && unique) for (const kind of ART_KINDS) {
      const sub = ES_DIRS[kind];
      if (!sub || sources.has(kind)) continue;
      for (const ext of EXTENSIONS) {
        const file = await within(artDir, path.join(artDir, sub, name + ext));
        if (file) { sources.set(kind, file); break; }
      }
    }
    if (!sources.has('front') && game.cover && path.parse(game.cover).name.toLowerCase() === name.toLowerCase()) {
      const file = await within(path.dirname(rom), await fs.realpath(game.cover).catch(() => game.cover!));
      if (file) sources.set('front', file);
    }
    const fileStamps = await Promise.all([...sources].map(async ([kind, file]) => {
      const stat = await fs.stat(file).catch(() => null);
      return [kind, file, stat?.mtimeMs, stat?.size];
    }));
    // A arte atual entra no carimbo: se o catálogo voltar de um backup sem as cópias, a leitura refaz tudo.
    const stampOf = () => JSON.stringify([unique, meta, fileStamps, this.catalog.retro.art?.[game.id] ?? null, this.catalog.retro.artHidden?.[game.id] ?? null]);
    if (this.seen.get(game.id) === stampOf()) return;
    for (const kind of ART_KINDS) {
      const current = this.catalog.retro.art?.[game.id]?.[kind];
      if (current?.locked || this.catalog.retro.artHidden?.[game.id]?.includes(kind)) continue;
      const file = sources.get(kind);
      if (file) {
        const ref = await this.copy(game.id, kind, file, false).catch(() => undefined);
        if (ref && ref.file !== current?.file) await this.replace(game.id, kind, ref, false);
      }
    }
    if (meta && this.catalog.retro.meta?.[game.id]?.source !== 'screenscraper' && Object.keys(meta).length > 2) await this.catalog.mergeLocalRetroMeta(game.id, meta);
    this.seen.set(game.id, stampOf());
    this.seenDirty = true;
  }
}
