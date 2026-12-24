// Nuvem de saves do launcher (v1.7): conta, jogos, telas e os momentos certos de sincronizar.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setInterval, setTimeout } from 'node:timers';
import { look, overlap, type CloudFile } from './cloudFiles';
import { emulatorPlaces, expectedPlaces } from './cloudPlaces';
import { CloudOffline, DriveStore, FolderStore, GoogleLogin, googleKey, LoginExpired, type CloudStore, type GoogleKey } from './cloudStore';
import { AccountSync, type AccountSyncOptions } from './accountData';
import { CloudSync, plain, type Result } from './cloudSync';
import { SaveDatabase, type Places } from './ludusavi';
import type { Machine } from './saveLayouts';
import type { SteamCloud } from './steamCloud';
import type { Emulator } from '../shared/retro';
import type { CloudResult, CloudSwap, CloudAdopted, CloudAccount, CloudBadge, CloudChoice, CloudConnect, CloudFolder, CloudFolders, CloudNotice, CloudGame, CloudOption, CloudOverview, CloudPlan, CloudTest, CloudSlot, CloudStatus, CloudView } from '../shared/cloud';

/** Um jogo como a nuvem precisa dele. */
export interface CloudTarget { id: string; name: string; steam?: number; /** Pasta do jogo. */ dir?: string; emulator?: Emulator; note?: string }
export interface CloudServiceOptions {
  dir: string;
  /** Pasta de dados do GameModeSync deste PC. Só leitura. */
  syncApp: string;
  /** O programa ainda está neste PC? Aberto agora, no início do Windows ou no caminho escolhido no launcher. */
  syncAppHere: () => Promise<boolean>;
  /** Aberto agora. */
  syncAppOpen?: () => boolean;
  machine: Machine;
  places: Places;
  forbidden: () => string[];
  deviceName: string;
  embeddedKey: string;
  protect: (text: string) => Promise<string>;
  unprotect: (text: string) => Promise<string>;
  steam: SteamCloud;
  steamAccount: () => string | null;
  target: (id: string) => CloudTarget | null;
  targets: () => CloudTarget[];
  emulators: () => Emulator[];
  running: (key: string) => Promise<string | null>;
  auto: () => boolean;
  idle: () => boolean;
  openUrl: (url: string) => Promise<unknown>;
  notify: (n: CloudNotice) => void;
  changed: () => void;
  conflict: (id: string, key: string) => void;
  /** Dados do launcher na conta. */
  launcher: Omit<AccountSyncOptions, 'dir' | 'store' | 'deviceName' | 'changed'>;
  /** Testes: uma pasta no papel da nuvem. */
  fixture?: string;
  /** Abre o GameModeSync com um pedido de troca de pasta. */
  askSwap?(args: string[]): Promise<void>;
  /** Versão do GameModeSync que seria aberto. */
  syncVersion?(): Promise<string>;
  /** Espera pela resposta dele, em ms (testes). */
  swapWait?: number;
  database?: SaveDatabase;
}
/** `plain`: pasta inteira e perfil principal, sem ajustes que só o GameModeSync entende. */
interface SyncGame { id: string; folder: string; name: string; steam: number; when: number; plain: boolean; /** Como estava na última vez que ele sincronizou. */ base: { number: number; files: CloudFile[] } | null }
interface Account { key?: GoogleKey; token?: string; name?: string }
const ALERT = new Set<CloudStatus>(['conflict', 'strange', 'empty', 'error', 'gone']);
/** Pasta da nuvem com o nome do emulador e do mesmo tipo (saves ou save states). Na dúvida, nenhuma: a pessoa escolhe. */
export function matchPlace(emu: Pick<Emulator, 'name' | 'preset'>, slug: string, label: string, games: CloudGame[]): string | null {
  const words = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const name = words(`${emu.name} - ${label}`), exact = games.filter(g => words(g.name) === name);
  if (exact.length === 1) return exact[0].id;
  const names = [words(emu.name), words(emu.preset ?? '')].filter(n => n.length > 2), states = slug === 'states';
  const found = games.filter(g => {
    const n = words(g.name);
    if (!names.some(x => (' ' + n + ' ').includes(' ' + x + ' ') || n.replaceAll(' ', '').includes(x.replaceAll(' ', '')))) return false;
    if (/\b(save ?states?|states?|estados?)\b/.test(n) !== states) return false;
    // O Dolphin tem duas pastas de saves: sem o nome do console não dá para saber qual é.
    return !['gamecube', 'wii'].includes(slug) || (slug === 'wii' ? /\bwii\b/ : /\b(gamecube|gc)\b/).test(n);
  });
  return found.length === 1 ? found[0].id : null;
}
export const CONFLICT = 'Escolha qual save usar antes de jogar.';
/** Situações em que a pessoa precisa decidir antes de jogar. */
const ASK = new Set<CloudStatus>(['conflict', 'empty']);

export class CloudService {
  readonly sync: CloudSync;
  readonly launcher: AccountSync;
  readonly login: GoogleLogin;
  private readonly drive: CloudStore;
  private readonly file: string;
  private account?: Promise<Account>;
  private expired = false;
  private signing?: AbortController;
  private free: number | null = null;
  private tokens = new Map<string, { id: string; key: string; folder: string; at: number }>();
  private skip = new Set<string>();
  private foreign?: { at: number; games: SyncGame[]; gone: boolean };
  private placed = new Map<string, { at: number; found: ReturnType<typeof emulatorPlaces> }>();
  private steamIds = new Set<number>();
  private timer?: NodeJS.Timeout;
  private announce?: NodeJS.Timeout;
  private readonly database: SaveDatabase;

  constructor(private readonly o: CloudServiceOptions) {
    this.file = path.join(o.dir, 'conta.json');
    this.database = o.database ?? new SaveDatabase(path.join(o.dir, 'pastas.json'), o.fixture ? null : fetch);
    this.login = new GoogleLogin(async () => (await this.read()).key ?? googleKey(o.embeddedKey), {
      read: async () => (await this.read()).token ?? null,
      save: async token => { if (!token) this.expired = true; await this.save({ token: token ?? undefined }); this.touch(); },
    });
    this.drive = o.fixture ? new FolderStore(o.fixture) : new DriveStore(this.login);
    this.sync = new CloudSync({ file: path.join(o.dir, 'saves.json'), dir: o.dir, deviceName: o.deviceName, store: () => this.drive, running: o.running,
      foreign: async folder => (await this.syncGames()).some(g => overlap(g.folder, folder)), forbidden: o.forbidden, changed: () => this.touch() });
    this.launcher = new AccountSync({ ...o.launcher, dir: o.dir, store: () => this.drive, deviceName: o.deviceName, changed: () => this.touch() });
  }

  // ---------- conta ----------
  private read() {
    return this.account ??= (async (): Promise<Account> => {
      let text: string;
      try { text = await fs.readFile(this.file, 'utf8'); } catch { return {}; }
      try { const a = JSON.parse(await this.o.unprotect(text)) as Account; return { key: googleKey(a.key && { client_id: a.key.id, client_secret: a.key.secret }) ?? undefined, token: typeof a.token === 'string' ? a.token : undefined, name: typeof a.name === 'string' ? a.name.slice(0, 120) : undefined }; }
      catch { return {}; }
    })();
  }
  private async save(change: Partial<Account>) {
    const next = { ...await this.read(), ...change }, temp = this.file + '.tmp';
    await fs.mkdir(this.o.dir, { recursive: true });
    await fs.writeFile(temp, await this.o.protect(JSON.stringify(next)));
    await fs.rename(temp, this.file);
    this.account = Promise.resolve(next);
  }
  async state(): Promise<CloudAccount> {
    const a = await this.read(), ownKey = !!a.key;
    if (this.signing) return { state: 'signing-in', ownKey };
    if (a.token) return { state: 'connected', name: a.name, free: this.free, ownKey };
    if (!this.o.fixture && !a.key && !googleKey(this.o.embeddedKey)) return { state: 'no-key', ownKey };
    return { state: this.expired ? 'expired' : 'signed-out', ownKey };
  }
  private connected = async () => !!(await this.read()).token;
  /** Guarda a chave do projeto do Google, cifrada. O conteúdo nunca vai para a tela nem para o registro. */
  async useKey(file: string) {
    const stat = await fs.stat(file);
    const key = stat.size < 20_000 ? googleKey(await fs.readFile(file, 'utf8')) : null;
    if (!key) throw new Error('Esse arquivo não é a chave de aplicativo do Google (JSON do tipo "App para computador").');
    await this.save({ key });
    this.touch();
    return this.state();
  }
  async enter() {
    if (this.signing) throw new Error('O login já está aberto no navegador.');
    const cancel = this.signing = new AbortController();
    this.touch();
    try {
      if (this.o.fixture) await this.save({ token: 'teste', name: 'conta de teste' });
      else await this.login.enter(this.o.openUrl, AbortSignal.any([cancel.signal, AbortSignal.timeout(300_000)]));
      this.expired = false;
      this.sync.forget();
      await this.about();
    } finally { this.signing = undefined; this.touch(); }
    void this.cycle();
    return this.state();
  }
  cancelEnter() { this.signing?.abort(); }
  private async about() {
    if (!(this.drive instanceof DriveStore)) return;
    void this.drive.locate(AbortSignal.timeout(30_000)).then(() => this.touch(), () => {});
    try { const a = await this.drive.about(AbortSignal.timeout(15_000)); this.free = a.free; await this.save({ name: a.name }); } catch { /* só enfeite */ }
  }
  /** Sai da conta. Pastas, nuvem e jogos ligados ficam como estão. */
  async leave() {
    await this.save({ token: undefined, name: undefined });
    await this.login.leave();
    this.expired = false; this.free = null;
    this.sync.forget();
    this.touch();
    return this.state();
  }

  /** Avisa a tela uma vez, mesmo com várias mudanças juntas. */
  private touch() { this.announce ??= setTimeout(() => { this.announce = undefined; this.o.changed(); }, 60); }

  // ---------- GameModeSync deste PC ----------
  /** Só as pastas e os nomes. O arquivo também guarda senhas: nada mais sai daqui. */
  private async syncGames() { return (await this.syncApp()).games; }
  /** O arquivo dele continua no PC depois que o programa é apagado: só vale enquanto o programa existir, ou até a pessoa mandar o launcher assumir. */
  private async syncApp() {
    if (this.foreign && Date.now() - this.foreign.at < 15_000) return this.foreign;
    let games: SyncGame[] = [];
    try {
      const raw = JSON.parse((await fs.readFile(path.join(this.o.syncApp, 'estado.json'), 'utf8')).replace(/^\uFEFF/, ''));
      if (raw.provedor && Array.isArray(raw.jogos)) games = raw.jogos.flatMap((j: Record<string, unknown>) => typeof j?.pasta === 'string' && path.isAbsolute(j.pasta)
        ? [{ id: String(j.id ?? ''), plain: !j.mapa && j.ignorarStates !== true && (!j.principal || j.principal === j.id), folder: path.resolve(j.pasta), name: String(j.nomeConhecido ?? '').slice(0, 120), steam: Number(j.steamId) || 0, when: Date.parse(String(j.ultimaSyncUtc ?? '')) || 0,
          base: Number.isSafeInteger(j.baseNumero) && Array.isArray(j.baseArquivos) ? { number: j.baseNumero as number, files: (j.baseArquivos as CloudFile[]).filter(f => typeof f?.caminho === 'string' && typeof f.sha256 === 'string') } : null }] : []);
    } catch { /* não instalado */ }
    // Na dúvida, ele está aqui: dois programas na mesma pasta seria pior que um aviso a menos.
    const gone = !!games.length && !await this.o.syncAppHere().catch(() => true), mark = path.join(this.o.dir, 'assumido.json');
    const adopted = !!games.length && await fs.access(mark).then(() => true, () => false);
    // Voltou a ser usado: as pastas são dele de novo, e uma próxima saída pergunta outra vez.
    if (!gone && adopted) await fs.unlink(mark).catch(() => {});
    if (gone && adopted) games = [];
    return this.foreign = { at: Date.now(), games, gone: gone && !adopted };
  }

  /** Situação de cada pasta do GameModeSync. Com `check`, compara com a nuvem agora; nunca envia, baixa ou grava nada. */
  async folders(check = false): Promise<CloudFolders> {
    if (check) this.foreign = undefined;
    const { games, gone } = await this.syncApp(), online = check && await this.connected();
    const app = !games.length ? 'none' as const : gone ? 'gone' as const : this.o.syncAppOpen?.() ?? true ? 'open' as const : 'closed' as const;
    const signal = AbortSignal.timeout(45_000), folders: CloudFolder[] = Array(games.length);
    let next = 0, reached = online;
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (next < games.length) {
        const i = next++, g = games[i], id = createHash('sha256').update(g.id + '|' + g.folder).digest('hex').slice(0, 16);
        const last = g.when ? { status: 'unknown' as const, detail: 'Não comparei com a nuvem agora.' } : { status: 'upload' as const, detail: 'Está no GameModeSync, mas ainda não sincronizou neste PC.' };
        let name = g.name || path.basename(g.folder), found: Pick<CloudFolder, 'status' | 'detail'> = last;
        if (online && /^[\w-]{1,64}$/.test(g.id)) {
          if (!g.plain) found = { status: 'unknown', detail: 'Tem ajustes próprios: confira no GameModeSync.' };
          else try {
            const r = await this.sync.compare(g.id, g.folder, g.base, signal);
            name = g.name || r.name || name;
            found = { status: r.status, detail: r.detail };
          } catch (err) {
            if (err instanceof LoginExpired || err instanceof CloudOffline || signal.aborted) reached = false;
            else found = { status: 'error', detail: err instanceof Error ? err.message : 'Não consegui conferir.' };
          }
        }
        folders[i] = { id, name, at: g.when, ...found };
      }
    }));
    return { app, online: reached, folders: folders.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')) };
  }

  /** A pessoa mandou o launcher cuidar das pastas que eram do GameModeSync. Só liga o que é igual nos dois; diferença vira pergunta. */
  async adopt(): Promise<CloudAdopted> {
    if (!await this.connected()) throw new Error('Entre no Google primeiro.');
    this.foreign = undefined;
    const { games, gone } = await this.syncApp();
    if (!gone) throw new Error('O GameModeSync está neste PC e continua cuidando dos saves.');
    // Antes de mudar qualquer coisa: sem internet, nada acontece.
    const cloud = new Set((await this.sync.games('', AbortSignal.timeout(60_000))).map(g => g.id));
    await fs.mkdir(this.o.dir, { recursive: true });
    await fs.writeFile(path.join(this.o.dir, 'assumido.json'), JSON.stringify({ at: Date.now() }));
    this.foreign = undefined;
    const same = (a: string, b: string) => !path.relative(a.toLowerCase(), b.toLowerCase()), done = new Set<SyncGame>(), keys = new Set(Object.keys(await this.sync.links()));
    let linked = 0, review = 0;
    for (const t of this.o.targets()) {
      if (t.steam && this.steamIds.has(t.steam) || t.note) continue;
      for (const slot of (await this.slots(t)).slots) {
        if (keys.has(slot.key)) {
          // Já era do launcher de uma vez anterior: não falta nada.
          const folder = (await this.sync.links())[slot.key]?.folder;
          for (const x of games) if (folder && same(x.folder, folder)) done.add(x);
          continue;
        }
        const g = games.find(x => !done.has(x) && x.plain && cloud.has(x.id) && (slot.folder ? same(x.folder, slot.folder) : t.emulator ? false
          : t.steam && x.steam === t.steam || !!x.name && plain(x.name) === plain(t.name) || !!t.dir && overlap(x.folder, t.dir)));
        if (!g) continue;
        keys.add(slot.key);
        try {
          const r = await this.sync.connect(slot.key, g.name || t.name, g.folder, g.id, AbortSignal.timeout(10 * 60_000));
          done.add(g); linked++;
          if (ALERT.has(r.status)) review++;
        } catch { /* fica na lista do que falta */ }
      }
    }
    this.touch();
    return { linked, review, left: games.filter(g => !done.has(g)).map(g => g.name || path.basename(g.folder)) };
  }

  // ---------- jogos ----------
  private emulator(emu: Emulator) {
    const saved = this.placed.get(emu.id);
    if (saved && Date.now() - saved.at < 30_000) return saved.found;
    const found = (async () => {
      const [auto, own] = [await emulatorPlaces(emu, this.o.machine), await this.manual()];
      const places = expectedPlaces(emu).flatMap(p => { const folder = own[`emu:${emu.id}:${p.slug}`]; return folder && !auto.places.some(a => a.slug === p.slug) ? [{ ...p, folder }] : []; });
      return places.length ? { places: [...auto.places, ...places] } : auto;
    })();
    this.placed.set(emu.id, { at: Date.now(), found });
    return found;
  }
  /** Pastas que a pessoa mostrou porque o launcher não achou. */
  private async manual(): Promise<Record<string, string>> {
    try {
      const raw = JSON.parse(await fs.readFile(path.join(this.o.dir, 'pastas-escolhidas.json'), 'utf8')) as Record<string, unknown>;
      return Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => /^emu:.+:\w+$/.test(e[0]) && typeof e[1] === 'string' && path.isAbsolute(e[1])));
    } catch { return {}; }
  }
  async place(id: unknown, slug: unknown, folder: string) {
    const emu = this.o.emulators().find(e => e.id === id);
    if (!emu || !expectedPlaces(emu).some(p => p.slug === slug)) throw new Error('Pasta inválida.');
    const key = `emu:${emu.id}:${slug}`, problem = await this.sync.problem(folder, key);
    // Uma pasta do GameModeSync também serve: ela só aparece como já cuidada.
    if (problem && !(await this.syncGames()).some(g => overlap(g.folder, folder))) throw new Error(problem);
    const file = path.join(this.o.dir, 'pastas-escolhidas.json'), temp = file + '.tmp';
    await fs.mkdir(this.o.dir, { recursive: true });
    await fs.writeFile(temp, JSON.stringify({ ...await this.manual(), [key]: path.resolve(folder) }));
    await fs.rename(temp, file);
    this.placed.delete(emu.id);
    this.touch();
  }

  /** Teste de integridade: confere os saves deste PC e a cópia da nuvem. Nunca envia, baixa por cima nem apaga nada. */
  async test(id: unknown): Promise<CloudTest> {
    const t = this.find(id), account = this.o.steamAccount(), lines: CloudTest['lines'] = [], signal = AbortSignal.timeout(5 * 60_000);
    const add = (tone: CloudTest['tone'], text: string) => { lines.push({ tone, text: text[0].toUpperCase() + text.slice(1) }); };
    const some = (names: string[]) => names.slice(0, 3).map(n => path.basename(n)).join(', ') + (names.length > 3 ? ` e mais ${names.length - 3}` : '');
    const inSteam = !!t.steam && !!(await this.o.steam.supported([t.steam], account))?.has(t.steam);
    if (t.steam) await this.refreshSteam().catch(() => {});
    if (t.steam && inSteam) {
      const state = await this.o.steam.state(t.steam, account), p = this.o.places;
      add('ok', 'Este jogo usa a nuvem da Steam.');
      if (state === 'off') add('alert', 'A nuvem deste jogo está desligada na Steam. Ligue nas propriedades do jogo, dentro da Steam.');
      else if (state === 'conflict') add('alert', 'A Steam encontrou dois saves diferentes. Ao abrir o jogo ela pergunta qual usar.');
      else if (state === 'pending') add('wait', 'A Steam ainda tem mudanças para sincronizar. Ela termina quando o jogo é aberto ou fechado.');
      else if (state === 'synced') add('ok', 'A última sincronização da Steam terminou bem.');
      const c = await this.o.steam.integrity(t.steam, account, { 1: t.dir, 2: p.documents, 3: p.local, 4: p.roaming, 12: path.join(path.dirname(p.local), 'LocalLow') }, signal);
      if (!c?.total) add('wait', 'A Steam não deixou uma lista de arquivos neste PC, então não dá para comparar um por um.');
      else {
        if (c.same) add('ok', `${c.same} de ${c.total} arquivos iguais aos que a Steam guardou.`);
        if (c.changed.length) add('wait', `${c.changed.length} mudaram depois da última sincronização: ${some(c.changed)}. A Steam envia ao abrir ou fechar o jogo.`);
        if (c.missing.length) add('alert', `${c.missing.length} não estão mais neste PC: ${some(c.missing)}. Abra o jogo pela Steam para ela trazer de volta.`);
        if (c.waiting) add('wait', `${c.waiting} ainda não foram confirmados pela Steam.`);
        if (c.unknown) add('wait', `${c.unknown} ficam em uma pasta que o launcher não consegue conferir.`);
      }
    } else {
      if (t.steam) add('wait', 'A Steam não oferece nuvem para este jogo. Alguns guardam o progresso na conta do próprio jogo (Xbox, Ubisoft, Rockstar), e isso o launcher não consegue ver.');
      const { slots, note } = t.note ? { slots: [], note: t.note } : await this.slots(t);
      if (!slots.length) add('wait', note ?? 'Ainda não encontrei a pasta de saves.');
      const online = await this.connected();
      let linked = 0;
      for (const s of slots) {
        const now = await this.slot(t, s), name = slots.length > 1 ? `${s.label}: ` : '';
        if (now.owner === 'none') { add('wait', name + 'ainda fora da nuvem. Dá para ligar no painel Nuvem de saves.'); continue; }
        linked++;
        if (!online) { add('wait', name + 'entre no Google para conferir com a nuvem.'); continue; }
        const link = (await this.sync.links())[s.key], other = now.owner === 'sync-app' ? (await this.syncGames()).find(g => now.folder && overlap(g.folder, now.folder)) : undefined;
        const cloudId = link?.id ?? other?.id, folder = link?.folder ?? other?.folder, base = link ? link.base : other?.base ?? null;
        if (now.owner === 'sync-app') add('ok', name + 'o GameModeSync deste PC cuida destes saves.');
        if (!cloudId || !/^[\w-]{1,64}$/.test(cloudId) || !folder) { add('wait', name + 'ainda não subiu para a nuvem.'); continue; }
        try {
          const copy = await this.sync.verify(cloudId, signal);
          if (!copy) { add('alert', name + 'não há nenhuma cópia deste save na nuvem.'); continue; }
          add('ok', `${name}a cópia da nuvem está inteira: ${copy.files} ${copy.files === 1 ? 'arquivo conferido' : 'arquivos conferidos'}.`);
          if (other && !other.plain) { add('wait', name + 'esta pasta tem ajustes próprios. Compare pelo GameModeSync.'); continue; }
          const r = await this.sync.compare(cloudId, folder, base, signal);
          add(r.status === 'synced' ? 'ok' : ASK.has(r.status) || ALERT.has(r.status) ? 'alert' : 'wait', name + (r.status === 'synced' ? 'o save deste PC é igual ao da nuvem.' : r.detail));
        } catch (err) {
          if (signal.aborted) throw new Error('A conferência demorou demais. Tente de novo com uma internet melhor.');
          add('alert', name + (err instanceof CloudOffline ? 'sem internet para conferir agora.' : err instanceof LoginExpired ? 'o login do Google venceu. Entre de novo.' : err instanceof Error ? err.message : 'não consegui conferir.'));
        }
      }
      if (!linked && t.steam) return { tone: 'wait', title: 'Este jogo ainda não está em nenhuma nuvem', lines };
    }
    const tone = lines.some(l => l.tone === 'alert') ? 'alert' : lines.some(l => l.tone === 'wait') ? 'wait' : 'ok';
    return { tone, title: { ok: 'Tudo certo com os saves', wait: 'Confira os avisos', alert: 'Os saves precisam de atenção' }[tone], lines };
  }

  private async slots(t: CloudTarget): Promise<{ slots: { key: string; label: string; folder?: string }[]; note?: string }> {
    if (!t.emulator) return { slots: [{ key: t.id, label: 'Saves' }] };
    const { places, note } = await this.emulator(t.emulator), prefix = `emu:${t.emulator.id}:`;
    const slots = places.map(p => ({ key: prefix + p.slug, label: p.label, folder: p.folder }));
    return { slots, note };
  }
  private async slot(t: CloudTarget, s: { key: string; label: string; folder?: string }): Promise<CloudSlot> {
    const link = (await this.sync.links())[s.key], { games: other, gone } = await this.syncApp();
    const folder = link?.folder ?? s.folder, same = this.theirs(t, folder, other);
    const base = { key: s.key, label: s.label, folder: folder ?? same?.folder, busy: this.sync.busy(s.key) };
    if (same && gone) return { ...base, owner: 'sync-app', abandoned: true, status: 'unknown', at: same.when, name: same.name,
      detail: 'O GameModeSync cuidava destes saves, mas não está mais neste PC. Agora ninguém está enviando.' };
    if (same) return { ...base, owner: 'sync-app', status: same.when ? 'synced' : 'unknown', detail: same.when ? 'O GameModeSync deste PC cuida destes saves.' : 'Está no GameModeSync, mas ainda não sincronizou neste PC.', at: same.when, name: same.name };
    if (!link) return { ...base, owner: 'none', status: 'unknown', detail: '', at: 0 };
    return { ...base, owner: 'launcher', ...this.sync.result(s.key), at: link.at, name: link.name };
  }
  /** O jogo do GameModeSync que cuida destes saves. */
  private theirs(t: CloudTarget, folder: string | undefined, list: SyncGame[]) {
    return folder ? list.find(g => overlap(g.folder, folder)) : t.emulator ? undefined
      : list.find(g => t.steam && g.steam === t.steam || !!g.name && plain(g.name) === plain(t.name) || !!t.dir && overlap(g.folder, t.dir));
  }
  private find(id: unknown) {
    const emu = typeof id === 'string' && id.startsWith('emu:') ? this.o.emulators().find(e => 'emu:' + e.id === id) : undefined;
    const t = emu ? { id: id as string, name: emu.name, emulator: emu } : typeof id === 'string' && id.length < 300 ? this.o.target(id) : null;
    if (!t) throw new Error('Jogo inválido.');
    return t;
  }

  async refreshSteam() {
    const ids = this.o.targets().flatMap(t => t.steam && !t.emulator ? [t.steam] : []);
    const found = await this.o.steam.supported(ids, this.o.steamAccount());
    if (!found || found.size === this.steamIds.size && [...found].every(id => this.steamIds.has(id))) return;
    this.steamIds = found;
    this.touch();
  }

  async view(id: unknown, check = false): Promise<CloudView> {
    const t = this.find(id), account = await this.state();
    if (t.steam && (this.steamIds.has(t.steam) || (await this.o.steam.supported([t.steam], this.o.steamAccount()))?.has(t.steam)))
      return { id: t.id, kind: 'steam', steam: await this.o.steam.state(t.steam, this.o.steamAccount()), slots: [], account };
    if (t.note) return { id: t.id, kind: 'unavailable', slots: [], note: t.note, account };
    const { slots, note } = await this.slots(t);
    if (!slots.length) return { id: t.id, kind: 'unavailable', slots: [], note, account };
    const list = await Promise.all(slots.map(s => this.slot(t, s)));
    if (check && account.state === 'connected') for (const s of list) if (s.owner === 'launcher' && !s.busy) void this.sync.check(s.key, AbortSignal.timeout(20_000)).catch(() => {});
    return { id: t.id, kind: 'slots', slots: list, note, account };
  }

  /** Selo de cada jogo, para as capas. */
  async badges(): Promise<Record<string, CloudBadge>> {
    const links = await this.sync.links(), out: Record<string, CloudBadge> = {}, emus = new Map<string, CloudBadge | undefined>();
    const of = (slots: CloudSlot[]): CloudBadge | undefined => {
      const on = slots.filter(s => s.owner !== 'none');
      if (!on.length) return undefined;
      if (on.some(s => s.owner === 'launcher' && ALERT.has(s.status) || s.abandoned)) return 'alert';
      // O selo fala dos saves; os save states só decidem quando são a única pasta ligada.
      const main = on.filter(s => !s.key.endsWith(':states'));
      return (main.length ? main : on).some(s => s.owner === 'sync-app' && s.status === 'unknown') ? 'waiting' : 'synced';
    };
    for (const t of this.o.targets()) {
      if (t.steam && this.steamIds.has(t.steam)) { out[t.id] = 'steam'; continue; }
      let badge: CloudBadge | undefined;
      if (t.emulator) {
        if (!emus.has(t.emulator.id)) emus.set(t.emulator.id, of(await Promise.all((await this.slots(t)).slots.map(s => this.slot(t, s)))));
        badge = emus.get(t.emulator.id);
      } else if (links[t.id] || (await this.syncGames()).length) badge = of([await this.slot(t, { key: t.id, label: '' })]);
      if (badge) out[t.id] = badge;
    }
    return out;
  }
  async overview(): Promise<CloudOverview> {
    const links = await this.sync.links();
    const drive = this.drive instanceof DriveStore ? this.drive : null;
    return { account: await this.state(), syncApp: (await this.syncGames()).length, syncGone: (await this.syncApp()).gone, launcher: await this.launcher.view(), folder: drive ? drive.place : 'GameModeSync', waiting: drive?.waiting ?? [],
      entries: Object.entries(links).map(([key, l]) => ({ key, name: l.name, ...this.sync.result(key), at: l.at, busy: this.sync.busy(key) })).map(({ key, name, status, detail, busy, at, local, cloud }) => ({ key, name, status, detail, busy, at, local, cloud }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')) };
  }

  // ---------- ligar um jogo ----------
  private async option(id: string, key: string, folder: string, from: CloudOption['from']): Promise<CloudOption> {
    const problem = await this.sync.problem(folder, key), here = problem ? null : await look(folder, false), token = randomUUID();
    this.tokens.set(token, { id, key, folder, at: Date.now() });
    return { token, path: folder, from, files: here?.files.length ?? 0, bytes: here?.bytes ?? 0, newest: here?.newest ?? 0, problem: problem ?? here?.error };
  }
  private async pick(id: unknown, key: unknown) {
    const t = this.find(id), slot = (await this.slots(t)).slots.find(s => s.key === key);
    if (!slot) throw new Error('Pasta inválida.');
    if (t.steam && this.steamIds.has(t.steam)) throw new Error('Este jogo já usa a nuvem da Steam.');
    return { t, slot };
  }
  async options(id: unknown, key: unknown): Promise<CloudConnect> {
    const { t, slot } = await this.pick(id, key);
    for (const [token, x] of this.tokens) if (Date.now() - x.at > 600_000) this.tokens.delete(token);
    const name = t.emulator ? `${t.emulator.name} - ${slot.label}` : t.name;
    const games = this.sync.games(name, AbortSignal.timeout(30_000));
    games.catch(() => {});
    let options: CloudOption[], note: string | undefined;
    if (slot.folder) options = [await this.option(t.id, slot.key, slot.folder, 'emulator')];
    else {
      const known = await this.database.ready();
      options = await Promise.all((await this.database.folders({ name: t.name, steam: t.steam ?? 0, dir: t.dir }, this.o.places)).map(f => this.option(t.id, slot.key, f, 'database')));
      if (!options.length) note = known ? 'Não conheço a pasta deste jogo. Escolha a pasta onde ele guarda os saves.' : 'Não consegui consultar o banco de pastas. Escolha a pasta de saves do jogo.';
    }
    return { name, options, games: await games, note };
  }
  /** Robô dos emuladores: tudo o que dá para ligar de uma vez. Só lê; ligar continua sendo `connect`, um por um. */
  async plan(only?: unknown): Promise<CloudPlan> {
    const wanted = Array.isArray(only) ? new Set(only.filter(x => typeof x === 'string')) : null, account = await this.state();
    const out: CloudPlan = { account, places: [], games: [], done: [], missing: [], notes: [] };
    for (const [token, x] of this.tokens) if (Date.now() - x.at > 600_000) this.tokens.delete(token);
    const found: { emu: Emulator; key: string; slug: string; label: string; folder: string }[] = [], seen: string[] = [];
    for (const emu of this.o.emulators()) {
      if (wanted && !wanted.has(emu.id)) continue;
      this.placed.delete(emu.id); // a pasta pode ter nascido agora
      const t: CloudTarget = { id: 'emu:' + emu.id, name: emu.name, emulator: emu }, { slots, note } = await this.slots(t);
      for (const p of expectedPlaces(emu)) if (!slots.some(s => s.key === `emu:${emu.id}:${p.slug}`)) out.missing.push({ id: emu.id, emulator: emu.name, ...p });
      if (!slots.length) { if (note) out.notes.push({ emulator: emu.name, text: note }); continue; }
      for (const s of slots) {
        const now = await this.slot(t, s);
        if (now.owner !== 'none') out.done.push({ emulator: emu.name, label: s.label, by: now.owner, key: s.key, name: now.name ?? '', folder: now.folder ?? '' });
        // Dois cadastros do mesmo emulador usam a mesma pasta: aparece uma vez.
        else if (!seen.includes(s.folder!.toLowerCase())) { seen.push(s.folder!.toLowerCase()); found.push({ emu, key: s.key, slug: s.key.split(':').pop()!, label: s.label, folder: s.folder! }); }
      }
    }
    if (account.state !== 'connected' || !found.length) return { ...out, places: found.map(f => ({ token: '', key: f.key, emulator: f.emu.name, label: f.label, path: f.folder, files: 0, bytes: 0, newest: 0, match: null })) };
    // O que o GameModeSync deste PC já usa com outra pasta não pode ser ligado a uma segunda.
    const taken = new Set((await this.syncGames()).map(g => g.id));
    out.games = (await this.sync.games('', AbortSignal.timeout(30_000))).filter(g => !taken.has(g.id));
    const used = new Set<string>();
    for (const f of found) {
      const o = await this.option('emu:' + f.emu.id, f.key, f.folder, 'emulator'), match = matchPlace(f.emu, f.slug, f.label, out.games.filter(g => !used.has(g.id)));
      if (match) used.add(match);
      out.places.push({ token: o.token, key: f.key, emulator: f.emu.name, label: f.label, path: o.path, files: o.files, bytes: o.bytes, newest: o.newest, problem: o.problem, match });
    }
    return out;
  }
  async picked(id: unknown, key: unknown, folder: string) { const { t, slot } = await this.pick(id, key); return this.option(t.id, slot.key, folder, 'picked'); }
  async connect(token: unknown, cloudId: unknown) {
    const x = typeof token === 'string' ? this.tokens.get(token) : undefined;
    if (!x || Date.now() - x.at > 600_000) throw new Error('Essa escolha expirou. Abra de novo.');
    if (cloudId !== null && (typeof cloudId !== 'string' || !/^[\w-]{1,64}$/.test(cloudId))) throw new Error('Jogo da nuvem inválido.');
    const { t, slot } = await this.pick(x.id, x.key);
    this.tokens.delete(token as string);
    return this.sync.connect(slot.key, t.emulator ? `${t.emulator.name} - ${slot.label}` : t.name, x.folder, cloudId as string | null);
  }
  private async linked(key: unknown) {
    if (typeof key !== 'string' || !Object.hasOwn(await this.sync.links(), key)) throw new Error('Este jogo não está na nuvem.');
    return key;
  }
  /** Pastas da nuvem para onde estes saves podem ir: nenhuma que já esteja em uso neste PC. */
  async swapOptions(key: unknown): Promise<CloudSwap> {
    const { theirs, ...swap } = await this.swapping(key);
    return swap;
  }
  private async swapping(key: unknown): Promise<CloudSwap & { theirs?: SyncGame }> {
    if (typeof key !== 'string' || key.length > 400) throw new Error('Pasta inválida.');
    this.foreign = undefined;
    const [, id] = /^emu:(.+):\w+$/.exec(key) ?? [], t = this.find(id ? 'emu:' + id : key), s = (await this.slots(t)).slots.find(x => x.key === key);
    if (!s) throw new Error('Pasta inválida.');
    const link = (await this.sync.links())[key], { games: list, gone } = await this.syncApp(), theirs = gone ? undefined : this.theirs(t, s.folder ?? link?.folder, list);
    if (!theirs) { await this.linked(key); await this.align(key); }
    const name = theirs ? theirs.name : link.name, base = t.emulator ? `${t.name} - ${s.label}` : t.name;
    if (theirs && (!/^[\w-]{6,64}$/.test(theirs.id) || !this.o.askSwap || !await this.swapReady() || !await this.connected())) return { name, fresh: base, games: [], direct: false, theirs };
    const taken = new Set(list.map(g => g.id)), games = (await this.sync.games(base, AbortSignal.timeout(30_000))).filter(g => !taken.has(g.id));
    // Dois nomes iguais na lista confundem, e o GameModeSync nem aceita.
    const used = new Set([name, ...games.map(g => g.name), ...list.map(g => g.name)].map(n => n.trim().toLowerCase()));
    let fresh = base.trim().slice(0, 76);
    for (let n = 2; used.has(fresh.toLowerCase()) && n < 100; n++) fresh = base.trim().slice(0, 76) + ' ' + n;
    return { name, fresh, games, direct: true, theirs };
  }
  /** O aviso dele continua na pasta se a pessoa voltar para uma versão antiga: a do programa também precisa aceitar (0.16.2). */
  private async swapReady() {
    try {
      const [a, b, c] = (await this.o.syncVersion?.() ?? '').split('.').map(n => parseInt(n, 10) || 0);
      if (!(a > 0 || b > 16 || b === 16 && c >= 2)) return false;
      return Number(JSON.parse(await fs.readFile(path.join(this.o.syncApp, 'recursos.json'), 'utf8')).trocarPasta) >= 1;
    } catch { return false; }
  }
  private asking = false;
  async swap(key: unknown, cloudId: unknown): Promise<CloudResult> {
    const { fresh, games, direct, theirs } = await this.swapping(key);
    if (!direct) throw new Error('Troque esta pasta pelo GameModeSync.');
    if (cloudId !== null && !games.some(g => g.id === cloudId)) throw new Error('Essa pasta da nuvem não está livre.');
    if (!theirs) return this.sync.swap(key as string, fresh, cloudId as string | null);
    const open = await this.o.running(key as string);
    if (open) throw new Error(`Feche ${open} antes de trocar.`);
    if (this.asking) throw new Error('Já há uma troca em andamento.');
    this.asking = true;
    try {
      // Quem troca é ele: o launcher faz o pedido e só lê a resposta.
      const code = randomUUID().replace(/-/g, ''), file = path.join(this.o.syncApp, 'respostas', `troca-${code}.json`);
      await this.o.askSwap!(['--trocar-pasta', theirs.id, ...(cloudId === null ? ['--nova', fresh] : [cloudId as string]), '--pedido', code]);
      for (const end = Date.now() + (this.o.swapWait ?? 180_000); Date.now() < end; await new Promise(r => setTimeout(r, 250))) {
        let r: { pedido?: unknown; situacao?: unknown; texto?: unknown };
        try { r = JSON.parse(await fs.readFile(file, 'utf8')); } catch { continue; }
        const text = typeof r.texto === 'string' && r.texto ? r.texto.replace(/[\x00-\x1f]+/g, ' ').slice(0, 400) : 'O GameModeSync não explicou o motivo.';
        if (r.pedido !== code || r.situacao !== 'ok' && r.situacao !== 'conflito') throw new Error(text);
        return { status: r.situacao === 'ok' ? 'synced' : 'conflict', detail: text };
      }
      throw new Error('O GameModeSync não respondeu. Abra ele e confira em qual pasta os saves ficaram.');
    } finally { this.asking = false; this.foreign = undefined; this.sync.stale(); this.touch(); }
  }
  async disconnect(key: unknown) { await this.sync.disconnect(await this.linked(key)); }
  async run(key: unknown, choice: unknown) {
    if (choice !== null && choice !== 'local' && choice !== 'cloud') throw new Error('Escolha inválida.');
    const k = await this.linked(key);
    if (!await this.align(k)) throw new Error('O GameModeSync deste PC cuida destes saves.');
    return this.sync.sync(k, choice as CloudChoice | null);
  }
  async versions(key: unknown) { return this.sync.versions(await this.linked(key), AbortSignal.timeout(20_000)); }
  async restore(key: unknown, number: unknown) { return this.sync.restore(await this.linked(key), number); }
  async forever(key: unknown, number: unknown, on: unknown) { return this.sync.forever(await this.linked(key), number, on === true); }
  /** Pasta para "Abrir pasta": a dos saves ou a das cópias guardadas neste PC. */
  async folder(key: unknown, copies: unknown) {
    const k = await this.linked(key), dir = copies === true ? this.sync.copies(k) : (await this.sync.links())[k].folder;
    if (copies === true) await fs.mkdir(dir, { recursive: true });
    return dir;
  }

  /** Segue a pasta que o emulador usa hoje. false = o GameModeSync cuida dela. */
  private async align(key: string) {
    const link = (await this.sync.links())[key], [, id, slug] = /^emu:(.+):(\w+)$/.exec(key) ?? [];
    if (!link) return false;
    const emu = id && this.o.emulators().find(e => e.id === id), now = emu && (await this.emulator(emu)).places.find(p => p.slug === slug)?.folder;
    if (now && path.relative(now.toLowerCase(), link.folder.toLowerCase())) await this.sync.relocate(key, now);
    const folder = (await this.sync.links())[key].folder;
    return !(await this.syncGames()).some(g => overlap(g.folder, folder));
  }

  // ---------- momentos de sincronizar ----------
  private async mine(id: string, emulator?: Emulator) {
    const t = this.o.target(id);
    if (!t) return [];
    const links = await this.sync.links(), at = emulator ?? t.emulator, prefix = at ? `emu:${at.id}:` : '';
    return Object.keys(links).filter(k => at ? k.startsWith(prefix) : k === id);
  }
  /** Antes de abrir: traz o save mais novo. Nunca impede de jogar sem internet; só um conflito pede decisão. */
  async before(id: string, emulator?: Emulator) {
    if (!this.o.auto() || !await this.connected()) return;
    for (const key of await this.mine(id, emulator)) {
      if (!await this.align(key)) continue;
      let result: Result = await this.sync.check(key, AbortSignal.timeout(8_000));
      if (result.status === 'download' || result.status === 'merge') {
        this.o.notify({ text: 'Baixando o save da nuvem…', tone: 'info' });
        result = await this.sync.sync(key, null, { auto: true, incoming: true, signal: AbortSignal.timeout(90_000) });
      }
      if (ASK.has(result.status) && !this.skip.delete(key)) { this.o.conflict(id, key); throw new Error(CONFLICT); }
    }
  }
  async skipOnce(key: unknown) { this.skip.add(await this.linked(key)); }
  /** Depois de fechar: envia o que mudou. */
  async after(id: string, emulator?: Emulator) {
    if (!this.o.auto() || !await this.connected()) return;
    for (const key of await this.mine(id, emulator)) {
      if (!await this.align(key)) continue;
      const r = await this.sync.sync(key, null, { auto: true });
      if (r.status === 'synced') { if (r.detail === 'Enviado para a nuvem.') this.o.notify({ text: 'Save enviado para a nuvem.', tone: 'ok' }); }
      else if (ALERT.has(r.status)) this.o.notify({ text: 'Nuvem: ' + r.detail, tone: 'warn' });
      else if (r.status === 'offline') this.o.notify({ text: 'Sem internet: o save vai para a nuvem depois.', tone: 'warn' });
    }
    await this.launcher.run(true);
  }
  /** Tudo o que está ligado, sem avisos. */
  async cycle(manual = false) {
    if (!await this.connected() || !manual && (!this.o.auto() || !this.o.idle())) return;
    await this.launcher.run(manual);
    for (const key of Object.keys(await this.sync.links())) {
      if (!manual && !this.o.idle()) return;
      if (!await this.align(key).catch(() => false)) continue;
      const r = await this.sync.sync(key, null, { auto: true }).catch(() => null);
      if (r?.status === 'offline') return;
    }
  }
  /** Liga, desliga ou confere os dados do launcher na conta. */
  async keepLauncher(on: unknown) {
    if (!await this.connected()) throw new Error('Entre no Google primeiro.');
    if (typeof on === 'boolean') await this.launcher.turn(on); else await this.launcher.run(true);
    return this.overview();
  }
  start() {
    // Com folga para o Windows terminar de abrir os programas dele.
    setTimeout(() => void this.syncApp().then(s => { if (s.gone) this.o.notify({ text: 'O GameModeSync não está mais neste PC e os saves dele pararam de ir para a nuvem. Veja em Configurações, Nuvem.', tone: 'warn' }); }).catch(() => {}), 60_000).unref();
    void this.refreshSteam().catch(() => {});
    void this.connected().then(on => on ? this.about() : undefined).then(() => this.cycle()).catch(() => {});
    this.timer = setInterval(() => void this.cycle().catch(() => {}), 5 * 60_000);
    this.timer.unref();
  }
  stop() { clearInterval(this.timer); this.signing?.abort(); }
}
export { LoginExpired };
