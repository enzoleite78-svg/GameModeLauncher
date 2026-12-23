// HDR automático (v1.8): liga antes de o jogo abrir e desliga depois. Só desliga o que o launcher ligou, inclusive
// se ele cair no meio: as telas ligadas ficam anotadas em disco antes da mudança.
import type { Screen } from './native/screens';
import { dropFile, readJson, writeJson } from './jsonFile';

export interface HdrIO { screens(): Screen[]; set(path: string, on: boolean): boolean }
const GONE = 10_000;

export class AutoHdr {
  private timer?: ReturnType<typeof setInterval>;
  private idle?: number;
  private mine: string[];
  constructor(private o: { file: string; io: HdrIO; playing: () => boolean; now?: () => number; every?: number }) {
    const saved = readJson<{ screens?: unknown }>(o.file)?.screens;
    this.mine = Array.isArray(saved) ? saved.filter((p): p is string => typeof p === 'string') : [];
    if (this.mine.length) this.watch();
  }
  private now() { return (this.o.now ?? Date.now)(); }
  private keep(list: string[]) {
    if (list.length) writeJson(this.o.file, { screens: list }); else dropFile(this.o.file);
    this.mine = list;
  }
  private watch() {
    this.idle = undefined;
    this.timer ??= setInterval(() => this.tick(), this.o.every ?? 2000);
    this.timer.unref?.();
  }
  get pending() { return this.mine.length > 0; }

  /** Antes de abrir o jogo. Tela sem HDR ou já em HDR fica como está; um erro nunca impede o jogo. */
  start() {
    try {
      const wanted = this.o.io.screens().filter(s => s.active && s.hdr === false).map(s => s.path);
      if (!wanted.length) { if (this.pending) this.watch(); return; }
      const before = this.mine;
      this.keep([...new Set([...before, ...wanted])]);
      const done = wanted.filter(p => this.o.io.set(p, true));
      this.keep([...new Set([...before, ...done])]);
      if (this.pending) this.watch();
    } catch { /* O jogo abre sem HDR. */ }
  }
  /** Espera o jogo sumir por 10 s: alguns fecham e abrem de novo sozinhos. */
  tick() {
    if (this.o.playing()) { this.idle = undefined; return; }
    this.idle ??= this.now();
    if (this.now() - this.idle >= GONE) this.restore();
  }
  restore() {
    let left = this.mine;
    try {
      const now = new Map(this.o.io.screens().filter(s => s.active).map(s => [s.path, s]));
      // Tela desligada agora continua anotada e é acertada quando voltar.
      left = this.mine.filter(p => { const s = now.get(p); return !s || s.hdr === true && !this.o.io.set(p, false); });
      this.keep(left);
    } catch { /* Tenta de novo no próximo ciclo. */ }
    if (!left.length) this.stop();
    return !left.length;
  }
  /** O Modo Jogo passa a cuidar das telas que estavam por conta do jogo. */
  release() { const list = this.mine; this.keep([]); this.stop(); return list; }
  stop() { clearInterval(this.timer); this.timer = undefined; }
}
