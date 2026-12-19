import type { Action } from '../../renderer/lib/input';
import type { Pad } from './xinput';

export const shortcut = 'Control+Shift+Home';
const buttons: [number, Action][] = [
  [1, 'up'], [2, 'down'], [4, 'left'], [8, 'right'], [16, 'start'], [32, 'select'],
  [256, 'lb'], [512, 'rb'], [4096, 'accept'], [8192, 'back'], [16384, 'x'], [32768, 'y'],
];

// Guarda as bordas por jogador. Desconectar não equivale a soltar Guide.
// Uma ação mantida ao abrir o menu só vale depois de soltar e apertar de novo.
export class NativeInput {
  private guides = new Map<number, number>();
  private held = new Map<Action, number>();
  private routing = false;
  private timer?: NodeJS.Timeout;
  constructor(private read: () => Pad[], private open: () => boolean, private focused: () => boolean,
    private toggle: () => void, private send: (action: Action) => void) {}

  get interval() { return this.open() ? 1000 / 60 : 100; }

  start() {
    this.stop();
    // Compensa a fração de milissegundo que setTimeout arredonda para baixo.
    let next = performance.now();
    const poll = () => {
      const now = performance.now();
      this.tick(now);
      next = Math.max(next, now - 2) + this.interval;
      this.timer = setTimeout(poll, Math.max(1, Math.round(next - performance.now())));
    };
    poll();
  }
  stop() { clearTimeout(this.timer); }

  tick(now: number) {
    const pads = this.read();
    let toggle = false;
    for (const id of this.guides.keys()) if (!pads.some(p => p.player === id)) this.guides.delete(id);
    for (const p of pads) {
      const start = this.guides.get(p.player);
      if (p.guide && start === undefined) this.guides.set(p.player, now);
      if (!p.guide && start !== undefined) {
        this.guides.delete(p.player);
        if (now - start < 600) toggle = true;
      }
    }
    if (toggle) this.toggle();
    if (!this.open() || this.focused() || toggle) {
      this.routing = false;
      this.held.clear();
      return;
    }
    const active = new Set<Action>();
    for (const p of pads) {
      for (const [mask, action] of buttons) if (p.buttons & mask) active.add(action);
      if (Math.abs(p.x) > .55) active.add(p.x < 0 ? 'left' : 'right');
      if (Math.abs(p.y) > .55) active.add(p.y < 0 ? 'up' : 'down');
    }
    for (const action of this.held.keys()) if (!active.has(action)) this.held.delete(action);
    for (const action of active) {
      const next = this.held.get(action);
      if (next !== undefined && now < next) continue;
      if (this.routing) this.send(action);
      const repeat = this.routing && ['up', 'down', 'left', 'right'].includes(action);
      this.held.set(action, repeat ? now + (next === undefined ? 360 : 85) : Infinity);
    }
    this.routing = true;
  }
}
