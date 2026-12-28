// Leitura do Google Drive da pessoa (ROMs). Separada da nuvem dos saves: outra permissão, outro login e outro cofre.
// Só existe o pedido GET aqui: nada desta função pode gravar, mover ou apagar no Drive.
import { CloudOffline, HOSTS, LoginExpired, type GoogleHosts, type GoogleLogin } from './cloudStore';
import { DRIVE_TEXT, type DriveCode } from '../shared/driveRoms';

export const DRIVE_READ = 'https://www.googleapis.com/auth/drive.readonly';
const FOLDER = 'application/vnd.google-apps.folder', SHORTCUT = 'application/vnd.google-apps.shortcut';

/** O texto nunca leva nome de arquivo: ele pode parar no registro. */
export class DriveProblem extends Error {
  constructor(readonly code: DriveCode) { super(DRIVE_TEXT[code]); }
  /** Passa sozinho: vale esperar e tentar de novo. */
  get soft() { return this.code === 'offline' || this.code === 'busy'; }
}
export const problemOf = (err: unknown) => err instanceof DriveProblem ? err
  : new DriveProblem(err instanceof LoginExpired ? 'login' : err instanceof CloudOffline ? 'offline' : 'other');

export interface DriveFile { id: string; name: string; size: number; md5: string; when: string; /** O dono deixa baixar. */ ok: boolean }
export interface DriveEntry { id: string; name: string }
export interface DriveListing { folders: DriveEntry[]; files: DriveFile[]; /** Parou no limite: há mais itens do que os daqui. */ more?: boolean }
interface Raw { id?: string; name?: string; mimeType?: string; size?: string; md5Checksum?: string; modifiedTime?: string; parents?: string[]; trashed?: boolean;
  shortcutDetails?: { targetId?: string; targetMimeType?: string }; capabilities?: { canDownload?: boolean } }
const ITEM = 'id,name,mimeType,size,md5Checksum,modifiedTime,trashed,capabilities(canDownload)';
const LIST = `nextPageToken,files(${ITEM},parents,shortcutDetails(targetId,targetMimeType))`;
const goodId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,200}$/.test(v);

export const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason);
  const stop = () => { clearTimeout(t); reject(signal!.reason); };
  const t = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  signal?.addEventListener('abort', stop, { once: true });
});

function refused(status: number, body: string): DriveCode {
  const has = (re: RegExp) => re.test(body);
  if (status === 429 || status >= 500) return 'busy';
  if (status === 404) return 'gone';
  if (status === 401) return 'login';
  if (has(/downloadQuotaExceeded/)) return 'quota';
  if (has(/dailyLimitExceeded|quotaExceeded/)) return 'limit';
  if (has(/ateLimitExceeded/)) return 'busy';
  if (has(/accessNotConfigured|SERVICE_DISABLED/)) return 'api-off';
  if (has(/insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT/)) return 'scope';
  if (has(/cannotDownloadAbusiveFile/)) return 'abusive';
  if (has(/domainPolicy/)) return 'policy';
  return status === 403 ? 'denied' : 'other';
}

export class DriveReader {
  constructor(private readonly login: Pick<GoogleLogin, 'token'>, private readonly hosts: Pick<GoogleHosts, 'api'> = HOSTS,
    private readonly request: typeof fetch = fetch, private readonly pause = 600) {}

  private async get(path: string, params: Record<string, string>, signal?: AbortSignal, headers: Record<string, string> = {}, tries = 4, wait = 60_000): Promise<Response> {
    for (let attempt = 0, renewed = false; ; attempt++) {
      const token = await this.login.token(), timer = new AbortController(), clock = setTimeout(() => timer.abort(), wait);
      let res: Response;
      // O relógio vale até a resposta começar. O corpo de um arquivo grande tem o próprio, em quem lê.
      try {
        res = await this.request(this.hosts.api + path + '?' + new URLSearchParams(params), { method: 'GET', headers: { ...headers, authorization: 'Bearer ' + token },
          signal: signal ? AbortSignal.any([signal, timer.signal]) : timer.signal });
      } catch {
        signal?.throwIfAborted();
        if (attempt + 1 < tries) { await sleep(this.pause * 2 ** attempt, signal); continue; }
        throw new DriveProblem('offline');
      } finally { clearTimeout(clock); }
      if (res.ok || res.status === 416) return res;
      const code = refused(res.status, (await res.text().catch(() => '')).slice(0, 20_000));
      if (res.status === 401 && !renewed) { renewed = true; attempt--; await this.login.token(true); continue; }
      if (code === 'busy' && attempt + 1 < tries) { await sleep(this.pause * 2 ** attempt + Math.random() * this.pause / 2, signal); continue; }
      throw new DriveProblem(code);
    }
  }
  private async json(path: string, params: Record<string, string>, signal?: AbortSignal) {
    const res = await this.get(path, params, signal);
    try { return await res.json() as Record<string, any>; } catch { signal?.throwIfAborted(); throw new DriveProblem('offline'); }
  }
  private file(raw: Raw): DriveFile | null {
    const size = Number(raw.size);
    // Documentos do Google não têm tamanho nem MD5: nunca são ROMs.
    return goodId(raw.id) && typeof raw.name === 'string' && Number.isSafeInteger(size) && size >= 0 && /^[a-f0-9]{32}$/i.test(raw.md5Checksum ?? '')
      ? { id: raw.id, name: raw.name, size, md5: raw.md5Checksum!.toLowerCase(), when: String(raw.modifiedTime ?? ''), ok: raw.capabilities?.canDownload !== false } : null;
  }

  /** Uma página de pastas, para a pessoa escolher. `parent` null = Compartilhados comigo. */
  async folders(parent: string | null, page: string, signal?: AbortSignal) {
    const from = parent === null ? 'sharedWithMe = true' : `'${parent}' in parents`;
    const r = await this.json('/files', { q: `${from} and trashed = false and (mimeType = '${FOLDER}' or (mimeType = '${SHORTCUT}' and shortcutDetails.targetMimeType = '${FOLDER}'))`,
      orderBy: 'name_natural', pageSize: '200', spaces: 'drive', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', fields: LIST, ...(page && { pageToken: page }) }, signal);
    const folders = (Array.isArray(r.files) ? r.files as Raw[] : []).flatMap(f => {
      const id = f.mimeType === SHORTCUT ? f.shortcutDetails?.targetId : f.id;
      return goodId(id) && typeof f.name === 'string' ? [{ id, name: f.name }] : [];
    });
    return { folders, next: typeof r.nextPageToken === 'string' ? r.nextPageToken : '' };
  }

  /** O que há dentro de várias pastas, com poucos pedidos. `limit` para uma pasta sem fim. */
  async inside(parents: string[], limit: number, signal?: AbortSignal): Promise<Map<string, DriveListing>> {
    const out = new Map(parents.map(id => [id, { folders: [], files: [] } as DriveListing])), links: { to: DriveListing; id: string; name: string }[] = [];
    let next = '', seen = 0, lost = false;
    do {
      const r = await this.json('/files', { q: `(${parents.map(id => `'${id}' in parents`).join(' or ')}) and trashed = false`, pageSize: '1000', spaces: 'drive',
        supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', fields: LIST, ...(next && { pageToken: next }) }, signal);
      for (const raw of Array.isArray(r.files) ? r.files as Raw[] : []) {
        seen++;
        const home = raw.parents?.find(p => out.has(p)) ?? (parents.length === 1 ? parents[0] : undefined), to = home && out.get(home);
        if (!to) { lost = true; continue; }
        if (raw.mimeType === FOLDER) { if (goodId(raw.id) && typeof raw.name === 'string') to.folders.push({ id: raw.id, name: raw.name }); continue; }
        if (raw.mimeType === SHORTCUT) {
          const target = raw.shortcutDetails;
          if (!goodId(target?.targetId) || typeof raw.name !== 'string') continue;
          if (target.targetMimeType === FOLDER) to.folders.push({ id: target.targetId, name: raw.name });
          else if (!target.targetMimeType?.startsWith('application/vnd.google-apps.')) links.push({ to, id: target.targetId, name: raw.name });
          continue;
        }
        const file = this.file(raw);
        if (file) to.files.push(file);
      }
      next = typeof r.nextPageToken === 'string' ? r.nextPageToken : '';
    } while (next && seen < limit);
    if (next) for (const l of out.values()) l.more = true;
    // Em pastas de outra pessoa o Drive às vezes não diz de qual pasta veio: aí vai uma por vez.
    if (lost && parents.length > 1) {
      for (const id of parents) out.set(id, (await this.inside([id], limit, signal)).get(id)!);
      return out;
    }
    // O atalho não traz tamanho nem MD5; os dados vêm do arquivo de verdade. Um atalho quebrado só fica de fora.
    for (let i = 0; i < links.length; i += 8) {
      const part = links.slice(i, i + 8), found = await Promise.all(part.map(link => this.about(link.id, signal).catch(err => { if (err instanceof DriveProblem && (err.code === 'gone' || err.code === 'denied')) return null; throw err; })));
      found.forEach((file, n) => { if (file) part[n].to.files.push(file); });
    }
    return out;
  }

  /** Como o arquivo está agora. Na lixeira conta como apagado. */
  async about(id: string, signal?: AbortSignal): Promise<DriveFile> {
    const raw = await this.json('/files/' + encodeURIComponent(id), { fields: ITEM, supportsAllDrives: 'true' }, signal) as Raw, file = raw.trashed ? null : this.file(raw);
    if (!file) throw new DriveProblem('gone');
    return file;
  }

  /** A pasta ainda existe e a conta a enxerga? Uma pasta apagada responderia só com uma lista vazia. */
  async alive(id: string, signal?: AbortSignal) {
    const raw = await this.json('/files/' + encodeURIComponent(id), { fields: ITEM, supportsAllDrives: 'true' }, signal) as Raw;
    if (raw.trashed || raw.mimeType !== FOLDER) throw new DriveProblem('gone');
  }

  /** Abre o conteúdo a partir de um ponto. Quem chama confere a resposta e repete quando for o caso. */
  open(id: string, from: number, signal: AbortSignal, to?: number) {
    return this.get('/files/' + encodeURIComponent(id), { alt: 'media', supportsAllDrives: 'true' }, signal,
      // Comprimido no caminho, o ponto de retomada não bateria com o arquivo.
      { 'accept-encoding': 'identity', ...((from || to !== undefined) && { range: `bytes=${from}-${to ?? ''}` }) }, 1, 30_000);
  }
  /** Os primeiros bytes de um arquivo pequeno (.cue, .m3u, app.xml…). */
  head(id: string, limit: number, signal?: AbortSignal) { return this.bytes(id, 0, limit, signal); }
  /** Um pedaço de um arquivo. Vazio quando o Drive não respeita o ponto pedido. */
  async bytes(id: string, from: number, limit: number, signal?: AbortSignal): Promise<Buffer> {
    for (let attempt = 0; ; attempt++) try {
      const res = await this.open(id, from, signal ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000), from + limit - 1), parts: Uint8Array[] = [];
      if (!res.ok || from && res.status !== 206) { await res.body?.cancel(); return Buffer.alloc(0); }
      let size = 0;
      for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) { parts.push(part); size += part.byteLength; if (size >= limit) break; }
      return Buffer.concat(parts).subarray(0, limit);
    } catch (err) {
      signal?.throwIfAborted();
      const problem = err instanceof DriveProblem || err instanceof LoginExpired || err instanceof CloudOffline ? problemOf(err) : new DriveProblem('offline');
      if (!problem.soft || attempt >= 3) throw problem;
      await sleep(this.pause * 2 ** attempt, signal);
    }
  }
  /** De quem é a conta. */
  async owner(signal?: AbortSignal) {
    const r = await this.json('/about', { fields: 'user(emailAddress,displayName)' }, signal);
    return String(r.user?.emailAddress ?? r.user?.displayName ?? 'Conta Google').slice(0, 120);
  }
}
