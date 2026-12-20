import { mouse } from './native/sendInput';
import type { Pad } from './native/xinput';

// A curva recomeça em zero na borda da zona morta e chega a um no fim do curso.
export const curve = (axis: number, deadzone=.15, exponent=2) =>
  Math.sign(axis) * (Math.max(0, Math.abs(axis) - deadzone) / (1-deadzone)) ** exponent;

export class MouseMode {
  private fraction = [0, 0, 0, 0];
  private left = false;
  private lastButtons = 0;
  private backSince?: number;
  private armed = false;

  constructor(private send = mouse) {}

  stop() {
    if (this.left) this.send(4);
    this.left = false;
    this.armed = false;
    this.fraction.fill(0);
    this.lastButtons = 0;
    this.backSince = undefined;
  }

  tick(pad: Pad, now: number, speed: number, tuning?:{stick:number;trigger:number;exponent:number}) {
    const trigger=tuning?.trigger ?? .5;
    // O A que abre o modo não pode clicar na janela que acabou de receber o foco.
    if (!this.armed) {
      this.armed = !(pad.buttons & (4096 | 16384 | 256 | 512)) && pad.rt <= trigger && Math.hypot(pad.rx, pad.ry) <= .55;
      return true;
    }
    if (pad.buttons & 8192) this.backSince ??= now;
    else this.backSince = undefined;
    if (this.backSince !== undefined && now - this.backSince >= 1000) return false;

    // Preservar frações entre leituras permite movimentos precisos perto do centro.
    const [x, y, horizontal, vertical] = [pad.x, pad.y, pad.rx, -pad.ry].map((axis, i) => {
      this.fraction[i] += curve(axis,tuning?.stick,tuning?.exponent) * (i < 2 ? speed : 16);
      const pixels = Math.trunc(this.fraction[i]);
      this.fraction[i] -= pixels;
      return pixels;
    });
    if (x || y) this.send(1, x, y);
    if (horizontal) this.send(4096, 0, 0, horizontal);
    if (vertical) this.send(2048, 0, 0, vertical);

    // A e RT compartilham o botão esquerdo. Só soltar quando ambos forem liberados.
    const left = !!(pad.buttons & 4096) || pad.rt > trigger;
    if (left !== this.left) this.send(left ? 2 : 4);
    this.left = left;
    const pressed = pad.buttons & ~this.lastButtons;
    if (pressed & 16384) { this.send(8); this.send(16); }
    for (const [mask, data] of [[256, 1], [512, 2]]) {
      if (pressed & mask) { this.send(128, 0, 0, data); this.send(256, 0, 0, data); }
    }
    this.lastButtons = pad.buttons;
    return true;
  }
}
