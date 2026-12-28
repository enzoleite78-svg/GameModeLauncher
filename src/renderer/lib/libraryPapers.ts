// Papéis de parede geométricos da Biblioteca, desenhados aqui em código. Cada um é um degradê e poucas camadas de formas;
// a animação (libraryBackground.css) move ou acende a camada inteira, então nada é redesenhado a cada quadro.
import type { PaperId } from '../../shared/libraryBackground';

type Theme = 'dark' | 'light';
export interface PaperLayer { motion: 'still' | 'drift' | 'sway' | 'glow' | 'glow-late' | 'slide' | 'slide-slow' | 'slide-back' | 'spin' | 'spin-back' | 'float' | 'float-late'; paths: { d: string; fill: string }[]; opacity?: number }
export interface Paper { base: string; layers: PaperLayer[] }

const W = 1600, H = 900;
const n = (v: number) => +v.toFixed(1);
const poly = (...p: number[][]) => 'M' + p.map(([x, y]) => n(x) + ' ' + n(y)).join('L') + 'Z';
const box = (x: number, y: number, w: number, r: number) => `M${n(x + r)} ${n(y)}h${n(w - 2 * r)}q${r} 0 ${r} ${r}v${n(w - 2 * r)}q0 ${r} ${-r} ${r}h${n(2 * r - w)}q${-r} 0 ${-r} ${-r}v${n(2 * r - w)}q0 ${-r} ${r} ${-r}Z`;
const turn = ([x, y]: number[], deg: number, cx = W / 2, cy = H / 2) => {
  const a = deg * Math.PI / 180, dx = x - cx, dy = y - cy;
  return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)];
};
/** Sorteio com semente: o desenho é sempre o mesmo. */
function dice(seed: number) {
  return () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2 ** 32; };
}
const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
/** Cor no ponto `t` (0 a 1) de um degradê, em poucos passos para juntar formas da mesma cor. */
function tone(ramp: string[], t: number) {
  const at = Math.round(Math.max(0, Math.min(1, t)) * 18) / 18 * (ramp.length - 1), i = Math.min(ramp.length - 2, Math.floor(at));
  const a = rgb(ramp[i]), b = rgb(ramp[i + 1]);
  return '#' + a.map((v, k) => Math.round(v + (b[k] - v) * (at - i)).toString(16).padStart(2, '0')).join('');
}
/** Junta as formas da mesma cor em um só traçado. */
function group(shapes: { d: string; fill: string }[]) {
  const map = new Map<string, string>();
  for (const s of shapes) map.set(s.fill, (map.get(s.fill) ?? '') + s.d);
  return [...map].map(([fill, d]) => ({ fill, d }));
}
const slope = (x: number, y: number) => x / W * .62 + y / H * .38;
const sheen = (ramp: string[]) => `linear-gradient(125deg, ${ramp.join(', ')})`;

/** Do canto de cima ao de baixo; `glow` são as cores das peças que acendem. */
const ramps: Record<PaperId, Record<Theme, { ramp: string[]; glow: string[] }>> = {
  triangulos: { dark: { ramp: ['#0c2350', '#3a1f6b', '#6a1b55'], glow: ['#1c5f9e', '#7a3fb8', '#a8386f'] }, light: { ramp: ['#bfe0ff', '#dccdfb', '#ffcfe0'], glow: ['#eaf6ff', '#f4ecff', '#fff0f6'] } },
  quadrados: { dark: { ramp: ['#063b45', '#0d4a3c', '#3c4a12'], glow: ['#11758a', '#1b7a57', '#69711f'] }, light: { ramp: ['#b8ecee', '#c6efd2', '#eef0b4'], glow: ['#e6fbfb', '#ecfbf0', '#fbfbe0'] } },
  hexagonos: { dark: { ramp: ['#4a2406', '#5c1c1c', '#3d1444'], glow: ['#96540f', '#a03a30', '#7d3586'] }, light: { ramp: ['#ffe2ae', '#ffd0bd', '#f0cdf3'], glow: ['#fff6e0', '#fff0ea', '#fbedfc'] } },
  ondas: { dark: { ramp: ['#071a3d', '#0a3f66', '#0a5f6b'], glow: ['#123b78', '#0e5c86', '#11717a'] }, light: { ramp: ['#d9ecff', '#b9e0f7', '#aee6e2'], glow: ['#cfe4fb', '#b2dcf4', '#a6e2dc'] } },
  faixas: { dark: { ramp: ['#4d0f3c', '#5a1a5e', '#23256e'], glow: ['#8a2a5e', '#6c3a9a', '#2f55a4'] }, light: { ramp: ['#ffcfe6', '#e6cdfa', '#c7d5ff'], glow: ['#ffe6f2', '#f3e6fe', '#e2eaff'] } },
  circulos: { dark: { ramp: ['#12184d', '#33206e', '#64205f'], glow: ['#2f4aa0', '#6236a6', '#9a3a82'] }, light: { ramp: ['#cdd8ff', '#dfd0fb', '#fbd0ea'], glow: ['#e8eeff', '#f3eaff', '#fff0f9'] } },
  cubos: { dark: { ramp: ['#0b2f4f', '#17406b', '#3b2f7d'], glow: ['#1f6f9e', '#3a68b0', '#6a55b8'] }, light: { ramp: ['#c2e2f6', '#c9d8fa', '#d9d0fa'], glow: ['#eaf6fd', '#edf2ff', '#f3efff'] } },
  confete: { dark: { ramp: ['#141a3a', '#24204d', '#371c4a'], glow: ['#b0356a', '#1a7187', '#8a5a10', '#5a49b8', '#23754a'] }, light: { ramp: ['#f3f0ff', '#fdeef6', '#fff3e2'], glow: ['#ffb3cf', '#a5e4ea', '#ffd793', '#cfc4ff', '#b5e8c4'] } },
  montanhas: { dark: { ramp: ['#33164f', '#6b2350', '#8a3a30'], glow: ['#4d2560', '#33205a', '#1c1a4a', '#0e1230'] }, light: { ramp: ['#d5dcff', '#ffd9e6', '#ffe6c4'], glow: ['#dccdf2', '#c9c2ee', '#b7bfe8', '#a9bfe2'] } },
  prisma: { dark: { ramp: ['#0a2a4a', '#2a1c5a', '#4a1444'], glow: ['#1670a0', '#6a35b4', '#a8306c', '#17766a'] }, light: { ramp: ['#dff1ff', '#eee4ff', '#ffe6f0'], glow: ['#a9dcfa', '#d3bdfb', '#ffbcd6', '#ace8d8'] } },
};

/** Peças em malha: todas na camada de base e algumas, mais claras, em duas camadas que acendem e apagam. */
function mosaic(tiles: { at: number[]; d: string; shade?: number }[], c: { ramp: string[]; glow: string[] }, seed: number, lit = .1): PaperLayer[] {
  const roll = dice(seed), base: { d: string; fill: string }[] = [], glow: { d: string; fill: string }[][] = [[], []];
  for (const t of tiles) {
    const p = slope(t.at[0], t.at[1]) + (t.shade ?? (roll() - .5) * .3);
    base.push({ d: t.d, fill: tone(c.ramp, p) });
    const luck = roll();
    if (luck < lit * 2) glow[luck < lit ? 0 : 1].push({ d: t.d, fill: tone(c.glow, p) });
  }
  return [{ motion: 'still', paths: group(base) }, { motion: 'glow', paths: group(glow[0]) }, { motion: 'glow-late', paths: group(glow[1]) }];
}

const draw: Record<PaperId, (c: { ramp: string[]; glow: string[] }) => PaperLayer[]> = {
  triangulos(c) {
    const s = 150, h = s * Math.sqrt(3) / 2, tiles = [];
    for (let row = 0; row * h < H; row++) for (let i = -1; i * s / 2 < W + s; i++) {
      const x = i * s / 2, y = row * h, up = (i + row) % 2 === 0;
      tiles.push({ at: [x + s / 2, y + h / 2], d: up ? poly([x, y + h], [x + s / 2, y], [x + s, y + h]) : poly([x, y], [x + s, y], [x + s / 2, y + h]) });
    }
    return mosaic(tiles, c, 11, .08);
  },
  quadrados(c) {
    const s = 118, tiles = [], roll = dice(5);
    for (let y = -10; y < H; y += s) for (let x = -20; x < W; x += s) {
      const inner = 6 + Math.floor(roll() * 3) * 11;
      tiles.push({ at: [x + s / 2, y + s / 2], d: box(x + inner, y + inner, s - inner * 2, 16) });
    }
    return mosaic(tiles, c, 23, .1);
  },
  hexagonos(c) {
    const r = 82, w = r * Math.sqrt(3), tiles = [];
    for (let row = 0; row * r * 1.5 < H + r; row++) for (let i = 0; i * w < W + w; i++) {
      const cx = i * w + (row % 2 ? w / 2 : 0), cy = row * r * 1.5;
      tiles.push({ at: [cx, cy], d: poly(...Array.from({ length: 6 }, (_, k) => { const a = (k * 60 - 90) * Math.PI / 180; return [cx + (r - 5) * Math.cos(a), cy + (r - 5) * Math.sin(a)]; })) });
    }
    return mosaic(tiles, c, 37, .1);
  },
  cubos(c) {
    const r = 92, w = r * Math.sqrt(3), tiles = [];
    for (let row = 0; row * r * 1.5 < H + r; row++) for (let i = 0; i * w < W + w; i++) {
      const cx = i * w + (row % 2 ? w / 2 : 0), cy = row * r * 1.5, p = (k: number) => { const a = (k * 60 - 90) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
      tiles.push({ at: [cx, cy], shade: .18, d: poly([cx, cy], p(5), p(0), p(1)) }, { at: [cx, cy], shade: -.02, d: poly([cx, cy], p(1), p(2), p(3)) }, { at: [cx, cy], shade: -.24, d: poly([cx, cy], p(3), p(4), p(5)) });
    }
    return mosaic(tiles, c, 41, .05);
  },
  // Cada onda tem duas voltas iguais: a camada anda uma volta e recomeça sem emenda.
  ondas(c) {
    return (['slide-slow', 'slide-back', 'slide'] as const).map((motion, i) => {
      const y0 = 330 + i * 185, points = Array.from({ length: 81 }, (_, k) => { const a = k / 80 * Math.PI * 4; return [k / 80 * W, y0 + Math.sin(a + i * 2) * (66 - i * 10) + Math.sin(a * 2 + i) * 20]; });
      return { motion, paths: [{ d: poly([0, H], ...points, [W, H]), fill: c.glow[i] }] };
    });
  },
  faixas(c) {
    const band = (x: number, w: number) => poly(...[[x, -900], [x + w, -900], [x + w, H + 900], [x, H + 900]].map(p => turn(p, 32)));
    const roll = dice(9), shapes: { d: string; fill: string }[][] = [[], []];
    for (let x = -700, i = 0; x < W + 700; i++) { const w = 40 + roll() * 120; shapes[i % 2].push({ d: band(x, w), fill: tone(c.glow, (x + 700) / (W + 1400)) }); x += w + 30 + roll() * 70; }
    return [{ motion: 'drift', paths: group(shapes[0]), opacity: .75 }, { motion: 'sway', paths: group(shapes[1]), opacity: .5 }];
  },
  circulos(c) {
    const ring = (x: number, y: number, r: number, w: number) => [r, r - w].map((q, i) => `M${n(x - q)} ${n(y)}a${n(q)} ${n(q)} 0 1 ${i} ${n(q * 2)} 0a${n(q)} ${n(q)} 0 1 ${i} ${n(-q * 2)} 0Z`).join('');
    const set = (x: number, y: number, first: number, count: number, step: number) => group(Array.from({ length: count }, (_, i) => ({ d: ring(x, y, first + i * step, step * .55), fill: tone(c.glow, i / (count - 1)) })));
    return [{ motion: 'drift', paths: set(1330, 160, 60, 8, 92), opacity: .7 }, { motion: 'sway', paths: set(190, 850, 50, 6, 84), opacity: .7 }, { motion: 'glow', paths: set(760, 420, 26, 3, 44), opacity: .8 }];
  },
  confete(c) {
    const roll = dice(77);
    return (['float', 'float-late', 'drift'] as const).map((motion, layer) => ({ motion, opacity: [.95, .75, .5][layer], paths: group(Array.from({ length: 26 }, (_, i) => {
      // Uma peça por casa de uma malha, para não amontoar.
      const cx = (i % 7 + .15 + roll() * .7) * W / 7, cy = (Math.floor(i / 7) + .15 + roll() * .7) * H / 4, r = [17, 27, 42][layer] * (.7 + roll() * .6), a = roll() * 360, kind = Math.floor(roll() * 4);
      const d = kind === 0 ? `M${n(cx - r)} ${n(cy)}a${n(r)} ${n(r)} 0 1 0 ${n(r * 2)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-r * 2)} 0Z`
        : poly(...Array.from({ length: kind === 1 ? 3 : kind === 2 ? 4 : 6 }, (_, k, sides = kind === 1 ? 3 : kind === 2 ? 4 : 6) => turn([cx + r, cy], a + k * 360 / sides, cx, cy)));
      return { d, fill: c.glow[Math.floor(roll() * c.glow.length)] };
    })) }));
  },
  montanhas(c) {
    return c.glow.map((fill, i) => {
      const roll = dice(100 + i * 7), y0 = 420 + i * 125, points: number[][] = [];
      for (let x = -60, up = true; x < W + 200; x += 70 + roll() * 110, up = !up) points.push([x, y0 + (up ? -1 : 1) * (28 + roll() * (110 - i * 18))]);
      return { motion: (['still', 'sway', 'drift', 'still'] as const)[i], paths: [{ d: poly([-60, H], ...points, [W + 200, H]), fill }] };
    });
  },
  prisma(c) {
    const shard = (deg: number, near: number, far: number, wide: number) => poly(...[[W / 2 + near, H / 2], [W / 2 + far, H / 2 - wide], [W / 2 + far, H / 2 + wide]].map(p => turn(p, deg)));
    const fan = (count: number, start: number, near: number, wide: number, shift: number) => group(Array.from({ length: count }, (_, i) => ({ d: shard(start + i * 360 / count, near, 1150, wide), fill: c.glow[(i + shift) % c.glow.length] })));
    return [{ motion: 'spin', paths: fan(8, 0, 40, 210, 0), opacity: .5 }, { motion: 'spin-back', paths: fan(12, 14, 210, 120, 1), opacity: .45 }];
  },
};

const made = new Map<string, Paper>();
export function paper(id: PaperId, theme: Theme): Paper {
  const key = id + theme, old = made.get(key);
  if (old) return old;
  const c = ramps[id][theme], next = { base: sheen(c.ramp), layers: draw[id](c) };
  made.set(key, next);
  return next;
}
/** Todas as cores que podem ficar atrás de um texto, para conferir o contraste. */
export const paperColors = (id: PaperId, theme: Theme) => [...ramps[id][theme].ramp, ...ramps[id][theme].glow];
