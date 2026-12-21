// Pop-up de conquistas (v1.1). Durante a partida, compara o progresso com o estado do início
// e anuncia só o que foi desbloqueado depois. Usa as chaves do próprio usuário, já guardadas
// com o safeStorage: Steam a cada 30 s e RetroAchievements a cada 15 s. Troféus do RPCS3 (v1.2):
// arquivos locais relidos a cada 15 s, sem rede.

export interface Unlock {
  source: 'steam' | 'retro' | 'rpcs3';
  title: string;
  description: string;
  game: string;
  /** URL gameimg:// do ícone, resolvida depois para data: pelo processo principal. */
  icon?: string;
  points?: number;
  /** Troféu do PS3: bronze, prata, ouro ou platina. */
  grade?: 'bronze' | 'silver' | 'gold' | 'platinum';
}

/** Estado atual de um jogo da Steam: conquistas desbloqueadas pelo nome interno. */
export interface SteamProgress { unlocked: Set<string>; info: Map<string, { title: string; description: string; icon?: string }> }
export interface RecentUnlock { id: number; title: string; description: string; game: string; badge?: string; points?: number }

export interface WatcherIO {
  steam(appId: number): Promise<SteamProgress | null>;
  retro(): Promise<RecentUnlock[] | null>;
  /** Todos os troféus desbloqueados agora, com chave estável "<conjunto>:<troféu>". */
  rpcs3?(): Promise<{ key: string; unlock: Unlock }[] | null>;
  show(unlock: Unlock): void;
}

export type Target = { kind: 'steam'; appId: number; game: string } | { kind: 'retro'; game: string } | { kind: 'rpcs3'; game: string };

export class AchievementWatcher {
  private timer?: NodeJS.Timeout;
  private target?: Target;
  private known?: Set<string>;
  private busy = false;
  private generation = 0;

  constructor(private readonly io: WatcherIO, private readonly steamMs = 30_000, private readonly retroMs = 15_000) {}

  get watching() { return this.target; }

  /** Começa a vigiar. A primeira leitura vira a linha de base e nunca gera pop-up. */
  start(target: Target) {
    if (this.target && same(this.target, target)) return;
    this.stop();
    this.target = target;
    this.known = undefined;
    const generation = this.generation;
    this.timer = setInterval(() => void this.poll(generation), target.kind === 'steam' ? this.steamMs : this.retroMs);
    this.timer.unref?.();
    void this.poll(generation);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = undefined;
    this.target = undefined;
    this.known = undefined;
    this.generation++;
  }

  async poll(generation = this.generation) {
    const target = this.target;
    if (!target || this.busy) return;
    this.busy = true;
    try {
      const found = target.kind === 'steam' ? await this.steam(target.appId, target.game)
        : target.kind === 'rpcs3' ? await this.trophies() : await this.retro();
      // A partida pode ter terminado durante a consulta.
      if (generation !== this.generation || !found) return;
      const [keys, unlocks] = found;
      if (!this.known) { this.known = new Set(keys); return; }
      for (const unlock of unlocks) {
        if (this.known.has(unlock.key)) continue;
        this.known.add(unlock.key);
        this.io.show(unlock.unlock);
      }
    } catch { /* Rede ou chave indisponível: tenta de novo no próximo ciclo. */ }
    finally { this.busy = false; }
  }

  private async steam(appId: number, game: string): Promise<[string[], { key: string; unlock: Unlock }[]] | null> {
    const progress = await this.io.steam(appId);
    if (!progress) return null;
    const keys = [...progress.unlocked];
    return [keys, keys.map(key => {
      const info = progress.info.get(key);
      return { key, unlock: { source: 'steam', game, title: info?.title || key, description: info?.description ?? '', icon: info?.icon } };
    })];
  }

  private async trophies(): Promise<[string[], { key: string; unlock: Unlock }[]] | null> {
    const list = await this.io.rpcs3?.();
    if (!list) return null;
    // Mesma data: a ordem do arquivo. A chave de cada troféu nunca se repete.
    return [list.map(i => i.key), list];
  }

  private async retro(): Promise<[string[], { key: string; unlock: Unlock }[]] | null> {
    const recent = await this.io.retro();
    if (!recent) return null;
    // A API devolve do mais novo para o mais antigo; o anúncio segue a ordem do desbloqueio.
    const items = [...recent].reverse().map(r => ({ key: String(r.id), unlock: { source: 'retro' as const, game: r.game,
      title: r.title, description: r.description, points: r.points,
      icon: r.badge ? 'gameimg://ra-badge/' + r.badge + '.png' : undefined } }));
    return [items.map(i => i.key), items];
  }
}

function same(a: Target, b: Target) {
  return a.kind === b.kind && a.game === b.game && (a.kind !== 'steam' || b.kind !== 'steam' || a.appId === b.appId);
}

const text = (value: unknown, size: number) => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, size) : '';

/** Interpreta GetPlayerAchievements (com nomes e descrições, pedido com l=brazilian). */
export function parseSteamProgress(player: unknown, schema: unknown, iconOf: (src?: string) => string | null): SteamProgress | null {
  const stats = (player as { playerstats?: { success?: boolean; achievements?: unknown } })?.playerstats;
  if (!stats?.success || !Array.isArray(stats.achievements)) return null;
  const unlocked = new Set<string>();
  for (const a of stats.achievements as { apiname?: unknown; achieved?: unknown }[]) {
    if (a?.achieved === 1 && typeof a.apiname === 'string' && a.apiname.length <= 128) unlocked.add(a.apiname);
  }
  const info = new Map<string, { title: string; description: string; icon?: string }>();
  const entries = (schema as { game?: { availableGameStats?: { achievements?: unknown } } })?.game?.availableGameStats?.achievements;
  if (Array.isArray(entries)) for (const e of entries as Record<string, unknown>[]) {
    if (typeof e?.name !== 'string') continue;
    info.set(e.name, { title: text(e.displayName, 120) || e.name, description: text(e.description, 240),
      icon: iconOf(typeof e.icon === 'string' ? e.icon : undefined) ?? undefined });
  }
  return { unlocked, info };
}

/** Interpreta API_GetUserRecentAchievements. Campos inválidos descartam só o item. */
export function parseRecent(raw: unknown): RecentUnlock[] | null {
  if (!Array.isArray(raw)) return null;
  const out: RecentUnlock[] = [];
  for (const r of raw.slice(0, 200) as Record<string, unknown>[]) {
    const id = Number(r?.AchievementID);
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    const badge = typeof r.BadgeName === 'string' && /^\d{1,12}$/.test(r.BadgeName) ? r.BadgeName : undefined;
    const points = Number(r.Points);
    out.push({ id, title: text(r.Title, 120) || 'Conquista', description: text(r.Description, 240),
      game: text(r.GameTitle, 120), badge, points: Number.isInteger(points) && points >= 0 && points <= 1000 ? points : undefined });
  }
  return out;
}
