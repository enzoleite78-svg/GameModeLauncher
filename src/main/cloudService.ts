// Nuvem de saves do launcher (v1.7): conta, jogos, telas e os momentos certos de sincronizar.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setInterval, setTimeout } from 'node:timers';
import { look, overlap, swapIn, within, type CloudFile } from './cloudFiles';
import { emulatorPlaces, expectedPlaces, hasGames, installed, knownEmulator, type EmulatorPlace, type FoundPlaces } from './cloudPlaces';
import { CloudOffline, DriveStore, FolderStore, GoogleLogin, googleKey, LoginExpired, type CloudStore, type GoogleKey } from './cloudStore';
import { AccountSync, type AccountSyncOptions } from './accountData';
import { CloudSync, sameName, type Care, type Link, type Result } from './cloudSync';
import { holdsXbox, SaveDatabase, xboxSave, type Places } from './ludusavi';
import type { Machine } from './saveLayouts';
import type { SteamCloud } from './steamCloud';
import type { Emulator } from '../shared/retro';
import type { CloudResult, CloudSwap, CloudAdopted, CloudAccount, CloudBadge, CloudChoice, CloudConnect, CloudFolder, CloudFolders, CloudNotice, CloudGame, CloudOption, CloudOverview, CloudPlan, CloudTest, CloudSlot, CloudStatus, CloudSyncApp, CloudView } from '../shared/cloud';

/** Um jogo como a nuvem precisa dele. */
export interface CloudTarget { id: string; name: string; steam?: number; /** Pasta do jogo. */ dir?: string; /** Programa do jogo. */ exe?: string; emulator?: Emulator; note?: string }
export interface CloudServiceOptions {
  /** Espera entre as duas leituras da configuração do emulador. Menor nos testes. */
  settle?: number;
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
  /** Quanto esperar a Steam terminar depois que o jogo fecha, em ms (testes). */
  steamWait?: number;
  database?: SaveDatabase;
}
/** `plain`: pasta inteira e perfil principal, sem ajustes que só o GameModeSync entende. */
interface SyncGame { id: string; folder: string; name: string; steam: number; when: number; plain: boolean; /** Como estava na última vez que ele sincronizou. */ base: { number: number; files: CloudFile[] } | null }
interface Account { key?: GoogleKey; token?: string; name?: string }
const same = (a: string, b: string) => !path.relative(a.toLowerCase(), b.toLowerCase());
/** O mesmo lugar escrito de outro jeito: atalho no caminho, nome curto do Windows, unidade mapeada. */
const real = async (p: string): Promise<string> => {
  const full = path.resolve(p), up = path.dirname(full);
  // O que ainda não existe (ou sumiu) é resolvido pela parte que existe.
  return fs.realpath(full).catch(async () => up === full ? full : path.join(await real(up), path.basename(full)));
};
/** `dir` é `up` ou fica dentro dela. */
const under = (up: string, dir: string) => { const rel = path.relative(up.toLowerCase(), dir.toLowerCase()); return !/^\.\.(?:[\\/]|$)/.test(rel) && !path.isAbsolute(rel); };
/** Lugar que o emulador informa para estes saves. */
const informed = (found: FoundPlaces, slug: string) => (found.places.find(p => p.slug === slug) ?? found.pending?.find(p => p.slug === slug))?.folder ?? (found.beside?.includes(slug) ? 'beside' : undefined);
const ELSEWHERE = 'O emulador passou a usar outra pasta. A nuvem parou aqui para não misturar saves: ligue de novo com a pasta certa.';
const UNSURE = 'Ainda estou conferindo qual pasta este emulador usa. Tente de novo daqui a pouco.';
const MIXED = 'A pasta ligada também tem o emulador ou os jogos, que não podem ir para a nuvem. Ligue de novo só com a pasta dos saves.';
const ALERT = new Set<CloudStatus>(['conflict', 'strange', 'empty', 'error', 'gone']);
/** Pasta da nuvem com o nome do emulador e do mesmo tipo (saves ou save states). Na dúvida, nenhuma: a pessoa escolhe. */
export function matchPlace(emu: Pick<Emulator, 'name' | 'preset'>, slug: string, label: string, games: CloudGame[]): string | null {
  const words = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();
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
const XBOX = 'Este save é da conta do Xbox, que já tem a nuvem dela. O launcher não mexe nele.';
const STEAM_CONFLICT = 'A Steam achou dois saves diferentes deste jogo. Abra ele pela Steam e escolha lá primeiro. Nada foi enviado ao Drive. Se você já escolheu, feche e abra a Steam e tente de novo.';
const OTHER_FOLDER = 'Este jogo está ligado à pasta de outra conta da Steam. O save da conta em uso não está no Drive. Para guardar o dela, tire este da nuvem e ligue de novo.';
const OTHER_ACCOUNT = 'A conta da Steam em uso não é a mesma de quando este jogo foi ligado. O save deste PC pode ser de outra pessoa. Nada foi enviado: escolha qual fica.';
const NO_ACCOUNT = 'Não sei qual conta da Steam está em uso, então não dá para saber de quem é o save deste PC. Nada foi enviado: escolha qual fica.';
const STEAM_OFF = 'O Drive tem um save mais novo, mas a nuvem da Steam está desligada para este jogo e ninguém vai trazê-lo sozinho.';
const STEAM_UNSURE = 'Não consegui confirmar se a Steam terminou de sincronizar este jogo. Se ela ainda tiver algo para enviar, pode perguntar qual save usar. O save deste PC vai para Cópias neste PC.';
/** O aviso de que o jogo fechou chega 3 s depois. */
const CLOSE = 3000;
const STEAM_FIRST = 'Abra o jogo uma vez pela Steam e feche. Quando ela terminar de sincronizar, dá para trazer a cópia do Drive.';
export const CONFLICT = 'Escolha qual save usar antes de jogar.';
/** Situações em que a pessoa precisa decidir antes de jogar. */
const ASK = new Set<CloudStatus>(['conflict', 'empty']);

function unused(base: string, names: string[]) {
  const used = new Set(names.map(n => n.trim().toLowerCase())), short = base.trim().slice(0, 76);
  let fresh = short;
  for (let n = 2; used.has(fresh.toLowerCase()) && n < 100; n++) fresh = short + ' ' + n;
  return fresh;
}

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
  /** Jogos já perguntados à Steam: os que não estão em `steamIds` não têm nuvem dela. */
  private steamAsked = new Set<number>();
  /** Quando cada jogo fechou: a situação da Steam escrita antes disso não vale mais. */
  private closed = new Map<string, number>();

  /** A pessoa confirmou trazer sem a situação da Steam. Vale uma vez. */
  private trusted = new Map<string, number>();
  private proof?: { at: number; found: Promise<CloudSyncApp>; value?: CloudSyncApp };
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
      foreign: async folder => (await this.syncGames()).some(g => overlap(g.folder, folder)), forbidden: o.forbidden, changed: () => this.touch(), care: key => this.care(key) });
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
  private saving: Promise<unknown> = Promise.resolve();
  /** Uma gravação por vez: elas dividem o mesmo arquivo temporário. */
  private save(change: Partial<Account>) { const run = this.saving.then(() => this.write(change)); this.saving = run.catch(() => {}); return run; }
  private async write(change: Partial<Account>) {
    const next = { ...await this.read(), ...change }, temp = this.file + '.tmp';
    await fs.mkdir(this.o.dir, { recursive: true });
    await fs.writeFile(temp, await this.o.protect(JSON.stringify(next)));
    await swapIn(temp, this.file);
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
      this.sync.forget(); this.proof = undefined;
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
    this.sync.forget(); this.proof = undefined;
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

  /** O GameModeSync enxerga esta nuvem? Só afirma com prova: um jogo dele aqui dentro, ou outro aparelho com ele nesta conta. */
  private syncState(signal = AbortSignal.timeout(20_000)): Promise<CloudSyncApp> {
    if (this.proof && Date.now() - this.proof.at < 600_000) return this.proof.found;
    const found = (async (): Promise<CloudSyncApp> => {
      const { games, gone } = await this.syncApp(), here = !gone && await this.o.syncAppHere().catch(() => false);
      const [ids, devices] = [await this.sync.ids(signal), await this.sync.devices(signal)];
      if (!here) return { state: devices.length ? 'away' : 'missing', devices };
      return { state: games.some(g => ids.has(g.id)) ? 'linked' : games.some(g => g.when) ? 'other' : 'unsure', devices };
    })();
    const proof: NonNullable<typeof this.proof> = this.proof = { at: Date.now(), found };
    found.then(value => { proof.value = value; this.touch(); }, () => { if (this.proof === proof) this.proof = undefined; });
    return found;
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
    const done = new Set<SyncGame>(), keys = new Set(Object.keys(await this.sync.links()));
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
          : t.steam && x.steam === t.steam || sameName(x.name, t.name) || !!t.dir && overlap(x.folder, t.dir)));
        if (!g || await holdsXbox(g.folder)) continue;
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
      const places = expectedPlaces(knownEmulator(emu)).flatMap((p): EmulatorPlace[] => {
        const key = `emu:${emu.id}:${p.slug}`, folder = own[key], now = auto.places.find(a => a.slug === p.slug)?.folder, said = own['sabendo:' + key]?.toLowerCase();
        // A que o emulador informa vale mais, a não ser que a pessoa tenha insistido sabendo dela. Se ele mudar depois, a insistência acaba.
        return folder && (auto.guess || (said ? said === (informed(auto, p.slug)?.toLowerCase() ?? said) : !now)) ? [{ ...p, folder, mine: true }] : [];
      });
      return places.length ? { ...auto, note: undefined, places: [...auto.places.filter(a => !places.some(p => p.slug === a.slug)), ...places] } : auto;
    })();
    this.placed.set(emu.id, { at: Date.now(), found });
    return found;
  }
  /** Pastas que a pessoa mostrou. `sabendo:` guarda o que o emulador informava quando ela insistiu em outra. */
  private async manual(): Promise<Record<string, string>> {
    try {
      const raw = JSON.parse(await fs.readFile(path.join(this.o.dir, 'pastas-escolhidas.json'), 'utf8')) as Record<string, unknown>;
      return Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => /^(?:sabendo:)?emu:.+:\w+$/.test(e[0]) && typeof e[1] === 'string' && (path.isAbsolute(e[1]) || e[1] === 'beside')));
    } catch { return {}; }
  }
  /** `knowing`: a pessoa viu que o emulador usa outra e insistiu nesta. */
  async place(id: unknown, slug: unknown, folder: string, knowing = false) {
    const emu = this.o.emulators().find(e => e.id === id);
    if (!emu || !expectedPlaces(knownEmulator(emu)).some(p => p.slug === slug)) throw new Error('Pasta inválida.');
    const key = `emu:${emu.id}:${slug}`, problem = await this.sync.problem(folder, key);
    // Uma pasta do GameModeSync também serve: ela só aparece como já cuidada.
    if (problem && !(await this.syncGames()).some(g => overlap(g.folder, folder))) throw new Error(problem);
    const file = path.join(this.o.dir, 'pastas-escolhidas.json'), temp = file + '.tmp';
    await fs.mkdir(this.o.dir, { recursive: true });
    await fs.writeFile(temp, JSON.stringify({ ...await this.manual(), [key]: path.resolve(folder), ['sabendo:' + key]: knowing ? informed(await emulatorPlaces(emu, this.o.machine), String(slug)) : undefined }));
    await swapIn(temp, file);
    this.placed.delete(emu.id);
    this.touch();
  }

  /** A pessoa voltou para a pasta que o emulador informa. */
  async unplace(id: string, slug: string) {
    const all = await this.manual(), key = `emu:${id}:${slug}`, file = path.join(this.o.dir, 'pastas-escolhidas.json'), temp = file + '.tmp';
    if (!all[key]) return;
    delete all[key]; delete all['sabendo:' + key];
    await fs.writeFile(temp, JSON.stringify(all));
    await swapIn(temp, file);
    this.placed.delete(id);
    this.touch();
  }

  /** Quem cuida de cada pasta deste emulador. Só o que está neste PC, sem internet. */
  async emulatorLinks(id: string): Promise<{ slug: string; folder?: string; label: string; by: CloudSlot['owner']; abandoned?: boolean; /** Pasta que a nuvem olha. */ at?: string; /** Por que a nuvem parou nela. */ stopped?: string; /** A pessoa insistiu nesta. */ mine?: boolean }[]> {
    const emu = this.o.emulators().find(e => e.id === id);
    if (!emu) return [];
    this.placed.delete(emu.id);
    const t: CloudTarget = { id: 'emu:' + emu.id, name: emu.name, emulator: emu }, { slots } = await this.slots(t), { places } = await this.emulator(emu), links = await this.sync.links(), prefix = `emu:${emu.id}:`;
    const out = await Promise.all(slots.map(async s => { const now = await this.slot(t, s); return { slug: s.key.slice(prefix.length), label: s.label, folder: s.folder, by: now.owner, abandoned: now.abandoned, mine: places.some(p => p.mine && prefix + p.slug === s.key), at: links[s.key]?.folder, stopped: now.owner === 'launcher' ? (await this.care(s.key)).block : undefined }; }));
    return out;
  }

  /** Teste de integridade: confere os saves deste PC e a cópia da nuvem. Nunca envia, baixa por cima nem apaga nada. */
  async test(id: unknown): Promise<CloudTest> {
    const t = this.find(id), account = this.o.steamAccount(), lines: CloudTest['lines'] = [], signal = AbortSignal.timeout(5 * 60_000);
    const add = (tone: CloudTest['tone'], text: string) => { lines.push({ tone, text: text[0].toUpperCase() + text.slice(1) }); };
    const some = (names: string[]) => names.slice(0, 3).map(n => path.basename(n)).join(', ') + (names.length > 3 ? ` e mais ${names.length - 3}` : '');
    const inSteam = await this.inSteam(t);
    if (t.steam) await this.refreshSteam().catch(() => {});
    if (t.steam && inSteam) {
      const state = await this.o.steam.state(t.steam, account);
      add('ok', 'Este jogo usa a nuvem da Steam.');
      if (state === 'off') add('alert', 'A nuvem deste jogo está desligada na Steam. Ligue nas propriedades do jogo, dentro da Steam.');
      else if (state === 'conflict') add('alert', 'A Steam encontrou dois saves diferentes. Ao abrir o jogo ela pergunta qual usar.');
      else if (state === 'pending') add('wait', 'A Steam ainda tem mudanças para sincronizar. Ela termina quando o jogo é aberto ou fechado.');
      else if (state === 'synced') add('ok', 'A última sincronização da Steam terminou bem.');
      const c = await this.o.steam.integrity(t.steam, account, this.steamDirs(t), signal);
      if (!c?.total) add('wait', 'A Steam não deixou uma lista de arquivos neste PC, então não dá para comparar um por um.');
      else {
        if (c.same) add('ok', `${c.same} de ${c.total} arquivos iguais aos que a Steam guardou.`);
        if (c.changed.length) add('wait', `${c.changed.length} mudaram depois da última sincronização: ${some(c.changed)}. A Steam envia ao abrir ou fechar o jogo.`);
        if (c.missing.length) add('alert', `${c.missing.length} não estão mais neste PC: ${some(c.missing)}. Abra o jogo pela Steam para ela trazer de volta.`);
        if (c.waiting) add('wait', `${c.waiting} ainda não foram confirmados pela Steam.`);
        if (c.unknown) add('wait', `${c.unknown} ficam em uma pasta que o launcher não consegue conferir.`);
      }
    }
    // Com a Steam, só confere a cópia do Drive se ela existir.
    if (!inSteam || (await this.sync.links())[t.id]) {
      if (t.steam && !inSteam) add('wait', 'A Steam não oferece nuvem para este jogo. Alguns guardam o progresso na conta do próprio jogo (Xbox, Ubisoft, Rockstar), e isso o launcher não consegue ver.');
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
        if (now.owner === 'launcher') { const { block, hold } = await this.care(s.key), doubt = await this.sync.pending(s.key, hold); if (block || hold || doubt) { add('alert', block ?? doubt ?? hold!); if (block) continue; } }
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
      if (!linked && t.steam && !inSteam) return { tone: 'wait', title: 'Este jogo ainda não está em nenhuma nuvem', lines };
    }
    const tone = lines.some(l => l.tone === 'alert') ? 'alert' : lines.some(l => l.tone === 'wait') ? 'wait' : 'ok';
    return { tone, title: { ok: 'Tudo certo com os saves', wait: 'Confira os avisos', alert: 'Os saves precisam de atenção' }[tone], lines };
  }

  private async slots(t: CloudTarget): Promise<{ slots: { key: string; label: string; folder?: string }[]; note?: string }> {
    if (!t.emulator) return { slots: [{ key: t.id, label: 'Saves' }] };
    const { places, note } = await this.emulator(t.emulator), prefix = `emu:${t.emulator.id}:`;
    const slots = places.map(p => ({ key: prefix + p.slug, label: p.label, folder: p.folder }));
    // Uma pasta ligada nunca some da tela, mesmo quando o emulador não a informa mais (ou nunca informou com esse nome).
    for (const [key, l] of Object.entries(await this.sync.links())) if (key.startsWith(prefix) && !slots.some(s => s.key === key))
      slots.push({ key, label: expectedPlaces(knownEmulator(t.emulator)).find(p => p.slug === key.slice(prefix.length))?.label ?? 'Saves', folder: l.folder });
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
    const care = await this.care(s.key), steam = !t.emulator && !!t.steam && await this.inSteam(t) && ['synced', 'pending', 'conflict'].includes(await this.steamState(s.key));
    return { ...base, owner: 'launcher', ...this.shown(this.sync.result(s.key), care, await this.sync.pending(s.key, care.hold)), at: link.at, name: link.name, ...(link.mirror ? { mirror: true, offer: 'normal' as const, ...(care.off && { steamOff: true }) } : steam && { offer: 'mirror' as const }),
      // Ligada antes de o launcher deixar o Xbox de fora: continua, e a pessoa decide.
      ...(xboxSave(link.folder) && { warn: 'Este save é da conta do Xbox, que já tem a nuvem dela, e trocar os arquivos por fora pode dar erro no jogo. Ele continua sincronizando até você tirar.' }) };
  }
  /** O jogo do GameModeSync que cuida destes saves. */
  private theirs(t: CloudTarget, folder: string | undefined, list: SyncGame[]) {
    return folder ? list.find(g => overlap(g.folder, folder)) : t.emulator ? undefined
      : list.find(g => t.steam && g.steam === t.steam || sameName(g.name, t.name) || !!t.dir && overlap(g.folder, t.dir));
  }
  private find(id: unknown) {
    const emu = typeof id === 'string' && id.startsWith('emu:') ? this.o.emulators().find(e => 'emu:' + e.id === id) : undefined;
    const t = emu ? { id: id as string, name: emu.name, emulator: emu } : typeof id === 'string' && id.length < 300 ? this.o.target(id) : null;
    if (!t) throw new Error('Jogo inválido.');
    return t;
  }

  /** A Steam guarda os saves deste jogo na nuvem dela? */
  private async inSteam(t: CloudTarget) {
    if (!t.steam || t.emulator) return false;
    if (!this.steamAsked.size) await this.refreshSteam();
    return this.steamIds.has(t.steam) || !this.steamAsked.has(t.steam) && !!(await this.o.steam.supported([t.steam], this.o.steamAccount()))?.has(t.steam);
  }
  /** Os lugares que a Steam numera na lista dela. */
  private steamDirs(t: CloudTarget) {
    const p = this.o.places;
    return { 1: t.dir, 2: p.documents, 3: p.local, 4: p.roaming, 12: path.join(path.dirname(p.local), 'LocalLow') };
  }
  /** Modo cópia: só entra e sai a pedido da pessoa. */
  private async mirrored(key: string) { return !!(await this.sync.links())[key]?.mirror; }
  /** Conta da Steam dona da pasta, quando ela fica dentro da Steam. */
  private owner(link: Link) {
    const root = this.o.steam.root(), rel = root ? path.relative(path.join(root, 'userdata').toLowerCase(), link.folder.toLowerCase()) : '';
    return /^(\d+)(?:[\\/]|$)/.exec(rel)?.[1];
  }
  /**
   * O emulador guarda (ou vai guardar) estes saves em outro lugar? Uma pasta ligada nunca é trocada sozinha por outra: a nuvem para nela
   * e só a pessoa liga de novo. Sem o programa no lugar (disco desligado) não há como saber, e a ligação continua como está.
   */
  private async elsewhere(key: string, folder: string, exact = false): Promise<string | false> {
    const [, id, slug] = /^emu:(.+):(\w+)$/.exec(key) ?? [], emu = id && this.o.emulators().find(e => e.id === id);
    if (!emu || !await installed(emu)) return false;
    const found = await this.emulator(emu), now = [...found.places, ...found.pending ?? []].filter(p => p.slug === slug);
    if (!now.length) return !!found.beside?.includes(slug) && 'beside';
    // Uma pasta que contém a do emulador também leva os saves novos: continua valendo.
    const here = await real(folder);
    for (const p of now) { const there = await real(p.folder); if (exact ? same(here, there) : under(here, there)) return false; }
    return now.map(p => p.folder).join('|');
  }
  /** O programa ou os jogos moram dentro desta pasta. */
  private async mixed(key: string, folder: string) {
    const [, id] = /^emu:(.+):\w+$/.exec(key) ?? [], emu = id && this.o.emulators().find(e => e.id === id);
    return !!emu && (under(await real(folder), await real(path.dirname(emu.exe))) || await hasGames(emu, folder));
  }
  private strayed = new Map<string, string>();
  /** Por que a nuvem para nesta pasta. O emulador pode estar gravando a configuração agora: só vale se uma segunda leitura disser o mesmo. */
  private async stray(key: string, folder: string): Promise<string | undefined> {
    const id = /^emu:(.+):\w+$/.exec(key)?.[1];
    let to = await this.elsewhere(key, folder);
    if (to && id && this.strayed.get(key) !== to) {
      const first = to;
      await new Promise(r => setTimeout(r, this.o.settle ?? 1500));
      this.placed.delete(id);
      to = await this.elsewhere(key, folder);
      // Duas leituras diferentes: ainda não dá para saber. Nada anda agora, e a próxima volta confere de novo.
      if (to && to !== first) return UNSURE;
      if (to) this.strayed.set(key, to);
    }
    if (to) return ELSEWHERE;
    this.strayed.delete(key);
    // Só interessa quando a pasta ligada é maior que a do emulador.
    return await this.elsewhere(key, folder, true) && await this.mixed(key, folder) ? MIXED : undefined;
  }
  private told = new Set<string>();
  /** Avisa uma vez a cada parada. true = a nuvem está parada nesta pasta. */
  private async halted(key: string) {
    if (!key.startsWith('emu:')) return false;
    const { block } = await this.care(key);
    if (!block) { this.told.delete(key); return false; }
    if (block !== UNSURE && !this.told.has(key)) { this.told.add(key); this.o.notify({ text: `Nuvem · ${(await this.sync.links())[key]?.name}: ${block}`, tone: 'warn' }); this.touch(); }
    return true;
  }
  /** O que vale para este save agora: a conta da Steam pode ter mudado. */
  private async care(key: string): Promise<Care & { off?: boolean }> {
    const link = (await this.sync.links())[key], t = key.startsWith('emu:') ? null : this.o.target(key);
    if (link && !t) { const block = await this.stray(key, link.folder); if (block) return { block }; }
    if (!link || !t?.steam) return {};
    const account = this.o.steamAccount(), owner = this.owner(link);
    if (owner && account && owner !== account) return { block: OTHER_FOLDER };
    const off = await this.steamState(key) === 'off', hold = account && link.account === account ? undefined : account ? OTHER_ACCOUNT : NO_ACCOUNT;
    // No modo normal, a conta só importa com a nuvem da Steam ligada, e quem já estava ligado sem conta anotada ganha a atual ao sincronizar.
    if (!link.mirror) return !off && await this.inSteam(t) ? { old: true, account: account ?? undefined, hold: link.account ? hold : undefined } : {};
    return { old: true, off, account: account ?? undefined, hold };
  }
  /** O que a tela mostra: a última conferência pode ser de outra conta ou de antes de a pessoa desligar a nuvem da Steam. */
  private shown<T extends Result>(r: T, care: Care & { off?: boolean }, doubt?: string | null): T {
    if (care.block) return { ...r, status: 'error', detail: care.block };
    // A dúvida gravada vale mesmo sem internet ou antes da primeira conferência.
    if (doubt && (r.status === 'conflict' || !ALERT.has(r.status))) return { ...r, status: 'conflict', detail: doubt };
    return care.off && r.status === 'download' ? { ...r, detail: STEAM_OFF } : r;
  }
  private async tag(key: string) {
    const steam = key.startsWith('emu:') ? 0 : this.o.target(key)?.steam, link = (await this.sync.links())[key];
    if (steam && link?.base && link.steam !== steam) await this.sync.tag(key, steam, AbortSignal.timeout(15_000)).catch(() => {});
  }
  /** A Steam demora a apagar a marca de conflito. Se depois dela a lista de arquivos foi refeita e confirma o save que está aqui, a pessoa já escolheu lá. */
  private async solved(key: string, folder: string) {
    const t = this.o.target(key), account = this.o.steamAccount();
    if (!t?.steam) return false;
    const at = await this.o.steam.stamps(t.steam, account);
    if (at.list <= at.state || at.list < Math.max(this.closedAt(key), await this.changedAt(folder)) - CLOSE) return false;
    const found: string[] = [], c = await this.o.steam.integrity(t.steam, account, this.steamDirs(t), undefined, found);
    // Uma lista que só fala de outra pasta não diz nada sobre esta.
    return !!c?.total && c.same === c.total && found.some(f => { const rel = path.relative(folder, f); return !!rel && !path.isAbsolute(rel) && !/^\.\.(?:[\\/]|$)/.test(rel); });
  }
  /** Situação da Steam que vale para o save de agora. stale = a Steam ainda não escreveu nada depois que o jogo fechou. */
  private async steamNow(key: string) {
    const state = await this.steamState(key), t = this.o.target(key), link = (await this.sync.links())[key];
    if (state === 'off' || !t?.steam || !link) return state;
    if (state === 'conflict') return await this.solved(key, link.folder) ? 'synced' : state;
    const account = this.o.steamAccount(), at = await this.o.steam.stamps(t.steam, account);
    const since = Math.max(this.closedAt(key), await this.changedAt(link.folder)) - CLOSE;
    if (!at.state || at.state >= since) return state;
    if (at.list >= since) { const c = await this.o.steam.integrity(t.steam, account, this.steamDirs(t)); if (c?.total && c.same === c.total) return 'synced'; }
    return 'stale';
  }

  /** Quando o jogo fechou. No futuro (o relógio foi acertado para trás) não conta, como em `changedAt`. */
  private closedAt(key: string) { const at = this.closed.get(key) ?? 0; return at <= Date.now() + 2000 ? at : 0; }
  /** Última mudança do save. Data no futuro (relógio errado, cópia de outro PC) não conta: ela prenderia o envio até lá. */
  private async changedAt(folder: string) {
    const { files, newest } = await look(folder, false), now = Date.now() + 2000;
    if (newest <= now) return newest;
    const dates = await Promise.all(files.map(f => fs.stat(within(folder, f.caminho)).then(s => s.mtimeMs, () => 0)));
    return Math.max(0, ...dates.filter(d => d <= now));
  }

  private steamState(key: string) { return this.o.steam.state(this.o.target(key)?.steam ?? 0, this.o.steamAccount()); }

  async refreshSteam() {
    const ids = this.o.targets().flatMap(t => t.steam && !t.emulator ? [t.steam] : []);
    const found = await this.o.steam.supported(ids, this.o.steamAccount());
    if (found) this.steamAsked = new Set(ids);
    if (!found || found.size === this.steamIds.size && [...found].every(id => this.steamIds.has(id))) return;
    this.steamIds = found;
    this.touch();
  }

  async view(id: unknown, check = false): Promise<CloudView> {
    const t = this.find(id), account = await this.state(), on = account.state === 'connected';
    if (check && on && !t.emulator && !t.note) void this.syncState().catch(() => {});
    const sync = t.emulator ? undefined : this.proof?.value;
    if (t.steam && await this.inSteam(t)) {
      if (check && on) void this.checkMine(t.id);
      return { id: t.id, kind: 'steam', steam: await this.o.steam.state(t.steam, this.o.steamAccount()), slots: t.note ? [] : [await this.slot(t, { key: t.id, label: 'Saves' })], account, sync };
    }
    if (t.note) return { id: t.id, kind: 'unavailable', slots: [], note: t.note, account };
    const { slots, note } = await this.slots(t);
    if (!slots.length) return { id: t.id, kind: 'unavailable', slots: [], note, account };
    const list = await Promise.all(slots.map(s => this.slot(t, s)));
    if (check && account.state === 'connected') for (const s of list) if (s.owner === 'launcher' && !s.busy) void this.sync.check(s.key, AbortSignal.timeout(20_000)).catch(() => {});
    return { id: t.id, kind: 'slots', slots: list, note, account, sync };
  }
  private async checkMine(key: string) {
    if ((await this.sync.links())[key] && !this.sync.busy(key)) await this.sync.check(key, AbortSignal.timeout(20_000)).catch(() => {});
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
      // O selo da Steam só muda se a cópia no Drive precisar da pessoa. No modo normal, vale a situação do launcher.
      if (t.steam && this.steamIds.has(t.steam) && (!links[t.id] || links[t.id].mirror)) { out[t.id] = links[t.id] && of([await this.slot(t, { key: t.id, label: '' })]) === 'alert' ? 'alert' : 'steam'; continue; }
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
    const drive = this.drive instanceof DriveStore ? this.drive : null, shown = new Map(await Promise.all(Object.keys(links).map(async key => { const care = await this.care(key); return [key, this.shown(this.sync.result(key), care, await this.sync.pending(key, care.hold))] as const; })));
    return { account: await this.state(), syncApp: (await this.syncGames()).length, syncGone: (await this.syncApp()).gone, launcher: await this.launcher.view(), folder: drive ? drive.place : 'GameModeSync', waiting: drive?.waiting ?? [],
      entries: Object.entries(links).map(([key, l]) => ({ key, name: l.name, ...shown.get(key)!, at: l.at, busy: this.sync.busy(key), mirror: l.mirror })).map(({ key, name, status, detail, busy, at, local, cloud, mirror }) => ({ key, name, status, detail, busy, at, local, cloud, mirror }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')) };
  }

  // ---------- ligar um jogo ----------
  private async option(id: string, key: string, folder: string, from: CloudOption['from'], sure = false): Promise<CloudOption> {
    const problem = await holdsXbox(folder) ? XBOX : await this.elsewhere(key, folder, true) ? 'O emulador usa outra pasta, e é nela que os saves novos entram.' : await this.mixed(key, folder) ? 'Essa pasta tem os jogos ou o emulador junto. Escolha uma pasta só dos saves.' : await this.sync.problem(folder, key), here = problem ? null : await look(folder, false), token = randomUUID(), packs = here?.files.filter(f => /\.(?:zip|7z)$/i.test(f.caminho)).length;
    this.tokens.set(token, { id, key, folder, at: Date.now() });
    return { token, path: folder, from, files: here?.files.length ?? 0, bytes: here?.bytes ?? 0, newest: here?.newest ?? 0, problem: problem ?? here?.error, ...(packs && { packs }), ...(sure && (from === 'emulator' || !!here?.files.length && !here.blank) && { sure }) };
  }
  private async pick(id: unknown, key: unknown) {
    const t = this.find(id), slot = (await this.slots(t)).slots.find(s => s.key === key);
    if (!slot) throw new Error('Pasta inválida.');
    if (t.note) throw new Error(t.note);
    return { t, slot };
  }
  async options(id: unknown, key: unknown): Promise<CloudConnect> {
    const { t, slot } = await this.pick(id, key);
    for (const [token, x] of this.tokens) if (Date.now() - x.at > 600_000) this.tokens.delete(token);
    const name = t.emulator ? `${t.emulator.name} - ${slot.label}` : t.name, mirror = await this.copies(t), signal = AbortSignal.timeout(30_000);
    const games = this.sync.games(name, signal, t.steam), sync = t.emulator ? undefined : this.syncState(signal).catch(() => undefined);
    games.catch(() => {});
    let options: CloudOption[], note: string | undefined, many = false;
    if (slot.folder) options = [await this.option(t.id, slot.key, slot.folder, 'emulator', true)];
    else {
      // Primeiro o que a própria Steam anotou neste PC; o banco público só entra se ela não disser nada.
      const account = t.steam ? this.o.steamAccount() : null, noted = mirror ? await this.o.steam.saves(t.steam!, account, this.steamDirs(t)) : null, folders = noted?.folders.filter(f => !xboxSave(f)) ?? [];
      const known = !!folders.length || await this.database.ready();
      const found = folders.length ? { folders, sure: folders.length === 1 && noted!.whole ? folders[0] : undefined, xbox: false, known: true, guess: undefined }
        : await this.database.folders({ name: t.name, steam: t.steam ?? 0, dir: t.dir, exe: t.exe, account }, { ...this.o.places, steam: this.o.steam.root() ?? undefined });
      options = await Promise.all(found.folders.map(async f => ({ ...await this.option(t.id, slot.key, f, 'database', f === found.sure), ...(found.guess && { hint: `Palpite: parece ser “${found.guess}”` }) })));
      many = options.length > 1 && !options.some(o => o.sure) || !!folders.length && !noted!.whole;
      if (options.length && !options.some(o => o.sure)) note = found.guess ? 'Não conheço este nome, mas o programa parece ser de um jogo que conheço. Confira a pasta antes de escolher.'
        : options.length > 1 ? 'Achei mais de uma pasta. Escolha a que tem os seus saves.' : 'Confira se esta é a pasta dos seus saves e escolha.';
      if (!options.length) note = mirror && !found.xbox ? 'Ainda não achei os saves. Abra o jogo uma vez pela Steam para ela trazer o save, feche e procure de novo.'
        : found.known && !found.xbox ? 'Conheço este jogo, mas a pasta dos saves ainda não existe neste PC. Abra o jogo, salve uma vez e procure de novo.' : found.xbox ? 'Só achei o save da versão do Xbox, que fica na conta do Xbox e já tem nuvem própria. O launcher não mexe nele.' : known ? 'Não conheço a pasta deste jogo. Escolha a pasta onde ele guarda os saves.' : 'Não consegui consultar o banco de pastas. Escolha a pasta de saves do jogo.';
    }
    // O que o GameModeSync deste PC já liga a outra pasta não pode ser ligado a uma segunda.
    const taken = new Set((await this.syncGames()).map(g => g.id)), list = (await games).filter(g => !taken.has(g.id));
    return { name: await this.freshName(name, signal), options, games: list, note, mirror, many, sync: await sync };
  }
  /** Nome para um registro novo: dois iguais na nuvem confundem a pessoa e o GameModeSync. */
  private async freshName(name: string, signal?: AbortSignal) { return unused(name, [...await this.sync.names(signal), ...(await this.syncGames()).map(g => g.name)]); }
  /** Robô dos emuladores: tudo o que dá para ligar de uma vez. Só lê; ligar continua sendo `connect`, um por um. */
  async plan(only?: unknown): Promise<CloudPlan> {
    const wanted = Array.isArray(only) ? new Set(only.filter(x => typeof x === 'string')) : null, account = await this.state();
    const out: CloudPlan = { account, places: [], games: [], done: [], missing: [], notes: [] };
    for (const [token, x] of this.tokens) if (Date.now() - x.at > 600_000) this.tokens.delete(token);
    const found: { emu: Emulator; key: string; slug: string; label: string; folder: string }[] = [], seen: string[] = [];
    for (const emu of this.o.emulators()) {
      if (wanted && !wanted.has(emu.id)) continue;
      this.placed.delete(emu.id); // a pasta pode ter nascido agora
      const t: CloudTarget = { id: 'emu:' + emu.id, name: emu.name, emulator: emu }, { slots, note } = await this.slots(t), { merged, places } = await this.emulator(emu);
      for (const p of expectedPlaces(knownEmulator(emu))) if (!merged?.includes(p.slug) && !places.some(x => x.slug === p.slug)) out.missing.push({ id: emu.id, emulator: emu.name, ...p });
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
      out.places.push({ token: o.token, key: f.key, emulator: f.emu.name, label: f.label, path: o.path, files: o.files, bytes: o.bytes, newest: o.newest, problem: o.problem, match, ...(o.packs && { packs: o.packs }) });
    }
    return out;
  }
  async picked(id: unknown, key: unknown, folder: string) { const { t, slot } = await this.pick(id, key); return this.option(t.id, slot.key, folder, 'picked'); }
  async connect(token: unknown, cloudId: unknown) {
    const x = typeof token === 'string' ? this.tokens.get(token) : undefined;
    if (!x || Date.now() - x.at > 600_000) throw new Error('Essa escolha expirou. Abra de novo.');
    if (cloudId !== null && (typeof cloudId !== 'string' || !/^[\w-]{1,64}$/.test(cloudId))) throw new Error('Jogo da nuvem inválido.');
    const { t, slot } = await this.pick(x.id, x.key);
    if (await holdsXbox(x.folder)) throw new Error(XBOX);
    this.tokens.delete(token as string);
    const name = t.emulator ? `${t.emulator.name} - ${slot.label}` : t.name;
    if (cloudId && (await this.syncGames()).some(g => g.id === cloudId)) throw new Error('O GameModeSync deste PC já usa esse jogo da nuvem com outra pasta.');
    const mirror = await this.copies(t);
    if (mirror && await this.steamState(slot.key) === 'conflict' && !await this.solved(slot.key, x.folder)) throw new Error(STEAM_CONFLICT);
    const r = await this.sync.connect(slot.key, cloudId ? name : await this.freshName(name), x.folder, cloudId as string | null, undefined, mirror ? { mirror: true, account: this.o.steamAccount() ?? undefined } : {});
    if (r.status === 'synced') await this.tag(slot.key);
    return this.shown(r, await this.care(slot.key));
  }
  /** Ligar já no modo cópia: a Steam cuida deste jogo e a pessoa não desligou isso nela. */
  private async copies(t: CloudTarget) { return await this.inSteam(t) && await this.o.steam.state(t.steam!, this.o.steamAccount()) !== 'off'; }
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
    return { name, fresh: unused(base, [name, ...games.map(g => g.name), ...list.map(g => g.name)]), games, direct: true, theirs };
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
    if (!theirs) {
      await this.steamFirst(key as string, false);
      return this.sync.swap(key as string, fresh, cloudId as string | null);
    }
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
    if (choice !== null && !['local', 'cloud', 'local-anyway', 'steam-ok', 'mirror-on', 'mirror-off'].includes(choice as string)) throw new Error('Escolha inválida.');
    const k = await this.linked(key), asked = choice as CloudChoice | null;
    if (!await this.align(k)) throw new Error('O GameModeSync deste PC cuida destes saves.');
    if (asked === 'steam-ok') { this.trusted.set(k, Date.now()); return this.shown(this.sync.result(k), await this.care(k)); }
    if (asked === 'mirror-on' || asked === 'mirror-off') return this.mode(k, asked === 'mirror-on');
    const care = await this.care(k), unsure = care.block ? null : await this.steamFirst(k, asked === 'cloud');
    if (unsure) return unsure;
    const r = await this.sync.sync(k, asked);
    if (r.status === 'synced') await this.tag(k);
    return this.shown(r, await this.care(k));
  }
  /** Quem cuida do save. Ligar o modo cópia só com a nuvem da Steam ligada de verdade. */
  private async mode(key: string, copy: boolean): Promise<Result> {
    const t = this.o.target(key), { block, hold } = await this.care(key);
    if (block) throw new Error(block);
    if (copy && !(t?.steam && await this.inSteam(t) && ['synced', 'pending', 'conflict'].includes(await this.steamState(key)))) throw new Error('A nuvem da Steam não está ligada para este jogo.');
    // Com a conta em dúvida, mudar de modo não responde de quem é o save: primeiro a escolha.
    if (hold) {
      const now = await this.sync.check(key, AbortSignal.timeout(20_000));
      if (ALERT.has(now.status) && now.status !== 'error' && now.status !== 'gone') return this.shown({ ...now, detail: now.detail + ' Depois, mude o modo de novo.' }, await this.care(key));
      if (!['synced', 'download', 'no-save'].includes(now.status)) throw new Error(now.detail);
    }
    if (await this.mirrored(key) !== copy) await this.sync.mirror(key, copy, this.o.steamAccount() ?? undefined);
    // No modo normal, traz agora o que o Drive tiver de mais novo.
    return this.shown(copy ? await this.sync.check(key, AbortSignal.timeout(20_000)) : await this.sync.sync(key, null), await this.care(key));
  }
  /** Modo cópia: com a Steam em conflito nada anda, e o save daqui só é trocado com ela em dia. Sem saber a situação dela, a pessoa confirma antes. */
  private async steamFirst(key: string, replace: boolean): Promise<Result | null> {
    if (!await this.mirrored(key)) return null;
    const state = await this.steamNow(key);
    if (state === 'conflict') throw new Error(STEAM_CONFLICT);
    if (!replace || state === 'synced' || state === 'off') return null;
    if (state === 'pending') throw new Error(STEAM_FIRST);
    const said = this.trusted.get(key) ?? 0;
    this.trusted.delete(key);
    return Date.now() - said < 120_000 ? null : { ...this.sync.result(key), detail: STEAM_UNSURE, unsure: true };
  }
  async versions(key: unknown) { return this.sync.versions(await this.linked(key), AbortSignal.timeout(20_000)); }
  async restore(key: unknown, number: unknown): Promise<Result> {
    const k = await this.linked(key), care = await this.care(k);
    if (care.block) throw new Error(care.block);
    const unsure = await this.steamFirst(k, true);
    if (unsure) return unsure;
    return this.sync.restore(k, number);
  }
  async forever(key: unknown, number: unknown, on: unknown) { return this.sync.forever(await this.linked(key), number, on === true); }
  /** Pasta para "Abrir pasta": a dos saves ou a das cópias guardadas neste PC. */
  async folder(key: unknown, copies: unknown) {
    const k = await this.linked(key), dir = copies === true ? this.sync.copies(k) : (await this.sync.links())[k].folder;
    if (copies === true) await fs.mkdir(dir, { recursive: true });
    return dir;
  }

  /** false = o GameModeSync cuida dela, ou não está mais ligada. */
  private async align(key: string) {
    const link = (await this.sync.links())[key];
    return !!link && !(await this.syncGames()).some(g => overlap(g.folder, link.folder));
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
    const keys = await this.mine(id, emulator), skipped = new Set(keys.filter(k => this.skip.has(k)));
    const ask = (key: string) => { if (skipped.has(key)) { this.skip.delete(key); return; } this.o.conflict(id, key); throw new Error(CONFLICT); };
    // Uma troca que parou no meio é desfeita antes de o jogo ler os arquivos, mesmo sem internet.
    for (const key of keys) if (await this.align(key) && await this.sync.mend(key)) { await this.sync.check(key, AbortSignal.timeout(8_000)); ask(key); }
    if (!this.o.auto() || !await this.connected()) return;
    for (const key of keys) {
      if (!await this.align(key) || await this.halted(key)) continue;
      const mirror = await this.mirrored(key), care = mirror ? await this.care(key) : {};
      // No modo cópia quem traz o save é a Steam, ao abrir: antes disso não há o que comparar. Se a pessoa desligou a nuvem dela, ninguém traz: avisa.
      if (mirror && !care.off) continue;
      let result: Result = await this.sync.check(key, AbortSignal.timeout(8_000));
      if (mirror) { if (result.status === 'download' || ASK.has(result.status)) ask(key); continue; }
      if (result.status === 'download' || result.status === 'merge') {
        this.o.notify({ text: 'Baixando o save da nuvem…', tone: 'info' });
        result = await this.sync.sync(key, null, { auto: true, incoming: true, signal: AbortSignal.timeout(90_000) });
      }
      if (ASK.has(result.status)) ask(key);
    }
  }
  async skipOnce(key: unknown) { this.skip.add(await this.linked(key)); }
  /** O jogo da Steam começou: ela acabou de trazer o save. A foto da pasta diz de que versão a partida partiu; sem isso, jogar em dois PCs pareceria conflito, e um save antigo devolvido por ela passaria por novo. Não envia nem traz. */
  async playing(id: string) {
    if (!this.o.target(id)?.steam || !(await this.sync.links())[id]) return;
    // Só interessa quando a Steam mexe na pasta; a leitura dela não espera essa resposta.
    const care = this.care(id);
    await this.sync.photo(id, this.o.steamAccount() ?? undefined, care.then(c => !!c.old && !c.block));
    if (!(await care).old) return;
    if ((await care).hold) await this.sync.glance(id, false);
    if (this.o.auto() && await this.connected() && await this.align(id)) await this.sync.check(id, AbortSignal.timeout(15_000));
  }
  /** Espera a Steam terminar de enviar. wait = ela ainda não escreveu nada depois que o jogo fechou. */
  private async steamDone(key: string): Promise<'ok' | 'wait' | 'conflict'> {
    const wait = this.o.steamWait ?? 120_000;
    for (const end = Date.now() + wait; ; await new Promise(r => setTimeout(r, Math.min(2000, wait / 5)))) {
      const state = await this.steamNow(key);
      if (state === 'conflict') return 'conflict';
      if (state !== 'pending' && state !== 'stale') return 'ok';
      if (Date.now() >= end) return state === 'stale' ? 'wait' : 'ok';
    }
  }
  /** Depois de fechar: envia o que mudou. */
  async after(id: string, emulator?: Emulator) {
    this.closed.set(id, Date.now());
    if (!emulator && this.o.target(id)?.steam && (await this.sync.links())[id]) await this.sync.glance(id).catch(() => {});
    if (!this.o.auto() || !await this.connected()) return;
    for (const key of await this.mine(id, emulator)) {
      if (!await this.align(key) || await this.halted(key)) continue;
      const care = await this.care(key), steam = await this.mirrored(key) && !care.block && !care.hold ? await this.steamDone(key) : 'ok';
      if (steam !== 'ok') {
        // Confere mesmo assim: a tela não pode continuar dizendo que está em dia.
        await this.sync.check(key, AbortSignal.timeout(15_000));
        this.o.notify(steam === 'conflict' ? { text: STEAM_CONFLICT, tone: 'warn' } : { text: 'A Steam ainda não confirmou o save. A cópia vai para o Drive depois.', tone: 'info' });
        continue;
      }
      const r = await this.sync.sync(key, null, { auto: true });
      if (r.status === 'synced') await this.tag(key);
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
    await this.sync.untag(AbortSignal.timeout(15_000)).catch(() => {});
    for (const key of Object.keys(await this.sync.links())) {
      if (!manual && !this.o.idle()) return;
      if (!await this.align(key).catch(() => false) || await this.halted(key).catch(() => true)) continue;
      // Com a Steam no meio do caminho, a cópia espera a próxima volta.
      const care = await this.care(key);
      if (await this.mirrored(key) && !care.block && !care.hold && ['conflict', 'pending', 'stale'].includes(await this.steamNow(key))) {
        // Pula o envio, não a conferência: a tela não pode continuar dizendo que está em dia.
        await this.sync.check(key, AbortSignal.timeout(20_000));
        continue;
      }
      const r = await this.sync.sync(key, null, { auto: true }).catch(() => null);
      if (r?.status === 'synced') await this.tag(key);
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
    void this.sync.links().then(async links => { for (const key of Object.keys(links)) await this.sync.mend(key); }).catch(() => {});
    void this.connected().then(on => on ? this.about() : undefined).then(() => this.cycle()).catch(() => {});
    this.timer = setInterval(() => void this.cycle().catch(() => {}), 5 * 60_000);
    this.timer.unref();
  }
  stop() { clearInterval(this.timer); this.signing?.abort(); }
}
export { LoginExpired };
