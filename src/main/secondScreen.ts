// Segunda tela do Retrô (v1.8): acende o monitor escolhido só durante o jogo e mostra a situação do Sunshine.
// Do Sunshine (e do Apollo, feito a partir dele) só o conf e o log são lidos, sem senha. Nada é gravado neles.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { StreamState } from '../shared/gameplay';
import type { Rect, Screen, ScreenShot } from './native/screens';
import { system32 } from './native/dll';
import { dropFile, readJson, writeJson } from './jsonFile';

interface Lit { path: string; exe: string; shot: ScreenShot }
export interface ScreenIo {
  screens(): Screen[];
  photograph(): ScreenShot | null;
  light(paths: string[]): Promise<boolean>;
  restore(shot: ScreenShot): Promise<boolean>;
  running(exe: string): boolean;
}

export class SecondScreen {
  private work: Promise<unknown> = Promise.resolve();
  constructor(private file: string, private io: ScreenIo) {}
  get pending() { return !!readJson<Lit>(this.file); }
  private queue<T>(run: () => Promise<T>): Promise<T> {
    const next = this.work.then(run, run);
    this.work = next.catch(() => {});
    return next;
  }

  /** Onde a tela está, acesa se for preciso. O retrato vai para o disco antes de mudar. */
  light(at: string, exe: string): Promise<Rect> {
    return this.queue(async () => {
      const find = () => this.io.screens().find(s => s.path === at);
      const now = find();
      if (!now) throw new Error('A segunda tela não está mais ligada ao PC.');
      if (!now.active) {
        const shot = this.io.photograph();
        if (!shot) throw new Error('Não consegui ver as telas do Windows.');
        // Se já havia uma acesa por nós, vale o retrato mais antigo.
        if (!this.pending) writeJson(this.file, { path: at, exe, shot } satisfies Lit);
        if (!await this.io.light([...shot.active, at])) { dropFile(this.file); throw new Error(`Não consegui acender ${now.name}. Veja se ela está ligada na tomada e no PC.`); }
      }
      const rect = find()?.rect;
      if (!rect) throw new Error('Não consegui ver onde fica a segunda tela.');
      return rect;
    });
  }

  /** Apaga só a que acendemos. O que a pessoa mudou nas outras telas durante o jogo fica. */
  restore(): Promise<void> {
    return this.queue(async () => {
      const lit = readJson<Lit>(this.file);
      if (!lit || this.io.running(lit.exe)) return;
      const on = this.io.screens().filter(s => s.active).map(s => s.path), rest = on.filter(p => p !== lit.path);
      if (on.includes(lit.path) && rest.length) {
        const same = rest.length === lit.shot.active.length && rest.every(p => lit.shot.active.includes(p));
        if (same) await this.io.restore(lit.shot); else await this.io.light(rest);
      }
      dropFile(this.file);
    });
  }
}

const PROGRAMS = [process.env.ProgramFiles || 'C:\\Program Files'].flatMap(root => ['Sunshine', 'Apollo'].map(name => ({ name, dir: path.join(root, name, 'config') })));
const isOpen = () => new Promise<boolean>(done => execFile(path.join(system32, 'tasklist.exe'), ['/FI', 'IMAGENAME eq sunshine.exe', '/NH', '/FO', 'CSV'], { windowsHide: true, timeout: 5000 },
  (err, out) => done(!err && /sunshine\.exe/i.test(out))));
/** O log cresce enquanto o programa está aberto: a lista de telas fica no começo e as conexões, no fim. */
async function readLog(file: string) {
  const f = await fs.open(file, 'r').catch(() => null), PART = 1 << 20;
  if (!f) return '';
  try {
    const { size } = await f.stat(), take = async (at: number, n: number) => { const b = Buffer.alloc(n); return b.toString('utf8', 0, (await f.read(b, 0, n, at)).bytesRead); };
    return size <= PART * 2 ? await take(0, size) : await take(0, PART) + '\n' + await take(size - PART, PART);
  } finally { await f.close(); }
}
/**
 * O código que o Sunshine dá a cada tela, calculado do mesmo jeito que ele (getDeviceId, da libdisplaydevice, LizardByte, GPL-3.0):
 * UUID v5 dos dados do monitor (EDID) com a parte estável do nome dele no Windows. Sem EDID, vale o caminho inteiro.
 */
export function deviceCode(device: string, edid: Buffer | null) {
  const parts = instanceOf(device).split('&');
  const data = edid?.length && parts.length > 3 ? Buffer.concat([edid, Buffer.from(parts.slice(0, 2).join('&') + '&' + parts.slice(3).join('&') + '\0', 'utf16le')]) : Buffer.from(device, 'utf16le');
  const h = createHash('sha1').update(Buffer.alloc(16)).update(data).digest();
  h[6] = h[6] & 15 | 0x50; h[8] = h[8] & 63 | 0x80;
  return '{' + h.toString('hex', 0, 16).replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-') + '}';
}
/** \\?\DISPLAY#AUS2718#5&99&0&UID1#{...} → DISPLAY\AUS2718\5&99&0&UID1 */
const instanceOf = (device: string) => device.replace(/^\\\\\?\\/, '').split('#').slice(0, 3).join('\\').toUpperCase();
const codes = new Map<string, string>();
/** Vazio quando o Windows não deixou ler: melhor nenhum código do que um errado. */
async function codeOf(device: string) {
  const known = codes.get(device), name = instanceOf(device);
  if (known || !/^DISPLAY\\[\w-]+\\[\w&.-]+$/.test(name)) return known ?? '';
  const out = await new Promise<string | null>(done => execFile(path.join(system32, 'reg.exe'), ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Enum\\' + name + '\\Device Parameters'], { windowsHide: true, timeout: 5000 }, (err, text) => done(err ? null : text)));
  if (out === null) return '';
  const code = deviceCode(device, Buffer.from(/\sEDID\s+REG_BINARY\s+([0-9A-F]+)/i.exec(out)?.[1] ?? '', 'hex'));
  codes.set(device, code);
  return code;
}

/** O que o conf e o log dizem. `chosen` = nome da segunda tela escolhida no launcher; `own` = o código que calculamos para ela. */
export function parseStream(conf: string, log: string, chosen: string | null, own = '') {
  const output = /^\s*output_name\s*=\s*(\S+)/m.exec(conf)?.[1].toLowerCase() ?? '', found = new Map<string, string>();
  for (const m of log.matchAll(/"device_id":\s*"([^"]+)"(?:(?!"device_id")[\s\S]){0,900}?"friendly_name":\s*"((?:[^"\\]|\\.)*)"/g)) found.set(m[1].toLowerCase(), m[2].replace(/\\(.)/g, '$1'));
  const same = [...found].filter(([, name]) => !!chosen && name === chosen);
  // O que o próprio Sunshine anotou vale mais. Dois monitores com o mesmo nome: só o nosso cálculo sabe qual é qual.
  const code = !found.has(own) && same.length === 1 ? same[0][0] : own;
  return { screen: found.get(output) ?? '', code, right: !!code && output === code, connected: log.lastIndexOf('CLIENT CONNECTED') > log.lastIndexOf('CLIENT DISCONNECTED') };
}
export async function streamState(chosen: Pick<Screen, 'name' | 'device'> | null, programs = PROGRAMS, open = isOpen): Promise<StreamState> {
  const own = chosen?.device ? await codeOf(chosen.device) : '';
  for (const { name, dir } of programs) {
    const conf = await fs.readFile(path.join(dir, 'sunshine.conf'), 'utf8').catch(() => null);
    if (conf === null) continue;
    const running = await open(), seen = parseStream(conf, await readLog(path.join(dir, 'sunshine.log')).catch(() => ''), chosen?.name ?? null, own);
    return { program: name, open: running, ...seen, connected: running && seen.connected };
  }
  return { program: '', open: false, screen: '', code: own, right: false, connected: false };
}
