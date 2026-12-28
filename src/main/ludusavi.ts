// Onde cada jogo de PC guarda os saves (v1.7): banco público Ludusavi Manifest (MIT, de mtkennerly), baixado só a pedido.
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { plain, sameName } from './cloudSync';
import { overlap } from './cloudFiles';

const URL = 'https://raw.githubusercontent.com/mtkennerly/ludusavi-manifest/master/data/manifest.yaml';
const WEEK = 7 * 86_400_000, MAX = 200 * 1024 * 1024;
export interface SaveRule { name: string; steam: number; saves: string[]; /** Pasta de instalação e programas, só para palpites. */ dirs?: string[]; exes?: string[]; version?: number }
/** Muda quando a leitura do banco muda: o arquivo antigo é baixado de novo na hora. Vai numa primeira linha sem nome, que versões antigas do launcher ignoram. */
const VERSION = 3;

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
    if (indent === 4 && section === 'installDir') { const f = field(text); if (f) (game.dirs ??= []).push(f[0]); }
    if (indent === 4 && section === 'launch') { const f = field(text), exe = f && /([^\\/]+)\.exe$/i.exec(f[0])?.[1]; if (exe) (game.exes ??= []).push(exe); }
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

export interface Places { home: string; documents: string; roaming: string; local: string; publicDir?: string; programData?: string; windows?: string; /** Pasta da Steam. */ steam?: string }
// Pastas que juntam vários jogos nunca são "a pasta de saves" de um.
const WIDE = new Set(['my games', 'saved games', 'savedgames', 'games', 'documents', 'documentos', 'appdata', 'local', 'locallow', 'roaming', 'temp', 'programs', 'common files', 'userdata', 'steamapps', 'common']);

export const isWide = (dir: string) => WIDE.has(path.basename(dir).toLowerCase());
// Nomes que muitos jogos usam no programa ou na pasta: não dizem qual jogo é.
const COMMON = /^(?:game|jogo|jogos|launcher|start|setup|play|client|main|app|bin|win(?:32|64)|x64|x86|nw|rpgrt|dosbox|scummvm|unins\w*|\w*(?:crash|redist|install|config|settings|shipping|helper)\w*)$/;

/** A pasta tem saves do Xbox dentro, mesmo sem ser a deles: …\Packages inteira, XboxGames ou o que as contém. */
export async function holdsXbox(folder: string) {
  if (xboxSave(folder) || /[\\/]xboxgames[\\/]?$/i.test(folder)) return true;
  const inside = async (dir: string) => (await fs.readdir(dir).catch(() => [] as string[])).map(n => n.toLowerCase());
  const has = (names: string[]) => names.some(n => n === 'xboxgames' || n === 'systemappdata' || /^[^\\/]+_[a-z0-9]{13}$/.test(n));
  const names = await inside(folder);
  if (/[\\/]packages[\\/]?$/i.test(folder) && names.some(n => /_[a-z0-9]{13}$/.test(n)) || names.includes('xboxgames') || names.includes('systemappdata') && (await inside(path.join(folder, 'SystemAppData'))).includes('wgs')) return true;
  return names.includes('packages') && has(await inside(path.join(folder, 'Packages')));
}

/** Saves da loja do Xbox (e o app deles inteiro): são da conta do Xbox, que tem a própria nuvem. */
export const xboxSave = (folder: string) => /[\\/]packages[\\/][^\\/]+_[a-z0-9]{13}(?:[\\/]systemappdata(?:[\\/].*)?)?[\\/]?$/i.test(folder) || /[\\/](?:systemappdata[\\/]wgs|xboxgames[\\/]gamesave)(?:[\\/]|$)/i.test(folder);

/** `users`: os nomes que apareceram no lugar da conta. */
export interface FoundFolder { dir: string; users: string[] }
/** Pastas que existem neste PC para uma regra do banco. */
export async function resolveRule(rule: string, at: Places, game: { steam: number; dir?: string }): Promise<FoundFolder[]> {
  const marks: Record<string, string | undefined> = { '<winAppData>': at.roaming, '<winLocalAppData>': at.local, '<winLocalAppDataLow>': path.join(path.dirname(at.local), 'LocalLow'), '<winDocuments>': at.documents,
    '<winPublic>': at.publicDir, '<winProgramData>': at.programData, '<winDir>': at.windows, '<home>': at.home, '<base>': game.dir, '<root>': game.steam ? at.steam : undefined };
  const mark = /^<\w+>/.exec(rule)?.[0] ?? '', root = marks[mark];
  if (!root) return [];
  const rest = rule.slice(mark.length).replace(/<osUserName>/g, path.basename(at.home)).replace(/<storeGameId>/g, game.steam ? String(game.steam) : '<x>').replace(/<game>/g, game.dir ? path.basename(game.dir) : '<x>');
  if (rest.replace(/<storeUserId>/g, '').includes('<')) return [];
  let found: FoundFolder[] = [{ dir: root, users: [] }], glob = false;
  for (const part of rest.split(/[\\/]/).filter(Boolean)) {
    if (part === '..' || part === '.') return [];
    if (part.includes('<storeUserId>')) {
      // "User_<conta>": só as pastas com esse nome. A de cima tem todas as contas e nunca serve no lugar.
      const [before, ...after] = part.split('<storeUserId>').map(s => s.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')), name = new RegExp(`^${before}(.+)${after.join('.+')}$`, 'i');
      const next: FoundFolder[] = [];
      let file = false;
      for (const f of found) for (const e of await fs.readdir(f.dir, { withFileTypes: true }).catch(() => [])) {
        const user = name.exec(e.name)?.[1];
        if (!user) continue;
        if (e.isDirectory()) next.push({ dir: path.join(f.dir, e.name), users: [...f.users, user] }); else file ||= part !== '<storeUserId>';
      }
      // A conta está no nome do arquivo ("save_<conta>.dat"): aí a pasta é mesmo a de cima.
      if (!next.length && file) { glob = true; break; }
      found = next;
      continue;
    }
    if (/[*?[{<]/.test(part)) { glob = true; break; }
    found = found.map(f => ({ ...f, dir: path.join(f.dir, part) }));
  }
  const out: FoundFolder[] = [];
  for (const { dir: full, users } of found) {
    const stat = await fs.stat(full).catch(() => null);
    const dir = stat?.isDirectory() ? full : stat?.isFile() && !glob ? path.dirname(full) : null;
    if (!dir || !path.relative(root, dir) || path.relative(root, dir).startsWith('..') || isWide(dir)) continue;
    // A pasta inteira do jogo (ou uma que o contém) não é pasta de saves.
    if (game.dir && !path.relative(dir, game.dir).startsWith('..') && !path.isAbsolute(path.relative(dir, game.dir))) continue;
    out.push({ dir, users });
  }
  return out;
}

export class SaveDatabase {
  private rules?: Promise<SaveRule[]>;
  constructor(private readonly file: string, private readonly fetcher: typeof fetch | null = fetch) {}
  private load() { return this.rules ??= fs.readFile(this.file, 'utf8').then(t => JSON.parse(t) as SaveRule[]).catch(() => []); }

  /** Baixa o banco se faltar, for de outra versão ou tiver mais de uma semana. false = sem banco. Sem internet, o antigo ainda serve: os cuidados valem ao procurar a pasta. */
  async ready() {
    const age = (await this.load())[0]?.version !== VERSION ? Infinity : await fs.stat(this.file).then(s => Date.now() - s.mtimeMs, () => Infinity);
    if (age > WEEK && this.fetcher) {
      const raw = this.file + '.yaml', temp = this.file + '.tmp';
      try {
        const res = await this.fetcher(URL, { signal: AbortSignal.timeout(90_000), redirect: 'error' });
        if (!res.ok || !res.body) throw new Error();
        await fs.mkdir(path.dirname(this.file), { recursive: true });
        let size = 0;
        const out = await fs.open(raw, 'w');
        try { for await (const chunk of Readable.fromWeb(res.body as never)) { if ((size += chunk.length) > MAX) throw new Error(); await out.write(chunk); } } finally { await out.close(); }
        const found = await parseManifest(createInterface({ input: createReadStream(raw, 'utf8'), crlfDelay: Infinity }));
        if (found.length < 1000) throw new Error();
        const rules: SaveRule[] = [{ name: '', steam: 0, saves: [], version: VERSION }, ...found];
        await fs.writeFile(temp, JSON.stringify(rules));
        await fs.rename(temp, this.file);
        this.rules = Promise.resolve(rules);
      } catch { /* continua com o banco antigo, se houver */ }
      finally { await Promise.all([raw, temp].map(f => fs.unlink(f).catch(() => {}))); }
    }
    return (await this.load()).length > 0;
  }

  /** `sure`: a única pasta certa. Na dúvida entre jogos, pastas ou contas, a pessoa escolhe. `xbox`: há save da loja do Xbox, que fica de fora. `guess`: o jogo que parece ser, quando só a pasta ou o programa dele bate. */
  async folders(game: { name: string; steam: number; dir?: string; exe?: string; /** Conta em uso na Steam (o número curto). */ account?: string | null }, at: Places): Promise<{ folders: string[]; sure?: string; xbox: boolean; known: boolean; guess?: string }> {
    const rules = (await this.load()).filter(r => !game.steam || !r.steam || r.steam === game.steam), named = () => { const same = rules.filter(r => sameName(r.name, game.name)); return same.find(r => r.name === game.name) ?? (same.length === 1 ? same[0] : undefined); };
    const sureRule = (game.steam ? rules.find(r => r.steam === game.steam) : undefined) ?? named(), rule = sureRule ?? await this.guess(game, rules);
    const found: (FoundFolder & { save: string })[] = [];
    let xbox = false;
    for (const save of rule?.saves ?? []) for (const f of await resolveRule(save, at, game)) {
      if (xboxSave(f.dir)) { xbox = true; continue; }
      // Dentro da Steam, a pasta de outra conta é de outra pessoa. Sem saber a conta em uso, nenhuma serve.
      if (at.steam) {
        const rel = path.relative(path.join(at.steam, 'userdata'), f.dir);
        if (!path.isAbsolute(rel) && !/^\.\.(?:[\\/]|$)/.test(rel)) {
          const [account, app] = rel.split(/[\\/]/);
          if (!game.account || account !== game.account || !game.steam || app !== String(game.steam)) continue;
        }
      }
      // Uma dentro da outra: fica a de fora.
      if (found.some(x => overlap(x.dir, f.dir) && x.dir.length <= f.dir.length)) continue;
      for (let i = found.length; i--;) if (overlap(found[i].dir, f.dir)) found.splice(i, 1);
      found.push({ ...f, save });
    }
    const long = game.account && String(BigInt(game.account) + 76561197960265728n);
    const mine = (f: FoundFolder) => !!long && f.users.some(u => u === game.account || u === long), other = (f: FoundFolder) => !!long && !mine(f) && f.users.some(u => /^7656119\d{10}$/.test(u));
    const own = found.filter(mine), only = found.length === 1 && !other(found[0]) ? found[0]
      : own.length === 1 && found.every(f => f === own[0] || f.save === own[0].save) ? own[0] : undefined;
    return { folders: [...own, ...found.filter(f => !own.includes(f))].slice(0, 8).map(f => f.dir), sure: sureRule && only?.dir, xbox, known: !!sureRule, guess: sureRule ? undefined : rule?.name };
  }
  /** Só palpite: um único jogo do banco com a mesma pasta de instalação ou o mesmo programa. */
  private async guess(game: { dir?: string; exe?: string }, rules: SaveRule[]) {
    const names = game.exe ? [path.basename(game.exe)] : game.dir ? (await fs.readdir(game.dir).catch(() => [] as string[])).slice(0, 2000) : [];
    const programs = new Set(names.flatMap(n => /\.exe$/i.test(n) ? [plain(n.slice(0, -4))] : []).filter(n => n.length > 2 && !COMMON.test(n))), folder = game.dir ? plain(path.basename(game.dir)) : '';
    const one = (list: SaveRule[]) => list.length === 1 ? list[0] : undefined;
    return one(programs.size ? rules.filter(r => r.exes?.some(e => programs.has(plain(e)))) : []) ?? one(folder.length > 2 && !COMMON.test(folder) ? rules.filter(r => r.dirs?.some(d => plain(d) === folder)) : []);
  }
}
