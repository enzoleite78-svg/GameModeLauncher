// Leitura da Steam instalada localmente: bibliotecas, jogos instalados,
// tempo jogado/última sessão (localconfig.vdf) e perfil. Não usa rede.
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Game } from '../shared/types';
import { parseVdf, vobj, vstr } from './vdf';

const STEAM_ID64_BASE = 76561197960265728n;

/** Ferramentas e runtimes que não são jogos. */
const EXCLUDED_IDS = new Set([
  228980, // Steamworks Common Redistributables
  1070560, 1391110, 1628350, // Steam Linux Runtime
  1493710, 2180100, 2805730, 961940, 1245040, // Proton
  250820, // SteamVR
  431960, // Wallpaper Engine
  1826330, // Steam Deck tools
  1118310, // RetroArch (emulador: pertence ao modo Retrô)
]);
const EXCLUDED_NAME = /redistributable|proton|steam linux runtime|steamvr|dedicated server|soundtrack|\bsdk\b|steamworks/i;

/** Jogo de verdade, e não ferramenta ou runtime. */
export const playable = (appId: number, name: string) => !EXCLUDED_IDS.has(appId) && !EXCLUDED_NAME.test(name);

export function regQuery(key: string, value: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('reg', ['query', key, '/v', value], { windowsHide: true, timeout: 5000 }, (err, stdout) => {
      if (err) return resolve(null);
      const m = stdout.match(new RegExp(`${value}\\s+REG_\\w+\\s+(.*)`, 'i'));
      resolve(m ? m[1].trim() : null);
    });
  });
}

async function exists(p: string) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function readVdf(file: string) {
  return parseVdf(await fs.readFile(file, 'utf8'));
}

export async function findSteamPath(): Promise<string | null> {
  const fromReg = await regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath');
  const candidates = [
    fromReg ? path.normalize(fromReg) : null,
    'C:\\Program Files (x86)\\Steam',
    'C:\\Program Files\\Steam',
  ].filter((p): p is string => !!p);
  for (const c of candidates) if (await exists(path.join(c, 'steamapps'))) return c;
  return null;
}

/** AppID do jogo que a Steam diz estar rodando (0 = nenhum). */
export async function getRunningAppId(): Promise<number | null> {
  const v = await regQuery('HKCU\\Software\\Valve\\Steam', 'RunningAppID');
  return v && /^(?:0x)?[0-9a-f]+$/i.test(v) ? parseInt(v, 16) : null;
}

export interface SteamScan {
  libraries: string[];
  steamId64: string | null;
  partial: boolean;
  hasHistory: boolean;
  games: Game[];
  profileName: string | null;
  avatarPath: string | null;
}

async function libraryPaths(steamPath: string, incomplete: () => void): Promise<string[]> {
  const paths = new Set<string>([steamPath]);
  try {
    const doc = await readVdf(path.join(steamPath, 'steamapps', 'libraryfolders.vdf'));
    const root = vobj(doc, 'libraryfolders');
    if (!root || !Object.keys(root).length) incomplete();
    for (const entry of Object.values(root ?? {})) {
      if (typeof entry === 'object') {
        const p = vstr(entry, 'path');
        if (p) paths.add(path.normalize(p));
        else incomplete();
      } else incomplete();
    }
  } catch {
    incomplete();
  }
  return [...paths];
}

async function scanManifests(libPath: string, incomplete: () => void): Promise<Game[]> {
  const dir = path.join(libPath, 'steamapps');
  let files: string[];
  try {
    files = await fs.readdir(dir);
  } catch {
    incomplete();
    return [];
  }
  const manifests = files.filter((f) => /^appmanifest_\d+\.acf$/i.test(f));
  const games = await Promise.all(
    manifests.map(async (f): Promise<Game | null> => {
      try {
        const st = vobj(await readVdf(path.join(dir, f)), 'AppState');
        const appId = Number(vstr(st, 'appid'));
        const name = vstr(st, 'name') ?? '';
        if (!Number.isSafeInteger(appId) || appId <= 0 || !name) {
          incomplete();
          return null;
        }
        if (!playable(appId, name)) return null;
        const flags = Number(vstr(st, 'StateFlags') ?? 0);
        const installdir = vstr(st, 'installdir');
        const total = Number(vstr(st, 'BytesToDownload') ?? 0), got = Number(vstr(st, 'BytesDownloaded') ?? 0);
        return {
          id: `steam:${appId}`,
          source: 'steam',
          appId,
          name,
          installed: (flags & 4) !== 0,
          sizeBytes: Number(vstr(st, 'SizeOnDisk') ?? 0),
          playtimeMin: 0,
          lastPlayed: 0,
          ...(!(flags & 4) && { download: total > 0 ? Math.min(100, Math.floor(got / total * 100)) : 0 }),
          // Não aceitar travessia de pasta em um manifesto usado para fechar processos.
          installDir: installdir && !/[\\/:]/.test(installdir) && !/^[. ]+$/.test(installdir) ? path.join(dir, 'common', installdir) : undefined,
        };
      } catch {
        incomplete();
        return null;
      }
    }),
  );
  return games.filter((g): g is Game => !!g);
}

interface SteamUser {
  steamId64: string;
  accountId: string;
  name: string | null;
}

/** Contas que já entraram na Steam deste PC, com a mais recente primeiro. */
export async function steamAccounts(steamPath: string) {
  try {
    const users = vobj(await readVdf(path.join(steamPath, 'config', 'loginusers.vdf')), 'users') ?? {};
    return Object.entries(users).flatMap(([id, u]) => typeof u === 'object' && /^7656119\d{10}$/.test(id)
      ? [{ id, name: (vstr(u, 'PersonaName') ?? 'Conta Steam').slice(0, 64), at: Number(vstr(u, 'Timestamp') ?? 0) }] : [])
      .sort((a, b) => b.at - a.at).slice(0, 20).map(({ id, name }) => ({ id, name }));
  } catch { return []; }
}

/** `choice`: 'auto' = última conta conectada, 'none' = perfil sem Steam, ou o SteamID64 fixado no perfil. */
export async function currentUser(steamPath: string, choice = 'auto'): Promise<SteamUser | null> {
  if (choice === 'none') return null;
  try {
    const users = vobj(await readVdf(path.join(steamPath, 'config', 'loginusers.vdf')), 'users') ?? {};
    let best: { id: string; ts: number; recent: boolean; name: string | null } | null = null;
    for (const [id, u] of Object.entries(users)) {
      if (typeof u !== 'object' || (choice !== 'auto' && id !== choice)) continue;
      const recent = vstr(u, 'MostRecent') === '1';
      const ts = Number(vstr(u, 'Timestamp') ?? 0);
      if (!best || (recent && !best.recent) || (recent === best.recent && ts > best.ts)) {
        best = { id, ts, recent, name: vstr(u, 'PersonaName') ?? null };
      }
    }
    if (!best || !/^\d{17}$/.test(best.id) || BigInt(best.id) <= STEAM_ID64_BASE ||
        BigInt(best.id) > STEAM_ID64_BASE + 0xffffffffn) return null;
    return {
      steamId64: best.id,
      accountId: String(BigInt(best.id) - STEAM_ID64_BASE),
      name: best.name,
    };
  } catch {
    return null;
  }
}

export async function scanSteam(steamPath: string, choice = 'auto'): Promise<SteamScan> {
  let partial = false;
  let hasHistory = false;
  const incomplete = () => { partial = true; };
  const libs = await libraryPaths(steamPath, incomplete);
  const all = (await Promise.all(libs.map((lib) => scanManifests(lib, incomplete)))).flat();

  // Remove duplicatas (mesmo jogo listado em duas bibliotecas)
  const byId = new Map<number, Game>();
  for (const g of all) if (!byId.has(g.appId) || g.installed) byId.set(g.appId, g);

  const user = await currentUser(steamPath, choice);
  let avatarPath: string | null = null;
  if (user) {
    try {
      const cfg = await readVdf(path.join(steamPath, 'userdata', user.accountId, 'config', 'localconfig.vdf'));
      const apps = vobj(cfg, 'UserLocalConfigStore', 'Software', 'Valve', 'Steam', 'apps');
      if (!apps) throw new Error('Histórico indisponível');
      hasHistory = true;
      for (const [id, a] of Object.entries(apps)) {
        const g = byId.get(Number(id));
        if (!g || typeof a !== 'object') continue;
        g.playtimeMin = Number(vstr(a, 'Playtime') ?? 0);
        g.lastPlayed = Number(vstr(a, 'LastPlayed') ?? 0);
      }
    } catch (err) {
      if (err instanceof SyntaxError) incomplete();
      /* o catálogo usa o último histórico disponível */
    }
    const av = path.join(steamPath, 'config', 'avatarcache', `${user.steamId64}.png`);
    if (await exists(av)) avatarPath = av;
  }

  return { libraries: libs, steamId64: user?.steamId64 ?? null, partial, hasHistory, games: [...byId.values()], profileName: user?.name ?? null, avatarPath };
}
