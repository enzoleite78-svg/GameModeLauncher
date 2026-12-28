// Liga o Modo Console (consoleMode.ts) ao Windows. Em testes e capturas, tudo aqui é de mentira.
import { app, shell } from 'electron';
import { spawn as spawnProcess, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import fs from 'node:fs/promises';
import { freemem, totalmem } from 'node:os';
import path from 'node:path';
import { WINLOGON, windowsTools } from './consoleGuard';
import { ConsoleMode } from './consoleMode';
import { ConsoleShortcut } from './consoleShortcut';
import { deleteValue, HKCU, HKLM, listValues, readText, writeText } from './native/registry';
import { leaveWindows, processCount, processTarget, sessionStart, taskbarOpen } from './native/windows';
import { isOpen } from './programs';
import { safeMode } from './safeBoot';
import { startupApps, type StartupApp, type StartupEntry } from './startupApps';

export function createConsoleMode(o: { dir: string; pretend: boolean; session: boolean; flush(): Promise<unknown> }) {
  // CONSOLE_FIXTURE=1, só com telas de mentira: como se esta entrada tivesse sido pelo Modo Console.
  const fakeConsole = { user: null as string | null, bar: process.env.CONSOLE_FIXTURE !== '1' };
  const windowsDir = process.env.SystemRoot ?? 'C:\\Windows', policies = 'Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\System';
  const detached = (file: string, list: string[], cwd: string, env?: NodeJS.ProcessEnv) => new Promise<boolean>(done => {
    try {
      const p = spawnProcess(file, list, { cwd, env, shell: false, detached: true, stdio: 'ignore' });
      p.once('spawn', () => { p.unref(); done(true); });
      p.once('error', () => done(false));
    } catch { done(false); }
  });
  const consoleTools = windowsTools(windowsDir);
  // O modo seguro não carrega partes nativas: ali o `reg` do Windows basta para ver se o valor é nosso e tirá-lo.
  const reg = (...list: string[]) => spawnSync(consoleTools.reg, list, { shell: false, windowsHide: true, encoding: 'latin1', timeout: 5000 });
  const safeShellIO = {
    shell: () => ({ user: /\sREG_(?:EXPAND_)?SZ\s+(.*\S)/.exec(reg('query', 'HKCU\\' + WINLOGON, '/v', 'Shell').stdout ?? '')?.[1] ?? null, machine: null, ruled: false }),
    setShell: (value: string | null) => reg(...value === null ? ['delete', 'HKCU\\' + WINLOGON, '/v', 'Shell', '/f'] : ['add', 'HKCU\\' + WINLOGON, '/v', 'Shell', '/t', 'REG_SZ', '/d', value, '/f']).status === 0,
  };
  return new ConsoleMode({
    dir: o.dir, launcher: process.execPath, tools: consoleTools, safe: safeMode, packaged: o.pretend || app.isPackaged && process.platform === 'win32',
    session: o.pretend ? !fakeConsole.bar : o.session, quit: () => app.quit(),
    icon: new ConsoleShortcut({
      // De mentira: uma pasta do perfil de teste, nunca a área de trabalho de verdade.
      desktop: () => { if (!o.pretend) return app.getPath('desktop'); const dir = path.join(app.getPath('userData'), 'area-de-trabalho'); mkdirSync(dir, { recursive: true }); return dir; },
      exe: process.execPath, dir: o.dir, icon: app.isPackaged ? path.join(process.resourcesPath, 'console.ico') : path.join(__dirname, '../../build/console.ico'),
      read: file => shell.readShortcutLink(file), write: (file, link) => shell.writeShortcutLink(file, 'create', link),
    }),
    io: o.pretend ? {
      shell: () => ({ user: fakeConsole.user, machine: 'explorer.exe', ruled: false }), setShell: value => { fakeConsole.user = value; return true; },
      taskbar: () => fakeConsole.bar, explorer: async () => fakeConsole.bar = !existsSync(path.join(app.getPath('userData'), 'sem-area')), rehearse: async () => true, power: async () => true, guarded: () => false,
      apps: async () => ['GameModeSync', 'Conversa', 'Programa do controle'].map((name, i) => ({ id: String(i).repeat(16), name, file: 'C:\\Apps\\' + name + '.exe', args: [] })),
      isOpen: () => false, open: async () => true, sample: () => ({ memoryMb: fakeConsole.bar ? 5200 : 4100, totalMb: 32768, processes: fakeConsole.bar ? 210 : 140 }), entered: () => 0, wait: async () => {},
    } : {
      ...safeMode ? safeShellIO : {
      shell: () => ({ user: readText(HKCU, WINLOGON, 'Shell'), machine: readText(HKLM, WINLOGON, 'Shell'), ruled: [HKCU, HKLM].some(root => !!readText(root, policies, 'Shell')) }),
      setShell: value => value === null ? deleteValue(HKCU, WINLOGON, 'Shell') : writeText(HKCU, WINLOGON, 'Shell', value),
      },
      taskbar: taskbarOpen,
      // Sem as variáveis internas do Electron: tudo o que a pessoa abrir depois as herdaria.
      explorer: () => detached(consoleTools.explorer, [], windowsDir, Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(?:ELECTRON|CHROME)_/i.test(k)))),
      rehearse: guard => new Promise(done => {
        const p = spawnProcess(consoleTools.cmd, [`/d /c call "${guard}" --teste`], { shell: false, windowsHide: true, windowsVerbatimArguments: true, stdio: 'ignore', timeout: 10000 });
        p.once('error', () => done(false)); p.once('exit', code => done(code === 77));
      }),
      power: async kind => { await o.flush(); return leaveWindows(kind); },
      guarded: () => processTarget(process.ppid)?.file.toLowerCase() === consoleTools.cmd.toLowerCase(),
      apps: listStartup, isOpen: file => isOpen(file), open: item => detached(item.file, item.args, path.dirname(item.file)),
      sample: () => ({ memoryMb: Math.round((totalmem() - freemem()) / 1048576), totalMb: Math.round(totalmem() / 1048576), processes: processCount() }),
      entered: sessionStart, wait: ms => new Promise(r => setTimeout(r, ms)),
    },
  });
  /** Só leitura, e só os que estão ligados no Windows. */
  async function listStartup(): Promise<StartupApp[]> {
    const base = 'Software\\Microsoft\\Windows\\CurrentVersion\\', approved = base + 'Explorer\\StartupApproved\\', entries: StartupEntry[] = [];
    // O Gerenciador de Tarefas marca os desligados com o primeiro byte ímpar.
    const off = (root: typeof HKCU, name: string) => new Set(listValues(root, approved + name).filter(v => v.data[0] & 1).map(v => v.name.toLowerCase()));
    for (const [place, root, key, flags] of [['usuario', HKCU, base + 'Run', 'Run'], ['pc', HKLM, base + 'Run', 'Run'], ['pc32', HKLM, 'Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run', 'Run32']] as const) {
      const skip = off(root, flags);
      for (const v of listValues(root, key)) if (v.text && v.name && !skip.has(v.name.toLowerCase())) entries.push({ place, name: v.name, command: v.text });
    }
    const menu = ['Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup'];
    for (const [place, root, folder] of [['pasta', HKCU, path.join(app.getPath('appData'), ...menu)], ['pasta-pc', HKLM, path.join(process.env.ProgramData ?? 'C:\\ProgramData', ...menu)]] as const) {
      const skip = off(root, 'StartupFolder');
      for (const file of await fs.readdir(folder).catch(() => [])) {
        if (!/\.lnk$/i.test(file) || skip.has(file.toLowerCase())) continue;
        try { const link = shell.readShortcutLink(path.join(folder, file)); entries.push({ place, name: file.slice(0, -4), command: `"${link.target}" ${link.args ?? ''}` }); } catch { /* Atalho que não dá para ler fica de fora. */ }
      }
    }
    return startupApps(entries, [process.execPath]);
  }
}
