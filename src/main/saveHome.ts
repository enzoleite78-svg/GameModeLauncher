// Pasta única de saves (v1.5). Ordem fixa: revisar → copiar → conferir → só então mudar a opção do emulador.
// Os originais nunca são movidos nem apagados. Arquivo diferente nos dois lados: vale o mais novo e o outro
// vai para "Versões anteriores". Desfazer traz de volta o que mudou desde então.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { noLinks, realEntry } from './realPath';
import { decodeConfig, encodeConfig, findLayout, findLinks, readEntry, sameValue, writeEntries, type Entry, type Layout, type Link, type Machine, type Place } from './saveLayouts';
import type { Emulator, SystemConfig } from '../shared/retro';
import type { SaveHomeItem, SaveHomeProgress, SaveHomeResult, SaveHomeReview, SaveHomeState } from '../shared/saveHome';

const OLD = 'Versões anteriores';
const TTL = 10 * 60_000;
const MAX_FILES = 250_000;
const SAVE_EXT: Record<'saves' | 'states', RegExp> = {
  saves: /\.(?:srm|sav|rtc|eep|fla|sra|mpk|dsv|mcr|mcd|bkr|bcr|bsv|ldci|nvmem\d?|smpc)$/i,
  states: /\.(?:state(?:\d+|\.auto)?(?:\.png)?|ss\d|ml\d)$/i,
};

interface Move { label: string; kind: Place['kind']; /** null = ao lado das ROMs. */ from: string | null; to: string; only?: string }
interface FolderChange { system: string; kind: 'saves' | 'states'; before: string | null; after: string }
/** Atalho criado por nós: pasta (junção do Windows) ou, onde o disco não aceita, um .lnk. */
interface Made { path: string; target: string }
interface Moved {
  links?: Made[];
  config: string; format: Layout['format']; folder: string; created: boolean; at: number;
  before: Entry[]; after: Entry[]; moves: Move[]; folders: FolderChange[]; open?: string;
}
interface Store { version: 1; root: string | null; moved: Record<string, Moved>; linked?: Record<string, { folder: string; links: Made[] }> }
interface Copy { source: string; target: string; size: number; mtime: number; atime: number }
type Task = Copy & { action: 'copy' | 'replace' };
interface Plan { tasks: Task[]; folders: string[]; kept: number; left: number; totals: { files: number; bytes: number }[] }
interface Pending { emu: string; undo: boolean; hash: string; at: number }

const same = (a: string, b: string) => !path.relative(a, b);
const inside = (parent: string, child: string) => { const r = path.relative(parent, child); return !r || !r.startsWith('..') && !path.isAbsolute(r); };
const missing = (err: unknown) => (err as NodeJS.ErrnoException).code === 'ENOENT';
const info = (file: string) => fs.lstat(file).catch(err => { if (missing(err)) return null; throw err; });
const bytesOf = (file: string) => fs.readFile(file).catch(err => { if (missing(err)) return null; throw err; });
const sha = (bytes: Buffer | null) => bytes ? createHash('sha256').update(bytes).digest('hex') : '';

/** Uma mensagem que a pessoa consegue resolver. */
function friendly(err: unknown) {
  const code = (err as NodeJS.ErrnoException).code;
  if (code === 'ENOSPC') return new Error('O disco ficou sem espaço. Nada mudou no emulador.');
  if (code === 'EACCES' || code === 'EPERM' || code === 'EBUSY') return new Error('O Windows não deixou ler ou gravar um arquivo. Feche o emulador e confira a permissão da pasta. Nada mudou no emulador.');
  return err;
}

export interface SaveHomeOptions {
  file: string;
  machine: Machine;
  emulators: () => Emulator[];
  /** Arquivos de todas as ROMs que este emulador abre. */
  roms: (emu: Emulator) => string[];
  running: (emu: Emulator) => boolean | Promise<boolean>;
  systems: () => Record<string, SystemConfig>;
  saveSystem: (id: string, config: SystemConfig) => Promise<void>;
  /** Pastas onde não dá para guardar saves (Windows, programas, o próprio launcher). */
  forbidden: () => string[];
  progress?: (p: SaveHomeProgress) => void;
  /** Atalho comum do Windows (.lnk). */
  shortcut?: (file: string, target: string) => boolean;
  now?: () => number;
}

export class SaveHome {
  private store?: Promise<Store>;
  private pending = new Map<string, Pending>();
  private working = false;
  private stop = false;

  constructor(private readonly options: SaveHomeOptions) {}
  get busy() { return this.working; }
  private now() { return this.options.now?.() ?? Date.now(); }

  private load() {
    return this.store ??= (async () => {
      const bytes = await bytesOf(this.options.file);
      if (!bytes) return { version: 1 as const, root: null, moved: {} };
      const raw = JSON.parse(bytes.toString('utf8')) as Store;
      if (raw?.version !== 1 || raw.root !== null && !(typeof raw.root === 'string' && path.isAbsolute(raw.root)) || !raw.moved || typeof raw.moved !== 'object')
        throw new Error('O registro da pasta de saves está danificado.');
      return raw;
    })().catch(err => { this.store = undefined; throw err; });
  }
  private async persist(next: Store) {
    const temp = this.options.file + '.' + randomUUID() + '.tmp';
    try {
      await fs.writeFile(temp, JSON.stringify(next, null, 1), { flag: 'wx', flush: true });
      await fs.rename(temp, this.options.file);
    } finally { await fs.unlink(temp).catch(() => {}); }
    this.store = Promise.resolve(next);
  }

  private emulator(id: unknown) {
    const emu = this.options.emulators().find(e => e.id === id);
    if (!emu) throw new Error('Emulador inválido.');
    return emu;
  }

  /** O registro só vale enquanto o emulador ainda aponta para a pasta que gravamos. */
  private record(store: Store, layout: Layout) {
    const moved = store.moved[layout.config.toLowerCase()];
    return moved && layout.places.some(p => p.from !== null && moved.moves.some(m => !m.only && same(m.to, p.from!))) ? moved : null;
  }

  async state(): Promise<SaveHomeState> {
    const store = await this.load();
    const items: SaveHomeItem[] = await Promise.all(this.options.emulators().map(async emu => {
      try {
        const linked = store.linked?.[emu.id];
        if (linked) return { id: emu.id, status: 'linked' as const, note: path.join(store.root!, linked.folder) };
        const only = await findLinks(emu, this.options.machine);
        if (only) return { id: emu.id, status: 'linkable' as const, note: only.links.map(l => l.target).join(' · ') };
        const layout = await findLayout(emu, this.options.machine);
        const moved = this.record(store, layout);
        if (moved) return { id: emu.id, status: 'moved' as const, note: path.join(store.root!, moved.folder) };
        const now = [...new Set(layout.places.map(p => p.from ?? 'ao lado dos jogos'))];
        return { id: emu.id, status: 'ready' as const, note: now.length > 2 ? path.dirname(path.dirname(layout.config)) : now.join(' · ') };
      } catch (err) { return { id: emu.id, status: 'unavailable' as const, note: err instanceof Error ? err.message : 'Indisponível.' }; }
    }));
    return { root: store.root, items, busy: this.working };
  }

  async setRoot(dir: string) {
    const store = await this.load();
    const root = path.resolve(dir);
    if (this.working) throw new Error('Aguarde a cópia terminar.');
    if (store.root && same(store.root, root)) return this.state();
    if (Object.keys(store.moved).length) throw new Error('Há emuladores usando a pasta atual. Desfaça cada um antes de trocar.');
    if (root === path.parse(root).root) throw new Error('Escolha uma pasta, não o disco inteiro.');
    // Caracteres que algum dos formatos de configuração entende como comando.
    if (/[;#%=$"'~,&]/.test(root) || root.length > 120) throw new Error('Use um caminho mais simples: sem ; # % = $ ~ , & nem aspas, e com até 120 letras.');
    if (this.options.forbidden().some(f => inside(f, root))) throw new Error('Essa pasta é do sistema ou de um programa. Escolha outra.');
    if (!(await info(root))?.isDirectory() || !await noLinks(root)) throw new Error('Pasta inválida.');
    // Atalhos não guardam nada: saem da pasta antiga e a pessoa os recria na nova.
    for (const { links } of Object.values(store.linked ?? {})) await this.removeLinks(links);
    await this.persist({ version: 1, root, moved: {} });
    return this.state();
  }

  // ---------- Atalhos ----------

  private async makeLinks(base: string, links: Link[], create: boolean): Promise<Made[]> {
    const made: Made[] = [];
    for (const link of links) {
      try {
        // A pasta de save states só nasce no primeiro uso; criá-la vazia não muda nada no emulador.
        if (create) await fs.mkdir(link.target, { recursive: true });
        await fs.mkdir(base, { recursive: true });
        for (let n = 1; n < 20; n++) {
          const file = path.join(base, n === 1 ? link.name : `${link.name} (${n})`), old = await info(file);
          if (old && !(old.isSymbolicLink() && same(await fs.readlink(file), link.target))) continue;
          if (!old) {
            try { await fs.symlink(link.target, file, 'junction'); }
            catch (err) {
              const lnk = file + '.lnk';
              if (await info(lnk) || !this.options.shortcut?.(lnk, link.target)) throw err;
              made.push({ path: lnk, target: link.target });
              break;
            }
          }
          made.push({ path: file, target: link.target });
          break;
        }
      } catch { /* o atalho é um extra: a falta dele aparece no resultado */ }
    }
    return made;
  }
  /** Tira só o atalho. A pasta apontada e tudo dentro dela ficam intactos. */
  private async removeLinks(links: Made[] = []) {
    for (const link of links) {
      const st = await info(link.path).catch(() => null);
      if (st?.isSymbolicLink() ? same(await fs.readlink(link.path), link.target) : st?.isFile() && link.path.endsWith('.lnk'))
        await fs.unlink(link.path).catch(() => {});
    }
  }

  /** Emuladores sem opção de pasta: cria ou tira o atalho. */
  async link(id: unknown, on: unknown): Promise<SaveHomeState> {
    await this.exclusive(async () => {
      const emu = this.emulator(id), store = await this.load();
      if (!store.root) throw new Error('Escolha a pasta dos saves primeiro.');
      const linked = { ...store.linked }, current = linked[emu.id];
      if (on !== true) {
        if (current) await this.removeLinks(current.links);
        delete linked[emu.id];
        await this.persist({ ...store, linked });
        return;
      }
      if (current) return;
      if (!(await info(store.root))?.isDirectory() || !await noLinks(store.root)) throw new Error('A pasta única de saves não está disponível: ' + store.root);
      const only = await findLinks(emu, this.options.machine);
      if (!only) throw new Error('Este emulador não usa atalho.');
      const used = new Set(Object.values(linked).map(l => l.folder.toLowerCase()));
      let folder = only.folder;
      for (let n = 2; used.has(folder.toLowerCase()); n++) folder = `${only.folder} (${n})`;
      const links = await this.makeLinks(path.join(store.root, folder), only.links, false);
      if (links.length < only.links.length) { await this.removeLinks(links); throw new Error('O Windows não deixou criar o atalho nessa pasta.'); }
      linked[emu.id] = { folder, links };
      try { await this.persist({ ...store, linked }); } catch (err) { await this.removeLinks(links); throw err; }
    });
    return this.state();
  }

  // ---------- Lista de arquivos ----------

  private async walk(dir: string, visit: (file: string, relative: string) => void, folder: (relative: string) => void) {
    let count = 0;
    const step = async (relative: string): Promise<void> => {
      for (const entry of await fs.readdir(path.join(dir, relative), { withFileTypes: true })) {
        const name = path.join(relative, entry.name), type = await realEntry(path.join(dir, relative), entry);
        if (++count > MAX_FILES) throw new Error('A pasta de saves tem arquivos demais.');
        // Pular um atalho deixaria saves para trás sem ninguém notar.
        if (type.isSymbolicLink()) throw new Error(`Há um atalho dentro da pasta de saves (${name}). Resolva isso antes.`);
        if (type.isDirectory()) { folder(name); await step(name); }
        else if (type.isFile() && !/^\.launcher-.*\.tmp$/.test(entry.name)) visit(path.join(dir, name), name);
      }
    };
    await step('');
  }

  /** Pares origem → destino de uma mudança, na ida ou na volta. */
  private async pairs(move: Move, undo: boolean, roms: string[], store: Store) {
    const files: [string, string][] = [], folders: string[] = [];
    let left = 0;
    if (move.from !== null) {
      const [a, b] = undo ? [move.to, move.from] : [move.from, move.to];
      const st = await info(a);
      if (st && (!st.isDirectory() || !await noLinks(a))) throw new Error('A pasta de saves é um atalho: ' + a);
      if (!st) return { files, folders, left };
      if (move.only) {
        const only = new RegExp(move.only, 'i');
        for (const entry of await fs.readdir(a, { withFileTypes: true }))
          if (only.test(entry.name) && (await realEntry(a, entry)).isFile()) files.push([path.join(a, entry.name), path.join(b, entry.name)]);
      } else {
        folders.push(b);
        await this.walk(a, (file, name) => files.push([file, path.join(b, name)]), name => folders.push(path.join(b, name)));
      }
      return { files, folders, left };
    }
    // Saves ao lado das ROMs: só entram os que têm o nome de um jogo da estante.
    const ext = SAVE_EXT[move.kind as 'saves' | 'states'];
    const stems = new Map<string, string>(), dirs = new Set<string>();
    for (const rom of roms) { stems.set(path.parse(rom).name.toLowerCase(), path.dirname(rom)); dirs.add(path.dirname(rom)); }
    const owner = (name: string) => ext.test(name) ? stems.get(path.basename(name).replace(ext, '').toLowerCase()) : undefined;
    if (undo) {
      if (!await info(move.to)) return { files, folders, left };
      await this.walk(move.to, (file, name) => {
        const dir = owner(name);
        if (dir) files.push([file, path.join(dir, name)]); else left++;
      }, () => {});
      return { files, folders, left };
    }
    for (const dir of dirs) {
      if (inside(store.root!, dir)) throw new Error('Há jogos dentro da pasta única de saves.');
      for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const type = await realEntry(dir, entry);
        if (type.isFile() && owner(entry.name) === dir) files.push([path.join(dir, entry.name), path.join(move.to, entry.name)]);
        // Subpasta por núcleo (RetroArch).
        if (!type.isDirectory()) continue;
        for (const child of await fs.readdir(path.join(dir, entry.name), { withFileTypes: true }).catch(() => []))
          if (owner(child.name) === dir && (await realEntry(path.join(dir, entry.name), child)).isFile()) files.push([path.join(dir, entry.name, child.name), path.join(move.to, entry.name, child.name)]);
      }
    }
    return { files, folders, left };
  }

  private async plan(moves: Move[], undo: boolean, roms: string[], store: Store): Promise<Plan> {
    const plan: Plan = { tasks: [], folders: [], kept: 0, left: 0, totals: [] };
    const targets = new Map<string, Task>();
    for (const move of moves) {
      const { files, folders, left } = await this.pairs(move, undo, roms, store);
      const total = { files: files.length, bytes: 0 };
      plan.folders.push(...folders);
      plan.left += left;
      for (const [source, target] of files) {
        const st = await fs.stat(source);
        total.bytes += st.size;
        const task: Task = { source, target, size: st.size, mtime: st.mtimeMs, atime: st.atimeMs, action: 'copy' };
        const key = target.toLowerCase(), twin = targets.get(key);
        if (twin) {
          // Dois jogos de pastas diferentes com o mesmo nome: vale o mais novo; o outro fica na origem.
          plan.kept++;
          if (twin.mtime >= task.mtime) continue;
          plan.tasks = plan.tasks.filter(t => t !== twin);
        }
        targets.set(key, task);
        const old = await info(target);
        if (old) {
          if (!old.isFile()) throw new Error('Há uma pasta no lugar de um save: ' + target);
          const gap = Math.abs(old.mtimeMs - st.mtimeMs);
          if (old.size === st.size && (gap < 10 || await this.digest(source) === await this.digest(target))) continue;
          if (old.mtimeMs > st.mtimeMs) { plan.kept++; continue; }
          task.action = 'replace';
        }
        plan.tasks.push(task);
      }
      plan.totals.push(total);
    }
    return plan;
  }

  // ---------- Cópia conferida ----------

  private async digest(file: string, onBytes?: (n: number) => void) {
    const hash = createHash('sha1'), handle = await fs.open(file, 'r');
    try {
      const block = Buffer.alloc(1024 * 1024);
      for (;;) {
        if (this.stop) throw new Error('Cancelado. Nada mudou no emulador.');
        const { bytesRead } = await handle.read(block, 0, block.length, null);
        if (!bytesRead) return hash.digest('hex');
        hash.update(block.subarray(0, bytesRead));
        onBytes?.(bytesRead);
      }
    } finally { await handle.close(); }
  }

  private async copy(file: Copy, target: string, onBytes: (n: number) => void) {
    await fs.mkdir(path.dirname(target), { recursive: true });
    const temp = path.join(path.dirname(target), `.launcher-${randomUUID()}.tmp`);
    try {
      await fs.copyFile(file.source, temp, fs.constants.COPYFILE_EXCL);
      const sum = await this.digest(file.source, onBytes);
      if (await this.digest(temp) !== sum) throw new Error('A cópia de um save não conferiu. Nada mudou no emulador.');
      const st = await fs.stat(file.source);
      if (st.size !== file.size || st.mtimeMs !== file.mtime) throw new Error('Um save mudou durante a cópia. Tente de novo com o emulador fechado.');
      await fs.utimes(temp, new Date(file.atime), file.mtime / 1000);
      await fs.rename(temp, target);
    } finally { await fs.unlink(temp).catch(() => {}); }
  }

  private async run(plan: Plan, store: Store, folder: string) {
    const total = plan.tasks.reduce((sum, t) => sum + t.size, 0);
    let done = 0, shown = 0;
    const tick = (n: number) => {
      done += n;
      if (Date.now() - shown > 200 || done >= total) { shown = Date.now(); this.options.progress?.({ done, total }); }
    };
    for (const dir of plan.folders) await fs.mkdir(dir, { recursive: true });
    const stamp = new Date(this.now()).toISOString().slice(0, 19).replace(/[:T]/g, '-');
    for (const task of plan.tasks) {
      if (this.stop) throw new Error('Cancelado. Nada mudou no emulador.');
      const old = await info(task.target);
      if (old) {
        const relative = inside(store.root!, task.target) ? path.relative(store.root!, task.target) : path.join(folder, path.relative(path.parse(task.target).root, task.target));
        await this.copy({ source: task.target, target: '', size: old.size, mtime: old.mtimeMs, atime: old.atimeMs }, path.join(store.root!, OLD, stamp, relative), () => {});
      }
      await this.copy(task, task.target, tick);
    }
  }

  // ---------- Revisar e aplicar ----------

  private async prepare(emu: Emulator, undo: boolean) {
    const store = await this.load();
    if (!store.root) throw new Error('Escolha a pasta dos saves primeiro.');
    if (!(await info(store.root))?.isDirectory() || !await noLinks(store.root)) throw new Error('A pasta única de saves não está disponível: ' + store.root);
    const layout = await findLayout(emu, this.options.machine);
    const bytes = await bytesOf(layout.config);
    if (bytes && !await noLinks(layout.config)) throw new Error('A configuração do emulador é um atalho.');
    if (!bytes && !layout.create) throw new Error('Abra o emulador uma vez e feche, para ele criar a configuração.');
    const file = bytes ? decodeConfig(bytes) : { text: '', encoding: 'utf8' as const, bom: false };
    const current = this.record(store, layout);
    let next: Moved, entries: Entry[];
    if (undo) {
      if (!current) throw new Error('Este emulador não está usando a pasta única.');
      next = current;
      // Uma opção que a pessoa mudou depois continua como ela deixou.
      entries = current.before.filter((e, i) => sameValue(current.config, readEntry(file.text, current.format, e.section, e.key), current.after[i].raw));
    } else {
      if (current) throw new Error('Os saves deste emulador já estão na pasta única.');
      // Duas instalações do mesmo emulador não podem dividir os mesmos memory cards.
      const used = new Set(Object.entries(store.moved).filter(([key]) => key !== layout.config.toLowerCase()).map(([, m]) => m.folder.toLowerCase()));
      let folder = layout.folder;
      for (let n = 2; used.has(folder.toLowerCase()); n++) folder = `${layout.folder} (${n})`;
      const base = path.join(store.root, folder);
      for (const p of layout.places) if (p.from !== null) {
        const to = path.join(base, p.sub);
        if (!same(p.from, to) && (inside(p.from, to) || inside(to, p.from))) throw new Error('A pasta única fica dentro da pasta atual do emulador (ou o contrário). Escolha outra.');
      }
      entries = layout.entries(base);
      next = { config: layout.config, format: layout.format, folder, created: !bytes, at: this.now(), after: entries,
        before: entries.map(e => ({ ...e, raw: bytes ? readEntry(file.text, layout.format, e.section, e.key) : null })),
        moves: layout.places.map(p => ({ label: p.label, kind: p.kind, from: p.from, to: path.join(base, p.sub), only: p.only })), folders: [], open: layout.open };
    }
    const moves = next.moves.filter(m => m.from === null || !same(m.from, m.to));
    const plan = await this.plan(moves, undo, this.options.roms(emu), store);
    return { store, layout, bytes, file, next, entries, moves, plan };
  }

  private async exclusive<T>(run: () => Promise<T>) {
    if (this.working) throw new Error('Aguarde a cópia terminar.');
    this.working = true;
    this.stop = false;
    try { return await run(); } catch (err) { throw friendly(err); } finally { this.working = false; }
  }

  /** Mostra tudo o que vai acontecer. Nada é gravado aqui. */
  review(id: unknown, undo: unknown): Promise<SaveHomeReview> {
    return this.exclusive(async () => {
      const emu = this.emulator(id), back = undo === true;
      const { store, layout, bytes, file, next, entries, moves, plan } = await this.prepare(emu, back);
      for (const [token, p] of this.pending) if (this.now() - p.at > TTL) this.pending.delete(token);
      const token = randomUUID();
      this.pending.set(token, { emu: emu.id, undo: back, hash: sha(bytes), at: this.now() });
      const place = back ? moves.find(m => m.from !== null)?.from ?? store.root! : store.root!;
      const disk = await fs.statfs(path.parse(place).root).catch(() => null);
      const shown = moves.map((m, i) => ({ label: m.label, from: (back ? m.to : m.from) ?? 'Ao lado dos jogos', to: (back ? m.from : m.to) ?? 'Ao lado dos jogos', ...plan.totals[i] }));
      return {
        token, name: emu.name, undo: back, config: layout.config,
        moves: shown.some(m => m.files) ? shown.filter(m => m.files) : shown.slice(-1),
        copyFiles: plan.tasks.length, copyBytes: plan.tasks.reduce((sum, t) => sum + t.size, 0),
        free: disk ? disk.bavail * disk.bsize : 0,
        replaced: plan.tasks.filter(t => t.action === 'replace').length, kept: plan.kept,
        changes: entries.map(e => ({ key: e.key, before: bytes ? readEntry(file.text, next.format, e.section, e.key) : null, after: e.raw })).filter(c => c.before !== c.after),
        links: back ? (next.links ?? []).map(l => ({ name: path.basename(l.path), target: l.target })) : layout.links ?? [],
        notes: [...(back ? [] : layout.notes), ...(plan.left ? [`${plan.left} arquivo(s) sem um jogo correspondente na estante continuam na pasta única.`] : [])],
        running: await this.options.running(emu),
      };
    });
  }

  apply(token: unknown): Promise<SaveHomeResult> {
    return this.exclusive(async () => {
      const p = typeof token === 'string' ? this.pending.get(token) : undefined;
      if (!p || this.now() - p.at > TTL) throw new Error('A revisão expirou. Revise de novo.');
      this.pending.delete(token as string);
      const emu = this.emulator(p.emu);
      const closed = async () => { if (await this.options.running(emu)) throw new Error(`Feche o ${emu.name} antes de continuar.`); };
      await closed();
      const { store, layout, bytes, file, next, entries, plan } = await this.prepare(emu, p.undo);
      if (sha(bytes) !== p.hash) throw new Error('A configuração do emulador mudou desde a revisão. Revise de novo.');
      const need = plan.tasks.reduce((sum, t) => sum + t.size, 0);
      if (plan.tasks.length) {
        const disk = await fs.statfs(path.parse(plan.tasks[0].target).root).catch(() => null);
        if (disk && disk.bavail * disk.bsize < need * 1.02 + 64 * 1024 ** 2) throw new Error('Não há espaço livre suficiente no disco de destino.');
      }
      await this.run(plan, store, next.folder);
      // As opções só valem se as pastas existirem, mesmo sem nenhum save ainda.
      if (!p.undo) for (const m of next.moves) await fs.mkdir(m.to, { recursive: true });
      // O emulador pode ter sido aberto durante a cópia.
      await closed();
      if (sha(await bytesOf(next.config)) !== p.hash) throw new Error('A configuração do emulador mudou durante a cópia. Revise de novo.');
      const key = next.config.toLowerCase();
      if (!p.undo) {
        next.folders = this.folderChanges(emu, next);
        next.links = await this.makeLinks(path.join(store.root!, next.folder), layout.links ?? [], true);
        await this.persist({ ...store, moved: { ...store.moved, [key]: next } });
      }
      try { await this.writeConfig(next, bytes, writeEntries(file.text, next.format, entries), file, p.undo, entries.length); }
      catch (err) { if (!p.undo) { await this.removeLinks(next.links); await this.persist(store); } throw err; }
      if (p.undo) {
        await this.removeLinks(next.links);
        const moved = { ...store.moved };
        delete moved[key];
        await this.persist({ ...store, moved });
      }
      await this.updateFolders(next, p.undo);
      return { copied: plan.tasks.length, replaced: plan.tasks.filter(t => t.action === 'replace').length, kept: plan.kept, left: plan.left,
        unlinked: p.undo ? 0 : (layout.links?.length ?? 0) - (next.links?.length ?? 0) };
    });
  }

  private async writeConfig(moved: Moved, bytes: Buffer | null, text: string, file: ReturnType<typeof decodeConfig>, undo: boolean, changes: number) {
    if (undo && !changes) return;
    // Só sai um arquivo que o próprio launcher criou e que ficou sem nada.
    if (undo && moved.created && !text.trim()) { await fs.unlink(moved.config); return; }
    const temp = path.join(path.dirname(moved.config), `.launcher-${randomUUID()}.tmp`);
    const next = encodeConfig({ ...file, text });
    try {
      if (bytes) {
        const backup = moved.config + '.launcher-saves-bak';
        if (!await noLinks(backup).catch(() => true)) throw new Error('A cópia de segurança é um atalho.');
        await fs.writeFile(temp, bytes, { flag: 'wx' });
        await fs.rename(temp, backup);
      }
      await fs.writeFile(temp, next, { flag: 'wx', flush: true });
      await fs.rename(temp, moved.config);
    } finally { await fs.unlink(temp).catch(() => {}); }
  }

  // ---------- Pastas de backup do launcher, "Continuar" e aviso ao jogar ----------

  private folderChanges(emu: Emulator, moved: Moved): FolderChange[] {
    const changes: FolderChange[] = [];
    for (const [system, config] of Object.entries(this.options.systems())) {
      if (config.emulator !== emu.id) continue;
      for (const move of moved.moves) {
        if (move.kind === 'all' || move.only) continue;
        const before = config[move.kind] ?? null;
        // Sem pasta escolhida, só vale a pena onde o save leva o nome da ROM.
        if (before === null ? emu.preset === 'retroarch' || emu.preset === 'mgba' : move.from !== null && same(before, move.from))
          changes.push({ system, kind: move.kind, before, after: move.to });
      }
    }
    return changes;
  }
  private async updateFolders(moved: Moved, undo: boolean) {
    for (const c of moved.folders) {
      const config = this.options.systems()[c.system];
      if (!config || undo && !(config[c.kind] && same(config[c.kind]!, c.after))) continue;
      await this.options.saveSystem(c.system, { ...config, [c.kind]: undo ? c.before : c.after });
    }
  }

  /** Onde o emulador grava os save states hoje, para o "Continuar". */
  async statesDir(emu: Emulator): Promise<string | null> {
    try {
      const layout = await findLayout(emu, this.options.machine);
      const states = layout.places.find(p => p.kind === 'states');
      if (states) return states.from;
      return emu.preset === 'ppsspp' ? path.join(layout.places[0].from!, 'PSP', 'PPSSPP_STATE') : null;
    } catch { return null; }
  }

  /** Com o disco da pasta única desconectado, o emulador criaria saves vazios. Melhor não abrir. */
  async ensureAvailable(emu: Emulator) {
    if (this.working) throw new Error('Aguarde a cópia dos saves terminar.');
    const store = await this.load().catch(() => null);
    if (!store?.root || !Object.keys(store.moved).length) return;
    const layout = await findLayout(emu, this.options.machine).catch(() => null);
    const moved = layout && this.record(store, layout);
    if (!moved) return;
    for (const m of moved.moves) if (!m.only && !(await info(m.to).catch(() => null))?.isDirectory())
      throw new Error(`A pasta de saves não está disponível: ${m.to}. Conecte o disco antes de jogar.`);
  }

  cancel() { if (this.working) this.stop = true; }

  /** Pasta para abrir no Explorador: a dos saves do emulador, ou a única. */
  async folder(id: unknown): Promise<string> {
    const store = await this.load();
    if (!store.root) throw new Error('Escolha a pasta dos saves primeiro.');
    if (id === null) return store.root;
    const emu = this.emulator(id), linked = store.linked?.[emu.id];
    if (linked) return path.join(store.root, linked.folder);
    const moved = this.record(store, await findLayout(emu, this.options.machine));
    if (!moved) throw new Error('Este emulador não está usando a pasta única.');
    const base = path.join(store.root, moved.folder), deep = moved.open ? path.join(base, moved.open) : base;
    return (await info(deep))?.isDirectory() ? deep : base;
  }
}
