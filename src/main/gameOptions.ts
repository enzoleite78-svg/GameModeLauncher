// Escolhas por jogo que só valem neste PC (v1.8): HDR, telas e botões extras. Ficam fora do catálogo e da nuvem.
import { padTargets, type HdrChoice, type PadTarget, type ScreenChoice } from '../shared/gameplay';
import { readJson, writeJson } from './jsonFile';

interface Data {
  hdr: Record<string, 'on' | 'off'>;
  screens: Record<string, ScreenChoice>;
  /** Monitor da segunda tela. */
  second: string | null;
  /** A escolhida é virtual: vale qualquer outra virtual, porque o caminho muda quando o programa a recria. */
  secondVirtual: boolean;
  secondLight: boolean;
  /** "g7pro|*" ou "g7pro|<jogo>" → botão extra → função. */
  extras: Record<string, Record<string, PadTarget>>;
}
const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const only = <T>(v: unknown, ok: (x: unknown) => boolean) => Object.fromEntries(Object.entries(isMap(v) ? v : {}).filter(([k, x]) => k !== '__proto__' && ok(x))) as Record<string, T>;

export class GameOptions {
  private data: Data;
  constructor(private file: string) {
    const v = readJson<Partial<Data>>(file) ?? {};
    this.data = {
      hdr: only(v.hdr, x => x === 'on' || x === 'off'), screens: only(v.screens, x => x === 'one' || x === 'two'),
      second: typeof v.second === 'string' ? v.second : null, secondVirtual: v.secondVirtual === true, secondLight: v.secondLight !== false,
      extras: only(v.extras, x => isMap(x) && Object.values(x).every(t => t === '' || (padTargets as readonly unknown[]).includes(t))),
    };
  }
  private save(change: (d: Data) => void) {
    const next = structuredClone(this.data);
    change(next);
    writeJson(this.file, next);
    this.data = next;
  }
  hdr(id: string): HdrChoice { return this.data.hdr[id] ?? 'follow'; }
  setHdr(id: string, v: HdrChoice) { this.save(d => { if (v === 'follow') delete d.hdr[id]; else d.hdr[id] = v; }); }
  screens(id: string): ScreenChoice | null { return this.data.screens[id] ?? null; }
  setScreens(id: string, v: ScreenChoice | null) { this.save(d => { if (v) d.screens[id] = v; else delete d.screens[id]; }); }
  get second() { return this.data.second; }
  get secondVirtual() { return this.data.secondVirtual; }
  setSecond(v: string | null, virtual = false) { this.save(d => { d.second = v; d.secondVirtual = virtual; }); }
  get secondLight() { return this.data.secondLight; }
  setSecondLight(on: boolean) { this.save(d => { d.secondLight = on; }); }
  get hasExtras() { return Object.keys(this.data.extras).length > 0; }
  /** Botões extras: uma configuração só por controle, igual em todos os consoles. */
  extra(pad: string, button: string): PadTarget | undefined { return this.data.extras[pad]?.[button]; }
  /** null = volta a valer o que está no controle. */
  setExtra(pad: string, button: string, v: PadTarget | null) {
    this.save(d => {
      const map = { ...d.extras[pad] };
      if (v === null) delete map[button]; else map[button] = v;
      if (Object.keys(map).length) d.extras[pad] = map; else delete d.extras[pad];
    });
  }
}
