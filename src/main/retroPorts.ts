// Ports e Recomps (v0.5 etapa 7): jogos nativos de PC feitos a partir de jogos de console
// (ex.: um recomp de N64). Ficam SÓ no modo Retrô, na prateleira "Ports e Recomps" (system 'ports').
//
// Fluxo:
//  1. As pastas de `systems.ports.dirs` são varridas atrás de .exe até 2 níveis abaixo (findExes).
//     NADA é executado: só readdir/stat. Desinstaladores, instaladores, redistribuíveis etc. ficam de fora (PORT_IGNORE).
//  2. Os .exe viram candidatos "a revisar", um por pasta de jogo (candidates). Nada entra na estante sozinho.
//  3. O usuário revisa (título, exe principal, argumentos, console de origem, tipo) e confirma → vira RetroGame
//     kind 'port'|'recomp'. Ou ignora → o(s) exe vão para `retro.ignored` e não voltam a aparecer.
//  4. Cadastro manual: diálogo nativo escolhe um .exe → mesmo formulário de revisão.
// A interface escolhe candidatos por token (como "Detectar" emuladores): nunca manda um caminho.
// Lançamento: retroLaunch.ts roda o exe com os argumentos, cwd = pasta do exe, spawn sem shell.
import { dialog, type BrowserWindow } from 'electron';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { realEntry } from './realPath';
import type { CatalogStore } from './catalog';
import { gameIdFor } from './retroScan';
import { PORT_IGNORE, PORT_IGNORE_DIR, LIMITS, absPath, parseTitle, splitArgs, validArgs, validSystem, type RetroGame } from '../shared/retro';
import type { PortCandidate, PortReview } from '../shared/types';

/** Até 2 níveis abaixo da pasta (pasta/x.exe, pasta/a/x.exe, pasta/a/b/x.exe). No máximo `max` exes. */
export async function findExes(root: string, max = 2000) {
  const out: string[] = [];
  const walk = async (dir: string, depth: number) => {
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => null);
    if (!entries) return;
    for (const e of entries) {
      if (out.length >= max) return;
      const full = path.join(dir, e.name), type = await realEntry(dir, e);
      if (type.isFile() && /\.exe$/i.test(e.name) && !PORT_IGNORE.test(e.name)) out.push(full);
      else if (type.isDirectory() && depth < 2 && !PORT_IGNORE_DIR.test(e.name)) await walk(full, depth + 1);
    }
  };
  await walk(root, 0);
  return out;
}

/** Normaliza para comparar nomes ("Ship of Harkinian" ~ "soh"? não; mas "Zelda64Recomp" ~ "zelda64recompiled.exe" sim). */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Agrupa os exes por pasta de jogo (o primeiro nível abaixo da pasta monitorada; exe solto na raiz = grupo próprio)
 * e chuta o exe principal: o que tem nome parecido com a pasta; senão, o mais raso; empate → o maior arquivo.
 */
export async function groupPorts(root: string, exes: string[]) {
  const groups = new Map<string, string[]>();
  for (const exe of exes) {
    const rel = path.relative(root, exe).split(path.sep);
    const key = rel.length === 1 ? exe : path.join(root, rel[0]);
    groups.set(key, [...(groups.get(key) ?? []), exe]);
  }
  const out: { folder: string; exes: string[]; main: string; title: string }[] = [];
  for (const [key, list] of groups) {
    const folder = list.length === 1 && key === list[0] ? root : key;
    const name = key === list[0] ? path.basename(key, path.extname(key)) : path.basename(key);
    const sizes = new Map(await Promise.all(list.map(async f => [f, (await fs.stat(f).catch(() => null))?.size ?? 0] as const)));
    const depth = (f: string) => path.relative(folder, f).split(path.sep).length;
    const n = norm(name);
    const sorted = [...list].sort((a, b) => {
      const la = norm(path.basename(a, '.exe')), lb = norm(path.basename(b, '.exe'));
      const ma = n && (la.includes(n) || n.includes(la)) ? 0 : 1, mb = n && (lb.includes(n) || n.includes(lb)) ? 0 : 1;
      return ma - mb || depth(a) - depth(b) || (sizes.get(b)! - sizes.get(a)!) || a.localeCompare(b);
    });
    out.push({ folder, exes: sorted, main: sorted[0], title: parseTitle(name).title });
  }
  return out.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
}

export class RetroPorts {
  /** Candidatos da última busca e do cadastro manual, por token (válidos até a próxima busca). */
  private tokens = new Map<string, { folder: string; exes: string[]; title: string; manual: boolean; origin?: string }>();

  constructor(private catalog: CatalogStore, private changed: () => void) {}

  /** Console pedido pela interface. Ausente = a prateleira Ports e Recomps. */
  private origin(system: unknown) {
    if (system === undefined || system === 'ports') return undefined;
    if (!validSystem(system)) throw new Error('Console inválido.');
    return system;
  }

  /** Varre as pastas de Ports, ou as de um console, e devolve o que falta revisar (nem cadastrado nem ignorado). */
  async candidates(system?: unknown): Promise<PortCandidate[]> {
    const r = this.catalog.retro, origin = this.origin(system);
    const known = new Set([...r.games.filter(g => g.system === 'ports').map(g => g.path.toLowerCase()), ...(r.ignored ?? []).map(p => p.toLowerCase()),
      // Um emulador guardado junto das ROMs não é um port.
      ...r.emulators.map(e => e.exe.toLowerCase())]);
    const manual = [...this.tokens].filter(([, c]) => c.manual && !c.exes.some(e => known.has(e.toLowerCase())));
    this.tokens = new Map(manual);
    for (const dir of r.systems[origin ?? 'ports']?.dirs ?? []) {
      for (const g of await groupPorts(dir, await findExes(dir))) {
        const exes = g.exes.filter(e => !known.has(e.toLowerCase()));
        // Grupo onde algum exe já virou jogo: a pasta já foi revisada (os outros exes são auxiliares)
        if (!exes.length || exes.length < g.exes.length && g.exes.some(e => r.games.some(x => x.path.toLowerCase() === e.toLowerCase()))) continue;
        this.tokens.set(randomBytes(8).toString('hex'), { folder: g.folder, exes, title: g.title, manual: false, origin });
      }
    }
    return [...this.tokens].map(([token, c]) => ({ token, title: c.title, folder: c.folder, exes: c.exes, origin: c.origin }));
  }

  /** Cadastro manual: diálogo nativo → candidato com um exe só. null = cancelou. */
  async manual(win: BrowserWindow, system?: unknown): Promise<PortCandidate | null> {
    const origin = this.origin(system);
    const r = await dialog.showOpenDialog(win, { title: 'Executável do port ou recomp', properties: ['openFile'],
      filters: [{ name: 'Programa', extensions: ['exe'] }] });
    const exe = r.filePaths[0];
    if (r.canceled || !exe) return null;
    if (!absPath(exe) || !/\.exe$/i.test(exe)) throw new Error('Escolha um arquivo .exe.');
    if (this.catalog.retro.games.some(g => g.path.toLowerCase() === exe.toLowerCase())) throw new Error('Esse executável já está na estante.');
    const token = randomBytes(8).toString('hex'), title = parseTitle(path.basename(exe)).title;
    this.tokens.set(token, { folder: path.dirname(exe), exes: [exe], title, manual: true, origin });
    return { token, title, folder: path.dirname(exe), exes: [exe], origin };
  }

  /** Confirma a revisão: vira jogo na prateleira Ports e Recomps. */
  async confirm(token: unknown, review: unknown) {
    const c = typeof token === 'string' ? this.tokens.get(token) : undefined;
    if (!c) throw new Error('Esse item mudou; procure de novo.');
    const v = review as PortReview;
    if (!v || typeof v !== 'object') throw new Error('Revisão inválida.');
    const title = typeof v.title === 'string' ? v.title.trim() : '';
    if (!title || title.length > 200 || /[\x00-\x1f]/.test(title)) throw new Error('Dê um título (até 200 letras).');
    const exe = Number.isInteger(v.exe) ? c.exes[v.exe] : undefined;
    if (!exe) throw new Error('Escolha o executável principal.');
    if (!validSystem(v.origin) || v.origin === 'ports') throw new Error('Escolha o console de origem.');
    if (v.kind !== 'port' && v.kind !== 'recomp') throw new Error('Escolha se é port ou recomp.');
    if (v.atOrigin !== undefined && typeof v.atOrigin !== 'boolean') throw new Error('Escolha onde o jogo aparece.');
    const args = typeof v.args === 'string' ? splitArgs(v.args) : null;
    if (!args || !validArgs(args, null, false)) throw new Error(`Argumentos inválidos (até ${LIMITS.args}, sem {rom}).`);
    const st = await fs.stat(exe).catch(() => null);
    if (!st?.isFile()) throw new Error('O executável não foi encontrado agora.');
    // O id vem do caminho dentro da pasta: o console separa pastas com arquivos de mesmo nome.
    const id = gameIdFor(c.origin ? 'ports-' + c.origin : 'ports', c.folder, exe);
    const games = this.catalog.retro.games;
    if (games.some(g => g.id === id || g.path.toLowerCase() === exe.toLowerCase())) throw new Error('Esse executável já está na estante.');
    const now = Date.now();
    const game: RetroGame = { id, system: 'ports', origin: v.origin, title, tags: [], path: exe, files: [exe],
      size: st.size, mtime: Math.round(st.mtimeMs), added: now, missing: false, kind: v.kind, emulator: null, hidden: false, cover: null, args, ...(v.atOrigin ? { atOrigin: true } : {}) };
    await this.catalog.saveRetroGames([...games, game]);
    this.tokens.delete(token as string);
    this.changed();
    return id;
  }

  /** Ignorar: os exes do candidato não voltam a aparecer (a lista fica em retro.ignored). */
  async ignore(token: unknown) {
    const c = typeof token === 'string' ? this.tokens.get(token) : undefined;
    if (!c) throw new Error('Esse item mudou; procure de novo.');
    const ignored = [...new Set([...(this.catalog.retro.ignored ?? []), ...c.exes])].slice(-LIMITS.ignored);
    await this.catalog.saveRetroIgnored(ignored);
    this.tokens.delete(token as string);
    this.changed();
  }

  /** Move o port entre a prateleira do console de origem e a de Ports e Recomps. Nada muda no disco. */
  async place(id: unknown, atOrigin: unknown) {
    const games = this.catalog.retro.games;
    if (typeof atOrigin !== 'boolean' || !games.some(g => g.id === id && g.system === 'ports')) throw new Error('Jogo não encontrado.');
    await this.catalog.saveRetroGames(games.map(g => g.id === id ? { ...g, atOrigin } : g));
    this.changed();
  }

  /** Tira um port da estante (só o registro; o jogo no disco fica). Volta a aparecer como "a revisar". */
  async remove(id: unknown) {
    const games = this.catalog.retro.games;
    if (!games.some(g => g.id === id && g.system === 'ports')) throw new Error('Jogo não encontrado.');
    await this.catalog.saveRetroGames(games.filter(g => g.id !== id));
    this.changed();
  }

  /** "Mostrar ignorados": esvazia a lista (eles voltam como "a revisar"). */
  async clearIgnored() {
    await this.catalog.saveRetroIgnored([]);
    this.changed();
  }
}
