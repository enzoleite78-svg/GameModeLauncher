import { spawn } from 'node:child_process';
import path from 'node:path';
import { dll, system32 } from './dll';
import { noLinks } from '../realPath';

const user = dll('user32');
const kernel = dll('kernel32');
const foreground = user?.('GetForegroundWindow', 'uintptr_t');
const activate = user?.('SetForegroundWindow', 'int', 'uintptr_t');
const rect = user?.('GetWindowRect', 'int', 'uintptr_t', 'void *');
const owner = user?.('GetWindowThreadProcessId', 'uint32', 'uintptr_t', 'void *');

// GetWindowRect devolve pixels físicos. A conversão para DIP fica com o Electron.
export function previousWindow() {
  const hwnd = foreground?.();
  const bounds = Buffer.alloc(16);
  const pid = Buffer.alloc(4);
  if (!hwnd || !rect?.(hwnd, bounds) || !owner?.(hwnd, pid)) return;
  const buffer = Buffer.alloc(1024);
  const length = user?.('GetWindowTextW','int','uintptr_t','void *','int')?.(hwnd,buffer,512) ?? 0;
  return {
    title: buffer.toString('utf16le',0,length*2),
    active: () => {
      const current=Buffer.alloc(4);
      return foreground?.()===hwnd && !!owner?.(hwnd,current) && current.equals(pid);
    },
    x: Math.round((bounds.readInt32LE() + bounds.readInt32LE(8)) / 2),
    y: Math.round((bounds.readInt32LE(4) + bounds.readInt32LE(12)) / 2),
    restore() {
      // Um HWND pode ser reutilizado enquanto a confirmação está aberta.
      const current = Buffer.alloc(4);
      return !!owner?.(hwnd, current) && current.equals(pid) && !!activate?.(hwnd);
    },
  };
}

// SYSTEM_POWER_STATUS tem 12 bytes. 128 indica ausência de bateria e 255, estado desconhecido.
const power = kernel?.('GetSystemPowerStatus','int','void *');
export function pcBattery() {
  const status = Buffer.alloc(12);
  if (!power?.(status) || status[1] >= 128) return;
  return { percent: status[2] <= 100 ? status[2] : undefined, charging: !!(status[1] & 8) };
}

const send = user?.('SendInput', 'uint32', 'uint32', 'void *', 'int');
export function volume(action: 'mute' | 'lower' | 'raise') {
  // Dois INPUTs (pressionar e soltar). A união é alinhada ao ponteiro nativo.
  const size = process.arch === 'ia32' ? 28 : 40;
  const offset = size === 28 ? 4 : 8;
  const data = Buffer.alloc(size * 2);
  for (const base of [0, size]) {
    data.writeUInt32LE(1, base);
    data.writeUInt16LE({ mute: 0xad, lower: 0xae, raise: 0xaf }[action], base + offset);
  }
  data.writeUInt32LE(2, size + offset + 4);
  return send?.(2, data, size) === 2;
}

const sleep = dll('powrprof')?.('SetSuspendState', 'uint8', 'uint8', 'uint8', 'uint8');
export function suspend() { return !!sleep?.(0, 0, 0); }

// Executáveis e parâmetros fixos do sistema, sem resolução pelo PATH nem shell.
function run(command: 'taskkill' | 'shutdown', args: string[]) {
  return new Promise<boolean>(resolve => {
    const child = spawn(path.join(system32, command + '.exe'), args,
      { windowsHide: true, shell: false, stdio: 'ignore', timeout: 6000 });
    child.once('error', () => resolve(false));
    child.once('exit', code => resolve(code === 0));
  });
}
export function shutdown() { return run('shutdown', ['/s', '/t', '0']); }
export function closeRetro(pid: number, force: boolean) {
  return run('taskkill', ['/PID', String(pid), '/T', ...(force ? ['/F'] : [])]);
}

const enumerate = dll('psapi')?.('EnumProcesses', 'int', 'void *', 'uint32', 'void *');
const open = kernel?.('OpenProcess', 'uintptr_t', 'uint32', 'int', 'uint32');
const query = kernel?.('QueryFullProcessImageNameW', 'int', 'uintptr_t', 'uint32', 'void *', 'void *');
const close = kernel?.('CloseHandle', 'int', 'uintptr_t');
const times = kernel?.('GetProcessTimes', 'int', 'uintptr_t', 'void *', 'void *', 'void *', 'void *');

export interface Target { pid: number; file: string; created: string }

// Só solicita PROCESS_QUERY_LIMITED_INFORMATION. O instante de criação
// distingue duas execuções do mesmo .exe que ganharam o mesmo PID.
function inspect(pid: number): Target | undefined {
  if (!pid || !close || pid === process.pid) return;
  const handle = open?.(0x1000, 0, pid);
  if (!handle) return;
  try {
    const length = Buffer.alloc(4);
    length.writeUInt32LE(32768);
    const file = Buffer.alloc(65536);
    const created = Buffer.alloc(8);
    if (query?.(handle, 0, file, length) && times?.(handle, created, Buffer.alloc(8), Buffer.alloc(8), Buffer.alloc(8))) {
      return { pid, file: file.toString('utf16le', 0, length.readUInt32LE() * 2), created: created.toString('hex') };
    }
  } finally { close(handle); }
}

export function insideGame(dir: string, file: string) {
  const rel = path.relative(dir, file);
  return path.isAbsolute(dir) && path.isAbsolute(file) && path.basename(path.dirname(dir)).toLowerCase() === 'common'
    && !!rel && !path.isAbsolute(rel) && !rel.startsWith('..' + path.sep)
    && /\.exe$/i.test(file) && path.basename(file).toLowerCase() !== 'steam.exe';
}

// A leitura de processos é compartilhada. O filtro de encerramento Steam continua específico.
export async function gameTargets(matches: (file: string) => boolean) {
  // Uma varredura parcial ou uma pasta não verificada não autoriza encerramento.
  const ids = Buffer.alloc(65536);
  const used = Buffer.alloc(4);
  const result: Target[] = [];
  if (!enumerate?.(ids, ids.length, used) || used.readUInt32LE() >= ids.length) return [];
  for (let i = 0; i < used.readUInt32LE(); i += 4) {
    const target = inspect(ids.readUInt32LE(i));
    if (target && matches(target.file) && await noLinks(target.file).catch(() => false)) result.push(target);
    // Cede tempo à navegação e ao polling em máquinas com muitos processos.
    if (i % 128 === 124) await new Promise<void>(resolve => setImmediate(resolve));
  }
  return result;
}

export async function steamTargets(dir: string) {
  return await noLinks(dir) ? gameTargets(file => insideGame(dir,file)) : [];
}

// Nunca usa /T na Steam. Revalida cada alvo da lista mostrada antes do comando.
export async function closeSteam(dir: string, targets: Target[], sameGame: () => boolean) {
  const live = await steamTargets(dir);
  return (await Promise.all(targets.map(t => {
    if (!live.some(p => p.pid === t.pid && p.created === t.created && p.file === t.file)) return false;
    if (!sameGame() || inspect(t.pid)?.created !== t.created) return false;
    return run('taskkill', ['/PID', String(t.pid)]);
  }))).every(Boolean);
}
