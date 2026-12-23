// Botões extras do controle (v1.8). A função é gravada dentro do controle só enquanto um jogo do Retrô está aberto e, ao
// fechar, volta o que estava. O que falta devolver fica em disco. Antes da primeira gravação, o perfil inteiro é copiado.
import fs from 'node:fs';
import path from 'node:path';
import type { ExtraPad, ExtrasState, PadTarget } from '../shared/gameplay';
import { padTargets } from '../shared/gameplay';
import type { GameOptions } from './gameOptions';
import { dropFile, readJson, writeJson } from './jsonFile';
import { modelFor, padModels, type Channel, type PadModel, type PadReading } from './extraPads';
import type { HidDevice, HidInfo } from './native/hid';

export interface ExtraIO { list(): HidInfo[]; open(info: HidInfo, model: PadModel): Channel | null }
type Pending = Record<string, Record<string, string>>;
interface Found { model: PadModel; info: HidInfo; reading: PadReading }
const ALL = '*';
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Canal de mensagens de 64 bytes sobre o HID compartilhado: o jogo e o programa do fabricante continuam usando o controle. */
export function hidChannel(device: HidDevice | null, pages: number[]): Channel | null {
  if (!device) return null;
  if (!device.writable || !pages.includes(device.usagePage) || device.outputLength !== 64 || device.inputLength !== 64) { device.close(); return null; }
  const queue: Buffer[] = [];
  return {
    async send(data) {
      const report = Buffer.alloc(64);
      data.copy(report);
      for (let i = 0; i < 100; i++) { if (device.write(report)) return; await wait(10); }
      throw new Error('O controle não aceitou a mensagem.');
    },
    async receive(ms) {
      for (const end = Date.now() + ms; ;) {
        if (!queue.length) queue.push(...device.read());
        if (queue.length) return queue.shift()!;
        if (Date.now() >= end) return null;
        await wait(3);
      }
    },
    close: () => device.close(),
  };
}

export class ExtraButtons {
  private game: string | null = null;
  private lock: Promise<unknown> = Promise.resolve();
  private timer?: ReturnType<typeof setInterval>;
  private seen = '';
  private file: string;
  private retry = 0;
  constructor(private dir: string, private options: GameOptions, private io: ExtraIO, private enabled: () => boolean) {
    this.file = path.join(dir, 'antes.json');
    // Sobrou algo de uma queda: devolve assim que o controle aparecer.
    if (Object.keys(this.pending()).length) { this.watch(); void this.sync().catch(() => {}); }
  }
  private pending(): Pending { return readJson<Pending>(this.file) ?? {}; }
  private savePending(p: Pending) {
    for (const k of Object.keys(p)) if (!Object.keys(p[k]).length) delete p[k];
    if (Object.keys(p).length) writeJson(this.file, p); else dropFile(this.file);
  }
  private alone<T>(work: () => Promise<T>): Promise<T> { const next = this.lock.then(work, work); this.lock = next.catch(() => {}); return next; }

  private async withPad<T>(f: { info: HidInfo; model: PadModel }, work: (c: Channel) => Promise<T>) {
    const c = this.io.open(f.info, f.model);
    if (!c) throw new Error('Não achei o controle.');
    try { return await work(c); } finally { c.close(); }
  }
  private async find(): Promise<Found[]> {
    const found: Found[] = [];
    for (const info of this.io.list()) {
      const model = modelFor(info.vendor, info.product);
      if (!model || found.some(f => f.model === model)) continue;
      const c = this.io.open(info, model);
      if (!c) continue;
      try { const reading = await model.read(c, info.product); if (reading) found.push({ model, info, reading }); } catch { /* Desligou no meio. */ } finally { c.close(); }
    }
    return found;
  }
  /** O launcher passa a usar os botões daquele jogo, ou devolve tudo com null. */
  playing(game: string | null) {
    this.game = game;
    if (!game && !Object.keys(this.pending()).length) { this.stop(); return; }
    if (game && !this.options.hasExtras && !Object.keys(this.pending()).length) return;
    this.watch();
    void this.sync().catch(() => {});
  }
  private watch() { this.retry = Date.now(); this.seen = this.present(); this.timer ??= setInterval(() => this.tick(), 4000); this.timer.unref?.(); }
  stop() { clearInterval(this.timer); this.timer = undefined; }
  private present() { return this.io.list().filter(i => modelFor(i.vendor, i.product)).map(i => i.path).sort().join('|'); }
  private tick() {
    if (!this.game && !Object.keys(this.pending()).length) { this.stop(); return; }
    const now = this.present(), changed = now !== this.seen;
    this.seen = now;
    // Pelo receptor o Windows não avisa que o controle ligou: tenta também de tempos em tempos.
    if (now && (changed || Date.now() - this.retry > 30_000)) { this.retry = Date.now(); void this.sync().catch(() => {}); }
  }
  private wanted(model: PadModel, extra: string): PadTarget | undefined {
    return this.game && this.enabled() ? this.options.extra(model.id, this.game, extra) ?? this.options.extra(model.id, ALL, extra) : undefined;
  }

  /** Deixa cada controle como deve estar agora e grava só o que está diferente. Devolve os que responderam. */
  sync(): Promise<string[]> {
    return this.alone(async () => {
      const done: string[] = [];
      if (!Object.keys(this.pending()).length && (!this.game || !this.options.hasExtras)) return done;
      for (const f of await this.find()) {
        const { model, reading } = f;
        // Sobra de outro perfil, trocado no controle durante o jogo.
        for (const key of Object.keys(this.pending())) {
          const [pad, profile] = key.split('|');
          if (pad !== model.id || Number(profile) === reading.profile || !reading.readable) continue;
          await this.withPad(f, c => model.write(c, Number(profile), Object.fromEntries(Object.entries(this.pending()[key]).map(([e, h]) => [e, Buffer.from(h, 'hex')]))));
          const p = this.pending(); delete p[key]; this.savePending(p);
        }
        if (reading.locked || !reading.readable) continue;
        const key = model.id + '|' + reading.profile, before = this.pending()[key] ?? {}, write: Record<string, Buffer> = {}, mine: string[] = [], back: string[] = [];
        for (const { id } of model.extras) {
          const target = this.wanted(model, id);
          if (target === undefined || target === '?') {
            if (before[id] === undefined) continue;
            back.push(id);
            const old = Buffer.from(before[id], 'hex');
            if (!old.equals(reading.raw[id])) write[id] = old;
          } else if (model.target(id, reading.raw[id]) !== target) { write[id] = model.build(id, target); mine.push(id); }
        }
        if (Object.keys(write).length) await this.withPad(f, async c => {
          await this.keepCopy(model, reading.profile, c);
          if (mine.length) {
            // Se já havia anotação, vale a mais antiga: é o que a pessoa tinha.
            const p = this.pending(), m = p[key] ??= {};
            for (const e of mine) m[e] ??= reading.raw[e].toString('hex');
            this.savePending(p);
          }
          await model.write(c, reading.profile, write);
        });
        if (back.length) { const p = this.pending(); for (const e of back) delete p[key]?.[e]; this.savePending(p); }
        done.push(model.id);
      }
      return done;
    });
  }
  private async keepCopy(model: PadModel, profile: number, c: Channel) {
    const file = path.join(this.dir, `${model.id}-perfil${profile}-original.bin`);
    if (fs.existsSync(file)) return;
    const bytes = await model.copy(c, profile);
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(file, bytes, { flag: 'wx' });
  }

  async state(game: string | null): Promise<ExtrasState> {
    const list = await this.alone(() => this.find()), pending = this.pending();
    const pads: ExtraPad[] = list.map(({ model, reading }) => ({ id: model.id, name: model.name, battery: reading.battery, charging: reading.charging, locked: reading.locked, readable: reading.readable,
      buttons: model.extras.map(({ id, back }) => {
        const own = game ? this.options.extra(model.id, game, id) : undefined, all = this.options.extra(model.id, ALL, id), old = pending[model.id + '|' + reading.profile]?.[id];
        return { id, back, target: own ?? all ?? model.target(id, old ? Buffer.from(old, 'hex') : reading.raw[id]), from: own !== undefined ? 'game' as const : all !== undefined ? 'all' as const : 'pad' as const };
      }) }));
    return { enabled: this.enabled(), playing: !!this.game, pads };
  }
  /** Só grava no controle agora se houver um jogo aberto. Se falhar, a escolha volta ao que era. */
  async set(pad: unknown, game: string | null, extra: unknown, target: unknown) {
    const model = padModels.find(m => m.id === pad), button = model?.extras.find(e => e.id === extra)?.id, scope = game ?? ALL;
    if (!model || !button || !(target === null || target === '' || (padTargets as readonly unknown[]).includes(target))) throw new Error('Botão inválido.');
    const old = this.options.extra(model.id, scope, button);
    this.options.setExtra(model.id, scope, button, target as PadTarget | null);
    if (!this.game) return;
    this.watch();
    try { if (!(await this.sync()).includes(model.id)) throw new Error('O controle não respondeu.'); }
    catch (err) { this.options.setExtra(model.id, scope, button, old ?? null); throw err; }
  }
  prepare(pad: unknown) {
    return this.alone(async () => {
      const f = (await this.find()).find(x => x.model.id === pad);
      if (!f?.model.prepare) throw new Error('Não achei o controle.');
      return this.withPad(f, async c => { await this.keepCopy(f.model, f.reading.profile, c); return f.model.prepare!(c); });
    });
  }
}

/** Controle de mentira para testes: o arquivo é o perfil do G7 Pro e recebe as mudanças. Nenhum aparelho real é aberto. */
export function fakePads(file: string): ExtraIO {
  return {
    list: () => fs.existsSync(file) ? [{ path: 'teste', vendor: 0x3537, product: 0x10b9 }] : [],
    open() {
      const queue: Buffer[] = [];
      return {
        async send(data) {
          const m = Buffer.concat([data, Buffer.alloc(64)]), r = Buffer.alloc(64), at = m.readUInt16BE(3);
          r[0] = 16;
          if (m[1] === 11) { r[1] = 12; r[2] = 1; }
          else if (m[1] === 4) { r[1] = 5; m.copy(r, 2, 2, 6); fs.readFileSync(file).copy(r, 6, at, at + m[5]); }
          else if (m[1] === 3) { const d = fs.readFileSync(file); m.copy(d, at, 6, 6 + m[5]); fs.writeFileSync(file, d); r[1] = 6; }
          const status = Buffer.alloc(64); status[0] = 18; status[36] = 72;
          queue.push(r, status);
        },
        receive: async () => queue.shift() ?? (await wait(2), null),
        close() {},
      };
    },
  };
}
