import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { app, shell } from 'electron';
import { executable } from './modApps';
import { newer, stableVersion, type UpdateSource } from './releases';

const HUB_PAGE = 'https://github.com/enzoleite78-svg/GameModeHub/releases/latest';

// O renderer não fornece URL, versão ou caminho de executável.
async function regular(file: string) {
  const stat = await fs.lstat(file).catch(() => undefined);
  return !!stat?.isFile() && !stat.isSymbolicLink() && stat.nlink === 1;
}

async function digest(file: string) {
  const hash = createHash('sha512');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

/** Os instaladores já usados neste PC, guardados por build/updates.nsh para voltar à versão anterior sem rede. */
export class InstallerCache {
  constructor(readonly folder: string) {}

  async prepare() {
    await fs.mkdir(this.folder, { recursive: true });
    const stat = await fs.lstat(this.folder);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Pasta de atualizações inválida.');
  }

  async available(version: string, verify = false) {
    if (!stableVersion(version)) return;
    await this.prepare();
    const exe = path.join(this.folder, `${version}.exe`), checksum = path.join(this.folder, `${version}.sha512`);
    if (!await regular(exe) || !await regular(checksum) || (await fs.stat(checksum)).size > 140) return;
    const expected = (await fs.readFile(checksum, 'utf8')).trim().toLowerCase();
    if (!/^[a-f0-9]{128}$/.test(expected) || (verify && expected !== await digest(exe))) return;
    return exe;
  }

  async previous(installed: string) {
    await this.prepare();
    const versions = (await fs.readdir(this.folder)).flatMap(file => file.endsWith('.exe') ? [file.slice(0, -4)] : [])
      .filter(version => newer(installed, version)).sort((a, b) => newer(a, b) ? -1 : 1);
    for (const version of versions) if (await this.available(version)) return version;
  }
}

/** A versão publicada no depósito de onde o GameModeHub baixa. */
export async function publishedVersion(repo: string, product: string, get: typeof fetch = fetch) {
  const answer = await get(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { accept: 'application/vnd.github+json', 'user-agent': product }, signal: AbortSignal.timeout(15000) });
  if (!answer.ok) throw new Error('Consulta recusada.');
  const { tag_name: tag, assets } = await answer.json() as { tag_name?: unknown; assets?: { name?: unknown }[] };
  const version = typeof tag === 'string' ? tag.replace(/^v/, '') : '';
  if (!stableVersion(version) || !assets?.some(a => a?.name === `${product}-${version}-Instalador.exe`)) throw new Error('Release sem instalador compatível.');
  return version;
}

/** Onde está o GameModeHub: ele anota o próprio caminho toda vez que abre (1.3 ou mais novo). */
export async function findHub(local: string) {
  const file = (await fs.readFile(path.join(local, 'GameModeHubCentral', 'hub.txt'), 'utf8').catch(() => '')).trim();
  return /^GameModeHub[^\\/]*\.exe$/i.test(path.basename(file)) && await executable(file) ? file : undefined;
}

const start = (file: string, args: string[], cwd?: string) => new Promise<void>((resolve, reject) => {
  const child = spawn(file, args, { cwd, detached: true, stdio: 'ignore', shell: false });
  child.once('error', reject);
  child.once('spawn', () => { child.unref(); resolve(); });
});

export async function createUpdateSource(busy: () => Promise<boolean>, local: string): Promise<UpdateSource | undefined> {
  if (!app.isPackaged || process.platform !== 'win32') return;
  const pkg = JSON.parse(await fs.readFile(path.join(app.getAppPath(), 'package.json'), 'utf8'));
  const product = pkg.productName, installed = app.getVersion();
  const repo = /^https:\/\/github\.com\/([\w-]+\/[\w.-]+)$/.exec(typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url ?? '')?.[1];
  if (!repo || typeof product !== 'string' || !/^[A-Za-z0-9]+$/.test(product) || !stableVersion(installed)) return;
  const cache = new InstallerCache(path.join(app.getPath('userData'), 'updates'));
  const meta = path.join(cache.folder, 'status.json');
  interface Status { checked?: number; tag?: string; told?: string }
  async function readStatus(): Promise<Status> {
    await cache.prepare();
    if (!await regular(meta) || (await fs.stat(meta)).size > 4096) return {};
    try {
      const entry = JSON.parse(await fs.readFile(meta, 'utf8')), version = (v: unknown) => typeof v === 'string' && stableVersion(v.replace(/^v/, '')) ? v : undefined;
      return { checked: Number.isSafeInteger(entry.checked) ? entry.checked : undefined, tag: version(entry.tag), told: version(entry.told) };
    } catch { return {}; }
  }
  async function writeStatus(patch: Status) {
    const next = { ...await readStatus(), ...patch };
    const tmp = path.join(cache.folder, `${randomUUID()}.status`);
    try {
      await fs.writeFile(tmp, JSON.stringify(next), { flag: 'wx' });
      await fs.rename(tmp, meta);
    } finally { await fs.rm(tmp, { force: true }); }
  }
  return {
    installed, busy,
    lastCheck: async () => (await readStatus()).checked ?? 0,
    saveCheck: checked => writeStatus({ checked }),
    offered: async () => (await readStatus()).tag?.replace(/^v/, ''),
    check: async () => {
      const version = await publishedVersion(repo + '-Arquivos', product);
      await writeStatus({ tag: version });
      return version;
    },
    firstTime: async version => {
      if ((await readStatus()).told === version) return false;
      await writeStatus({ told: version });
      return true;
    },
    previous: () => cache.previous(installed),
    openHub: async () => {
      const hub = await findHub(local);
      if (hub && await start(hub, ['--programa', product], path.dirname(hub)).then(() => true, () => false)) { app.quit(); return true; }
      await shell.openExternal(HUB_PAGE);
      return false;
    },
    rollback: async version => {
      const file = await cache.available(version, true);
      // Reconfere depois da leitura do arquivo, pois outro jogo pode ter começado nesse intervalo.
      if (!file) throw new Error('O instalador salvo está ausente ou danificado.');
      if (await busy()) throw new Error('Feche o jogo antes de atualizar.');
      await start(file, ['--updated', '--force-run']).catch(() => { throw new Error('Não foi possível abrir o instalador.'); });
      app.quit();
    },
  };
}
