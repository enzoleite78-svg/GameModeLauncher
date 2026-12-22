// Jogos da Epic e da GOG que a conta tem, instalados ou não (v1.6). Lê só o que os próprios clientes guardam
// neste PC: nenhum login, chave ou consulta à rede. O formato segue o que Playnite, rai-pal e GLC já leem.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { epicId, gogId } from '../shared/stores';

export interface OwnedEntry { id: string; name: string; cover?: string; install: string }
const LIMIT = 20_000;
const clean = (v: unknown) => typeof v === 'string' ? v.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 200) : '';

/** Imagens só dos servidores das próprias lojas. */
export function storeImage(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length > 1000) return;
  let url: URL;
  try { url = new URL(raw.startsWith('//') ? 'https:' + raw : raw); } catch { return; }
  if (url.protocol === 'http:') url.protocol = 'https:';
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return;
  if (/(^|\.)epicgames\.com$/.test(url.hostname)) {
    // As capas originais passam de 5 MB; o servidor da Epic entrega já reduzida.
    url.search = '?h=900&w=600&resize=1&quality=medium';
    return url.href;
  }
  return /(^|\.)(unrealengine\.com|gog\.com|gog-statics\.com)$/.test(url.hostname) ? url.href : undefined;
}

/** `catcache.bin`: base64 de uma lista JSON com os itens do catálogo da conta. */
export function parseEpicCatalog(text: string): OwnedEntry[] {
  let list: unknown;
  try { list = JSON.parse(Buffer.from(text, 'base64').toString('utf8')); } catch { return []; }
  return Array.isArray(list) ? epicGames(list) : [];
}

type EpicItem = any;
const MAX_FILE = 128 * 1024 ** 2;
async function readJson(file: string): Promise<EpicItem> {
  if ((await fs.stat(file)).size > MAX_FILE) throw new Error('Arquivo grande demais.');
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

/** Catálogo da Epic nova (`com.epicgames.eglv2`), por id do item. A pasta `auth` nunca é lida. */
export async function epicItems(home: string): Promise<Map<string, EpicItem>> {
  const raw = (await readJson(path.join(home, 'cache', 'prod', 'catalog-cache.json')))?.items ?? {};
  return new Map(Object.values(raw as Record<string, EpicItem>).map(v => v?.item).filter(i => typeof i?.id === 'string').map(i => [i.id, i]));
}

/** Biblioteca da conta usada por último. O item precisa estar no catálogo para separar jogos de DLCs e programas. */
export function parseEpicLibrary(library: EpicItem, items: Map<string, EpicItem>): OwnedEntry[] {
  const list = Array.isArray(library?.items) ? library.items : [];
  return epicGames(list.flatMap((o: EpicItem) => {
    const item = o?.owned === true ? items.get(o.appId?.itemId) : undefined;
    // A posse vale para um app: o mesmo item pode ter versões de celular.
    const release = item && (Array.isArray(item.releaseInfo) ? item.releaseInfo : []).filter((r: EpicItem) => r?.appId === o.appId.appName);
    return release?.length ? [{ ...item, title: item.title || o.title, releaseInfo: release }] : [];
  }));
}

function epicGames(list: EpicItem[]): OwnedEntry[] {
  const games = new Map<string, OwnedEntry>();
  for (const item of list.slice(0, LIMIT)) {
    const paths = Array.isArray(item?.categories) ? item.categories.map((c: { path?: unknown }) => c?.path) : [];
    // DLCs apontam para o jogo principal. Motor, plugins e recursos do Unreal não têm a categoria "games".
    if (!paths.includes('games') || paths.some((p: unknown) => typeof p === 'string' && /^(addons|digitalextras)/.test(p)) || item.mainGameItem?.namespace || item.mainGameItem?.id) continue;
    const name = clean(item.title);
    const release = (Array.isArray(item.releaseInfo) ? item.releaseInfo : []).find((r: { appId?: unknown; platform?: unknown }) =>
      epicId(r?.appId) && (!Array.isArray(r.platform) || r.platform.includes('Windows')));
    if (!name || !release || !epicId(item.namespace) || !epicId(item.id)) continue;
    const images: { type?: unknown; url?: unknown }[] = Array.isArray(item.keyImages) ? item.keyImages : [];
    const tall = ['DieselGameBoxTall', 'OfferImageTall'].map(type => images.find(i => i?.type === type)).find(Boolean);
    const id = 'epic:' + release.appId;
    games.set(id, { id, name, cover: storeImage(tall?.url),
      install: `com.epicgames.launcher://apps/${item.namespace}%3A${item.id}%3A${release.appId}?action=install` });
  }
  return [...games.values()];
}

/** Linhas de GamePieces do GOG Galaxy: título e imagens de cada `gog_<id>` comprado. */
export function parseGalaxy(rows: { releaseKey?: unknown; type?: unknown; value?: unknown }[], skip = new Set<string>()): OwnedEntry[] {
  const games = new Map<string, { title?: string; cover?: string }>();
  for (const row of rows) {
    const id = typeof row.releaseKey === 'string' && row.releaseKey.startsWith('gog_') ? row.releaseKey.slice(4) : '';
    if (!gogId(id) || skip.has(row.releaseKey as string)) continue;
    let value: Record<string, unknown>;
    try { value = JSON.parse(String(row.value)) ?? {}; } catch { continue; }
    const game = games.get(id) ?? {};
    if (row.type === 'title') game.title = clean(value.title) || game.title;
    if (row.type === 'originalTitle') game.title ??= clean(value.title) || undefined;
    if (row.type === 'originalImages') game.cover = storeImage(value.verticalCover);
    games.set(id, game);
  }
  return [...games].filter(([, g]) => g.title).slice(0, LIMIT)
    .map(([id, g]) => ({ id: 'gog:' + id, name: g.title!, cover: g.cover, install: 'goggalaxy://openGameView/' + id }));
}

async function readGalaxy(file: string, temp: string): Promise<OwnedEntry[]> {
  const { DatabaseSync } = await import('node:sqlite');
  // Uma cópia descartável: nada é gravado na pasta do Galaxy, mesmo com ele aberto.
  const copy = path.join(temp, `galaxy-${randomUUID()}.db`);
  try {
    await fs.copyFile(file, copy);
    await fs.copyFile(file + '-wal', copy + '-wal').catch(() => {});
    const db = new DatabaseSync(copy);
    try {
      const rows = db.prepare(`SELECT DISTINCT p.releaseKey AS releaseKey, t.type AS type, p.value AS value FROM ProductPurchaseDates o
        JOIN GamePieces p ON p.releaseKey = o.gameReleaseKey JOIN GamePieceTypes t ON t.id = p.gamePieceTypeId
        WHERE p.releaseKey LIKE 'gog!_%' ESCAPE '!' AND t.type IN ('title', 'originalTitle', 'originalImages')`).all();
      let skip = new Set<string>();
      // Versões antigas do Galaxy não têm estas colunas.
      try {
        skip = new Set(db.prepare('SELECT releaseKey FROM ReleaseProperties WHERE isDlc = 1 OR isVisibleInLibrary = 0').all().map(r => String(r.releaseKey)));
      } catch { /* mostra também o que o Galaxy esconderia */ }
      return parseGalaxy(rows, skip);
    } finally { db.close(); }
  } finally {
    for (const end of ['', '-wal', '-shm']) await fs.rm(copy + end, { force: true }).catch(() => {});
  }
}

const stamp = async (file: string) => {
  const parts = await Promise.all([file, file + '-wal'].map(f => fs.stat(f).then(s => s.isFile() ? `${s.size}:${s.mtimeMs}` : '', () => '')));
  return parts[0] && parts.join('|');
};

/** Relê só quando o arquivo da loja muda. */
export class OwnedStores {
  private cache = new Map<string, { stamp: string; games: OwnedEntry[] }>();
  constructor(private programData: string | undefined, private temp: string, private epicHome = '') {}

  private async read(key: string, file: string, load: () => Promise<OwnedEntry[]>) {
    const now = await stamp(file);
    if (!now) return [];
    const hit = this.cache.get(key);
    if (hit?.stamp === now) return hit.games;
    const games = await load().catch(() => null);
    // Arquivo no meio de uma gravação: vale a última leitura boa.
    if (!games) return hit?.games ?? [];
    this.cache.set(key, { stamp: now, games });
    return games;
  }

  /** Cada conta tem a sua pasta; vale a que o programa atualizou por último. */
  private async epicLibrary() {
    const dir = path.join(this.epicHome, 'cache', 'prod', 'account');
    let best = '', at = 0;
    for (const name of await fs.readdir(dir).catch(() => [] as string[])) {
      const file = path.join(dir, name, 'library-cache.json'), st = await fs.stat(file).catch(() => null);
      if (st?.isFile() && st.mtimeMs > at) { best = file; at = st.mtimeMs; }
    }
    return best;
  }

  async list(epic: boolean, gog: boolean): Promise<Map<string, OwnedEntry>> {
    const catalog = path.join(this.programData ?? '', 'Epic', 'EpicGamesLauncher', 'Data', 'Catalog', 'catcache.bin');
    const galaxy = path.join(this.programData ?? '', 'GOG.com', 'Galaxy', 'storage', 'galaxy-2.0.db');
    const library = epic && this.epicHome ? await this.epicLibrary() : '';
    const found = await Promise.all([
      epic ? this.read('epic', catalog, async () => {
        if ((await fs.stat(catalog)).size > 128 * 1024 ** 2) return [];
        return parseEpicCatalog(await fs.readFile(catalog, 'utf8'));
      }) : [],
      library ? this.read('epic-home', library, async () => parseEpicLibrary(await readJson(library), await epicItems(this.epicHome))) : [],
      gog ? this.read('gog', galaxy, () => readGalaxy(galaxy, this.temp)) : [],
    ]);
    return new Map(found.flat().map(g => [g.id, g]));
  }
}
