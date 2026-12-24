// Revistas, guias de estratégia e manuais do Internet Archive (v1.4).
//
// A busca, os filtros de itens abertos e a lista de coleções de manuais por console vêm do BoxShelf (main/archive.js e
// main/manualcoll.js, https://github.com/sassiestrhihno/boxshelf-source, GPL-3.0). Só entram itens públicos: os de
// empréstimo ou de acesso restrito ficam fora da busca e são conferidos de novo antes de baixar.
//
// As páginas chegam uma a uma, em JPG, para uma pasta do perfil. Nada vem junto com o launcher.
import { romStem } from './wiiu';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { bare, norm } from './boxArt';
import type { CatalogStore } from './catalog';
import { imageInfo, readLimited } from './retroArt';
import { MANUAL_LIMIT, MAX_PAGES } from './retroManual';
import { displayTitle } from '../shared/retro';
import { validReading, type ReadingItem, type ReadingKind, type ReadingResult, type ReadingResults, type ReadingStart, type ReadingStatus } from '../shared/reading';

const OPEN = 'mediatype:texts AND NOT access-restricted-item:true AND NOT collection:(inlibrary OR printdisabled OR lendinglibrary)';
const HINT: Record<ReadingKind, string> = {
  magazine: '(subject:(magazine OR magazines OR revista OR revistas OR periodicals) OR collection:(magazine_rack OR gamemagazines OR videogamemagazines OR computermagazines) OR title:(magazine OR issue OR revista OR edição))',
  guide: '(title:(guide OR guia OR detonado OR walkthrough) OR subject:(guide OR strategy OR walkthrough OR detonado) OR collection:(strategyguides))',
  manual: '(title:(manual OR instruction OR booklet) OR subject:(manual OR manuals) OR collection:(manuals OR consolemanuals))',
};
// Um envio por console, com centenas de manuais nomeados como as ROMs.
const MANUALS: Record<string, string[]> = {
  nes: ['NESManuals'], snes: ['SNESManuals'], n64: ['Nintendo64Manuals_201812'], gc: ['NintendoGameCubeManuals'], wii: ['wii-manuals_202508'],
  gb: ['NintendoGameBoyManuals'], gbc: ['NintendoGameBoyColorManuals'], gba: ['NintendoGameBoyAdvanceManuals'], n3ds: ['Nintendo3DSManuals'],
  ps1: ['SonyPlaystationManuals'], ps2: ['SonyPlaystation2Manuals_201812', 'Ps2-game-manual'], psp: ['SonyPSPManuals'], x360: ['xbox-360-manuals'],
  md: ['SEGAGenesisMegaDriveManuals'], sms: ['SEGAMasterSystemManuals'], dc: ['SEGADreamcastManuals_201812'], saturn: ['SEGASaturnManuals_201812'], pce: ['NECTurboGrafx-16Manuals'],
};
const ROWS = 24, DAY = 864e5;
const ID = /^[\w.-]{1,120}$/;

/** Uma digitalização dentro de um item: `stem` é o nome do arquivo sem extensão. */
interface Scan { stem: string; pages: number }
interface Entry { item: string; title: string; kind: ReadingKind; game?: string; scan?: Scan; at: number }
interface Job { id: string; item: string; scan: Scan; title: string; kind: ReadingKind; game?: string }

export interface ReadingSources {
  catalog: CatalogStore;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  playing: () => boolean;
  changed: () => void;
  trash: (dir: string) => Promise<void>;
  /** Intervalo entre tentativas (ms). */
  pause?: number;
}

const wait = (ms: number) => new Promise(r => setTimeout(r, ms).unref());
const text = (v: unknown) => (Array.isArray(v) ? v[0] : v) as unknown;
const clean = (s: string) => s.replace(/[\x00-\x1f]/g, ' ').replace(/_/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);

export class Reading {
  private tokens = new Map<string, Entry>();
  private queue: Job[] = [];
  private run?: Promise<void>;
  private stop?: AbortController;
  private state: ReadingStatus = { done: 0, total: 0, waiting: 0 };
  private items?: Promise<ReadingItem[]>;
  private writes: Promise<unknown> = Promise.resolve();
  private covers = new Map<string, Promise<Buffer>>();

  constructor(private root: string, private io: ReadingSources) {}

  // ---- o que já foi baixado ----

  list() {
    return this.items ??= readLimited(path.join(this.root, 'index.json'), 2e6)
      .then(b => { const data = JSON.parse(b.toString()) as unknown; return Array.isArray(data) ? data.filter(validReading) : []; }).catch(() => []);
  }

  private edit(change: (items: ReadingItem[]) => ReadingItem[]) {
    const next = this.writes.then(async () => {
      const items = change(await this.list());
      await this.write(path.join(this.root, 'index.json'), items);
      this.items = Promise.resolve(items);
    });
    this.writes = next.catch(() => {});
    return next;
  }

  private async write(file: string, data: unknown) {
    await fs.mkdir(this.root, { recursive: true });
    const tmp = path.join(this.root, randomUUID() + '.tmp');
    try { await fs.writeFile(tmp, JSON.stringify(data), { flag: 'wx' }); await fs.rename(tmp, file); }
    finally { await fs.unlink(tmp).catch(() => {}); }
  }

  private async item(id: unknown) {
    const item = (await this.list()).find(i => i.id === id);
    if (!item) throw new Error('Publicação não encontrada.');
    return item;
  }

  async page(id: unknown, page: unknown) {
    const item = await this.item(id);
    if (!Number.isInteger(page) || (page as number) < 0 || (page as number) >= item.pages) throw new Error('Página inválida.');
    await this.edit(items => items.map(i => i.id === item.id ? { ...i, page: page as number } : i));
  }

  /** Vai para a Lixeira, com as páginas. */
  async remove(id: unknown) {
    const item = await this.item(id);
    await this.io.trash(path.join(this.root, item.id));
    await this.edit(items => items.filter(i => i.id !== item.id));
    this.io.changed();
  }

  // ---- rede ----

  /** Só archive.org e seus servidores de arquivos, com cada redirecionamento conferido. */
  private async get(url: string, limit: number, signal?: AbortSignal) {
    for (let attempt = 0; ; attempt++) {
      let target = url, res: Response | undefined;
      for (let hop = 0; hop < 5; hop++) {
        const { protocol, hostname } = new URL(target);
        if (protocol !== 'https:' || hostname !== 'archive.org' && !hostname.endsWith('.archive.org')) throw new Error('Endereço inesperado.');
        const timeout = AbortSignal.timeout(60_000);
        res = await this.io.fetch(target, { headers: { 'User-Agent': 'GameModeLauncher' }, redirect: 'manual', signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
        const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
        if (!next) break;
        await res.body?.cancel();
        target = new URL(next, target).href;
      }
      if (res?.ok && res.body) {
        const parts: Uint8Array[] = [];
        let size = 0;
        for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
          size += part.byteLength;
          if (size > limit) throw new Error('Resposta acima do limite.');
          parts.push(part);
        }
        return Buffer.concat(parts, size);
      }
      await res?.body?.cancel();
      // O servidor pede calma com 429 e 503.
      if (attempt >= 3 || !res || ![429, 500, 502, 503, 504].includes(res.status)) throw new Error('Resposta indisponível.');
      await wait((this.io.pause ?? 2000) * 2 ** attempt);
      signal?.throwIfAborted();
    }
  }

  private pageUrl = (item: string, stem: string, n: number, width: number) =>
    `https://archive.org/download/${item}/${stem ? stem.split('/').map(encodeURIComponent).join('/') + '/' : ''}page/n${n}_w${width}.jpg`;

  private token(entry: Omit<Entry, 'at'>, owned: Set<string>): ReadingResult {
    const token = randomUUID();
    this.tokens.set(token, { ...entry, at: Date.now() });
    while (this.tokens.size > 600) this.tokens.delete(this.tokens.keys().next().value!);
    return { token, title: entry.title, pages: entry.scan?.pages, owned: owned.has(this.key(entry.item, entry.scan?.stem)) || undefined };
  }

  /** Mesma publicação, mesmo id: baixar de novo não duplica. */
  private key(item: string, stem?: string) { return createHash('sha256').update(item + '\0' + (stem ?? '')).digest('hex').slice(0, 24); }
  private async owned() { return new Set((await this.list()).map(i => i.id)); }

  // ---- busca ----

  async search(kind: unknown, query: unknown, page: unknown, portuguese: unknown): Promise<ReadingResults> {
    if (kind !== 'magazine' && kind !== 'guide') throw new Error('Tipo inválido.');
    if (typeof query !== 'string' || query.length > 120 || !Number.isInteger(page) || (page as number) < 1 || (page as number) > 40 || typeof portuguese !== 'boolean') throw new Error('Busca inválida.');
    const words = norm(query).split(' ').filter(Boolean);
    const games = 'subject:(games OR game OR nintendo OR sega OR playstation OR xbox OR videogame OR videogames)';
    const q = [words.length ? `title:(${words.join(' ')})` : games, HINT[kind], portuguese ? '(language:(por OR Portuguese OR pt) OR title:(revista OR brasil OR detonado))' : '', OPEN].filter(Boolean).join(' AND ');
    return this.query(q, kind, page as number);
  }

  private async query(q: string, kind: ReadingKind, page: number, game?: string): Promise<ReadingResults> {
    const fields = ['identifier', 'title', 'year', 'imagecount'].map(f => '&fl[]=' + f).join('');
    const data = JSON.parse((await this.get(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}${fields}&sort[]=${encodeURIComponent('downloads desc')}&rows=${ROWS}&page=${page}&output=json`, 4e6)).toString()) as
      { response?: { numFound?: number; docs?: Record<string, unknown>[] } };
    const owned = await this.owned();
    const items = (data.response?.docs ?? []).flatMap(d => {
      const item = d.identifier, title = clean(String(text(d.title) ?? '')), pages = Number(d.imagecount) || undefined;
      if (typeof item !== 'string' || !ID.test(item) || !title) return [];
      const year = /\d{4}/.exec(String(text(d.year) ?? ''))?.[0];
      return [{ ...this.token({ item, title, kind, game }, owned), year, pages }];
    });
    return { items, more: (data.response?.numFound ?? 0) > page * ROWS, message: items.length ? undefined : 'Nada encontrado. Tente um nome mais curto.' };
  }

  /** Manuais de um jogo: primeiro a coleção do console, depois a busca geral. */
  async manuals(id: unknown, query?: unknown): Promise<ReadingResults> {
    const retro = this.io.catalog.retro, game = retro.games.find(g => g.id === id);
    if (!game) throw new Error('Jogo retrô inválido.');
    if (query !== undefined && (typeof query !== 'string' || query.length > 120)) throw new Error('Busca inválida.');
    const titles = query ? [query] : [displayTitle(retro, game), game.title, romStem(game.path)];
    const names = new Set(titles.map(t => norm(bare(t))).filter(Boolean)), main = norm(bare(titles[0])).split(' ').filter(Boolean);
    const system = game.origin ?? game.system;
    const found: ReadingResult[] = [];
    for (const item of MANUALS[system] ?? []) {
      const scans = await this.collection(item).catch(() => []);
      const hits = scans.map(s => ({ s, n: norm(bare(path.posix.basename(s.stem).replace(/^(.*?), (The|A|An)\b/i, '$2 $1'))) }))
        .filter(({ n }) => names.has(n) || !!query && main.every(w => (' ' + n).includes(' ' + w)))
        // Região do próprio arquivo primeiro, depois inglês.
        .sort((a, b) => Number(/usa|world/i.test(b.s.stem)) - Number(/usa|world/i.test(a.s.stem)));
      for (const { s } of hits.slice(0, 12)) found.push(this.token({ item, title: clean(path.posix.basename(s.stem)), kind: 'manual', game: game.id, scan: s }, new Set()));
    }
    const general = main.length ? await this.query(`title:(${main.join(' ')}) AND ${HINT.manual} AND ${OPEN}`, 'manual', 1, game.id).catch(e => { if (found.length) return null; throw e; }) : null;
    // As coleções inteiras aparecem na busca geral, mas não são um manual.
    const items = [...found, ...(general?.items ?? []).filter(i => !(i.pages && i.pages > MAX_PAGES))].slice(0, 36);
    return { items, more: false, message: items.length ? undefined : 'Nenhum manual encontrado com este título.' };
  }

  private async metadata(item: string) {
    const data = JSON.parse((await this.get(`https://archive.org/metadata/${item}`, 60e6)).toString()) as { metadata?: Record<string, unknown>; files?: Record<string, unknown>[] };
    const m = data.metadata ?? {}, collections = ([] as unknown[]).concat(m.collection ?? []);
    if (!data.files || String(m['access-restricted-item']) === 'true' || collections.some(c => /^(inlibrary|printdisabled|lendinglibrary|internetarchivebooks)$/.test(String(c))))
      throw new Error('Esta publicação não está aberta para baixar.');
    return data.files.flatMap((f): Scan[] => {
      const match = typeof f.name === 'string' && f.name.length < 300 && !/[\x00-\x1f\\]|(^|\/)\.\.?(\/|$)/.test(f.name) ? /^(.+)_jp2\.(?:zip|tar)$/.exec(f.name) : null;
      return match ? [{ stem: match[1], pages: Math.min(MAX_PAGES, Number(f.filecount) || MAX_PAGES) }] : [];
    });
  }

  private lists = new Map<string, Promise<Scan[]>>();
  /** Índice de uma coleção de manuais, guardado por 30 dias. */
  private collection(item: string) {
    let list = this.lists.get(item);
    if (!list) {
      const file = path.join(this.root, 'manuais-' + item + '.json');
      list = readLimited(file, 8e6).then(b => JSON.parse(b.toString()) as { at: number; scans: Scan[] }).catch(() => null).then(async saved => {
        if (saved && Date.now() - saved.at < 30 * DAY && Array.isArray(saved.scans)) return saved.scans;
        const scans = await this.metadata(item);
        await this.write(file, { at: Date.now(), scans });
        return scans;
      });
      this.lists.set(item, list);
      list.catch(() => this.lists.delete(item));
    }
    return list;
  }

  // ---- download ----

  async start(token: unknown): Promise<ReadingStart> {
    const entry = typeof token === 'string' ? this.tokens.get(token) : undefined;
    if (!entry) throw new Error('A lista mudou. Faça a busca de novo.');
    let scan = entry.scan;
    if (!scan) {
      const scans = await this.metadata(entry.item);
      if (!scans.length) throw new Error('Esta publicação não tem páginas para baixar.');
      if (scans.length > 1) {
        const owned = await this.owned();
        const order = new Intl.Collator('pt-BR', { numeric: true });
        return { parts: scans.sort((a, b) => order.compare(a.stem, b.stem)).slice(0, 400)
          .map(s => this.token({ ...entry, title: clean(path.posix.basename(s.stem)), scan: s }, owned)) };
      }
      scan = scans[0];
    }
    const id = this.key(entry.item, scan.stem);
    if (entry.kind !== 'manual' && (await this.owned()).has(id)) throw new Error('Esta publicação já foi baixada.');
    if (!this.queue.some(j => j.id === id && j.game === entry.game)) this.queue.push({ id, item: entry.item, scan, title: entry.title, kind: entry.kind, game: entry.game });
    if (!this.run) this.work();
    return {};
  }

  status(): ReadingStatus { return { ...this.state, waiting: Math.max(0, this.queue.length - (this.state.title ? 1 : 0)) }; }
  cancel() { this.queue.length = 0; this.stop?.abort(); }
  idle() { return this.run ?? Promise.resolve(); }

  private work() {
    this.run = (async () => {
      while (this.queue.length) {
        const job = this.queue[0];
        this.stop = new AbortController();
        this.state = { title: job.title, done: 0, total: job.scan.pages, waiting: 0 };
        let message = `“${job.title}” pronto.`;
        try { await this.download(job, this.stop.signal); }
        catch (e) {
          message = this.stop.signal.aborted ? 'Download cancelado.' : e instanceof Error && /limite|páginas/.test(e.message) ? e.message
            : `Não foi possível baixar “${job.title}”. Confira a conexão e tente de novo.`;
        }
        if (this.queue[0] === job) this.queue.shift();
        this.state = { done: 0, total: 0, waiting: 0, message };
        this.io.changed();
      }
    })().finally(() => { this.run = undefined; });
  }

  private async download(job: Job, signal: AbortSignal) {
    await fs.mkdir(this.root, { recursive: true });
    const final = path.join(this.root, job.id);
    const ready = await fs.readdir(final).then(n => n.length, () => 0);
    let count = ready;
    if (!ready) {
      const part = path.join(this.root, randomUUID() + '.part');
      await fs.mkdir(part);
      try {
        const pages: Buffer[] = [];
        // A contagem do servidor pode incluir a pasta do pacote: só perto dela uma falha ou repetição quer dizer fim.
        const end = (n: number) => job.scan.pages === MAX_PAGES || n >= job.scan.pages - 3;
        let size = 0, last = '', next = 0, done = false;
        const save = async () => {
          // Quatro páginas por vez, gravadas em ordem.
          const at = next; next += 4;
          const group = await Promise.all([at, at + 1, at + 2, at + 3].filter(n => n < job.scan.pages).map(n => this.get(this.pageUrl(job.item, job.scan.stem, n, 1400), 12e6, signal)
            .catch(e => { if (n < 2 || signal.aborted || !end(n)) throw e; return null; })));
          pages.push(...group.map(b => b ?? Buffer.alloc(0)));
        };
        while (!done && next < job.scan.pages) {
          while (this.io.playing() && !signal.aborted) await wait(3000);
          signal.throwIfAborted();
          await save();
          for (const bytes of pages.splice(0)) {
            // Depois da última página o servidor repete a mesma imagem.
            const hash = createHash('sha1').update(bytes).digest('hex');
            if (!bytes.length || hash === last && end(count)) { done = true; break; }
            last = hash;
            imageInfo(bytes);
            size += bytes.length;
            if (size > MANUAL_LIMIT) throw new Error('A publicação ultrapassa o limite de tamanho.');
            await fs.writeFile(path.join(part, String(++count).padStart(4, '0') + '.jpg'), bytes, { flag: 'wx' });
            this.state = { ...this.state, done: count };
          }
        }
        if (!count) throw new Error('A publicação não tem páginas.');
        await fs.rename(part, final);
      } finally { await fs.rm(part, { recursive: true, force: true }).catch(() => {}); }
    }
    if (job.kind === 'manual') await this.io.catalog.saveRetroManual(job.game!, final);
    else await this.edit(items => [...items.filter(i => i.id !== job.id), { id: job.id, kind: job.kind as 'magazine' | 'guide', title: job.title, pages: count, added: Date.now(), page: 0 }]);
  }

  // ---- imagens ----

  async serve(url: URL) {
    if (url.hostname !== 'reading') return null;
    try {
      const [, kind, id, n, extra] = url.pathname.split('/');
      let bytes: Buffer;
      if (kind === 'cover' && n === undefined) {
        const entry = this.tokens.get(id);
        if (!entry) throw new Error();
        const key = entry.item + '/' + (entry.scan?.stem ?? '');
        let cover = this.covers.get(key);
        if (!cover) {
          // Sem arquivo escolhido, a miniatura do próprio item existe até quando não há páginas soltas.
          cover = this.get(entry.scan?.stem ? this.pageUrl(entry.item, entry.scan.stem, 0, 400) : `https://archive.org/services/img/${entry.item}`, 4e6);
          this.covers.set(key, cover);
          cover.catch(() => this.covers.delete(key));
          if (this.covers.size > 120) this.covers.delete(this.covers.keys().next().value!);
        }
        bytes = await cover;
      } else {
        const item = await this.item(id), page = Number(n);
        if (kind !== 'page' || extra !== undefined || !/^\d{1,3}$/.test(n) || page < 1 || page > item.pages) throw new Error();
        bytes = await readLimited(path.join(this.root, item.id, String(page).padStart(4, '0') + '.jpg'), 12e6);
      }
      const { kind: format } = imageInfo(bytes);
      return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': 'image/' + (format === 'jpg' ? 'jpeg' : format), 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'max-age=3600' } });
    } catch { return new Response(null, { status: 404 }); }
  }
}
