// Informações dos jogos retrô (v1.8): ano, estúdio, publicadora, gênero, jogadores e descrição, sem conta nem chave.
//
//  - Wikidata (CC0): o jogo só vale com o nome igual e registrado para o mesmo console.
//  - Wikipédia em português (CC BY-SA): a descrição, sempre do artigo ligado àquele registro, nunca de um nome parecido.
//
// Só preenche o que está vazio. O que a pessoa escreveu, ou apagou de propósito, fica como está.
import { romStem } from './wiiu';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { CatalogStore } from './catalog';
import { bare, cleanName, norm } from './boxArt';
import { displayTitle, validMetaValue, type MetaField, type RetroGame, type RetroMeta } from '../shared/retro';

/** Consoles no Wikidata. */
export const PLATFORMS: Record<string, string> = {
  nes: 'Q172742', snes: 'Q183259', n64: 'Q184839', gc: 'Q182172', wii: 'Q8079', wiiu: 'Q56942', switch: 'Q19610114', gb: 'Q186437', gbc: 'Q203992',
  gba: 'Q188642', nds: 'Q170323', n3ds: 'Q203597', ps1: 'Q10677', ps2: 'Q10680', ps3: 'Q10683', psp: 'Q170325', vita: 'Q188808', xbox: 'Q132020',
  x360: 'Q48263', sms: 'Q209868', md: 'Q10676', saturn: 'Q200912', dc: 'Q184198', pce: 'Q1057377', arcade: 'Q192851',
};
const FIELDS = ['year', 'dev', 'pub', 'genre', 'players', 'desc'] as const satisfies readonly MetaField[];
export type Facts = Pick<RetroMeta, typeof FIELDS[number]>;
const AGAIN = 30 * 864e5;

interface Claim { rank?: string; mainsnak?: { datavalue?: { value?: unknown } } }
interface Entity {
  id: string; labels?: Record<string, { value: string }>; aliases?: Record<string, { value: string }[]>;
  claims?: Record<string, Claim[]>; sitelinks?: Record<string, { title: string }>;
}
export interface GameFactsSources {
  catalog: CatalogStore;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  playing: () => boolean;
  changed: () => void;
  auto: () => boolean;
  /** Intervalo entre pedidos, só para os testes. */
  gap?: number;
}

const clip = (s: string, n: number) => s.length <= n ? s : s.slice(0, s.lastIndexOf(' ', n - 1)).replace(/[\s,;:.]+$/, '') + '…';
/** Primeiros parágrafos, até um tamanho bom de ler na tela. */
function summary(text: string) {
  let out = '';
  for (const p of text.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').split(/\n+/).map(x => x.trim()).filter(Boolean)) {
    if (out && out.length + p.length > 900) break;
    out += (out ? '\n' : '') + p;
  }
  return clip(out, 1500);
}

export class GameFacts {
  private queue = new Map<string, RetroGame>();
  private run?: Promise<void>;
  private last = 0;
  private turn: Promise<unknown> = Promise.resolve();
  private seen?: Promise<Record<string, number>>;
  private stopped = false;
  /** Pedidos da pessoa em andamento: vão mais rápido que os de segundo plano. */
  private urgent = 0;
  constructor(private file: string, private io: GameFactsSources) {}

  private missing(game: RetroGame) {
    const meta = this.io.catalog.retro.meta?.[game.id];
    return FIELDS.filter(f => meta?.[f] === undefined && !meta?.locked.includes(f));
  }

  /** Depois de uma leitura das pastas: jogos sem informações, um por vez e nunca durante uma partida. */
  auto(games: RetroGame[]) {
    if (!this.io.auto()) return;
    for (const g of games) if (!g.hidden && !g.missing && PLATFORMS[g.origin ?? g.system] && this.missing(g).length) this.queue.set(g.id, g);
    this.stopped = false;
    this.run ??= this.work().catch(() => {}).finally(() => { this.run = undefined; });
  }
  stop() { this.stopped = true; this.queue.clear(); }
  idle() { return this.run ?? Promise.resolve(); }

  private async work() {
    let failed = 0;
    while (this.queue.size && !this.stopped) {
      const [id, game] = this.queue.entries().next().value!;
      this.queue.delete(id);
      if (Date.now() - ((await this.history())[id] ?? 0) < AGAIN) continue;
      while (this.io.playing() && !this.stopped) await new Promise(r => setTimeout(r, 3000).unref());
      if (this.stopped || !this.io.auto()) return;
      try { if (await this.fill(game)) this.io.changed(); failed = 0; }
      // Sem internet, ou o site pediu pausa: o resto fica para a próxima leitura.
      catch {
        if (++failed > 4) { this.queue.clear(); return; }
        this.queue.set(id, game);
        await new Promise(r => setTimeout(r, this.io.gap ?? 60_000).unref());
      }
    }
  }

  /** Pedido da pessoa para um jogo. */
  async one(id: unknown): Promise<'filled' | 'complete' | 'none'> {
    const game = this.io.catalog.retro.games.find(g => g.id === id);
    if (!game) throw new Error('Jogo retrô inválido.');
    if (!PLATFORMS[game.origin ?? game.system]) return 'none';
    if (!this.missing(game).length) return 'complete';
    this.urgent++;
    const facts = await this.find(game).finally(() => { this.urgent--; });
    if (!facts) { await this.remember(game.id); return 'none'; }
    return await this.save(game.id, facts) ? 'filled' : 'complete';
  }

  private async fill(game: RetroGame) {
    const facts = await this.find(game);
    if (facts) return this.save(game.id, facts);
    await this.remember(game.id);
    return false;
  }
  private async save(id: string, facts: Facts) {
    const saved = await this.io.catalog.mergeFoundRetroMeta(id, facts);
    await this.remember(id);
    return saved;
  }

  // ---- quem já foi consultado ----
  private history() {
    return this.seen ??= fs.readFile(this.file, 'utf8').then(t => {
      const data: unknown = JSON.parse(t);
      return data && typeof data === 'object' ? Object.fromEntries(Object.entries(data).filter(([, v]) => typeof v === 'number')) as Record<string, number> : {};
    }).catch((): Record<string, number> => ({}));
  }
  private async remember(id: string) {
    const all = await this.history(), temp = this.file + '.' + randomUUID() + '.tmp';
    all[id] = Date.now();
    try { await fs.mkdir(path.dirname(this.file), { recursive: true }); await fs.writeFile(temp, JSON.stringify(all)); await fs.rename(temp, this.file); }
    catch { await fs.unlink(temp).catch(() => {}); }
  }

  // ---- consulta ----
  private names(game: RetroGame) {
    const all = [displayTitle(this.io.catalog.retro, game), game.title];
    if (game.kind === 'rom') all.push(romStem(game.path));
    all.push(...all.map(n => cleanName(n, game.origin ?? game.system)));
    return [...new Set(all.map(n => bare(n).replace(/["\\]/g, ' ').trim().slice(0, 120)).filter(n => norm(n)))];
  }

  async find(game: RetroGame): Promise<Facts | null> {
    const platform = PLATFORMS[game.origin ?? game.system], names = this.names(game), keys = names.map(norm);
    let best: Entity | undefined;
    for (const name of names.filter((n, i) => keys.indexOf(norm(n)) === i)) {
      // Pontuação atrapalha a busca ("Jogo - Subtítulo" no arquivo, "Jogo: Subtítulo" no site); a conferência é pelo nome comparável.
      const words = name.replace(/[^\p{L}\p{N}'’&.]+/gu, ' ').trim();
      const found = await this.ask('www.wikidata.org', { action: 'query', list: 'search', srsearch: `${words} haswbstatement:P400=${platform}`, srlimit: '20' }) as { query?: { search?: { title: string }[] } };
      let ids = (found.query?.search ?? []).map(s => s.title);
      // Nome de uma palavra só: outros jogos citam a palavra e passam na frente. Procura no próprio nome.
      if (!/ /.test(words)) {
        const own = await this.ask('www.wikidata.org', { action: 'query', list: 'search', srsearch: `inlabel:"${words}" haswbstatement:P400=${platform}`, srlimit: '30' }) as typeof found;
        ids = [...new Set([...(own.query?.search ?? []).map(s => s.title), ...ids])];
      }
      ids = ids.filter(id => /^Q\d{1,12}$/.test(id)).slice(0, 50);
      if (!ids.length) continue;
      const list = Object.values(((await this.ask('www.wikidata.org', { action: 'wbgetentities', ids: ids.join('|'), props: 'labels|aliases|claims|sitelinks',
        languages: 'en|pt|pt-br|mul', sitefilter: 'ptwiki' })) as { entities?: Record<string, Entity> }).entities ?? {})
        .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)).filter(e => this.ids(e, 'P400').includes(platform));
      const labels = (e: Entity) => Object.values(e.labels ?? {}).map(l => norm(l.value)), aliases = (e: Entity) => Object.values(e.aliases ?? {}).flat().map(l => norm(l.value));
      best = list.find(e => labels(e).some(l => keys.includes(l))) ?? list.find(e => aliases(e).some(l => keys.includes(l)));
      if (best) break;
    }
    return best ? this.facts(best) : null;
  }

  private values(e: Entity, prop: string) {
    const all = (e.claims?.[prop] ?? []).filter(c => c.rank !== 'deprecated'), top = all.filter(c => c.rank === 'preferred');
    return (top.length ? top : all).map(c => c.mainsnak?.datavalue?.value).filter(v => v !== undefined) as Record<string, unknown>[];
  }
  private ids(e: Entity, prop: string) {
    return this.values(e, prop).map(v => v.id).filter((id): id is string => typeof id === 'string' && /^Q\d{1,12}$/.test(id));
  }

  private async facts(e: Entity): Promise<Facts> {
    const dev = this.ids(e, 'P178').slice(0, 2), pub = this.ids(e, 'P123').slice(0, 2), genre = this.ids(e, 'P136').slice(0, 2);
    const wanted = [...new Set([...dev, ...pub, ...genre])];
    const names = wanted.length ? ((await this.ask('www.wikidata.org', { action: 'wbgetentities', ids: wanted.join('|'), props: 'labels', languages: 'pt-br|pt|mul|en' })) as { entities?: Record<string, Entity> }).entities ?? {} : {};
    const label = (id: string) => { const l = names[id]?.labels; return (l?.['pt-br'] ?? l?.pt ?? l?.mul ?? l?.en)?.value ?? ''; };
    const join = (ids: string[], tidy = (s: string) => s) => clip([...new Set(ids.map(id => tidy(label(id))).filter(Boolean))].join(', '), 200);
    const years = this.values(e, 'P577').map(v => Number(/^\+(\d{4})/.exec(String(v.time))?.[1])).filter(y => y > 1950 && y < 2100);
    const most = Math.max(0, ...this.values(e, 'P1873').map(v => Number(v.amount)).filter(n => Number.isInteger(n) && n > 0 && n < 1000));
    let desc = '';
    const title = e.sitelinks?.ptwiki?.title;
    // Sem o artigo, o resto continua valendo.
    if (title) try {
      const page = await this.ask('pt.wikipedia.org', { action: 'query', prop: 'extracts', exintro: '1', explaintext: '1', redirects: '1', titles: title }) as { query?: { pages?: { extract?: string }[] } };
      desc = summary(page.query?.pages?.[0]?.extract ?? '');
    } catch { /* fica para a próxima */ }
    const out: Facts = {
      year: years.length ? Math.min(...years) : undefined, dev: join(dev), pub: join(pub),
      genre: join(genre, s => { const t = s.replace(/^(?:v[ií]deo ?)?jogos? (?:eletrônicos?|eletrónicos?)?(?: ?de )?/i, '').trim() || s; return t[0].toUpperCase() + t.slice(1); }),
      players: most ? most === 1 ? '1' : `1 a ${most}` : undefined, desc: desc || undefined,
    };
    return Object.fromEntries(Object.entries(out).filter(([k, v]) => v !== undefined && validMetaValue(k as MetaField, v))) as Facts;
  }

  /** Um pedido por vez, com intervalo; se o site pedir pausa, espera uma vez. */
  private ask(host: 'www.wikidata.org' | 'pt.wikipedia.org', params: Record<string, string>) {
    const next = this.turn.then(async () => {
      const url = new URL(`https://${host}/w/api.php`);
      for (const [k, v] of Object.entries({ format: 'json', formatversion: '2', ...params })) url.searchParams.set(k, v);
      for (let attempt = 0; ; attempt++) {
        const wait = this.last + (this.io.gap ?? (this.urgent ? 700 : 5000)) - Date.now();
        if (wait > 0) await new Promise(r => setTimeout(r, wait));
        this.last = Date.now();
        const res = await this.io.fetch(url.href, { headers: { 'User-Agent': 'GameModeLauncher' }, redirect: 'error', signal: AbortSignal.timeout(20_000) });
        if (res.ok) {
          const text = await res.text();
          if (text.length > 8e6) throw new Error('Resposta acima do limite.');
          return JSON.parse(text) as unknown;
        }
        await res.body?.cancel();
        if (![429, 503].includes(res.status) || attempt) throw new Error('Não foi possível consultar a Wikipédia agora. Tente de novo em um minuto.');
        await new Promise(r => setTimeout(r, Math.min(30, Math.max(1, Number(res.headers.get('retry-after')) || 5)) * (this.io.gap === 0 ? 1 : 1000)));
      }
    });
    this.turn = next.catch(() => {});
    return next;
  }
}
