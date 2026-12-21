import fs from 'node:fs/promises';
import path from 'node:path';
import { noLinks } from './realPath';

const privateField = /(?:[\w-]*(?:key|token|password|passwd|secret|credential|authorization|senha|chave)|y)/i.source;
const assignment = new RegExp(String.raw`(?<![\w-])(["']?${privateField}["']?\s*(?:=|:|%3D)\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(?:Bearer|Basic)\s+[^\s,;}]+|[^\s&#,;}]+)`, 'gi');
// Começa só no início do trecho. Uma linha sem endereço não repete a tentativa a cada caractere.
const mailLocal = String.raw`[\p{L}\p{N}.!#$%&'*+/=?^_\x60{|}~-]`;
const email = new RegExp(String.raw`(?<!${mailLocal})${mailLocal}+(?:@|%40)[\p{L}\p{N}.-]+\.\p{L}{2,}`, 'gu');
const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Remove valores antes de qualquer gravação. O exportador repete a proteção para arquivos antigos.
export function redact(message: string, homes: readonly string[]) {
  const value = message.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .replace(assignment, '$1[redigido]')
    .replace(/\b(?:Bearer|Basic)\s+[^\s,;]+/gi, '[redigido]')
    .replace(email, '[redigido]')
    .replace(/\b[a-f0-9]{32,}\b|\beyJ[\w-]+\.[\w-]+\.[\w-]+\b/gi, '[redigido]');
  const roots = homes.flatMap(home => {
    if (!home || !path.isAbsolute(home)) return [];
    const windows = home.replace(/\//g, '\\');
    const forward = home.replace(/\\/g, '/');
    return [home, windows, forward, windows.replace(/\\/g, '\\\\'), encodeURIComponent(home), encodeURI(forward)];
  });
  return [...new Set(roots)].sort((a, b) => b.length - a.length).reduce((line, root) =>
    line.replace(new RegExp(`${escaped(root)}(?=$|[\\s\\\\/"'?#:;,)]|%2f|%5c)`, 'gi'), '%USERPROFILE%'), value);
}

export class DiagnosticLog {
  private pending = Promise.resolve();
  private count = 0;
  constructor(private readonly folder: string, private readonly homes: readonly string[], private readonly limit = 1024 * 1024) {}

  private file(index: number) { return path.join(this.folder, index ? `launcher.log.${index}` : 'launcher.log'); }

  private async size(index: number) {
    const stat = await fs.lstat(this.file(index)).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    });
    if (stat && (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)) throw new Error('Arquivo de log inválido.');
    return stat?.size;
  }

  private async prepare() {
    if (!await noLinks(path.dirname(this.folder))) throw new Error('Pasta de logs inválida.');
    await fs.mkdir(this.folder).catch(error => { if (error.code !== 'EEXIST') throw error; });
    if (!await noLinks(this.folder) || !(await fs.lstat(this.folder)).isDirectory()) throw new Error('Pasta de logs inválida.');
  }

  write(message: string) {
    if (this.count >= 128) return this.pending;
    this.count++;
    const clean = redact(message, this.homes).replace(/\n/g, ' ');
    const content = Buffer.from(`${new Date().toISOString()} ${clean}`).subarray(0, Math.min(8192, this.limit - 1));
    const line = Buffer.concat([content, Buffer.from('\n')]);
    // Uma fila por instância evita intercalar linhas e garante o limite durante a rotação.
    this.pending = this.pending.then(async () => {
      await this.prepare();
      const size = await this.size(0) ?? 0;
      if (size + line.length > this.limit) {
        const segments = await Promise.all([1, 2, 3, 4].map(index => this.size(index)));
        if (segments[3] !== undefined) await fs.unlink(this.file(4));
        for (let index = 3; index > 0; index--) {
          if (segments[index - 1] !== undefined) await fs.rename(this.file(index), this.file(index + 1));
        }
        await fs.rename(this.file(0), this.file(1));
      }
      await fs.appendFile(this.file(0), line);
    }).catch(() => { /* Falhar ao escrever diagnósticos não impede abrir o launcher. */ }).finally(() => { this.count--; });
    return this.pending;
  }

  export() {
    const read = this.pending.then(async () => {
      await this.prepare();
      const lines: string[] = [];
      for (let index = 4; index >= 0; index--) {
        const size = await this.size(index);
        if (size === undefined || size > this.limit) continue;
        const contents = await fs.readFile(this.file(index), 'utf8');
        // Arquivos antigos podem conter uma única linha enorme. Mantém o mesmo limite do escritor.
        lines.push(contents.split('\n').filter(Boolean).map(line => redact(line.slice(0, 8192), this.homes)).join('\n'));
      }
      return lines.join('\n');
    });
    this.pending = read.then(() => {}, () => {});
    return read;
  }
}
