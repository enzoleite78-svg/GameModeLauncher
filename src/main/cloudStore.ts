// Onde a nuvem mora (v1.7): Google Drive da pessoa ou, nos testes, uma pasta. Mesmo desenho do GameModeSync.
// No Drive tudo fica em GameModeHub: os saves em Saves e os dados do launcher em Configs. Um caminho comum é dos saves;
// começando com "/" ele conta a partir de GameModeHub.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { swapIn, within } from './cloudFiles';

export interface Read { data: Buffer; tag: string }
/** Outro aparelho gravou no meio. */
export class CloudRace extends Error { constructor() { super('Outro aparelho enviou este jogo ao mesmo tempo. Nada foi perdido: sincronize de novo.'); } }
export class CloudOffline extends Error { constructor() { super('Sem conexão com a nuvem.'); } }
export class LoginExpired extends Error { constructor() { super('O login do Google venceu. Entre de novo nas Configurações.'); } }

export interface CloudStore {
  read(file: string, signal?: AbortSignal): Promise<Read | null>;
  /** `tag`: null grava sempre, '' só se ainda não existir, outro valor só se a versão atual for essa. */
  write(file: string, data: Buffer, tag: string | null, signal?: AbortSignal): Promise<void>;
  upload(file: string, local: string, signal?: AbortSignal): Promise<void>;
  /** false = não existe. */
  download(file: string, local: string, signal?: AbortSignal): Promise<boolean>;
  list(folder: string, signal?: AbortSignal): Promise<string[]>;
  remove(file: string, signal?: AbortSignal): Promise<void>;
}

const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex');
const missing = (err: unknown) => (err as NodeJS.ErrnoException).code === 'ENOENT';

/** Uma pasta no papel da nuvem. */
export class FolderStore implements CloudStore {
  constructor(private readonly folder: string) {}
  private at(file: string) { return file.startsWith('/') ? within(path.join(this.folder, 'GameModeHub'), file.slice(1)) : within(path.join(this.folder, 'GameModeSync'), file); }
  async read(file: string) {
    try { const data = await fs.readFile(this.at(file)); return { data, tag: md5(data) }; }
    catch (err) { if (missing(err)) return null; throw err; }
  }
  async write(file: string, data: Buffer, tag: string | null) {
    const target = this.at(file);
    if (tag !== null && ((await this.read(file))?.tag ?? '') !== tag) throw new CloudRace();
    await fs.mkdir(path.dirname(target), { recursive: true });
    const temp = target + '.' + randomUUID().slice(0, 8) + '.gms-tmp';
    await fs.writeFile(temp, data);
    await swapIn(temp, target);
  }
  async upload(file: string, local: string) {
    const target = this.at(file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(local, target);
  }
  async download(file: string, local: string) {
    try { await fs.copyFile(this.at(file), local); return true; } catch (err) { if (missing(err)) return false; throw err; }
  }
  async list(folder: string) {
    try { return (await fs.readdir(this.at(folder))).filter(n => !n.endsWith('.gms-tmp')); } catch (err) { if (missing(err)) return []; throw err; }
  }
  async remove(file: string) { await fs.unlink(this.at(file)).catch(err => { if (!missing(err)) throw err; }); }
}

// ---------- Google ----------
export interface GoogleKey { id: string; secret: string }
/** Arquivo baixado do Google Cloud: {"installed":{"client_id":…,"client_secret":…}}. */
export function googleKey(raw: unknown): GoogleKey | null {
  try {
    const root = typeof raw === 'string' ? JSON.parse(raw.replace(/^\uFEFF/, '')) : raw, k = root?.installed ?? root;
    const id = k?.client_id, secret = k?.client_secret ?? '';
    return typeof id === 'string' && /^[\w.-]{10,200}\.apps\.googleusercontent\.com$/.test(id) && typeof secret === 'string' && secret.length <= 200 && /^[\w-]*$/.test(secret) ? { id, secret } : null;
  } catch { return null; }
}
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
export interface GoogleHosts { login: string; token: string; api: string; upload: string }
export const HOSTS: GoogleHosts = { login: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token',
  api: 'https://www.googleapis.com/drive/v3', upload: 'https://www.googleapis.com/upload/drive/v3' };
/** Guarda o token de longa duração cifrado. */
export interface Vault { read(): Promise<string | null>; save(token: string | null): Promise<void> }

const page = (text: string) => `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>GameModeLauncher</title></head>
<body style="font-family:Segoe UI,sans-serif;background:#0b1118;color:#e8f2fa;text-align:center;padding-top:15vh"><h1>GameModeLauncher</h1><p style="font-size:18px">${text}</p></body></html>`;

export class GoogleLogin {
  private access: { token: string; until: number } | null = null;
  private renewing?: Promise<string>;
  constructor(private readonly key: () => Promise<GoogleKey | null>, private readonly vault: Vault, private readonly hosts = HOSTS, private readonly request: typeof fetch = fetch,
    /** Permissão pedida ao Google. A dos saves é o padrão. */
    private readonly scope = SCOPE) {}

  /** Abre o navegador na página do Google. A senha nunca passa pelo launcher. */
  async enter(open: (url: string) => Promise<unknown>, signal: AbortSignal) {
    const key = await this.key();
    if (!key) throw new Error('Falta a chave do Google.');
    const verifier = randomBytes(32).toString('base64url'), state = randomBytes(16).toString('base64url');
    const server = http.createServer();
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const back = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      const code = new Promise<string>((resolve, reject) => {
        const stop = () => reject(new Error(signal.reason instanceof Error && signal.reason.name === 'TimeoutError' ? 'O Google não respondeu em 5 minutos. Tente de novo.' : 'Login cancelado.'));
        if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
        server.on('request', (req, res) => {
          const answer = (status: number, text: string) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', connection: 'close' }); res.end(page(text)); };
          const url = new URL(req.url ?? '/', back), q = url.searchParams;
          if (req.method !== 'GET' || url.pathname !== '/' || q.get('state') !== state) return answer(404, 'Nada aqui.');
          if (q.has('error')) { answer(200, 'Você não autorizou. Pode fechar esta aba.'); return reject(new Error('Você não autorizou o acesso no Google.')); }
          if (q.has('scope') && !q.get('scope')!.split(' ').includes(this.scope)) {
            answer(200, 'Faltou marcar a permissão do Google Drive. Volte ao launcher e tente de novo.');
            return reject(new Error('Faltou marcar a permissão do Google Drive. Tente de novo e marque a caixinha.'));
          }
          if (!q.get('code')) return answer(400, 'Faltou o código.');
          answer(200, (this.scope === SCOPE ? 'Pronto! Sua nuvem está conectada.' : 'Pronto! Seu Google Drive está conectado.') + ' Pode fechar esta aba e voltar ao launcher.');
          resolve(q.get('code')!);
        });
      });
      code.catch(() => {});
      await open(this.hosts.login + '?' + new URLSearchParams({ client_id: key.id, redirect_uri: back, response_type: 'code', scope: this.scope, state,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent' }));
      const reply = await this.post({ code: await code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: back }, key);
      if (typeof reply?.refresh_token !== 'string') throw new Error('O Google recusou o login. Tente de novo.');
      await this.vault.save(reply.refresh_token);
      this.keep(reply);
    } finally { server.close(); server.closeAllConnections(); }
  }

  private keep(reply: Record<string, unknown>) {
    this.access = { token: String(reply.access_token), until: Date.now() + (Number(reply.expires_in) || 3000) * 1000 - 120_000 };
    return this.access.token;
  }
  private async post(fields: Record<string, string>, key: GoogleKey) {
    const res = await this.request(this.hosts.token, { method: 'POST', body: new URLSearchParams({ client_id: key.id, ...(key.secret && { client_secret: key.secret }), ...fields }), signal: AbortSignal.timeout(20_000) })
      .catch(() => { throw new CloudOffline(); });
    const body = await res.json().catch(() => null) as Record<string, unknown> | null;
    if (res.ok) return body;
    if (body?.error === 'invalid_grant') return { error: 'invalid_grant' };
    if (res.status >= 500 || res.status === 429) throw new CloudOffline();
    // A resposta do Google não vai para a tela nem para o registro.
    throw new Error('O Google recusou o login. Confira o arquivo da chave.');
  }
  async token(force = false) {
    if (!force && this.access && Date.now() < this.access.until) return this.access.token;
    return this.renewing ??= (async () => {
      const [key, saved] = await Promise.all([this.key(), this.vault.read()]);
      if (!key || !saved) throw new LoginExpired();
      const reply = await this.post({ refresh_token: saved, grant_type: 'refresh_token' }, key);
      if (typeof reply?.access_token !== 'string') { this.access = null; await this.vault.save(null); throw new LoginExpired(); }
      return this.keep(reply);
    })().finally(() => { this.renewing = undefined; });
  }
  async leave() { this.access = null; await this.vault.save(null); }
}

interface Item { id: string; name: string; mimeType?: string; md5Checksum?: string }
const FOLDER = 'application/vnd.google-apps.folder';
const HUB = 'GameModeHub', SAVES = 'Saves', OLD = 'GameModeSync';
const quote = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(signal.reason); }, { once: true });
});

export class DriveStore implements CloudStore {
  private folders = new Map<string, string>();
  private making: Promise<unknown> = Promise.resolve();
  private finding: Promise<unknown> = Promise.resolve();
  /** Id da pasta antiga (GameModeSync, solta no Drive) enquanto ela ainda não mudou de lugar. */
  private old = '';
  private tried = 0;
  /** Aparelhos que precisam atualizar antes de a pasta mudar. */
  waiting: string[] = [];
  /** Onde os saves estão, para a tela. Vazio = ainda não procurou. */
  place = '';
  /** Procura a pasta dos saves sem criar nada. */
  async locate(signal?: AbortSignal) { if (!await this.root(false, signal)) this.place = HUB + '/' + SAVES; }
  constructor(private readonly login: Pick<GoogleLogin, 'token'>, private readonly hosts = HOSTS, private readonly request: typeof fetch = fetch, private readonly pause = 600) {}

  private async send(url: string, init: RequestInit = {}, signal?: AbortSignal, wait = 60_000): Promise<Response> {
    let renewed = false;
    for (let attempt = 0; ; attempt++) {
      const token = await this.login.token();
      const timeout = AbortSignal.timeout(wait);
      let res: Response;
      try { res = await this.request(url, { ...init, headers: { ...init.headers, authorization: 'Bearer ' + token }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout }); }
      catch { signal?.throwIfAborted(); throw new CloudOffline(); }
      if (res.ok) return res;
      const text = await res.text().catch(() => '');
      if (res.status === 401 && !renewed) { renewed = true; await this.login.token(true); continue; }
      const busy = res.status === 429 || res.status >= 500 || res.status === 403 && /ateLimitExceeded/.test(text);
      if (busy && attempt < 4) { await sleep(this.pause * 2 ** attempt + Math.random() * this.pause / 2, signal); continue; }
      if (busy) throw new CloudOffline();
      if (res.status === 404) this.folders.clear();
      throw new Error(/storageQuotaExceeded/.test(text) ? 'O seu Google Drive está cheio.' : `O Google Drive recusou o pedido (${res.status}).`);
    }
  }
  private json = async (url: string, init?: RequestInit, signal?: AbortSignal) => await (await this.send(url, init, signal)).json() as Record<string, any>;

  private async children(parent: string, name: string | null, signal?: AbortSignal) {
    const q = `'${quote(parent)}' in parents and trashed = false` + (name === null ? '' : ` and name = '${quote(name)}'`), found: Item[] = [];
    let next = '';
    do {
      const r = await this.json(`${this.hosts.api}/files?` + new URLSearchParams({ q, orderBy: 'createdTime', pageSize: '1000', spaces: 'drive',
        fields: 'nextPageToken,files(id,name,mimeType,md5Checksum,size)', ...(next && { pageToken: next }) }), undefined, signal);
      found.push(...r.files as Item[]);
      next = r.nextPageToken ?? '';
    } while (next);
    return found;
  }
  private find = async (parent: string, name: string, folder: boolean, signal?: AbortSignal) =>
    (await this.children(parent, name, signal)).find(f => (f.mimeType === FOLDER) === folder);

  private make = (parent: string, name: string, signal?: AbortSignal) => {
    // Uma criação por vez: dois pedidos juntos não fazem duas pastas com o mesmo nome. Entre aparelhos vale a mais antiga.
    const make = this.making.catch(() => {}).then(async () => {
      const there = async () => (await this.find(parent, name, true, signal))?.id;
      const mine = await there() ?? (await this.json(this.hosts.api + '/files?fields=id', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, mimeType: FOLDER, parents: [parent] }) }, signal)).id as string;
      return await there() ?? mine;
    });
    this.making = make;
    return make;
  };

  /** A pasta dos saves: GameModeHub/Saves ou, até todos os aparelhos atualizarem, a antiga GameModeSync. */
  private root(create: boolean, signal?: AbortSignal): Promise<string | null> {
    const ready = () => this.old && Date.now() - this.tried > 600_000 ? undefined : this.folders.get('');
    const now = ready();
    if (now) return Promise.resolve(now);
    const find = this.finding.catch(() => {}).then(async () => {
      const known = this.folders.get(''), done = ready();
      if (done) return done;
      const hub = (await this.find('root', HUB, true, signal))?.id;
      let saves = hub && (await this.find(hub, SAVES, true, signal))?.id;
      if (!saves) {
        const old = (await this.find('root', OLD, true, signal))?.id;
        if (old) {
          // O id não muda com a pasta: quem já estava com ela aberta continua gravando no lugar certo.
          this.tried = Date.now();
          this.old = await this.move(old, signal) ? '' : old;
          saves = old;
        } else {
          if (!create) return null;
          saves = await this.make(await this.make('root', HUB, signal), SAVES, signal);
        }
      } else { this.old = ''; this.waiting = []; }
      if (known && known !== saves) this.folders.clear();
      this.folders.set('', saves);
      this.place = this.old ? OLD : HUB + '/' + SAVES;
      return saves;
    });
    this.finding = find;
    return find;
  }
  /** Leva a pasta antiga inteira para o lugar novo num pedido só, sem copiar nem apagar. false = ainda não. */
  private async move(old: string, signal?: AbortSignal) {
    try {
      this.waiting = await this.late(old, signal);
      if (this.waiting.length) return false;
      const hub = await this.make('root', HUB, signal), there = (await this.find(hub, SAVES, true, signal))?.id;
      if (there) return there === old;
      const parents = ((await this.json(`${this.hosts.api}/files/${old}?fields=parents`, undefined, signal)).parents ?? []) as string[];
      await this.send(`${this.hosts.api}/files/${old}?` + new URLSearchParams({ fields: 'id', addParents: hub, ...(parents.length && { removeParents: parents.join(',') }) }),
        { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: SAVES }) }, signal);
      return true;
    } catch (err) { if (err instanceof LoginExpired) throw err; signal?.throwIfAborted(); return false; }
  }
  /** Quem usou a nuvem nos últimos 60 dias e ainda procura a pasta antiga. O que não dá para ler conta como atrasado. */
  private async late(old: string, signal?: AbortSignal) {
    const devices = (await this.find(old, 'aparelhos', true, signal))?.id, out: string[] = [];
    for (const f of devices ? await this.children(devices, null, signal) : []) {
      if (!f.name.endsWith('.json')) continue;
      const text = await (await this.send(`${this.hosts.api}/files/${f.id}?alt=media`, {}, signal)).text();
      let d: Record<string, unknown> | null = null;
      try { d = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { /* ilegível */ }
      if (d && Date.now() - (Date.parse(String(d.vistoUtc ?? '')) || 0) > 60 * 86_400_000) continue;
      const [major = 0, minor = 0] = String(d?.versao ?? '').split('.').map(Number);
      if (d?.programa === 'GameModeLauncher' || major > 0 || minor >= 16) continue;
      out.push(String(d?.nome || f.name.slice(0, -5).slice(0, 8)).slice(0, 60));
    }
    return out;
  }

  private async folder(folder: string, create: boolean, signal?: AbortSignal): Promise<string | null> {
    const own = folder.startsWith('/'), base = own ? 'root' : await this.root(create, signal);
    if (!base) return null;
    let id = base, done = own ? '//' : '';
    for (const part of [...(own ? [HUB] : []), ...folder.split('/').filter(Boolean)]) {
      done += '/' + part;
      let found = this.folders.get(done);
      if (!found) {
        found = (await this.find(id, part, true, signal))?.id;
        if (!found) {
          if (!create) return null;
          found = await this.make(id, part, signal);
        }
        this.folders.set(done, found!);
      }
      id = found!;
    }
    return id;
  }
  private split = (file: string) => { const i = file.lastIndexOf('/'); return [file.slice(0, Math.max(0, i)), file.slice(i + 1)] as const; };
  private async file(file: string, signal?: AbortSignal) {
    const [dir, name] = this.split(file), parent = await this.folder(dir, false, signal);
    return parent ? await this.find(parent, name, false, signal) : undefined;
  }

  async read(file: string, signal?: AbortSignal) {
    const f = await this.file(file, signal);
    if (!f) return null;
    const data = Buffer.from(await (await this.send(`${this.hosts.api}/files/${f.id}?alt=media`, {}, signal)).arrayBuffer());
    return { data, tag: md5(data) };
  }
  private async put(file: string, body: () => BodyInit, size: number, tag: string | null, signal?: AbortSignal) {
    const [dir, name] = this.split(file), parent = (await this.folder(dir, true, signal))!, old = await this.find(parent, name, false, signal);
    if (tag !== null && (old?.md5Checksum ?? '').toLowerCase() !== tag) throw new CloudRace();
    for (let attempt = 0; ; attempt++) {
      const start = await this.send(`${this.hosts.upload}/files${old ? '/' + old.id : ''}?uploadType=resumable&fields=id`, { method: old ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json', 'x-upload-content-type': 'application/octet-stream', 'x-upload-content-length': String(size) },
        body: JSON.stringify(old ? {} : { name, parents: [parent] }) }, signal);
      const session = start.headers.get('location');
      if (!session || new URL(session).host !== new URL(this.hosts.upload).host) throw new Error('O Google não abriu o envio.');
      const res = await this.request(session, { method: 'PUT', body: body(), headers: { 'content-type': 'application/octet-stream', 'content-length': String(size) }, signal, duplex: 'half' } as RequestInit)
        .catch(() => { signal?.throwIfAborted(); return null; });
      if (res?.ok) return;
      if ((!res || res.status === 429 || res.status >= 500) && attempt < 3) { await sleep(this.pause * 2 ** attempt, signal); continue; }
      if (!res || res.status >= 500) throw new CloudOffline();
      throw new Error(/storageQuotaExceeded/.test(await res.text().catch(() => '')) ? 'O seu Google Drive está cheio.' : `O Google Drive recusou o envio (${res.status}).`);
    }
  }
  write(file: string, data: Buffer, tag: string | null, signal?: AbortSignal) { return this.put(file, () => new Uint8Array(data), data.length, tag, signal); }
  async upload(file: string, local: string, signal?: AbortSignal) {
    await this.put(file, () => Readable.toWeb(createReadStream(local)) as unknown as BodyInit, (await fs.stat(local)).size, null, signal);
  }
  async download(file: string, local: string, signal?: AbortSignal) {
    const f = await this.file(file, signal);
    if (!f) return false;
    const res = await this.send(`${this.hosts.api}/files/${f.id}?alt=media`, {}, signal, 30 * 60_000);
    await pipeline(Readable.fromWeb(res.body as never), createWriteStream(local));
    return true;
  }
  async list(folder: string, signal?: AbortSignal) {
    const id = await this.folder(folder, false, signal);
    return id ? [...new Set((await this.children(id, null, signal)).map(f => f.name))] : [];
  }
  /** Vai para a lixeira do Drive, nunca apaga de vez. */
  async remove(file: string, signal?: AbortSignal) {
    const f = await this.file(file, signal);
    if (f) await this.send(`${this.hosts.api}/files/${f.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"trashed":true}' }, signal);
  }
  /** De quem é a conta e quanto espaço ela tem. */
  async about(signal?: AbortSignal) {
    const r = await this.json(this.hosts.api + '/about?fields=user(emailAddress,displayName),storageQuota', undefined, signal);
    const limit = Number(r.storageQuota?.limit) || 0, usage = Number(r.storageQuota?.usage) || 0;
    return { name: String(r.user?.emailAddress ?? r.user?.displayName ?? 'Conta Google').slice(0, 120), free: limit ? Math.max(0, limit - usage) : null };
  }
}
