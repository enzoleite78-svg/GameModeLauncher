import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ArtOptions, ArtType } from '../shared/artwork';
import type { CatalogStore } from './catalog';
import type { ImageCache } from './imageCache';
import { cdnImage, validTarget, type Selection } from './artSelection';
import { readSteamKey } from './steamKey';

const routes = { capsule: 'grids', hero: 'heroes', logo: 'logos' };
type Failure = Exclude<ArtOptions['status'], 'ok'>;
interface Candidate extends Selection { thumb: string; width: number; height: number }
export interface GridSource {
  search(appId: number, kind: ArtType): Promise<unknown[] | Failure>;
  image(url: string): Promise<Response>;
}

export function steamGridSource(catalog: CatalogStore): GridSource {
  return {
    async search(appId, kind) {
      const key = await readSteamKey(catalog, 'grid');
      if (!key) return 'no-key';
      const params = new URLSearchParams({ types: 'static', nsfw: 'false', humor: 'false' });
      if (kind === 'capsule') params.set('dimensions', '600x900');
      if (kind === 'logo') params.set('mimes', 'image/png');
      const endpoint = `https://www.steamgriddb.com/api/v2/${routes[kind]}/steam/${appId}?${params}`;
      const response = await fetch(endpoint, {
        headers: { Authorization: 'Bearer ' + key }, redirect: 'error', signal: AbortSignal.timeout(10000),
      });
      if (response.status === 401 || response.status === 403) return 'invalid';
      if (response.status === 429) return 'limit';
      if (response.status === 404) return 'empty';
      if (!response.ok) return 'error';
      const result = await response.json();
      if (!result?.success || !Array.isArray(result.data) || JSON.stringify(result.data).includes(key)) return 'error';
      return result.data;
    },
    image: url => fetch(url, { redirect: 'error', signal: AbortSignal.timeout(12000) }),
  };
}

function candidate(value: unknown): value is Candidate {
  const item = value as Partial<Candidate> & { nsfw?: boolean };
  return !!item && !item.nsfw && Number.isSafeInteger(item.id) && Number(item.id) > 0 &&
    Number.isSafeInteger(item.width) && Number(item.width) > 0 &&
    Number.isSafeInteger(item.height) && Number(item.height) > 0 && cdnImage(item.url);
}

export function mime(bytes: Buffer) {
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export async function imageBytes(response: Response) {
  const limit = 12 * 1024 * 1024;
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) throw new Error();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error();
    }
    chunks.push(value);
  }
  const bytes = Buffer.concat(chunks);
  if (!mime(bytes)) throw new Error();
  return bytes;
}

export class GridArt {
  private options = new Map<string, { appId: number; kind: ArtType; item: Candidate }>();
  private pending = new Map<string, Promise<Buffer>>();

  constructor(private catalog: CatalogStore, private cache: ImageCache, private source = steamGridSource(catalog)) {}

  async list(appId: number, kind: ArtType): Promise<ArtOptions> {
    if (!validTarget(appId, kind)) return { status: 'error' };
    try {
      const result = await this.source.search(appId, kind);
      if (!Array.isArray(result)) return { status: result };
      const items = result.filter(candidate).filter(item => kind !== 'capsule' || item.height > item.width)
        .slice(0, 30).map(item => {
          const token = randomUUID();
          this.options.set(token, { appId, kind, item });
          return { token, width: item.width, height: item.height };
        });
      while (this.options.size > 120) this.options.delete(this.options.keys().next().value!);
      return items.length ? { status: 'ok', items } : { status: 'empty' };
    } catch {
      return { status: 'error' };
    }
  }

  private async load(url: string) {
    if (!cdnImage(url)) throw new Error();
    const generation = this.cache.generation;
    const file = this.cache.artPath(createHash('sha256').update(url).digest('hex'));
    const validPath = await fs.realpath(file).catch(() => null);
    if (validPath && !path.relative(file, validPath)) {
      const saved = await fs.readFile(file).catch(() => null);
      if (saved && mime(saved)) return saved;
    }
    const bytes = await imageBytes(await this.source.image(url));
    if (!await this.cache.write(file, bytes, generation)) throw new Error();
    return bytes;
  }

  private download(url: string) {
    const found = this.pending.get(url);
    if (found) return found;
    const request = this.load(url).finally(() => this.pending.delete(url));
    this.pending.set(url, request);
    return request;
  }

  async choose(appId: number, kind: ArtType, token: string | null) {
    try {
      if (!validTarget(appId, kind)) throw new Error();
      if (token === null) {
        await this.catalog.saveArt(appId, kind, null);
      } else {
        const option = this.options.get(token);
        if (!option || option.appId !== appId || option.kind !== kind) throw new Error();
        await this.download(option.item.url);
        await this.catalog.saveArt(appId, kind, option.item);
      }
      return this.catalog.artwork(appId);
    } catch {
      throw new Error('Não foi possível salvar a arte.');
    }
  }

  async handle(request: Request): Promise<Response | null> {
    const url = new URL(request.url);
    let src: string | undefined;
    if (url.hostname === 'grid') {
      const item = this.options.get(url.pathname.slice(1))?.item;
      if (item) src = cdnImage(item.thumb) ? item.thumb : item.url;
    } else if (url.hostname === 'steam') {
      const [, app, kind] = url.pathname.split('/');
      if (validTarget(Number(app), kind)) src = this.catalog.selection(Number(app), kind)?.url;
    }
    if (!src) return null;
    try {
      const bytes = await this.download(src);
      return new Response(new Uint8Array(bytes), { headers: {
        'content-type': mime(bytes)!, 'access-control-allow-origin': '*', 'cache-control': 'no-store',
      } });
    } catch {
      return null; // Sem rede ou cache, manter a arte original disponível.
    }
  }
}

