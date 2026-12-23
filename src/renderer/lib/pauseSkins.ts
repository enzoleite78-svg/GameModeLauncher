// Visual do Menu HOME de cada console do Retrô (v1.8), a partir do desenho que o dono do projeto mandou.
// Tudo é vetor feito à mão: cores, fundos, botões e controles. Os nomes dos consoles são só texto, sem logotipos.
// Fundos e faixas usam as medidas do desenho dele (1340 × 736), esticadas para o palco.
import type { PauseSkin } from '../../shared/pause';
import { R, V, paint, box, clip, consoleArt, dot, line, move, oval, path, picture, tones, type Tone } from './consoleArt';

export interface Skin extends Tone {
  dark: boolean;
  /** Cores da tela, em variáveis do CSS (`--ink`, `--card`…). */
  vars: Record<string, string>;
  /** Onde o nome do console aparece; os do Wii U, 3DS e universal não têm. */
  place: 'none' | 'left' | 'above' | 'beside';
  wall: () => string;
  /** Faixas de cima e de baixo, presas às bordas da tela em qualquer formato. */
  top?: () => string;
  bottom?: () => string;
  logo?: () => string;
  resume: () => string; quit: () => string; pad: () => string;
}

const W = 1340, H = 736;
const full = (draw: () => string) => () => picture(W, H, draw).replace('<svg ', '<svg preserveAspectRatio="xMidYMid slice" ');
const frame = (draw: () => string) => () => picture(W, H, draw).replace('<svg ', '<svg preserveAspectRatio="none" overflow="visible" ');
const many = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join('');
const group = (opacity: number, inside: string) => `<g opacity="${opacity}">${inside}</g>`;
/** As faixas passam das bordas para cobrir telas mais largas que 16:9. */
const L = -900, E = W + 900;
const mirror = (inside: string) => inside + `<g transform="translate(${W} 0) scale(-1 1)">${inside}</g>`;
const glow = (x: number, y: number, rx: number, ry: number, color: string, opacity = 1) => group(opacity, oval(x, y, rx, ry, paint('g' + color, `<radialGradient id="@"><stop offset="0" stop-color="${color}"/><stop offset=".45" stop-color="${color}" stop-opacity=".5"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`)));
const say = (t: string, x: number, y: number, size: number, fill: string, more = '') =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-family="Bahnschrift,'Segoe UI',sans-serif" font-weight="700" text-anchor="middle" dominant-baseline="central" lengthAdjust="spacingAndGlyphs" ${more}>${t}</text>`;

const bubbleSpots = [[44, 140, 33], [35, 207, 23], [347, 108, 29], [894, 171, 13], [979, 177, 26], [1085, 173, 52], [1294, 131, 17], [1316, 273, 13], [72, 446, 24], [70, 492, 46], [312, 612, 52], [900, 434, 49], [1253, 608, 46], [412, 640, 38], [808, 586, 19], [198, 673, 14], [1035, 706, 50]];
const bubbles = (center: string, edge: string, opacity: number) => group(opacity, bubbleSpots.map(([x, y, r]) => dot(x, y, r, R(center, edge, .2), [center, 1])).join(''));
const sparks = (color: string, n = 46) => many(n, i => { const x = (i * 389 + 61) % W, y = 150 + (i * 211 + 40) % 460; return group(.25 + i % 5 * .14, dot(x, y, .9 + i % 4 * .6, color)); });
/** Fitas de luz cruzando a tela. */
const ribbon = (d: string, back: string, color: string, opacity: number, edge = 1.5) => group(opacity, path(`${d}${back}Z`, V('#CC' + color.slice(1), '#11' + color.slice(1)))) + group(Math.min(1, opacity * 1.8), path(d, null, [color, edge]));
const waves = (color: string, light: string) => ribbon('M-20,372C180,440 330,520 520,470S820,250 1060,266S1260,320 1360,316', 'L1360,390C1200,360 1060,320 900,360S600,560 420,540S140,470 -20,440', color, .34) +
  ribbon('M-20,430C200,500 360,560 560,478S900,300 1080,300S1280,350 1360,350', 'L1360,400C1220,400 1120,350 960,380S640,560 460,560S120,530 -20,480', light, .2, 1);

// ---------- botões redondos ----------
interface Disc { top: string; low: string; edge: string; halo?: string; ring?: string; gloss?: boolean; shine?: string }
const disc = (d: Disc, inside: () => string) => picture(600, 600, () => (d.shine ? glow(300, 300, 298, 298, d.shine) : '') + (d.halo ? dot(300, 300, 264, d.halo) : '') + (d.ring ? dot(300, 300, 262, null, [d.ring, 7]) : '') +
  oval(300, 318, 232, 230, '#26000000') + dot(300, 300, 232, V(d.top, d.low), [d.edge, 6]) + dot(300, 300, 214, null, ['#40FFFFFF', 4]) +
  (d.gloss ? group(.55, path('M130,262C130,60 470,60 470,262C420,330 180,330 130,262Z', V('#CCFFFFFF', '#0AFFFFFF'))) : '') + inside());
const play = (d: Disc) => disc(d, () => path('M250,208L250,400L408,304Z', '#40000000', ['#40000000', 26]) + path('M250,204L250,396L408,300Z', V('#FFFFFF', '#E3E6EE'), ['#F4F6FA', 26]));
/** `left`/`right`: as duas metades do arco; `stem`: o traço de cima. */
const off = (d: Disc, left: string, right = left, stem = left, light?: string) => {
  const arc = (c: string, w: number) => path('M220,220A113,113 0 0 0 300,413', null, [c, w]), arc2 = (c: string, w: number) => path('M380,220A113,113 0 0 1 300,413', null, [c, w]), up = (c: string, w: number) => line(300, 170, 300, 292, [c, w]);
  return disc(d, () => (light ? [64, 50].map(w => group(.22, arc(light, w) + arc2(light, w) + up(light, w))).join('') : '') + arc(left, 34) + arc2(right, 34) + up(stem, 36));
};

// ---------- peças dos controles (300 × 220) ----------
const pad = (draw: () => string) => () => picture(284, 212, () => oval(142, 200, 104, 7, R('#30000000', '#00000000', .5)) + move(-8, -4, draw()));
const cross = (x: number, y: number, arm: number, half: number, top = '#4B4D52', low = '#26282A', edge = '#101011') =>
  path(`M${x - half} ${y - arm}h${half * 2}v${arm - half}h${arm - half}v${half * 2}h${half - arm}v${arm - half}h${-half * 2}v${half - arm}h${half - arm}v${-half * 2}h${arm - half}Z`, V(top, low), [edge, 1.2]) + dot(x, y, half * .6, '#22000000');
const key = (x: number, y: number, r: number, color: string, letter = '', ink = '#FFFFFF') => dot(x, y + 1, r + 1, '#55000000') + dot(x, y, r, color, ['#44000000', .8]) + oval(x, y - r * .4, r * .6, r * .34, '#44FFFFFF') + (letter ? say(letter, x, y + .4, r * 1.15, ink) : '');
const stick = (x: number, y: number, r: number, top = '#54575D', low = '#1D1F22', well = '#0E0F11') => dot(x, y, r * 1.28, well) + dot(x, y, r, V(top, low), ['#0A0A0B', .8]) + dot(x, y, r * .7, V(low, top));
const pill = (x: number, y: number, w: number, h: number, color: string, turn = 0) => `<g transform="rotate(${turn} ${x} ${y})">${box(x - w / 2, y - h / 2, w, h, h / 2, color, ['#44000000', .8])}</g>`;
const shapes = (x: number, y: number, d: number, r: number, face: string) => [[0, -d], [d, 0], [0, d], [-d, 0]].map(([a, b]) => dot(x + a, y + b + .8, r + .8, '#55000000') + dot(x + a, y + b, r, face, ['#55000000', .7])).join('') +
  path(`M${x} ${y - d - r * .55}l${r * .55} ${r * .95}h${-r * 1.1}Z`, null, ['#3FB8A0', 1.3]) + dot(x + d, y, r * .5, null, ['#DE6470', 1.3]) + box(x - d - r * .45, y - r * .45, r * .9, r * .9, .5, null, ['#C27FC0', 1.3]) +
  path(`M${x - r * .45} ${y + d - r * .45}l${r * .9} ${r * .9}M${x + r * .45} ${y + d - r * .45}l${-r * .9} ${r * .9}`, null, ['#6E9BE0', 1.3]);
/** Direcional de quatro peças separadas. */
const four = (x: number, y: number, top: string, low: string) => [0, 90, 180, 270].map(a => `<g transform="rotate(${a} ${x} ${y})">${path(`M${x - 6} ${y - 20}h12v10l-6 6l-6 -6Z`, V(top, low), ['#66000000', 1])}</g>`).join('');

const dual = (body: string[], face: string, dark: boolean, light: string) => pad(() => {
  const edge = dark ? '#050506' : '#6E6F75';
  return mirror2(path('M44,40C44,22 52,18 68,18C84,18 90,24 90,40Z', V(body[0], body[2]), [edge, 1.2]) + box(50, 12, 34, 12, 5, V(body[1], body[2]), [edge, 1])) +
    path('M40,52C60,30 92,40 104,46L196,46C208,40 240,30 260,52C276,76 292,150 290,178C288,204 262,208 250,188L224,138C214,152 186,152 180,132L120,132C114,152 86,152 76,138L50,188C38,208 12,204 10,178C8,150 24,76 40,52Z', V(body[0], body[1], body[2]), [edge, 1.6]) +
    group(dark ? .5 : .8, mirror2(dot(68, 80, 36, body[1], [dark ? '#33FFFFFF' : '#55FFFFFF', 1]))) + four(68, 80, dark ? '#6E727B' : '#6A6D74', dark ? '#3A3D44' : '#3C3F46') + shapes(232, 80, 20, 10, face) +
    pill(126, 78, 14, 8, '#33363B') + path('M168,74l12,4l-12,4Z', '#33363B') + pill(150, 104, 14, 6, '#33363B') + box(144, 114, 12, 4, 2, light) +
    mirror2(dot(107, 122, 23, body[1], [edge, 1]) + stick(107, 122, 16));
});
const mirror2 = (inside: string) => inside + `<g transform="translate(300 0) scale(-1 1)">${inside}</g>`;

const nesPad = pad(() => box(12, 46, 276, 122, 7, V('#F0F0F3', '#C9C9D0'), ['#85858E', 1.6]) + box(22, 66, 256, 94, 3, V('#2C2D31', '#1C1D20')) + many(4, i => box(104, [66, 84, 102, 148][i], 74, 12, 3, '#8E9089')) + box(104, 118, 74, 27, 4, '#D9D9DE') +
  pill(124, 132, 20, 8, '#26272B') + pill(158, 132, 20, 8, '#26272B') + say('SELECT', 124, 108.5, 7, '#C8202F') + say('START', 158, 108.5, 7, '#C8202F') + path('M46,90h22v18h18v22h-18v18h-22v-18h-18v-22h18Z', null, ['#C9C9D0', 2.5]) + cross(57, 119, 24, 8.5) +
  [207, 243].map((x, i) => box(x - 15, 116, 31, 31, 4, '#DADADF') + key(x, 131, 12, '#E0333F') + say(i ? 'A' : 'B', x + 8, 153.5, 8, '#E0333F')).join(''));
const snesPad = pad(() => mirror2(path('M34,52C50,40 80,38 104,42L104,56L34,64Z', V('#C9CAD2', '#9FA0AA'), ['#83848E', 1.2])) +
  path('M72,46L228,46C268,46 292,76 292,110C292,146 264,172 230,172C208,172 196,160 184,158L116,158C104,160 92,172 70,172C36,172 8,146 8,110C8,76 32,46 72,46Z', V('#E9E9EF', '#BDBEC8'), ['#8B8C97', 1.6]) +
  dot(70, 109, 36, '#CFD0D8', ['#A9AAB5', 1]) + cross(70, 109, 26, 8.5) + dot(230, 109, 54, V('#A3A4B0', '#8A8B98')) + `<g transform="rotate(-42 230 109)">${box(192, 92, 76, 2, 1, '#00000000') + box(196, 82, 68, 24, 12, '#D9DAE1') + box(196, 114, 68, 24, 12, '#D9DAE1')}</g>` +
  key(230, 86, 11.5, '#2F55B8') + key(257, 109, 11.5, '#D8323A') + key(230, 132, 11.5, '#E9B22A') + key(203, 109, 11.5, '#22925A') + pill(127, 120, 25, 9, '#54565E', -45) + pill(158, 120, 25, 9, '#54565E', -45) + say('SELECT', 127, 142, 7, '#5A5C66') + say('START', 158, 142, 7, '#5A5C66'));
const n64Pad = pad(() => path('M40,38C80,22 96,28 110,18L190,18C204,28 220,22 260,38Z', V('#50535A', '#2C2E33'), ['#15161A', 1.4]) +
  path('M34,44C56,28 92,34 112,22C134,10 166,10 188,22C208,34 244,28 266,44C284,60 286,90 286,120C286,164 278,196 262,196C246,196 240,164 232,140C222,128 204,128 192,136L178,196C172,214 128,214 122,196L108,136C96,128 78,128 68,140C60,164 54,196 38,196C22,196 14,164 14,120C14,90 16,60 34,44Z', V(['#7A7D84', 0], ['#54575E', .5], ['#36383D', 1]), ['#1A1B1F', 1.8]) +
  dot(62, 82, 27, '#494C52', ['#33363B', 1]) + cross(62, 82, 20, 7, '#8B8E95', '#5E6168', '#33363B') + key(150, 90, 10, '#D9262E') + dot(150, 142, 26, '#2B2D31', ['#1A1B1F', 1]) + path('M150,120L166,126L172,142L166,158L150,164L134,158L128,142L134,126Z', '#404349') + dot(150, 142, 14, V('#F1F2F4', '#A6A9AF'), ['#73767C', 1]) + dot(150, 142, 7, '#C4C6CB') +
  key(196, 90, 9.5, '#1E9A50') + key(213, 108, 9.5, '#2457B4') + [[234, 60], [250, 76], [234, 92], [218, 76]].map(([x, y]) => key(x, y, 7.6, '#EDB821')).join(''));
const gcPad = pad(() => mirror2(path('M38,46C40,20 78,16 92,34L70,58Z', V('#D5D6DE', '#9A9BA8'), ['#6D6E7C', 1.2])) +
  path('M44,48C72,26 92,30 112,24C136,18 164,18 188,24C208,30 228,26 256,48C278,68 290,104 290,148C290,180 284,202 266,202C246,202 242,176 236,150C226,176 184,176 178,146C176,124 168,110 150,110C132,110 124,124 122,146C116,176 74,176 64,150C58,176 54,202 34,202C16,202 10,180 10,148C10,104 22,68 44,48Z', V(['#7D78C6', 0], ['#5750A6', .5], ['#3D3685', 1]), ['#2A2464', 1.8]) +
  dot(65, 78, 32, '#4A4397') + path('M65,55L81,62L88,78L81,94L65,101L49,94L42,78L49,62Z', '#322C70') + dot(65, 78, 17, V('#E4E5EB', '#9FA1AE'), ['#74768A', 1]) + dot(65, 78, 10, '#C4C6D0') + cross(102, 140, 20, 6.8, '#D0D2DA', '#9A9CAA', '#5B5D72') + dot(150, 80, 6, '#D9DAE2', ['#6D6E7C', 1]) +
  dot(195, 140, 26, '#4A4397') + path('M195,119L210,125L216,140L210,155L195,161L180,155L174,140L180,125Z', '#322C70') + dot(195, 140, 14, V('#FFD24A', '#E39A0C'), ['#9C6A05', 1]) + say('C', 195, 140.5, 13, '#9C6A05') + key(233, 80, 17, '#1BA47A', 'A', '#0E6B4F') + key(202, 96, 9.5, '#D93848', 'B') + pill(226, 50, 30, 14, '#C9CBD4', -18) + pill(264, 74, 30, 14, '#C9CBD4', 76));
const gbaPad = pad(() => mirror2(path('M12,74C14,50 34,42 70,38L70,60L12,100Z', V('#E6E7EC', '#A7A8B4'), ['#7A7B88', 1.2])) +
  path('M66,40C110,28 190,28 234,40C262,46 286,54 288,84C292,116 288,146 282,162C274,178 246,176 226,182C180,194 120,194 74,182C54,176 26,178 18,162C12,146 8,116 12,84C14,54 38,46 66,40Z', V(['#8781CC', 0], ['#5D56AC', .4], ['#463E93', 1]), ['#2D2670', 1.8]) +
  path('M80,54C124,46 176,46 220,54L224,160C180,180 120,180 76,160Z', V('#26272D', '#15161A'), ['#0B0B0E', 1.4]) + box(90, 64, 120, 84, 3, V('#59605F', '#3B4140')) + path('M150,64L184,64L140,148L106,148Z', '#14FFFFFF') + say('GAME BOY ADVANCE', 150, 160, 9, '#D8D9E0') +
  cross(46, 96, 19, 6.6, '#ECEDF2', '#B4B6C2', '#6E7082') + key(240, 101, 10, '#D5D7E0', 'B', '#777A8E') + key(266, 92, 10, '#D5D7E0', 'A', '#777A8E') + [134, 152].map(y => dot(64, y, 5, '#D5D7E0', ['#55000000', .8])).join('') + many(5, i => `<g transform="rotate(-14 248 142)">${box(232, 128 + i * 7, 32, 3, 1.5, '#2D2670')}</g>`) + dot(240, 58, 3.4, '#5BE05B'));
const ps1Pad = dual(['#D9D9DD', '#C2C2C8', '#96969E'], '#54565D', false, '#E2453C');
const ps2Pad = dual(['#4A4C52', '#2A2C30', '#121316'], '#1B1C20', true, '#FF3B30');
const ps3Pad = dual(['#43454A', '#232529', '#0C0D0F'], '#17181B', true, '#4AA8FF');
const ps4Pad = pad(() => mirror2(path('M40,34C42,18 82,16 88,30L86,46L40,50Z', V('#3A3C41', '#17181B'), ['#050506', 1.2])) +
  path('M42,36C62,28 90,32 104,36L196,36C210,32 238,28 258,36C276,50 294,140 292,172C290,204 262,210 250,186C240,164 232,150 222,146L78,146C68,150 60,164 50,186C38,210 10,204 8,172C6,140 24,50 42,36Z', V(['#46484E', 0], ['#26282C', .5], ['#0E0F11', 1]), ['#050506', 1.8]) +
  box(105, 30, 90, 56, 6, V('#34363B', '#1B1C20'), ['#08080A', 1.4]) + box(107, 31, 86, 4, 2, '#3F7DF0') + pill(97, 48, 6, 14, '#4C4F55') + pill(203, 48, 6, 14, '#4C4F55') + four(66, 72, '#54575E', '#1C1E22') + shapes(237, 72, 19, 9.5, '#191A1D') +
  many(3, r => many(5, i => dot(138 + i * 6, 95 + r * 6, 1.5, '#060607'))) + mirror2(stick(107, 112, 17)) + dot(150, 122, 6, '#0A0A0C', ['#4C4F55', 1]));
const handy = (screen: () => string, sticks: boolean) => pad(() => path('M56,46L244,46C276,46 294,78 294,110C294,142 276,174 244,174L56,174C24,174 6,142 6,110C6,78 24,46 56,46Z', V(['#5E626A', 0], ['#26282C', .1], ['#141518', .7], ['#0A0B0C', 1]), ['#8A8E96', 1.6]) +
  mirror2(path('M22,152C30,166 42,172 56,173L74,173L48,158Z', '#AAB0BA')) + screen() + four(sticks ? 35 : 38, sticks ? 88 : 90, '#50535A', '#1F2125') + shapes(sticks ? 265 : 262, sticks ? 88 : 90, 15, 7.5, '#1D1F23') +
  (sticks ? mirror2(stick(41, 128, 11)) : dot(38, 132, 11, V('#3A3C42', '#1C1D21'), ['#0A0A0B', 1])));
const pspPad = handy(() => box(68, 58, 164, 98, 3, V('#3A3E45', '#1C1E23'), ['#050506', 1.4]) + path('M180,58L232,58L232,60L140,156L88,156Z', '#12FFFFFF') + say('PSP', 150, 107, 24, '#B9BEC8') + many(6, i => pill(96 + i * 22, 165, 13, 4, '#5B5F68')), false);
const vitaPad = handy(() => box(62, 56, 176, 104, 3, V('#474B53', '#202329'), ['#050506', 1.4]) + path('M190,56L238,56L238,60L146,160L92,160Z', '#12FFFFFF') + say('PS VITA', 150, 167.5, 8, '#C9CDD6'), true);
const wing = (body: string[], edge: string, stroke = 1.8) => mirror2(path('M50,38C58,20 86,18 104,26L100,42L50,52Z', V(body[0], body[2]), [edge, 1.2])) +
  path('M54,42C78,32 98,34 116,38L184,38C202,34 222,32 246,42C268,60 294,140 292,176C290,206 262,206 246,188C232,172 222,154 204,150L96,150C78,154 68,172 54,188C38,206 10,206 8,176C6,140 32,60 54,42Z', V([body[0], 0], [body[1], .5], [body[2], 1]), [edge, stroke]);
const abxy = (x: number, y: number, d: number, r: number, colors: string[], ink = '#FFFFFF') => key(x, y - d, r, colors[0], 'Y', ink) + key(x + d, y, r, colors[1], 'B', ink) + key(x, y + d, r, colors[2], 'A', ink) + key(x - d, y, r, colors[3], 'X', ink);
const candy = ['#E8A21D', '#D23B34', '#5FA832', '#2F6FC8'];
const plainPad = pad(() => wing(['#A9ACB3', '#7F828A', '#54575F'], '#34363C') + mirror2(path('M9,168C10,206 40,206 54,188L66,172L58,158Z', '#44000000')) + path('M100,28L200,28L186,52L114,52Z', V('#5B5E66', '#3C3F46'), ['#34363C', 1.2]) +
  stick(72, 74, 17) + stick(184, 116, 17) + cross(112, 118, 21, 7.4) + abxy(224, 74, 19, 9.5, Array(4).fill('#3A3D44')) + dot(128, 74, 6.5, '#3A3D44') + dot(172, 74, 6.5, '#3A3D44') + pill(150, 90, 18, 8, '#3A3D44'));
const xboxPad = pad(() => wing(['#4B4E54', '#26282C', '#0D0E10'], '#050506') + dot(150, 72, 25, V('#33363B', '#141518'), ['#5B5F66', 1.4]) + dot(150, 72, 19, null, ['#8FE03C', 1.6]) + say('XBOX', 150, 72.5, 12, '#8FE03C') +
  stick(70, 74, 18) + stick(186, 122, 18) + dot(112, 122, 25, '#141518', ['#3A3D42', 1]) + cross(112, 122, 20, 7) + abxy(228, 74, 21, 10, candy) + key(244, 116, 7, '#17181B') + key(230, 132, 7, '#E6E7EA') + key(46, 106, 6, '#17181B') + key(60, 122, 6, '#17181B'));
const x360Pad = pad(() => wing(['#FFFFFF', '#E7E8EC', '#B9BBC3'], '#8D9099') + path('M72,176C80,160 90,152 104,150L196,150C210,152 220,160 228,176C214,160 204,158 192,158L108,158C96,158 86,160 72,176Z', '#6E7078') +
  dot(150, 70, 17, V('#F4F5F7', '#A9ACB4'), ['#6DBB2E', 2.5]) + path('M141,61L159,79M159,61L141,79', null, ['#6DBB2E', 3.5]) + pill(122, 70, 14, 9, '#F1F2F4') + pill(178, 70, 14, 9, '#F1F2F4') + stick(72, 70, 18, '#8A8D95', '#4C4F57', '#C4C6CD') + stick(186, 114, 18, '#8A8D95', '#4C4F57', '#C4C6CD') +
  dot(112, 114, 26, '#C4C6CD', ['#9A9CA5', 1]) + dot(112, 114, 21, V('#8A8D95', '#5A5D65')) + cross(112, 114, 19, 6.5, '#A4A7AF', '#6A6D75', '#4C4F57') + abxy(228, 70, 20, 10, candy));

// ---------- nomes ----------
const word = (w: number, h: number, draw: () => string) => () => picture(w, h, draw);

// ---------- cores ----------
const light = (ink: string, soft: string, card: [string, string], edge: string, keyColor: string, shadow = '#20243A40', extra: Record<string, string> = {}) => ({
  '--ink': ink, '--soft': soft, '--card': `linear-gradient(${card[0]}, ${card[1]})`, '--card-edge': '#fff', '--paper': card[1], '--paper-top': '#fff', '--edge': edge, '--key': keyColor, '--key-ink': '#fff', '--shadow': shadow, '--sheet': '#fff', '--veil': '#ffffff8c', '--line': '#8f96a6', ...extra });
const night = (soft: string, card: [string, string], cardEdge: string, chip: [string, string], edge: string, keyColor: string, sheet: string, extra: Record<string, string> = {}) => ({
  '--ink': '#fff', '--soft': soft, '--card': `linear-gradient(${card[0]}, ${card[1]})`, '--card-edge': cardEdge, '--paper': chip[1], '--paper-top': chip[0], '--edge': edge, '--key': keyColor, '--key-ink': '#fff', '--shadow': '#0008', '--sheet': sheet, '--veil': '#000000a6', '--line': '#a3abbd', ...extra });
const flat = (top: string, low: string) => box(L, 0, E - L, H, 0, V(top, low));

const consoleSkins: Record<Exclude<PauseSkin, 'wiiu' | '3ds'>, Skin> = {
  universal: {
    dark: false, strong: '#0E86B8', light: '#2AB9E0', place: 'beside',
    vars: light('#1F2F40', '#6A7684', ['#FFFFFF', '#EDF0F5'], '#CFD5DD', '#2F4152', undefined, { '--ring': 'linear-gradient(90deg, #2AA6F7, #2FD9B4)' }),
    wall: full(() => flat('#EEF1F6', '#DCE2EA') + glow(1200, 520, 420, 260, '#BFE9E6', .8) + group(.5, path('M1240,190L1140,90M1240,190L1360,60M1240,190L1280,290L1360,330M1280,290L1200,420M1240,190L1100,250', null, ['#B4C0CC', 1.6]) + [[72, 192, 26], [979, 177, 27], [810, 588, 19]].map(([x, y, r]) => path(`M${x} ${y - r}l${r * .87} ${r / 2}v${r}l${-r * .87} ${r / 2}l${-r * .87} ${-r / 2}v${-r}Z`, null, ['#A9B6C4', 2])).join('')) +
      path('M-20,626C200,560 420,650 640,630S1100,560 1360,526L1360,740L-20,740Z', V('#B9C4D6', '#A9B9D0')) + path('M700,626C900,570 1140,640 1360,606L1360,740L700,740Z', '#668FD8D4') + path('M-20,566C200,620 420,560 640,600S1100,640 1360,590', null, ['#66FFFFFF', 3]) + bubbles('#F8FAFC', '#B9C6D2', .5)),
    top: frame(() => box(L, 0, E - L, 130, 0, V('#F4F5F9', '#E9ECF2')) + box(L, 129, E - L, 2.5, 0, '#FFFFFF') + box(L, 131.5, E - L, 9, 0, V('#22304050', '#00304050'))),
    bottom: frame(() => box(L, 665, E - L, 80, 0, '#B3E9ECF2') + box(L, 664, E - L, 2, 0, '#FFFFFF')),
    logo: word(92, 88, () => path('M46,4L80,22V64L46,84L12,64V22Z', V(['#46E0B8', 0], ['#D9F4F4', .5], ['#3E9BF5', 1])) + path('M46,26C44,14 60,20 64,6', null, ['#33475A', 3]) +
      path('M24,30C32,24 38,28 46,28C54,28 60,24 68,30C78,40 86,66 82,76C76,86 66,72 60,66L32,66C26,72 16,86 10,76C6,66 14,40 24,30Z', V('#FFFFFF', '#CBD3DC'), ['#33475A', 3.4]) + path('M22,45H34M28,39V51', null, ['#33475A', 4]) + [[64, 38], [70, 44], [64, 50], [58, 44]].map(([x, y]) => dot(x, y, 2.8, '#33475A')).join('') + dot(36, 57, 5, '#33475A') + dot(56, 57, 5, '#33475A')),
    resume: () => play({ top: '#36C6EE', low: '#1189C6', edge: '#0D77AA', halo: '#8CCFEFF2' }), quit: () => off({ top: '#48535F', low: '#262E38', edge: '#1E252D', halo: '#D3D7DF' }, '#F1F3F6', undefined, undefined, '#FF3B30'), pad: plainPad,
  },
  nes: {
    dark: false, strong: '#B8182B', light: '#E0344A', place: 'above',
    vars: light('#202024', '#62626A', ['#DEDEE4', '#D3D3DA'], '#A4A4AE', '#3B3C42', '#00000038', { '--card-edge': '#9d9da6', '--ring': '#f0606c', '--ring2': '#b8182b', '--key-r': '8px' }),
    wall: full(() => flat('#DCDCE2', '#D2D2D9') + mirror(box(154, 600, 194, 70, 0, '#C8C8D0', ['#A2A2AC', 2]) + many(5, i => box(158, 612 + i * 12, 186, 4, 2, '#A9A9B3'))) + box(994, 150, 192, 80, 0, '#C8C8D0', ['#A2A2AC', 2]) + many(5, i => box(998, 162 + i * 12, 184, 4, 2, '#A9A9B3')) +
      box(L, 314, E - L, 12, 0, '#C01D30') + box(L, 332, E - L, 78, 0, V('#2A2B2F', '#36373C')) + box(L, 416, E - L, 11, 0, '#2E2F34') + box(L, 433, E - L, 12, 0, '#C01D30')),
    top: frame(() => mirror(box(133, -20, 237, 65, 9, '#D6D6DC', ['#A2A2AC', 2]) + many(15, i => box(161 + i * 12.6, -10, 5, 40, 2, '#A9A9B3')) + box(L, 131, 535 - L, 12, 0, '#2E2F34') + box(L, 147, 535 - L, 5, 0, '#C01D30'))),
    bottom: frame(() => box(L, 664, E - L, 80, 0, V('#DCDCE2', '#D2D2D9')) + box(L, 663, E - L, 2.5, 0, '#A2A2AC')),
    logo: word(330, 66, () => say('NINTENDO', 165, 20, 34, '#B8182B', 'textLength="190"') + say('ENTERTAINMENT SYSTEM', 165, 52, 21, '#2A2B2F', 'textLength="284"')),
    resume: () => play({ top: '#E8283C', low: '#BC1228', edge: '#8C0C1C', halo: '#B9B9C2' }), quit: () => off({ top: '#3B3C41', low: '#26272B', edge: '#17181B', halo: '#B9B9C2' }, '#EE3F48'), pad: nesPad,
  },
  snes: {
    dark: false, strong: '#6A45A8', light: '#A06BF0', place: 'above',
    vars: light('#2B2545', '#656473', ['#FFFFFF', '#E8E8EF'], '#A5A5B2', '#55555F', undefined, { '--card-edge': '#a5a5b2', '--ring': '#a26df2', '--ring2': '#d9c4ff' }),
    wall: full(() => flat('#DEDEE5', '#D5D5DD') + group(.6, many(15, i => line(1080 + i * 22, 340, 1300 + i * 22, 120, ['#BFBFCA', 2]) + line(-60 + i * 20, 660, 130 + i * 20, 470, ['#BFBFCA', 2]))) + line(1240, 327, 1360, 327, ['#BDBDC8', 2]) + line(-20, 482, 80, 482, ['#BDBDC8', 2])),
    top: frame(() => path(`M${L},118H405C450,118 455,182 492,182L460,154H${L}Z`, V('#5C3D86', '#7A5BA8')) + path(`M${E},118H935C890,118 885,182 848,182L880,154H${E}Z`, V('#33333A', '#55555F')) + line(L, 149, 262, 149, ['#C9C9D4', 4]) + many(4, i => line(262 + i * 14, 144, 274 + i * 14, 154, ['#E8E8F0', 5])) +
      path('M896,143H982L974,154H888Z', '#E0353B') + path('M988,143H1064L1056,154H980Z', '#F0B429') + path('M1070,147H1156L1152,153H1062Z', '#1E9A5A') + path(`M1162,147H${E}V153H1156Z`, '#1F6FB8') +
      path(`M${L},116H405C455,116 455,200 512,200H828C885,200 885,116 935,116H${E}V-20H${L}Z`, V('#E3E3EA', '#D9D9E1'), ['#9D9DAA', 3])),
    bottom: frame(() => path(`M${L},652H1000C1030,652 1030,624 1064,624H${E}V670H${L}Z`, '#D5D5DD', ['#9D9DAA', 2.5]) + path('M1064,630H1122L1112,642H1040Z', '#E0353B') + path('M1122,630H1196L1186,642H1112Z', '#F0B429') + path('M1196,630H1270L1260,642H1186Z', '#1E9A5A') + path(`M1270,630H${E}V642H1260Z`, '#1F6FB8') +
      path(`M${L},656H1004C1034,656 1032,644 1050,644H${E}V668H${L}Z`, V('#7A5BA8', '#3E3058')) + box(L, 666, E - L, 80, 0, V('#E1E1E8', '#D5D5DD'))),
    logo: word(330, 66, () => ['#1F6FB8', '#E0353B', '#F0B429', '#1E9A5A'].map((c, i) => dot(24 + [0, 14, 0, -14][i], 33 + [-14, 0, 14, 0][i], 7.5, c)).join('') + say('SUPER NINTENDO', 188, 24, 34, '#D8323A', 'font-style="italic" textLength="246"') + say('ENTERTAINMENT SYSTEM', 188, 53, 15, '#D8323A', 'textLength="236"')),
    resume: () => play({ top: '#8A66BE', low: '#583A88', edge: '#43296E' }), quit: () => off({ top: '#4A4A50', low: '#2C2C31', edge: '#1D1D21' }, '#EE3F48'), pad: snesPad,
  },
  n64: {
    dark: true, strong: '#D0202A', light: '#F2C230', place: 'above',
    vars: night('#A2A4AC', ['#3D3F46', '#2A2B30'], '#5a5d66', ['#45474E', '#2C2D33'], '#565962', '#5A5D66', '#2E3036', { '--ring': '#e8383f', '--ring2': '#f7c637', '--cs-glow': '#e8383f', '--tone-text': '#ff7a72' }),
    wall: full(() => flat('#2E2F33', '#26272B') + glow(670, 400, 700, 330, '#4A4B52', .7) + mirror([0, 1].map(k => many(k ? 6 : 5, i => box(-20, (k ? 479 : 174) + i * 22.3, 70, 12, 6, '#1C1D20', ['#45464C', 1.4]))).join(''))),
    top: frame(() => mirror(['#C8202A', '#F0B92C', '#1E9A48', '#1C62AE'].map((c, i) => path(`M${L},${111 + i * 7.4}H${392 - i * 4}C${420 - i * 2},${111 + i * 7.4} ${436 - i * 2},${142 + i * 4} 470,${168 + i * 3}`, null, [c, 7])).join('')) + path(`M${L},104H390C440,104 440,193 494,193H846C900,193 900,104 950,104H${E}V-20H${L}Z`, V('#2A2B2F', '#26272B'), ['#4A4B52', 2.5])),
    bottom: frame(() => ['#C8202A', '#1E9A48', '#1C62AE'].map((c, i) => box(L, 638 + i * 8, E - L, 7, 0, c)).join('') + box(L, 664, E - L, 82, 0, V('#2A2B30', '#202125')) + box(L, 663, E - L, 2, 0, '#4A4B52')),
    logo: word(360, 60, () => say('NINTENDO', 150, 32, 44, '#FFFFFF', 'font-family="\'Arial Black\',\'Segoe UI\',sans-serif" textLength="240"') + say('64', 298, 22, 34, '#E0353B', 'font-family="\'Arial Black\',\'Segoe UI\',sans-serif"')),
    resume: () => play({ top: '#F0343C', low: '#C80F1A', edge: '#8C0C14', halo: '#8C1A1E', shine: '#C8202A' }), quit: () => off({ top: '#3D3F45', low: '#2A2B30', edge: '#1A1B1E', halo: '#222327' }, '#EE4048'), pad: n64Pad,
  },
  gc: {
    dark: false, strong: '#4B3F9E', light: '#4FC4B0', place: 'above',
    vars: light('#231C54', '#5E5C74', ['#FFFFFF', '#E6E6EE'], '#B5B5C8', '#2A2464', undefined, { '--ring': '#4cc0ac', '--ring2': '#5448a8' }),
    wall: full(() => flat('#D9DAE4', '#C6C7D6') + group(.7, [310, 470, 620].map(r => dot(670, 380, r, null, ['#B1B2C6', 3])).join('')) + glow(670, 330, 380, 300, '#F2F2F7', .9) + path('M-20,470C120,470 340,560 440,590S900,650 1100,530S1300,474 1360,474L1360,740L-20,740Z', '#998D88C4') + path('M-20,512C180,500 330,570 450,600S900,660 1120,560S1300,506 1360,510L1360,740L-20,740Z', V('#4D43A0', '#38307F')) + path('M-20,520C180,560 380,640 670,640S1160,560 1360,524', null, ['#665F56B4', 14])),
    top: frame(() => mirror(path('M-300,168L0,130C140,112 340,112 480,176L440,160C320,130 140,140 0,208L-300,354Z', V('#2E2670', '#5A50AC'))) + path(`M${L},280L0,134C160,108 330,112 470,172C590,218 750,218 870,172C1010,112 1180,108 1340,134L${E},280V-20H${L}Z`, V('#F0F0F5', '#DDDDE7'), ['#B1B2C6', 4])),
    bottom: frame(() => box(L, 662, E - L, 84, 0, V('#F2F2F7', '#D9DAE4')) + box(L, 661, E - L, 3, 0, '#A9A3D8')),
    logo: word(330, 66, () => path('M36,6L62,20V48L36,62L10,48V20Z', V('#9D96DA', '#4B3F9E')) + path('M36,18L51,26V42L36,50L21,42V26Z', '#F0F0F5') + path('M36,24L46,29V39L36,44L26,39V29Z', '#6A60B8') + say('NINTENDO', 202, 20, 22, '#77778A', 'textLength="196"') + say('GAMECUBE', 202, 47, 29, '#1C1A2C', 'textLength="198"')),
    resume: () => play({ top: '#655BB8', low: '#43379A', edge: '#2A2270', ring: '#43379A', halo: '#5A50AC' }), quit: () => off({ top: '#3A3274', low: '#241D54', edge: '#1A1442' }, '#F0525A'), pad: gcPad,
  },
  gba: {
    dark: false, strong: '#4B2F96', light: '#F58A3C', place: 'above',
    vars: light('#241A50', '#62607A', ['#FFFFFF', '#E9E9F0'], '#B3B2C6', '#43308E', undefined, { '--ring': '#f7a468', '--ring2': '#4e36a4' }),
    wall: full(() => flat('#E9E9EF', '#DEDEE7') + glow(670, 330, 560, 330, '#F6F6FA') + path('M-20,520C200,490 380,620 670,620S1100,450 1360,440L1360,740L-20,740Z', '#66BDBCD2') + many(24, i => dot(1204 + i % 6 * 18, 476 + Math.floor(i / 6) * 29, 4.2, '#B9B8CC'))),
    top: frame(() => mirror(path('M-300,130H400C260,140 120,156 0,194L-300,289Z', '#F97312') + path('M-300,130H350C230,138 100,150 0,172L-300,238Z', '#42308C')) + box(L, -20, E - L, 149, 0, V('#F2F2F7', '#E9E9EF')) + mirror(box(L, 127, 440 - L, 3, 0, '#FFFFFF'))),
    bottom: frame(() => mirror(path('M-300,524L0,604C120,636 260,654 400,666H-300Z', '#F97312') + path('M-300,566L0,626C120,650 230,660 350,666H-300Z', '#42308C')) + box(L, 666, E - L, 80, 0, V('#F2F2F7', '#DEDEE7'))),
    logo: word(380, 60, () => say('GAME BOY', 98, 27, 38, '#4B2F96', 'font-style="italic" textLength="176"') + box(196, 6, 180, 42, 4, '#42308C') + box(196, 46, 180, 5, 0, '#F97312') + say('ADVANCE', 286, 28, 32, '#FFFFFF', 'textLength="162"')),
    resume: () => play({ top: '#6B53BC', low: '#432C8E', edge: '#2C1C68', halo: '#CFCFDB' }), quit: () => off({ top: '#3E3070', low: '#241A4C', edge: '#1A1238', halo: '#CFCFDB' }, '#FF6A3C', undefined, undefined, '#FF6A3C'), pad: gbaPad,
  },
  ps1: {
    dark: false, strong: '#2467AE', light: '#5CD6EE', place: 'left',
    vars: light('#26272B', '#5C5D64', ['#E2E2E7', '#CDCDD3'], '#A9A9B1', '#565A63', '#00000040', { '--card-edge': '#ececf0', '--ring': '#74e2f5', '--key-r': '8px' }),
    wall: full(() => flat('#C4C4CA', '#B7B7BD') + group(.5, many(5, i => path(`M${930 + i * 100},${130 + i % 2 * 60}l60,35v70l-60,35M${i * 90 - 40},${480 + i % 2 * 60}l60,35v70l-60,35`, null, ['#A5A5AD', 2]))) + ['#3B72C0', '#E0A62A', '#D03A40', '#2E9A78', '#3FA98A'].map((c, i) => box(L, 332 + i * 16.2, E - L, 6, 0, c)).join('') +
      box(418, 120, 504, 560, 0, '#BDBDC3') + line(419, 120, 419, 680, ['#77777F', 4]) + line(921, 120, 921, 680, ['#77777F', 4]) + dot(670, 396, 352, V('#CDCDD2', '#C0C0C6'), ['#8E8E96', 5]) + dot(670, 396, 343, null, ['#E3E3E8', 3]) + many(6, i => dot(884 + i % 3 * 14, 580 + Math.floor(i / 3) * 18, 3, '#D9D9DE'))),
    top: frame(() => box(L, 0, E - L, 130, 0, V('#CBCBD0', '#C2C2C8')) + box(L, 128, E - L, 2.5, 0, '#E6E6EA') + box(L, 130.5, E - L, 8, 0, V('#40000000', '#00000000'))),
    bottom: frame(() => box(L, 665, E - L, 80, 0, V('#CBCBD0', '#BDBDC3')) + box(L, 663, E - L, 2, 0, '#8E8E96')),
    logo: word(300, 70, () => path('M22,14l11,19H11Z', null, ['#1F9A7C', 4]) + dot(52, 24, 10, null, ['#D03A40', 4]) + box(12, 42, 19, 19, 1, null, ['#C77BB4', 4]) + path('M43,43L61,61M61,43L43,61', null, ['#3B72C0', 4]) + say('PlayStation', 184, 38, 38, '#26272B', 'textLength="196"')),
    resume: () => play({ top: '#4C9BDC', low: '#1F5DA8', edge: '#174A88', halo: '#A6A6AE' }), quit: () => off({ top: '#666A72', low: '#3E4249', edge: '#2C2F35', halo: '#A6A6AE' }, '#E9EAEE', undefined, '#7FD69A'), pad: ps1Pad,
  },
  ps2: {
    dark: true, strong: '#1766E0', light: '#3D9BFF', place: 'left',
    vars: night('#8F9BB3', ['#262D40', '#1A1E2B'], '#3a4358', ['#2A3042', '#1A1E2B'], '#3d465c', '#3E485E', '#1C2233', { '--ring': '#2f86f5', '--ring2': '#7fb6ff55', '--tone-text': '#5cc0f0' }),
    wall: full(() => flat('#080B14', '#101430') + mirror(many(12, i => path(`M-20,${300 + i * 15}L80,${312 + i * 13}`, null, ['#2A3040', 5]))) + [268, 1072].map(x => glow(x, 200, 120, 230, '#1C6E92', .8) + glow(x, 600, 110, 130, '#1C6E92', .6) + many(5, i => group(.25, box(x - 50 + i * 24, 134, 3, 520, 0, '#3FB4E0')))).join('') +
      waves('#2E8FC8', '#3FB4E0') + [[36, 206, 17], [981, 176, 19], [895, 171, 9], [1317, 273, 11]].map(([x, y, r]) => group(.8, path(`M${x} ${y - r}l${r} ${r * .5}v${r}l${-r} ${r * .5}l${-r} ${-r * .5}v${-r}Z`, '#66328CB4', ['#4FB4DC', 1.4]) + path(`M${x - r} ${y - r * .5}l${r} ${r * .5}l${r} ${-r * .5}M${x} ${y}v${r}`, null, ['#4FB4DC', 1.2]))).join('') + dot(44, 142, 23, R('#0E2A40', '#2E7FA8', .3)) + sparks('#5CD0F5', 34)),
    top: frame(() => box(L, 0, E - L, 131, 0, V('#F50E1220', '#E60C101C')) + box(L, 130, E - L, 3, 0, '#3A5FA8')), bottom: frame(() => box(L, 664, E - L, 82, 0, '#EB0F1320') + box(L, 662, E - L, 3, 0, '#3A5FA8')),
    logo: word(300, 70, () => say('PlayStation', 118, 36, 34, '#FFFFFF', 'font-weight="400" textLength="180"') + say('2', 232, 35, 44, '#3E9BF0')),
    resume: () => play({ top: '#1E86F5', low: '#0D48C8', edge: '#0A2F8C', ring: '#4FC8F5', shine: '#1766E0' }), quit: () => off({ top: '#33363F', low: '#1C1E25', edge: '#0C0D11', ring: '#4A4E58', halo: '#15171D' }, '#4FB8F5', undefined, '#6FD8F5', '#2F86F5'), pad: ps2Pad,
  },
  ps3: {
    dark: true, strong: '#2F7FC8', light: '#7CC8F8', place: 'left',
    vars: night('#A9B4C2', ['#8fa2b466', '#5f6f8c55'], '#8c9caf88', ['#5b687a99', '#39465a99'], '#8492a5', '#7D8A9A', '#1B2738', { '--ring': '#4f9bd8', '--ring2': '#a8dcff', '--tone-text': '#8fd0f8' }),
    wall: full(() => box(L, 0, E - L, H, 0, V(['#040507', 0], ['#0A1626', .5], ['#141A40', 1])) + glow(1240, 420, 640, 460, '#14506A', .85) + waves('#A9C4E0', '#DCEBFA') + sparks('#CFE6FF', 40)),
    top: frame(() => glow(670, 131, 700, 40, '#7C8794', .4) + group(.7, oval(670, 131, 760, 1.4, '#C6D0DC'))), bottom: frame(() => box(L, 667, E - L, 80, 0, '#33708090') + group(.5, box(L, 666, E - L, 1.6, 0, '#C6D0DC'))),
    logo: word(300, 70, () => say('PlayStation', 118, 36, 34, '#FFFFFF', 'font-weight="400" textLength="180"') + say('3', 232, 35, 44, '#FFFFFF')),
    resume: () => play({ top: '#7F9AD8', low: '#2590C8', edge: '#A8CDF5', gloss: true, shine: '#3FA8E8' }), quit: () => off({ top: '#4A4C54', low: '#241418', edge: '#17181C', gloss: true }, '#FFFFFF', undefined, undefined, '#E8303A'), pad: ps3Pad,
  },
  ps4: {
    dark: true, strong: '#0A5CB8', light: '#35C0F5', place: 'left',
    vars: { ...light('#14253C', '#5C6C82', ['#F2F7FC', '#D3DEEE'], '#B9C8DE', '#2B3A4E', '#00103040'), '--head': '#fff', '--head-soft': '#9FCBF2', '--ring': '#35c6f7' },
    wall: full(() => box(L, 0, E - L, H, 0, V(['#0A58A8', 0], ['#0756B0', .45], ['#052C80', 1])) + glow(300, 300, 560, 380, '#0F7CD0', .7) + group(.12, path('M430,-10L300,300L480,740L700,740L900,-10Z', '#FFFFFF')) + waves('#2FA0E0', '#5CD0F5') + bubbles('#5CB0F0', '#1A6CC0', .4) + sparks('#8FE0FF', 20)),
    top: frame(() => box(L, 0, E - L, 131, 0, '#59042F78') + box(L, 130, E - L, 2.5, 0, '#4F9BE0')), bottom: frame(() => box(L, 664, E - L, 82, 0, '#73042868') + box(L, 663, E - L, 2.5, 0, '#4F9BE0')),
    logo: word(300, 70, () => say('PlayStation', 118, 36, 34, '#FFFFFF', 'font-weight="400" textLength="180"') + say('4', 232, 35, 44, '#FFFFFF')),
    resume: () => play({ top: '#1280D8', low: '#063C98', edge: '#052F78', ring: '#7FBCE8' }), quit: () => off({ top: '#4A5462', low: '#28303C', edge: '#1C222B' }, '#F1F5FA', undefined, undefined, '#FF3B30'), pad: ps4Pad,
  },
  psp: {
    dark: true, strong: '#2F86C8', light: '#A5DCFA', place: 'above',
    vars: night('#A9B6C2', ['#6f7f9066', '#3f526866'], '#8294a688', ['#5b687a99', '#39465a99'], '#8492a5', '#7D8A9A', '#182838', { '--ring': '#bfe6fc', '--ring2': '#8fb8d4aa', '--tone-text': '#8fd0f8' }),
    wall: full(() => box(L, 0, E - L, H, 0, V(['#0A1C30', 0], ['#0C2238', .5], ['#070C18', 1])) + glow(1200, 120, 600, 420, '#155070', .8) + waves('#8FA8BE', '#CFE0EE') + sparks('#CFE6FF', 44)),
    bottom: frame(() => box(L, 664, E - L, 82, 0, V('#66404A5A', '#80202838')) + group(.6, box(L, 663, E - L, 2, 0, '#A9B6C2'))),
    logo: word(330, 66, () => say('PSP', 165, 24, 42, '#D5DAE0', 'font-weight="300" textLength="150"') + say('PlayStation Portable', 165, 55, 15, '#C2CAD2', 'font-weight="400"')),
    resume: () => play({ top: '#4FA8E0', low: '#0E4C94', edge: '#C9CED6', gloss: true, shine: '#2F86C8' }), quit: () => off({ top: '#45474D', low: '#1E1F23', edge: '#141518' }, '#F4F5F7', undefined, undefined, '#E8303A'), pad: pspPad,
  },
  vita: {
    dark: true, strong: '#0A86C0', light: '#4FE0FA', place: 'above',
    vars: { ...light('#14253C', '#4C6480', ['#F4FAFE', '#C6DDF2'], '#A9CCE6', '#2B3A4E', '#00206040'), '--head': '#fff', '--head-soft': '#A9DDF7', '--ring': '#52e2fb' },
    wall: full(() => box(L, 0, E - L, H, 0, V(['#0A52B4', 0], ['#0E86D0', .55], ['#0C58B8', 1])) + glow(1150, 160, 640, 420, '#12B4DC', .9) + glow(60, 80, 460, 330, '#08369C', .8) + path('M-20,380C200,380 420,520 670,540S1150,360 1360,350L1360,740L-20,740Z', '#4018A8E0') + path('M-20,580C200,600 460,560 700,580S1140,410 1360,420L1360,740L-20,740Z', V('#8028C8EC', '#200C58B8')) +
      path('M-20,610C240,590 460,650 700,630S1150,570 1360,600', null, ['#8C5CE0FA', 3]) + bubbles('#8FE4FA', '#1A8CD0', .5)),
    bottom: frame(() => box(L, 666, E - L, 80, 0, '#668CB8E4') + box(L, 665, E - L, 2, 0, '#99CDE8FA')),
    logo: word(330, 66, () => say('PS VITA', 165, 24, 42, '#FFFFFF', 'textLength="184"') + say('PlayStation Vita', 165, 55, 15, '#FFFFFF', 'font-weight="400"')),
    resume: () => play({ top: '#2FC4E8', low: '#0A86C4', edge: '#0A6C9C', shine: '#35C0F5' }), quit: () => off({ top: '#5A6672', low: '#36414C', edge: '#262F38' }, '#F1F7FA', undefined, undefined, '#FF5048'), pad: vitaPad,
  },
  xbox: {
    dark: true, strong: '#2E9A28', light: '#5CE850', place: 'left',
    vars: night('#A2A8A4', ['#24282C', '#1A1D20'], '#474d50', ['#2C3134', '#1D2023'], '#4b5254', '#3A4043', '#1D2124', { '--ring': '#3f9a3a', '--ring2': '#5cee50', '--tone-text': '#6fe064' }),
    wall: full(() => flat('#101316', '#0A0C0E') + many(26, i => box(L, 190 + i * 17, E - L, 7, 0, '#1E2326')) + path(`M${L},120H290L440,300V470L280,680H${L}Z`, '#8C0A1A0E') + path(`M${E},120H1050L900,300V470L1060,680H${E}Z`, '#8C0A1A0E') +
      path('M286,110H520L670,280L820,110H1054L800,392L1070,680H830L670,500L510,680H270L540,392Z', V('#33393D', '#1C2023'), ['#0A0C0D', 4]) + glow(670, 150, 200, 130, '#1E9A28', .95) + glow(670, 640, 200, 130, '#1E9A28', .95) + glow(480, 385, 90, 120, '#1E9A28', .8) + glow(860, 385, 90, 120, '#1E9A28', .8) +
      many(7, i => path(`M${610 + i * 20},120V${150 + i % 3 * 14}L${640 + i * 10},${196 + i % 2 * 10}V230M${610 + i * 20},680V${650 - i % 3 * 14}L${640 + i * 10},${606 - i % 2 * 10}V570`, null, ['#4FE048', 2])) + mirror(path('M40,136L70,152H190L220,186M60,166H180M30,650H140L170,630', null, ['#2E8A2C', 2]) + dot(94, 152, 4, null, ['#2E8A2C', 2]) + dot(240, 158, 5, '#4FE048') + many(8, i => box(254 + i * 8, 166, 5, 6, 0, '#2E8A2C')))),
    top: frame(() => box(L, 0, E - L, 118, 0, V('#0C0E10', '#121517')) + line(L, 118, E, 118, ['#3FA838', 2.5]) + path('M294,-10L362,112C370,126 376,130 392,130H948C964,130 970,126 978,112L1046,-10Z', V('#24292C', '#1A1E20'), ['#3FA838', 2.5])),
    bottom: frame(() => box(L, 677, E - L, 70, 0, '#101315') + line(L, 677, E, 677, ['#3FA838', 2.5]) + path('M322,746L366,674C372,664 380,661 392,661H948C960,661 968,664 974,674L1018,746Z', V('#24292C', '#171A1C'), ['#3FA838', 2.5])),
    logo: word(300, 70, () => say('XBOX', 122, 36, 50, '#8FCE2E', 'textLength="196"')),
    resume: () => play({ top: '#4FE048', low: '#14941A', edge: '#7CF56C', ring: '#3F8A3C', gloss: true, shine: '#2EC028' }), quit: () => off({ top: '#26292C', low: '#383C40', edge: '#5CE850', halo: '#14171A' }, '#5CE850', '#F0463C', '#6FEE60'), pad: xboxPad,
  },
  x360: {
    dark: false, strong: '#5A9A14', light: '#9AD43A', place: 'above',
    vars: light('#243038', '#646C74', ['#FFFFFF', '#EDEFF3'], '#BFC4CB', '#dfe2e6', undefined, { '--key-ink': '#3a424a', '--key-edge': '#a4aab2', '--ring': '#8ecb35', '--tone-text': '#4a8410' }),
    wall: full(() => flat('#F1F2F5', '#D9DCE2') + glow(670, 300, 520, 330, '#FFFFFF') + path('M-20,330C200,300 380,380 560,470S960,660 1360,560L1360,600C1000,690 760,600 540,520S200,360 -20,400Z', '#80B4B9C2') +
      path('M-20,390C160,330 360,350 560,440S960,600 1140,540S1300,300 1360,250L1360,420C1240,560 1100,610 920,590S540,460 400,430S120,440 -20,540Z', V('#B3A8D468', '#CC6DAA3C')) + path('M-20,446C160,340 360,360 560,440S960,600 1140,520S1300,340 1360,300', null, ['#E6FFB8', 3]) + path('M-20,620C240,360 400,420 700,480S1200,480 1360,170', null, ['#99A4D45C', 3])),
    top: frame(() => path(`M${L},60L0,96C140,130 280,146 390,152H950C1060,146 1200,130 1340,96L${E},60V-20H${L}Z`, V('#F4F5F8', '#E6E8ED'), ['#C9CDD4', 2]) + mirror(path('M170,-10C330,40 300,184 560,196H670C420,194 400,60 270,-10Z', V('#C9CDD4', '#7FBF35'))) + path('M284,-10C420,60 400,198 670,198S920,60 1056,-10Z', V('#FFFFFF', '#ECEEF2'), ['#D5D8DE', 2])),
    bottom: frame(() => path(`M${L},720L0,694C160,680 260,668 380,660H960C1080,668 1180,680 1340,694L${E},720V750H${L}Z`, '#E3E6EB', ['#C9CDD4', 2]) + path('M240,746C330,700 330,656 430,656C590,650 750,650 910,656C1010,656 1010,700 1100,746Z', '#7FBF35') + path('M284,746C360,700 350,662 440,660C590,654 750,654 900,660C990,662 980,700 1056,746Z', V('#FFFFFF', '#E9EBEF'))),
    logo: word(330, 60, () => say('XBOX', 112, 30, 40, '#5F9E18', 'textLength="140"') + say('360', 238, 30, 40, '#7C848C', 'font-weight="300" textLength="88"')),
    resume: () => play({ top: '#A4DC3C', low: '#4E8E10', edge: '#4A8410', gloss: true }), quit: () => off({ top: '#E6E8EB', low: '#8E949C', edge: '#7A8088', ring: '#8ECB35' }, '#4FA02A'), pad: x360Pad,
  },
};
const own = (kind: 'wiiu' | '3ds'): Skin => ({ ...tones[kind], dark: false, vars: {}, place: 'none', wall: () => consoleArt.wall(kind === '3ds'), resume: () => consoleArt.resume(kind === '3ds'), quit: consoleArt.quit, pad: () => consoleArt.extras(-1, kind) });
const skins: Record<PauseSkin, Skin> = { wiiu: own('wiiu'), '3ds': own('3ds'), ...consoleSkins };

const cache = new Map<string, string>();
/** Um desenho do console, feito uma vez só. */
export function skinArt(kind: PauseSkin, part: 'wall' | 'top' | 'bottom' | 'logo' | 'resume' | 'quit' | 'pad') {
  const id = kind + part;
  if (!cache.has(id)) cache.set(id, skins[kind][part]?.() ?? '');
  return cache.get(id)!;
}
export const skinOf = (kind: PauseSkin) => skins[kind];
