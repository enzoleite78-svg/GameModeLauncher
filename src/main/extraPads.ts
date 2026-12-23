// Como cada controle guarda a função dos botões extras dentro dele (v1.8). Só os modelos listados aqui recebem mensagens.
// 8BitDo Ultimate 2: protocolo documentado por MiguelSanzBr/8bitdo-ultimate2-linux (licença MIT).
import type { PadTarget } from '../shared/gameplay';

export interface Channel { send(data: Buffer): Promise<void>; /** Próxima mensagem, ou null se o tempo acabou. */ receive(ms: number): Promise<Buffer | null>; close(): void }
export interface PadReading { profile: number; battery: number | null; charging: boolean; locked: boolean; readable: boolean; raw: Record<string, Buffer> }
export interface PadModel {
  id: string; name: string; pages: number[];
  /** Cima-esquerda, cima-direita, trás-esquerda, trás-direita. */
  extras: { id: string; back: boolean }[];
  match(vendor: number, product: number): boolean;
  read(c: Channel, product: number): Promise<PadReading | null>;
  build(extra: string, target: PadTarget): Buffer;
  target(extra: string, raw: Buffer | undefined): PadTarget;
  /** Grava e lê de volta. Erro = não ficou guardado. */
  write(c: Channel, profile: number, values: Record<string, Buffer>): Promise<void>;
  copy(c: Channel, profile: number): Promise<Buffer>;
  /** Para o controle num perfil de fábrica: cria um que aceita mudanças e diz o que a pessoa faz. */
  prepare?(c: Channel): Promise<string>;
}
const SILENT = 'O controle parou de responder.', LOST = 'O controle não guardou a mudança.';
const reverse = <T>(map: Record<string, T>, value: T) => Object.keys(map).find(k => map[k] === value) as PadTarget | undefined;
async function until(c: Channel, ms: number, ok: (r: Buffer) => boolean) {
  for (let end = Date.now() + ms, left = ms; left > 0; left = end - Date.now()) { const r = await c.receive(left); if (r && ok(r)) return r; }
  return null;
}

// ---------- GameSir G7 Pro ----------
const G7_ORDER: Record<string, [number, number]> = { L4: [0, 17], R4: [1, 18], L5: [2, 31], R5: [3, 32] };
const G7_CODES: Record<string, number> = { Up: 1, Down: 2, Left: 3, Right: 4, LB: 5, RB: 6, L3: 7, R3: 8, A: 9, B: 10, X: 11, Y: 12, Back: 14, Start: 15, LT: 19, RT: 20 };
const G7_IDS = new Set([0x10b7, 0x10b9, 0x10cd, 0x10ce, 0x10c5, 0x10c6, 0x10fd, 0x10fe, 0x10c7, 0x10c8, 0x10c9, 0x10ca, 0x10cb, 0x10cc, 0x1032, 0x1033, 0x1034, 0x1035, 0x10fb, 0x10fc]);
const G7_SIZE = 1070, g7At = (extra: string) => 176 + 169 * G7_ORDER[extra][0] + 2;
async function g7Ask(c: Channel, type: number, question: number[] | Buffer, ok: (r: Buffer) => boolean = () => true) {
  for (let i = 0; i < 4; i++) {
    await c.send(Buffer.from(question));
    const r = await until(c, 350, x => x[0] === 16 && x[1] === type && ok(x));
    if (r) return r;
  }
  return null;
}
async function g7Read(c: Channel, profile: number, at: number, n: number) {
  const r = await g7Ask(c, 5, [15, 4, profile, at >> 8, at & 255, n], x => x[2] === profile && x.readUInt16BE(3) === at);
  if (!r) throw new Error(SILENT);
  return Buffer.from(r.subarray(6, 6 + n));
}
export const g7pro: PadModel = {
  id: 'g7pro', name: 'GameSir G7 Pro', pages: [0xfff0],
  extras: [{ id: 'L5', back: false }, { id: 'R5', back: false }, { id: 'L4', back: true }, { id: 'R4', back: true }],
  match: (vendor, product) => vendor === 0x3537 && G7_IDS.has(product),
  async read(c) {
    const r = await g7Ask(c, 12, [15, 11]);
    if (!r) return null;
    const profile = r[2] >= 1 && r[2] <= 4 ? r[2] : 1, status = await until(c, 600, x => x[0] === 18), raw: Record<string, Buffer> = {};
    for (const e of g7pro.extras) raw[e.id] = await g7Read(c, profile, g7At(e.id), 6);
    return { profile, battery: status && status[36] <= 100 ? status[36] : null, charging: !!status?.[35], locked: false, readable: true, raw };
  },
  // Sem função = o próprio código do botão, como vem de fábrica. O último byte zerado desliga a macro.
  build: (extra, target) => Buffer.from([1, target === '' ? G7_ORDER[extra][1] : G7_CODES[target], 0, 0, 0, 0]),
  target(extra, b) {
    if (b?.length !== 6 || b[5] & 1 || b[2] || b[3]) return '?';
    if (!(b[0] & 1) || !b[1] || b[1] === G7_ORDER[extra][1]) return '';
    return reverse(G7_CODES, b[1]) ?? '?';
  },
  async write(c, profile, values) {
    // A resposta 1 quer dizer "ocupado": a pergunta é repetida.
    for (const [extra, b] of Object.entries(values)) {
      const at = g7At(extra);
      if (!await g7Ask(c, 6, Buffer.concat([Buffer.from([15, 3, profile, at >> 8, at & 255, b.length]), b]), x => x[2] !== 1)) throw new Error(LOST);
    }
    for (const [extra, b] of Object.entries(values)) if (!(await g7Read(c, profile, g7At(extra), 6)).equals(b)) throw new Error(LOST);
  },
  async copy(c, profile) {
    const parts: Buffer[] = [];
    for (let at = 0; at < G7_SIZE; at += 58) parts.push(await g7Read(c, profile, at, Math.min(58, G7_SIZE - at)));
    return Buffer.concat(parts);
  },
};

// ---------- 8BitDo Ultimate 2 ----------
const U2_SIZE = 1592, U2_PART = 45, U2_ON = 0x20200911;
const U2_PLACE: Record<string, number> = { PR: 18, PL: 19, L4: 20, R4: 21 };
const U2_CODES: Record<string, number> = { Start: 1, L3: 2, R3: 4, Back: 8, X: 0x10, Y: 0x20, Right: 0x40, Left: 0x80, Down: 0x100, Up: 0x200, LB: 0x400, RB: 0x800, B: 0x1000, A: 0x2000, LT: 0x4000, RT: 0x8000 };
const u2At = (profile: number, extra: string) => 224 + 92 * (profile - 1) + 4 + 4 * U2_PLACE[extra];
const u2Ready = (d: Buffer, slot: number) => slot >= 0 && slot <= 2 && d.readUInt32LE(4 * slot) === U2_ON && d.readUInt32LE(224 + 92 * slot) === U2_ON;
const u32 = (...v: number[]) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeUInt32LE(x >>> 0, i * 4)); return b; };
function crc(d: Buffer) {
  let c = 0xffff;
  for (const x of d) { c ^= x; for (let i = 0; i < 8; i++) c = c & 1 ? c >> 1 ^ 0xa001 : c >> 1; }
  return c;
}
function u2Message(command: number, sub: number, data: Buffer, total: number, at: number, check = true) {
  const h = Buffer.alloc(18);
  h[0] = 0x81; h[1] = 4; h.writeUInt16LE(command, 2); h.writeUInt16LE(sub, 4); h.writeUInt16LE(data.length, 6);
  h.writeUInt16LE(check ? crc(data) : 0, 8); h.writeUInt32LE(total, 10); h.writeUInt32LE(at, 14);
  return Buffer.concat([h, data]);
}
const u2Answer = (command: number) => (r: Buffer) => r[0] === 2 && r[1] === 4 && r[2] === 4 && r[3] === 0 && r.readUInt16LE(4) === command;
const u2Ask = async (c: Channel, ms: number, ok: (r: Buffer) => boolean, question: Buffer) => { await c.send(question); return until(c, ms, ok); };
/** Joga fora respostas atrasadas: elas não dizem de qual pedido são. */
const drain = async (c: Channel) => { for (let i = 0; i < 50 && await c.receive(20); i++); };
async function u2ReadAll(c: Channel) {
  const d = Buffer.alloc(U2_SIZE);
  for (let at = 0, failures = 0; at < U2_SIZE;) {
    const n = Math.min(U2_PART, U2_SIZE - at), r = await u2Ask(c, 400, u2Answer(2), u2Message(2, 0, Buffer.alloc(n), U2_SIZE, at));
    const got = r ? Math.min(n, r.readUInt16LE(6)) : 0;
    if (!got) { if (++failures >= (at ? 8 : 3)) return null; await drain(c); continue; }
    failures = 0; r!.copy(d, at, 18, 18 + got); at += got;
  }
  return d;
}
async function u2Write(c: Channel, parts: [number, Buffer][]) {
  const none = Buffer.alloc(0);
  await u2Ask(c, 400, u2Answer(7), u2Message(7, 0, none, 0, 0, false)); // Pausa os avisos de botão.
  try {
    for (const [start, b] of parts) for (let o = 0, failures = 0; o < b.length;) {
      const n = Math.min(U2_PART, b.length - o), r = await u2Ask(c, 500, u2Answer(1), u2Message(1, 0, b.subarray(o, o + n), U2_SIZE, start + o));
      const done = r ? Math.min(n, r.readUInt16LE(6)) : 0;
      if (!done) { if (++failures >= 8) throw new Error(LOST); await drain(c); continue; }
      failures = 0; o += done;
    }
    await new Promise(r => setTimeout(r, 100));
    if (!await u2Ask(c, 4000, u2Answer(6), u2Message(6, 0x123, none, 0, 0, false))) throw new Error(LOST);
  } finally { await u2Ask(c, 400, u2Answer(7), u2Message(7, 1, none, 0, 0, false)).catch(() => {}); }
  const d = await u2ReadAll(c);
  if (!d || parts.some(([at, b]) => !d.subarray(at, at + b.length).equals(b))) throw new Error(LOST);
}
/** Perfil igual ao de fábrica, com os valores que o programa da 8BitDo usa. A marca de "ligado" vai por último. */
function u2NewProfile(mode: number): [number, Buffer][] {
  const nintendo = mode === 0, g = nintendo ? 77 : 0, on = (...b: number[]) => Buffer.concat([u32(U2_ON), Buffer.from(b)]);
  const one = Buffer.alloc(4); one.writeFloatLE(1);
  const name = Buffer.alloc(32); Buffer.from('Launcher', 'utf16le').swap16().copy(name);
  const macros = Buffer.alloc(216); macros.writeUInt32LE(U2_ON);
  for (let i = 0; i < 4; i++) macros[8 + 52 * i + 32] = mode;
  const map = [...nintendo ? ['B', 'A', 'Y', 'X'] : ['A', 'B', 'X', 'Y'], 'LB', 'RB', 'LT', 'RT', 'L3', 'R3', 'Back', 'Start'].map(k => U2_CODES[k])
    .concat(nintendo ? 0x400000 : 0x10000, 0x20000, ['Up', 'Down', 'Left', 'Right'].map(k => U2_CODES[k]), [0, 0, 0, 0]);
  return [[20, name], [116, Buffer.concat([u32(U2_ON), one, one])], [152, on(17, 128, 17, 128)], [176, on(g, 255, g, 255)], [200, u32(U2_ON, 0)], [224, u32(U2_ON, ...map)],
    [500, macros], [1148, on(1, 100, 1, 100)], [1172, u32(0x20190000)], [1181, Buffer.from([10, 40])], [1208, u32(U2_ON, 0x260032, 0x084e50)],
    [1244, Buffer.concat([u32(U2_ON, 0xcc6200, 0xcc0000), Buffer.from([7])])], [1292, u32(U2_ON, ...Array<number>(24).fill(0x7e3200))], [0, u32(U2_ON)]];
}
export const ultimate2: PadModel = {
  id: 'ultimate2', name: '8BitDo Ultimate 2', pages: [0xffa0, 0xff7a],
  extras: [{ id: 'L4', back: false }, { id: 'R4', back: false }, { id: 'PL', back: true }, { id: 'PR', back: true }],
  match: (vendor, product) => vendor === 0x2dc8 && (product === 0x310b || product === 0x6013),
  async read(c, product) {
    let battery: number | null = null;
    if (product === 0x6013) {
      // Pelo receptor quem responde é o controle: sem resposta, ele está desligado.
      const r = await u2Ask(c, 300, x => x[0] === 2 && x[1] === 4 && x[4] === 0x21 && x[5] === 1, Buffer.from([0x81, 4, 0x21, 1, 0, 0, 6]));
      if (!r) return null;
      if (r[18] > 0 && r[18] <= 100) battery = r[18];
    }
    const d = await u2ReadAll(c);
    if (!d) return battery === null ? null : { profile: 0, battery, charging: false, locked: false, readable: false, raw: {} };
    const slot = d.readUInt16LE(18), locked = !u2Ready(d, slot), profile = locked ? 0 : slot + 1, raw: Record<string, Buffer> = {};
    for (const e of ultimate2.extras) { const at = locked ? 0 : u2At(profile, e.id); raw[e.id] = locked ? Buffer.alloc(4) : Buffer.from(d.subarray(at, at + 4)); }
    return { profile, battery, charging: false, locked, readable: true, raw };
  },
  build: (_, target) => u32(target === '' ? 0 : U2_CODES[target]),
  target(_, b) {
    if (b?.length !== 4) return '?';
    const v = b.readUInt32LE();
    return !v || v === 0xffffffff ? '' : reverse(U2_CODES, v) ?? '?';
  },
  async write(c, profile, values) {
    if (profile < 1 || profile > 3) throw new Error(LOST);
    await u2Write(c, Object.entries(values).map(([extra, b]) => [u2At(profile, extra), b]));
  },
  async copy(c) { const d = await u2ReadAll(c); if (!d) throw new Error(SILENT); return d; },
  async prepare(c) {
    const d = await u2ReadAll(c);
    if (!d) throw new Error(SILENT);
    let slot = [0, 1, 2].find(s => u2Ready(d, s));
    if (slot === undefined) { await u2Write(c, u2NewProfile(d.readUInt16LE(16))); slot = 0; }
    return `Aperte o botão de perfil do controle até acender a luz do perfil ${slot + 1}. Depois escolha o botão de novo.`;
  },
};
export const padModels = [g7pro, ultimate2];
export const modelFor = (vendor: number, product: number) => padModels.find(m => m.match(vendor, product));
