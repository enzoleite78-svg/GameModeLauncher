// Monta a estante de conquistas (v1.2, C3) só com o que já está no disco: caches da Steam e do
// RetroAchievements e os arquivos de troféus do RPCS3. Nunca consulta a rede.
import type { Achievement } from '../shared/types';
import type { RetroGame } from '../shared/retro';
import { SHELF_KEY, summarize, totals, type AchievementShelf, type ShelfEntry, type ShelfGame, type ShelfSource } from '../shared/achievementShelf';
import type { RaError } from './retroAchievements';
import { joinEntries, type SavedAchievements } from './accountData';
import { gameTrophyIds, normalTitle, type Rpcs3Trophies, type TrophySet } from './rpcs3Trophies';

export interface ShelfDeps {
  steamKey(): boolean;
  steam(): Promise<{ appId: number; items: Achievement[] }[]>;
  steamGame(appId: number): { id: string; name: string } | undefined;
  ra(): Promise<{ system: number; id: number; title?: string; game?: string; image?: string; items: Achievement[] }[] | null>;
  retroGames(): RetroGame[];
  trophies: Rpcs3Trophies;
  /** Conquistas guardadas na conta, de outros PCs (v1.7). */
  saved?(): Promise<SavedAchievements[]>;
}

/** Consoles do RetroAchievements que o launcher conhece, para achar o jogo pelo nome. */
const RA_SYSTEMS: Record<number, string> = { 1: 'md', 2: 'n64', 3: 'snes', 4: 'gb', 5: 'gba', 6: 'gbc', 7: 'nes', 8: 'pce', 11: 'sms', 12: 'ps1', 16: 'gc', 18: 'nds', 19: 'wii', 21: 'ps2', 39: 'saturn', 40: 'dc', 41: 'psp' };

const entry = (a: Achievement): ShelfEntry => ({ name: a.name, description: a.description, unlocked: a.unlocked, icon: a.icon,
  ...(a.date !== undefined ? { date: a.date } : {}), ...(a.points !== undefined ? { points: a.points } : {}), ...(a.hardcore ? { hardcore: true } : {}) });

export function trophyEntries(set: TrophySet): ShelfEntry[] {
  return set.trophies.map(t => {
    const secret = t.hidden && !t.unlocked;
    return { name: secret ? 'Troféu oculto' : t.name, description: secret ? '' : t.description, unlocked: t.unlocked,
      icon: secret ? null : `gameimg://trophy/${set.id}/${t.id}`, grade: t.grade, ...(secret ? { hidden: true } : {}),
      ...(t.date !== undefined ? { date: t.date } : {}) };
  });
}

export class AchievementShelfService {
  private links = new Map<string, Promise<string[]>>();
  constructor(private readonly deps: ShelfDeps) {}

  /** Liga conjuntos de troféus a jogos de PS3 do Retrô: TROPDIR do jogo, depois o título igual. */
  private async link(sets: TrophySet[]) {
    const games = this.deps.retroGames().filter(g => g.system === 'ps3' && !g.missing && !g.hidden);
    const byId = new Map<string, RetroGame>();
    for (const g of games) {
      if (!this.links.has(g.path)) this.links.set(g.path, gameTrophyIds(g.path).catch(() => []));
      for (const id of await this.links.get(g.path)!) if (!byId.has(id)) byId.set(id, g);
    }
    const byTitle = new Map(games.map(g => [normalTitle(g.title), g] as const));
    return (set: TrophySet) => byId.get(set.npcommid) ?? byTitle.get(normalTitle(set.title));
  }

  /** Só o que está neste PC, para guardar na conta. */
  async local(): Promise<SavedAchievements[]> {
    return (await this.lists(undefined, false)).out.filter(o => o.entries.length).map(({ game, entries }) => ({ source: game.source, key: game.key, title: game.title, entries }));
  }

  private async lists(only?: ShelfSource, account = true) {
    const out: { game: Omit<ShelfGame, 'total' | 'unlocked' | 'complete' | 'lastUnlock' | 'recent'>; entries: ShelfEntry[] }[] = [];
    const sources: AchievementShelf['sources'] = { steam: 'not-configured', ra: 'not-configured', rpcs3: 'not-configured' };
    if (only && only !== 'steam') { /* só outra fonte */ } else if (this.deps.steamKey()) {
      sources.steam = 'ok';
      for (const { appId, items } of await this.deps.steam()) {
        const game = this.deps.steamGame(appId);
        out.push({ game: { source: 'steam', key: String(appId), title: game?.name ?? 'Jogo ' + appId,
          cover: `gameimg://steam/${appId}/capsule`, ...(game ? { gameId: game.id } : {}) }, entries: items.map(entry) });
      }
    } else sources.steam = 'no-key';
    let raStatus: 'no-key' | 'key' | 'locked' = 'no-key';
    const ra = !only || only === 'ra' ? await this.deps.ra().catch(error => {
      raStatus = (error as Partial<RaError> | null)?.reason === 'key' ? 'key' : 'locked';
      return null;
    }) : null;
    if (ra) {
      sources.ra = 'ok';
      const games = this.deps.retroGames(), retro = new Map(games.map(g => [g.id, g] as const));
      const named = new Map(games.filter(g => !g.missing && !g.hidden).map(g => [g.system + '|' + normalTitle(g.title), g] as const));
      for (const r of ra) {
        const game = (r.game ? retro.get(r.game) : undefined) ?? (r.title ? named.get(RA_SYSTEMS[r.system] + '|' + normalTitle(r.title)) : undefined);
        out.push({ game: { source: 'ra', key: r.system + '-' + r.id, title: game?.title ?? r.title ?? 'RetroAchievements ' + r.id,
          cover: game?.cover ? `gameimg://retro/${game.id}/cover?v=${game.mtime}` : r.image ?? null, ...(game ? { gameId: game.id } : {}) },
        entries: r.items.map(entry) });
      }
    } else sources.ra = raStatus;
    if ((!only || only === 'rpcs3') && this.deps.trophies.configured) {
      sources.rpcs3 = 'ok';
      const sets = await this.deps.trophies.all();
      const find = await this.link(sets);
      for (const set of sets) {
        const game = find(set);
        out.push({ game: { source: 'rpcs3', key: set.id, title: game?.title ?? set.title,
          cover: game?.cover ? `gameimg://retro/${game.id}/cover?v=${game.mtime}` : `gameimg://trophy/${set.id}/icon`,
          ...(game ? { gameId: game.id } : {}) }, entries: trophyEntries(set) });
      }
    }
    for (const s of account ? await this.deps.saved?.() ?? [] : []) {
      if (only && s.source !== only) continue;
      const here = out.find(o => o.game.source === s.source && o.game.key === s.key);
      if (here) { here.entries = joinEntries(here.entries, s.entries); continue; }
      const game = s.source === 'steam' ? this.deps.steamGame(Number(s.key)) : undefined;
      out.push({ game: { source: s.source, key: s.key, title: game?.name ?? s.title, cover: s.source === 'steam' ? `gameimg://steam/${s.key}/capsule` : null, ...(game ? { gameId: game.id } : {}) }, entries: s.entries });
    }
    return { out, sources };
  }

  async shelf(): Promise<AchievementShelf> {
    const { out, sources } = await this.lists();
    const games = out.filter(o => o.entries.length).map(o => summarize(o.game, o.entries));
    games.sort((a, b) => (b.lastUnlock ?? 0) - (a.lastUnlock ?? 0) || b.unlocked - a.unlocked || a.title.localeCompare(b.title, 'pt-BR'));
    return { games, totals: totals(games), sources };
  }

  /** Lista completa de um jogo da estante (ao abrir o cartão). */
  async game(source: unknown, key: unknown): Promise<ShelfEntry[] | null> {
    if (typeof source !== 'string' || !(source in SHELF_KEY) || typeof key !== 'string' || !SHELF_KEY[source as ShelfSource].test(key)) return null;
    if (source === 'rpcs3') {
      const found = (await this.deps.trophies.locate()).find(s => s.id === key), saved = (await this.deps.saved?.())?.find(s => s.source === 'rpcs3' && s.key === key)?.entries;
      const set = found && await this.deps.trophies.read(found.id, found.dir);
      return set ? saved ? joinEntries(trophyEntries(set), saved) : trophyEntries(set) : saved ?? null;
    }
    const { out } = await this.lists(source as ShelfSource);
    return out.find(o => o.game.source === source && o.game.key === key)?.entries ?? null;
  }
}
