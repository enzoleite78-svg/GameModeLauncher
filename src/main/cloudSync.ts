// Motor da nuvem de saves (v1.7). Fala o mesmo formato do GameModeSync, então PC, Steam Deck e celular dividem os saves.
// Regras: nunca enviar pasta vazia ou em branco por cima de save; cópia antes de trocar; conflito sempre pergunta;
// arquivo que falta de um lado nunca é apagado do outro; tudo conferido por SHA-256.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { byPath, copyFolder, look, overlap, sameFiles, within, type CloudFile, type Snapshot } from './cloudFiles';
import { CloudOffline, CloudRace, LoginExpired, type CloudStore } from './cloudStore';
import { noLinks } from './realPath';
import { extract, readZip, writeZip } from './zip';
import type { CloudChoice, CloudGame, CloudResult, CloudSide, CloudStatus, CloudVersion } from '../shared/cloud';

export interface Version { numero: number; aparelho: string; nomeAparelho: string; quandoUtc: string; zip?: string; bytes: number; emBranco?: boolean; motivo?: string; automatico?: boolean;
  paraSempre?: boolean; nota?: string; arquivos: CloudFile[]; [other: string]: unknown }
/** Campos que não conhecemos são preservados: outro aparelho pode depender deles. */
export interface CloudRecord { formato?: number; id: string; nome: string; automatico?: boolean; criadoUtc: string; atual?: Version; anteriores?: Version[]; perfilDe?: string; [other: string]: unknown }
export interface Link { id: string; name: string; folder: string; base: { number: number; files: CloudFile[] } | null; at: number }
interface State { version: 1; device: string; links: Record<string, Link> }
export type Result = CloudResult;

const FORMAT = 2, KEEP = 10, FOREVER = 20, PACKAGES = 12, COPIES = 10;
const megabytes = (n: number) => n >= 2 ** 30 ? (n / 2 ** 30).toFixed(1).replace('.', ',') + ' GB' : n >= 2 ** 20 ? (n / 2 ** 20).toFixed(1).replace('.', ',') + ' MB' : Math.max(n ? 1 : 0, Math.round(n / 1024)) + ' KB';
const hex = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const packageName = /^(?:p\/)?[pv]\d{6}-[\w.-]+\.zip$/;

/** Arquivos novos ou diferentes desde a base. `gone` conta também os que sumiram. */
function changed(base: CloudFile[], now: CloudFile[], gone: boolean) {
  const before = byPath(base), after = byPath(now), out = new Set<string>();
  for (const [p, f] of after) if (before.get(p)?.sha256 !== f.sha256) out.add(p);
  if (gone) for (const p of before.keys()) if (!after.has(p)) out.add(p);
  return out;
}
export function canMerge(base: CloudFile[], local: CloudFile[], cloud: CloudFile[]) {
  const here = changed(base, local, true), there = changed(base, cloud, false);
  if (!here.size || !there.size) return false;
  const l = byPath(local), c = byPath(cloud);
  return ![...here].some(p => there.has(p) && !(l.has(p) && l.get(p)!.sha256 === c.get(p)?.sha256));
}
function strange(base: CloudFile[], cloud: Version, now: Snapshot) {
  if (cloud.bytes > 64 * 1024 && now.bytes * 4 < cloud.bytes) return `O save daqui ficou muito menor que o da nuvem (${megabytes(cloud.bytes)} → ${megabytes(now.bytes)}). Confira antes de enviar.`;
  if (base.length >= 4 && now.files.length * 2 < base.length) return `Sumiram muitos arquivos do save (de ${base.length} para ${now.files.length}). Confira antes de enviar.`;
  return null;
}

/** Decisão de três lados: a pasta daqui, a nuvem e como as duas estavam na última vez. */
export function decide(link: Pick<Link, 'base'>, here: Snapshot, record: Pick<CloudRecord, 'atual'>): Result {
  if (here.error) return { status: here.missing ? 'empty' : 'error', detail: here.missing ? 'A pasta de saves não está neste PC.' : here.error };
  const cloud = record.atual, saved = here.files.length > 0 && !here.blank;
  if (!cloud) return saved ? { status: 'upload', detail: 'Ainda não foi para a nuvem.' }
    : { status: 'no-save', detail: 'Ainda não há save. Jogue e salve uma vez.' };
  if (sameFiles(here.files, cloud.arquivos)) return { status: 'synced', detail: 'Igual à nuvem.' };
  const from = `Tem save mais novo na nuvem, de ${cloud.nomeAparelho}.`;
  if (!link.base) {
    if (!saved) return { status: 'download', detail: 'O save da nuvem ainda não está neste PC.' };
    if (cloud.emBranco) return { status: 'upload', detail: 'A nuvem só tem arquivos em branco.' };
    return { status: 'conflict', detail: 'Este PC e a nuvem têm saves diferentes. Escolha qual fica.' };
  }
  const { files: base, number } = link.base, mine = !sameFiles(here.files, base), theirs = cloud.numero !== number;
  if (mine && !saved && !cloud.emBranco) return { status: 'empty', detail: here.files.length ? 'Os arquivos daqui ficaram em branco, mas a nuvem tem save. Nada foi enviado.' : 'A pasta daqui ficou vazia, mas a nuvem tem save. Nada foi enviado.' };
  if (!mine) return theirs ? { status: 'download', detail: from } : { status: 'synced', detail: 'Igual à nuvem.' };
  const odd = strange(base, cloud, here);
  if (!theirs) return odd ? { status: 'strange', detail: odd } : { status: 'upload', detail: 'O save deste PC mudou.' };
  if (canMerge(base, here.files, cloud.arquivos)) return odd ? { status: 'strange', detail: odd } : { status: 'merge', detail: `Mudou aqui e em ${cloud.nomeAparelho}, em arquivos diferentes.` };
  return { status: 'conflict', detail: `O save mudou aqui e também em ${cloud.nomeAparelho}. Escolha qual fica.` };
}

function checkVersion(v: Version | undefined): v is Version {
  return !!v && Number.isSafeInteger(v.numero) && v.numero > 0 && Array.isArray(v.arquivos) && v.arquivos.every(f => typeof f?.caminho === 'string' && hex(f.sha256) && Number.isSafeInteger(f.tamanho) && f.tamanho >= 0);
}

export interface CloudSyncOptions {
  file: string;
  /** Cópias de segurança e arquivos temporários. */
  dir: string;
  deviceName: string;
  store: () => CloudStore | null;
  /** Nome do que está aberto e usa esta pasta. */
  running: (key: string) => Promise<string | null>;
  /** Pasta que outro programa deste PC já sincroniza. */
  foreign: (folder: string) => Promise<boolean>;
  forbidden: () => string[];
  changed?: (key: string) => void;
}

export class CloudSync {
  private state?: Promise<State>;
  private queue: Promise<unknown> = Promise.resolve();
  private last = new Map<string, Result>();
  private working = new Set<string>();
  private listing?: { at: number; games: CloudRecord[] };
  private announced = 0;
  constructor(private readonly o: CloudSyncOptions) {}

  // ---------- estado local ----------
  private load() {
    return this.state ??= (async (): Promise<State> => {
      let text: string;
      try { text = await fs.readFile(this.o.file, 'utf8'); }
      catch (err) { if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err; return { version: 1, device: randomUUID().replace(/-/g, ''), links: {} }; }
      const raw = JSON.parse(text) as State;
      if (raw?.version !== 1 || !/^[0-9a-f]{32}$/.test(raw.device) || !raw.links || typeof raw.links !== 'object') throw new Error('O registro da nuvem está danificado.');
      return raw;
    })().catch(err => { this.state = undefined; throw err; });
  }
  private async persist(change: (s: State) => void) {
    const next = structuredClone(await this.load());
    change(next);
    const temp = this.o.file + '.' + randomUUID() + '.tmp';
    await fs.mkdir(path.dirname(this.o.file), { recursive: true });
    try { await fs.writeFile(temp, JSON.stringify(next), { flag: 'wx', flush: true }); await fs.rename(temp, this.o.file); }
    finally { await fs.unlink(temp).catch(() => {}); }
    this.state = Promise.resolve(next);
  }
  async links() { return (await this.load()).links; }
  result(key: string): Result { return this.last.get(key) ?? { status: 'unknown', detail: 'Ainda não conferi.' }; }
  busy(key: string) { return this.working.has(key); }
  /** Esquece o que sabia da nuvem (troca de conta). */
  /* idem, só a lista de pastas */ stale() { this.listing = undefined; }
  forget() { this.listing = undefined; this.last.clear(); this.announced = 0; }

  private note(key: string, result: Result) {
    if (result.status === 'no-save' && key.endsWith(':states')) result = { ...result, detail: 'Ainda não há save state. Os saves normais, feitos dentro do jogo, ficam em outra pasta.' };
    this.last.set(key, result); this.o.changed?.(key); return result; }
  /** Uma sincronização por vez. */
  private one<T>(key: string, work: () => Promise<T>): Promise<T> {
    const run = this.queue.catch(() => {}).then(async () => {
      this.working.add(key);
      this.o.changed?.(key);
      try { return await work(); } finally { this.working.delete(key); this.o.changed?.(key); }
    });
    this.queue = run;
    return run;
  }
  private cloud() { const s = this.o.store(); if (!s) throw new Error('Conecte sua conta do Google nas Configurações.'); return s; }

  // ---------- nuvem ----------
  private async record(id: string, signal?: AbortSignal): Promise<{ game: CloudRecord; tag: string } | null> {
    const raw = await this.cloud().read(`jogos/${id}/jogo.json`, signal);
    if (!raw) return null;
    let game: CloudRecord;
    try { game = JSON.parse(raw.data.toString('utf8').replace(/^\uFEFF/, '')); } catch { throw new Error('O registro deste jogo na nuvem está danificado.'); }
    if ((game.formato ?? 1) > FORMAT) throw new Error('Este jogo foi salvo por uma versão mais nova do GameModeSync. Atualize o launcher.');
    if (game.atual && !checkVersion(game.atual)) throw new Error('O registro deste jogo na nuvem está danificado.');
    game.anteriores = (game.anteriores ?? []).filter(checkVersion);
    return { game, tag: raw.tag };
  }
  private bytes = (value: unknown) => Buffer.from(JSON.stringify(value, null, 2));

  /** Jogos que já estão na nuvem, os de mesmo nome primeiro. */
  async games(name: string, signal?: AbortSignal): Promise<CloudGame[]> {
    if (!this.listing || Date.now() - this.listing.at > 120_000) {
      const store = this.cloud(), ids = (await store.list('jogos', signal)).filter(id => /^[\w-]{1,64}$/.test(id)), games: CloudRecord[] = [];
      let next = 0;
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (next < ids.length) {
          const id = ids[next++];
          try { const r = await this.record(id, signal); if (r) games.push({ ...r.game, id }); }
          catch (err) { if (err instanceof CloudOffline || err instanceof LoginExpired || signal?.aborted) throw err; }
        }
      }));
      this.listing = { at: Date.now(), games };
    }
    const used = new Set(Object.values(await this.links()).map(l => l.id)), wanted = plain(name);
    return this.listing.games.filter(g => !used.has(g.id) && !g.perfilDe && g.nome !== 'Saves do Switch')
      .map(g => ({ id: g.id, name: String(g.nome).slice(0, 120), same: plain(String(g.nome)) === wanted, when: Date.parse(g.atual?.quandoUtc ?? '') || 0, bytes: g.atual?.bytes ?? 0, device: String(g.atual?.nomeAparelho ?? '').slice(0, 60) }))
      .sort((a, b) => Number(b.same) - Number(a.same) || a.name.localeCompare(b.name, 'pt-BR'));
  }

  private async announce(signal?: AbortSignal) {
    if (Date.now() - this.announced < 86_400_000) return;
    const { device } = await this.load();
    // Sem "versao" de propósito: um GameModeSync mais antigo pararia de sincronizar se visse um número maior.
    await this.cloud().write(`aparelhos/${device}.json`, this.bytes({ id: device, nome: this.o.deviceName, sistema: 'Windows', programa: 'GameModeLauncher', vistoUtc: new Date().toISOString() }), null, signal);
    this.announced = Date.now();
  }

  // ---------- ligar ----------
  /** null = pode usar. */
  async problem(folder: string, key: string): Promise<string | null> {
    const full = path.resolve(folder);
    if (full === path.parse(full).root) return 'Escolha a pasta de saves, não o disco inteiro.';
    if (this.o.forbidden().some(f => !path.relative(f.toLowerCase(), full.toLowerCase()))) return 'Essa pasta é grande demais. Escolha a pasta de saves do jogo.';
    if (this.o.forbidden().some(f => /[\\/]windows$/i.test(f) && overlap(f, full))) return 'Essa pasta é do Windows.';
    if (overlap(this.o.dir, full)) return 'Essa pasta é do próprio launcher.';
    try { if (!await noLinks(full)) return 'Essa pasta é um atalho. Escolha a pasta verdadeira.'; } catch { return 'A pasta não existe.'; }
    for (const [other, link] of Object.entries(await this.links())) if (other !== key && overlap(link.folder, full)) return `Essa pasta já está na nuvem como "${link.name}".`;
    return await this.o.foreign(full) ? 'O GameModeSync deste PC já cuida dessa pasta.' : null;
  }

  async connect(key: string, name: string, folder: string, cloudId: string | null, signal?: AbortSignal) {
    const wrong = await this.problem(folder, key);
    if (wrong) throw new Error(wrong);
    if ((await this.links())[key]) throw new Error('Este jogo já está na nuvem.');
    await this.attach(key, name, folder, cloudId, signal);
    return this.sync(key, null, { signal });
  }
  /** Troca a pasta da nuvem destes saves. A pasta antiga continua lá, e sem base a comparação começa do zero: saves diferentes perguntam. */
  async swap(key: string, name: string, cloudId: string | null, signal?: AbortSignal) {
    await this.one(key, async () => {
      const links = await this.links(), link = links[key];
      if (!link) throw new Error('Este jogo não está na nuvem.');
      if (cloudId && Object.values(links).some(l => l.id === cloudId)) throw new Error('Essa pasta da nuvem já está em uso.');
      await this.attach(key, name, link.folder, cloudId, signal);
      this.last.delete(key);
    });
    return this.sync(key, null, { signal });
  }
  private async attach(key: string, name: string, folder: string, cloudId: string | null, signal?: AbortSignal) {
    const { device } = await this.load(), store = this.cloud();
    let id = cloudId;
    if (id) {
      const found = await this.record(id, signal);
      if (!found) throw new Error('Esse jogo não está mais na nuvem.');
      name = String(found.game.nome);
    } else {
      const here = await look(folder);
      if (here.error) throw new Error(here.error);
      id = randomUUID().replace(/-/g, '').slice(0, 12);
      await store.write(`jogos/${id}/jogo.json`, this.bytes({ formato: 1, id, nome: name, automatico: true, criadoUtc: new Date().toISOString(), anteriores: [] }), '', signal);
    }
    await this.persist(s => { s.links[key] = { id: id!, name, folder: path.resolve(folder), base: null, at: 0 }; });
    this.listing = undefined;
    await store.write(`jogos/${id}/locais/${device}.json`, this.bytes({ aparelho: device, nomeAparelho: this.o.deviceName, pasta: path.resolve(folder), vistoUtc: new Date().toISOString(), sugestao: false }), null, signal).catch(() => {});
    await this.announce(signal).catch(() => {});
  }
  /** O emulador passou a usar outra pasta (pasta única de saves). A base continua valendo: a comparação é por conteúdo. */
  async relocate(key: string, folder: string) {
    if (await this.problem(folder, key)) return false;
    await this.one(key, () => this.persist(s => { if (s.links[key]) s.links[key].folder = path.resolve(folder); }));
    return true;
  }
  /** Só solta deste PC. A pasta e a nuvem ficam como estão. */
  async disconnect(key: string) {
    await this.one(key, () => this.persist(s => { delete s.links[key]; }));
    this.last.delete(key);
    this.listing = undefined;
    this.o.changed?.(key);
  }

  // ---------- conferir e sincronizar ----------
  private sides(here: Snapshot, game: CloudRecord): Pick<Result, 'local' | 'cloud'> {
    return { ...(!here.error && { local: { when: here.newest, files: here.files.length, bytes: here.bytes, device: this.o.deviceName } }),
      ...(game.atual && { cloud: { when: Date.parse(game.atual.quandoUtc) || 0, files: game.atual.arquivos.length, bytes: game.atual.bytes, device: String(game.atual.nomeAparelho).slice(0, 60) } }) };
  }
  private failure(err: unknown): Result {
    if (err instanceof CloudOffline) return { status: 'offline', detail: 'Sem internet agora. Sincronizo quando voltar.' };
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOSPC') return { status: 'error', detail: 'O disco ficou sem espaço.' };
    if (code) return { status: 'error', detail: 'O Windows não deixou ler ou gravar os saves. Feche o jogo e tente de novo.' };
    return { status: 'error', detail: err instanceof Error ? err.message : 'Não foi possível sincronizar.' };
  }

  /** Só olha: não envia nem baixa. */
  /** Confere uma pasta que é de outro programa. Só leitura, dos dois lados. */
  /** Baixa a versão atual para uma pasta temporária e confere cada arquivo pelo SHA-256. Não toca nos saves nem na nuvem. */
  async verify(id: string, signal?: AbortSignal): Promise<{ files: number; bytes: number; when: number; device: string } | null> {
    const version = (await this.record(id, signal))?.game.atual;
    if (!version) return null;
    const store = this.cloud(), groups = new Map<string, CloudFile[]>();
    for (const f of version.arquivos) {
      const from = f.pacote ?? version.zip;
      if (!from || !packageName.test(from)) throw new Error('A versão da nuvem não diz onde estão os arquivos.');
      groups.set(from, [...groups.get(from) ?? [], f]);
    }
    await this.temp(async dir => {
      let n = 0;
      for (const [name, files] of groups) {
        const zip = path.join(dir, `p${n++}.zip`);
        if (!await store.download(`jogos/${id}/${name}`, zip, signal)) throw new Error('Falta um pacote deste save na nuvem.');
        const index = await readZip(zip);
        for (const f of files) {
          signal?.throwIfAborted();
          const entry = index.get(f.entrada ?? f.caminho);
          if (!entry) throw new Error(`Falta um arquivo na nuvem: ${f.caminho}`);
          const target = path.join(dir, 'conferir');
          await extract(zip, entry, target, { sha256: f.sha256, size: f.tamanho });
          await fs.unlink(target).catch(() => {});
        }
        await fs.unlink(zip).catch(() => {});
      }
    });
    return { files: version.arquivos.length, bytes: version.bytes, when: Date.parse(version.quandoUtc) || 0, device: String(version.nomeAparelho).slice(0, 60) };
  }
  async compare(id: string, folder: string, base: Link['base'], signal?: AbortSignal): Promise<Result & { name?: string }> {
    const raw = await this.record(id, signal);
    if (!raw) return { status: 'gone', detail: 'Este jogo não está mais na nuvem.' };
    return { ...decide({ base }, await look(folder, false), raw.game), name: raw.game.nome };
  }
  check(key: string, signal?: AbortSignal): Promise<Result> {
    return this.one(key, async () => {
      const link = (await this.links())[key];
      if (!link) return { status: 'unknown', detail: '' };
      try {
        const found = await this.record(link.id, signal);
        if (!found) return this.note(key, { status: 'gone', detail: 'Este jogo foi tirado da nuvem. Os saves deste PC não mudaram.' });
        const here = await look(link.folder, false);
        return this.note(key, { ...decide(link, here, found.game), ...this.sides(here, found.game) });
      } catch (err) { return this.note(key, this.failure(err)); }
    });
  }

  sync(key: string, choice: CloudChoice | null, opts: { auto?: boolean; signal?: AbortSignal; /** Antes de jogar: só traz, não envia. */ incoming?: boolean } = {}): Promise<Result> {
    return this.one(key, async () => {
      const link = (await this.links())[key], { signal } = opts;
      if (!link) throw new Error('Este jogo não está na nuvem.');
      try {
        const found = await this.record(link.id, signal);
        if (!found) return this.note(key, { status: 'gone', detail: 'Este jogo foi tirado da nuvem. Os saves deste PC não mudaram.' });
        if (await this.o.foreign(link.folder)) return this.note(key, { status: 'synced', detail: 'O GameModeSync cuida desta pasta.' });
        const { game, tag } = found, here = await look(link.folder), verdict = decide(link, here, game), sides = this.sides(here, game);
        if (opts.auto && game.automatico === false) return this.note(key, { ...verdict, ...sides });
        if (choice === null && verdict.status === 'synced') {
          if (game.atual) await this.setBase(key, game.atual.numero, here.files);
          return this.note(key, { ...verdict, ...sides });
        }
        const act = choice === 'local' ? 'upload' : choice === 'cloud' ? 'download' : verdict.status;
        if (!['upload', 'download', 'merge'].includes(act) || opts.incoming && act === 'upload') return this.note(key, { ...verdict, ...sides });
        const open = await this.o.running(key);
        if (open) return this.note(key, { ...verdict, ...sides, detail: `Feche ${open} para sincronizar.` });
        if (act === 'upload') await this.upload(key, link, game, tag, choice ? 'conflito-este' : 'mudou', !!choice, !!opts.auto, signal);
        else {
          if (!game.atual) throw new Error('A nuvem ainda não tem save deste jogo.');
          // Numa escolha, a cópia do save daqui fica guardada para sempre.
          await this.download(key, link, game, game.atual, here, act === 'merge' ? 'antes-de-juntar' : choice ? 'conflito' : 'antes-de-baixar', act === 'merge', !!choice, signal);
          if (act === 'merge') await this.upload(key, link, game, tag, 'juntou', false, !!opts.auto, signal);
          else await this.setBase(key, game.atual.numero, (await look(link.folder)).files);
        }
        const now = await look(link.folder, false), after = (await this.links())[key];
        const cloud: CloudSide = { when: act === 'download' ? sides.cloud!.when : Date.now(), files: after.base!.files.length, bytes: now.bytes, device: act === 'download' ? sides.cloud!.device : this.o.deviceName };
        return this.note(key, { status: 'synced', detail: act === 'upload' ? 'Enviado para a nuvem.' : act === 'download' ? `Trouxe o save de ${sides.cloud!.device}.` : 'Juntou os saves dos dois aparelhos.', local: this.sides(now, game).local, cloud });
      } catch (err) {
        if (signal?.aborted) return this.note(key, { status: 'offline', detail: 'A nuvem demorou para responder. Confiro de novo depois.' });
        return this.note(key, this.failure(err));
      }
    });
  }

  private setBase(key: string, number: number, files: CloudFile[]) {
    return this.persist(s => {
      if (s.links[key]) { s.links[key].base = { number, files: files.map(({ caminho, tamanho, sha256 }) => ({ caminho, tamanho, sha256 })) }; s.links[key].at = Date.now(); }
    });
  }

  private async temp<T>(work: (dir: string) => Promise<T>) {
    const dir = path.join(this.o.dir, 'temp', randomUUID());
    await fs.mkdir(dir, { recursive: true });
    try { return await work(dir); } finally { await fs.rm(dir, { recursive: true, force: true }).catch(() => {}); }
  }
  private used = (game: CloudRecord) => new Set([game.atual, ...game.anteriores ?? []].flatMap(v => v ? v.arquivos.map(f => f.pacote ?? v.zip).filter((p): p is string => !!p) : []));

  private async upload(key: string, link: Link, game: CloudRecord, tag: string, reason: string, chosen: boolean, auto: boolean, signal?: AbortSignal) {
    const store = this.cloud(), { device } = await this.load(), here = await look(link.folder);
    if (here.error) throw new Error(here.error);
    if (!here.files.length) throw new Error('A pasta está vazia: não há o que enviar.');
    if (here.blank && game.atual && !game.atual.emBranco) throw new Error('Os arquivos daqui estão em branco e a nuvem tem save. Não enviei.');
    const number = (game.atual?.numero ?? 0) + 1, name = `p${String(number).padStart(6, '0')}-${device.slice(0, 6)}.zip`;
    // Só vai o que a nuvem ainda não tem, comparando o conteúdo.
    const known = new Map<string, { pacote: string; entrada: string }>();
    for (const v of [game.atual, ...game.anteriores ?? []]) for (const f of v?.arquivos ?? []) {
      const pacote = f.pacote ?? v!.zip;
      if (pacote && !known.has(f.sha256)) known.set(f.sha256, { pacote, entrada: f.entrada ?? f.caminho });
    }
    const whole = new Set(here.files.flatMap(f => known.get(f.sha256)?.pacote ?? [])).size > PACKAGES;
    const fresh = [...new Map(here.files.filter(f => whole || !known.has(f.sha256)).map(f => [f.sha256, f])).values()], sent = new Set(fresh.map(f => f.sha256));
    let written = false;
    try {
      if (fresh.length) await this.temp(async dir => {
        const zip = path.join(dir, 'envio.zip');
        await writeZip(zip, fresh.map(f => ({ name: f.sha256, file: within(link.folder, f.caminho), sha256: f.sha256 })));
        await store.upload(`jogos/${link.id}/${name}`, zip, signal);
      });
      const files = here.files.map(f => ({ ...f, ...(sent.has(f.sha256) ? { pacote: name, entrada: f.sha256 } : known.get(f.sha256)!) }));
      const older = game.atual ? [game.atual, ...game.anteriores ?? []] : game.anteriores ?? [];
      // As marcadas "para sempre" não entram na conta.
      let ordinary = 0;
      const next: CloudRecord = { ...game, id: link.id, formato: FORMAT, anteriores: older.filter(v => v.paraSempre || ++ordinary < KEEP),
        atual: { numero: number, aparelho: device, nomeAparelho: this.o.deviceName, quandoUtc: new Date().toISOString(), bytes: here.bytes, emBranco: here.blank, motivo: reason, automatico: auto, paraSempre: false,
          sistemaState: 'Windows', arquivos: files } };
      signal?.throwIfAborted();
      const open = await this.o.running(key);
      if (open && !chosen) throw new Error(`Feche ${open} para sincronizar.`);
      await store.write(`jogos/${link.id}/jogo.json`, this.bytes(next), tag, signal);
      written = true;
      await this.setBase(key, number, here.files);
      await this.clean(link.id, next).catch(() => {});
      await store.write('mudancas.json', this.bytes({ aparelho: device, jogo: link.id, versao: number, quandoUtc: new Date().toISOString() }), null, signal).catch(() => {});
      await this.announce(signal).catch(() => {});
    } finally {
      // A resposta pode ter se perdido no caminho: só sai o pacote que ninguém usa mesmo.
      if (!written && fresh.length) await (async () => {
        const now = await this.record(link.id);
        if (now && !this.used(now.game).has(name)) await store.remove(`jogos/${link.id}/${name}`);
      })().catch(() => {});
    }
  }

  /** Manda para a lixeira os pacotes que nenhuma versão guardada usa. */
  private async clean(id: string, game: CloudRecord) {
    const store = this.cloud(), used = this.used(game), names = await store.list(`jogos/${id}`);
    const old = names.filter(n => packageName.test(n) && !used.has(n) && Number(/\d{6}/.exec(n)![0]) <= game.atual!.numero);
    if (!old.length) return;
    const now = await this.record(id);
    if (!now) return;
    const still = this.used(now.game);
    for (const n of old) if (!still.has(n)) await store.remove(`jogos/${id}/${n}`);
  }

  private async download(key: string, link: Link, game: CloudRecord, version: Version, here: Snapshot, reason: string, merge: boolean, chosen: boolean, signal?: AbortSignal) {
    if (here.error && !here.missing) throw new Error(here.error);
    if (version.emBranco && here.files.length && !here.blank && !chosen) throw new Error('A nuvem só tem arquivos em branco e este PC tem save. Não baixei.');
    const store = this.cloud(), mine = byPath(here.files), theirs = merge ? changed(link.base!.files, version.arquivos, false) : null;
    const wanted = version.arquivos.filter(f => mine.get(f.caminho.toLowerCase())?.sha256 !== f.sha256 && (!theirs || theirs.has(f.caminho.toLowerCase())));
    if (!wanted.length) return;
    await this.temp(async dir => {
      const groups = new Map<string, CloudFile[]>();
      for (const f of wanted) {
        const from = f.pacote ?? version.zip;
        if (!from || !packageName.test(from)) throw new Error('A versão da nuvem não diz onde estão os arquivos.');
        groups.set(from, [...groups.get(from) ?? [], f]);
      }
      let n = 0;
      for (const [name, files] of groups) {
        const zip = path.join(dir, `p${n++}.zip`);
        if (!await store.download(`jogos/${link.id}/${name}`, zip, signal)) throw new Error('Falta um arquivo deste save na nuvem. O save deste PC não mudou.');
        const index = await readZip(zip);
        for (const f of files) {
          const entry = index.get(f.entrada ?? f.caminho);
          if (!entry) throw new Error('Falta um arquivo deste save na nuvem. O save deste PC não mudou.');
          const target = within(path.join(dir, 'x'), f.caminho);
          await fs.mkdir(path.dirname(target), { recursive: true });
          await extract(zip, entry, target, { sha256: f.sha256, size: f.tamanho });
        }
        await fs.unlink(zip).catch(() => {});
      }
      const copy = here.files.length ? await this.copy(key, link, here, reason) : null;
      const again = await look(link.folder);
      if (!here.missing && (again.error || !sameFiles(again.files, here.files))) throw new Error('O save mudou durante o download. Tente de novo.');
      const done: CloudFile[] = [];
      try {
        let checked = 0;
        for (const f of wanted) {
          signal?.throwIfAborted();
          if (Date.now() - checked > 250) { const open = await this.o.running(key); if (open) throw new Error(`Feche ${open} para sincronizar.`); checked = Date.now(); }
          const target = within(link.folder, f.caminho), temp = target + randomUUID().slice(0, 8) + '.gms-tmp';
          await fs.mkdir(path.dirname(target), { recursive: true });
          try { await fs.copyFile(within(path.join(dir, 'x'), f.caminho), temp); await fs.rename(temp, target); } finally { await fs.unlink(temp).catch(() => {}); }
          done.push(f);
        }
      } catch (err) {
        // Parou no meio: volta o que já tinha trocado, para não ficar um save misturado.
        for (const f of done) {
          const old = mine.get(f.caminho.toLowerCase()), target = within(link.folder, f.caminho);
          if (old && copy) await fs.copyFile(within(copy, old.caminho), target).catch(() => {});
          else if (!old) await fs.unlink(target).catch(() => {});
        }
        throw err;
      }
    });
  }

  // ---------- cópias neste PC ----------
  copies(key: string) { return path.join(this.o.dir, 'copias', key.replace(/[^\w-]/g, '_').slice(0, 80)); }
  private async copy(key: string, link: Link, here: Snapshot, reason: string) {
    const root = this.copies(key), now = new Date(), two = (n: number) => String(n).padStart(2, '0');
    const name = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}_${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}-${String(now.getMilliseconds()).padStart(3, '0')}-${reason}`;
    const dir = path.join(root, name);
    await copyFolder(link.folder, dir, here.files);
    if (!sameFiles((await look(dir)).files, here.files)) throw new Error('Não consegui guardar a cópia do save atual. Nada mudou.');
    // Guarda as 10 mais novas. As de conflito nunca saem sozinhas.
    const old = (await fs.readdir(root)).filter(n => /^\d{4}-\d\d-\d\d_[\d-]+-antes-de-\w+$/.test(n)).sort().reverse().slice(COPIES);
    for (const n of old) await fs.rm(path.join(root, n), { recursive: true, force: true }).catch(() => {});
    return dir;
  }

  // ---------- versões ----------
  async versions(key: string, signal?: AbortSignal): Promise<CloudVersion[]> {
    const link = (await this.links())[key], found = link && await this.record(link.id, signal);
    if (!found) throw new Error('Este jogo não está mais na nuvem.');
    return [found.game.atual, ...found.game.anteriores!].flatMap((v, i) => v ? [{ number: v.numero, when: Date.parse(v.quandoUtc) || 0, device: String(v.nomeAparelho).slice(0, 60), bytes: v.bytes, files: v.arquivos.length,
      current: i === 0, forever: !!v.paraSempre, reason: String(v.motivo ?? '') }] : []);
  }
  /** Traz uma versão antiga e a envia como nova, para valer em todos os aparelhos. */
  restore(key: string, number: unknown): Promise<Result> {
    return this.one(key, async () => {
      const link = (await this.links())[key], found = link && await this.record(link.id);
      const version = found && [found.game.atual, ...found.game.anteriores!].find(v => v?.numero === number);
      if (!version) throw new Error('Essa versão não existe mais.');
      if (await this.o.foreign(link.folder)) throw new Error('O GameModeSync cuida desta pasta. Volte a versão por ele.');
      const open = await this.o.running(key);
      if (open) throw new Error(`Feche ${open} antes.`);
      try {
        const here = await look(link.folder);
        await this.download(key, link, found.game, version, here, 'antes-de-voltar', false, true);
        if (version !== found.game.atual) await this.upload(key, link, found.game, found.tag, 'voltou-' + number, true, false);
        else await this.setBase(key, version.numero, (await look(link.folder)).files);
      } catch (err) { throw new Error(this.failure(err).detail); }
      return this.note(key, { status: 'synced', detail: `Voltou para a versão ${number}.` });
    });
  }
  async forever(key: string, number: unknown, on: boolean) {
    const link = (await this.links())[key], found = link && await this.record(link.id);
    const version = found && [found.game.atual, ...found.game.anteriores!].find(v => v?.numero === number);
    if (!version) throw new Error('Essa versão não existe mais.');
    if (on && [found.game.atual, ...found.game.anteriores!].filter(v => v?.paraSempre).length >= FOREVER) throw new Error('Dá para guardar até 20 versões para sempre.');
    version.paraSempre = on;
    try { await this.cloud().write(`jogos/${link.id}/jogo.json`, this.bytes(found.game), found.tag); } catch (err) { throw err instanceof CloudRace ? err : new Error(this.failure(err).detail); }
    return this.versions(key);
  }
}
const plain = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f™®©]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
export { plain };
