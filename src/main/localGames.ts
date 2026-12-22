// Jogos de fora das lojas, adicionados pela pessoa (v1.6). A lista fica em userData/local-games.json.
// A interface recebe nomes e tokens; caminhos nunca saem do processo principal e nada é movido ou apagado.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { splitArgs, joinArgs } from '../shared/retro';
import { localId } from '../shared/stores';
import type { AddCandidate, LocalDetails } from '../shared/localGames';
import type { Installation } from './stores';
import { mime } from './gridArt';

export interface LocalGame { id: string; name: string; exe: string; args: string[]; cwd: string; cover?: string; removed?: boolean;
  /** Argumentos de quando foi adicionado: o mesmo atalho não volta à lista depois de uma edição. */
  first?: string[] }
export interface Shortcut { target: string; args?: string; cwd?: string }
export interface LocalOptions {
  dir: string;
  /** Pastas com atalhos do Windows (Menu Iniciar e Área de Trabalho). */
  menus: string[];
  /** Pastas gerais: um jogo solto nelas é reconhecido só pelo próprio .exe, não pela pasta. */
  shared: () => string[];
  /** Pastas e programas que já aparecem no launcher ou não são jogos. */
  known: () => string[];
  readShortcut: (file: string) => Shortcut;
  changed?: () => void;
}

const LIMIT = 500;
const MAX_IMAGE = 12 * 1024 ** 2;
const inside = (dir: string, file: string) => { const r = path.win32.relative(dir, file); return !r || r !== '..' && !r.startsWith('..\\') && !path.win32.isAbsolute(r); };
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const driveExe = (file: unknown): file is string => typeof file === 'string' && file.length <= 1024 && /^[A-Za-z]:\\/.test(file) && /\.exe$/i.test(file) && !/[<>:"|?*\x00-\x1f]/.test(file.slice(2));
const isSame = (g: LocalGame, app: { exe: string; args: string[] }) => same(g.exe, app.exe) && [g.args, g.first].some(a => a?.join('\0') === app.args.join('\0'));
const nameOf = (v: unknown) => typeof v === 'string' ? v.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 120) : '';
/** Desinstaladores, ajudas e instaladores que costumam vir no Menu Iniciar junto do jogo. */
const NOISE = /unins|uninstall|desinstal|remover |\bsetup\b|instalador|installer|redist|crash ?(?:report|handler)|\bhelp\b|ajuda|leia-?me|read ?me|manual|website|\bsite\b|update|atualiza|config(?:uration|urações|urar)?$|settings$/i;

function valid(g: LocalGame) {
  return !!g && localId(String(g.id).replace(/^local:/, '')) && String(g.id).startsWith('local:') && !!nameOf(g.name) && driveExe(g.exe) &&
    Array.isArray(g.args) && g.args.length <= 64 && g.args.every(a => typeof a === 'string' && a.length <= 2000 && !/[\x00-\x1f]/.test(a)) &&
    typeof g.cwd === 'string' && path.win32.isAbsolute(g.cwd) && (g.first === undefined || Array.isArray(g.first)) && (g.cover === undefined || /^[0-9a-f-]{36}\.(png|jpg|webp)$/.test(g.cover));
}
export function parseArguments(text: unknown): string[] {
  if (typeof text !== 'string' || text.length > 4000 || /[\x00-\x08\x0a-\x1f]/.test(text)) throw new Error('Argumentos inválidos.');
  const args = splitArgs(text);
  if (args.length > 64) throw new Error('São argumentos demais.');
  return args;
}

export class LocalGames {
  private games?: Promise<LocalGame[]>;
  private list: LocalGame[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  private offers = new Map<string, { name: string; exe: string; args: string[]; cwd: string }>();
  constructor(private options: LocalOptions) {}
  private get file() { return path.join(this.options.dir, 'local-games.json'); }
  private get covers() { return path.join(this.options.dir, 'local-covers'); }

  load(): Promise<LocalGame[]> {
    return this.games ??= (async () => {
      let text: string;
      try { text = await fs.readFile(this.file, 'utf8'); }
      catch (err) { if ((err as NodeJS.ErrnoException).code === 'ENOENT') return this.list = []; throw err; }
      const data = JSON.parse(text);
      if (data?.version !== 1 || !Array.isArray(data.games)) throw new Error('A lista de jogos adicionados não pôde ser lida.');
      return this.list = data.games.filter(valid);
    })().catch(err => { this.games = undefined; throw err; });
  }
  /** Uma mudança por vez; a memória só muda depois da gravação. */
  private change<T>(work: (games: LocalGame[]) => T | Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const next = structuredClone(await this.load());
      const result = await work(next);
      await fs.mkdir(this.options.dir, { recursive: true });
      await fs.writeFile(this.file + '.tmp', JSON.stringify({ version: 1, games: next }, null, 1));
      await fs.rename(this.file + '.tmp', this.file);
      this.list = next;
      this.games = Promise.resolve(next);
      this.options.changed?.();
      return result;
    });
    this.queue = run.catch(() => {});
    return run;
  }

  find(id: unknown) { return this.list.find(g => g.id === id && !g.removed); }
  /** Jogos removidos continuam com nome, para o histórico e as estatísticas. */
  nameOf(id: string) { return this.list.find(g => g.id === id)?.name; }
  installation(g: LocalGame): Installation {
    const dir = path.win32.dirname(g.exe);
    const loose = path.win32.parse(dir).root === dir || this.options.shared().some(d => same(path.win32.normalize(d), dir));
    return { store: 'local', key: g.id.slice(6), name: g.name, dir, exe: g.exe, args: g.args, cwd: g.cwd, only: loose || undefined };
  }
  async entries(): Promise<Map<string, Installation>> {
    return new Map((await this.load().catch(() => [])).filter(g => !g.removed).map(g => [g.id, this.installation(g)]));
  }

  private offer(name: string, exe: string, args: string[], cwd: string): AddCandidate {
    if (this.offers.size > 3000) this.offers.delete(this.offers.keys().next().value!);
    const token = randomUUID();
    this.offers.set(token, { name, exe, args, cwd });
    return { token, name };
  }
  /** Aceita um .exe ou um atalho .lnk para um .exe. */
  private async inspect(file: string): Promise<{ name: string; exe: string; args: string[]; cwd: string } | null> {
    let target = file, args: string[] = [], cwd = '';
    if (/\.lnk$/i.test(file)) {
      try {
        const link = this.options.readShortcut(file);
        target = link.target; cwd = link.cwd ?? '';
        args = parseArguments(link.args ?? '');
      } catch { return null; }
    }
    target = path.win32.normalize(target);
    if (!driveExe(target) || !(await fs.stat(target).catch(() => null))?.isFile()) return null;
    // O Windows informa o caminho verdadeiro do processo. Unidades de rede e subst ficam com o caminho dado.
    const real = await fs.realpath(target).catch(() => target);
    const exe = driveExe(real) ? real : target;
    const work = path.win32.isAbsolute(cwd) && (await fs.stat(cwd).catch(() => null))?.isDirectory() ? cwd : path.win32.dirname(exe);
    return { name: nameOf(path.win32.parse(file).name) || 'Jogo', exe, args, cwd: work };
  }

  /** Programas do Menu Iniciar e da Área de Trabalho que ainda não estão no launcher. */
  async candidates(): Promise<AddCandidate[]> {
    const games = await this.load(), known = this.options.known();
    const found = new Map<string, { name: string; exe: string; args: string[]; cwd: string }>();
    const visit = async (dir: string, depth: number): Promise<void> => {
      for (const item of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const file = path.join(dir, item.name);
        if (item.isDirectory()) { if (depth) await visit(file, depth - 1); continue; }
        if (found.size >= LIMIT || !/\.lnk$/i.test(item.name) || NOISE.test(path.parse(item.name).name)) continue;
        const app = await this.inspect(file);
        if (!app || NOISE.test(path.win32.basename(app.exe, '.exe')) || known.some(k => inside(k, app.exe)) ||
          games.some(g => !g.removed && isSame(g, app))) continue;
        // O mesmo programa costuma estar no Menu Iniciar e na Área de Trabalho, às vezes com argumentos diferentes.
        if ([...found.values()].some(f => same(f.exe, app.exe) && (f.name.toLowerCase() === app.name.toLowerCase() || f.args.join('\0') === app.args.join('\0')))) continue;
        found.set(app.exe + '\0' + app.args.join('\0'), app);
      }
    };
    for (const dir of this.options.menus) await visit(dir, 4);
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true })).map(a => this.offer(a.name, a.exe, a.args, a.cwd));
  }

  async picked(file: string): Promise<AddCandidate> {
    const app = await this.inspect(file);
    if (!app) throw new Error('Escolha o arquivo .exe do jogo ou um atalho dele.');
    // "game.exe" e "launcher.exe" dizem pouco; a pasta costuma ter o nome do jogo.
    if (/^(game|jogo|launcher|start|play|main|run|bin|.{1,3})$/i.test(app.name) && !/\.lnk$/i.test(file)) {
      const folder = path.win32.dirname(app.exe).split('\\').reverse().find(p => !/^(bin(aries)?|win(32|64)|x(64|86)|release|shipping|)$/i.test(p));
      if (folder && !folder.endsWith(':')) app.name = nameOf(folder);
    }
    return this.offer(app.name, app.exe, app.args, app.cwd);
  }

  async add(token: unknown, name: unknown): Promise<string> {
    const app = typeof token === 'string' ? this.offers.get(token) : undefined;
    const title = nameOf(name);
    if (!app) throw new Error('A lista expirou. Procure de novo.');
    if (!title) throw new Error('Digite o nome do jogo.');
    const id = await this.change(games => {
      if (games.some(g => !g.removed && isSame(g, app))) throw new Error('Esse jogo já está na Biblioteca.');
      if (games.filter(g => !g.removed).length >= LIMIT) throw new Error('A Biblioteca já tem jogos demais adicionados à mão.');
      // Adicionar de novo traz de volta as horas e o progresso de antes.
      const old = games.find(g => isSame(g, app));
      if (old) { delete old.removed; old.name = title; old.cwd = app.cwd; return old.id; }
      const game: LocalGame = { id: 'local:' + randomUUID(), name: title, exe: app.exe, args: app.args, cwd: app.cwd, first: app.args };
      games.push(game);
      return game.id;
    });
    this.offers.delete(token as string);
    return id;
  }

  async details(id: unknown): Promise<LocalDetails> {
    await this.load();
    const g = this.find(id);
    if (!g) throw new Error('Jogo inválido.');
    return { name: g.name, file: path.win32.basename(g.exe), args: joinArgs(g.args), cover: !!g.cover, found: !!(await fs.stat(g.exe).catch(() => null))?.isFile() };
  }
  private edit(id: unknown, work: (g: LocalGame) => void | Promise<void>) {
    return this.change(async games => {
      const g = games.find(x => x.id === id && !x.removed);
      if (!g) throw new Error('Jogo inválido.');
      await work(g);
    });
  }
  async save(id: unknown, name: unknown, args: unknown) {
    const title = nameOf(name), list = parseArguments(args);
    if (!title) throw new Error('Digite o nome do jogo.');
    await this.edit(id, g => { g.name = title; g.args = list; });
  }
  /** Outro arquivo para o mesmo jogo (mudou de pasta). O histórico continua. */
  async relocate(id: unknown, file: string) {
    const app = await this.inspect(file);
    if (!app) throw new Error('Escolha o arquivo .exe do jogo ou um atalho dele.');
    await this.edit(id, g => { g.exe = app.exe; g.cwd = app.cwd; });
  }
  async remove(id: unknown) { await this.edit(id, g => { g.removed = true; }); }

  async setCover(id: unknown, file: string | null) {
    let cover: string | undefined;
    if (file) {
      const st = await fs.stat(file);
      if (!st.isFile() || st.size > MAX_IMAGE) throw new Error('A imagem precisa ter até 12 MB.');
      const bytes = await fs.readFile(file), type = mime(bytes);
      if (!type) throw new Error('Use uma imagem PNG, JPG ou WEBP.');
      cover = `${randomUUID()}.${type === 'image/jpeg' ? 'jpg' : type.slice(6)}`;
      await fs.mkdir(this.covers, { recursive: true });
      await fs.writeFile(path.join(this.covers, cover), bytes, { flag: 'wx' });
    }
    let old: string | undefined;
    try { await this.edit(id, g => { old = g.cover; if (cover) g.cover = cover; else delete g.cover; }); }
    catch (err) { if (cover) await fs.rm(path.join(this.covers, cover), { force: true }).catch(() => {}); throw err; }
    // Cópia nossa em userData: a imagem original da pessoa não é tocada.
    if (old) await fs.rm(path.join(this.covers, old), { force: true }).catch(() => {});
  }
  coverFile(id: string) { const g = this.find(id); return g?.cover && path.join(this.covers, g.cover); }
}
