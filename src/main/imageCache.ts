import fs from 'node:fs/promises';
import path from 'node:path';
import { noLinks } from './realPath';
import { cacheLimit } from '../shared/preferences';

// Somente arquivos do imgcache. Não seguir links para bibliotecas ou outros diretórios.
export class ImageCache {
  private pending: Promise<void>;
  private files = new Map<string, { bytes: number; time: number }>();
  private total = 0;
  generation = 0;

  constructor(private root: string, private limit = cacheLimit) {
    this.pending = this.scan().then(() => this.trim(this.limit)).catch(() => {});
  }

  private async scan() {
    this.files.clear();
    this.total = 0;
    const visit = async (dir: string) => {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) await visit(file);
        else if (entry.isFile()) {
          const stat = await fs.stat(file).catch(() => null);
          if (stat) {
            this.files.set(file, { bytes: stat.size, time: stat.mtimeMs });
            this.total += stat.size;
          }
        }
      }
    };
    await fs.mkdir(this.root, { recursive: true });
    if ((await fs.lstat(this.root)).isSymbolicLink()) throw new Error('Diretório de cache inválido');
    await visit(this.root);
  }

  private async trim(target: number) {
    if (target && this.total <= target) return;
    const oldest = [...this.files].sort((a, b) => a[1].time - b[1].time);
    for (const [file, info] of oldest) {
      if (target && this.total <= target) break;
      try {
        await fs.unlink(file);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') continue;
      }
      this.files.delete(file);
      this.total -= info.bytes;
    }
  }

  private enqueue<T>(work: () => Promise<T>) {
    const result = this.pending.then(work);
    this.pending = result.then(() => {}, () => {});
    return result;
  }

  write(file: string, bytes: Buffer, generation: number) {
    return this.enqueue(async () => {
      if (generation !== this.generation || bytes.length > this.limit) return null;
      const relative = path.relative(this.root, file);
      if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
      const dir = path.dirname(file);
      await fs.mkdir(dir, { recursive: true });
      if (!await noLinks(dir)) return null;
      const existing = await fs.lstat(file).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      if (existing && !existing.isFile()) return null;
      await fs.writeFile(file, bytes);
      this.total += bytes.length - (this.files.get(file)?.bytes ?? 0);
      this.files.set(file, { bytes: bytes.length, time: Date.now() });
      await this.trim(this.limit);
      return file;
    });
  }

  // O serviço de conquistas valida o nome antes de escolher este caminho de cache.
  retroBadgePath(name: string) {
    return path.join(this.root, 'retroachievements', name);
  }

  artPath(hash: string) {
    return path.join(this.root, 'steamgriddb', hash);
  }

  size() {
    return this.enqueue(async () => this.total);
  }

  // Bloqueia gravações concorrentes e descarta downloads iniciados antes da confirmação.
  recycle(work: () => Promise<void>) {
    this.generation++;
    return this.enqueue(async () => {
      try { await work(); } finally { await this.scan(); }
    });
  }

  clear() {
    this.generation++;
    return this.enqueue(async () => {
      await this.scan();
      await this.trim(0);
      if (this.files.size) throw new Error('Limpeza incompleta');
      return this.total;
    });
  }
}
