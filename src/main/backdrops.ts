// Robô de fundos do PC (v1.8): procura um fundo mais bonito para os jogos da Steam, da Epic, da GOG e de fora das lojas.
//
//  - Fontes: base aberta do LaunchBox (o mesmo pacote das artes do Retrô) e, se o jogo não tem fundo nenhum, imagens da página da Steam.
//  - Casa pelo código da Steam ou pelo nome idêntico. Só troca quando a imagem nova é claramente melhor (backdropScore.ts).
//  - Nunca mexe no que a pessoa escolheu. A interface escolhe por token.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { likeness, norm, bare, type PcEntry } from './boxArt';
import { backdropScore, better } from './backdropScore';
import type { BackdropOption, BackdropOptions } from '../shared/backdrops';
import type { Game } from '../shared/types';

const DAY = 864e5, LIMIT = 25 * 1024 ** 2;
export interface Sample { pixels: Uint8Array; w: number; h: number; /** Altura da imagem original. */ height: number }
export interface BackdropSources {
  /** Lista do LaunchBox. `fetch` baixa a base se ela faltar. */
  base: (fetch: boolean) => Promise<PcEntry[] | null>;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** Fundo original da Steam. */
  steam: (appId: number) => Promise<Buffer | null>;
  /** Miniatura da parte que aparece na tela. null = não é imagem. */
  sample: (bytes: Buffer) => Sample | null;
  /** JPEG com no máximo `width` de largura. */
  shrink: (bytes: Buffer, width: number) => Buffer;
  auto: () => boolean;
  playing: () => boolean;
  changed: () => void;
  /** Fundo da SteamGridDB escolhido pela pessoa. */
  chosen: (game: Game) => boolean;
  now?: () => number;
  pause?: number;
}
interface Kept { source: 'auto' | 'manual'; at: number; /** Ausente = fica a arte original. */ file?: string; cover?: string }
type Found = BackdropOption & { url: string };
const FILE = /^[a-f0-9]{16}-[a-f0-9]{12}\.jpg$/;
const gameId = (id: unknown): id is string => typeof id === 'string' && /^(steam|epic|gog|local):.{1,250}$/.test(id);

export class Backdrops {
  private saved?: Promise<Record<string, Kept>>;
  private queue = new Map<string, Game>();
  private running?: Promise<void>;
  private notice?: NodeJS.Timeout;
  private tokens = new Map<string, { id: string; url: string; bytes?: Promise<Buffer> }>();
  private busy: Promise<unknown> = Promise.resolve();
  private stopped = false;
  constructor(private root: string, private io: BackdropSources) {}
  private get now() { return (this.io.now ?? Date.now)(); }

  private load() {
    return this.saved ??= fs.readFile(path.join(this.root, 'fundos.json'), 'utf8').then(text => {
      const out: Record<string, Kept> = {};
      for (const [id, k] of Object.entries(JSON.parse(text) as Record<string, Kept>)) if (gameId(id) && ['auto', 'manual'].includes(k?.source) && Number.isFinite(k.at))
        out[id] = { source: k.source, at: k.at, ...(typeof k.file === 'string' && FILE.test(k.file) && { file: k.file }), ...(typeof k.cover === 'string' && FILE.test(k.cover) && { cover: k.cover }) };
      return out;
    }).catch((): Record<string, Kept> => ({}));
  }
  /** Grava um jogo de cada vez e apaga a imagem que saiu. */
  private keep(id: string, next: Kept | undefined) {
    const work = this.busy.then(async () => {
      const all = await this.load(), before = all[id];
      if (next) all[id] = next; else delete all[id];
      await fs.mkdir(this.root, { recursive: true });
      const file = path.join(this.root, 'fundos.json');
      await fs.writeFile(file + '.tmp', JSON.stringify(all));
      await fs.rename(file + '.tmp', file);
      for (const old of [before?.file, before?.cover]) if (old && old !== next?.file && old !== next?.cover) await fs.unlink(path.join(this.root, old)).catch(() => {});
    });
    this.busy = work.catch(() => {});
    return work;
  }
  private async store(id: string, bytes: Buffer, width: number) {
    const small = this.io.shrink(bytes, width), file = createHash('sha256').update(id).digest('hex').slice(0, 16) + '-' + createHash('sha256').update(small).digest('hex').slice(0, 12) + '.jpg';
    await fs.mkdir(this.root, { recursive: true });
    await fs.writeFile(path.join(this.root, file), small);
    return file;
  }

  /** Põe o fundo guardado em cada jogo da biblioteca. */
  async attach<T extends Game>(games: T[]) {
    const all = await this.load();
    for (const g of games) {
      const kept = all[g.id];
      if (kept?.file) g.backdrop = 'gameimg://fundo/' + kept.file; else delete g.backdrop;
      if (kept?.cover && g.source !== 'steam' && !g.cover && !g.artAppId) g.cover = 'gameimg://fundo/' + kept.cover;
    }
    return games;
  }

  // ---- busca ----
  private async get(url: string, limit = LIMIT) {
    const res = await this.io.fetch(url, { headers: { 'User-Agent': 'GameModeLauncher' }, redirect: 'error', signal: AbortSignal.timeout(30_000) });
    if (!res.ok || !res.body) { await res.body?.cancel(); throw new Error('Resposta indisponível.'); }
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
      if ((size += part.byteLength) > limit) throw new Error('Resposta acima do limite.');
      parts.push(part);
    }
    return Buffer.concat(parts, size);
  }
  private launchbox = (file: string) => 'https://images.launchbox-app.com/' + encodeURIComponent(file);
  /** O jogo certo na base: código da Steam ou, sem ele, o nome idêntico quando só um jogo tem esse nome. */
  private match(base: PcEntry[], game: Game) {
    const app = game.source === 'steam' ? game.appId : game.artAppId ?? 0, name = norm(bare(game.name));
    const byApp = app ? base.filter(e => e.s === app) : [];
    if (byApp.length) return byApp;
    const same = base.filter(e => e.n.includes(name)), exact = same.filter(e => e.n[0] === name), list = exact.length ? exact : same;
    return list.length === 1 ? list : [];
  }
  private async screenshots(app: number): Promise<{ thumb: string; full: string }[]> {
    const body = JSON.parse((await this.get(`https://store.steampowered.com/api/appdetails?appids=${app}&filters=screenshots`, 2e6)).toString()) as Record<string, { data?: { screenshots?: { path_thumbnail?: unknown; path_full?: unknown }[] } }>;
    const ok = (u: unknown): u is string => typeof u === 'string' && /^https:\/\/[a-z0-9.-]+\.steamstatic\.com\//.test(u);
    return (body[app]?.data?.screenshots ?? []).flatMap(s => ok(s.path_thumbnail) && ok(s.path_full) ? [{ thumb: s.path_thumbnail, full: s.path_full }] : []).slice(0, 12);
  }
  private score(bytes: Buffer) {
    const s = this.io.sample(bytes);
    return s && { score: backdropScore(s.pixels, s.w, s.h), sharp: s.height >= 1000 };
  }

  /** Depois de cada leitura da biblioteca: olha em silêncio os jogos que ainda não foram vistos. */
  auto(games: Game[]) {
    if (!this.io.auto()) return;
    for (const g of games) if (gameId(g.id)) this.queue.set(g.id, { ...g });
    this.running ??= this.work().catch(() => {}).finally(() => { this.running = undefined; });
  }
  idle() { return this.running ?? Promise.resolve(); }
  stop() { this.stopped = true; this.queue.clear(); clearTimeout(this.notice); }

  private async work() {
    const all = await this.load();
    const due = (g: Game) => {
      const k = all[g.id];
      return !this.io.chosen(g) && (!k || k.source === 'auto' && !k.file && this.now - k.at > 30 * DAY);
    };
    for (const [id, g] of this.queue) if (!due(g)) this.queue.delete(id);
    if (!this.queue.size) return;
    const base = await this.io.base(true);
    if (!base) { this.queue.clear(); return; }
    while (this.queue.size && !this.stopped) {
      const [id, game] = this.queue.entries().next().value!;
      this.queue.delete(id);
      while (this.io.playing() && !this.stopped) await new Promise(r => setTimeout(r, 3000).unref());
      if (this.stopped || !this.io.auto()) return;
      if (!due(game)) continue;
      const found = await this.best(base, game).catch(() => undefined);
      if (!found || !due(game)) continue; // sem rede: tenta na próxima leitura
      await this.keep(id, { source: 'auto', at: this.now, ...found });
      if (found.file || found.cover) this.notify();
      await new Promise(r => setTimeout(r, this.io.pause ?? 400).unref());
    }
  }
  /** Várias trocas seguidas viram um aviso só, para a Home não ficar se redesenhando. */
  private notify(now = false) {
    if (now) { clearTimeout(this.notice); this.notice = undefined; this.io.changed(); return; }
    this.notice ??= setTimeout(() => { this.notice = undefined; this.io.changed(); }, this.io.pause === 0 ? 0 : 6000).unref();
  }

  private async best(base: PcEntry[], game: Game): Promise<{ file?: string; cover?: string }> {
    const app = game.source === 'steam' ? game.appId : game.artAppId ?? 0, entries = this.match(base, game);
    const original = app ? await this.io.steam(app) : null, now = original && this.score(original);
    let top: { bytes: Buffer; score: number; sharp: boolean } | undefined, failed = 0;
    const urls = entries.flatMap(e => e.i).slice(0, 4).map(this.launchbox);
    for (const url of urls) {
      try {
        const bytes = await this.get(url), s = this.score(bytes);
        if (s && (!top || s.score > top.score)) top = { bytes, ...s };
        if (top && top.score > .95) break;
      } catch { failed++; }
    }
    if (urls.length && failed === urls.length) throw new Error('Sem rede.');
    // Só quando não há fundo nenhum: uma cena do próprio jogo.
    if (!top && !now && app) {
      let pick: { full: string; score: number } | undefined;
      for (const shot of (await this.screenshots(app)).slice(0, 6)) {
        const s = await this.get(shot.thumb, 4e6).then(b => this.score(b), () => null);
        if (s && (!pick || s.score > pick.score)) pick = { full: shot.full, score: s.score };
      }
      if (pick) { const bytes = await this.get(pick.full), s = this.score(bytes); if (s) top = { bytes, ...s }; }
    }
    const out: { file?: string; cover?: string } = {};
    // Empate: vence a imagem com mais definição, porque o banner da Steam tem só 620 pontos de altura.
    if (top && (better(top.score, now ? now.score : null) || now && top.sharp && !now.sharp && top.score > now.score - .03)) out.file = await this.store(game.id, top.bytes, 2560);
    // Jogo de fora da Steam sem capa: a frente da caixa.
    const cover = game.source !== 'steam' && !game.cover && !app ? entries.find(e => e.c)?.c : undefined;
    if (cover) out.cover = await this.get(this.launchbox(cover)).then(b => this.io.sample(b) ? this.store(game.id, b, 900) : undefined).catch(() => undefined);
    return out;
  }

  // ---- escolha à mão ----
  async options(game: Game, query?: unknown): Promise<BackdropOptions> {
    if (query !== undefined && (typeof query !== 'string' || query.length > 200)) throw new Error('Busca inválida.');
    const base = await this.io.base(false), app = game.source === 'steam' ? game.appId : game.artAppId ?? 0, text = norm((query as string | undefined) ?? '');
    let similar = false, entries: PcEntry[] = [];
    if (base) {
      const name = norm(bare(game.name));
      if (text) entries = base.filter(e => e.i.length && e.n.some(n => text.split(' ').every(w => (' ' + n).includes(' ' + w)))).sort((a, b) => a.n[0].length - b.n[0].length).slice(0, 12);
      else { entries = this.match(base, game).filter(e => e.i.length); if (!entries.length) entries = base.filter(e => e.i.length && e.n.includes(name)); }
      if (!entries.length) {
        const near = base.flatMap(e => { const s = e.i.length ? Math.max(...e.n.map(n => likeness(text || name, n))) : 0; return s >= .5 ? [{ e, s }] : []; });
        entries = near.sort((a, b) => b.s - a.s).slice(0, 8).map(x => x.e);
        similar = entries.length > 0;
      }
    }
    const found: Omit<Found, 'token'>[] = entries.flatMap(e => e.i.map(f => ({ label: e.t, source: 'LaunchBox' as const, url: this.launchbox(f) }))).slice(0, 24);
    if (!text && app) found.push(...(await this.screenshots(app).catch(() => [])).map((s, i) => ({ label: `Cena do jogo ${i + 1}`, source: 'Steam' as const, url: s.full })));
    const items = found.map(({ url, ...f }) => { const token = randomUUID(); this.tokens.set(token, { id: game.id, url }); return { token, ...f }; });
    while (this.tokens.size > 120) this.tokens.delete(this.tokens.keys().next().value!);
    const kept = (await this.load())[game.id];
    return { items, title: (query as string | undefined)?.trim() || bare(game.name), similar: similar || undefined, base: !!base, current: kept?.file ? kept.source : 'original', locked: kept?.source === 'manual' };
  }
  /** token = uma das opções; null = arte original; 'auto' = o robô escolhe de novo. */
  async pick(game: Game, token: unknown) {
    if (!gameId(game.id)) throw new Error('Jogo inválido.');
    const cover = (await this.load())[game.id]?.cover;
    if (token === 'auto') {
      const base = await this.io.base(true);
      if (!base) throw new Error('Não consegui baixar a lista de fundos agora. Confira a conexão.');
      await this.keep(game.id, { source: 'auto', at: this.now, ...(cover && { cover }), ...await this.best(base, game) });
    } else if (token === null) await this.keep(game.id, { source: 'manual', at: this.now, ...(cover && { cover }) });
    else {
      const item = typeof token === 'string' ? this.tokens.get(token) : undefined;
      if (!item || item.id !== game.id) throw new Error('A lista mudou. Abra a busca de novo.');
      await this.own(game, await this.get(item.url));
      return;
    }
    this.notify(true);
  }
  /** Imagem da pessoa ou opção escolhida: fica travada. */
  async own(game: Game, bytes: Buffer) {
    if (!gameId(game.id)) throw new Error('Jogo inválido.');
    if (bytes.length > LIMIT || !this.io.sample(bytes)) throw new Error('Essa imagem não pôde ser lida. Use JPG, PNG ou WebP de até 25 MB.');
    const cover = (await this.load())[game.id]?.cover;
    await this.keep(game.id, { source: 'manual', at: this.now, file: await this.store(game.id, bytes, 2560), ...(cover && { cover }) });
    this.notify(true);
  }

  /** gameimg://fundo/<arquivo> e gameimg://fundo-opcao/<token> */
  async serve(url: URL): Promise<Response | null> {
    if (url.hostname !== 'fundo' && url.hostname !== 'fundo-opcao') return null;
    const headers = { 'content-type': 'image/jpeg', 'access-control-allow-origin': '*' };
    try {
      const name = url.pathname.slice(1);
      if (url.hostname === 'fundo') {
        if (!FILE.test(name)) throw new Error();
        return new Response(new Uint8Array(await fs.readFile(path.join(this.root, name))), { headers: { ...headers, 'cache-control': 'max-age=86400' } });
      }
      const item = this.tokens.get(name);
      if (!item) throw new Error();
      item.bytes ??= this.get(item.url).then(b => this.io.shrink(b, 640)).catch(e => { item.bytes = undefined; throw e; });
      return new Response(new Uint8Array(await item.bytes), { headers: { ...headers, 'cache-control': 'no-store' } });
    } catch { return new Response(null, { status: 404, headers: { 'access-control-allow-origin': '*' } }); }
  }
}
