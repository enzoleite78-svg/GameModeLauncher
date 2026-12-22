import fs from 'node:fs/promises';
import path from 'node:path';
import { noLinks, realEntry } from './realPath';
import { createHash, randomUUID } from 'node:crypto';
import type { Stats } from 'node:fs';
import type { CatalogStore } from './catalog';
import { gameKey, type RetroGame } from '../shared/retro';
import { SAVE_KINDS, type SaveBackup, type SaveFile, type SaveKind, type SaveReview, type SaveView } from '../shared/retroSaves';
import { contained } from './retroRuntime';
import { readLimited } from './retroArt';

const LIMIT = 200 * 1024 ** 2;
const MAX_FILES = 1024;
const BACKUP_ID = /^\d{13}-[a-f0-9]{8}$/;
const EXT = /\.(srm|sav|srm[0-9]|mcr|mcd|mc[12]|ps2|gci|eep|fla|sra|dsv|sgm|savestate|state(?:[0-9]+|\.auto)?|ss[0-9]+|st[0-9]+|ml[0-9]+|dst|p2s)$/i;
interface LiveFile extends SaveFile { file: string; stamp: string }
interface SavedFile extends SaveFile { sha1: string }
interface Manifest { version: 1; game: string; at: number; reason: SaveBackup['reason']; files: SavedFile[] }
type Roots = Partial<Record<SaveKind, string>>;
interface Review { game: string; backup: string; expires: number; signature: string }

function relativeName(name: unknown): name is string {
  return typeof name === 'string' && name.length <= 720 && name.split('/').every(piece =>
    !!piece && !/[\\:*?"<>|\x00-\x1f]/.test(piece) && !/[ .]$/.test(piece) &&
    !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(piece));
}
const stamp = (st: Stats) => [st.dev, st.ino, st.size, st.mtimeMs, st.ctimeMs].join(':');
const signature = (files: LiveFile[]) => JSON.stringify(files.map(f => [f.kind, f.name, f.file, f.stamp]));
const missing = (err: unknown) => (err as NodeJS.ErrnoException).code === 'ENOENT';
const slot = (file: Pick<SaveFile, 'kind' | 'name'>) => file.kind + '/' + file.name.toLowerCase();

async function info(file: string) {
  return fs.lstat(file).catch(err => { if (missing(err)) return null; throw err; });
}

function validFile(raw: unknown): raw is SavedFile {
  if (!raw || typeof raw !== 'object') return false;
  const f = raw as SavedFile;
  return SAVE_KINDS.includes(f.kind) && relativeName(f.name) && EXT.test(f.name) &&
    Number.isSafeInteger(f.size) && f.size >= 0 && f.size <= LIMIT && Number.isFinite(f.mtime) &&
    typeof f.sha1 === 'string' && /^[a-f0-9]{40}$/.test(f.sha1);
}

// Nomes da ROM ou discos catalogados. O nome editado da página jamais muda o vínculo do save.
function matcher(game: RetroGame) {
  const stems = [...new Set([game.path, ...game.files.filter(f => /\.(cue|chd|iso|gdi|cso|pbp)$/i.test(f))]
    .map(file => path.parse(file).name.toLowerCase()))];
  return {
    folder: (name: string) => stems.includes(name.toLowerCase()),
    file: (name: string, inGameFolder: boolean) => {
      if (!EXT.test(name)) return false;
      const stem = name.toLowerCase().replace(EXT, '');
      return inGameFolder || stems.some(prefix => stem === prefix ||
        stem.startsWith(prefix) && /^(?:[ ._-](?:card)?[12]|\.[0-9]{8}-[a-f0-9]{8})$/i.test(stem.slice(prefix.length)));
    },
  };
}

/** Descobre arquivos regulares e subpastas por conteúdo. RetroArch também pode organizar por nome do núcleo. */
export async function findSaves(game: RetroGame, roots: Roots): Promise<LiveFile[]> {
  const match = matcher(game);
  const unique = new Set<string>();
  const files: LiveFile[] = [];
  let scanned = 0, examinedDirs = 0;
  async function walk(kind: SaveKind, root: string, relative: string, depth: number, inGameFolder: boolean): Promise<void> {
    if (++examinedDirs > 300) throw new Error('A pasta de saves tem subpastas demais. Selecione uma pasta mais específica.');
    const dir = relative ? path.join(root, relative) : root;
    if (!await noLinks(dir)) throw new Error('A pasta de saves mudou durante a leitura.');
    const handle = await fs.opendir(dir);
    for await (const entry of handle) {
      if (++scanned > 18000) throw new Error('A pasta de saves tem arquivos demais. Selecione uma pasta mais específica.');
      const type = await realEntry(dir, entry);
      if (type.isSymbolicLink() || !relativeName(entry.name)) continue;
      const name = relative ? relative + '/' + entry.name : entry.name;
      const gameFolder = match.folder(entry.name);
      if (type.isDirectory() && (depth === 0 || depth === 1 && (gameFolder || inGameFolder)))
        await walk(kind, root, name, depth + 1, inGameFolder || gameFolder);
      if (!type.isFile() || !match.file(entry.name, inGameFolder)) continue;
      const file = path.join(root, name);
      const key = file.toLowerCase();
      if (unique.has(key)) continue;
      const st = await info(file);
      if (!st?.isFile() || !await noLinks(file)) continue;
      unique.add(key);
      files.push({ file, kind, name, size: st.size, mtime: st.mtimeMs, stamp: stamp(st) });
      if (files.length > MAX_FILES) throw new Error('Há saves demais para um único backup.');
    }
  }
  for (const kind of SAVE_KINDS) if (roots[kind]) await walk(kind, roots[kind]!, '', 0, false);
  return files.sort((a, b) => slot(a).localeCompare(slot(b)));
}

// Copia e calcula SHA1 em blocos. O destino temporário fica exclusivo ao launcher até a verificação.
async function transfer(file: string, expected: number, destination?: string, before?: string) {
  const input = await fs.open(file, 'r');
  let output: Awaited<ReturnType<typeof fs.open>> | undefined;
  try {
    const initial = await input.stat();
    if (!initial.isFile() || initial.size !== expected || before && before !== stamp(initial))
      throw new Error('Um save mudou durante a leitura. Tente novamente.');
    if (destination) output = await fs.open(destination, 'wx');
    const digest = createHash('sha1'), bytes = Buffer.alloc(256 * 1024);
    let done = 0;
    while (done < expected) {
      const { bytesRead } = await input.read(bytes, 0, Math.min(bytes.length, expected - done), done);
      if (!bytesRead) throw new Error('Arquivo incompleto.');
      const chunk = bytes.subarray(0, bytesRead);
      digest.update(chunk);
      if (output) {
        let offset = 0;
        while (offset < chunk.length) {
          const { bytesWritten } = await output.write(chunk, offset, chunk.length - offset);
          if (!bytesWritten) throw new Error('Não foi possível concluir a cópia.');
          offset += bytesWritten;
        }
      }
      done += bytesRead;
    }
    if (stamp(await input.stat()) !== stamp(initial)) throw new Error('Um save mudou durante a leitura.');
    await output?.sync();
    return digest.digest('hex');
  } finally {
    try { await output?.close(); } finally { await input.close(); }
  }
}

function sizeLimit(files: { size: number }[]) {
  const size = files.reduce((total, f) => total + f.size, 0);
  if (size > LIMIT) throw new Error('O conjunto de saves excede o limite de 200 MiB por backup.');
  return size;
}

export class RetroSaves {
  private busy = false;
  private review?: { token: string; data: Review };
  private baseline?: { game: string; roots: Roots; hashes: string };

  constructor(private root: string, private catalog: CatalogStore, private playing: () => boolean,
    private externallyPlaying: (game: RetroGame) => Promise<boolean> = async () => false) {}
  get writing() { return this.busy; }

  private async exclusive<T>(work: () => Promise<T>, finishing = false) {
    if ((!finishing && this.playing()) || this.busy) throw new Error('Feche o jogo e aguarde a operação de saves em andamento.');
    this.busy = true;
    try { return await work(); } finally { this.busy = false; }
  }

  private game(id: unknown) {
    const game = this.catalog.retro.games.find(g => gameKey(id) && g.id === id);
    if (!game) throw new Error('Jogo retrô inválido.');
    return game;
  }

  private async roots(game: RetroGame, strict = false) {
    const cfg = this.catalog.retroSystem(game.system);
    const roots: Roots = {};
    for (const kind of SAVE_KINDS) {
      const folder = cfg[kind];
      if (!folder) continue;
      const real = await fs.realpath(folder).catch(() => null);
      if (!real) { if (strict) throw new Error('Uma pasta configurada de saves está indisponível.'); continue; }
      if (contained(this.root, real) || !path.relative(this.root, real) || !(await info(real))?.isDirectory())
        throw new Error('Pasta de saves inválida.');
      roots[kind] = real;
    }
    return roots;
  }

  private async historyRoot(id: string, create = false) {
    const dir = path.join(this.root, id);
    for (const folder of [this.root, dir]) {
      if (create) await fs.mkdir(folder, { recursive: true });
      const stat = await info(folder);
      if (!stat) return null;
      if (!stat.isDirectory() || !await noLinks(folder)) throw new Error('Pasta de backups inválida.');
    }
    return dir;
  }

  private async manifest(dir: string, id: string, backup: string) {
    if (!BACKUP_ID.test(backup)) throw new Error('Backup inválido.');
    const folder = path.join(dir, backup);
    if (!(await info(folder))?.isDirectory() || !await noLinks(folder)) throw new Error('Backup indisponível.');
    const file = path.join(folder, 'manifest.json');
    if (!(await info(file))?.isFile() || !await noLinks(file)) throw new Error('Manifesto inválido.');
    const value = JSON.parse((await readLimited(file, 2 * 1024 ** 2)).toString()) as Manifest;
    if (!value || value.version !== 1 || value.game !== id || value.at !== Number(backup.slice(0, 13)) ||
      !['manual', 'automatic', 'before-restore'].includes(value.reason) || !Array.isArray(value.files) ||
      value.files.length > MAX_FILES || !value.files.every(validFile) || new Set(value.files.map(slot)).size !== value.files.length)
      throw new Error('Manifesto inválido.');
    sizeLimit(value.files);
    return { folder, value };
  }

  // A limpeza usa a mesma fila da restauração. Só oferece pastas inteiras reconhecidas,
  // sem arquivos extras, e preserva a geração automática mais recente de cada jogo.
  cleanup(work: () => Promise<void>) {
    return this.exclusive(work);
  }

  async inventory(id: string, only?: string) {
    if (!gameKey(id)) throw new Error('Jogo inválido.');
    const dir = await this.historyRoot(id);
    if (!dir) return [];
    // A ordem do identificador começa pelo instante de criação. Se a cópia mais
    // nova estiver danificada, conserva também a primeira automática íntegra.
    const entries = await fs.readdir(dir,{withFileTypes:true});
    const list = entries.filter(e=>e.isDirectory() && BACKUP_ID.test(e.name)).sort((a,b)=>b.name.localeCompare(a.name));
    let latest:number|undefined;
    const result = [];
    for (const item of list) {
      if (only && latest !== undefined && item.name !== only) continue;
      const record = await this.manifest(dir,id,item.name).catch(()=>null);
      if (!record) continue;
      const { folder, value } = record;
      const names = await fs.readdir(folder);
      const files = ['manifest.json', ...value.files.map((_, i) => String(i))];
      if (names.length !== files.length || !files.every(name => names.includes(name))) continue;
      const stats = [];
      for (const name of files) stats.push(await fs.lstat(path.join(folder, name)));
      if (!stats.every((s,i) => s.isFile() && s.nlink === 1 && (!i || s.size === value.files[i-1].size))) continue;
      if(value.reason==='automatic') latest ??= value.at;
      if(only && item.name!==only) continue;
      result.push({ file: folder, bytes: stats.reduce((n,s) => n+s.size,0), stamp: stats.map(stamp).join('/'),
        old: value.reason === 'automatic' && latest!==undefined && value.at < latest });
    }
    return result;
  }

  private async history(id: string): Promise<SaveBackup[]> {
    const dir = await this.historyRoot(id);
    if (!dir) return [];
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const output: SaveBackup[] = [];
    for (const entry of entries.filter(e => e.isDirectory() && BACKUP_ID.test(e.name)).sort((a, b) => b.name.localeCompare(a.name))) {
      try {
        const { value } = await this.manifest(dir, id, entry.name);
        output.push({ id: entry.name, at: value.at, reason: value.reason, count: value.files.length, size: sizeLimit(value.files) });
      } catch { /* Um backup inválido nunca vira opção de restauração. */ }
    }
    return output;
  }

  async view(id: unknown): Promise<SaveView> {
    const game = this.game(id);
    const roots = await this.roots(game);
    const current = await findSaves(game, roots);
    return { files: current.map(({ file: _file, stamp: _stamp, ...rest }) => rest),
      backups: await this.history(game.id), folders: SAVE_KINDS.filter(k => !!roots[k]), playing: this.playing() || this.busy };
  }

  async folder(id: unknown, kind: unknown) {
    if (kind !== 'saves' && kind !== 'states') throw new Error('Pasta inválida.');
    const folder = (await this.roots(this.game(id)))[kind];
    if (!folder) throw new Error('Pasta de saves indisponível.');
    return folder;
  }

  // Cada cópia é escrita numa pasta provisória e só aparece no histórico depois de publicar o manifesto.
  private async create(game: RetroGame, files: LiveFile[], reason: SaveBackup['reason']) {
    sizeLimit(files);
    const dir = (await this.historyRoot(game.id, true))!;
    const at = Date.now(), id = at + '-' + randomUUID().slice(0, 8);
    const temp = path.join(dir, '.' + randomUUID());
    await fs.mkdir(temp);
    try {
      const records: SavedFile[] = [];
      for (const [i, entry] of files.entries()) {
        const { file, stamp: original, ...saved } = entry;
        if (!await noLinks(file)) throw new Error('Um save mudou de pasta.');
        const sha1 = await transfer(file, entry.size, path.join(temp, String(i)), original);
        records.push({ ...saved, sha1 });
      }
      const manifest: Manifest = { version: 1, game: game.id, at, reason, files: records };
      await fs.writeFile(path.join(temp, 'manifest.json'), JSON.stringify(manifest), { flag: 'wx', flush: true });
      await fs.rename(temp, path.join(dir, id));
      return id;
    } finally {
      await fs.rm(temp, { recursive: true, force: true }).catch(() => {});
    }
  }

  private async removeCopy(dir: string, id: string) {
    if (!BACKUP_ID.test(id)) throw new Error('Backup inválido.');
    const folder = path.join(dir, id);
    if (!contained(dir, folder) || !(await info(folder))?.isDirectory() ||
        !await noLinks(folder)) throw new Error('Backup indisponível.');
    await fs.rm(folder, { recursive: true });
  }

  private async trim(game: RetroGame, preserve: string) {
    // O backup que acabou de ser publicado vence mesmo quando duas datas são iguais.
    const limit = this.catalog.retroSystem(game.system).saveKeep ?? 20;
    // Backups MANUAIS nunca são apagados pela retenção (só pelo usuário): o limite conta apenas as cópias
    // automáticas e as de segurança ("antes de restaurar"), senão 20 partidas apagariam um backup feito à mão.
    const list = (await this.history(game.id)).filter(b => b.id !== preserve && b.reason !== 'manual');
    const dir = (await this.historyRoot(game.id))!;
    for (const backup of list.slice(Math.max(0, limit - 1))) await this.removeCopy(dir, backup.id);
  }

  async backup(id: unknown) {
    await this.exclusive(async () => {
      const game = this.game(id);
      const files = await findSaves(game, await this.roots(game, true));
      if (!files.length) throw new Error('Nenhum save encontrado nas pastas do console.');
      const copy = await this.create(game, files, 'manual');
      await this.trim(game, copy);
    });
    return this.view(id);
  }

  async delete(id: unknown, backup: unknown) {
    if (typeof backup !== 'string' || !BACKUP_ID.test(backup)) throw new Error('Backup inválido.');
    await this.exclusive(async () => {
      const game = this.game(id), dir = await this.historyRoot(game.id);
      if (!dir) throw new Error('Backup indisponível.');
      await this.manifest(dir, game.id, backup);
      await this.removeCopy(dir, backup);
    });
    return this.view(id);
  }

  // Resolve segmentos um por vez. Symlinks, junctions e arquivos no lugar de pastas são recusados.
  private async target(roots: Roots, record: SavedFile, create = false) {
    const root = roots[record.kind];
    if (!root) throw new Error('Configure a pasta de destino antes de restaurar.');
    if (!await noLinks(root)) throw new Error('A pasta de destino mudou.');
    const file = path.join(root, record.name);
    if (!contained(root, file)) throw new Error('Destino do save inválido.');
    let parent = root;
    for (const segment of record.name.split('/').slice(0, -1)) {
      parent = path.join(parent, segment);
      let st = await info(parent);
      if (!st && create) { await fs.mkdir(parent); st = await info(parent); }
      if (!st) break;
      if (!st.isDirectory() || !await noLinks(parent)) throw new Error('Destino do save inválido.');
    }
    const st = await info(file);
    if (st && (!st.isFile() || !await noLinks(file))) throw new Error('Destino do save inválido.');
    return { file, st };
  }

  private async restoreInfo(id: unknown, backup: string) {
    const game = this.game(id), dir = await this.historyRoot(game.id);
    if (await this.externallyPlaying(game)) throw new Error('Feche o emulador antes de restaurar saves.');
    if (!dir) throw new Error('Backup indisponível.');
    const { folder, value } = await this.manifest(dir, game.id, backup);
    if (!value.files.length) throw new Error('Esse backup registra um estado vazio. Nenhum save será apagado.');
    const roots = await this.roots(game, true);
    const current = await findSaves(game, roots);
    const byPath = new Map(current.map(f => [f.file.toLowerCase(), f] as const));
    const destinations = new Set<string>();
    const targets = [];
    for (const record of value.files) {
      const name = matcher(game);
      const parts = record.name.split('/');
      if (parts.length > 3 || !name.file(parts.at(-1)!, parts.slice(0, -1).some(name.folder)))
        throw new Error('O manifesto contém um arquivo que não pertence ao jogo.');
      const { file, st } = await this.target(roots, record);
      const key = file.toLowerCase();
      if (destinations.has(key)) throw new Error('Duas entradas do backup apontam para o mesmo destino.');
      destinations.add(key);
      if (st && !byPath.has(key)) throw new Error('Um arquivo de destino não pertence ao conjunto de saves atual.');
      targets.push({ record, file, before: st ? stamp(st) : null });
    }
    const revision = JSON.stringify([roots, signature(current), targets, value]);
    return { game, folder, roots, current, targets, revision };
  }

  async preview(id: unknown, backup: unknown): Promise<SaveReview> {
    if (typeof backup !== 'string' || !BACKUP_ID.test(backup)) throw new Error('Backup inválido.');
    return this.exclusive(async () => {
      const data = await this.restoreInfo(id, backup);
      const token = randomUUID();
      this.review = { token, data: { game: data.game.id, backup, expires: Date.now() + 120_000, signature: data.revision } };
      return { token, changes: data.targets.map(({ record, before }) => ({ kind: record.kind, name: record.name, replace: before !== null })) };
    });
  }

  async restore(id: unknown, token: unknown) {
    await this.exclusive(async () => {
      const review = this.review;
      if (!review || review.token !== token || review.data.game !== id || review.data.expires < Date.now())
        throw new Error('Confirmação vencida. Revise o backup novamente.');
      this.review = undefined;
      const data = await this.restoreInfo(id, review.data.backup);
      if (data.revision !== review.data.signature) throw new Error('Os saves ou pastas mudaram. Revise o backup novamente.');
      // Confere todos os arquivos de origem antes de criar a cópia de segurança.
      for (const [i, target] of data.targets.entries()) {
        const source = path.join(data.folder, String(i));
        if (!(await info(source))?.isFile() || !await noLinks(source) ||
            await transfer(source, target.record.size) !== target.record.sha1) throw new Error('Backup inválido. A soma SHA1 não confere.');
      }
      const safety = await this.create(data.game, data.current, 'before-restore');
      // Se o arquivo mudar perto da troca, a operação para e o backup de segurança continua no histórico.
      const temps: string[] = [];
      let installed = 0;
      try {
        for (const [i, target] of data.targets.entries()) {
          const { file } = await this.target(data.roots, target.record, true);
          const temp = path.join(path.dirname(file), '.launcher-save-' + randomUUID() + '.tmp');
          temps.push(temp);
          const source = path.join(data.folder, String(i));
          if (await transfer(source, target.record.size, temp) !== target.record.sha1)
            throw new Error('Backup inválido. A soma SHA1 não confere.');
        }
        if (await this.externallyPlaying(data.game)) throw new Error('Feche o emulador antes de restaurar saves.');
        for (const [i, target] of data.targets.entries()) {
          const { file, st } = await this.target(data.roots, target.record);
          if ((st ? stamp(st) : null) !== target.before || this.playing()) throw new Error('O destino mudou durante a restauração.');
          if (st) await fs.rename(temps[i], file);
          else await fs.copyFile(temps[i], file, fs.constants.COPYFILE_EXCL);
          installed++;
        }
      } catch (err) {
        if (installed) throw new Error('Restauração parcial. Use o backup anterior à restauração para recuperar os arquivos substituídos.');
        throw err;
      } finally { await Promise.all(temps.map(file => fs.unlink(file).catch(() => {}))); }
      await this.trim(data.game, safety);
    });
    return this.view(id);
  }

  private async fingerprint(files: LiveFile[]) {
    sizeLimit(files);
    const identities = [];
    for (const f of files) identities.push([slot(f), await transfer(f.file, f.size, undefined, f.stamp)]);
    return JSON.stringify(identities);
  }

  // O automático compara bytes antes/depois da partida e só cria cópia se houver conteúdo novo.
  async begin(game: RetroGame) {
    this.baseline = undefined;
    if (!this.catalog.retroSystem(game.system).saveAuto) return;
    const roots = await this.roots(game, true);
    const hashes = await this.fingerprint(await findSaves(game, roots));
    this.baseline = { game: game.id, roots, hashes };
  }

  async end(game: RetroGame) {
    const baseline = this.baseline;
    this.baseline = undefined;
    if (baseline?.game !== game.id || !this.catalog.retroSystem(game.system).saveAuto) return;
    await this.exclusive(async () => {
      const roots = await this.roots(game, true);
      if (JSON.stringify(roots) !== JSON.stringify(baseline.roots)) throw new Error('As pastas de saves mudaram durante a partida.');
      const files = await findSaves(game, roots);
      if (!files.length || await this.fingerprint(files) === baseline.hashes) return;
      const copy = await this.create(game, files, 'automatic');
      await this.trim(game, copy);
    }, true);
  }
}
