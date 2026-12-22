// Capas dos jogos que não são da Steam (v1.6): imagem escolhida pela pessoa, capa da própria loja ou, quando o
// nome é idêntico ao de um jogo da loja da Steam, as artes públicas de lá. Só o nome do jogo é consultado.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import type { ImageCache } from './imageCache';
import { imageBytes, mime } from './gridArt';
import { storeImage } from './ownedStores';

const AGAIN = 14 * 24 * 60 * 60_000;
export const plainName = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f™®©]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Só aceita o nome idêntico: uma capa errada é pior que nenhuma. */
export function matchSteam(body: unknown, name: string): number {
  const items = (body as { items?: unknown })?.items, wanted = plainName(name);
  if (!Array.isArray(items) || !wanted) return 0;
  const hit = items.find(i => i?.type === 'app' && Number.isInteger(i.id) && i.id > 0 && i.id <= 0xffffffff && typeof i.name === 'string' && plainName(i.name) === wanted);
  return hit?.id ?? 0;
}

export interface StoreArtOptions {
  file: string; cache: ImageCache; online: boolean; changed: () => void;
  local: (id: string) => string | undefined; remote: (id: string) => string | undefined;
  request?: typeof fetch; pause?: number; now?: () => number;
}

export class StoreArt {
  private known?: Promise<Map<string, { app: number; at: number }>>;
  private names = new Map<string, { app: number; at: number }>();
  private wanted: string[] = [];
  private running = false;
  constructor(private options: StoreArtOptions) {}
  private get now() { return (this.options.now ?? Date.now)(); }
  private load() {
    return this.known ??= fs.readFile(this.options.file, 'utf8').then(text => {
      const data = JSON.parse(text);
      for (const [name, v] of Object.entries(data?.names ?? {}) as [string, { app: number; at: number }][])
        if (Number.isInteger(v?.app) && v.app >= 0 && v.app <= 0xffffffff && Number.isFinite(v.at)) this.names.set(name, v);
    }).catch(() => {}).then(() => this.names);
  }

  /** Código da Steam com as artes deste nome, se já conhecido. A procura acontece depois, uma por vez. */
  async app(name: string): Promise<number | undefined> {
    const key = plainName(name), hit = (await this.load()).get(key);
    if (key && this.options.online && (!hit || !hit.app && this.now - hit.at > AGAIN) && !this.wanted.includes(key) && this.wanted.length < 300) {
      this.wanted.push(key);
      void this.search();
    }
    return hit?.app || undefined;
  }
  private async search() {
    if (this.running) return;
    this.running = true;
    let found = 0;
    try {
      while (this.wanted.length) {
        const name = this.wanted[0];
        const query = new URLSearchParams({ term: name, l: 'english', cc: 'US' });
        const response = await (this.options.request ?? fetch)('https://store.steampowered.com/api/storesearch/?' + query, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
        if (!response.ok) throw new Error(); // limite ou queda: tenta na próxima leitura da biblioteca
        const app = matchSteam(await response.json(), name);
        this.names.set(name, { app, at: this.now });
        if (app) found++;
        this.wanted.shift();
        await new Promise(r => setTimeout(r, this.options.pause ?? 700));
      }
    } catch { this.wanted = []; }
    finally {
      this.running = false;
      await fs.writeFile(this.options.file + '.tmp', JSON.stringify({ names: Object.fromEntries(this.names) }))
        .then(() => fs.rename(this.options.file + '.tmp', this.options.file)).catch(() => {});
      if (found) this.options.changed();
    }
  }

  /** gameimg://store/<id>/cover */
  async serve(url: URL): Promise<Response | null> {
    if (url.hostname !== 'store') return null;
    const [, raw, kind] = url.pathname.split('/');
    try {
      if (kind !== 'cover') throw new Error();
      const id = decodeURIComponent(raw), file = this.options.local(id);
      const bytes = file ? await fs.readFile(file) : await this.download(this.options.remote(id));
      const type = mime(bytes);
      if (!type) throw new Error();
      return new Response(new Uint8Array(bytes), { headers: { 'content-type': type, 'access-control-allow-origin': '*', 'cache-control': file ? 'no-store' : 'max-age=86400' } });
    } catch { return new Response(null, { status: 404, headers: { 'access-control-allow-origin': '*' } }); }
  }
  private async download(source?: string) {
    const url = storeImage(source);
    if (!url) throw new Error();
    const generation = this.options.cache.generation;
    const file = this.options.cache.artPath(createHash('sha256').update(url).digest('hex'));
    const saved = await fs.readFile(file).catch(() => null);
    if (saved && mime(saved)) return saved;
    if (!this.options.online) throw new Error();
    const bytes = await imageBytes(await (this.options.request ?? fetch)(url, { redirect: 'error', signal: AbortSignal.timeout(12_000) }));
    await this.options.cache.write(file, bytes, generation);
    return bytes;
  }
}
