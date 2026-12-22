// Onde cada jogo de PC guarda os saves (v1.7): banco público Ludusavi Manifest (MIT, de mtkennerly), baixado só a pedido.
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { plain } from './cloudSync';
import { overlap } from './cloudFiles';

const URL = 'https://raw.githubusercontent.com/mtkennerly/ludusavi-manifest/master/data/manifest.yaml';
const WEEK = 7 * 86_400_000, MAX = 200 * 1024 * 1024;
export interface SaveRule { name: string; steam: number; saves: string[] }

/** "chave: resto". A chave pode vir entre aspas. */
function field(s: string): [string, string] | null {
  const quote = s[0];
  if (quote === '"' || quote === "'") {
    for (let i = 1; i < s.length; i++) {
      if (quote === '"' && s[i] === '\\') { i++; continue; }
      if (s[i] !== quote) continue;
      if (quote === "'" && s[i + 1] === "'") { i++; continue; }
      const raw = s.slice(0, i + 1), rest = s.slice(i + 1).trimStart();
      if (!rest.startsWith(':')) return null;
      let key: string;
      try { key = quote === '"' ? JSON.parse(raw) : raw.slice(1, -1).replace(/''/g, "'"); } catch { return null; }
      return [key, rest.slice(1).trim()];
    }
    return null;
  }
  const i = s.indexOf(': ');
  return i > 0 ? [s.slice(0, i), s.slice(i + 2).trim()] : s.endsWith(':') ? [s.slice(0, -1), ''] : null;
}
const value = (s: string) => s.trim().replace(/^(['"])(.*)\1$/, '$2');

/** Leitor só para o formato do banco: blocos com 2 espaços. */
export async function parseManifest(lines: AsyncIterable<string>): Promise<SaveRule[]> {
  const out: SaveRule[] = [];
  let game: SaveRule | null = null, section = '', file: string | null = null, sub = '', save = false, when: Record<string, string>[] = [];
  const close = () => {
    if (game && file !== null && save && (!when.length || when.some(w => !w.os || w.os === 'windows'))) game.saves.push(file);
    file = null; sub = ''; save = false; when = [];
  };
  const end = () => { close(); if (game?.saves.length) out.push(game); };
  for await (const line of lines) {
    const text = line.trimStart(), indent = line.length - text.length;
    if (!text || text.startsWith('#') || text.startsWith('---')) continue;
    if (indent === 0) { end(); const f = field(text); game = f ? { name: f[0], steam: 0, saves: [] } : null; section = ''; continue; }
    if (!game) continue;
    if (indent === 2) { close(); section = field(text)?.[0] ?? ''; continue; }
    if (section === 'steam' && indent === 4) { const f = field(text); if (f?.[0] === 'id') game.steam = Number(value(f[1])) || 0; }
    if (section !== 'files') continue;
    if (indent === 4) { close(); file = field(text)?.[0] ?? null; }
    else if (indent === 6) sub = field(text)?.[0] ?? '';
    else if (indent === 8 && text.startsWith('- ')) {
      if (sub === 'tags') save ||= value(text.slice(2)) === 'save';
      else if (sub === 'when') { const f = field(text.slice(2)); when.push(f ? { [f[0]]: value(f[1]) } : {}); }
    } else if (indent === 10 && sub === 'when' && when.length) { const f = field(text); if (f) when[when.length - 1][f[0]] = value(f[1]); }
  }
  end();
  return out;
}

export interface Places { home: string; documents: string; roaming: string; local: string; publicDir?: string; programData?: string; windows?: string }
// Pastas que juntam vários jogos nunca são "a pasta de saves" de um.
const WIDE = new Set(['my games', 'saved games', 'savedgames', 'games', 'documents', 'documentos', 'appdata', 'local', 'locallow', 'roaming', 'temp', 'programs', 'common files', 'userdata', 'steamapps', 'common']);

/** Pastas que existem neste PC para uma regra do banco. */
export async function resolveRule(rule: string, at: Places, game: { steam: number; dir?: string }) {
  const marks: Record<string, string | undefined> = { '<winAppData>': at.roaming, '<winLocalAppData>': at.local, '<winLocalAppDataLow>': path.join(path.dirname(at.local), 'LocalLow'), '<winDocuments>': at.documents,
    '<winPublic>': at.publicDir, '<winProgramData>': at.programData, '<winDir>': at.windows, '<home>': at.home, '<base>': game.dir };
  const mark = /^<\w+>/.exec(rule)?.[0] ?? '', root = marks[mark];
  if (!root) return [];
  const rest = rule.slice(mark.length).replace(/<osUserName>/g, path.basename(at.home)).replace(/<storeGameId>/g, game.steam ? String(game.steam) : '<x>').replace(/<game>/g, game.dir ? path.basename(game.dir) : '<x>');
  if (rest.replace(/<storeUserId>/g, '').includes('<')) return [];
  let found = [root], glob = false;
  for (const part of rest.split(/[\\/]/).filter(Boolean)) {
    if (part === '..' || part === '.') return [];
    if (part === '<storeUserId>') {
      found = (await Promise.all(found.map(async d => (await fs.readdir(d, { withFileTypes: true }).catch(() => [])).filter(e => e.isDirectory()).map(e => path.join(d, e.name))))).flat().slice(0, 20);
      continue;
    }
    if (/[*?[{<]/.test(part)) { glob = true; break; }
    found = found.map(d => path.join(d, part));
  }
  const out: string[] = [];
  for (const full of found) {
    const stat = await fs.stat(full).catch(() => null);
    const dir = stat?.isDirectory() ? full : stat?.isFile() && !glob ? path.dirname(full) : null;
    if (!dir || !path.relative(root, dir) || path.relative(root, dir).startsWith('..') || WIDE.has(path.basename(dir).toLowerCase())) continue;
    // A pasta inteira do jogo (ou uma que o contém) não é pasta de saves.
    if (game.dir && !path.relative(dir, game.dir).startsWith('..') && !path.isAbsolute(path.relative(dir, game.dir))) continue;
    out.push(dir);
  }
  return out;
}

export class SaveDatabase {
  private rules?: Promise<SaveRule[]>;
  constructor(private readonly file: string, private readonly fetcher: typeof fetch | null = fetch) {}
  private load() { return this.rules ??= fs.readFile(this.file, 'utf8').then(t => JSON.parse(t) as SaveRule[]).catch(() => []); }

  /** Baixa o banco se faltar ou tiver mais de uma semana. false = sem banco. */
  async ready() {
    const age = await fs.stat(this.file).then(s => Date.now() - s.mtimeMs, () => Infinity);
    if (age > WEEK && this.fetcher) {
      const raw = this.file + '.yaml', temp = this.file + '.tmp';
      try {
        const res = await this.fetcher(URL, { signal: AbortSignal.timeout(90_000), redirect: 'error' });
        if (!res.ok || !res.body) throw new Error();
        await fs.mkdir(path.dirname(this.file), { recursive: true });
        let size = 0;
        const out = await fs.open(raw, 'w');
        try { for await (const chunk of Readable.fromWeb(res.body as never)) { if ((size += chunk.length) > MAX) throw new Error(); await out.write(chunk); } } finally { await out.close(); }
        const rules = await parseManifest(createInterface({ input: createReadStream(raw, 'utf8'), crlfDelay: Infinity }));
        if (rules.length < 1000) throw new Error();
        await fs.writeFile(temp, JSON.stringify(rules));
        await fs.rename(temp, this.file);
        this.rules = Promise.resolve(rules);
      } catch { /* continua com o banco antigo, se houver */ }
      finally { await Promise.all([raw, temp].map(f => fs.unlink(f).catch(() => {}))); }
    }
    return (await this.load()).length > 0;
  }

  async folders(game: { name: string; steam: number; dir?: string }, at: Places) {
    const name = plain(game.name), rules = await this.load();
    const rule = (game.steam ? rules.find(r => r.steam === game.steam) : undefined) ?? rules.find(r => plain(r.name) === name);
    const found: string[] = [];
    for (const save of rule?.saves ?? []) for (const dir of await resolveRule(save, at, game)) {
      // Uma dentro da outra: fica a de fora.
      if (found.some(f => overlap(f, dir) && f.length <= dir.length)) continue;
      for (let i = found.length; i--;) if (overlap(found[i], dir)) found.splice(i, 1);
      found.push(dir);
    }
    return found.slice(0, 8);
  }
}
