// Relatórios HID do DualSense e do Switch Pro (v1.2, C2). Funções puras: os bytes chegam do
// native/hid.ts e saem no mesmo formato do XInput (Pad), mais giroscópio e acelerômetro.
// Os botões seguem a posição física, como a Gamepad API: o de baixo é sempre "A".

/** Máscaras do XINPUT_GAMEPAD. */
export const XB = {
  up: 0x1, down: 0x2, left: 0x4, right: 0x8, start: 0x10, back: 0x20, l3: 0x40, r3: 0x80,
  lb: 0x100, rb: 0x200, a: 0x1000, b: 0x2000, x: 0x4000, y: 0x8000,
} as const;

export type HidKind = 'dualsense' | 'switch-pro';
export interface Motion { gyro: [number, number, number]; accel: [number, number, number] }
export interface HidState {
  buttons: number; guide: boolean; lt: number; rt: number; x: number; y: number; rx: number; ry: number;
  /** Graus por segundo e g. Ausente quando o relatório não traz sensores (modo simples). */
  motion?: Motion;
}

export const DEVICES: { vendor: number; product: number; kind: HidKind; name: string }[] = [
  { vendor: 0x054c, product: 0x0ce6, kind: 'dualsense', name: 'DualSense' },
  { vendor: 0x054c, product: 0x0df2, kind: 'dualsense', name: 'DualSense Edge' },
  { vendor: 0x057e, product: 0x2009, kind: 'switch-pro', name: 'Switch Pro' },
];
export const deviceFor = (vendor: number, product: number) => DEVICES.find(d => d.vendor === vendor && d.product === product);

// Direcional em "hat": 0 = cima, sentido horário, 8 = solto.
const HAT = [XB.up, XB.up | XB.right, XB.right, XB.down | XB.right, XB.down, XB.down | XB.left, XB.left, XB.up | XB.left];
const hat = (value: number) => HAT[value & 0xf] ?? 0;
const byteAxis = (v: number) => Math.max(-1, Math.min(1, (v - 128) / 127));
const round = (n: number) => Math.round(n * 1000) / 1000;

// Escalas aproximadas (±2000 °/s e ±8 g na faixa de 16 bits). A calibração tira o desvio parado.
const DS_GYRO = 1 / 16.4, DS_ACCEL = 1 / 8192;
const NS_GYRO = 0.06103, NS_ACCEL = 0.000244;

function dualsenseButtons(b0: number, b1: number, b2: number) {
  let buttons = hat(b0);
  if (b0 & 0x10) buttons |= XB.x;      // Quadrado
  if (b0 & 0x20) buttons |= XB.a;      // Xis
  if (b0 & 0x40) buttons |= XB.b;      // Círculo
  if (b0 & 0x80) buttons |= XB.y;      // Triângulo
  if (b1 & 0x01) buttons |= XB.lb;
  if (b1 & 0x02) buttons |= XB.rb;
  if (b1 & 0x10) buttons |= XB.back;   // Create
  if (b1 & 0x20) buttons |= XB.start;  // Options
  if (b1 & 0x40) buttons |= XB.l3;
  if (b1 & 0x80) buttons |= XB.r3;
  return { buttons, guide: !!(b2 & 0x01) };
}

/**
 * DualSense: USB 0x01 (64 bytes), Bluetooth 0x31 (78 bytes, dados 1 byte adiante) e o 0x01 simples
 * do Bluetooth antes do modo completo (sem sensores, gatilhos no fim).
 */
export function parseDualSense(r: Buffer): HidState | null {
  if (r[0] === 0x01 && r.length >= 28 && r.length <= 64) return dualsenseFull(r, 1);
  if (r[0] === 0x31 && r.length >= 29) return dualsenseFull(r, 2);
  if (r[0] === 0x01 && r.length >= 10) {
    const { buttons, guide } = dualsenseButtons(r[5], r[6], r[7]);
    return { buttons, guide, x: byteAxis(r[1]), y: byteAxis(r[2]), rx: byteAxis(r[3]), ry: byteAxis(r[4]), lt: r[8] / 255, rt: r[9] / 255 };
  }
  return null;
}

function dualsenseFull(r: Buffer, o: number): HidState {
  const { buttons, guide } = dualsenseButtons(r[o + 7], r[o + 8], r[o + 9]);
  const s = (i: number) => r.readInt16LE(o + i);
  return { buttons, guide, x: byteAxis(r[o]), y: byteAxis(r[o + 1]), rx: byteAxis(r[o + 2]), ry: byteAxis(r[o + 3]),
    lt: r[o + 4] / 255, rt: r[o + 5] / 255,
    motion: { gyro: [round(s(15) * DS_GYRO), round(s(17) * DS_GYRO), round(s(19) * DS_GYRO)],
      accel: [round(s(21) * DS_ACCEL), round(s(23) * DS_ACCEL), round(s(25) * DS_ACCEL)] } };
}

// Analógicos de 12 bits do Switch, centro ~2048. O eixo vertical sobe com o valor; o Pad desce.
const twelve = (v: number) => Math.max(-1, Math.min(1, (v - 2048) / 1700));

/** Switch Pro: 0x30 (modo completo, com IMU) ou 0x3F (modo simples, antes dos comandos). */
export function parseSwitchPro(r: Buffer): HidState | null {
  if (r[0] === 0x30 && r.length >= 49) {
    const right = r[3], shared = r[4], left = r[5];
    let buttons = 0;
    if (right & 0x04) buttons |= XB.a;     // B (baixo)
    if (right & 0x08) buttons |= XB.b;     // A (direita)
    if (right & 0x01) buttons |= XB.x;     // Y (esquerda)
    if (right & 0x02) buttons |= XB.y;     // X (cima)
    if (right & 0x40) buttons |= XB.rb;
    if (left & 0x40) buttons |= XB.lb;
    if (left & 0x01) buttons |= XB.down;
    if (left & 0x02) buttons |= XB.up;
    if (left & 0x04) buttons |= XB.right;
    if (left & 0x08) buttons |= XB.left;
    if (shared & 0x01) buttons |= XB.back;
    if (shared & 0x02) buttons |= XB.start;
    if (shared & 0x04) buttons |= XB.r3;
    if (shared & 0x08) buttons |= XB.l3;
    const lx = r[6] | (r[7] & 0xf) << 8, ly = r[7] >> 4 | r[8] << 4;
    const rx = r[9] | (r[10] & 0xf) << 8, ry = r[10] >> 4 | r[11] << 4;
    // Três quadros de IMU; usa o mais recente (o último).
    const s = (i: number) => r.readInt16LE(37 + i);
    return { buttons, guide: !!(shared & 0x10), lt: left & 0x80 ? 1 : 0, rt: right & 0x80 ? 1 : 0,
      x: twelve(lx), y: -twelve(ly), rx: twelve(rx), ry: -twelve(ry),
      motion: { gyro: [round(s(6) * NS_GYRO), round(s(8) * NS_GYRO), round(s(10) * NS_GYRO)],
        accel: [round(s(0) * NS_ACCEL), round(s(2) * NS_ACCEL), round(s(4) * NS_ACCEL)] } };
  }
  if (r[0] === 0x3f && r.length >= 12) {
    const b1 = r[1], b2 = r[2];
    let buttons = hat(r[3]);
    if (b1 & 0x01) buttons |= XB.a;
    if (b1 & 0x02) buttons |= XB.b;
    if (b1 & 0x04) buttons |= XB.x;
    if (b1 & 0x08) buttons |= XB.y;
    if (b1 & 0x10) buttons |= XB.lb;
    if (b1 & 0x20) buttons |= XB.rb;
    if (b2 & 0x01) buttons |= XB.back;
    if (b2 & 0x02) buttons |= XB.start;
    if (b2 & 0x04) buttons |= XB.l3;
    if (b2 & 0x08) buttons |= XB.r3;
    const axis = (i: number) => Math.max(-1, Math.min(1, (r.readUInt16LE(i) - 32768) / 32767));
    return { buttons, guide: !!(b2 & 0x10), lt: b1 & 0x40 ? 1 : 0, rt: b1 & 0x80 ? 1 : 0,
      x: axis(4), y: axis(6), rx: axis(8), ry: axis(10) };
  }
  return null;
}

export const parseReport = (kind: HidKind, report: Buffer) => kind === 'dualsense' ? parseDualSense(report) : parseSwitchPro(report);

// ---------------- Comandos do Switch Pro (só com a opção ligada) ----------------

/** Sequência USB: handshake, 3 Mbit, handshake, HID sem tempo limite. O Bluetooth não precisa dela. */
export const SWITCH_USB_HANDSHAKE = [[0x80, 0x02], [0x80, 0x03], [0x80, 0x02], [0x80, 0x04]];
/** Subcomandos: modo completo (0x03 0x30) e IMU ligado (0x40 0x01). */
export const SWITCH_SUBCOMMANDS: [number, number][] = [[0x03, 0x30], [0x40, 0x01]];
const NEUTRAL_RUMBLE = [0x00, 0x01, 0x40, 0x40, 0x00, 0x01, 0x40, 0x40];

export function switchSubcommand(counter: number, id: number, arg: number, length: number) {
  const out = Buffer.alloc(Math.max(12, length));
  out[0] = 0x01;
  out[1] = counter & 0xf;
  NEUTRAL_RUMBLE.forEach((b, i) => { out[2 + i] = b; });
  out[10] = id;
  out[11] = arg;
  return out;
}

// ---------------- Calibração ----------------

export type Bias = [number, number, number];

/** Média do giroscópio parado. Recusa se houve movimento (desvio padrão alto) ou poucas amostras. */
export function calibrate(samples: [number, number, number][]): Bias | null {
  if (samples.length < 40) return null;
  const mean = [0, 1, 2].map(i => samples.reduce((n, s) => n + s[i], 0) / samples.length);
  const spread = [0, 1, 2].map(i => Math.sqrt(samples.reduce((n, s) => n + (s[i] - mean[i]) ** 2, 0) / samples.length));
  if (spread.some(v => v > 3) || mean.some(v => Math.abs(v) > 40)) return null;
  return mean.map(round) as Bias;
}

export const applyBias = (m: Motion, bias?: Bias): Motion =>
  bias ? { gyro: m.gyro.map((v, i) => round(v - bias[i])) as Bias, accel: m.accel } : m;
