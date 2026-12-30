import { spawn } from 'node:child_process';
import path from 'node:path';
import { dll, system32 } from './dll';
import { noLinks } from '../realPath';

const user = dll('user32');
const kernel = dll('kernel32');
const foreground = user?.('GetForegroundWindow', 'uintptr_t');
const position = user?.('SetWindowPos', 'int', 'uintptr_t', 'uintptr_t', 'int', 'int', 'int', 'int', 'uint32');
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
/** Reiniciar ou sair da conta. Nunca com /f: um programa com trabalho não salvo pode segurar. */
export const leaveWindows = (kind: 'restart' | 'signout') => run('shutdown', kind === 'restart' ? ['/r', '/t', '0'] : ['/l']);
export function closeRetro(pid: number, force: boolean) {
  return run('taskkill', ['/PID', String(pid), ...(force ? ['/F'] : [])]);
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
export async function closeSteam(dir: string, targets: Target[], sameGame: () => boolean, force = false) {
  return closeTargets(() => steamTargets(dir), targets, sameGame, force);
}
export async function closeTargets(list: () => Promise<Target[]>, targets: Target[], sameGame: () => boolean, force = false) {
  const live = await list();
  return (await Promise.all(targets.map(t => {
    if (!live.some(p => p.pid === t.pid && p.created === t.created && p.file === t.file)) return false;
    if (!sameGame() || inspect(t.pid)?.created !== t.created) return false;
    return run('taskkill', ['/PID', String(t.pid), ...force ? ['/F'] : []]);
  }))).every(Boolean);
}
/** O mesmo processo da lista ainda está aberto. */
export const alive = (t: Target) => inspect(t.pid)?.created === t.created;
export const hasWindow = (targets: Target[]) => { const pids = new Set(targets.map(t => t.pid)); return topWindows(pids).length > 0 || topWindows(pids, true).length > 0; };

// v1.1: lista síncrona e leve de processos (caminho do executável), sem conferir atalhos.
// Usada só para reconhecer a Steam; nunca autoriza encerrar nada.
export function processFiles(matches: (file: string) => boolean) {
  const ids = Buffer.alloc(65536);
  const used = Buffer.alloc(4);
  const result: { pid: number; file: string }[] = [];
  if (!enumerate?.(ids, ids.length, used) || used.readUInt32LE() >= ids.length) return result;
  for (let i = 0; i < used.readUInt32LE(); i += 4) {
    const target = inspect(ids.readUInt32LE(i));
    if (target && matches(target.file)) result.push({ pid: target.pid, file: target.file });
  }
  return result;
}

// Janelas de nível superior por FindWindowExW, sem callback nativo.
const findWindow = user?.('FindWindowExW', 'uintptr_t', 'uintptr_t', 'uintptr_t', 'void *', 'void *');
const visible = user?.('IsWindowVisible', 'int', 'uintptr_t');
const iconic = user?.('IsIconic', 'int', 'uintptr_t');
const ownerWindow = user?.('GetWindow', 'uintptr_t', 'uintptr_t', 'uint32');
const text = user?.('GetWindowTextW', 'int', 'uintptr_t', 'void *', 'int');
const show = user?.('ShowWindow', 'int', 'uintptr_t', 'int');

const shellBar = Buffer.from('Shell_TrayWnd\0', 'utf16le');
/** A barra de tarefas existe: há uma área de trabalho aberta nesta sessão. */
export const taskbarOpen = () => !!findWindow?.(0, 0, shellBar, null);
export function processCount() {
  const ids = Buffer.alloc(65536), used = Buffer.alloc(4);
  return enumerate?.(ids, ids.length, used) ? used.readUInt32LE() / 4 : 0;
}

const terminal = dll('wtsapi32');
const sessionInfo = terminal?.('WTSQuerySessionInformationW', 'int', 'uintptr_t', 'uint32', 'int', 'void *', 'void *');
const freeInfo = terminal?.('WTSFreeMemory', 'void', 'uintptr_t');
const copy = kernel?.('RtlMoveMemory', 'void', 'void *', 'uintptr_t', 'uintptr_t');
/** Quando a pessoa entrou nesta sessão do Windows. O tempo ligado não serve: não muda ao sair da conta. */
export function sessionStart(): number | null {
  const out = Buffer.alloc(8), size = Buffer.alloc(4), info = Buffer.alloc(216);
  // WTSSessionInfo (24) da sessão atual. LogonTime fica no byte 200 de WTSINFOW, em FILETIME.
  if (process.arch === 'ia32' || !freeInfo || !copy || !sessionInfo?.(0, 0xffffffff, 24, out, size)) return null;
  const at = out.readBigUInt64LE();
  try {
    if (size.readUInt32LE() < info.length) return null;
    copy(info, at, info.length);
    const time = info.readBigInt64LE(200);
    return time > 0n ? Number(time / 10000n) - 11644473600000 : null;
  } finally { freeInfo(at); }
}
export interface TopWindow { hwnd: number | bigint; pid: number; title: string; owned: boolean; /** Canto, em pixels do Windows. */ x?: number; y?: number; width?: number; height?: number }
export function topWindows(pids: ReadonlySet<number>, minimized = false): TopWindow[] {
  const found: TopWindow[] = [];
  if (!findWindow || !owner || !visible || !pids.size) return found;
  let hwnd: number | bigint = 0;
  for (let n = 0; n < 4096; n++) {
    hwnd = findWindow(0, hwnd, null, null);
    if (!hwnd) break;
    if (!visible(hwnd) || !!iconic?.(hwnd) !== minimized) continue;
    const pid = Buffer.alloc(4);
    if (!owner(hwnd, pid) || !pids.has(pid.readUInt32LE())) continue;
    const buffer = Buffer.alloc(512);
    const length = text?.(hwnd, buffer, 256) ?? 0;
    // GW_OWNER (4): diálogos têm dono; a janela principal da Steam não.
    const area = Buffer.alloc(16);
    const sized = !!rect?.(hwnd, area);
    found.push({ hwnd, pid: pid.readUInt32LE(), title: buffer.toString('utf16le', 0, length * 2), owned: !!ownerWindow?.(hwnd, 4),
      x: sized ? area.readInt32LE(0) : undefined, y: sized ? area.readInt32LE(4) : undefined,
      width: sized ? area.readInt32LE(8) - area.readInt32LE(0) : undefined, height: sized ? area.readInt32LE(12) - area.readInt32LE(4) : undefined });
  }
  return found;
}
/** SW_SHOWMINNOACTIVE: minimiza sem roubar o foco de quem está na frente. */
export function minimizeQuietly(hwnd: number | bigint) { return !!show?.(hwnd, 7); }
/** PID da janela em primeiro plano (0 quando nenhuma). */
export function foregroundPid() {
  const hwnd = foreground?.();
  const pid = Buffer.alloc(4);
  return hwnd && owner?.(hwnd, pid) ? pid.readUInt32LE() : 0;
}
export const foregroundWindow = () => foreground?.() ?? 0;
/** Põe uma janela nossa logo atrás de outra, sem mexer em tamanho, lugar nem foco. */
export function placeBehind(own: number | bigint, other: number | bigint) {
  // SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE. Primeiro sai do grupo "sempre por cima" (HWND_NOTOPMOST).
  return !!own && !!other && !!position?.(own, 0xfffffffffffffffen, 0, 0, 0, 0, 0x13) && !!position(own, other, 0, 0, 0, 0, 0x13);
}
/** Traz a janela do jogo sem mudar o tamanho: só restaura se estiver minimizada. */
export function frontWindow(hwnd: number | bigint) {
  if (iconic?.(hwnd)) show?.(hwnd, 9);
  return !!activate?.(hwnd);
}
/** Instante de criação do processo, para conferir se o PID ainda é o mesmo. */
export const processCreated = (pid: number) => inspect(pid)?.created;
export const processTarget = (pid: number) => inspect(pid);
const snapshot = kernel?.('CreateToolhelp32Snapshot', 'uintptr_t', 'uint32', 'uint32');
const firstProcess = kernel?.('Process32FirstW', 'int', 'uintptr_t', 'void *'), nextProcess = kernel?.('Process32NextW', 'int', 'uintptr_t', 'void *');
/** Navegador e lojas que o emulador abriu para um link não fazem parte do jogo. */
const NOT_GAME = /^(?:chrome|msedge|firefox|brave|opera|vivaldi|steam|steamwebhelper|discord)\.exe$/i;
/** Um iniciador pode abrir o jogo por um destes. Eles não entram na lista, mas o que abriram entra. */
const SHELL = /^(?:cmd|powershell)\.exe$/i;
const born = (t: Target) => Buffer.from(t.created, 'hex').readBigUInt64LE();
/** Filhos e netos ainda abertos destes processos, que podem já ter saído. Só leitura: uma foto da lista do Windows. */
export function openedBy(roots: Target[]): Target[] { return descendants(roots, false) ?? []; }
/** `strict`: só a árvore provada, sem palpite pela pasta. Com qualquer dúvida, não devolve nada. */
function descendants(roots: Target[], strict: boolean): Target[] | undefined {
  const list = roots.length && process.arch !== 'ia32' && close && firstProcess && nextProcess ? snapshot?.(2, 0) : 0;
  if (!list || BigInt(list) === 0xffffffffffffffffn) return;
  // PROCESSENTRY32W em 64 bits: 568 bytes, número no 8 e o de quem abriu no 32.
  const entry = Buffer.alloc(568), children = new Map<number, number[]>(), open = new Set<number>();
  entry.writeUInt32LE(entry.length);
  try {
    for (let ok = firstProcess!(list, entry); ok; ok = nextProcess!(list, entry)) {
      const parent = entry.readUInt32LE(32);
      open.add(entry.readUInt32LE(8));
      children.set(parent, [...children.get(parent) ?? [], entry.readUInt32LE(8)]);
    }
  } finally { close!(list); }
  const found = [...roots], windows = path.dirname(system32).toLowerCase() + path.sep, home = path.dirname(roots[0].file).toLowerCase() + path.sep;
  // Quem abriu já saiu (um "cmd /c start", por exemplo): da mesma pasta e mais novo que o emulador, ainda é da família.
  // Emulador solto na raiz de um disco não tem pasta própria: ali `home` termina em duas barras e nada combina.
  if (!strict) for (const [parent, ids] of children) if (!open.has(parent)) for (const id of ids) {
    const lost = found.some(t => t.pid === id) ? undefined : inspect(id);
    if (lost && lost.file.toLowerCase().startsWith(home) && born(lost) >= born(roots[0]) && !NOT_GAME.test(path.basename(lost.file))) found.push(lost);
  }
  for (let i = 0; i < found.length; i++) {
    const parent = found[i], ids = children.get(parent.pid);
    if (!ids) continue;
    // O número do pai pode ser de outro programa agora: o que nasceu depois da troca é dele.
    const now = inspect(parent.pid), end = now && now.created !== parent.created ? born(now) : undefined;
    let window: boolean | undefined;
    for (const id of ids) {
      const child = found.some(t => t.pid === id) ? undefined : inspect(id);
      if (strict && !child) return;
      // Mais velho que o pai: o número do pai é que foi reaproveitado.
      if (!child || born(child) < born(parent) || end !== undefined && born(child) >= end) continue;
      const file = child.file.toLowerCase(), name = path.basename(file);
      if (file.startsWith(windows) ? !SHELL.test(name) : NOT_GAME.test(name)) continue;
      // De outra pasta, aberto por quem tem janela: é um programa da pessoa, como o editor de texto. Sem janela, quem abriu é só um iniciador.
      if (!file.startsWith(home) && !file.startsWith(windows) && (window ??= hasWindow([parent]))) {
        if (strict) return;
        continue;
      }
      found.push(child);
    }
  }
  return found.slice(roots.length).filter(t => !t.file.toLowerCase().startsWith(windows));
}
/** O processo e os que ele abriu: às vezes o que o launcher abre é só um iniciador, e o jogo é filho dele. */
export function processFamily(pid: number): Target[] {
  const first = inspect(pid);
  return first ? [first, ...openedBy([first])] : [];
}
/** Para congelar: a família do processo que o launcher abriu, com o instante de criação conferido. */
export function provenFamily(root: { pid: number; created: string }): Target[] {
  const first = inspect(root.pid), rest = first?.created === root.created ? descendants([first], true) : undefined;
  return first && rest ? [first, ...rest] : [];
}
/** SW_RESTORE e traz para a frente (botão "Mostrar Steam"). */
export function restoreWindow(hwnd: number | bigint) { return !!show?.(hwnd, 9) && !!activate?.(hwnd); }

const post = user?.('PostMessageW', 'int', 'uintptr_t', 'uint32', 'uintptr_t', 'intptr_t');
/** WM_CLOSE: o mesmo pedido do X da janela. */
export const askClose = (hwnd: number | bigint) => !!post?.(hwnd, 0x10, 0, 0);
/** Tecla para uma janela só, sem passar pelo teclado do Windows nem mudar o foco. */
export function tapWindow(hwnd: number | bigint, key: number) {
  if (!post?.(hwnd, 0x100, key, 1)) return false;
  setTimeout(() => post(hwnd, 0x101, key, 1), 120);
  return true;
}
/** Muda de lugar sem mexer nas bordas nem no foco. */
export const moveWindow = (hwnd: number | bigint, x: number, y: number, width: number, height: number) => !!position?.(hwnd, 0, x, y, width, height, 0x14);
const style = user?.('GetWindowLongPtrW', 'intptr_t', 'uintptr_t', 'int');
const restyle = user?.('SetWindowLongPtrW', 'intptr_t', 'uintptr_t', 'int', 'intptr_t');
/** Sem bordas e cobrindo a tela. Devolve verdadeiro quando a janela já está exatamente ali. */
export function fillScreen(hwnd: number | bigint, r: { x: number; y: number; width: number; height: number }) {
  const area = Buffer.alloc(16);
  if (!position || !style || !restyle || !rect) return false;
  if (iconic?.(hwnd)) show?.(hwnd, 9);
  const now = Number(style(hwnd, -16));
  if (now & 0xc40000) restyle(hwnd, -16, now & ~0xc40000); // WS_CAPTION | WS_THICKFRAME
  position(hwnd, 0, r.x, r.y, r.width, r.height, 0x74); // FRAMECHANGED | SHOWWINDOW | NOACTIVATE | NOZORDER
  return !!rect(hwnd, area) && area.readInt32LE(0) === r.x && area.readInt32LE(4) === r.y &&
    area.readInt32LE(8) - r.x === r.width && area.readInt32LE(12) - r.y === r.height;
}

const version = dll('version');
const infoSize = version?.('GetFileVersionInfoSizeW', 'uint32', 'str16', 'void *');
const infoRead = version?.('GetFileVersionInfoW', 'int', 'str16', 'uint32', 'uint32', 'void *');
/** Nome, empresa e versão escritos dentro do .exe. */
export function fileInfo(file: string): { name: string; company: string; version: string } {
  const size = infoSize?.(file, null) ?? 0;
  if (!size || size > 1 << 20 || !infoRead) return { name: '', company: '', version: '' };
  const data = Buffer.alloc(size);
  if (!infoRead(file, 0, size, data)) return { name: '', company: '', version: '' };
  const get = (key: string) => {
    const at = data.indexOf(Buffer.from(key + '\0', 'utf16le'));
    if (at < 6) return '';
    let from = at + (key.length + 1) * 2;
    from += (4 - from % 4) % 4;
    return data.toString('utf16le', from, from + data.readUInt16LE(at - 4) * 2).split('\0', 1)[0].trim();
  };
  return { name: get('FileDescription') || get('ProductName'), company: get('CompanyName'), version: get('FileVersion') };
}
