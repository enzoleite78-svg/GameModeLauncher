import { romStem } from './wiiu';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { ART_KINDS, displayTitle, gameKey, validMetaValue, validSystem, type ArtKind, type MetaField, type RetroGame, type RetroMeta } from '../shared/retro';
import { REGIONS, type Region, type RetroDigest } from '../shared/retroVersions';
import type { ScreenBatch, ScreenCredentials, ScreenResult } from '../shared/screenscraper';
import type { CatalogStore } from './catalog';
import type { RetroHashes } from './retroHash';
import { imageInfo, IMAGE_LIMIT, readLimited, type RetroArtStore } from './retroArt';

const API = 'https://api.screenscraper.fr/api2/';
const DAY = 86_400_000;
const JSON_LIMIT = 5 * 1024 ** 2;
// IDs do catálogo de sistemas do ScreenScraper, cruzados com a tabela ES-DE.
// Ports usam o console de origem. Famicom Disk System difere do NES.
export const screenSystems: Readonly<Record<string, number>> = {
  nes: 3, snes: 4, n64: 14, gc: 13, wii: 16, wiiu: 18, switch: 225,
  gb: 9, gbc: 10, gba: 12, nds: 15, n3ds: 17, ps1: 57, ps2: 58,
  ps3: 59, psp: 61, vita: 62, xbox: 32, x360: 33, sms: 2, md: 1,
  saturn: 22, dc: 23, pce: 31, arcade: 75,
};
const MEDIA: Record<string, ArtKind> = {
  'box-2d': 'front', 'box-2d-back': 'back', 'box-2d-side': 'spine', 'box-texture': 'full',
  'support-2d': 'media', wheel: 'logo', fanart: 'hero', ss: 'shot',
};
const codes: Record<Region, string> = { Brazil: 'br', USA: 'us', World: 'wor', Europe: 'eu', Japan: 'jp' };
const quotaMessage = 'Cota do ScreenScraper atingida. As buscas foram pausadas.';
const noCredentials = 'Cadastre as credenciais em Configurações do Retrô, em Fontes de artes e dados.';
type Item = Record<string, unknown>;
interface Candidate {
  id: number;
  meta: RetroMeta & { title: string };
  media: { kind: ArtKind; region: string; url: string }[];
  exact: boolean;
}
interface Entry { at: number; candidates: Candidate[] }
interface Pending { state: ScreenResult['state']; at: number; candidates?: Candidate[]; message?: string }
type Dependencies = {
  catalog: CatalogStore;
  art: Pick<RetroArtStore, 'screenArt'>;
  hashes: Pick<RetroHashes, 'identify'>;
  credentials: () => Promise<ScreenCredentials | null>;
  changed: () => void;
  transport?: typeof fetch;
  interval?: number;
};

const obj = (v: unknown): Item => v && typeof v === 'object' && !Array.isArray(v) ? v as Item : {};
const rows = (v: unknown) => Array.isArray(v) ? v.map(obj) : [];
const trim = (v: unknown, max = 200) => typeof v === 'string' ? v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').trim().slice(0, max) : '';
const number = (v: unknown) => typeof v === 'number' || typeof v === 'string' && v.trim() ? Number(v) : NaN;
const field = (v: unknown) => trim(obj(v).text ?? v);
const stamp = (v: string) => createHash('sha256').update(v).digest('hex');

export function screenUrl(value: unknown, media: boolean) {
  if (typeof value !== 'string' || value.length > 4096) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    if (media ? !url.hostname.endsWith('.screenscraper.fr') : url.hostname !== 'api.screenscraper.fr') return null;
    url.hash = '';
    if (media) {
      if (url.hostname === 'api.screenscraper.fr' && url.pathname !== '/api2/mediaJeu.php') return null;
      // Guarda só parâmetros necessários para renderizar uma mídia. A API pode devolver credenciais na URL.
      for (const key of [...url.searchParams.keys()])
        if (!['systemeid', 'jeuid', 'media', 'mediaformat', 'maxwidth', 'maxheight', 'outputformat', 'gameid'].includes(key))
          url.searchParams.delete(key);
    }
    return url;
  } catch { return null; }
}

function equalRom(raw: unknown, hash: RetroDigest | null) {
  if (!hash) return false;
  const rom = obj(raw);
  const size = number(rom.romsize ?? rom.romtaille ?? rom.size ?? rom.taille);
  if (Number.isFinite(size) && size !== hash.size) return false;
  // Se a resposta fornece vários hashes, nenhum deles pode contradizer o arquivo.
  const values = (['sha1', 'md5', 'crc'] as const).map(k => [trim(rom['rom' + k] ?? rom[k]).toLowerCase(), hash[k]] as const)
    .filter(([value, expected]) => new RegExp('^[0-9a-f]{' + expected.length + '}$').test(value));
  return values.length > 0 && values.every(([value, expected]) => value === expected);
}

function decode(raw: unknown, system: number, hash: RetroDigest | null): Candidate[] {
  const response = obj(obj(raw).response);
  const games = Array.isArray(response.jeux) ? rows(response.jeux) : [obj(response.jeu)];
  return games.slice(0, 15).flatMap(game => {
    const id = number(game.id);
    const reported = number(obj(game.systeme).id ?? game.systemeid);
    if (!Number.isSafeInteger(id) || id < 1 || Number.isFinite(reported) && reported !== system) return [];
    const names = rows(game.noms);
    const title = trim((names.find(n => n.region === 'wor') ?? names.find(n => n.region === 'us') ?? names[0])?.text ?? game.nom, 200);
    if (!validMetaValue('title', title)) return [];
    const descriptions = rows(game.synopsis);
    const desc = trim((descriptions.find(n => n.langue === 'pt' || n.langue === 'pt-br') ??
      descriptions.find(n => n.langue === 'en'))?.text, 4000);
    const fields = { year: number(trim(rows(game.dates)[0]?.text).slice(0, 4)), dev: field(game.developpeur),
      pub: field(game.editeur), players: field(game.joueurs), desc, rating: number(field(game.note)) / 4,
      genre: trim(rows(rows(game.genres)[0]?.noms).find(n => n.langue === 'pt' || n.langue === 'en')?.text) };
    const safe = Object.fromEntries(Object.entries(fields).filter(([key, v]) => v !== '' && validMetaValue(key as MetaField, v)));
    const media = rows(game.medias).slice(0, 250).flatMap(m => {
      const kind = MEDIA[trim(m.type).toLowerCase()];
      const url = screenUrl(m.url, true);
      return !ART_KINDS.includes(kind) || !url ? [] : [{ kind, region: trim(m.region, 12).toLowerCase(), url: url.href }];
    });
    // O JSON da API pode indexar os registros de ROM pelos IDs numéricos.
    const roms = [game.rom, ...Object.values(obj(game.rom)), ...rows(game.roms), ...Object.values(obj(game.roms))];
    return [{ id, meta: { ...safe, title, source: 'screenscraper' as const, ssId: id, locked: [] },
      media, exact: roms.some(rom => equalRom(rom, hash)) }];
  });
}

// Limita o corpo durante o download para rejeitar JSON ou imagens enormes sem reservar o corpo todo.
async function body(response: Response, limit: number) {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > limit) throw new Error();
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); }
}

class ScreenFailure extends Error {}

export class ScreenScraper {
  private queue = Promise.resolve();
  private pending: Record<string, Pending> = {};
  private applied: Record<string, { key: string; file: string; at: number }> = {};
  private loaded?: Promise<void>;
  private writing = Promise.resolve();
  private requests = new Map<string, Promise<Entry>>();
  private operations = new Set<string>();
  private nextRequest = 0;
  private minimumInterval = 400;
  private quota = 0;
  private generation = 0;
  private batch: ScreenBatch = { running: false, done: 0, total: 0 };
  private batchAbort?: AbortController;

  constructor(private root: string, private deps: Dependencies) {}
  get pausedUntil() { return this.quota > Date.now() ? this.quota : 0; }

  private file(key: string) { return path.join(this.root, key); }

  private async write(key: string, bytes: string | Buffer) {
    await fs.mkdir(this.root, { recursive: true });
    const tmp = this.file(randomUUID() + '.tmp');
    try {
      await fs.writeFile(tmp, bytes, { flag: 'wx' });
      await fs.rename(tmp, this.file(key));
    } finally { await fs.unlink(tmp).catch(() => {}); }
  }

  private load() {
    return this.loaded ??= readLimited(this.file('pending.json'), 16 * 1024 ** 2).then(bytes => {
      const saved = obj(JSON.parse(bytes.toString()));
      for (const [slot, value] of Object.entries(obj(saved.applied))) {
        const row = obj(value);
        if (/^r[a-f0-9]{12}:[A-Za-z]+$/.test(slot) && typeof row.key === 'string' && typeof row.file === 'string' &&
            typeof row.at === 'number' && row.at > Date.now() - 30 * DAY)
          this.applied[slot] = { key: row.key, file: row.file, at: row.at };
      }
      this.quota = Number.isFinite(saved.quota) ? saved.quota as number : 0;
      for (const [id, value] of Object.entries(obj(saved.pending))) {
        const row = obj(value);
        if (gameKey(id) && ['confirm', 'none', 'error'].includes(String(row.state)) && Number.isFinite(row.at) &&
            (row.at as number) > Date.now() - 30 * DAY) this.pending[id] = value as Pending;
      }
    }).catch(() => {});
  }

  private persist() {
    const content = JSON.stringify({ pending: this.pending, quota: this.quota, applied: this.applied });
    const work = this.writing.then(() => this.write('pending.json', content));
    this.writing = work.catch(() => {});
    return work;
  }

  async credentialsChanged() {
    await this.load();
    ++this.generation;
    this.quota = 0;
    await this.persist();
  }

  // A fila é única, inclusive para miniaturas. Cada resposta libera a próxima com intervalo.
  private request<T>(url: URL, consume: (response: Response) => Promise<T>, credentials?: ScreenCredentials, lookup = false) {
    const generation = this.generation;
    const work = this.queue.then(async () => {
      if (generation !== this.generation) throw new ScreenFailure('Credenciais alteradas. Faça uma nova busca.');
      if (this.pausedUntil) throw new ScreenFailure(quotaMessage);
      const delay = this.nextRequest - Date.now();
      if (delay > 0) await wait(delay);
      if (generation !== this.generation) throw new ScreenFailure('Credenciais alteradas. Faça uma nova busca.');
      try {
        const transport = this.deps.transport ?? fetch;
        const signal = AbortSignal.timeout(15_000);
        let target = new URL(url);
        let response: Response;
        // Uma mídia pode redirecionar para CDN do próprio serviço. Confere cada salto antes de enviar.
        for (let hop = 0; ; hop++) {
          if (credentials && target.hostname === 'api.screenscraper.fr')
            for (const [key, value] of Object.entries({ ...credentials, softname: 'Launcher Retro' })) target.searchParams.set(key, value);
          response = await transport(target, { redirect: 'manual', signal });
          if (![301, 302, 303, 307, 308].includes(response.status)) break;
          const location = response.headers.get('location');
          await response.body?.cancel();
          const next = !lookup && hop < 2 && location && screenUrl(new URL(location, target).href, true);
          if (!next) throw new ScreenFailure('Redirecionamento do ScreenScraper recusado.');
          target = next;
        }
        if ([429, 430, 431].includes(response.status)) {
          const retry = number(response.headers.get('retry-after'));
          await response.body?.cancel();
          // 430/431 = cota diária (pedidos ou falhas): pausa até o dia seguinte, mesmo reiniciando o app.
          // 429 = muitas buscas simultâneas: só espera um pouco (Retry-After ou 60 s).
          const fallback = response.status === 429 ? 60_000 : DAY;
          this.quota = Date.now() + (Number.isFinite(retry) && retry > 0 ? Math.min(DAY, retry * 1000) : fallback);
          await this.persist().catch(() => {});
          throw new ScreenFailure(response.status === 429 ? 'O ScreenScraper pediu uma pausa curta. Tente de novo em um minuto.' : quotaMessage);
        }
        if (!response.ok && !(lookup && [400, 404].includes(response.status))) {
          await response.body?.cancel();
          throw new ScreenFailure([401, 403].includes(response.status) ? 'O ScreenScraper recusou as credenciais.' :
            'O ScreenScraper está indisponível. Tente mais tarde.');
        }
        return await consume(response);
      } catch (error) {
        if (error instanceof ScreenFailure) throw error;
        throw new ScreenFailure('Falha ao acessar o ScreenScraper. Verifique a conexão.');
      } finally { this.nextRequest = Date.now() + (this.deps.interval ?? this.minimumInterval); }
    });
    this.queue = work.then(() => {}, () => {});
    return work;
  }

  private lookup(endpoint: 'jeuInfos.php' | 'jeuRecherche.php', system: number, args: Record<string, string>,
    hash: RetroDigest | null, credentials: ScreenCredentials) {
    const url = screenUrl(API + endpoint, false)!;
    url.search = new URLSearchParams({ output: 'json', systemeid: String(system), ...args }).toString();
    const key = stamp(url.href) + '.json';
    const existing = this.requests.get(key);
    if (existing) return existing;
    const run = (async () => {
      try {
        const saved = JSON.parse((await readLimited(this.file(key), JSON_LIMIT)).toString()) as Entry;
        if (saved.at > Date.now() - 30 * DAY && Array.isArray(saved.candidates)) return saved;
      } catch { /* Sem cache aproveitável. */ }
      return this.request(url, async response => {
        if (!response.ok) await response.body?.cancel();
        const raw: unknown = response.ok ? JSON.parse((await body(response, JSON_LIMIT)).toString()) : {};
        const info = obj(obj(raw).ssuser ?? obj(obj(raw).response).ssuser);
        const used = number(info.requeststoday), max = number(info.maxrequestsperday);
        const perMinute = number(info.maxrequestspermin ?? info.maxrequestsperdmin);
        if (perMinute > 0) this.minimumInterval = Math.max(400, Math.ceil(60_000 / perMinute));
        const entry = { at: Date.now(), candidates: decode(raw, system, hash).filter(candidate => {
          // Não persiste nem devolve conteúdo que ecoe senha ou identificador enviado.
          const serialized = JSON.stringify(candidate);
          return !Object.values(credentials).some(value => value.length >= 4 &&
            (serialized.includes(JSON.stringify(value).slice(1, -1)) || serialized.includes(encodeURIComponent(value))));
        }) };
        if (max > 0 && used >= max) {
          this.quota = Date.now() + DAY;
          await this.persist().catch(() => {});
        }
        await this.write(key, JSON.stringify(entry)).catch(() => {});
        return entry;
      }, credentials, true);
    })().finally(() => this.requests.delete(key));
    this.requests.set(key, run);
    return run;
  }

  private game(id: unknown) {
    const game = this.deps.catalog.retro.games.find(g => g.id === id && !g.hidden);
    if (!game) throw new ScreenFailure('Jogo retrô inválido.');
    return game;
  }

  private media(candidate: Candidate, kind: ArtKind) {
    const order = (this.deps.catalog.retro.regionOrder ?? REGIONS).map(r => codes[r]);
    const rank = (r: string) => order.includes(r) ? order.indexOf(r) : order.length + Number(!!r);
    return candidate.media.filter(m => m.kind === kind).sort((a, b) => rank(a.region) - rank(b.region))[0];
  }

  private async image(source: string, thumbnail = false) {
    const url = screenUrl(source, true);
    if (!url) throw new ScreenFailure('Endereço de mídia recusado.');
    if (thumbnail && url.hostname === 'api.screenscraper.fr') url.searchParams.set('maxwidth', '200');
    const key = stamp(url.href) + '.img';
    try {
      const st = await fs.stat(this.file(key));
      if (st.mtimeMs > Date.now() - 30 * DAY) return await readLimited(this.file(key), IMAGE_LIMIT);
    } catch { /* A foto é baixada uma vez por endereço e resolução. */ }
    const credentials = url.hostname === 'api.screenscraper.fr' ? await this.deps.credentials() ?? undefined : undefined;
    return this.request(url, async response => {
      const bytes = await body(response, IMAGE_LIMIT);
      imageInfo(bytes);
      await this.write(key, bytes).catch(() => {});
      return bytes;
    }, credentials);
  }

  private async apply(game: RetroGame, candidate: Candidate, stopped: () => boolean = () => false) {
    await this.deps.catalog.mergeScreenMeta(game.id, candidate.meta, game.kind !== 'rom');
    let failed = false, changed = false;
    for (const kind of ART_KINDS) {
      if (stopped()) break;
      const media = this.media(candidate, kind);
      const current = this.deps.catalog.retro.art?.[game.id]?.[kind];
      if (!media || current?.locked || this.deps.catalog.retro.artHidden?.[game.id]?.includes(kind) ||
          (game.kind !== 'rom' && (current?.source === 'local' || kind === 'front' && game.cover))) continue;
      const slot = game.id + ':' + kind, key = stamp(media.url);
      const before = this.applied[slot];
      // O carimbo aponta para a cópia cadastrada, evitando reler os bytes em consultas repetidas.
      if (before?.key === key && before.file === current?.file && before.at > Date.now() - 30 * DAY) continue;
      try {
        await this.deps.art.screenArt(game.id, kind, await this.image(media.url));
        const after = this.deps.catalog.retro.art?.[game.id]?.[kind];
        if (after?.source === 'screenscraper') {
          this.applied[slot] = { key, file: after.file, at: Date.now() };
          changed = true;
        }
      } catch { failed = true; }
      if (this.pausedUntil) { failed = true; break; }
    }
    if (changed) await this.persist().catch(() => {});
    this.deps.changed();
    if (stopped()) return { state: 'error' as const, message: 'Busca cancelada durante a importação.' };
    return failed ? { state: 'error' as const, message: this.pausedUntil ? quotaMessage : 'Dados vinculados. Algumas artes ficaram pendentes.' } :
      { state: 'linked' as const, message: 'Dados e artes vinculados.' };
  }

  private summarize(pending: Pending): ScreenResult {
    return { state: pending.state, message: pending.message, candidates: pending.candidates?.map(c =>
      ({ id: c.id, title: c.meta.title, year: c.meta.year, cover: !!this.media(c, 'front') })) };
  }

  private async record(id: string, result: Omit<Pending, 'at'>) {
    const next = { ...result, at: Date.now() };
    if (result.state === 'linked') {
      if (id in this.pending) { delete this.pending[id]; await this.persist(); }
    } else {
      const previous = this.pending[id];
      if (!previous || JSON.stringify({ ...previous, at: 0 }) !== JSON.stringify({ ...next, at: 0 })) {
        this.pending[id] = next;
        await this.persist();
      }
    }
    return this.summarize(next);
  }

  async info(id: unknown): Promise<ScreenResult> {
    await this.load();
    const game = this.game(id);
    const pending = this.pending[game.id];
    return pending ? this.summarize(pending) : { state: this.deps.catalog.retro.meta?.[game.id]?.ssId ? 'linked' : 'idle' };
  }

  private async identify(game: RetroGame, signal?: AbortSignal) {
    const work = this.deps.hashes.identify(game).catch(() => null);
    if (!signal) return work;
    let abort!: () => void;
    const canceled = new Promise<null>(resolve => { abort = () => resolve(null); });
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    try { return await Promise.race([work, canceled]); }
    finally { signal.removeEventListener('abort', abort); }
  }

  async search(id: unknown, query?: unknown, signal?: AbortSignal): Promise<ScreenResult> {
    const stopped = () => !!signal?.aborted;
    await this.load();
    const game = this.game(id);
    if (query !== undefined && (typeof query !== 'string' || !query.trim() || query.length > 200))
      throw new ScreenFailure('Digite um título de até 200 caracteres.');
    if (this.operations.has(game.id)) return { state: 'idle', message: 'Já existe uma busca para este jogo.' };
    this.operations.add(game.id);
    try {
      const credentials = await this.deps.credentials();
      if (!credentials) return { state: 'error', message: noCredentials };
      const original = game.kind === 'rom' ? game.system : game.origin ?? '';
      const system = original === 'nes' && /\.fds$/i.test(game.path) ? 106 : screenSystems[original];
      if (!system) return this.record(game.id, { state: 'none', message: 'O console de origem não está disponível no ScreenScraper.' });
      // Cancelar o lote durante uma partida libera a busca, mesmo com o hash em pausa.
      // O cálculo compartilhado pode continuar em segundo plano depois que a partida terminar.
      const hash = query === undefined && !stopped() ? await this.identify(game, signal) : null;
      if (stopped()) return { state: 'idle', message: 'Busca cancelada.' };
      const title = typeof query === 'string' ? query.trim() : game.kind === 'rom' ? displayTitle(this.deps.catalog.retro, game) : game.title;
      let entry: Entry | undefined;
      if (query === undefined && game.kind === 'rom') {
        const args: Record<string, string> = { romtype: 'rom', romnom: game.system === 'wiiu' ? romStem(game.path) + '.wua' : /[\\/](?:eboot\.bin|default(?:_mp)?\.xex)$/i.test(game.path) ? romStem(game.path) + '.iso' : path.basename(game.path), romtaille: String(hash?.size ?? game.size) };
        if (hash) Object.assign(args, { crc: hash.crc, md5: hash.md5, sha1: hash.sha1 });
        entry = await this.lookup('jeuInfos.php', system, args, hash, credentials);
        if (stopped()) return { state: 'idle', message: 'Busca cancelada.' };
        const exact = entry.candidates.filter(c => c.exact);
        const latest = this.deps.catalog.retro.games.find(g => g.id === game.id);
        if (exact.length === 1 && latest?.path === game.path && latest.mtime === game.mtime && latest.size === game.size)
          return await this.record(game.id, await this.apply(game, exact[0], stopped));
      }
      if (!entry?.candidates.length) entry = await this.lookup('jeuRecherche.php', system, { recherche: title }, null, credentials);
      return await this.record(game.id, entry.candidates.length ? { state: 'confirm', candidates: entry.candidates } :
        { state: 'none', message: 'Nenhum resultado encontrado.' });
    } catch (error) {
      const message = error instanceof ScreenFailure ? error.message : 'Não foi possível importar os dados.';
      return this.record(game.id, { state: 'error', message });
    } finally { this.operations.delete(game.id); }
  }

  async review(id: unknown, choice: unknown) {
    await this.load();
    const game = this.game(id);
    const pending = this.pending[game.id];
    if (pending?.state !== 'confirm' || this.operations.has(game.id)) throw new ScreenFailure('Nenhuma confirmação disponível.');
    if (choice === null) return this.record(game.id, { state: 'none', message: 'Candidatos descartados.' });
    const candidate = pending.candidates?.find(c => c.id === choice);
    if (!candidate) throw new ScreenFailure('Candidato inválido.');
    this.operations.add(game.id);
    try { return await this.record(game.id, await this.apply(game, candidate)); }
    finally { this.operations.delete(game.id); }
  }

  async serve(url: URL) {
    if (url.hostname !== 'screenpreview') return null;
    try {
      await this.load();
      const [, id, choice, extra] = url.pathname.split('/');
      if (extra !== undefined || !gameKey(id) || !/^\d+$/.test(choice)) throw new Error();
      const candidate = this.pending[id]?.candidates?.find(c => c.id === Number(choice));
      const media = candidate && this.media(candidate, 'front');
      if (!media) throw new Error();
      const bytes = await this.image(media.url, true);
      const ext = imageInfo(bytes).kind;
      return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': 'image/' + (ext === 'jpg' ? 'jpeg' : ext) } });
    } catch { return new Response(null, { status: 404 }); }
  }

  async status() {
    await this.load();
    return { pausedUntil: this.pausedUntil, batch: { ...this.batch },
      pending: Object.fromEntries(Object.entries(this.pending).map(([id, v]) => [id, v.state])) };
  }

  async start(system: unknown) {
    await this.load();
    if (system !== null && !validSystem(system)) throw new ScreenFailure('Console inválido.');
    if (this.batch.running) return;
    if (!await this.deps.credentials()) throw new ScreenFailure(noCredentials);
    if (this.pausedUntil) throw new ScreenFailure(quotaMessage);
    const data = this.deps.catalog.retro;
    const games = data.games.filter(g => (system === null || g.system === system) && !g.missing && !g.hidden &&
      !g.cover && !data.art?.[g.id]?.front && !data.artHidden?.[g.id]?.includes('front') && !this.pending[g.id]?.candidates?.length);
    if (this.batch.running) return;
    this.batch = { running: true, done: 0, total: games.length };
    const controller = new AbortController();
    this.batchAbort = controller;
    void (async () => {
      try {
        for (const game of games) {
          if (controller.signal.aborted || this.pausedUntil) break;
          await this.search(game.id, undefined, controller.signal);
          if (!controller.signal.aborted) this.batch.done++;
        }
        this.batch.message = controller.signal.aborted ? 'Busca cancelada.' : this.pausedUntil ? quotaMessage : 'Busca concluída.';
      } catch { this.batch.message = 'O lote foi interrompido.'; }
      finally { this.batch.running = false; this.batchAbort = undefined; }
    })();
  }

  cancelBatch() {
    if (!this.batchAbort) return;
    this.batchAbort.abort();
    this.batch.message = 'Cancelando…';
  }
}
