// Desenhos das telas do Wii U e do 3DS (v1.8), refeitos em SVG a partir dos vetores do GameModeOn, do mesmo autor.
// Feitos à mão, sem logotipos nem imagens de terceiros. As medidas são as do original.
type Stop = [color: string, at: number];
const defs = new Map<string, string>();
let used = new Set<string>();

/** #AARRGGBB do WPF para o SVG. */
const css = (h: string) => h.length === 9 ? `rgba(${[3, 5, 7].map(i => parseInt(h.slice(i, i + 2), 16)).join()},${(parseInt(h.slice(1, 3), 16) / 255).toFixed(3)})` : h;
export function paint(key: string, body: string) {
  let hash = 7;
  for (const c of key) hash = hash * 31 + c.charCodeAt(0) >>> 0;
  const id = 'ca' + hash.toString(36);
  defs.set(id, body.replace('@', id));
  used.add(id);
  return `url(#${id})`;
}
const stops = (list: Stop[]) => list.map(([c, at]) => `<stop offset="${at}" stop-color="${css(c)}"/>`).join('');
/** Degradê de cima para baixo. */
export const V = (...list: (string | Stop)[]) => {
  const s = list.map((x, i): Stop => typeof x === 'string' ? [x, i / (list.length - 1)] : x);
  return paint('v' + s.join(), `<linearGradient id="@" x1="0" y1="0" x2="0" y2="1">${stops(s)}</linearGradient>`);
};
export const R = (center: string, edge: string, y = .35) =>
  paint('r' + center + edge + y, `<radialGradient id="@" cx=".5" cy=".5" r=".62" fx=".5" fy="${y}">${stops([[center, 0], [edge, 1]])}</radialGradient>`);
const look = (fill: string | null, pen?: [string, number] | null, more = '') =>
  `fill="${fill ? css(fill) : 'none'}"${pen ? ` stroke="${css(pen[0])}" stroke-width="${pen[1]}" stroke-linejoin="round" stroke-linecap="round"` : ''} ${more}`;
export const oval = (x: number, y: number, rx: number, ry: number, ...s: Parameters<typeof look>) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" ${look(...s)}/>`;
export const dot = (x: number, y: number, r: number, ...s: Parameters<typeof look>) => oval(x, y, r, r, ...s);
export const box = (x: number, y: number, w: number, h: number, r: number, ...s: Parameters<typeof look>) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" ${look(...s)}/>`;
export const path = (d: string, ...s: Parameters<typeof look>) => `<path d="${d}" ${look(...s)}/>`;
export const line = (x: number, y: number, x2: number, y2: number, pen: [string, number]) => path(`M${x} ${y}L${x2} ${y2}`, null, pen);
const text = (t: string, x: number, y: number, size: number, weight: number) =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" font-family="'Segoe UI',sans-serif" fill="#D9DBDE" text-anchor="middle" dominant-baseline="central">${t}</text>`;
export const clip = (shape: string, inside: string) => {
  const id = paint('c' + shape, `<clipPath id="@">${shape}</clipPath>`);
  return `<g clip-path="${id}">${inside}</g>`;
};
export const move = (x: number, y: number, inside: string) => `<g transform="translate(${x} ${y})">${inside}</g>`;

export function picture(w: number, h: number, draw: () => string) {
  used = new Set();
  const inside = draw();
  return `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><defs>${[...used].map(id => defs.get(id)).join('')}</defs>${inside}</svg>`;
}

// ---------- peças dos controles ----------
const stick = (x: number, y: number, r: number) => dot(x, y, r * 1.42, V('#050506', '#3A3C40')) + dot(x, y, r * 1.3, '#0B0B0C') +
  dot(x, y, r, V('#4A4C51', '#1B1C1E'), ['#0A0A0B', 1.5]) + dot(x, y, r * .74, V('#1E1F21', '#37393D')) + dot(x, y, r * .95, null, ['#1FFFFFFF', 1.5]);
function dpad(x: number, y: number, arm: number, half: number) {
  const cross = (dy: number) => `M${x - half} ${y - arm + dy}h${half * 2}v${arm - half}h${arm - half}v${half * 2}h${half - arm}v${arm - half}h${-half * 2}v${half - arm}h${half - arm}v${-half * 2}h${arm - half}Z`;
  const t = half * .34, d = arm * .74;
  const arrow = (ax: number, ay: number, turn: number) => `<path transform="translate(${ax} ${ay}) rotate(${turn})" d="M0 ${-t}L${t} ${t * .6}L${-t} ${t * .6}Z" fill="#17181A"/>`;
  return dot(x, y, arm * 1.25, R('#17181A', '#242628')) + path(cross(2.5), '#000000', ['#000000', 3]) + path(cross(0), V('#4B4D52', '#26282A'), ['#101011', 1.2]) +
    dot(x, y, half * .55, V('#2A2C2E', '#404246')) + arrow(x, y - d, 0) + arrow(x + d, y, 90) + arrow(x, y + d, 180) + arrow(x - d, y, 270);
}
const button = (x: number, y: number, r: number, letter: string) => dot(x, y + 2, r * 1.12, '#08080A') +
  dot(x, y, r, V(['#5A5D62', 0], ['#34363A', .45], ['#1E2022', 1]), ['#0C0C0D', 1.2]) + oval(x, y - r * .42, r * .66, r * .36, '#1CFFFFFF') + text(letter, x, y, r * 1.12, 600);
const small = (x: number, y: number, r: number, plus: boolean) => dot(x, y + 1.2, r * 1.12, '#08080A') + dot(x, y, r, V('#55585D', '#222426'), ['#0C0C0D', 1]) +
  line(x - r * .46, y, x + r * .46, y, ['#D9DBDE', r * .19]) + (plus ? line(x, y - r * .46, x, y + r * .46, ['#D9DBDE', r * .19]) : '');
function house(x: number, y: number, size: number) {
  const r = size * .5;
  return dot(x, y, size * 1.2, '#009AC7') + dot(x, y, size * 1.08, '#0A0A0B') + dot(x, y, size, V('#55585D', '#222426')) +
    path(`M${x} ${y - r}L${x + r * 1.15} ${y}L${x + r * .72} ${y}L${x + r * .72} ${y + r * .88}L${x - r * .72} ${y + r * .88}L${x - r * .72} ${y}L${x - r * 1.15} ${y}Z`, null, ['#D9DBDE', size * .15]);
}
const power = (x: number, y: number, r: number, arc: string) => dot(x, y, r, V('#55585D', '#222426'), ['#0C0C0D', 1]) + path(arc, null, ['#E2574C', 2.5]) + line(x, y - 9, x, y - 1, ['#E2574C', 2.5]);
const shine = (body: string, d: string, opacity: number) => clip(`<path d="${body}"/>`, `<g opacity="${opacity}">${path(d, V('#FFFFFFFF', '#00FFFFFF'))}</g>`);
const metal = () => V(['#45474C', 0], ['#232427', .16], ['#151618', .6], ['#0A0B0C', 1]);

const gamepad = () => picture(1060, 580, () => {
  const body = 'M150,0L870,0C960,0 1006,42 1014,120C1020,190 1022,300 1016,380C1010,470 966,530 880,534C830,536 800,528 750,528L270,528C220,528 190,536 140,534C54,530 10,470 4,380C-2,300 0,190 6,120C14,42 60,0 150,0Z';
  const L = V('#3A3C40', '#141516');
  let icons = '';
  for (let l = 0; l < 2; l++) for (let k = 0; k < 5; k++) {
    const x = 294 + k * 90, y = 124 + l * 90;
    icons += box(x, y + 3, 72, 72, 12, '#33006C8C') + box(x, y, 72, 72, 12, V('#FFFFFF', '#EAF6FA')) +
      ((k + l * 2) % 3 === 0 ? box(x + 16, y + 16, 40, 40, 8, V('#4FCDEB', '#009AC7')) : dot(x + 36, y + 36, 14, '#C9E9F2'));
  }
  let speakers = '';
  for (let i = 0; i < 5; i++) for (const x of [150, 884]) speakers += box(x + i * 15, 452, 6, 46, 3, '#020202', ['#26282B', 1]);
  return move(20, 22, path('M60,66C84,12 130,-10 200,-10L300,-8L300,30L60,90Z', L, ['#060607', 2]) + path('M960,66C936,12 890,-10 820,-10L720,-8L720,30L960,90Z', L, ['#060607', 2]) +
    path(body, V(['#3B3D41', 0], ['#1D1E20', .12], ['#141517', .75], ['#0B0C0D', 1]), ['#050506', 3]) +
    path('M150,5L870,5C956,5 1000,44 1009,120', null, ['#2EFFFFFF', 2]) + path('M150,5C64,5 20,44 11,120', null, ['#22FFFFFF', 2]) +
    shine(body, 'M0,0L1020,0L1020,70C700,130 320,130 0,70Z', .07) +
    dot(510, 30, 11, '#050506', ['#2C2E31', 2]) + dot(510, 30, 6, R('#31506B', '#0A1016')) + dot(560, 30, 3.5, '#0A0A0B', ['#26282B', 1]) +
    box(208, 56, 604, 356, 16, V('#0A0A0B', '#020202'), ['#2A2C2F', 2]) + box(234, 78, 552, 311, 0, V(['#E9F8FD', 0], ['#BDEAF6', .45], ['#57C7E3', 1])) +
    clip('<rect x="234" y="78" width="552" height="311"/>', path('M234,300C340,250 430,340 560,290C660,252 720,270 786,240L786,389L234,389Z', '#55FFFFFF') +
      path('M234,346C350,300 450,380 580,336C680,304 730,320 786,300L786,389L234,389Z', '#66009AC7') + icons + path('M234,78L560,78L380,389L234,389Z', V('#38FFFFFF', '#08FFFFFF'))) +
    stick(112, 142, 37) + dpad(112, 278, 46, 16) + box(99, 374, 26, 26, 5, null, ['#4A4D52', 2.5]) + box(106, 381, 12, 12, 2, null, ['#4A4D52', 2]) +
    stick(908, 142, 37) + button(908, 240, 21, 'X') + button(948, 279, 21, 'A') + button(908, 318, 21, 'B') + button(868, 279, 21, 'Y') + small(862, 382, 13, true) + small(862, 424, 13, false) +
    house(510, 468, 21) + dot(744, 472, 14, V('#55585D', '#222426'), ['#0C0C0D', 1]) + text('TV', 744, 472, 12.5, 700) + power(806, 472, 14, 'M802,467A6.5,6.5 0 1 0 810,467') +
    dot(806, 502, 3.5, '#39B4E6') + dot(590, 470, 3, '#020202') + speakers);
});

const grip = 'M300,40C360,32 430,46 500,46C570,46 640,32 700,40C800,46 872,78 906,150C952,250 992,420 996,530C998,610 966,664 914,664C862,664 828,620 792,560C762,510 728,470 660,462C610,456 560,456 500,456C440,456 390,456 340,462C272,470 238,510 208,560C172,620 138,664 86,664C34,664 2,610 4,530C8,420 48,250 94,150C128,78 200,46 300,40Z';
const triggers = () => path('M168,44C190,4 250,-8 330,0L350,60L150,90Z', V('#2B2D30', '#0B0C0D'), ['#050506', 2]) + path('M832,44C810,4 750,-8 670,0L650,60L850,90Z', V('#2B2D30', '#0B0C0D'), ['#050506', 2]);
const shoulders = (l: string, r: string) => path(l, V('#4A4C51', '#1B1C1E'), ['#050506', 2]) + path(r, V('#4A4C51', '#1B1C1E'), ['#050506', 2]);
const hull = () => path(grip, metal(), ['#050506', 3]) + shine(grip, 'M0,0L1000,0L1000,150C760,230 240,230 0,150Z', .08) +
  path('M100,160C134,86 206,52 300,46C360,38 430,52 500,52C570,52 640,38 700,46C794,52 866,86 900,160', null, ['#33FFFFFF', 2.5]);

const procontroller = () => picture(1060, 720, () => move(30, 20, triggers() +
  shoulders('M140,92C160,44 220,22 300,22L392,26L400,64L140,130Z', 'M860,92C840,44 780,22 700,22L608,26L600,64L860,130Z') + hull() +
  stick(236, 190, 52) + stick(764, 190, 52) + dpad(318, 344, 56, 19) + button(682, 292, 27, 'X') + button(734, 343, 27, 'A') + button(682, 394, 27, 'B') + button(630, 343, 27, 'Y') +
  small(436, 236, 15, false) + house(500, 236, 23) + small(564, 236, 15, true) + power(500, 130, 15, 'M495.5,125A7,7 0 1 0 504.5,125') +
  box(443, 364, 29, 20, 6, '#334FD3F2') + [0, 1, 2, 3].map(i => box(449 + i * 28, 370, 17, 8, 2, i ? '#2E3134' : '#4FD3F2')).join('') + dot(500, 168, 3, '#39B4E6')));

export interface Tone { strong: string; light: string }
export const tones: Record<'wiiu' | '3ds', Tone> = { wiiu: { strong: '#009AC7', light: '#4FD3F2' }, '3ds': { strong: '#D3141B', light: '#FF7F7A' } };

/** Centro de cada botão extra no desenho: em cima (esquerda, direita) e atrás (esquerda, direita). */
export const extraSpots = [[467, 42], [593, 42], [196, 452], [864, 452]] as const;
/** Controle com os quatro extras coloridos; os de trás aparecem através do corpo. -1 = todos iguais. */
export const extrasPad = (focus: number, tone: Tone) => picture(1060, 720, () => {
  const extra = (i: number, d: string, back: boolean) => {
    const on = focus < 0 || i === focus;
    return (on ? path(d, null, [tone.light, 18], 'stroke-opacity=".35"') : '') +
      path(d, on ? tone.strong : tone.light, [on ? '#FFFFFF' : tone.light, back ? 4 : 3], on ? '' : `fill-opacity="${back ? .27 : .78}"${back ? ' stroke-dasharray="8 6.4"' : ''}`);
  };
  return move(30, 20, triggers() + shoulders('M140,92C160,44 220,22 300,22L384,25L390,64L140,130Z', 'M860,92C840,44 780,22 700,22L616,25L610,64L860,130Z') +
    extra(0, 'M400,-2L458,0C468,0 474,7 474,16L474,62L400,60Z', false) + extra(1, 'M600,-2L542,0C532,0 526,7 526,16L526,62L600,60Z', false) + hull() +
    stick(236, 190, 52) + stick(654, 344, 52) + dpad(346, 344, 56, 19) + button(764, 139, 27, 'Y') + button(816, 190, 27, 'B') + button(764, 241, 27, 'A') + button(712, 190, 27, 'X') +
    small(440, 190, 15, false) + small(560, 190, 15, true) + dot(500, 130, 24, V('#55585D', '#222426'), ['#0C0C0D', 1]) + dot(500, 130, 11, null, ['#D9DBDE', 3]) +
    extra(2, 'M150,372C168,360 192,366 198,386L210,470C212,492 196,506 176,504C150,502 132,486 134,462Z', true) +
    extra(3, 'M850,372C832,360 808,366 802,386L790,470C788,492 804,506 824,504C850,502 868,486 866,462Z', true));
});

// ---------- portátil de duas telas e TV ----------
/** Paisagem simples, só para as telas não ficarem vazias. */
const scene = (x: number, y: number, w: number, h: number, r: number) => clip(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`,
  box(x, y, w, h, 0, V('#5EC9F5', '#D8F3FD')) + dot(x + w * .8, y + h * .24, h * .11, '#FFF3B0') + oval(x + w * .24, y + h * 1.18, w * .42, h * .62, '#8FD3A0') +
  oval(x + w * .74, y + h * 1.3, w * .5, h * .66, '#4FB477') + oval(x + w * .3, y + h * .26, w * .09, h * .07, '#CCFFFFFF') + oval(x + w * .37, y + h * .22, w * .07, h * .08, '#CCFFFFFF'));
/** Tela de toque: um mapa quadriculado com um ponto. */
const map = (x: number, y: number, w: number, h: number, r: number) => clip(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`,
  box(x, y, w, h, 0, V('#F4E9C8', '#E6D6A4')) + [1, 2, 3, 4, 5].map(i => line(x + w * i / 6, y, x + w * i / 6, y + h, ['#40927B45', 2])).join('') +
  [1, 2, 3].map(i => line(x, y + h * i / 4, x + w, y + h * i / 4, ['#40927B45', 2])).join('') +
  path(`M${x + w * .12} ${y + h * .8}C${x + w * .34} ${y + h * .2} ${x + w * .46} ${y + h * .95} ${x + w * .7} ${y + h * .4}`, null, ['#C9803A', 6]) +
  dot(x + w * .7, y + h * .4, h * .075, '#E5484D', ['#FFFFFF', 3]));

const handheld = () => picture(1000, 1000, () => {
  const shell = (y: number, mid: number) => box(90, y, 820, 440, 46, V(['#EE4A4C', 0], ['#CF1A21', mid], ['#9C1017', 1]), ['#780A10', 3]) + box(97, y + 7, 806, 426, 40, null, ['#55FFFFFF', 3]);
  return oval(500, 962, 430, 34, R('#38000000', '#00000000', .5)) + shell(40, .5) + box(120, 70, 760, 384, 26, V('#101214', '#22262A')) + scene(200, 94, 600, 336, 6) +
    [160, 840].flatMap(x => [0, 1, 2, 3].map(i => dot(x, 230 + i * 22, 6, '#3A4047'))).join('') +
    box(150, 474, 700, 46, 14, V('#A8131A', '#6B080D')) + box(290, 470, 420, 54, 14, V('#D32A30', '#8C0D13')) +
    shell(512, .45) + box(276, 544, 448, 338, 20, V('#101214', '#22262A')) + map(296, 562, 408, 302, 4) + stick(184, 628, 40) + dpad(184, 792, 56, 20) +
    button(816, 602, 27, 'X') + button(762, 656, 27, 'Y') + button(870, 656, 27, 'A') + button(816, 710, 27, 'B') +
    [778, 816].map(y => box(786, y, 60, 20, 10, V('#4B4D52', '#26282A'), ['#101011', 1.2])).join('') + box(452, 900, 96, 20, 10, V('#A8131A', '#860C12'));
});
const tv = () => picture(1200, 860, () => oval(600, 826, 420, 28, R('#38000000', '#00000000', .5)) + box(330, 776, 540, 34, 14, V('#3B4046', '#1B1E21')) + box(540, 700, 120, 84, 0, V('#1B1E21', '#33383D')) +
  box(30, 40, 1140, 674, 30, V('#34393E', '#131517'), ['#0A0B0C', 2]) + box(37, 47, 1126, 660, 25, null, ['#33FFFFFF', 3]) + box(58, 68, 1084, 610, 0, '#07090A') +
  scene(78, 178, 690, 390, 4) + map(788, 310, 334, 258, 4) + dot(600, 696, 5, '#FF5A55'));

// ---------- menu HOME ----------
const symbol = (fill: () => string, edge: string, inside: string) => picture(600, 600, () =>
  oval(300, 566, 190, 20, R('#38000000', '#00000000', .5)) + dot(300, 300, 232, fill(), [edge, 4]) + dot(300, 300, 222, null, ['#55FFFFFF', 4]) + inside);
const resume = (red: boolean) => symbol(() => red ? V('#EE4A4C', '#B4141B') : V('#35C3E8', '#0089B3'), red ? '#8C0D13' : '#00708F', path('M256,210L256,390L404,300Z', '#FFFFFF', ['#FFFFFF', 26]));
const quit = () => symbol(() => V('#6B7A84', '#38444C'), '#2A343B', path('M222,222A110,110 0 1 0 378,222', null, ['#FFFFFF', 34]) + line(300, 176, 300, 290, ['#FFFFFF', 34]));

/** Fundo claro com ondas e bolhas, quando a pessoa não escolheu uma imagem. */
const wall = (red: boolean) => picture(1920, 1080, () => {
  let seed = 7;
  const next = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  const bubbles = Array.from({ length: 34 }, () => { const r = 14 + next() * 74, x = next() * 1920, y = 120 + next() * 960; return `<g opacity="${(.12 + next() * .22).toFixed(2)}">${dot(x, y, r, R('#FFFFFF', red ? '#F3A5A3' : '#B5E6F3', .2))}</g>`; }).join('');
  return box(0, 0, 1920, 1080, 0, red ? V(['#FFFFFF', 0], ['#FEF3F2', .4], ['#F7BDBB', .78], ['#E8706F', 1]) : V(['#FFFFFF', 0], ['#F1FAFD', .45], ['#CFEFF8', .8], ['#9FDFF0', 1])) +
    path('M0,900C400,780 760,1000 1180,880C1480,794 1700,830 1920,770L1920,1080L0,1080Z', red ? '#66D3141B' : '#3000A8D0') +
    path('M0,830C380,930 780,760 1200,850C1500,914 1720,860 1920,900L1920,1080L0,1080Z', '#2AFFFFFF') + bubbles;
}).replace('<svg ', '<svg preserveAspectRatio="xMidYMid slice" ');

const made = new Map<string, string>();
const once = (key: string, make: () => string) => made.get(key) ?? (made.set(key, make()), made.get(key)!);
export const consoleArt = {
  gamepad: () => once('gamepad', gamepad), procontroller: () => once('pro', procontroller), handheld: () => once('3ds', handheld), tv: () => once('tv', tv),
  resume: (red: boolean) => once('resume' + red, () => resume(red)), quit: () => once('quit', quit), wall: (red: boolean) => once('wall' + red, () => wall(red)),
  extras: (focus: number, kind: string, tone: Tone = tones[kind as 'wiiu' | '3ds']) => once('extras' + focus + kind, () => extrasPad(focus, tone)),
};
