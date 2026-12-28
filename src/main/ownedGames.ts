// Jogos da conta que não estão neste PC (v1.4). A lista vem da Steam Web API com a chave do próprio usuário
// e fica em userData/owned.json, separada do catálogo: não entra em estatísticas, coleções nem backups.
import fs from 'node:fs/promises';
import type { Game, OwnedResult } from '../shared/types';
import { json, options } from './social';
import { playable } from './steam';

const TTL = 12 * 60 * 60_000;
const LIMIT = 20_000;
interface Saved { player: string; at: number; games: Game[] }

export function parseOwned(body: unknown): Game[] | null {
  const list = (body as { response?: { games?: unknown } })?.response?.games;
  if (!Array.isArray(list)) return null; // perfil privado: a Steam responde sem a lista
  const count = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  const games = new Map<number, Game>();
  for (const row of list.slice(0, LIMIT)) {
    const id = row?.appid;
    const name = typeof row?.name === 'string' ? row.name.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 200) : '';
    if (!Number.isInteger(id) || id <= 0 || id > 0xffffffff || !name || !playable(id, name)) continue;
    games.set(id, { id: `steam:${id}`, source: 'steam', store: 'steam', appId: id, name, installed: false, sizeBytes: 0,
      playtimeMin: count(row.playtime_forever), lastPlayed: count(row.rtime_last_played) });
  }
  return [...games.values()];
}

export class OwnedGames {
  private saved?: Saved;
  private pending?: Promise<OwnedResult>;
  constructor(private file: string, private request: typeof fetch = fetch, private now = Date.now) {}

  private async load() {
    if (this.saved) return;
    try {
      const data = JSON.parse(await fs.readFile(this.file, 'utf8')) as Saved;
      if (typeof data.player === 'string' && Number.isFinite(data.at) && Array.isArray(data.games) &&
          data.games.every(g => Number.isInteger(g.appId) && g.id === 'steam:' + g.appId && typeof g.name === 'string')) this.saved = data;
    } catch { /* primeira consulta ou arquivo danificado: baixa de novo */ }
  }

  has(appId: number) { return !!this.saved?.games.some(g => g.appId === appId); }

  /** A última lista guardada, sem consultar a Steam. */
  async cached(player: string) { await this.load(); return this.saved?.player === player ? this.saved.games : []; }

  read(player: string, key: string | null, force = false): Promise<OwnedResult> {
    return this.pending ??= this.run(player, key, force).finally(() => { this.pending = undefined; });
  }

  private async run(player: string, key: string | null, force: boolean): Promise<OwnedResult> {
    await this.load();
    if (this.saved?.player !== player) this.saved = undefined;
    const saved = this.saved;
    if (saved && !force && this.now() - saved.at < TTL) return { status: 'ok', games: saved.games };
    if (!key) return saved ? { status: 'ok', games: saved.games } : { status: 'no-key', games: [] };
    try {
      const query = new URLSearchParams({ steamid: player, include_appinfo: '1', include_played_free_games: '1', format: 'json' });
      const games = parseOwned(await json(await this.request('https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?' + query, options(key)), key));
      if (!games) return { status: 'private', games: [] };
      this.saved = { player, at: this.now(), games };
      await fs.writeFile(this.file + '.tmp', JSON.stringify(this.saved)).then(() => fs.rename(this.file + '.tmp', this.file)).catch(() => {});
      return { status: 'ok', games };
    } catch {
      // Sem rede: a última lista continua valendo.
      return saved ? { status: 'ok', games: saved.games } : { status: 'unavailable', games: [] };
    }
  }
}
