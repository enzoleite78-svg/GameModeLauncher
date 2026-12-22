import fs from 'node:fs/promises';
import path from 'node:path';
import type { Achievement, AchievementResult, AchievementSet } from '../shared/types';
import type { CatalogStore } from './catalog';
import { noLinks } from './realPath';
import { readLimited } from './retroArt';
import { readSteamKey } from './steamKey';

const TTL = 6 * 60 * 60 * 1000;
const validId = (id: number) => Number.isSafeInteger(id) && id > 0 && id <= 0xffffffff;

interface SchemaEntry {
  name: string;
  displayName?: string;
  description?: string;
  icon?: string;
  icongray?: string;
}
interface PlayerEntry { apiname: string; achieved: number }
interface Movie { hls_h264?: string; highlight?: boolean }
interface Cache<T> { time: number; data: T }

async function request(url: string, key?: string) {
  return fetch(url, {
    headers: key ? { 'x-webapi-key': key } : {},
    redirect: 'error',
    signal: AbortSignal.timeout(9000),
  });
}

export async function stats(method: string, params: string, key: string) {
  const res = await request(`https://api.steampowered.com/ISteamUserStats/${method}/?l=brazilian&${params}`, key);
  const body = await res.text();
  // Nunca encaminhar uma resposta que reflita a credencial.
  if (body.toLowerCase().includes(key.toLowerCase())) throw new Error();
  const json = JSON.parse(body);
  if (res.ok || ([400, 403].includes(res.status) && json?.playerstats?.error)) return json;
  throw new Error();
}

export function iconPath(id: number, src?: string) {
  const file = src?.match(/\/([\w-]{1,128}\.jpg)(?:\?|$)/i)?.[1];
  return file ? `gameimg://achievement/${id}/${file}` : null;
}

/** Conjuntos de conquistas (jogo base e DLCs). Consulta pública, sem a chave. Só interessa quando há mais de um. */
export function parseSets(body: unknown): { sets: AchievementSet[]; of: Map<string, number> } | null {
  const data = (body as { response?: { groups?: unknown; achievements?: unknown } })?.response;
  if (!Array.isArray(data?.groups) || !Array.isArray(data.achievements) || data.groups.length > 200) return null;
  const groups = (data.groups as Record<string, unknown>[]).filter(g => g && Number.isSafeInteger(g.groupid) && !g.developeronly)
    .sort((a, b) => Number(a.groupid !== 0) - Number(b.groupid !== 0) || (Number(a.order) || 0) - (Number(b.order) || 0) || Number(a.groupid) - Number(b.groupid));
  const used = new Set<unknown>((data.achievements as Record<string, unknown>[]).map(a => a?.groupid ?? 0));
  const shown = groups.filter(g => used.has(g.groupid));
  if (shown.length < 2) return null;
  const index = new Map<unknown, number>(shown.map((g, i) => [g.groupid, i]));
  const of = new Map<string, number>();
  for (const a of data.achievements as Record<string, unknown>[]) {
    const at = index.get(a?.groupid ?? 0);
    if (typeof a?.internal_name === 'string' && at !== undefined) of.set(a.internal_name, at);
  }
  return { of, sets: shown.map(g => ({
    name: (typeof g.localized_name === 'string' && g.localized_name.trim().slice(0, 120)) || (g.groupid === 0 ? 'Jogo base' : `Conjunto ${g.groupid}`),
    dlc: Number(g.dlcappid) > 0 })) };
}
async function loadSets(id: number) {
  const res = await request(`https://api.steampowered.com/IPlayerService/GetGameAchievements/v1/?appid=${id}&language=brazilian`);
  return res.ok ? parseSets(await res.json()) : null;
}

async function loadAchievements(id: number, player: string, key: string): Promise<AchievementResult> {
  const grouping = loadSets(id).catch(() => null);
  const [schema, progress] = await Promise.allSettled([
    stats('GetSchemaForGame/v2', `appid=${id}`, key),
    stats('GetPlayerAchievements/v1', `appid=${id}&steamid=${player}`, key),
  ]);
  const state = progress.status === 'fulfilled' ? progress.value?.playerstats : null;
  if (state?.success === false && /privat|not public|não é público/i.test(state.error)) return { status: 'private' };
  if (schema.status !== 'fulfilled' || !schema.value?.game) throw new Error();
  const entries: SchemaEntry[] = schema.value.game.availableGameStats?.achievements ?? [];
  if (!Array.isArray(entries)) throw new Error();
  if (!entries.length) return { status: 'empty' };
  if (!state?.success || !Array.isArray(state.achievements)) throw new Error();
  const progressList: PlayerEntry[] = state.achievements;
  const done = new Set(progressList.filter((a) => a.achieved === 1).map((a) => a.apiname));
  const groups = await grouping;
  const items = entries.map((entry): Achievement => {
    const set = groups?.of.get(entry.name);
    const unlocked = done.has(entry.name);
    return {
      name: entry.displayName || entry.name,
      description: entry.description || 'Descrição não divulgada pela Steam.',
      unlocked,
      icon: iconPath(id, unlocked ? entry.icon : entry.icongray || entry.icon),
      ...(set !== undefined && { set }),
    };
  });
  items.sort((a, b) => Number(b.unlocked) - Number(a.unlocked));
  return { status: 'ok', items, ...(groups && { sets: groups.sets }) };
}

function validResult(result: AchievementResult) {
  return result?.status === 'empty' || (result?.status === 'ok' && Array.isArray(result.items) &&
    (result.sets === undefined || Array.isArray(result.sets) && result.sets.every(s => s && typeof s.name === 'string' && typeof s.dlc === 'boolean')) &&
    result.items.length > 0 && result.items.every(a => a?.set === undefined || Number.isInteger(a.set) && a.set >= 0 && a.set < (result.sets?.length ?? 0)) &&
    result.items.every((a) => a && typeof a.name === 'string' &&
      typeof a.description === 'string' && typeof a.unlocked === 'boolean' &&
      (a.icon === null || /^gameimg:\/\/achievement\/\d+\/[\w-]+\.jpg$/i.test(a.icon))));
}

function validTrailer(url: string, id: number) {
  try {
    const source = new URL(url);
    return !source.username && !source.password && source.origin === 'https://video.akamai.steamstatic.com' &&
      source.pathname.startsWith(`/store_trailers/${id}/`) && source.pathname.endsWith('.m3u8');
  } catch {
    return false;
  }
}

export class GameDetails {
  private readonly dir: string;

  constructor(root: string, private catalog: CatalogStore) {
    this.dir = path.join(root, 'game-details');
  }

  private async read<T>(name: string): Promise<Cache<T> | null> {
    try {
      const entry = JSON.parse(await fs.readFile(path.join(this.dir, name), 'utf8'));
      return Number.isFinite(entry?.time) && 'data' in entry ? entry : null;
    } catch {
      return null;
    }
  }

  private async write(name: string, data: unknown) {
    try {
      await fs.mkdir(this.dir, { recursive: true });
      await fs.writeFile(path.join(this.dir, name), JSON.stringify({ time: Date.now(), data }));
    } catch {
      // Cache opcional: uma falha no disco não bloqueia a página.
    }
  }

  // A tela de estatísticas só contabiliza arquivos já presentes, da conta atual.
  async cachedTotals(player:string|null) {
    const totals={unlocked:0,total:0,games:0};
    if(!player||!/^\d{17}$/.test(player))return totals;
    const names=await fs.readdir(this.dir).catch(()=>[]);
    const pattern=new RegExp('^achievements-'+player+'-[1-9]\\d{0,9}\\.json$');
    for(const name of names){
      if(!pattern.test(name))continue;
      const file=path.join(this.dir,name);
      try{
        if(!await noLinks(file))continue;
        const entry=JSON.parse((await readLimited(file,4*1024**2)).toString()) as Cache<AchievementResult>;
        const data=entry?.data;
        if(!Number.isFinite(entry?.time)||data?.status!=='ok'||!validResult(data))continue;
        totals.total+=data.items.length;
        totals.unlocked+=data.items.filter(item=>item.unlocked).length;
        totals.games++;
      }catch{ /* Cache ausente ou inválido não entra na contagem. */ }
    }
    return totals;
  }

  /** v1.2: conquistas já em cache da conta atual, para a estante. Sem rede. */
  async cachedShelf(player: string | null) {
    const out: { appId: number; items: Achievement[] }[] = [];
    if (!player || !/^\d{17}$/.test(player)) return out;
    const pattern = new RegExp('^achievements-' + player + '-([1-9]\\d{0,9})\\.json$');
    for (const name of await fs.readdir(this.dir).catch(() => [] as string[])) {
      const match = name.match(pattern);
      if (!match || out.length >= 10000) continue;
      const file = path.join(this.dir, name);
      try {
        if (!await noLinks(file)) continue;
        const entry = JSON.parse((await readLimited(file, 4 * 1024 ** 2)).toString()) as Cache<AchievementResult>;
        if (!Number.isFinite(entry?.time) || entry.data?.status !== 'ok' || !validResult(entry.data)) continue;
        out.push({ appId: Number(match[1]), items: entry.data.items.map(({ name, description, unlocked, icon }) => ({ name, description, unlocked, icon })) });
      } catch { /* Cache inválido fica de fora. */ }
    }
    return out;
  }

  async achievements(id: number, player: string | null, refresh: boolean): Promise<AchievementResult> {
    if (!this.catalog.encryptedSteamKey) return { status: 'no-key' };
    if (!validId(id)) return { status: 'error' };
    if (!player || !/^\d{17}$/.test(player)) return { status: 'no-player' };
    const name = `achievements-${player}-${id}.json`;
    const saved = await this.read<AchievementResult>(name);
    const cache = saved && validResult(saved.data) ? saved : null;
    if (cache && Date.now() - cache.time < TTL) return cache.data;
    const old = cache?.data.status === 'ok' ? { ...cache.data, stale: true } : null;
    if (old && !refresh) return old;
    try {
      const key = await readSteamKey(this.catalog);
      if (!key) return { status: 'no-key' };
      const result = await loadAchievements(id, player, key);
      if (result.status === 'private') {
        await fs.unlink(path.join(this.dir, name)).catch(() => {});
      } else {
        if (!validResult(result)) throw new Error();
        await this.write(name, result);
      }
      return result;
    } catch {
      return old ?? { status: 'error' };
    }
  }

  async trailer(id: number) {
    if (!validId(id)) return null;
    const name = `trailer-${id}.json`;
    const cache = await this.read<string | null>(name);
    const previous = cache?.data && validTrailer(cache.data, id) ? cache.data : null;
    if (cache && Date.now() - cache.time < TTL && (previous || cache.data === null)) return previous;
    try {
      const res = await request(`https://store.steampowered.com/api/appdetails?appids=${id}&filters=movies&l=brazilian`);
      if (!res.ok) throw new Error();
      const app = (await res.json())[id];
      if (!app?.success) throw new Error();
      const movies: Movie[] = app.data?.movies ?? [];
      const candidates = movies.filter((m) => m.hls_h264 && validTrailer(m.hls_h264, id));
      const url = (candidates.find((m) => m.highlight) ?? candidates[0])?.hls_h264 ?? null;
      await this.write(name, url);
      return url;
    } catch {
      return previous;
    }
  }
}
