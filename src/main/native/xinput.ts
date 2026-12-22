import { dll } from './dll';

// XINPUT_STATE tem o contador de pacotes nos quatro primeiros bytes.
// O eixo vertical segue a Gamepad API (para baixo é positivo).
export function normalize(index: number, data: Buffer, extended: boolean) {
  const axis = (offset: number) => Math.max(-1, data.readInt16LE(offset) / 32767);
  const mask = data.readUInt16LE(4);
  return {
    player: index + 1, buttons: mask & 0xf3ff, guide: extended && !!(mask & 0x400),
    lt: data[6] / 255, rt: data[7] / 255,
    x: axis(8), y: -axis(10), rx: axis(12), ry: -axis(14),
  };
}
/** `direct`: DualSense ou Switch Pro lido por HID (v1.2), jogador 5 em diante. */
export type Pad = ReturnType<typeof normalize> & { direct?: boolean };

export function xinput() {
  for (const name of ['xinput1_4', 'xinput9_1_0']) {
    const api = dll(name);
    const state = api?.('XInputGetState', 'uint32', 'uint32', 'void *');
    if (!state) continue;
    // O ordinal 100 aceita o mesmo buffer, mas inclui o bit do Guide.
    const extended = api?.(100, 'uint32', 'uint32', 'void *');
    const set = api?.('XInputSetState', 'uint32', 'uint32', 'void *');
    const battery = api?.('XInputGetBatteryInformation', 'uint32', 'uint32', 'uint8', 'void *');
    // XInputGetStateEx grava XINPUT_STATE_EX: os 16 bytes do XINPUT_STATE mais
    // 4 de preenchimento (dwPaddingReserved). Um buffer de 16 deixaria a DLL
    // escrever fora da memória do Node. Os 20 bytes servem às duas funções.
    const data = Buffer.alloc(20);
    return {
      guideAvailable: !!extended,
      read() {
        const pads: Pad[] = [];
        for (let i = 0; i < 4; i++) {
          if ((extended ?? state)(i, data) === 0) pads.push(normalize(i, data, !!extended));
        }
        return pads;
      },
      vibrate(player: number, left: number, right: number) {
        const motors = Buffer.alloc(4);
        const speed = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 65535);
        motors.writeUInt16LE(speed(left));
        motors.writeUInt16LE(speed(right), 2);
        return set?.(player - 1, motors) === 0;
      },
      battery(player: number) {
        const info = Buffer.alloc(2);
        return battery?.(player - 1, 0, info) === 0 ? { type: info[0], level: info[1] } : null;
      },
    };
  }
}
