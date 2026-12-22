// DualSense e Switch Pro por HID (v1.2, C2). Só funciona com a opção "Leitura direta de DualSense
// e Switch" ligada; desligar fecha todos os handles. Os controles viram jogadores 5 a 8 no mesmo
// formato do XInput e chegam ao pause e ao painel por cima do jogo pelo NativeInput.
import { createHash } from 'node:crypto';
import type { Pad } from './native/xinput';
import type { HidDevice, HidInfo } from './native/hid';
import {
  SWITCH_SUBCOMMANDS, SWITCH_USB_HANDSHAKE, applyBias, calibrate, deviceFor, parseReport, switchSubcommand,
  type Bias, type HidKind, type HidState, type Motion,
} from './hidReports';

export interface HidBackend { list(): HidInfo[]; open(path: string): HidDevice | null }

export interface HidPadInfo {
  key: string; kind: HidKind; name: string; player: number; bluetooth: boolean;
  motion?: Motion; calibrated: boolean;
}

interface Entry {
  path: string; key: string; kind: HidKind; name: string; player: number; device: HidDevice;
  state?: HidState; commands: Buffer[]; nextCommand: number; counter: number;
}

const SCAN_MS = 4000, RETRY_MS = 10_000, COMMAND_GAP = 60, FIRST_PLAYER = 5;

export class HidPads {
  private entries = new Map<string, Entry>();
  private failed = new Map<string, number>();
  private lastScan = -Infinity;
  private collectors = new Set<{ key: string; samples: [number, number, number][] }>();

  constructor(private readonly backend: HidBackend, private readonly enabled: () => boolean,
    private readonly bias: (key: string) => Bias | undefined, private readonly now: () => number = Date.now) {}

  get count() { return this.entries.size; }

  /** Família de glyphs do jogador (undefined para XInput). */
  family(player?: number): 'playstation' | 'nintendo' | undefined {
    const e = [...this.entries.values()].find(e => e.player === player);
    return e ? e.kind === 'dualsense' ? 'playstation' : 'nintendo' : undefined;
  }

  /** Lê tudo o que chegou e devolve os controles no formato do XInput. */
  read(): Pad[] {
    this.poll();
    const pads: Pad[] = [];
    for (const e of this.entries.values()) if (e.state) {
      const s = e.state;
      pads.push({ player: e.player, buttons: s.buttons, guide: s.guide, lt: s.lt, rt: s.rt, x: s.x, y: s.y, rx: s.rx, ry: s.ry, direct: true });
    }
    return pads;
  }

  info(): HidPadInfo[] {
    this.poll();
    return [...this.entries.values()].sort((a, b) => a.player - b.player).map(e => {
      const bias = this.bias(e.key);
      return { key: e.key, kind: e.kind, name: e.name, player: e.player, bluetooth: e.device.bluetooth, calibrated: !!bias,
        ...(e.state?.motion ? { motion: applyBias(e.state.motion, bias) } : {}) };
    });
  }

  /** Média do giroscópio parado por `ms`. Null se o controle sumiu, não tem sensor ou se mexeu. */
  async calibrate(key: string, ms = 2000): Promise<Bias | null> {
    if (![...this.entries.values()].some(e => e.key === key)) return null;
    const collector = { key, samples: [] as [number, number, number][] };
    this.collectors.add(collector);
    // O NativeInput lê a cada 16 ou 100 ms; aqui a leitura fica garantida durante a coleta.
    const timer = setInterval(() => this.poll(), 16);
    try { await new Promise(resolve => setTimeout(resolve, ms)); }
    finally { clearInterval(timer); this.collectors.delete(collector); }
    return calibrate(collector.samples);
  }

  close() {
    for (const e of this.entries.values()) e.device.close();
    this.entries.clear();
    this.failed.clear();
    this.lastScan = -Infinity;
  }

  private poll() {
    if (!this.enabled()) { if (this.entries.size) this.close(); return; }
    const now = this.now();
    if (now - this.lastScan >= SCAN_MS) { this.lastScan = now; this.scan(now); }
    for (const [path, e] of this.entries) {
      let reports: Buffer[];
      try { reports = e.device.read(); }
      catch { e.device.close(); this.entries.delete(path); continue; }
      if (e.commands.length && now >= e.nextCommand && e.device.write(e.commands[0])) {
        e.commands.shift();
        e.nextCommand = now + COMMAND_GAP;
      }
      for (const report of reports) {
        const state = parseReport(e.kind, report);
        if (!state) continue;
        e.state = state;
        if (state.motion) for (const c of this.collectors) if (c.key === e.key) c.samples.push(state.motion.gyro);
      }
    }
  }

  private scan(now: number) {
    let list: HidInfo[];
    try { list = this.backend.list(); } catch { return; }
    const present = new Set(list.map(d => d.path));
    // Um controle removido entre duas leituras também sai por aqui.
    for (const [path, e] of this.entries) if (!present.has(path)) { e.device.close(); this.entries.delete(path); }
    for (const info of list) {
      const known = deviceFor(info.vendor, info.product);
      if (!known || this.entries.has(info.path) || (this.failed.get(info.path) ?? -Infinity) > now - RETRY_MS) continue;
      if (this.entries.size >= 4) break;
      const device = this.backend.open(info.path);
      if (!device) { this.failed.set(info.path, now); continue; }
      this.failed.delete(info.path);
      const used = new Set([...this.entries.values()].map(e => e.player));
      let player = FIRST_PLAYER;
      while (used.has(player)) player++;
      const id = device.serial || createHash('sha1').update(info.path.toLowerCase()).digest('hex').slice(0, 12);
      const entry: Entry = { path: info.path, key: known.kind + ':' + id.replace(/[^\w:-]/g, '').slice(0, 64), kind: known.kind,
        name: known.name, player, device, commands: [], nextCommand: now, counter: 0 };
      this.prepare(entry);
      this.entries.set(info.path, entry);
    }
  }

  /** Coloca o controle no modo com sensores. Só roda com a opção ligada (este objeto só existe assim). */
  private prepare(e: Entry) {
    if (e.kind === 'dualsense') {
      // No Bluetooth, ler o relatório de recurso 0x05 troca o relatório simples pelo completo (0x31).
      if (e.device.bluetooth) e.device.feature(0x05);
      return;
    }
    const length = e.device.outputLength;
    if (!e.device.bluetooth) for (const bytes of SWITCH_USB_HANDSHAKE) {
      const out = Buffer.alloc(Math.max(2, length));
      Buffer.from(bytes).copy(out);
      e.commands.push(out);
    }
    for (const [id, arg] of SWITCH_SUBCOMMANDS) e.commands.push(switchSubcommand(e.counter++, id, arg, length));
  }
}

/** Junta XInput e HID. O Guide de um controle espelhado pelo Steam Input ou DS4Windows conta uma vez só. */
export function mergePads(xinput: Pad[], hid: Pad[]): Pad[] {
  if (!hid.length) return xinput;
  const guide = xinput.some(p => p.guide);
  return [...xinput, ...hid.map(p => guide && p.guide ? { ...p, guide: false } : p)];
}
