import fs from 'node:fs/promises';
import path from 'node:path';
import { noLinks } from './realPath';
import { createHash, randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { RA_CARTS, isRaDisc, validRaHash, RetroAchievementHashes } from './retroAchievementHash';
import { imageInfo, readLimited } from './retroArt';
import type { RaCredentials } from './steamKey';
import type { ShelfRefresh } from '../shared/achievementShelf';
import { validRaKey, type RaProblem, type RaResult } from '../shared/retroAchievements';
import type { Achievement } from '../shared/types';
import type { ImageCache } from './imageCache';
import type { RetroGame } from '../shared/retro';

const LIST_TTL = 7 * 86_400_000;
const PROGRESS_TTL = 10 * 60_000;
const LIST_LIMIT = 32 * 1024 ** 2;
const PROGRESS_LIMIT = 4 * 1024 ** 2;
const ICON_LIMIT = 1024 ** 2;
const badgeFile = /^[0-9]{1,12}(?:_lock)?\.png$/;
/** Ícone do jogo no site (pasta Images), com um "i" na frente para não se confundir com o de uma conquista. */
const gameIcon = /^i[0-9]{1,12}\.png$/;
const ACCOUNT_TTL = 2 * 60_000;
/** Jogos consultados por pedido: a tela mostra o que chegou e pede o resto. */
const ACCOUNT_STEP = 12;
const localBadge = /^gameimg:\/\/ra-badge\/[0-9]{1,12}(?:_lock)?\.png$/;
type Json = Record<string, unknown>;
type Index = Record<string, number>;
// v1.2: título e jogo do launcher entram no cache para a estante de conquistas.
type Progress = { items: Achievement[]; hardcore?: number; title?: string; game?: string; image?: string };
/** Um jogo da conta com pelo menos uma conquista. */
type Played = { id: number; system: number; earned: number; hardcore: number; total: number; image?: string };
const gameRef = /^[^\x00-\x1f\x7f]{1,200}$/;
// A API devolve "AAAA-MM-DD HH:MM:SS" em UTC.
function earned(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/.test(value)) return undefined;
  const ms = Date.parse(value.replace(' ', 'T') + 'Z');
  return Number.isFinite(ms) ? ms : undefined;
}
const validDate = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 946_684_800_000 && v < 4_102_444_800_000;
interface Cache<T> { version: 1; at: number; data: T }
interface Options {
  root: string;
  imageCache: ImageCache;
  credentials: () => Promise<RaCredentials | null>;
  game: (id: unknown) => RetroGame | undefined;
  playing?: () => boolean;
  transport?: typeof fetch;
  now?: () => number;
}

/** Falha com a causa que a tela explica. Nunca leva a resposta nem a chave. */
export class RaError extends Error {
  constructor(readonly reason: RaProblem) { super('RetroAchievements: ' + reason); }
}
const reasonOf = (error: unknown): RaProblem => error instanceof RaError ? error.reason : 'answer';
const NO_NETWORK = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'ENETDOWN', 'EHOSTUNREACH', 'EADDRNOTAVAIL']);
/** O pedido nem chegou a ter resposta: sem internet, ou o site não atendeu. */
function networkReason(error: unknown): RaProblem {
  const codes = (e: unknown): unknown[] => e instanceof Error ? [(e as NodeJS.ErrnoException).code, ...e instanceof AggregateError ? e.errors.flatMap(codes) : [], ...codes(e.cause)] : [];
  return codes(error).some(code => NO_NETWORK.has(String(code))) ? 'offline' : 'down';
}
function statusReason(response: Response, endpoint: string): RaProblem {
  if (response.status === 401 || response.status === 403 && /json/i.test(response.headers.get('content-type') ?? '')) return 'key';
  if (response.status === 422 || response.status === 404 && endpoint === 'API_GetUserProfile') return 'user';
  if (response.status === 429) return 'limit';
  // 403 em página comum é a proteção do site, não a chave.
  return response.status >= 500 || response.status === 403 ? 'down' : 'answer';
}

function object(value: unknown): Json {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {};
}
const positiveId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const accountId = (value: string) => createHash('sha256').update(value.toLowerCase()).digest('hex');

// Uma colisão entre jogos no catálogo remoto fica sem vínculo, mesmo que ambos retornem o mesmo hash.
function indexFor(raw: unknown, system: number): Index {
  if (!Array.isArray(raw)) throw new Error('Lista inválida.');
  const index: Index = Object.create(null);
  for (const value of raw) {
    const row = object(value);
    if (!positiveId(row.ID) || row.ConsoleID !== system || !Array.isArray(row.Hashes)) continue;
    for (const hash of row.Hashes) if (validRaHash(hash)) {
      const key = hash.toLowerCase();
      const old = index[key];
      index[key] = old === undefined || old === row.ID ? row.ID : 0;
    }
  }
  return index;
}

function cleanText(value: unknown, key: string, limit: number) {
  if (typeof value !== 'string') return '';
  // O cache e a projeção recebem apenas dados conhecidos e descartam qualquer eco da chave.
  return (key ? value.split(key).join('••••') : value).replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, limit).trim();
}

function readProgress(raw: unknown, id: number, system: number, key: string): Progress {
  // O site responde uma lista vazia quando não acha o usuário.
  if (Array.isArray(raw) && !raw.length) throw new RaError('user');
  const row = object(raw);
  if (row.ID !== id || row.ConsoleID !== system || !row.Achievements || typeof row.Achievements !== 'object')
    throw new Error('Resposta de progresso inválida.');
  const parsed = Object.values(row.Achievements).slice(0, 4096).flatMap(entry => {
    const a = object(entry);
    const name = cleanText(a.Title, key, 300);
    if (!name) return [];
    const hardcore = typeof a.DateEarnedHardcore === 'string' && !!a.DateEarnedHardcore;
    const unlocked = hardcore || typeof a.DateEarned === 'string' && !!a.DateEarned;
    const badge = typeof a.BadgeName === 'string' && /^[0-9]{1,12}$/.test(a.BadgeName) ?
      a.BadgeName + (unlocked ? '' : '_lock') + '.png' : null;
    const date = unlocked ? earned(a.DateEarnedHardcore) ?? earned(a.DateEarned) : undefined;
    const points = typeof a.Points === 'number' && Number.isInteger(a.Points) && a.Points >= 0 && a.Points <= 1000 ? a.Points : undefined;
    return [{ name, description: cleanText(a.Description, key, 1800), unlocked, hardcore,
      icon: badge ? 'gameimg://ra-badge/' + badge : null, ...(date ? { date } : {}), ...(points !== undefined ? { points } : {}),
      order: typeof a.DisplayOrder === 'number' ? a.DisplayOrder : 0 }];
  });
  parsed.sort((a, b) => Number(b.unlocked) - Number(a.unlocked) || a.order - b.order);
  const hardcoreCount = parsed.filter(a => a.hardcore).length;
  const title = cleanText(row.Title, key, 160);
  return { items: parsed.map(({ order: _order, ...item }) => item), ...(title ? { title } : {}),
    hardcore: typeof row.NumAwardedToUserHardcore === 'number' || hardcoreCount ? hardcoreCount : undefined };
}

// Revalida o arquivo de cache como dados locais, sem devolver propriedades ou URLs inesperadas ao renderer.
function cachedProgress(value: unknown, key: string): Progress | null {
  const row = object(value);
  if (!Array.isArray(row.items) || row.items.length > 4096) return null;
  const items: Achievement[] = [];
  for (const entry of row.items) {
    const item = object(entry);
    const name = cleanText(item.name, key, 300);
    if (!name || typeof item.unlocked !== 'boolean') return null;
    items.push({ name, description: cleanText(item.description, key, 1800), unlocked: item.unlocked,
      hardcore: item.hardcore === true, icon: typeof item.icon === 'string' && localBadge.test(item.icon) ? item.icon : null,
      ...(item.unlocked && validDate(item.date) ? { date: item.date as number } : {}),
      ...(typeof item.points === 'number' && Number.isInteger(item.points) && item.points >= 0 && item.points <= 1000 ? { points: item.points } : {}) });
  }
  const title = cleanText(row.title, key, 160);
  return { items, ...(title ? { title } : {}), ...(typeof row.game === 'string' && gameRef.test(row.game) ? { game: row.game } : {}), ...(typeof row.image === 'string' && gameIcon.test(row.image) ? { image: row.image } : {}), hardcore: typeof row.hardcore === 'number' && Number.isInteger(row.hardcore) &&
    row.hardcore >= 0 && row.hardcore <= items.length ? row.hardcore : undefined };
}

export async function download(response: Response, limit: number) {
  if (!response.ok) { await response.body?.cancel(); throw new Error('Resposta indisponível.'); }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Resposta vazia.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > limit) throw new Error('Resposta acima do limite.');
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); }
}

export class RetroAchievements {
  private hashes: RetroAchievementHashes;
  private requests = new Map<string, Promise<unknown>>();
  private knownBadges = new Set<string>();
  private revision = 0;

  constructor(private options: Options) { this.hashes = new RetroAchievementHashes(options.playing); }

  accountChanged() {
    ++this.revision;
    this.knownBadges.clear();
  }

  private now() { return this.options.now?.() ?? Date.now(); }

  private async load<T>(name: string, limit: number): Promise<Cache<T> | null> {
    const file = path.join(this.options.root, name);
    try {
      if (!await noLinks(file)) return null;
      const item = JSON.parse((await readLimited(file, limit)).toString()) as Cache<T>;
      return item?.version === 1 && Number.isFinite(item.at) && item.at <= this.now() && item.data ? item : null;
    } catch { return null; }
  }

  private async save<T>(name: string, data: T) {
    const root = this.options.root;
    await fs.mkdir(root, { recursive: true });
    if (!await noLinks(root)) return;
    const temp = path.join(root, randomUUID() + '.tmp');
    try {
      await fs.writeFile(temp, JSON.stringify({ version: 1, at: this.now(), data }), { flag: 'wx' });
      await fs.rename(temp, path.join(root, name));
    } finally { await fs.unlink(temp).catch(() => {}); }
  }

  private request<T>(name: string, run: () => Promise<T>): Promise<T> {
    const current = this.requests.get(name) as Promise<T> | undefined;
    if (current) return current;
    const future = run().finally(() => this.requests.delete(name));
    this.requests.set(name, future);
    return future;
  }

  // Os endpoints e os hosts são fixos. Redirecionamentos são recusados antes de reenviar a URL com a chave.
  private async api(endpoint: 'API_GetUserProfile' | 'API_GetUserCompletionProgress' | 'API_GetGameList' | 'API_GetGameInfoAndUserProgress', query: Record<string, string>, key: string, limit: number) {
    const url = new URL('https://retroachievements.org/API/' + endpoint + '.php');
    url.search = new URLSearchParams({ ...query, y: key }).toString();
    let response: Response, body: string;
    // O Accept faz o site responder o erro em JSON em vez de redirecionar para uma página.
    try { response = await (this.options.transport ?? fetch)(url, { redirect: 'error', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12_000) }); }
    catch (error) { throw new RaError(networkReason(error)); }
    if (!response.ok) { await response.body?.cancel().catch(() => {}); throw new RaError(statusReason(response, endpoint)); }
    try { body = (await download(response, limit)).toString(); }
    catch (error) { throw new RaError(error instanceof Error && /limite|vazia/.test(error.message) ? 'answer' : networkReason(error)); }
    try { return JSON.parse(body) as unknown; } catch { throw new RaError('answer'); }
  }

  /** Conta salva. Uma chave de tamanho errado nem é enviada: pode ser a senha digitada no lugar dela. */
  private async account(): Promise<RaCredentials | null> {
    const credentials = await this.options.credentials().catch(() => { throw new RaError('locked'); });
    if (credentials && !validRaKey(credentials.key)) throw new RaError('key');
    return credentials;
  }

  private async list(system: number, key: string, revision: number) {
    const name = 'hashes-' + system + '.json';
    const saved = await this.load<Index>(name, LIST_LIMIT);
    if (saved && this.now() - saved.at < LIST_TTL) return saved.data;
    try {
      return await this.request(name + ':' + revision, async () => {
        const data = indexFor(await this.api('API_GetGameList', { i: String(system), h: '1', f: '1' }, key, LIST_LIMIT), system);
        if (revision === this.revision) await this.save(name, data).catch(() => {});
        return data;
      });
    } catch (error) {
      if (saved) return saved.data;
      throw error;
    }
  }

  private async progress(system: number, id: number, credentials: RaCredentials, revision: number, refresh: boolean, game?: string, account?: { image?: string }) {
    const file = 'progress-' + system + '-' + id + '-' + accountId(credentials.username) + '.json';
    const saved = await this.load<Progress>(file, PROGRESS_LIMIT);
    const cached = saved && cachedProgress(saved.data, credentials.key);
    if (cached && !account) {
      const stale = this.now() - saved!.at >= PROGRESS_TTL;
      if (!stale || !refresh) return { ...cached, stale };
    }
    try {
      const data = await this.request(file + ':' + revision, async () => {
        const raw = await this.api('API_GetGameInfoAndUserProgress', { g: String(id), u: credentials.username }, credentials.key, PROGRESS_LIMIT);
        // O vínculo com o jogo do launcher e o ícone do site valem mesmo quando só o outro lado consultou.
        const link = game && gameRef.test(game) ? game : cached?.game, image = account?.image ?? cached?.image;
        const result = { ...readProgress(raw, id, system, credentials.key), ...(link ? { game: link } : {}), ...(image ? { image } : {}) };
        if (revision === this.revision) await this.save(file, result).catch(() => {});
        return result;
      });
      return { ...data, stale: false };
    } catch (error) {
      if (cached && !account) return { ...cached, stale: true, reason: reasonOf(error) };
      throw error;
    }
  }

  /** Já pedidos desde a última lista. Os que falharam só voltam na próxima abertura ou em "Tentar de novo". */
  private tried = new Set<string>();
  /** Os que falharam nesta busca, com a causa. */
  private failed = new Map<string, RaProblem>();
  /** Lista dos jogos em que a conta tem conquistas, em qualquer emulador ou PC. */
  private async played(credentials: RaCredentials, revision: number): Promise<{ at: number; games: Played[] }> {
    const file = 'account-' + accountId(credentials.username) + '.json', saved = await this.load<{ games: Played[] }>(file, PROGRESS_LIMIT);
    if (saved && Array.isArray(saved.data.games) && this.now() - saved.at < ACCOUNT_TTL) return { at: saved.at, games: saved.data.games };
    return this.request(file + ':' + revision, async () => {
      const at = this.now(), games = new Map<number, Played>(), count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0;
      for (let page = 0; page < 10; page++) {
        const raw = object(await this.api('API_GetUserCompletionProgress', { u: credentials.username, c: '500', o: String(page * 500) }, credentials.key, PROGRESS_LIMIT));
        if (!Array.isArray(raw.Results)) throw new Error('Lista inválida.');
        for (const value of raw.Results) {
          const row = object(value), image = typeof row.ImageIcon === 'string' ? /^\/Images\/([0-9]{1,12})\.png$/.exec(row.ImageIcon)?.[1] : undefined;
          if (positiveId(row.GameID) && positiveId(row.ConsoleID) && count(row.NumAwarded)) games.set(row.GameID, { id: row.GameID, system: row.ConsoleID, earned: count(row.NumAwarded),
            hardcore: count(row.NumAwardedHardcore), total: count(row.MaxPossible), ...(image ? { image: 'i' + image + '.png' } : {}) });
        }
        if (raw.Results.length < 500) break;
      }
      const data = { games: [...games.values()] };
      // Usuário que não existe também vem como lista vazia: o perfil tira a dúvida.
      if (!data.games.length) await this.api('API_GetUserProfile', { u: credentials.username }, credentials.key, PROGRESS_LIMIT);
      this.tried.clear(); this.failed.clear();
      if (revision === this.revision) await this.save(file, data).catch(() => {});
      return { at, ...data };
    });
  }

  /** Fim da busca: solta os que falharam para a próxima e conta quantos foram. */
  private missed() {
    const reasons = [...this.failed.values()];
    for (const name of this.failed.keys()) this.tried.delete(name);
    this.failed.clear();
    return reasons.length ? { missed: reasons.length, reason: reasons.at(-1) } : {};
  }

  /** Traz as conquistas da conta para a estante, alguns jogos por vez e só os que mudaram. */
  async syncAccount(): Promise<ShelfRefresh> {
    const revision = this.revision;
    let changed = false;
    try {
      const credentials = await this.account();
      if (!credentials) return { status: 'no-key', changed, more: false };
      // Durante uma partida a rede fica para o jogo.
      if (this.options.playing?.()) return { status: 'playing', changed, more: false };
      const { at, games } = await this.played(credentials, revision), wait: Played[] = [];
      if (!games.length) return { status: 'empty', changed, more: false };
      for (const g of games) {
        const name = 'progress-' + g.system + '-' + g.id + '-' + accountId(credentials.username) + '.json';
        if (this.tried.has(name)) continue;
        const saved = await this.load<Progress>(name, PROGRESS_LIMIT), old = saved && cachedProgress(saved.data, credentials.key);
        // Consultado depois da lista, ou com os mesmos números: não mudou nada.
        if (old && (saved!.at >= at || old.items.length === g.total && old.items.filter(i => i.unlocked).length === g.earned && old.items.filter(i => i.hardcore).length === g.hardcore)) continue;
        wait.push(g);
      }
      let errors = 0;
      for (const g of wait.slice(0, ACCOUNT_STEP)) {
        if (revision !== this.revision) return { status: 'ok', changed: true, more: false };
        const name = 'progress-' + g.system + '-' + g.id + '-' + accountId(credentials.username) + '.json';
        this.tried.add(name);
        try { await this.progress(g.system, g.id, credentials, revision, true, undefined, { image: g.image }); changed = true; errors = 0; }
        catch (error) {
          const reason = reasonOf(error);
          // Pausa pedida pelo site ou chave recusada: insistir nos outros jogos só piora. Este volta na próxima vez.
          if (reason === 'limit' || reason === 'key') { this.tried.delete(name); this.missed(); return { status: 'error', changed, more: false, reason }; }
          this.failed.set(name, reason);
          if (++errors >= 3) { this.missed(); return { status: 'error', changed, more: false, reason }; }
        }
      }
      if (wait.length > ACCOUNT_STEP) return { status: 'ok', changed, more: true };
      return { status: 'ok', changed, more: false, ...this.missed() };
    } catch (error) { return { status: 'error', changed, more: false, reason: reasonOf(error) }; }
  }

  // Consolida somente progresso salvo para a conta atual, sem resolver hashes nem consultar a API.
  async cachedTotals() {
    const totals={unlocked:0,total:0,games:0};
    const revision=this.revision;
    const credentials=await this.options.credentials().catch(()=>null);
    if(!credentials)return totals;
    const suffix=accountId(credentials.username);
    const pattern=new RegExp('^progress-[1-9]\\d*-[1-9]\\d*-'+suffix+'\\.json$');
    for(const name of await fs.readdir(this.options.root).catch(()=>[])){
      if(!pattern.test(name))continue;
      const saved=await this.load<Progress>(name,PROGRESS_LIMIT);
      const progress=saved&&cachedProgress(saved.data,credentials.key);
      if(!progress?.items.length)continue;
      totals.total+=progress.items.length;
      totals.unlocked+=progress.items.filter(item=>item.unlocked).length;
      totals.games++;
    }
    return revision===this.revision?totals:{unlocked:0,total:0,games:0};
  }

  /** v1.2: progresso salvo da conta atual para a estante de conquistas. Sem rede. Conta que não serve gera `RaError`. */
  async cachedShelf() {
    const out: { system: number; id: number; title?: string; game?: string; image?: string; items: Achievement[] }[] = [];
    const revision = this.revision;
    const credentials = await this.account();
    if (!credentials) return null;
    const pattern = new RegExp('^progress-([1-9]\\d*)-([1-9]\\d*)-' + accountId(credentials.username) + '\\.json$');
    for (const name of await fs.readdir(this.options.root).catch(() => [] as string[])) {
      const match = name.match(pattern);
      if (!match || out.length >= 5000) continue;
      const saved = await this.load<Progress>(name, PROGRESS_LIMIT);
      const progress = saved && cachedProgress(saved.data, credentials.key);
      if (!progress?.items.length) continue;
      for (const item of progress.items) {
        const badge = item.icon?.slice('gameimg://ra-badge/'.length);
        if (badge && badgeFile.test(badge)) this.knownBadges.add(badge);
      }
      out.push({ system: Number(match[1]), id: Number(match[2]), title: progress.title, game: progress.game, ...(progress.image ? { image: 'gameimg://ra-badge/' + progress.image } : {}), items: progress.items });
      if (progress.image) this.knownBadges.add(progress.image);
    }
    return revision === this.revision ? out : null;
  }

  async forGame(id: unknown, refresh = false): Promise<RaResult> {
    const revision = this.revision;
    try {
      const game = this.options.game(id);
      if (!game || game.missing) return { status: 'missing' };
      if (isRaDisc(game)) return { status: 'disc' };
      const console = RA_CARTS[game.system];
      if (game.kind !== 'rom' || !console) return { status: 'unsupported' };
      const credentials = await this.account();
      if (!credentials) return { status: 'no-key' };
      if (!console.extensions.includes(path.extname(game.path).toLowerCase())) return { status: 'no-match' };
      const md5 = await this.hashes.get(game);
      if (!md5) return { status: 'no-match' };
      if (revision !== this.revision) return { status: 'error' };
      const gameId = (await this.list(console.id, credentials.key, revision))[md5];
      if (!positiveId(gameId)) return { status: 'no-match' };
      if (revision !== this.revision) return { status: 'error' };
      const data = await this.progress(console.id, gameId, credentials, revision, refresh, game.id);
      // Se a ROM mudou enquanto aguardava a rede, descarta o progresso do arquivo anterior.
      if (await this.hashes.get(game) !== md5) return { status: 'no-match' };
      if (revision !== this.revision) return { status: 'error' };
      if (!data.items.length) return { status: 'empty' };
      for (const item of data.items) {
        const name = typeof item.icon === 'string' ? item.icon.slice('gameimg://ra-badge/'.length) : '';
        if (item.icon?.startsWith('gameimg://ra-badge/') && badgeFile.test(name)) {
          this.knownBadges.add(name);
          if (this.knownBadges.size > 8192) this.knownBadges.delete(this.knownBadges.values().next().value!);
        }
      }
      return { status: 'ok', ...data };
    } catch (error) { return { status: 'error', ...(error instanceof RaError ? { reason: error.reason } : {}) }; }
  }

  /** Libera o ícone de uma conquista recebida pelo pop-up (v1.1). */
  allowBadge(name: string) { if (badgeFile.test(name)) this.knownBadges.add(name); }

  async serve(url: URL) {
    if (url.hostname !== 'ra-badge') return null;
    const name = url.pathname.slice(1);
    if (url.search || !badgeFile.test(name) && !gameIcon.test(name) || !this.knownBadges.has(name)) return new Response(null, { status: 404 });
    const file = this.options.imageCache.retroBadgePath(name);
    try {
      const bytes = await this.request('image:' + name, async () => {
        if (await noLinks(file).catch(() => false)) {
          const saved = await readLimited(file, ICON_LIMIT).catch(() => null);
          if (saved) {
            try { imageInfo(saved); return saved; } catch { /* Rebaixa o ícone se a cópia mudou. */ }
          }
        }
        const generation = this.options.imageCache.generation;
        const remote = new URL(gameIcon.test(name) ? '/Images/' + name.slice(1) : '/Badge/' + name, 'https://media.retroachievements.org');
        const response = await (this.options.transport ?? fetch)(remote, { redirect: 'error', signal: AbortSignal.timeout(8000) });
        const payload = await download(response, ICON_LIMIT);
        imageInfo(payload);
        await this.options.imageCache.write(file, payload, generation).catch(() => null);
        return payload;
      });
      const { kind } = imageInfo(bytes);
      return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': 'image/' + (kind === 'jpg' ? 'jpeg' : kind) } });
    } catch { return new Response(null, { status: 404 }); }
  }
}
