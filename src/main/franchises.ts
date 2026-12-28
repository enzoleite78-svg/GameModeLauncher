// Robô das franquias: agrupa os jogos da biblioteca pela franquia que a Steam guarda neste PC. Só leitura local, sem internet.
// Franquia feita à mão nunca muda sozinha: ela só recebe sugestões.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import type { Franchise, FranchiseMemory, FranchiseNotice, FranchiseRobotState, FranchiseSuggestion, Organization } from '../shared/organization';
import { pcId } from '../shared/stores';
import type { Game } from '../shared/types';
import { bare, norm } from './boxArt';
import type { CatalogStore } from './catalog';
import { appInfoFiles, child, readAppInfo, type Node } from './steamCloud';

export type RobotGame = Pick<Game, 'id' | 'name' | 'artAppId'>;
/** O que a Steam sabe de um jogo: franquias, estúdio e editora, e lançamento. `off` = demonstração, programa ou trilha. */
export interface Facts { series: string[]; studios: string[]; date: number; off?: boolean }

const steamApp = (g: RobotGame) => g.id.startsWith('steam:') ? Number(g.id.slice(6)) : 0;
const clean = (v: unknown) => typeof v === 'string' ? v.replace(/[\x00-\x1f\x7f™®©]/g, ' ').replace(/\s+/g, ' ').trim() : '';
const tidy = (s: string) => norm(s.replace(/[™®©]/g, ''));

export function factsOf(raw: Node): Facts {
  const common = child(child(raw, 'appinfo') ?? raw, 'common'), series: string[] = [], studios: string[] = [];
  for (const a of Object.values(child(common, 'associations') ?? {})) {
    if (typeof a !== 'object') continue;
    const name = clean(a.name).slice(0, 60).trim();
    if (name) (a.type === 'franchise' ? series : a.type === 'developer' || a.type === 'publisher' ? studios : []).push(name);
  }
  const dates = [common?.original_release_date, common?.steam_release_date].map(Number).filter(n => n > 0);
  return { series, studios, date: dates.length ? Math.min(...dates) : 0, ...(String(common?.type ?? 'game').toLowerCase() !== 'game' && { off: true }) };
}

// ---- nomes ----
const COMPANY = /\b(inc|llc|ltd|limited|gmbh|co|corp|corporation|sa|ab|oy|company|games?|studios?|interactive|entertainment|software|softworks|publishing|digital)\b/g;
const company = (s: string) => { const all = tidy(s); return all.replace(COMPANY, ' ').replace(/\s+/g, ' ').trim() || all; };
const glued = (s: string) => tidy(s).replace(/ /g, '');
/** Assinaturas, selos e editoras que se cadastram como franquia: "Casa Games", "CasaStudios", "EA Play". */
const LABEL = /(?:games?|studios?|software|softworks|interactive|entertainment|publishing)$|^(?:ea (?:play|originals|sports)|ubisoft|xbox|playstation|nintendo|steam)\b/;
const TRIAL = /\b(?:(?:closed|open|public|technical) (?:beta|alpha|test)|beta|demo|playtest|test server)$/;
const seriesKey = (s: string) => { const all = tidy(s); return all.replace(/ (franchise|series|saga|collection)$/, '') || all; };
const EDITION = / (?:(?:[a-z0-9]+ )?edition|edicao(?: [a-z0-9]+){0,3}|game of year(?: edition)?|goty|definitive|complete|deluxe|ultimate|enhanced|remaster(?:ed)?|remake|redux|hd|directors cut)$/;
/** `norm` já trocou os outros algarismos romanos. */
const NUMBER = / (?:\d{1,4}|2k\d\d|i|x)$/;
/** "Estrada 3: Edição de Ouro" → "estrada". O número só sai do fim, e nunca é o nome inteiro. */
export function baseTitle(name: string) {
  let s = tidy(bare(name)), was = '';
  while (s !== was) { was = s; s = s.replace(EDITION, ''); }
  return s.replace(NUMBER, '');
}
/** Sempre o mesmo id para o mesmo nome: dois PCs da conta chegam à mesma franquia. */
export function franchiseId(key: string) {
  const h = createHash('sha1').update('franquia:' + key).digest('hex');
  return `series:${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

// ---- decidir ----
interface Item { id: string; name: string; title: string; base: string; series: Map<string, string>; studios: Set<string>; known: boolean; date: number }
interface Group { key: string; name: string; items: Item[]; studios: Set<string>; bases: Set<string> }
export interface Plan { organization: Organization; memory: FranchiseMemory; created: Franchise[]; added: { franchise: Franchise; gameIds: string[] }[]; suggestions: FranchiseSuggestion[] }

const meets = (a: Set<string>, b: Set<string>) => { for (const x of a) if (b.has(x)) return true; return false; };
/** O mesmo jogo em duas lojas conta uma vez. */
const distinct = (items: Item[]) => new Set(items.map(i => i.title)).size;
const byDate = (a: Item, b: Item) => (a.date || Infinity) - (b.date || Infinity) || a.name.localeCompare(b.name, 'pt-BR', { numeric: true }) || (a.id < b.id ? -1 : 1);
/** O nome mais usado; no empate, sempre o mesmo. */
function common(names: string[]) {
  const n = new Map<string, number>();
  for (const x of names) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
}
const push = <K, V>(map: Map<K, V[]>, key: K, value: V) => { const list = map.get(key); if (list) list.push(value); else map.set(key, [value]); };

/** Não lê nem grava nada: diz como a organização ficaria. */
export function planFranchises(games: RobotGame[], facts: ReadonlyMap<number, Facts>, organization: Organization, memory: FranchiseMemory): Plan {
  const hidden = new Set(organization.hidden), byTitle = new Map<string, Facts>(), seen = new Set<string>(), items: Item[] = [];
  for (const g of games) { const f = facts.get(steamApp(g)); if (f && !f.off) byTitle.set(tidy(g.name), f); }
  // O nome de qualquer estúdio conhecido também não junta: um jogo pode trazer a editora só como franquia.
  const makers = new Set([...facts.values()].flatMap(f => f.studios.flatMap(s => [company(s), glued(s)])));
  for (const g of games) {
    if (!pcId(g.id) || seen.has(g.id) || hidden.has(g.id)) continue;
    seen.add(g.id);
    const title = tidy(g.name) || clean(g.name).toLowerCase();
    // Fora da Steam vale o jogo de nome igual que ela conhece.
    const f = steamApp(g) ? facts.get(steamApp(g)) : byTitle.get(title) ?? facts.get(g.artAppId ?? 0);
    if (!title || f?.off || TRIAL.test(title)) continue;
    const studios = new Set(f?.studios.map(company)), series = new Map<string, string>();
    // Muita editora se cadastra como franquia dos próprios jogos: isso não junta nada.
    for (const s of f?.series ?? []) if (seriesKey(s) && !LABEL.test(tidy(s)) && !makers.has(company(s)) && !makers.has(glued(s))) series.set(seriesKey(s), s);
    items.push({ id: g.id, name: g.name, title, base: baseTitle(g.name), series, studios, known: !!f, date: f?.date ?? 0 });
  }
  const byId = new Map(items.map(i => [i.id, i]));

  // 1. A franquia da Steam. Com duas, vale a que tem mais jogos; empate fica de fora.
  const all = new Map<string, Item[]>(), groups = new Map<string, Group>(), loose: Item[] = [];
  for (const i of items) for (const key of i.series.keys()) push(all, key, i);
  const size = new Map([...all].map(([key, list]) => [key, distinct(list)]));
  for (const i of items) {
    if (!i.series.size) { loose.push(i); continue; }
    const [first, second] = [...i.series.keys()].sort((a, b) => size.get(b)! - size.get(a)!);
    if (second !== undefined && size.get(first) === size.get(second)) continue;
    const g = groups.get(first) ?? { key: first, name: common(all.get(first)!.map(x => x.series.get(first)!.replace(/(\S) (?:franchise|series)$/i, '$1'))), items: [], studios: new Set(), bases: new Set([first]) };
    groups.set(first, g);
    g.items.push(i);
    i.studios.forEach(s => g.studios.add(s));
    if (i.base.length > 2) g.bases.add(i.base);
  }

  // 2. Sem franquia: o mesmo título, sem número nem edição, do mesmo estúdio, e um grupo só.
  const byBase = new Map<string, Group[]>(), left: Item[] = [], entering: [Group, Item][] = [];
  for (const g of groups.values()) for (const b of g.bases) push(byBase, b, g);
  for (const i of loose) {
    const fits = (byBase.get(i.base) ?? []).filter(g => meets(g.studios, i.studios));
    if (fits.length === 1) entering.push([fits[0], i]); else if (!fits.length) left.push(i);
  }
  for (const [g, i] of entering) g.items.push(i);

  // Franquias apagadas pela pessoa: valem pelo nome ou, com outro nome, por ter no grupo a maior parte dos jogos, e pelo menos dois.
  // A conta é sobre a lista toda, não só sobre o que já carregou. `sure`: tudo carregou e só cabe em um grupo.
  const lost = Object.values(memory.gone ?? {}).map(f => ({ key: seriesKey(f.name), gameIds: f.gameIds, sure: f.gameIds.every(id => (byId.get(id)?.series.size ?? 2) < 2) }));
  const most = (f: typeof lost[number], ids: Set<string>) => { const n = f.gameIds.filter(id => ids.has(id)).length; return n > 1 && n * 2 > f.gameIds.length; };
  const erased = (key: string, ids: Set<string>) => lost.filter(f => f.key === key || most(f, ids));
  const banned: Group[] = [];
  let learned = false;
  const made: Record<string, string[]> = { ...memory.made }, refused = new Set(memory.no), auto = (f: Franchise) => Object.hasOwn(memory.made, f.id);
  let franchises = organization.franchises;
  const manual = franchises.filter(f => !auto(f)), placed = new Set(Object.values(memory.made).flat());
  for (const f of franchises) if (auto(f)) f.gameIds.forEach(id => placed.add(id));
  const created: Franchise[] = [], added: Plan['added'] = [], suggestions: FranchiseSuggestion[] = [];
  const suggest = (f: Franchise, list: Item[]) => {
    for (const i of list) if (!f.gameIds.includes(i.id) && !refused.has(f.id + '|' + i.id)) {
      const old = suggestions.find(s => s.franchise === f.id);
      if (old) old.gameIds.push(i.id); else suggestions.push({ id: 'add:' + f.id, franchise: f.id, name: f.name, gameIds: [i.id] });
    }
  };
  /** A franquia que a pessoa já fez para este grupo: o mesmo nome, ou só com jogos dele. */
  const own = (key: string, ids: Set<string>) => manual.find(f => seriesKey(f.name) === key || f.gameIds.length > 1 && f.gameIds.every(id => ids.has(id)));

  /** Grava a recusa, para valer mesmo sem os jogos antigos por perto. Com a lista incompleta não grava: na próxima vez decide de novo. */
  const ban = (id: string, old: typeof lost, ids: Set<string>) => { if (!Object.hasOwn(made, id) && old.some(f => f.sure && most(f, ids))) { made[id] = []; learned = true; } };

  for (const g of [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))) {
    const id = franchiseId(g.key), ids = new Set(g.items.map(i => i.id)), mine = own(g.key, ids), now = franchises.find(f => f.id === id);
    const old = erased(g.key, ids), taken = new Set(old.flatMap(f => f.gameIds));
    const fresh = g.items.filter(i => !placed.has(i.id) && !taken.has(i.id)).sort(byDate);
    if (mine) { suggest(mine, fresh); continue; }
    if (!now && (old.length || Object.hasOwn(made, id))) { ban(id, old, ids); banned.push(g); continue; }
    if (!fresh.length) continue;
    if (!Object.hasOwn(made, id) && distinct(fresh) < 2) { left.push(...fresh); continue; }
    if (now && auto(now)) {
      const ids = [...now.gameIds], known = ids.flatMap(x => byId.get(x) ?? []), kept = known.every((x, n) => !n || byDate(known[n - 1], x) < 0);
      const more = fresh.filter(i => !ids.includes(i.id));
      for (const i of more) {
        // A pessoa mudou a ordem: o novo vai para o fim.
        const before = kept ? ids.findIndex(x => byId.has(x) && byDate(i, byId.get(x)!) < 0) : -1;
        ids.splice(before < 0 ? ids.length : before, 0, i.id);
      }
      if (!more.length) continue;
      const next = { ...now, gameIds: ids };
      franchises = franchises.map(f => f === now ? next : f);
      added.push({ franchise: next, gameIds: more.map(i => i.id) });
      made[id] = [...new Set([...made[id], ...more.map(i => i.id)])];
    } else if (!now && !Object.hasOwn(made, id)) {
      const next = { id, name: g.name, gameIds: fresh.map(i => i.id) };
      franchises = [...franchises, next];
      created.push(next);
      made[id] = [...next.gameIds];
    }
  }

  // 3. Só o título parecido: o robô não mexe, só sugere.
  const titles = new Map<string, Item[]>(), names = new Map<string, Franchise[]>();
  for (const i of left) if (i.base.length > 2 && !placed.has(i.id)) push(titles, i.base, i);
  for (const f of franchises) for (const b of new Set([seriesKey(f.name), ...f.gameIds.flatMap(id => byId.get(id)?.base ?? [])])) push(names, b, f);
  for (const [base, list] of titles) {
    const near = names.get(base) ?? [], ids = new Set(list.map(i => i.id)), old = erased(base, ids), taken = new Set(old.flatMap(f => f.gameIds));
    if (near.length > 1) continue;
    if (near.length) {
      const studios = new Set(near[0].gameIds.flatMap(id => [...byId.get(id)?.studios ?? []]));
      suggest(near[0], list.filter(i => !taken.has(i.id) && (!i.studios.size || !studios.size || meets(i.studios, studios))));
      continue;
    }
    if (old.length) { ban(franchiseId(base), old, ids); continue; }
    // Estúdios que não batem são jogos diferentes com nome parecido.
    const votes = new Map<string, number>();
    for (const i of list) for (const s of i.studios) votes.set(s, (votes.get(s) ?? 0) + 1);
    const main = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0], ok = list.filter(i => !i.studios.size || i.studios.has(main!)).sort(byDate), id = franchiseId(base);
    if (banned.some(g => g.bases.has(base) && ok.every(i => !i.studios.size || meets(i.studios, g.studios)))) continue;
    if (distinct(ok) > 1 && !Object.hasOwn(made, id) && !refused.has(id)) suggestions.push({ id: 'new:' + id, name: clean(ok[0].name).replace(/[\s:–-]*\d{1,4}$/, '').slice(0, 60).trim() || clean(ok[0].name).slice(0, 60).trim(), gameIds: ok.map(i => i.id) });
  }
  const changed = created.length || added.length;
  return { organization: changed ? { ...organization, franchises } : organization, memory: changed || learned ? { ...memory, made } : memory, created, added, suggestions };
}

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
export function noticeText(created: Franchise[], added: Plan['added']) {
  const inside = created.reduce((n, f) => n + f.gameIds.length, 0), extra = added.reduce((n, a) => n + a.gameIds.length, 0);
  const first = created.length ? `Criei ${many(created.length, 'franquia', 'franquias')} com ${many(inside, 'jogo', 'jogos')}` : '';
  if (!added.length) return first + '.';
  const where = added.length === 1 ? `em ${added[0].franchise.name}` : `em ${added.length} franquias`;
  return first ? `${first} e coloquei ${many(extra, 'jogo novo', 'jogos novos')} ${where}.` : `Coloquei ${many(extra, 'jogo novo', 'jogos novos')} ${where}.`;
}

// ---- rodar ----
interface Saved { seen: Set<string>; facts: Map<number, Facts> }
const texts = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 200 && v.every(x => typeof x === 'string' && x.length <= 200);
const goodFacts = (f: Facts) => !!f && typeof f === 'object' && texts(f.series) && texts(f.studios) && Number.isFinite(f.date) && (f.off === undefined || f.off === true);

export interface FranchiseRobotOptions {
  /** O que já foi visto neste PC. Sem ele, ou com defeito, o robô só lê tudo de novo. */
  file: string;
  catalog: CatalogStore;
  steam: () => string | null;
  /** "Organizar sozinho". */
  enabled: () => boolean;
  playing: () => boolean;
  /** A organização mudou por aqui: a tela precisa ler de novo. */
  changed: () => void;
  now?: () => number;
}
/** Os dados da Steam estavam lá e nada pôde ser lido: tenta de novo só depois disto. */
const RETRY = 10 * 60_000;
/** "Vale", "Vale e Rio" ou "5 franquias". */
const listed = (names: string[]) => names.length > 3 ? names.length + ' franquias' : names.join(', ').replace(/, ([^,]*)$/, ' e $1');
export class FranchiseRobot {
  private saved?: Promise<Saved>;
  private queue: Promise<unknown> = Promise.resolve();
  private games: RobotGame[] = [];
  /** `mark`: até onde iam as edições da pessoa quando o robô gravou. */
  private last?: { notice: FranchiseNotice; created: Franchise[]; added: Plan['added']; mark: number };
  private retryAt = 0;
  constructor(private readonly o: FranchiseRobotOptions) {}

  private load() {
    return this.saved ??= fs.readFile(this.o.file, 'utf8').then((text): Saved => {
      const raw = JSON.parse(text) as { version: number; seen: unknown; facts: Record<string, Facts> };
      if (raw.version !== 1 || !Array.isArray(raw.seen)) throw new Error('formato');
      return { seen: new Set(raw.seen.filter(pcId)), facts: new Map(Object.entries(raw.facts).filter(([id, f]) => Number(id) > 0 && goodFacts(f)).map(([id, f]) => [Number(id), f])) };
    }).catch((): Saved => ({ seen: new Set(), facts: new Map() }));
  }
  private async keep(s: Saved) {
    await fs.writeFile(this.o.file + '.tmp', JSON.stringify({ version: 1, seen: [...s.seen], facts: Object.fromEntries(s.facts) }));
    await fs.rename(this.o.file + '.tmp', this.o.file);
  }
  private one<T>(work: () => Promise<T>): Promise<T> { const go = this.queue.then(work); this.queue = go.catch(() => {}); return go; }

  /** A biblioteca inteira, sempre que ela carregar. Sem jogo novo, não lê nem grava nada. null = nada mudou. */
  offer(games: RobotGame[]): Promise<FranchiseNotice | null> {
    this.games = games;
    return this.one(async () => {
      const wait = () => !this.o.enabled() || this.o.playing() || this.o.catalog.snapshot().readOnly;
      if (wait()) return null;
      const saved = await this.load();
      const now = this.o.now ?? Date.now;
      if (games.every(g => saved.seen.has(g.id)) || now() < this.retryAt) return null;
      const facts = new Map(saved.facts), wanted = new Set(games.map(g => steamApp(g) || g.artAppId || 0).filter(id => id && !facts.has(id)));
      const root = this.o.steam();
      let read = !root || !wanted.size;
      if (root && wanted.size) for (const file of await appInfoFiles(root)) {
        // Um arquivo por vez, dando lugar à tela. Abriu um jogo: fica para a próxima.
        await new Promise<void>(resolve => setImmediate(resolve));
        if (wait()) return null;
        try { readAppInfo(await fs.readFile(file), wanted, facts, factsOf); read = true; } catch { /* outra parte pode servir */ }
      }
      if (wait()) return null;
      // Nada foi lido: os jogos continuam sendo novos, e uma próxima lista tenta outra vez.
      if (!read && facts.size === saved.facts.size) { this.retryAt = now() + RETRY; return null; }
      let plan!: Plan, mark = 0;
      await this.o.catalog.updateFranchises((organization, memory) => { mark = this.o.catalog.franchiseEdits; return plan = planFranchises(games, facts, organization, memory); });
      const next = { seen: new Set([...saved.seen, ...games.map(g => g.id)]), facts };
      this.saved = Promise.resolve(next);
      // Sem gravar, o próximo início só repete a leitura.
      await this.keep(next).catch(() => {});
      if (!plan.created.length && !plan.added.length) return null;
      const notice = { id: franchiseId(String(Date.now())), text: noticeText(plan.created, plan.added), franchises: [...plan.created, ...plan.added.map(a => a.franchise)].map(f => f.id) };
      this.last = { notice, created: plan.created, added: plan.added, mark };
      this.o.changed();
      return notice;
    });
  }

  /** A franquia ainda está como o robô deixou, e a pessoa não mexeu nela desde então? */
  private untouched(f: Franchise) {
    const { created, added, mark } = this.last!, left = created.find(x => x.id === f.id) ?? added.find(x => x.franchise.id === f.id)?.franchise;
    return !!left && isDeepStrictEqual(f, left) && !this.o.catalog.franchiseEditedSince(f.id, mark);
  }
  /** Desfaz o último aviso, menos nas franquias em que a pessoa já mexeu. A memória fica: o robô não refaz o que ela desfez. */
  undo(id: unknown) {
    return this.one(async () => {
      const last = this.last;
      if (!last || last.notice.id !== id) throw new Error('Isso já não pode ser desfeito por aqui.');
      const born = new Set(last.created.map(f => f.id)), more = new Map(last.added.map(a => [a.franchise.id, a.gameIds]));
      let kept: string[] = [], undone = 0;
      await this.o.catalog.updateFranchises((organization, memory) => {
        kept = []; undone = 0;
        const franchises = organization.franchises.flatMap(f => {
          const ids = more.get(f.id);
          if (!ids && !born.has(f.id)) return [f];
          if (!this.untouched(f)) { kept.push(f.name); return [f]; }
          undone++;
          return ids ? [{ ...f, gameIds: f.gameIds.filter(x => !ids.includes(x)) }] : [];
        });
        return { memory, organization: undone ? { ...organization, franchises } : organization };
      });
      this.last = undefined;
      if (undone) this.o.changed();
      if (!kept.length) return undone ? 'Desfeito. O launcher não vai refazer essas mudanças.' : 'Não havia mais nada para desfazer.';
      return `${undone ? 'Desfiz o resto. ' : ''}Mantive ${listed(kept)} ${kept.length > 1 ? 'como estão, porque você já mudou essas franquias' : 'como está, porque você já mudou essa franquia'}.`;
    });
  }

  /** O que só a pessoa pode decidir. Usa o que já foi lido, sem abrir arquivos da Steam. */
  async suggestions(): Promise<FranchiseSuggestion[]> {
    const { facts } = await this.load(), { organization, franchiseMemory } = this.o.catalog;
    return planFranchises(this.games, facts, organization, franchiseMemory).suggestions;
  }
  async state(): Promise<FranchiseRobotState> {
    const suggestions = await this.suggestions(), can = !!this.last && this.o.catalog.organization.franchises.some(f => this.untouched(f));
    return { suggestions, last: can ? this.last!.notice : null }; }
  /** Aceita ou recusa uma sugestão. As duas respostas ficam lembradas. */
  answer(id: unknown, yes: unknown) {
    return this.one(async () => {
      if (typeof yes !== 'boolean') throw new Error('Resposta inválida.');
      const { facts } = await this.load();
      await this.o.catalog.updateFranchises((organization, memory) => {
        const s = planFranchises(this.games, facts, organization, memory).suggestions.find(x => x.id === id);
        if (!s) throw new Error('Esta sugestão não vale mais.');
        const fresh = s.id.slice(4), no = s.franchise ? s.gameIds.map(g => s.franchise + '|' + g) : yes ? [] : [fresh];
        const next = { ...memory, ...(no.length && { no: [...new Set([...memory.no ?? [], ...no])] }) };
        if (!yes) return { organization, memory: next };
        if (s.franchise) return { memory: next, organization: { ...organization, franchises: organization.franchises.map(f => f.id === s.franchise ? { ...f, gameIds: [...f.gameIds, ...s.gameIds] } : f) } };
        return { memory: { ...next, made: { ...next.made, [fresh]: s.gameIds } }, organization: { ...organization, franchises: [...organization.franchises, { id: fresh, name: s.name, gameIds: s.gameIds }] } };
      });
      this.o.changed();
    });
  }
}
