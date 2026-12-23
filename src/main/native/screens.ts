// Telas ligadas ao PC (v1.8), acesas ou apagadas, pela API pública do Windows (QueryDisplayConfig e SetDisplayConfig).
// O caminho do monitor é o mesmo depois de reiniciar o PC; os números do adaptador, não.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { dll, system32 } from './dll';

const user = dll('user32');
const sizes = user?.('GetDisplayConfigBufferSizes', 'int32', 'uint32', 'void *', 'void *');
const query = user?.('QueryDisplayConfig', 'int32', 'uint32', 'void *', 'void *', 'void *', 'void *', 'void *');
const apply = user?.('SetDisplayConfig', 'int32', 'uint32', 'void *', 'uint32', 'void *', 'uint32');
const getInfo = user?.('DisplayConfigGetDeviceInfo', 'int32', 'void *');
const setInfo = user?.('DisplayConfigSetDeviceInfo', 'int32', 'void *');

export interface Rect { x: number; y: number; width: number; height: number }
export interface Screen { path: string; name: string; active: boolean; primary: boolean; /** null = a tela não tem HDR ou está apagada. */ hdr: boolean | null; rect: Rect | null; /** Criada por um programa (Virtual Display Driver, Apollo). */ virtual?: boolean; /** O caminho com as letras do Windows, para o código do Sunshine. */ device?: string }
/** Retrato exato das telas, para voltar depois. */
export interface ScreenShot { paths: string; modes: string; targets: string[]; active: string[]; primary: string }

const PATH = 72, MODE = 64, ALL = 1, ACTIVE = 2, NONE = 0xffffffff;
const TOPOLOGY = 0x10, SUPPLIED = 0x20, VALIDATE = 0x40, APPLY = 0x80, SAVE = 0x200, ALLOW = 0x400, ORDER = 0x2000;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const string = (b: Buffer, at: number, bytes: number) => b.toString('utf16le', at, at + bytes).split('\0', 1)[0];

interface Config { paths: Buffer; modes: Buffer }
function read(flags: number): Config | null {
  if (!sizes || !query) return null;
  for (let i = 0; i < 3; i++) {
    const p = Buffer.alloc(4), m = Buffer.alloc(4);
    if (sizes(flags, p, m) !== 0) return null;
    const paths = Buffer.alloc(Math.max(1, p.readUInt32LE()) * PATH), modes = Buffer.alloc(Math.max(1, m.readUInt32LE()) * MODE);
    const status = query(flags, p, paths, m, modes, null);
    if (status === 122) continue; // Mudou entre as duas chamadas.
    return status === 0 ? { paths: paths.subarray(0, p.readUInt32LE() * PATH), modes: modes.subarray(0, m.readUInt32LE() * MODE) } : null;
  }
  return null;
}
const rows = (b: Buffer, size: number) => Array.from({ length: b.length / size }, (_, i) => b.subarray(i * size, (i + 1) * size));
/** Adaptador + número do alvo. */
const target = (p: Buffer) => p.toString('hex', 20, 32);
const source = (p: Buffer) => p.toString('hex', 0, 12);
function header(type: number, size: number, identity: Buffer) {
  const b = Buffer.alloc(size);
  b.writeUInt32LE(type); b.writeUInt32LE(size, 4); identity.copy(b, 8, 0, 12);
  return b;
}
function nameOf(p: Buffer) {
  const b = header(2, 420, p.subarray(20, 32));
  if (getInfo?.(b) !== 0) return null;
  const at = string(b, 164, 256);
  return at ? { path: at.toLowerCase(), device: at, name: string(b, 36, 128) || 'Tela ' + p.readUInt32LE(28), virtual: isVirtual(b.readUInt32LE(24), string(b, 36, 128), at) } : null;
}
/** 17 = INDIRECT_VIRTUAL. Alguns drivers dizem ser HDMI: esses são reconhecidos pelo nome. */
export const isVirtual = (technology: number, name: string, at: string) => technology === 17 || /\b(?:vdd|idd|virtual|sudomaker|sudovda|parsec)/i.test(name) || /display#(?:mtt1337|smkd1ce|psccdd0)/i.test(at);
function hdrOf(p: Buffer) {
  const b = header(9, 32, p.subarray(20, 32));
  if (getInfo?.(b) !== 0) return null;
  const flags = b.readUInt32LE(20);
  return flags & 1 && !(flags & 8) ? !!(flags & 2) : null;
}
function rectOf(p: Buffer, modes: Buffer[]): Rect | null {
  const m = modes[p.readUInt32LE(12)];
  return m && m.readUInt32LE() === 1 ? { x: m.readInt32LE(28), y: m.readInt32LE(32), width: m.readUInt32LE(16), height: m.readUInt32LE(20) } : null;
}

export function screens(): Screen[] {
  const all = read(ALL), now = read(ACTIVE);
  if (!all || !now) return [];
  const modes = rows(now.modes, MODE), lit = new Map(rows(now.paths, PATH).map(p => [target(p), p]));
  const found = new Map<string, Screen>(), seen = new Set<string>();
  for (const p of rows(all.paths, PATH)) {
    if (!p.readUInt32LE(60) || seen.has(target(p))) continue;
    seen.add(target(p));
    const name = nameOf(p), on = lit.get(target(p));
    if (!name || found.has(name.path) && !on) continue;
    const rect = on ? rectOf(on, modes) : null;
    found.set(name.path, { ...name, active: !!on, primary: !!rect && !rect.x && !rect.y, hdr: on ? hdrOf(on) : null, rect });
  }
  return [...found.values()].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'pt-BR'));
}

export function setScreenHdr(at: string, on: boolean) {
  const p = rows(read(ACTIVE)?.paths ?? Buffer.alloc(0), PATH).find(x => nameOf(x)?.path === at);
  if (!p || !setInfo) return false;
  const now = hdrOf(p);
  if (now === null) return false;
  if (now === on) return true;
  const b = header(10, 24, p.subarray(20, 32));
  b.writeUInt32LE(Number(on), 20);
  return setInfo(b) === 0;
}

export function photograph(): ScreenShot | null {
  const now = read(ACTIVE), list = screens().filter(s => s.active);
  if (!now || !list.length) return null;
  return { paths: now.paths.toString('base64'), modes: now.modes.toString('base64'), targets: rows(now.paths, PATH).map(p => nameOf(p)?.path ?? ''),
    active: list.map(s => s.path), primary: (list.find(s => s.primary) ?? list[0]).path };
}
const set = (paths: Buffer, modes: Buffer | null, flags: number) => apply
  ? apply(paths.length / PATH, paths, modes ? modes.length / MODE : 0, modes?.length ? modes : null, flags) as number : -1;
const same = (list: string[]) => { const on = screens().filter(s => s.active).map(s => s.path); return on.length === list.length && list.every(p => on.includes(p)); };
async function settled(list: string[]) {
  // Uma TV demora a acordar: confere até quatro vezes antes de dizer que não deu.
  for (let i = 0; i < 4; i++) { await wait(i ? 700 : 500); if (same(list)) return true; }
  return false;
}

function pack(wanted: string[]): Buffer | null {
  const all = read(ALL);
  if (!all || !wanted.length) return null;
  const list = rows(all.paths, PATH).filter(p => p.readUInt32LE(60)), used = new Set<string>(), chosen: Buffer[] = [], names = new Map<string, string>();
  for (const p of list) if (!names.has(target(p))) names.set(target(p), nameOf(p)?.path ?? '');
  for (const at of wanted) {
    const p = list.filter(x => names.get(target(x)) === at).sort((a, b) => (b.readUInt32LE(68) & 1) - (a.readUInt32LE(68) & 1)).find(x => !used.has(source(x)));
    if (!p) return null;
    const copy = Buffer.from(p);
    copy.writeUInt32LE((copy.readUInt32LE(68) | 1) >>> 0, 68); copy.writeUInt32LE(NONE, 12); copy.writeUInt32LE(NONE, 32);
    used.add(source(p)); chosen.push(copy);
  }
  return Buffer.concat(chosen);
}
/** O Windows aceitaria estas telas? Não muda nada. */
export function canLight(wanted: string[]) { return flagsFor(pack(wanted)) !== null; }
function flagsFor(paths: Buffer | null) {
  if (!paths) return null;
  for (const flags of [TOPOLOGY | ORDER, SUPPLIED | ALLOW]) if (set(paths, null, VALIDATE | flags) === 0) return flags;
  return null;
}
function makePrimary(at: string) {
  const now = read(ACTIVE);
  if (!now) return false;
  const modes = rows(now.modes, MODE), rect = rows(now.paths, PATH).filter(p => nameOf(p)?.path === at).map(p => rectOf(p, modes))[0];
  if (!rect) return false;
  if (!rect.x && !rect.y) return true;
  for (const m of modes) if (m.readUInt32LE() === 1) { m.writeInt32LE(m.readInt32LE(28) - rect.x, 28); m.writeInt32LE(m.readInt32LE(32) - rect.y, 32); }
  return set(now.paths, now.modes, APPLY | SAVE | SUPPLIED | ALLOW) === 0;
}

/** Acende só estas telas. Se o resultado não for o pedido, volta ao que era. */
export async function lightOnly(wanted: string[], primary?: string): Promise<boolean> {
  const before = photograph(), here = new Set(screens().map(s => s.path)), list = [...new Set(wanted)].filter(p => here.has(p));
  if (!before || !list.length) return false;
  if (!same(list)) {
    const paths = pack(list), flags = flagsFor(paths);
    if (!paths || flags === null) return false;
    if (set(paths, null, APPLY | SAVE | flags) !== 0 || !await settled(list)) { await exact(before); return false; }
  }
  if (primary && list.includes(primary)) makePrimary(primary);
  return true;
}
async function exact(shot: ScreenShot) {
  const paths = Buffer.from(shot.paths, 'base64'), modes = Buffer.from(shot.modes, 'base64');
  if (paths.length % PATH || modes.length % MODE || !paths.length) return false;
  // O número do adaptador muda quando o PC reinicia: troca pelo de hoje, achado pelo caminho do monitor.
  const now = new Map<string, Buffer>();
  for (const p of rows(read(ALL)?.paths ?? Buffer.alloc(0), PATH)) { const at = p.readUInt32LE(60) ? nameOf(p)?.path : undefined; if (at && !now.has(at)) now.set(at, p); }
  const adapters = new Map<string, Buffer>();
  for (const [i, p] of rows(paths, PATH).entries()) {
    const today = now.get(shot.targets[i]);
    if (!today || today.readUInt32LE(28) !== p.readUInt32LE(28)) return false;
    adapters.set(p.toString('hex', 20, 28), Buffer.from(today.subarray(20, 28)));
  }
  const swap = (b: Buffer, at: number) => { adapters.get(b.toString('hex', at, at + 8))?.copy(b, at); };
  for (const p of rows(paths, PATH)) { swap(p, 0); swap(p, 20); }
  for (const m of rows(modes, MODE)) swap(m, 8);
  return set(paths, modes, APPLY | SAVE | SUPPLIED | ALLOW) === 0 && await settled(shot.active);
}
/** Volta ao retrato. Nunca deixa o PC sem tela: na dúvida, acende todas. */
export async function restoreScreens(shot: ScreenShot): Promise<boolean> {
  if (await exact(shot) || await lightOnly(shot.active, shot.primary) && same(shot.active)) return true;
  if (screens().some(s => s.active) && shot.active.some(p => screens().some(s => s.active && s.path === p))) return false;
  if (!await lightOnly(screens().map(s => s.path))) await new Promise<void>(done => {
    const p = spawn(path.join(system32, 'DisplaySwitch.exe'), ['/extend'], { shell: false, windowsHide: true, stdio: 'ignore' });
    p.once('error', () => done()); p.once('exit', () => done()); setTimeout(done, 5000).unref();
  });
  return false;
}
