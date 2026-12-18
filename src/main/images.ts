// Protocolo gameimg:// — serve artes dos jogos com cache em disco.
//   gameimg://steam/<appid>/<capsule|hero|logo|header>
//   gameimg://avatar/self
// Ordem: cache próprio -> cache local da Steam / CDN da Steam (conforme o tipo).
import { ImageCache } from './imageCache';
import { net } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';

export type ArtKind = 'capsule' | 'hero' | 'logo' | 'header';

const LOCAL_NAMES: Record<ArtKind, string[]> = {
  capsule: ['library_600x900.jpg', 'library_capsule.jpg'],
  hero: ['library_hero.jpg'],
  logo: ['logo.png'],
  header: ['library_header.jpg', 'header.jpg'],
};

const CDN_NAMES: Record<ArtKind, string[]> = {
  capsule: ['library_600x900.jpg'],
  hero: ['library_hero.jpg'],
  logo: ['logo.png'],
  header: ['header.jpg'],
};

/** Para capas o cache local da Steam é baixa resolução (300x450): preferir CDN. */
const PREFER_CDN: Record<ArtKind, boolean> = { capsule: true, hero: false, logo: false, header: false };

const CDN = 'https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps';

export class ImageService {
  readonly cache: ImageCache;
  private localIndex = new Map<number, Map<string, string>>();
  private missing = new Map<string, number>();
  private revision = 0;
  private inflight = new Map<string, Promise<string | null>>();

  constructor(
    private steamPath: string | null,
    private cacheDir: string,
    private getAvatarPath: () => string | null,
  ) {
    this.cache = new ImageCache(cacheDir);
  }

  setSteamPath(p: string | null) {
    this.steamPath = p;
    this.resetMissing();
  }

  private resetMissing() {
    this.revision++;
    this.localIndex.clear();
    this.missing.clear();
    this.inflight.clear();
  }

  clearCache() {
    this.resetMissing();
    return this.cache.clear();
  }

  async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const parts = url.pathname.split('/').filter(Boolean);
    let file: string | null = null;

    if (url.host === 'achievement' && parts.length === 2) {
      const [id, name] = parts;
      if (/^[1-9]\d{0,9}$/.test(id) && /^[\w-]{1,128}\.jpg$/i.test(name)) {
        file = await this.achievement(id, name);
      }
    } else if (url.host === 'avatar') {
      file = this.getAvatarPath();
    } else if (url.host === 'steam' && parts.length === 2) {
      const appId = Number(parts[0]);
      const kind = parts[1] as ArtKind;
      if (appId && kind in LOCAL_NAMES) file = await this.resolve(appId, kind);
    }

    const body = file && await fs.readFile(file).catch(() => null);
    if (!file || !body) return new Response(null, { status: 404, headers: { 'access-control-allow-origin': '*' } });
    return new Response(body, {
      headers: {
        'content-type': file.endsWith('.png') ? 'image/png' : 'image/jpeg',
        'access-control-allow-origin': '*',
        'cache-control': url.host === 'avatar' || url.searchParams.has('art') ? 'no-store' : 'max-age=86400',
      },
    });
  }

  private async achievement(id: string, name: string) {
    const generation = this.cache.generation;
    const file = path.join(this.cacheDir, 'achievements', id, name);
    if (await exists(file)) return file;
    try {
      const url = `https://shared.fastly.steamstatic.com/community_assets/images/apps/${id}/${name}`;
      const res = await net.fetch(url, { redirect: 'error', signal: AbortSignal.timeout(8000) });
      if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) return null;
      const bytes = Buffer.from(await res.arrayBuffer());
      return await this.cache.write(file, bytes, generation);
    } catch {
      return null;
    }
  }

  private resolve(appId: number, kind: ArtKind): Promise<string | null> {
    const key = `${appId}/${kind}`;
    if ((this.missing.get(key) ?? 0) > Date.now()) return Promise.resolve(null);
    this.missing.delete(key);
    let p = this.inflight.get(key);
    if (!p) {
      p = this.doResolve(appId, kind).finally(() => {
        if (this.inflight.get(key) === p) this.inflight.delete(key);
      });
      this.inflight.set(key, p);
    }
    return p;
  }

  private async doResolve(appId: number, kind: ArtKind): Promise<string | null> {
    const key = `${appId}/${kind}`;
    const generation = this.cache.generation;
    const revision = this.revision;
    const ext = kind === 'logo' ? 'png' : 'jpg';
    const cached = path.join(this.cacheDir, 'steam', `${appId}-${kind}.${ext}`);
    if (await exists(cached)) return cached;

    const local = async () => {
      const idx = await this.indexLocal(appId);
      for (const name of LOCAL_NAMES[kind]) {
        const f = idx.get(name);
        if (f) return f;
      }
      return null;
    };
    const cdn = async () => {
      for (const name of CDN_NAMES[kind]) {
        try {
          const res = await net.fetch(`${CDN}/${appId}/${name}`, { signal: AbortSignal.timeout(8000) });
          if (!res.ok) continue;
          const buf = Buffer.from(await res.arrayBuffer());
          return await this.cache.write(cached, buf, generation);
        } catch {
          /* offline ou bloqueado */
        }
      }
      return null;
    };

    const found = PREFER_CDN[kind] ? (await cdn()) ?? (await local()) : (await local()) ?? (await cdn());
    if (!found && revision === this.revision) this.missing.set(key, Date.now() + 600_000);
    return found;
  }

  /** Indexa appcache/librarycache/<appid>/ (arquivos ficam em subpastas com hash). */
  private async indexLocal(appId: number): Promise<Map<string, string>> {
    const revision = this.revision;
    const hit = this.localIndex.get(appId);
    if (hit) return hit;
    const idx = new Map<string, string>();
    if (this.steamPath) {
      const root = path.join(this.steamPath, 'appcache', 'librarycache', String(appId));
      const walk = async (dir: string, depth: number) => {
        let entries;
        try {
          entries = await fs.readdir(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const e of entries) {
          const full = path.join(dir, e.name);
          if (e.isDirectory() && depth < 2) await walk(full, depth + 1);
          else if (e.isFile() && !idx.has(e.name)) idx.set(e.name, full);
        }
      };
      await walk(root, 0);
      // Layout antigo: librarycache/<appid>_library_hero.jpg
      for (const [kind, names] of Object.entries(LOCAL_NAMES)) {
        void kind;
        for (const name of names) {
          const legacy = path.join(this.steamPath, 'appcache', 'librarycache', `${appId}_${name}`);
          if (!idx.has(name) && (await exists(legacy))) idx.set(name, legacy);
        }
      }
    }
    if (revision === this.revision && idx.size) this.localIndex.set(appId, idx);
    return idx;
  }
}

async function exists(p: string) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}
