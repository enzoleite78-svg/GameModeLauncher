import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { app, shell } from 'electron';
import { newer, stableVersion, type UpdateSource } from './releases';

// O renderer não fornece repositório, URL, versão ou caminho de executável.
export function githubRepository(value: unknown) {
  const url = typeof value === 'string' ? value : (value as { url?: unknown } | null)?.url;
  const match = typeof url === 'string' && /^(?:git\+)?https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(url);
  return match && !/^\.{1,2}$/.test(match[2]) ? `${match[1]}/${match[2]}` : undefined;
}

async function regular(file: string) {
  const stat = await fs.lstat(file).catch(() => undefined);
  return !!stat?.isFile() && !stat.isSymbolicLink() && stat.nlink === 1;
}

async function digest(file: string) {
  const hash = createHash('sha512');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

// A pasta é privada do perfil. O hash também detecta cópias incompletas ou alteradas.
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

  async store(version: string, source: string, publishedHash: string) {
    if (!stableVersion(version) || !await regular(source) || Buffer.from(publishedHash, 'base64').length !== 64) {
      throw new Error('Instalador inválido.');
    }
    await this.prepare();
    const temporary = path.join(this.folder, `${randomUUID()}.download`);
    const checksum = `${temporary}.sha512`;
    try {
      await fs.copyFile(source, temporary, constants.COPYFILE_EXCL);
      const actual = await digest(temporary);
      if (actual !== Buffer.from(publishedHash, 'base64').toString('hex')) throw new Error('Instalador inválido.');
      await fs.writeFile(checksum, actual, { flag: 'wx' });
      await fs.rename(temporary, path.join(this.folder, `${version}.exe`));
      await fs.rename(checksum, path.join(this.folder, `${version}.sha512`));
    } finally {
      await Promise.all([fs.rm(temporary, { force: true }), fs.rm(checksum, { force: true })]);
    }
  }

  async previous(installed: string) {
    await this.prepare();
    const versions = (await fs.readdir(this.folder)).flatMap(file => file.endsWith('.exe') ? [file.slice(0, -4)] : [])
      .filter(version => newer(installed, version)).sort((a, b) => newer(a, b) ? -1 : 1);
    for (const version of versions) if (await this.available(version)) return version;
  }
}

export async function createUpdateSource(portable: boolean, busy: () => Promise<boolean>): Promise<UpdateSource | undefined> {
  if (!app.isPackaged || process.platform !== 'win32') return;
  const pkg = JSON.parse(await fs.readFile(path.join(app.getAppPath(), 'package.json'), 'utf8'));
  const repository = githubRepository(pkg.repository);
  const product = pkg.productName;
  const installed = app.getVersion();
  if (!repository || typeof product !== 'string' || !/^[A-Za-z0-9]+$/.test(product) || !stableVersion(installed)) return;
  const cache = new InstallerCache(path.join(app.getPath('userData'), 'updates'));
  const meta = path.join(cache.folder, 'status.json');
  const { autoUpdater } = portable ? { autoUpdater: undefined } : await import('electron-updater');
  if (autoUpdater) {
    // O instalador só é iniciado pelo comando explícito, inclusive ao sair do app.
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.allowDowngrade = false;
    autoUpdater.allowPrerelease = false;
    autoUpdater.logger = null;
    autoUpdater.on('error', () => { /* A rejeição é tratada pelo serviço de releases. */ });
  }
  async function readStatus() {
    await cache.prepare();
    if (!await regular(meta) || (await fs.stat(meta)).size > 4096) return {};
    try {
      const entry = JSON.parse(await fs.readFile(meta, 'utf8'));
      return {
        checked: typeof entry.checked === 'number' && Number.isSafeInteger(entry.checked) ? entry.checked : undefined,
        tag: typeof entry.tag === 'string' && stableVersion(entry.tag.replace(/^v/, '')) ? entry.tag : undefined,
      } as { checked?: number; tag?: string };
    } catch { return {}; }
  }
  async function writeStatus(patch: { checked?: number; tag?: string }) {
    const next = { ...await readStatus(), ...patch };
    const tmp = path.join(cache.folder, `${randomUUID()}.status`);
    try {
      await fs.writeFile(tmp, JSON.stringify(next), { flag: 'wx' });
      await fs.rename(tmp, meta);
    } finally { await fs.rm(tmp, { force: true }); }
  }
  let hash: string | undefined;
  return {
    portable, installed, busy,
    lastCheck: async () => (await readStatus()).checked ?? 0,
    saveCheck: checked => writeStatus({ checked }),
    offered: async () => {
      const version = (await readStatus()).tag?.replace(/^v/, '');
      if (newer(version, installed) && (portable || await cache.available(version))) return version;
    },
    check: async () => {
      if (autoUpdater) {
        const result = await autoUpdater.checkForUpdates();
        const update = result?.updateInfo;
        const file = update?.files.find(item => item.url.split('/').at(-1) === `${product}-${update.version}-Instalador.exe`);
        hash = file?.sha512;
        if (newer(update?.version, installed) && !hash) throw new Error('Release sem instalador compatível.');
        return update?.version;
      }
      const result = await fetch(`https://api.github.com/repos/${repository}/releases/latest`, {
        redirect: 'error', signal: AbortSignal.timeout(12000), headers: { Accept: 'application/vnd.github+json' },
      });
      if (!result.ok) throw new Error('Não foi possível consultar a release.');
      const tag: unknown = (await result.json()).tag_name;
      const version = typeof tag === 'string' ? tag.replace(/^v/, '') : undefined;
      if (typeof tag === 'string' && newer(version, installed)) {
        await writeStatus({ tag });
        return version;
      }
      await writeStatus({ tag: '' });
    },
    download: async version => {
      if (!autoUpdater || !hash) throw new Error('Instalador indisponível.');
      // O updater já confere o SHA-512 publicado. Conferimos novamente ao guardar a cópia persistente.
      const saved = await cache.available(version);
      if (!saved || await digest(saved) !== Buffer.from(hash, 'base64').toString('hex')) {
        const [file] = await autoUpdater.downloadUpdate();
        await cache.store(version, file, hash);
      }
      await writeStatus({ tag: version });
    },
    previous: () => cache.previous(installed),
    apply: async version => {
      const file = await cache.available(version, true);
      // Reconfere depois da leitura do arquivo, pois outro jogo pode ter começado nesse intervalo.
      if (!file) throw new Error('O instalador salvo está ausente ou danificado.');
      if (await busy()) throw new Error('Feche o jogo antes de atualizar.');
      await new Promise<void>((resolve, reject) => {
        const child = spawn(file, ['--updated', '--force-run'], { detached: true, stdio: 'ignore', shell: false });
        child.once('error', () => reject(new Error('Não foi possível abrir o instalador.')));
        child.once('spawn', () => { child.unref(); resolve(); });
      });
      app.quit();
    },
    viewRelease: async version => {
      const tag = (await readStatus()).tag;
      if (tag?.replace(/^v/, '') !== version) throw new Error('Release indisponível.');
      await shell.openExternal(`https://github.com/${repository}/releases/tag/${tag}`);
    },
  };
}
